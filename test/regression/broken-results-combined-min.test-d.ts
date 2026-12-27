// The smallest form of combining two broken results.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const SanNeedsS = { sanitizeInputs: (u: { s: string }) => u };
const SanNeedsT = { sanitizeInputs: (u: { t: string }) => u };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
const RedNeedsY = { redactResponse: (u: { y: number }) => u };
const RedNeedsZ = { redactResponse: (u: { z: number }) => u };
// each has a chain mismatch in a union-typed argument (reported only at the adapter)
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenA = HTPipe(San, flag ? SanNeedsS : SanNeedsT, Rest);
// compiles (main: TS2345 Argument of type '{ preAuthorize: () => boolean; finalAuthorize: () => boolean; exe…)
// @ts-expect-error - argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenB = HTPipe(San, Rest, flag ? RedNeedsY : RedNeedsZ);
// main: TS2769 No overload matches this call.
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(HTPipe(brokenA, brokenB));
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(Object.assign({}, brokenA, brokenB));

describe('broken-results-combined-min', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
