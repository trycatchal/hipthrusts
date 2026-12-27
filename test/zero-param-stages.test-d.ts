// Type-level tests for piping stage functions that declare no context
// parameter (e.g. `preAuthorize: () => true`, a common no-op fragment).
// `Parameters<() => x>[0]` is `undefined`, and intersecting it into the merged
// stage's context used to collapse that context to `never`, so the piped
// handler was rejected by every adapter.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, NoopFinalAuth, NoopPreAuth } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

const Tail = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const Head = { sanitizeInputs: () => ({}), preAuthorize: () => true };
const Rest = { execute: () => 1, redactResponse: (x: number) => x };

describe('zero-parameter stages in HTPipe', () => {
  it('preAuthorize: a zero-param left stage merges like a declared empty context', () => {
    toExpressHandler(
      HTPipe(
        { preAuthorize: () => true },
        { preAuthorize: () => ({ p1: 1 }) },
        Tail
      )
    );
    toExpressHandler(
      HTPipe(
        { preAuthorize: (_ctx: {}) => true },
        { preAuthorize: () => ({ p1: 1 }) },
        Tail
      )
    );

    const piped = HTPipe(
      { preAuthorize: () => true },
      { preAuthorize: () => ({ p1: 1 }) }
    );
    expectTypeOf<
      Parameters<(typeof piped)['preAuthorize']>[0]
    >().not.toBeNever();
  });

  it('preAuthorize: zero-param on both sides, and on one side only', () => {
    toExpressHandler(
      HTPipe({ preAuthorize: () => true }, { preAuthorize: () => true }, Tail)
    );
    toExpressHandler(
      HTPipe(
        { preAuthorize: () => ({ p1: 1 }) },
        { preAuthorize: () => true },
        Tail
      )
    );
    toExpressHandler(
      HTPipe(
        { preAuthorize: (_ctx: {}) => ({ p1: 1 }) },
        { preAuthorize: () => true },
        Tail
      )
    );
  });

  it('a stage after two zero-param ones still needs its keys provided', () => {
    const Z = { preAuthorize: () => true };
    toExpressHandler(
      // @ts-expect-error - nothing provides `ambient` (no extractAmbient)
      HTPipe(
        Z,
        Z,
        { preAuthorize: (c: { ambient: { u: string } }) => !!c.ambient },
        Tail
      )
    );
  });

  it('finalAuthorize: a zero-param left stage does not poison the merged context', () => {
    toExpressHandler(
      HTPipe(
        Head,
        { finalAuthorize: () => true },
        { finalAuthorize: () => ({ f1: 1 }) },
        Rest
      )
    );

    const piped = HTPipe(
      { finalAuthorize: () => true },
      { finalAuthorize: () => ({ f1: 1 }) }
    );
    expectTypeOf<
      Parameters<(typeof piped)['finalAuthorize']>[0]
    >().not.toBeNever();
  });

  it('loadResources: a zero-param left stage does not poison the merged context', () => {
    toExpressHandler(
      HTPipe(
        Head,
        { loadResources: () => ({ a: 1 }) },
        { loadResources: () => ({ b: 1 }) },
        Tail
      )
    );

    const piped = HTPipe(
      { loadResources: () => ({ a: 1 }) },
      { loadResources: () => ({ b: 1 }) }
    );
    expectTypeOf<
      Parameters<(typeof piped)['loadResources']>[0]
    >().not.toBeNever();
    expectTypeOf<
      Awaited<ReturnType<(typeof piped)['loadResources']>>
    >().toMatchObjectType<{ a: number; b: number }>();
  });

  it('extractAmbient and extractInputs: zero-param left stages merge', () => {
    toExpressHandler(
      HTPipe(
        { extractAmbient: () => ({ a: 1 }) },
        { extractAmbient: () => ({ b: 1 }) },
        Tail,
        { preAuthorize: () => true }
      )
    );
    toExpressHandler(
      HTPipe(
        { extractInputs: () => ({ a: 1 }) },
        { extractInputs: () => ({ b: 1 }) },
        Tail,
        { preAuthorize: () => true }
      )
    );
  });

  it('sanitize/execute/redact clash checks accept a zero-param stage on the right (3+ fragments)', () => {
    const End = { redactResponse: (x: number) => x };
    HTPipe({ sanitizeInputs: () => ({}) }, { sanitizeInputs: () => ({}) }, End);
    HTPipe({ execute: () => 1 }, { execute: () => 2 }, End);
    HTPipe({ redactResponse: () => 1 }, { redactResponse: () => 2 }, End);
    toExpressHandler(
      HTPipe(
        { sanitizeInputs: () => ({}), preAuthorize: () => true },
        { sanitizeInputs: () => ({}), finalAuthorize: () => true },
        Rest
      )
    );
  });

  it('a chain led by a zero-param stage accepts further stages (4+ fragments, nested)', () => {
    const S = { sanitizeInputs: () => ({}) };
    const E = { execute: () => 1 };
    const R = { redactResponse: () => 1 };
    const End = { redactResponse: (x: number) => x };
    HTPipe(S, S, S, End);
    HTPipe(E, E, E, End);
    HTPipe(R, R, R, End);
    HTPipe(S, HTPipe(S, S), End);
    HTPipe(E, HTPipe(E, E), End);
  });

  it('an async preAuthorize after zero-param ones is still rejected', () => {
    const Z = { preAuthorize: () => true };
    toExpressHandler(HTPipe(Z, Z, { preAuthorize: () => false }, Tail));
    toExpressHandler(
      // @ts-expect-error - HipPreAuthorizeMustBeSync: the collapsed context
      // used to make the merge drop this stage, so it compiled
      HTPipe(Z, Z, { preAuthorize: async () => false }, Tail)
    );
  });

  it("a union stage with one zero-param member, on the left of a merge, keeps the other member's requirement", () => {
    const pre = (() => true) as
      | (() => boolean)
      | ((c: { ambient: { u: string } }) => boolean);
    toExpressHandler(
      // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
      HTPipe({ preAuthorize: pre }, { preAuthorize: () => true }, Tail)
    );
    const load = (() => ({ a: 1 })) as
      | (() => { a: number })
      | ((c: { missing: number }) => { a: number });
    toExpressHandler(
      // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
      HTPipe(
        Head,
        // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
        { loadResources: load },
        { loadResources: () => ({ b: 1 }) },
        { finalAuthorize: () => true },
        Rest
      )
    );
  });

  it('the Noop helpers, which declare a parameter, compose as they did', () => {
    toExpressHandler(
      HTPipe(NoopPreAuth(), { preAuthorize: () => ({ p1: 1 }) }, Tail)
    );
    toExpressHandler(
      HTPipe(Head, NoopFinalAuth(), { finalAuthorize: () => ({ f1: 1 }) }, Rest)
    );
  });

  it('a stage typed `never` is still rejected, as before', () => {
    toExpressHandler(
      // @ts-expect-error - and the adapter repeats the sentence
      HTPipe(
        // @ts-expect-error - a `never` stage is not a valid stage
        { preAuthorize: null as never },
        { preAuthorize: () => true },
        Tail
      )
    );
  });

  it('a later stage still needs its keys provided', () => {
    toExpressHandler(
      HTPipe(
        Head,
        { loadResources: () => ({ a: 1 }) },
        { loadResources: () => ({ b: 1 }) },
        { finalAuthorize: (ctx: { a: number; b: number }) => ctx.a === ctx.b },
        Rest
      )
    );
    toExpressHandler(
      // @ts-expect-error `missing` is provided by no earlier stage
      HTPipe(
        Head,
        { loadResources: () => ({ a: 1 }) },
        { loadResources: () => ({ b: 1 }) },
        { finalAuthorize: (ctx: { missing: number }) => !!ctx.missing },
        Rest
      )
    );
  });
});
