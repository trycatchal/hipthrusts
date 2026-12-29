// Two pipe results with different problems combined in one handler.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const SanA = { sanitizeInputs: () => ({ a: 1 }) };
const SanNeedsS = { sanitizeInputs: (u: { s: string }) => u };
const SanNeedsT = { sanitizeInputs: (u: { t: string }) => u };
const Red1 = {
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
const RedNeedsY = { redactResponse: (u: { y: number }) => u };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
// union-typed second argument: both members break the sanitizer chain
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenA = HTPipe(SanA, flag ? SanNeedsS : SanNeedsT, Pre, Fin, Red1);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.y, but the redactResponse before it returns no such key
const brokenB = HTPipe(SanA, Pre, Fin, Red1, flag ? RedNeedsY : RedNeedsY);
// non-union broken pipes
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
const nbA = HTPipe(SanA, SanNeedsS, Pre, Fin, Red1);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.y, but the redactResponse before it returns no such key
const nbB = HTPipe(SanA, Pre, Fin, Red1, RedNeedsY);
type TA = typeof brokenA;
type TB = typeof brokenB;
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(brokenA);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.y, but the redactResponse before it returns no such key
toExpressHandler(brokenB);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const both = HTPipe(brokenA, brokenB);
const t: [typeof both] extends [never] ? 'NEVER' : 'not never' = 'not never';
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(both);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(Object.assign({}, brokenA, brokenB));
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
toExpressHandler(Object.assign({}, nbA, nbB));
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
const both2 = HTPipe(nbA, nbB);
// main: an error too (TS2345)
// @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
toExpressHandler(both2);

describe('broken-results-combined', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
