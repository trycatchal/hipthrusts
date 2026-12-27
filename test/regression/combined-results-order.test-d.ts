// Combining broken results in each order.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenU = HTPipe(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  San,
  flag
    ? { sanitizeInputs: (u: { s: string }) => u }
    : { sanitizeInputs: (u: { t: string }) => u },
  Rest
);
// @ts-expect-error - argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenU2 = HTPipe(
  San,
  // compiles (main: TS2345 Argument of type '{ preAuthorize: () => boolean; finalAuthorize: () => boolean; exe…)
  Rest,
  flag
    ? { redactResponse: (u: { y: 1 }) => u }
    : { redactResponse: (u: { z: 1 }) => u }
);
const valid = HTPipe(San, Rest);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(Object.assign({}, valid, brokenU));
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler({ ...valid, ...brokenU });
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler({ ...brokenU, ...valid });
declare const inter: typeof brokenU & typeof brokenU2;
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(inter);
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(HTPipe(brokenU, valid, brokenU2));
// main: an error too (TS2345)
// @ts-expect-error - argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(HTPipe(valid, brokenU2, brokenU));

describe('combined-results-order', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
