// The Fastify adapter guards serialization (a body that fails to serialize
// answers the generic 500, never Fastify's error with the failure's message),
// so it has to serialize exactly as Fastify would: the same content type,
// the same response schema, the same refusals. This compares the adapter
// with a plain Fastify handler sending the same body, over every response
// schema shape, content type and status below, with the Content-Type set by
// the handler (responseMeta), an onRequest hook or a preSerialization hook,
// and with and without an instance reply serializer. CI runs it on each
// Fastify version in its matrix.
//
// Two documented differences, both a 500 either way:
// - where Fastify refuses the body (an object with a content type that
//   isn't JSON), the refusal reaches the adapter's own error handling,
//   which may answer its generic 500 instead of Fastify's error;
// - from Fastify 5.10, a content type with parameters that Fastify
//   versions read differently (5.12.9 and later read one that breaks
//   RFC 9110 as unset, earlier versions keep its media type; 5.10 keeps a
//   space after a value, or a backslash in a quoted one) answers the
//   generic 500: when Fastify decides it's JSON, or, set by a
//   preSerialization hook, when it picks a schema keyed by content type.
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
  'Application/Json; x=y',
  'text/plain;json',
  // Parameters that 5.12.9 and later read as unset (the whole header
  // doesn't parse), where earlier versions keep the media type.
  'application/json; x=',
  'application/json; x=@',
  'application/json; x=y=z',
  'application/json; charset=',
  'application/json; x="y"z',
  'text/plain; charset=',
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
  'text/plain;json',
  'application/json; x=',
  'application/json; x=@',
  'application/json; x=y=z',
  'application/json; charset=',
  'application/json; x="y"z',
  'text/plain; charset=',
]);

interface Result {
  status: number;
  contentType: unknown;
  body: string;
}

type Mode = 'responseMeta' | 'onRequest' | 'preSerialization';
const MODES: Mode[] = ['responseMeta', 'onRequest', 'preSerialization'];

const routeFor = (contentType: string | undefined, status: number) =>
  `/${status}/${CONTENT_TYPES.indexOf(contentType)}`;
const contentTypeOf = (url: string) => CONTENT_TYPES[Number(url.split('/')[2])];

// One app with a route per content type and status: plain Fastify
// handlers, or the adapter's.
async function serve(
  schema: Record<string, unknown> | undefined,
  instanceSerializer: boolean,
  mode: Mode,
  adapter: boolean
) {
  const app = fastify();
  if (instanceSerializer) {
    app.setReplySerializer((payload) => JSON.stringify({ inst: payload }));
  }
  if (mode === 'onRequest') {
    app.addHook('onRequest', async (req, reply) => {
      const contentType = contentTypeOf(req.url);
      if (contentType !== undefined) {
        reply.header('content-type', contentType);
      }
    });
  }
  if (mode === 'preSerialization') {
    app.addHook('preSerialization', async (req, reply, payload) => {
      const contentType = contentTypeOf(req.url);
      if (contentType !== undefined) {
        reply.header('content-type', contentType);
      }
      return payload;
    });
  }
  const routeOptions = schema ? { schema: { response: schema } } : {};
  for (const contentType of CONTENT_TYPES) {
    const fromHandler = mode === 'responseMeta' ? contentType : undefined;
    for (const status of STATUSES) {
      app.get(
        routeFor(contentType, status),
        routeOptions,
        adapter
          ? toFastifyHandler({
              sanitizeInputs: (i: unknown) => i,
              preAuthorize: () => true,
              finalAuthorize: () => true,
              execute: () => BODY,
              redactResponse: (u: unknown) => u,
              responseMeta: {
                status,
                headers:
                  fromHandler === undefined
                    ? undefined
                    : { 'Content-Type': fromHandler },
              },
            } as any)
          : async (_req, reply) => {
              reply.code(status);
              if (fromHandler !== undefined) {
                reply.header('content-type', fromHandler);
              }
              return BODY;
            }
      );
    }
  }
  await app.ready();
  return app;
}

const minor = (app: FastifyInstance) => Number(app.version.split('.')[1]);

// Is the route's schema for this status keyed by content type?
function keyedFor(schema: Record<string, any> | undefined, status: number) {
  const entry =
    schema?.[status] ?? schema?.[`${String(status)[0]}xx`] ?? schema?.default;
  return entry?.content !== undefined;
}

// Must the adapter answer the generic 500 by design?
function failsClosed(
  app: FastifyInstance,
  mode: Mode,
  contentType: string | undefined,
  keyedSchema: boolean,
  instanceSerializer: boolean
) {
  if (minor(app) < 10 || !FAILS_CLOSED.has(contentType!)) {
    return false;
  }
  // A preSerialization hook sets the type after Fastify's JSON decision,
  // so only picking a keyed schema by it is left.
  return mode !== 'preSerialization' || (keyedSchema && !instanceSerializer);
}

async function call(app: FastifyInstance, url: string): Promise<Result> {
  const res = await app.inject({ method: 'GET', url });
  return {
    status: res.statusCode,
    contentType: res.headers['content-type'],
    body: res.body,
  };
}

describe.each(
  MODES.flatMap((mode) =>
    [false, true].map((instanceSerializer) => ({ mode, instanceSerializer }))
  )
)(
  'fastify adapter serializes as fastify does (Content-Type from $mode, instance serializer: $instanceSerializer)',
  ({ mode, instanceSerializer }) => {
    it.each(Object.keys(SCHEMAS))('response schema %s', async (name) => {
      const schema = SCHEMAS[name];
      const plain = await serve(schema, instanceSerializer, mode, false);
      const adapted = await serve(schema, instanceSerializer, mode, true);
      const mismatches: string[] = [];
      for (const contentType of CONTENT_TYPES) {
        for (const status of STATUSES) {
          const url = routeFor(contentType, status);
          const expected = await call(plain, url);
          const actual = await call(adapted, url);
          const label = `${JSON.stringify(contentType)} ${status}`;
          const generic =
            actual.status === 500 && actual.body.includes(GENERIC);
          const same = JSON.stringify(actual) === JSON.stringify(expected);
          if (
            failsClosed(
              plain,
              mode,
              contentType,
              keyedFor(schema, status),
              instanceSerializer
            )
          ) {
            if (!generic) {
              mismatches.push(
                `${label}: expected the generic 500, got ${JSON.stringify(actual)}`
              );
            }
          } else if (expected.status === 500) {
            if (!same && !generic) {
              mismatches.push(
                `${label}: fastify refuses (${expected.body}), adapter ${JSON.stringify(actual)}`
              );
            }
          } else if (!same) {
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
      await plain.close();
      await adapted.close();
      expect(mismatches).toEqual([]);
    });
  }
);
