// The sentence for a key read with the wrong type names that key and both
// types also when the reader declares it optional, or reads a key typed
// any that a result may lack, and never says "reads X as an object, but
// … provide it as an object". And union data read through an optional key
// is accepted by a chained stage as it is by a context reader: a member
// without the key is a result without it, which the optional key handles.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

const San = { sanitizeInputs: (u: unknown) => ({}), preAuthorize: () => true };
const User = {
  extractAmbient: (raw: unknown) => ({ user: true }) as { user: boolean },
};
const Req = { extractAmbient: (raw: unknown) => ({ reqId: 'r1' }) };
const Exec = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
type UserMsg =
  'hipthrusts: finalAuthorize reads ctx.ambient.user as an object, but the stages before finalAuthorize provide it as boolean';

describe('a key read with the wrong type', () => {
  it('names the key when the reader declares it optional', () => {
    const OptReader = {
      finalAuthorize: (c: { ambient: { user?: { role: 'member' } } }) =>
        c.ambient.user?.role !== 'member',
    };
    const one = HTPipe(San, User, OptReader, Exec);
    const two = HTPipe(San, User, Req, OptReader, Exec);
    const merged = HTPipe(
      San,
      { extractAmbient: (raw: unknown) => ({ user: true, reqId: 'x' }) },
      OptReader,
      Exec
    );
    expectTypeOf<Msg<typeof one>>().toEqualTypeOf<UserMsg>();
    expectTypeOf<Msg<typeof two>>().toEqualTypeOf<UserMsg>();
    expectTypeOf<Msg<typeof merged>>().toEqualTypeOf<UserMsg>();
    const inputs = HTPipe(
      { sanitizeInputs: (u: unknown) => ({ n: 1 }), preAuthorize: () => true },
      { finalAuthorize: (c: { inputs: { n?: { k: 1 } } }) => true },
      Exec
    );
    expectTypeOf<
      Msg<typeof inputs>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.inputs.n as an object, but the stages before finalAuthorize provide it as number'>();
  });

  it('names a key typed any that some result lacks', () => {
    const pipe = HTPipe(
      {
        sanitizeInputs: (
          u: unknown
        ): { kind: 'a'; id: string } | { kind: 'b' } => ({ kind: 'b' }),
        preAuthorize: () => true,
      },
      { finalAuthorize: (c: { inputs: { id: any } }) => true },
      Exec
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.inputs.id, but sanitizeInputs may return a result without it; declare it optional in finalAuthorize's context (inputs: { id?: … }) and make finalAuthorize deny when it is missing">();
  });

  it("says the types don't fit where their names would be the same", () => {
    const Tags = {
      sanitizeInputs: (u: unknown) => ({ tags: ['a'] }),
      preAuthorize: () => true,
    };
    const ctx = HTPipe(
      Tags,
      { finalAuthorize: (c: { inputs: { tags: number[] } }) => true },
      Exec
    );
    expectTypeOf<
      Msg<typeof ctx>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.inputs.tags, but the stages before finalAuthorize provide it with a type that isn't assignable to the one read there">();
    const chain = HTPipe(
      Tags,
      // @ts-expect-error - (reported at the call, too)
      { sanitizeInputs: (u: { tags: number[] }) => u },
      { finalAuthorize: () => true },
      Exec
    );
    expectTypeOf<
      Msg<typeof chain>
    >().toEqualTypeOf<"hipthrusts: sanitizeInputs reads unsafeInputs.tags, but the sanitizeInputs before it returns it with a type that isn't assignable to the one read there">();
  });
});

type Payment =
  | { kind: 'card'; last4: string; dryRun: boolean }
  | { kind: 'bank'; iban: string };
const Pay = {
  sanitizeInputs: (u: { body: Payment }): Payment => u.body,
  preAuthorize: () => true,
};
const Final = { finalAuthorize: () => true };

describe('union data read through an optional key by a chained stage', () => {
  it('a later sanitizer', () => {
    const ok = HTPipe(
      Pay,
      {
        sanitizeInputs: (u: { dryRun?: boolean }) => ({
          dry: u.dryRun ?? false,
        }),
      },
      Final,
      Exec
    );
    expectTypeOf<Msg<typeof ok>>().toEqualTypeOf<'ok'>();
    toExpressHandler(ok);
    // the wrong type, a key no result has, a key read as always set
    const wrong = HTPipe(
      Pay,
      // @ts-expect-error - (reported at the call, too)
      { sanitizeInputs: (u: { dryRun?: string }) => ({ d: u.dryRun }) },
      Final,
      Exec
    );
    const none = HTPipe(
      Pay,
      // @ts-expect-error - (reported at the call, too)
      { sanitizeInputs: (u: { zzz?: string }) => ({ d: u.zzz }) },
      Final,
      Exec
    );
    const required = HTPipe(
      Pay,
      // @ts-expect-error - (reported at the call, too)
      { sanitizeInputs: (u: { dryRun: boolean }) => ({ d: u.dryRun }) },
      Final,
      Exec
    );
    expectTypeOf<
      Msg<typeof wrong>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.dryRun as string, but the sanitizeInputs before it returns it as boolean'>();
    expectTypeOf<
      Msg<typeof none>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.zzz, but the sanitizeInputs before it returns no such key'>();
    expectTypeOf<
      Msg<typeof required>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.dryRun, but the sanitizeInputs before it may return a result without it'>();
  });

  it('a redactor after a union execute result, also in an override', () => {
    const exec = (): { kind: 'a'; secret: string } | { kind: 'b' } => ({
      kind: 'b',
    });
    const ok = HTPipe(Pay, Final, {
      execute: exec,
      redactResponse: (u: { secret?: string }) => ({ has: !!u.secret }),
    });
    expectTypeOf<Msg<typeof ok>>().toEqualTypeOf<'ok'>();
    const base = HTPipe(Pay, Final, {
      execute: () => ({ kind: 'b' as const }),
      redactResponse: (u: { secret?: string }) => ({ has: !!u.secret }),
    });
    toExpressHandler(HTPipe({ ...base, execute: exec }));
    const chained = HTPipe(
      Pay,
      Final,
      {
        execute: () => ({ ok: true }),
        redactResponse: (u: { ok: boolean }): { s: string } | { b: 2 } => ({
          b: 2,
        }),
      },
      { redactResponse: (u: { s?: string }) => u }
    );
    expectTypeOf<Msg<typeof chained>>().toEqualTypeOf<'ok'>();
    const wrong = HTPipe(Pay, Final, {
      execute: exec,
      redactResponse: (u: { secret?: number }) => ({ has: !!u.secret }),
    });
    expectTypeOf<
      Msg<typeof wrong>
    >().toEqualTypeOf<'hipthrusts: redactResponse reads unsafe.secret as number, but execute returns it as string'>();
  });
});

describe('a top-level key read as optional with a nested mismatch', () => {
  // (it was "reads ctx.user as an object | undefined, but … provide it as
  // an object", which reads as if undefined were the problem)
  const Front = HTPipe(San, {
    preAuthorize: () => ({ user: { id: 'u' }, n: 1 }),
  });
  const userId =
    'hipthrusts: finalAuthorize reads ctx.user.id as number, but the stages before finalAuthorize provide it as string' as const;
  it('names the nested key and both types', () => {
    const opt = HTPipe(
      Front,
      {
        finalAuthorize: (c: { user?: { id: number } }) => !!c.user,
      },
      Exec
    );
    expectTypeOf<Msg<typeof opt>>().toEqualTypeOf<typeof userId>();
    const orUndef = HTPipe(
      Front,
      {
        finalAuthorize: (c: { user: { id: number } | undefined }) => !!c.user,
      },
      Exec
    );
    expectTypeOf<Msg<typeof orUndef>>().toEqualTypeOf<typeof userId>();
    const hand = {
      ...Front,
      ...Exec,
      finalAuthorize: (c: { user?: { id: number } }) => !!c.user,
    };
    // (piped: an adapter takes only a pipe)
    expectTypeOf<Msg<ReturnType<typeof HTPipe<[typeof hand]>>>>().toEqualTypeOf<
      typeof userId
    >();
  });
  it('names the type without undefined for a primitive', () => {
    const p = HTPipe(
      Front,
      { finalAuthorize: (c: { n?: string }) => !!c.n },
      Exec
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.n as string, but the stages before finalAuthorize provide it as number'>();
  });
  it('does the same in execute and responseMeta', () => {
    const ex = HTPipe(
      Front,
      { finalAuthorize: () => true },
      {
        execute: (c: { user?: { id: number } }) => ({ ok: !!c.user }),
        redactResponse: (u: { ok: boolean }) => u,
      }
    );
    expectTypeOf<
      Msg<typeof ex>
    >().toEqualTypeOf<'hipthrusts: execute reads ctx.user.id as number, but the stages before execute provide it as string'>();
    const meta = HTPipe(Front, { finalAuthorize: () => true }, Exec, {
      responseMeta: (c: { user?: { id: number } }) => ({
        status: c.user ? 200 : 201,
      }),
    });
    expectTypeOf<
      Msg<typeof meta>
    >().toEqualTypeOf<'hipthrusts: responseMeta reads ctx.user.id as number, but the stages before responseMeta provide it as string'>();
  });
});
