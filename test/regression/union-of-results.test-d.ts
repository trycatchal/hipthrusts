// A union of two pipe results (e.g. picked by a feature flag).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// A union of two pipe results (e.g. picked by a feature flag) is checked as one merged state.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
const noPre = HTPipe(San, Tail);
const asyncPre = HTPipe(San, { preAuthorize: async () => true }, Tail);
const unmet = HTPipe(
  San,
  { preAuthorize: () => true },
  {
    finalAuthorize: (c: { principal: User }) => !!c.principal.id,
    execute: () => 1,
    redactResponse: (x: number) => x,
  }
);
declare const flag: boolean;
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(flag ? good : noPre);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(flag ? good : asyncPre);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(flag ? good : unmet);
// re-piped union
// main: an error too (TS2345)
// @ts-expect-error - argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(HTPipe(flag ? good : noPre, {}));

describe('union-of-results', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
