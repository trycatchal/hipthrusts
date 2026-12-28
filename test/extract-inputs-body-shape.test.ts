// A handler whose extractInputs hands the request body through
// (`({ body }) => body`) lets the client pick the shape of what it returns.
// A JSON array or primitive is then the client's bad input: a 422 with the
// body any input-validation failure gets, never the 500 an app bug gets.
// What a JSON body can't be (a class instance, a Map) is still an app bug.
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { HipBadInputs, HipInternal, HTPipeWithInfer } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';
import { toFastifyHandler } from '../src/fastify.js';
import { toHonoHandler } from '../src/hono.js';
import { toNextHandler } from '../src/next.js';
import { toTrpcProcedure } from '../src/trpc.js';

const loose = (x: unknown): any => x;

const rest = {
  sanitizeInputs: (u: any) => {
    if (typeof u?.name !== 'string') {
      throw new Error('bad');
    }
    return { name: u.name };
  },
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c: any) => c.inputs,
  redactResponse: (x: unknown) => x,
};
const passBody = { ...rest, extractInputs: ({ body }: any) => body };
class Session {
  constructor(public userId: string) {}
  get role() {
    return 'admin';
  }
}
const appBugs: Array<[string, () => unknown]> = [
  ['a class instance', () => new Session('u1')],
  ['a Map', () => new Map([['name', 'x']])],
];
const BAD_BODY = { error: 'User input sanitization failure' };

type Send = (
  handler: unknown,
  body: string,
  onError: (e: unknown) => void
) => Promise<{ status: number; json: unknown }>;

const viaExpress: Send = async (handler, body, onError) => {
  const app = express();
  app.use(express.json({ strict: false }));
  app.post('/x', toExpressHandler(loose(handler), { onError }));
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/x`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
    return { status: res.status, json: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
};
const viaHono: Send = async (handler, body, onError) => {
  const app = new Hono();
  app.post('/x', toHonoHandler(loose(handler), { onError }));
  const res = await app.request('/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
  });
  return { status: res.status, json: await res.json() };
};
const viaFastify: Send = async (handler, body, onError) => {
  const app = fastify();
  app.post('/x', toFastifyHandler(loose(handler), { onError }));
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/x',
      headers: { 'content-type': 'application/json' },
      payload: body,
    });
    return { status: res.statusCode, json: res.json() };
  } finally {
    await app.close();
  }
};
const viaNext: Send = async (handler, body, onError) => {
  const route = toNextHandler(loose(handler), { onError });
  const res = await route(
    new NextRequest('http://localhost/x', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    }),
    { params: Promise.resolve({}) } as any
  );
  return { status: res.status, json: await res.json() };
};

const adapters: Array<[string, Send]> = [
  ['express', viaExpress],
  ['hono', viaHono],
  ['fastify', viaFastify],
  ['next', viaNext],
];

// The same handler as one HTPipeWithInfer of two fragments, so the chained
// extractInputs (assemble's) sees the body first.
const chained = loose(HTPipeWithInfer)(
  { extractInputs: ({ body }: any) => body },
  { extractInputs: () => ({}), ...rest }
);

for (const [adapter, send] of adapters) {
  describe(`${adapter}: extractInputs handing the body through`, () => {
    for (const [what, handler] of [
      ['one handler', passBody],
      ['a chained extractInputs', chained],
    ] as const) {
      it(`${what}: a plain object body is a 200`, async () => {
        const errors: unknown[] = [];
        const res = await send(handler, '{"name":"x"}', (e) => errors.push(e));
        expect(res).toEqual({ status: 200, json: { name: 'x' } });
        expect(errors).toEqual([]);
      });

      for (const body of ['["x"]', '"x"', '[1]', '7', 'true']) {
        it(`${what}: a JSON ${body} body is a 422, as bad inputs`, async () => {
          const errors: unknown[] = [];
          const res = await send(handler, body, (e) => errors.push(e));
          expect(res).toEqual({ status: 422, json: BAD_BODY });
          expect(errors).toHaveLength(1);
          expect(errors[0]).toBeInstanceOf(HipBadInputs);
          expect((errors[0] as HipBadInputs).kind).toBe('badInputs');
        });
      }
    }

    for (const [what, value] of appBugs) {
      it(`extractInputs returning ${what} is still a 500, as an app bug`, async () => {
        const errors: unknown[] = [];
        const res = await send(
          { ...rest, extractInputs: value },
          '{"name":"x"}',
          (e) => errors.push(e)
        );
        expect(res.status).toBe(500);
        expect(errors).toHaveLength(1);
        expect(errors[0]).toBeInstanceOf(HipInternal);
        expect((errors[0] as HipInternal).kind).toBe('internal');
      });
    }
  });
}

describe('trpc: extractInputs handing the input through', () => {
  // (tRPC lifecycle errors reject the procedure; onError sees only
  // post-response ones, so the rejection is the evidence here)
  const fromInput = { ...rest, extractInputs: (input: any) => input.value };

  it('a plain object is merged and runs', async () => {
    await expect(
      toTrpcProcedure(loose(fromInput))({
        ctx: {},
        input: { value: { name: 'x' } },
      })
    ).resolves.toMatchObject({ name: 'x' });
  });

  for (const value of [['x'], [1]]) {
    it(`an array (${JSON.stringify(value)}) is bad inputs`, async () => {
      await expect(
        toTrpcProcedure(loose(fromInput))({ ctx: {}, input: { value } })
      ).rejects.toMatchObject({
        kind: 'badInputs',
        message: 'User input sanitization failure',
      });
    });
  }

  it('a string is bad inputs (sanitizeInputs gets it, as before, and refuses it)', async () => {
    await expect(
      toTrpcProcedure(loose(fromInput))({ ctx: {}, input: { value: 'x' } })
    ).rejects.toMatchObject({ kind: 'badInputs' });
  });

  it('a chained extractInputs returning an array is bad inputs', async () => {
    const pipe = loose(HTPipeWithInfer)(
      { extractInputs: (input: any) => input.value },
      { extractInputs: () => ({}), ...rest }
    );
    await expect(
      toTrpcProcedure(pipe)({ ctx: {}, input: { value: ['x'] } })
    ).rejects.toMatchObject({ kind: 'badInputs' });
  });

  for (const [what, value] of appBugs) {
    it(`extractInputs returning ${what} is still internal`, async () => {
      await expect(
        toTrpcProcedure(loose({ ...rest, extractInputs: value }))({
          ctx: {},
          input: { name: 'x' },
        })
      ).rejects.toBeInstanceOf(HipInternal);
    });
  }
});
