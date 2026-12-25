// The Fastify adapter guards serialization (a body that fails to serialize
// answers the generic 500, never Fastify's error with the failure's message),
// so it has to serialize exactly as Fastify would: the same content type,
// the same response schema, the same refusals. This compares the adapter
// with a plain Fastify handler sending the same body, over every response
// schema shape, content type and status below, with and without an
// instance reply serializer.
//
// Two documented differences, both a 500 either way:
// - where Fastify refuses the body (an object with a content type that
//   isn't JSON), Fastify's refusal reaches the adapter's own error handling,
//   which answers its generic 500;
// - from Fastify 5.10, a content type with parameters that Fastify
//   versions read differently (5.12.9 and later read one that breaks RFC 9110 as unset, earlier
//   versions keep its media type; 5.10 keeps a space after a value, or a
//   backslash in a quoted one) answers the generic 500.
import fastify, { FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import { INTERNAL_ERROR_MESSAGE } from '../src/errors';
import { toFastifyHandler } from '../src/fastify';

const BODY = { ok: true, secret: 'LEAK' };
const okOnly = { type: 'object', properties: { ok: { type: 'boolean' } } };
const secretOnly = {
  type: 'object',
  properties: { secret: { type: 'string' } },
};
const keyed = (byType: Record<string, object>) => ({
  content: Object.fromEntries(
    Object.entries(byType).map(([type, schema]) => [type, { schema }])
  ),
});

const SCHEMAS: Record<string, Record<string, unknown> | undefined> = {
  none: undefined,
  plain200: { 200: okOnly },
  plain2xx: { '2xx': okOnly },
  plainDefault: { default: okOnly },
  keyed200: { 200: keyed({ 'application/json': okOnly }) },
  keyed201only: { 201: keyed({ 'application/json': okOnly }) },
  keyed2xx: { '2xx': keyed({ 'application/json': okOnly }) },
  keyedDefault: { default: keyed({ 'application/json': okOnly }) },
  keyedStar: { 200: keyed({ '*/*': okOnly }) },
  keyedTextPlain: { 200: keyed({ 'text/plain': okOnly }) },
  keyedVendor: {
    200: keyed({
      'application/json': secretOnly,
      'application/vnd.api+json': okOnly,
    }),
  },
};

// undefined: no Content-Type set.
const CONTENT_TYPES: Array<string | undefined> = [
  undefined,
  'application/json',
  'application/json; charset=utf-8',
  'APPLICATION/JSON',
  ' application/json ',
  'application/json ; x=y',
  'application/vnd.api+json',
  'Application/Vnd.Api+JSON',
  'application/problem+json; charset=utf-8',
  'text/plain',
  'text/html; charset=utf-8',
  'text/plain; profile=json',
  'json',
  'application/json;x=y',
  'application/json; charset="utf-8"',
  'application/json; x="a b"',
  'application/json; x',
  'application/json; x=y ;z=w',
  'application/json; x="a\\"b"',
  'text/plain; x',
];

const STATUSES = [200, 201];

// The generic 500 body (an instance reply serializer may wrap it).
const GENERIC = JSON.stringify({ error: INTERNAL_ERROR_MESSAGE });

// Where the adapter answers the generic 500 by design, from Fastify 5.10
// (see the header).
const FAILS_CLOSED = new Set([
  'application/json; x',
  'application/json; x=y ;z=w',
  'application/json; x="a\\"b"',
  'text/plain; x',
]);

interface Result {
  status: number;
  contentType: unknown;
  body: string;
}

async function serve(
  schema: Record<string, unknown> | undefined,
  instanceSerializer: boolean,
  register: (app: FastifyInstance, schemaOptions: object) => void
) {
  const app = fastify();
  if (instanceSerializer) {
    app.setReplySerializer((payload) => JSON.stringify({ inst: payload }));
  }
  register(app, schema ? { schema: { response: schema } } : {});
  await app.ready();
  return app;
}

const minor = (app: FastifyInstance) => Number(app.version.split('.')[1]);

const routeFor = (contentType: string | undefined, status: number) =>
  `/${status}/${CONTENT_TYPES.indexOf(contentType)}`;

async function call(app: FastifyInstance, url: string): Promise<Result> {
  const res = await app.inject({ method: 'GET', url });
  return {
    status: res.statusCode,
    contentType: res.headers['content-type'],
    body: res.body,
  };
}

describe.each([false, true])(
  'fastify adapter serializes as fastify does (instance serializer: %s)',
  (instanceSerializer) => {
    it.each(Object.keys(SCHEMAS))('response schema %s', async (name) => {
      const schema = SCHEMAS[name];
      const plain = await serve(schema, instanceSerializer, (app, opts) => {
        for (const contentType of CONTENT_TYPES) {
          for (const status of STATUSES) {
            app.get(
              routeFor(contentType, status),
              opts,
              async (_req, reply) => {
                reply.code(status);
                if (contentType !== undefined) {
                  reply.header('content-type', contentType);
                }
                return BODY;
              }
            );
          }
        }
      });
      const adapted = await serve(schema, instanceSerializer, (app, opts) => {
        for (const contentType of CONTENT_TYPES) {
          for (const status of STATUSES) {
            app.get(
              routeFor(contentType, status),
              opts,
              toFastifyHandler({
                sanitizeInputs: (i: unknown) => i,
                preAuthorize: () => true,
                finalAuthorize: () => true,
                execute: () => BODY,
                redactResponse: (u: unknown) => u,
                responseMeta: {
                  status,
                  headers:
                    contentType === undefined
                      ? undefined
                      : { 'Content-Type': contentType },
                },
              } as any)
            );
          }
        }
      });
      const mismatches: string[] = [];
      for (const contentType of CONTENT_TYPES) {
        for (const status of STATUSES) {
          const url = routeFor(contentType, status);
          const expected = await call(plain, url);
          const actual = await call(adapted, url);
          const label = `${JSON.stringify(contentType)} ${status}`;
          if (FAILS_CLOSED.has(contentType!) && minor(plain) >= 10) {
            if (actual.status !== 500 || !actual.body.includes(GENERIC)) {
              mismatches.push(
                `${label}: expected the generic 500, got ${JSON.stringify(actual)}`
              );
            }
          } else if (expected.status === 500) {
            if (
              JSON.stringify(actual) !== JSON.stringify(expected) &&
              (actual.status !== 500 || !actual.body.includes(GENERIC))
            ) {
              mismatches.push(
                `${label}: fastify refuses (${expected.body}), adapter ${JSON.stringify(actual)}`
              );
            }
          } else if (JSON.stringify(actual) !== JSON.stringify(expected)) {
            mismatches.push(
              `${label}: fastify ${JSON.stringify(expected)}, adapter ${JSON.stringify(actual)}`
            );
          }
          // Whatever happens, the adapter never sends what the schema
          // would have stripped when fastify didn't send it.
          if (actual.body.includes('LEAK')) {
            expect(expected.body).toContain('LEAK');
          }
        }
      }
      expect(mismatches).toEqual([]);
    });
  }
);
