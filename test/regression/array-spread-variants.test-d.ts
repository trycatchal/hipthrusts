// Array spreads and tuple spreads into HTPipe and finishPipe.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
declare const ro: readonly { preAuthorize: () => Promise<boolean> }[];
declare const vt: [
  typeof San,
  ...{ preAuthorize: () => Promise<boolean> }[],
  typeof Tail,
];
declare const vt2: [
  typeof San,
  typeof Pre,
  typeof Tail,
  ...{ preAuthorize: () => Promise<boolean> }[],
];
declare const opt: [
  typeof San,
  typeof Pre,
  typeof Tail,
  { preAuthorize: () => Promise<boolean> }?,
];
// main: an error too (TS2345, TS2556)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(San, Pre, Tail, ...ro));
// main: an error too (TS2345, TS2556)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(...vt));
// main: an error too (TS2345, TS2556)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(...vt2));
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2345 Argument of type '{ preAuthorize: () => Promise<boolean>; } | undefined' is not assignable to parameter…
toExpressHandler(HTPipe(...opt));
toExpressHandler(
  // main: TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
  finishPipe(HTPipe(San, ...ro), {
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// main: TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(HTPipe(San, ...ro), Pre, Tail));

describe('array-spread-variants', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
