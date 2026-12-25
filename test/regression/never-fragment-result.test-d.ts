// The result of an HTPipe call given a never-typed fragment.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
declare const neverFrag: never;
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const p2 = HTPipe({ sanitizeInputs: () => ({}) }, neverFrag);
// main: an error too (TS2741)
// @ts-expect-error - TS2741 Property 'a' is missing in type '{ sanitizeInputs: (arg?: unknown) => {}; } & HipPipeState<HTPipeState<…
const x: { a: 1 } = p2;

describe('never-fragment-result', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
