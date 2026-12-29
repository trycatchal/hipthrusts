// The sentences name the stage that causes the problem: the one whose
// inputs / ambient replaced the lifecycle's (or the one before it of the
// same kind), execute for a responseMeta read, and they say "string |
// undefined" where a key may be undefined, not just "undefined".
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import type { FoldErr } from '../../src/pipe-state.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
// (a same-kind problem is reported at the HTPipe call)
type CallMsg<Ts extends readonly unknown[]> =
  FoldErr<Ts> extends { hipthrusts_error: infer M } ? M : 'ok';

type User = { id: string; org: string };
const Amb = {
  extractAmbient: (): { user: User } => ({ user: { id: 'u', org: 'o' } }),
};
const San = {
  sanitizeInputs: (u: { query: { org?: string } }) => ({
    org: String(u.query.org),
  }),
};
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
declare const admin: boolean;

describe('a stage whose inputs may be undefined', () => {
  it('names that stage, not sanitizeInputs', () => {
    const p = HTPipe(
      Amb,
      San,
      {
        preAuthorize: (c: { inputs: { org: string } }) => ({
          inputs: admin ? { ...c.inputs, all: true } : undefined,
        }),
      },
      {
        loadResources: (c: { inputs: { org: string } }) => ({
          org: c.inputs.org.toUpperCase(),
        }),
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: loadResources reads ctx.inputs as an object, but preAuthorize may return inputs as undefined, and its inputs replaces sanitizeInputs's; return an object in every case">();
  });
});

describe('a same-kind stage that replaces inputs / ambient', () => {
  it('a preAuthorize after one that returns inputs', () => {
    const args = [
      Amb,
      San,
      { preAuthorize: () => ({ inputs: { x: 1 } }) },
      { preAuthorize: (c: { inputs: { org: string } }) => c.inputs.org !== '' },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: preAuthorize reads ctx.inputs.org, but the preAuthorize before it returns inputs without org, and its inputs replaces sanitizeInputs's; return org in that preAuthorize's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key">();
  });
  it('a loadResources after one that returns ambient', () => {
    const args = [
      Amb,
      San,
      { preAuthorize: () => true },
      { loadResources: () => ({ ambient: { r: 1 } }) },
      {
        loadResources: (c: { ambient: { user: User } }) => ({
          uid: c.ambient.user.id,
        }),
      },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: loadResources reads ctx.ambient.user, but the loadResources before it returns ambient without user, and its ambient replaces extractAmbient's; return user in that loadResources's ambient too (ambient: { ...ctx.ambient, … }), or return it under another key">();
  });
  it('a key other than inputs / ambient keeps its sentence', () => {
    const args = [
      Amb,
      San,
      { preAuthorize: () => ({ principal: { id: 'u' } }) },
      {
        preAuthorize: (c: { principal: { role: string } }) =>
          c.principal.role === 'admin',
      },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: preAuthorize reads ctx.principal.role, but the preAuthorize before it provides no such key'>();
  });
});

describe('responseMeta after an execute that replaces inputs / ambient', () => {
  const Front = HTPipe(Amb, San, {
    preAuthorize: () => true,
    finalAuthorize: () => true,
  });
  it('names execute (inputs)', () => {
    const p = HTPipe(
      Front,
      {
        execute: () => ({ inputs: { x: 1 }, ok: true }),
        redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }),
      },
      {
        responseMeta: (c: { inputs: { org: string } }) => ({
          headers: { 'x-org': c.inputs.org },
        }),
      }
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: responseMeta reads ctx.inputs.org, but execute returns inputs without org, and its inputs replaces sanitizeInputs's; return org in execute's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key">();
  });
  it('names execute (ambient)', () => {
    const p = HTPipe(
      Front,
      {
        execute: () => ({ ambient: { r: 1 }, ok: true }),
        redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }),
      },
      {
        responseMeta: (c: { ambient: { user: User } }) => ({
          headers: { 'x-u': c.ambient.user.id },
        }),
      }
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: responseMeta reads ctx.ambient.user, but execute returns ambient without user, and its ambient replaces extractAmbient's; return user in execute's ambient too (ambient: { ...ctx.ambient, … }), or return it under another key">();
  });
  it('an execute that returns inputs in some results only: not "declare it optional"', () => {
    const p = HTPipe(
      Front,
      {
        execute: () => (admin ? { inputs: { x: 1 }, ok: true } : { ok: true }),
        redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }),
      },
      {
        responseMeta: (c: { inputs: { org: string } }) => ({
          headers: { 'x-org': c.inputs.org },
        }),
      }
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: responseMeta reads ctx.inputs.org, but execute returns inputs without org, and its inputs replaces sanitizeInputs's; return org in execute's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key">();
  });
  it('an execute whose other results leave inputs out', () => {
    // (at run time a result without inputs leaves ctx.inputs as it was,
    // but tsc types it `inputs?: undefined` in such a member of a union
    // of object literals: refused, with the fix)
    const p = HTPipe(
      Front,
      {
        execute: () =>
          admin ? { inputs: { org: 'x' }, ok: true } : { ok: true },
        redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }),
      },
      {
        responseMeta: (c: { inputs: { org: string } }) => ({
          headers: { 'x-org': c.inputs.org },
        }),
      }
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: responseMeta reads ctx.inputs, but execute may return inputs as undefined, and its inputs replaces sanitizeInputs's; return inputs in every result">();
  });
  it('accepted when execute keeps the key', () => {
    const p = HTPipe(
      Front,
      {
        execute: (c: { inputs: { org: string } }) => ({
          inputs: { ...c.inputs, x: 1 },
          ok: true,
        }),
        redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }),
      },
      {
        responseMeta: (c: { inputs: { org: string } }) => ({
          headers: { 'x-org': c.inputs.org },
        }),
      }
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
  });
});

describe('a key that may be undefined', () => {
  it('extractInputs: names the whole type', () => {
    const p = HTPipe(
      {
        extractInputs: (c: { headers: { authorization?: string } }) => ({
          token: c.headers.authorization?.slice(7),
        }),
      },
      { sanitizeInputs: (u: { token: string }) => ({ token: u.token.trim() }) },
      { preAuthorize: () => true },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.token as string, but extractInputs returns it as string | undefined'>();
  });
});

describe('an index-signature ctx.inputs / ctx.ambient a stage returned', () => {
  // (it said "declare page in sanitizeInputs's result type", though
  // preAuthorize's inputs replaced sanitizeInputs's)
  const rec = {} as Record<string, string>;
  it('names that stage', () => {
    const p = HTPipe(
      San,
      { preAuthorize: () => ({ inputs: rec }) },
      {
        loadResources: (c: { inputs: { page: string } }) => ({
          p: c.inputs.page,
        }),
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: loadResources reads ctx.inputs.page, but the stages before loadResources provide ctx.inputs as a type with an index signature, which may not have it; declare page in preAuthorize's inputs">();
  });
  it('without such a stage, extractAmbient', () => {
    const p = HTPipe(
      { extractAmbient: () => rec },
      { sanitizeInputs: () => ({}) },
      { preAuthorize: () => true },
      {
        loadResources: (c: { ambient: { user?: number } }) => ({
          p: c.ambient.user,
        }),
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: loadResources reads ctx.ambient.user as number, but the stages before loadResources provide ctx.ambient with an index signature, so user may be there as string; declare user in extractAmbient's result type">();
  });
  it('a stage that returns ambient', () => {
    const p = HTPipe(
      Amb,
      San,
      { preAuthorize: () => ({ ambient: rec }) },
      {
        loadResources: (c: { ambient: { user?: number } }) => ({
          p: c.ambient.user,
        }),
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: loadResources reads ctx.ambient.user as number, but the stages before loadResources provide ctx.ambient with an index signature, so user may be there as string; declare user in preAuthorize's ambient">();
  });
});

describe('an optional reader of a key a replacing stage dropped', () => {
  // (sanitizeInputs declares q; preAuthorize's inputs replaces its inputs)
  const Sq = {
    sanitizeInputs: (u: { query: { q?: string } }): { q?: string } => ({
      q: u.query.q,
    }),
  };
  const Repl = { preAuthorize: () => ({ inputs: { other: 1 } }) };
  const End = {
    finalAuthorize: () => true,
    redactResponse: (u: { q: string }) => u,
  };
  const Sentence =
    "hipthrusts: execute reads ctx.inputs.q, but preAuthorize returns inputs without q, and its inputs replaces sanitizeInputs's; return q in preAuthorize's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key" as const;
  it('names the stage, for q?: T and q: T | undefined', () => {
    const p1 = HTPipe(Sq, Repl, End, {
      execute: (c: { inputs: { q?: string } }) => ({ q: c.inputs.q ?? '' }),
    });
    expectTypeOf<Msg<typeof p1>>().toEqualTypeOf<typeof Sentence>();
    const p2 = HTPipe(Sq, Repl, End, {
      execute: (c: { inputs: { q: string | undefined } }) => ({
        q: c.inputs.q ?? '',
      }),
    });
    expectTypeOf<Msg<typeof p2>>().toEqualTypeOf<typeof Sentence>();
  });
});

describe('responseMeta after an execute that returns any', () => {
  it('names execute', () => {
    // (a res.json(): its keys are spread over the context)
    const fetchJson = async (_url: string): Promise<any> => ({});
    const p = HTPipe(
      San,
      { preAuthorize: () => true },
      {
        finalAuthorize: () => true,
        execute: () => fetchJson('u'),
        redactResponse: (u: unknown) => u,
      },
      {
        responseMeta: (c: { inputs: { org: string } }) => ({
          headers: { 'x-org': c.inputs.org },
        }),
      }
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: responseMeta reads ctx.inputs, but execute returns any, which the lifecycle spreads over the context, so the types can't tell what it holds; give execute a return type">();
  });
});
