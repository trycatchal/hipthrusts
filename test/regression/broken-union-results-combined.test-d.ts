// Two pipe results with union-member problems, combined.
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
const RedNeedsZ = { redactResponse: (u: { z: number }) => u };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenA = HTPipe(SanA, flag ? SanNeedsS : SanNeedsT, Pre, Fin, Red1);
// @ts-expect-error - argument 5's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenB = HTPipe(SanA, Pre, Fin, Red1, flag ? RedNeedsY : RedNeedsZ);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(brokenA);
// main: compiles
// @ts-expect-error - argument 5's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(brokenB);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(Object.assign({}, brokenA, brokenB));
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const both = HTPipe(brokenA, brokenB);
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(both);
// main: compiles
// @ts-expect-error - argument 5's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler({ ...brokenA, ...brokenB });
type M<T> = T extends { hipthrusts_broken_pipe: infer X } ? X : 'NOMARK';
type Both = typeof both;
// main: an error too (TS2322)
// @ts-expect-error - argument 5's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const x1: M<Both> = 'show';
// main: an error too (TS2322)
// @ts-expect-error - TS2322 Type '"show"' is not assignable to type '"NOTNEVER"'.
const x2: [Both] extends [never] ? 'NEVER' : 'NOTNEVER' = 'show';
type AB = ReturnType<typeof Object.assign<{}, typeof brokenA, typeof brokenB>>;
// main: an error too (TS2322)
// @ts-expect-error - TS2322 Type '"show"' is not assignable to type '"NOTNEVER"'.
const x3: [AB] extends [never] ? 'NEVER' : 'NOTNEVER' = 'show';

describe('broken-union-results-combined', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
