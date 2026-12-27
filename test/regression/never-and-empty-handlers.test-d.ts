// Handlers with nothing in them, and never-typed fragments.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const neverFrag: never;
// main: compiles
// @ts-expect-error - argument 1 is typed never, so it is not a fragment
const p1 = HTPipe(neverFrag);
type P1 = typeof p1;
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const p2 = HTPipe({ sanitizeInputs: () => ({}) }, neverFrag);
// main: compiles
// @ts-expect-error - argument 1 is typed never, so it is not a fragment
toExpressHandler(p1);
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(p2);
// main: TS2322 Type '() => {}' is not assignable to type '(unsafeInputs: any) => never'.
toExpressHandler(
  // @ts-expect-error - argument 3 is typed never, so it is not a fragment
  HTPipe(
    { sanitizeInputs: () => ({}) },
    { preAuthorize: () => true },
    neverFrag
  )
);
// Contradictory intersection fragment (reduces to never)
type A = { kind: 'a'; sanitizeInputs: () => {} };
type B = { kind: 'b' };
declare const ab: A & B;
// main: TS2345 Argument of type '{ extractAmbient: never; } & { extractInputs: never; } & { saniti…
// @ts-expect-error - argument 1 is typed never, so it is not a fragment
toExpressHandler(HTPipe(ab, { execute: () => 1 }));
const show: P1 = null!;

describe('never-and-empty-handlers', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
