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
const brokenA = HTPipe(SanA, flag ? SanNeedsS : SanNeedsT, Pre, Fin, Red1);
const brokenB = HTPipe(SanA, Pre, Fin, Red1, flag ? RedNeedsY : RedNeedsZ);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.t, but the sanitizeInputs before it returns no such key
toExpressHandler(brokenA);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler(brokenB);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler(Object.assign({}, brokenA, brokenB));
const both = HTPipe(brokenA, brokenB);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler(both);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler({ ...brokenA, ...brokenB });
type M<T> = T extends { hipthrusts_broken_pipe: infer X } ? X : 'NOMARK';
type Both = typeof both;
// main: an error too (TS2322)
// @ts-expect-error - redactResponse reads unsafe.y, but the redactResponse before it returns no such key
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
