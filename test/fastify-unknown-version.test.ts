// The Fastify adapter serializes by the rules of the Fastify 5 version it
// runs on, read from `fastify.version`. When that can't be read as 5.x
// (missing, unparseable, another major), a JSON body whose serialization
// depends on those rules fails closed with the generic 500: one sent with a
// Content-Type already set, and one the route's response schema for the
// status, keyed by content type, applies to. The rest (no Content-Type and
// no keyed schema) is serialized as Fastify would, by Fastify.
//
// This spoofs the adapter app's reported version on a real Fastify and
// compares it with a plain Fastify handler on the same (real) version:
// every case is either the same response, the generic 500 where the
// adapter fails closed (or where Fastify answers a 500 too), and never a
// body with what a schema would have stripped when Fastify didn't send it.
import fastify, { FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import { INTERNAL_ERROR_MESSAGE } from '../src/errors';
import { toFastifyHandler } from '../src/fastify';

const BODY = { ok: true, secret: 'LEAK' };
const GENERIC = JSON.stringify({ error: INTERNAL_ERROR_MESSAGE });
const okOnly = { type: 'object', properties: { ok: { type: 'boolean' } } };
const keyed = (byType: Record<string, object>) => ({
  content: Object.fromEntries(
    Object.entries(byType).map(([type, schema]) => [type, { schema }])
  ),
});

const SCHEMAS: Record<string, Record<string, unknown> | undefined> = {
  none: undefined,
  plain200: { 200: okOnly },
  plain2xx: { '2xx': okOnly },
  keyed200: { 200: keyed({ 'application/json': okOnly }) },
  keyedStar: { 200: keyed({ '*/*': okOnly }) },
  keyedVendor: {
    200: keyed({
      'application/vnd.api+json': okOnly,
      'application/json': okOnly,
    }),
  },
  keyed2xx: { '2xx': keyed({ 'application/json': okOnly }) },
  keyedDefault: {
    default: keyed({ 'application/json': okOnly, '*/*': okOnly }),
  },
  keyedText: { 200: keyed({ 'text/plain': okOnly, '*/*': okOnly }) },
  keyedUpper: { 200: keyed({ 'APPLICATION/JSON': okOnly }) },
  keyedBare: { 200: keyed({ json: okOnly }) },
  mixed: { 200: keyed({ 'application/json': okOnly }), '2xx': okOnly },
};
// The keyed ones apply at status 200.
const KEYED_AT_200 = new Set(
  Object.keys(SCHEMAS).filter(
    (name) => name.startsWith('keyed') || name === 'mixed'
  )
);

// undefined: no Content-Type set.
const CONTENT_TYPES: Array<string | undefined> = [
  undefined,
  'json',
  'application/json',
  'application/json;',
  'application/json; charset=utf-8',
  'application/json; charset="utf-8"',
  'APPLICATION/JSON',
  'Application/Json; x=y',
  ' application/json',
  'application/json ; charset=utf-8',
  'application/vnd.api+json',
  'Application/Vnd.Api+Json;q=1',
  'application/problem+json',
  'text/json',
  'text/plain',
  'text/plain; charset=utf-8',
  'text/plain; profile=json',
  'text/plain;json',
  'text/json; x',
  'application/jsonx',
  'application/json; x=',
  'application/json; x="a;b"',
  'application/json; x="a\\\\b"',
  '*/*',
  'application/*',
  'application/json, text/plain',
  'json; charset=utf-8',
];

type Mode = 'responseMeta' | 'onRequest' | 'preSerialization';
const MODES: Mode[] = ['responseMeta', 'onRequest', 'preSerialization'];

const contentTypeOf = (url: string) => CONTENT_TYPES[Number(url.split('/')[2])];

async function serve(
  schema: Record<string, unknown> | undefined,
  instanceSerializer: boolean,
  mode: Mode,
  reportedVersion: { value: unknown } | undefined
) {
  const app = fastify();
  if (reportedVersion) {
    Object.defineProperty(app, 'version', {
      configurable: true,
      get: () => reportedVersion.value,
    });
  }
  if (instanceSerializer) {
    app.setReplySerializer((payload) => JSON.stringify({ inst: payload }));
  }
  const fromUrl = (url: string, wanted: Mode) =>
    mode === wanted ? contentTypeOf(url) : undefined;
  app.addHook('onRequest', async (req, reply) => {
    const contentType = fromUrl(req.url, 'onRequest');
    if (contentType !== undefined) {
      reply.header('content-type', contentType);
    }
  });
  app.addHook('preSerialization', async (req, reply, payload) => {
    const contentType = fromUrl(req.url, 'preSerialization');
    if (contentType !== undefined) {
      reply.header('content-type', contentType);
    }
    return payload;
  });
  const routeOptions = schema ? { schema: { response: schema } } : {};
  CONTENT_TYPES.forEach((contentType, i) => {
    const fromHandler = mode === 'responseMeta' ? contentType : undefined;
    app.get(
      `/x/${i}`,
      routeOptions,
      reportedVersion
        ? toFastifyHandler({
            sanitizeInputs: (input: unknown) => input,
            preAuthorize: () => true,
            finalAuthorize: () => true,
            execute: () => BODY,
            redactResponse: (u: unknown) => u,
            responseMeta: {
              headers:
                fromHandler === undefined
                  ? undefined
                  : { 'Content-Type': fromHandler },
            },
          } as any)
        : async (_req, reply) => {
            if (fromHandler !== undefined) {
              reply.header('content-type', fromHandler);
            }
            return BODY;
          }
    );
  });
  await app.ready();
  return app;
}

async function call(app: FastifyInstance, url: string) {
  const res = await app.inject({ method: 'GET', url });
  return {
    status: res.statusCode,
    contentType: res.headers['content-type'],
    body: res.body,
  };
}

describe.each([
  { reported: undefined },
  { reported: '6.0.0' },
  { reported: 'v5.3.0' },
])('fastify adapter on a version reported as $reported', ({ reported }) => {
  it.each(
    MODES.flatMap((mode) =>
      [false, true].map((instanceSerializer) => ({ mode, instanceSerializer }))
    )
  )(
    'fails closed where the rules matter (Content-Type from $mode, instance serializer: $instanceSerializer)',
    async ({ mode, instanceSerializer }) => {
      const mismatches: string[] = [];
      const leaks: string[] = [];
      for (const [name, schema] of Object.entries(SCHEMAS)) {
        const plain = await serve(schema, instanceSerializer, mode, undefined);
        const adapted = await serve(schema, instanceSerializer, mode, {
          value: reported,
        });
        for (let i = 0; i < CONTENT_TYPES.length; i++) {
          const contentType = CONTENT_TYPES[i];
          const expected = await call(plain, `/x/${i}`);
          const actual = await call(adapted, `/x/${i}`);
          const label = `${name} ${JSON.stringify(contentType)}`;
          const generic =
            actual.status === 500 && actual.body.includes(GENERIC);
          const same = JSON.stringify(actual) === JSON.stringify(expected);
          const mustFailClosed =
            (mode !== 'preSerialization' && contentType !== undefined) ||
            (KEYED_AT_200.has(name) && !instanceSerializer);
          if (
            mustFailClosed
              ? !generic
              : !same && !(expected.status === 500 && generic)
          ) {
            mismatches.push(
              `${label}: fastify ${JSON.stringify(expected)}, adapter ${JSON.stringify(actual)}`
            );
          }
          if (actual.body.includes('LEAK') && !expected.body.includes('LEAK')) {
            leaks.push(label);
          }
        }
        await plain.close();
        await adapted.close();
      }
      expect(leaks).toEqual([]);
      expect(mismatches).toEqual([]);
    }
  );
});

it('honors a serializer set on the reply whatever the reported version', async () => {
  const app = fastify();
  Object.defineProperty(app, 'version', {
    configurable: true,
    get: () => undefined,
  });
  app.addHook('preHandler', async (_req, reply) => {
    reply.header('content-type', 'application/json');
    reply.serializer(() => '{"perReply":true}');
  });
  app.get(
    '/x',
    { schema: { response: SCHEMAS.keyed200 } },
    toFastifyHandler({
      sanitizeInputs: (input: unknown) => input,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => BODY,
      redactResponse: (u: unknown) => u,
    } as any)
  );
  const res = await app.inject({ method: 'GET', url: '/x' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ perReply: true });
});
