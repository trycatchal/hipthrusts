import { describe, expect, expectTypeOf, it } from 'vitest';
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

// A real tRPC router: the procedure's output is what HipResponseBody types it
// as (test/hip-response-body.test-d.ts checks the types), the redacted
// response.
describe('toTrpcProcedure in a tRPC router', () => {
  const t = initTRPC.create();
  type Row = { id: string; name: string; passwordHash: string };
  const row: Row = { id: 'u', name: 'n', passwordHash: 'h' };
  // A denylist redactor, on purpose: it shows what one sends once execute
  // returns more. (Write allowlists: build a new object.)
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
  // A redactor typed in an earlier pipe, with an earlier stage replaced
  // or added: the inferred execute passes the new user on.
  type User = { id: string; email: string; passwordHash: string };
  const fullUser: User = { id: 'u', email: 'e', passwordHash: 'h' };
  const Me = HTPipeWithInfer(
    HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
    {
      preAuthorize: () => ({ user: { id: 'u', email: 'e' } }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (u) => {
        const { ...safe } = u;
        return safe;
      },
    }
  );
  const { preAuthorize: _p, ...meRest } = Me;
  // (a pipe with no redactor, spread over Me: its phantom state replaces
  // Me's, but Me's redactor is kept)
  const Pre = HTPipeWithInfer({ preAuthorize: () => ({ user: fullUser }) });
  // (another whole pipe with its redactor left out by a rest: the rest keeps
  // that pipe's phantom, but Me's redactor brings its own brand)
  const Other = HTPipeWithInfer(
    HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
    {
      preAuthorize: () => ({ user: fullUser }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (u) => ({ id: u.id }),
    }
  );
  const { redactResponse: _r, ...otherNoRed } = Other;
  // (a pipe whose allowlist redactor has the same type as Me's: what it
  // gives the redactor (the full user) is what tells them apart)
  const Twin = HTPipeWithInfer(
    HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
    {
      preAuthorize: () => ({ user: fullUser }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (u: { id: string; email: string }) => ({
        id: u.id,
        email: u.email,
      }),
    }
  );
  const { redactResponse: _r2, ...twinNoRed } = Twin;
  const router = t.router({
    me: t.procedure.query(toTrpcProcedure(Me)),
    meReplaced: t.procedure.query(
      toTrpcProcedure(
        HTPipeWithInfer(meRest, { preAuthorize: () => ({ user: fullUser }) })
      )
    ),
    meAdded: t.procedure.query(
      toTrpcProcedure(
        HTPipeWithInfer(Me, { loadResources: () => ({ user: fullUser }) })
      )
    ),
    meSpread: t.procedure.query(
      toTrpcProcedure(defineTrpcProcedure({ ...Me, ...Pre }))
    ),
    meOverOther: t.procedure.query(
      toTrpcProcedure(defineTrpcProcedure({ ...Me, ...otherNoRed }))
    ),
    meOverTwin: t.procedure.query(
      toTrpcProcedure(defineTrpcProcedure({ ...Me, ...twinNoRed }))
    ),
    meRefOverTwin: t.procedure.query(
      toTrpcProcedure(
        defineTrpcProcedure({
          ...twinNoRed,
          redactResponse: Me.redactResponse,
        })
      )
    ),
    meByRef: t.procedure.query(
      toTrpcProcedure(
        HTPipeWithInfer(
          HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
          {
            preAuthorize: () => ({ user: fullUser }),
            finalAuthorize: () => true,
            execute: (c) => c.user,
            redactResponse: Me.redactResponse,
          }
        )
      )
    ),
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
    expectTypeOf(out).toEqualTypeOf<{ id: string; name: string }>();
  });

  it('sends what an upstream stage adds through a kept redactor, so its output is unknown', async () => {
    const me = await caller.me();
    expect(me).toEqual({ id: 'u', email: 'e' });
    expectTypeOf(me).toEqualTypeOf<{ id: string; email: string }>();
    // (the redactor's return type says { id; email }, but passwordHash is
    // sent: HipResponseBody is unknown)
    const replaced = await caller.meReplaced();
    expect(replaced).toEqual(fullUser);
    expectTypeOf(replaced).toEqualTypeOf<unknown>();
    const added = await caller.meAdded();
    expect(added).toEqual(fullUser);
    expectTypeOf(added).toEqualTypeOf<unknown>();
    const spread = await caller.meSpread();
    expect(spread).toEqual(fullUser);
    expectTypeOf(spread).toEqualTypeOf<unknown>();
    const overOther = await caller.meOverOther();
    expect(overOther).toEqual(fullUser);
    expectTypeOf(overOther).toEqualTypeOf<unknown>();
    // (Twin's redactor has the same type as Me's, but Me's was typed
    // against a narrower user)
    const overTwin = await caller.meOverTwin();
    expect(overTwin).toEqual(fullUser);
    expectTypeOf(overTwin).toEqualTypeOf<unknown>();
    const refOverTwin = await caller.meRefOverTwin();
    expect(refOverTwin).toEqual(fullUser);
    expectTypeOf(refOverTwin).toEqualTypeOf<unknown>();
    const byRef = await caller.meByRef();
    expect(byRef).toEqual(fullUser);
    expectTypeOf(byRef).toEqualTypeOf<unknown>();
  });

  it("sends a kept redactor's pass-through keys, so its output is unknown", async () => {
    const out = await caller.reset({ id: 'u' });
    expect(out).toEqual({ id: 'u', name: 'n', resetToken: 't' });
    // (the kept redactor's return type says { id; name }, but it sends
    // resetToken: HipResponseBody is unknown, not that narrower type)
    expectTypeOf(out).toBeUnknown();
  });

  it('fails an async redactor (a compile error too)', async () => {
    const asyncRedactor = t.router({
      get: t.procedure.query(
        toTrpcProcedure(
          // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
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

// A redactor typed in a pipe with no extractAmbient (or no sanitizeInputs)
// reused over one that has it: what it passes on now carries `ambient` (or
// `inputs`), so the output is unknown.
describe('a kept redactor over a pipe with more context keys', () => {
  const t = initTRPC.context<{ session: string }>().create();
  type Safe = { id: string; email: string };
  const safeU: Safe = { id: 'u', email: 'e' };
  const Me = HTPipeWithInfer(
    HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
    {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (_u, c) => {
        const { defer: _d, ...rest } = c;
        return rest;
      },
    }
  );
  type MeCtx = Parameters<typeof Me.redactResponse>[1];
  const Twin = HTPipeWithInfer(
    HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
    {
      extractAmbient: (raw: any): {} => raw.ctx,
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (_u: Safe, c: MeCtx) => ({
        inputs: c.inputs,
        user: c.user,
      }),
    }
  );
  const { redactResponse: _r, ...twinNoRed } = Twin;
  const MeNoSan = HTPipeWithInfer({
    preAuthorize: () => ({ user: safeU }),
    finalAuthorize: () => true,
    execute: (c) => c.user,
    redactResponse: (_u, c) => {
      const { defer: _d, ...rest } = c;
      return rest;
    },
  });
  type NoSanCtx = Parameters<typeof MeNoSan.redactResponse>[1];
  const TwinSan = HTPipeWithInfer({
    sanitizeInputs: (u: unknown) => u,
    preAuthorize: () => ({ user: safeU }),
    finalAuthorize: () => true,
    execute: (c) => c.user,
    redactResponse: (_u: Safe, c: NoSanCtx) => ({ user: c.user }),
  });
  const { redactResponse: _r2, ...twinSanNoRed } = TwinSan;
  const router = t.router({
    me: t.procedure.query(toTrpcProcedure(Me)),
    overAmbient: t.procedure.query(
      toTrpcProcedure(defineTrpcProcedure({ ...Me, ...twinNoRed }))
    ),
    refOverAmbient: t.procedure.query(
      toTrpcProcedure(
        defineTrpcProcedure({ ...twinNoRed, redactResponse: Me.redactResponse })
      )
    ),
    overInputs: t.procedure
      .input((v) => v as { secret: string })
      .query(
        toTrpcProcedure(defineTrpcProcedure({ ...MeNoSan, ...twinSanNoRed }))
      ),
  });
  const caller = t.createCallerFactory(router)({ session: 'SECRET' });

  it('sends the ambient a later extractAmbient adds, so its output is unknown', async () => {
    const me = await caller.me();
    expectTypeOf(me).toEqualTypeOf<{ inputs: {}; user: Safe }>();
    const over = await caller.overAmbient();
    expect(over).toEqual({
      inputs: {},
      user: safeU,
      ambient: { session: 'SECRET' },
    });
    expectTypeOf(over).toEqualTypeOf<unknown>();
    const ref = await caller.refOverAmbient();
    expect(ref).toMatchObject({ ambient: { session: 'SECRET' } });
    expectTypeOf(ref).toEqualTypeOf<unknown>();
  });

  it('sends the raw input a later pass-through sanitizeInputs adds, so its output is unknown', async () => {
    const over = await caller.overInputs({ secret: 's' });
    expect(over).toMatchObject({ user: safeU, inputs: { secret: 's' } });
    expectTypeOf(over).toEqualTypeOf<unknown>();
  });
});
