// Type-level tests: a one-argument HTPipe partial composes like HTPipe(x, {}).
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type User = { id: string };
const F1 = {
  loadResources: (ctx: { principal: User }) => ({
    thing: { ownerId: ctx.principal.id },
  }),
};
const F2 = {
  extractAmbient: () => ({ user: { id: 'u' } as User }),
  sanitizeInputs: () => ({}),
  preAuthorize: (ctx: { ambient: { user: User } }) => ({
    principal: ctx.ambient.user,
  }),
};
// A pipe's stages, without its type-only state.
declare function stages<T>(pipe: T): Omit<T, '~hipState'>;
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

describe('HTPipe with one argument', () => {
  it('composes flat', () => {
    expectTypeOf(toExpressHandler(HTPipe(F1, F2, Tail))).toBeFunction();
  });

  it('a two-fragment partial composes', () => {
    expectTypeOf(toExpressHandler(HTPipe(HTPipe(F1, Tail), F2))).toBeFunction();
  });

  it('a one-argument partial composes like the flat pipe', () => {
    expectTypeOf(toExpressHandler(HTPipe(HTPipe(F1), F2, Tail))).toBeFunction();
  });

  it('a complete one-argument handler is accepted by an adapter', () => {
    expectTypeOf(
      toExpressHandler(
        HTPipe({
          sanitizeInputs: () => ({}),
          preAuthorize: () => true,
          ...Tail,
        })
      )
    ).toBeFunction();
  });

  // (HTPipe(x, {}) also records, in its state, that an argument is typed
  // {}, which only the "no stage provides it" sentences read: TypeScript
  // types `flag ? fragment : {}` as {})
  it('has the same stages as HTPipe(x, {})', () => {
    expectTypeOf(stages(HTPipe(F1))).toEqualTypeOf(stages(HTPipe(F1, {})));
    expectTypeOf(stages(HTPipe(F2))).toEqualTypeOf(stages(HTPipe(F2, {})));
    expectTypeOf(stages(HTPipe(Tail))).toEqualTypeOf(stages(HTPipe(Tail, {})));
  });
});
