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
// @ts-expect-error - TS2345 Argument of type '{ preAuthorize: () => boolean; } | undefined' is not assignable to parameter of type …
HTPipe(San, maybeUndef, Tail);
// main: an error too (TS2322)
// @ts-expect-error - TS2322 Type 'number' is not assignable to type 'number & (Slot<{ inputs: {}; defer: Defer; }, never> | undefin…
HTPipe(San, { preAuthorize: 5 }, Tail);

describe('argument-messages', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
