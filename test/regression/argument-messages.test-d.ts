// Messages for an undefined-able argument and a non-function stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
declare const maybeUndef: { preAuthorize: () => boolean } | undefined;
// main: an error too (TS2345)
// @ts-expect-error - argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
HTPipe(San, maybeUndef, Tail);
// main: an error too (TS2322)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
HTPipe(San, { preAuthorize: 5 }, Tail);

describe('argument-messages', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
