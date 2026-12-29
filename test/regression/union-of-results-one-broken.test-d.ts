// A union of two pipe results, one of which is missing a key it reads.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// A union of two pipe results. `denylist` never provides `blocked`, so its
// finalAuthorize reads undefined and passes. Alone it's rejected; in a union with
// a handler that needs nothing, its need disappears.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Out = { execute: () => 'secret', redactResponse: (x: string) => ({ x }) };
const open = HTPipe(
  San,
  { preAuthorize: () => true, finalAuthorize: () => true },
  Out
);
const denylist = HTPipe(
  San,
  {
    preAuthorize: () => true,
    finalAuthorize: (c: { blocked: boolean }) => !c.blocked,
  },
  Out
);
declare const flag: boolean;
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.blocked, but no stage that runs before finalAuthorize provides it
toExpressHandler(denylist);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.blocked, but no stage that runs before finalAuthorize provides it
toExpressHandler(flag ? open : denylist);

describe('union-of-results-one-broken', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
