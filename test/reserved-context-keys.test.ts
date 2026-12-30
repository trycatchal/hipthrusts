// `defer`, `inputs` and `ambient` are provided by the lifecycle: a
// preAuthorize, loadResources or finalAuthorize contribution may not replace
// them (a 500 before any later stage runs), while execute's result, which is
// response data, may hold keys of those names without replacing them on the
// final context.
import express from 'express';
import { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import { executeHipthrustable, withDefaultImplementations } from '../src/core';
import { HipInternal } from '../src/errors';
import { toExpressHandler } from '../src/express';
import { HTPipe } from '../src/index';

const STAGES = ['preAuthorize', 'loadResources', 'finalAuthorize'] as const;
const KEYS = ['inputs', 'ambient'] as const;

const SANITIZED = { id: 'a1' };
const AMBIENT = { admin: false };

function handler(h: Record<string, unknown>, later = vi.fn()) {
  return withDefaultImplementations({
    extractAmbient: () => AMBIENT,
    extractInputs: () => ({ id: 'a1' }),
    sanitizeInputs: (i: any) => ({ id: String(i.id) }),
    preAuthorize: () => true,
    loadResources: (ctx: any) => {
      later('loadResources', ctx);
      return {};
    },
    finalAuthorize: (ctx: any) => {
      later('finalAuthorize', ctx);
      return true;
    },
    execute: (ctx: any) => {
      later('execute', ctx);
      return { ok: true };
    },
    redactResponse: (u: any) => u,
    ...h,
  } as any);
}

const replacement = (key: (typeof KEYS)[number]) =>
  key === 'inputs' ? { id: { $ne: null } } : { admin: true };

const LATER: Record<(typeof STAGES)[number], string[]> = {
  preAuthorize: ['loadResources', 'finalAuthorize', 'execute'],
  loadResources: ['finalAuthorize', 'execute'],
  finalAuthorize: ['execute'],
};

describe('reserved context keys in the core lifecycle', () => {
  describe.each(STAGES)('%s', (stage) => {
    it.each(KEYS)(
      'a contribution named `%s` is a HipInternal, and no later stage runs',
      async (key) => {
        const later = vi.fn();
        const error = await executeHipthrustable(
          handler(
            {
              [stage]: (ctx: any) => {
                later(stage, ctx);
                return { [key]: replacement(key) };
              },
            },
            later
          ) as any,
          {}
        ).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(HipInternal);
        expect((error as HipInternal).detail).toEqual({
          reason: `${stage} returned the reserved context key "${key}"`,
        });
        const ran = later.mock.calls.map(([name]) => name);
        for (const name of LATER[stage]) {
          expect(ran).not.toContain(name);
        }
      }
    );

    it.each(KEYS)(
      'an any-typed stage returning `%s` (past the types) still fails',
      async (key) => {
        const stageFn: any = async () => ({ [key]: replacement(key) });
        const sync: any = () => ({ [key]: replacement(key) });
        const error = await executeHipthrustable(
          handler({
            [stage]: stage === 'preAuthorize' ? sync : stageFn,
          }) as any,
          {}
        ).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(HipInternal);
      }
    );

    it.each(KEYS)(
      'composed by HTPipe, a first part returning `%s` fails before the second part runs',
      async (key) => {
        const second = vi.fn(() => ({ other: 1 }));
        const pipe = (HTPipe as any)(
          {
            extractAmbient: () => AMBIENT,
            extractInputs: () => ({ id: 'a1' }),
            sanitizeInputs: (i: any) => ({ id: String(i.id) }),
          },
          { [stage]: () => ({ [key]: replacement(key) }) },
          { [stage]: second },
          {
            ...(stage === 'preAuthorize' ? {} : { preAuthorize: () => true }),
            ...(stage === 'finalAuthorize'
              ? {}
              : { finalAuthorize: () => true }),
            execute: () => ({ ok: true }),
            redactResponse: (u: any) => u,
          }
        );
        const error = await executeHipthrustable(
          withDefaultImplementations(pipe) as any,
          {}
        ).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(HipInternal);
        expect((error as HipInternal).detail).toEqual({
          reason: `${stage} returned the reserved context key "${key}"`,
        });
        expect(second).not.toHaveBeenCalled();
      }
    );
  });

  it('other keys still pass through, and later stages see the sanitized inputs', async () => {
    const later = vi.fn();
    const result = await executeHipthrustable(
      handler(
        { loadResources: () => ({ doc: { inputs: 'nested is fine' } }) },
        later
      ) as any,
      {}
    );
    expect(result.response).toEqual({ ok: true });
    const [, execCtx] = later.mock.calls.find(([n]) => n === 'execute')!;
    expect(execCtx.inputs).toEqual(SANITIZED);
    expect(execCtx.ambient).toBe(AMBIENT);
    expect(execCtx.doc).toEqual({ inputs: 'nested is fine' });
  });

  it("execute's result may hold `inputs`/`ambient`: it is the response, and the final context keeps the lifecycle's own", async () => {
    const result = await executeHipthrustable(
      handler({
        execute: () => ({ inputs: ['x', 'y'], ambient: 'data', n: 1 }),
      }) as any,
      {}
    );
    expect(result.response).toEqual({
      inputs: ['x', 'y'],
      ambient: 'data',
      n: 1,
    });
    expect(result.context.inputs).toEqual(SANITIZED);
    expect(result.context.ambient).toBe(AMBIENT);
    expect(result.context.defer).toBeTypeOf('function');
    expect(result.context.n).toBe(1);
  });
});

async function get(h: unknown, options: Record<string, unknown> = {}) {
  const app = express();
  app.get('/x', toExpressHandler(h as any, options as any));
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/x`);
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('reserved context keys through the express adapter', () => {
  it.each(STAGES.flatMap((s) => KEYS.map((k) => [s, k] as const)))(
    '%s returning `%s` answers 500, and execute never runs',
    async (stage, key) => {
      const execute = vi.fn(() => ({ ok: true }));
      const { status, body } = await get(
        handler({
          [stage]: () => ({ [key]: replacement(key) }),
          execute,
        }),
        { onError: () => {} }
      );
      expect(status).toBe(500);
      expect(JSON.stringify(body)).not.toContain('$ne');
      expect(execute).not.toHaveBeenCalled();
    }
  );

  it('execute returning `inputs` answers 200 with it, and responseMeta sees the sanitized ctx.inputs', async () => {
    const seen: unknown[] = [];
    const { status, body } = await get(
      {
        ...handler({ execute: () => ({ inputs: ['x'], n: 1 }) }),
        responseMeta: (ctx: any) => {
          seen.push(ctx.inputs, ctx.ambient);
          return { headers: { 'x-id': ctx.inputs.id } };
        },
      },
      {}
    );
    expect(status).toBe(200);
    expect(body).toEqual({ inputs: ['x'], n: 1 });
    expect(seen).toEqual([SANITIZED, AMBIENT]);
  });
});
