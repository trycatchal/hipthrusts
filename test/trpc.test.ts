import { describe, expect, it } from 'vitest';
import { initTRPC } from '@trpc/server';
import { HTPipeWithInfer } from '../src/index';
import { HipForbidden } from '../src/errors';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc';

function baseConfig(overrides: Record<string, any> = {}) {
  return {
    sanitizeInputs: (unsafe: any) => unsafe,
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: (ctx: any) => ({ echoed: ctx.inputs }),
    redactResponse: (unsafe: any) => unsafe,
    ...overrides,
  } as any;
}

describe('defineTrpcProcedure', () => {
  it('is an identity helper for inference-friendly authoring', () => {
    const config = baseConfig();
    expect(defineTrpcProcedure(config)).toBe(config);
  });
});

describe('toTrpcProcedure', () => {
  it('runs the lifecycle and returns the redacted response directly', async () => {
    const procedure = toTrpcProcedure(baseConfig());
    const result = await procedure({ ctx: {}, input: { name: 'hip' } });
    expect(result).toEqual({ echoed: { name: 'hip' } });
  });

  it('hands the parsed input straight to sanitizeInputs by default', async () => {
    let seen: any;
    const procedure = toTrpcProcedure(
      baseConfig({
        sanitizeInputs: (unsafe: any) => (seen = unsafe),
      })
    );
    await procedure({ ctx: {}, input: { id: '7' } });
    expect(seen).toEqual({ id: '7' });
  });

  it('merges a handler extractInputs over an object input', async () => {
    let seen: any;
    const procedure = toTrpcProcedure(
      baseConfig({
        extractInputs: () => ({ extra: true }),
        sanitizeInputs: (unsafe: any) => (seen = unsafe),
      })
    );
    await procedure({ ctx: {}, input: { id: '7' } });
    expect(seen).toEqual({ id: '7', extra: true });
  });

  it('lets a handler extractInputs fully own the result for non-object inputs', async () => {
    let seen: any;
    const procedure = toTrpcProcedure(
      baseConfig({
        extractInputs: (canonical: any) => ({ wrapped: canonical }),
        sanitizeInputs: (unsafe: any) => (seen = unsafe),
      })
    );
    await procedure({ ctx: {}, input: 42 });
    expect(seen).toEqual({ wrapped: 42 });
  });

  it('exposes the tRPC ctx via extractAmbient', async () => {
    let seenAmbient: any;
    const procedure = toTrpcProcedure(
      baseConfig({
        extractAmbient: (raw: any) => ({ user: raw.ctx.user }),
        preAuthorize: (context: any) => {
          seenAmbient = context.ambient;
          return true;
        },
      })
    );
    await procedure({ ctx: { user: 'alice' }, input: {} });
    expect(seenAmbient).toEqual({ user: 'alice' });
  });

  it('rejects with HipForbidden when preAuthorize denies', async () => {
    const procedure = toTrpcProcedure(
      baseConfig({ preAuthorize: () => false })
    );
    await expect(procedure({ ctx: {}, input: {} })).rejects.toThrow(
      HipForbidden
    );
  });

  it('rejects with HipForbidden when finalAuthorize denies', async () => {
    const procedure = toTrpcProcedure(
      baseConfig({ finalAuthorize: () => false })
    );
    await expect(procedure({ ctx: {}, input: {} })).rejects.toThrow(
      HipForbidden
    );
  });

  it('refuses to build a procedure missing a required stage', () => {
    const incomplete = baseConfig();
    delete incomplete.redactResponse;
    expect(() => toTrpcProcedure(incomplete)).toThrow();
  });
});

// A real tRPC router: the procedure's output is what HipResponse types it
// as (test/hip-response.test-d.ts checks the types), the redacted response.
describe('toTrpcProcedure in a tRPC router', () => {
  const t = initTRPC.create();
  type Row = { id: string; name: string; passwordHash: string };
  const row: Row = { id: 'u', name: 'n', passwordHash: 'h' };
  const OmitHash = HTPipeWithInfer({
    sanitizeInputs: (i: { id: string }) => i,
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: (): Row => row,
    redactResponse: (u) => {
      const { passwordHash: _p, ...safe } = u;
      return safe;
    },
  });
  const { execute: _e, ...rest } = OmitHash;
  const router = t.router({
    get: t.procedure
      .input((v) => v as { id: string })
      .query(toTrpcProcedure(OmitHash)),
    reset: t.procedure
      .input((v) => v as { id: string })
      .mutation(
        toTrpcProcedure(
          HTPipeWithInfer(rest, {
            execute: () => ({ ...row, resetToken: 't' }),
          })
        )
      ),
  });
  const caller = t.createCallerFactory(router)({});

  it('returns the redacted response', async () => {
    const out = await caller.get({ id: 'u' });
    expect(out).toEqual({ id: 'u', name: 'n' });
  });

  it("sends a kept omit-style redactor's extra keys, as HipResponse reports", async () => {
    const out = await caller.reset({ id: 'u' });
    expect(out).toEqual({ id: 'u', name: 'n', resetToken: 't' });
    // (typed as optional: the types can't tell an omit-style redactor)
    const token: string | undefined = out.resetToken;
    expect(token).toBe('t');
  });

  it('fails an async redactor (HipResponse types it never)', async () => {
    const asyncRedactor = t.router({
      get: t.procedure.query(
        toTrpcProcedure(
          HTPipeWithInfer({
            sanitizeInputs: (i: unknown) => ({ i }),
            preAuthorize: () => true,
            finalAuthorize: () => true,
            execute: () => row,
            redactResponse: async (u) => ({ id: u.id }),
          })
        )
      ),
    });
    await expect(
      t.createCallerFactory(asyncRedactor)({}).get()
    ).rejects.toMatchObject({ cause: { kind: 'internal' } });
  });

  it('fails closed: a denied authorizer rejects the call', async () => {
    const denied = t.router({
      get: t.procedure.query(
        toTrpcProcedure(
          HTPipeWithInfer(OmitHash, { finalAuthorize: () => false })
        )
      ),
    });
    await expect(t.createCallerFactory(denied)({}).get()).rejects.toMatchObject(
      { cause: expect.any(HipForbidden) }
    );
  });
});
