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

  it('has the same type as HTPipe(x, {})', () => {
    expectTypeOf(HTPipe(F1)).toEqualTypeOf(HTPipe(F1, {}));
    expectTypeOf(HTPipe(F2)).toEqualTypeOf(HTPipe(F2, {}));
    expectTypeOf(HTPipe(Tail)).toEqualTypeOf(HTPipe(Tail, {}));
  });
});
