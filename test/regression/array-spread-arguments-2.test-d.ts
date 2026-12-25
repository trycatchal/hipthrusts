// Spreading an array of fragments into HTPipe (more positions).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// Spreading an array of fragments into HTPipe: the array's elements are not folded.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
declare const extras: Array<{ preAuthorize: () => Promise<boolean> }>;

// main: an error too (TS2345, TS2556)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(San, Pre, Tail, ...extras));
declare const needy: Array<{
  finalAuthorize: (c: { principal: User }) => boolean;
}>;

// main: an error too (TS2345, TS2556)
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(San, Pre, Tail, ...needy));
declare const redactors: Array<{ redactResponse: (x: string) => string }>;

// main: an error too (TS2345, TS2556)
// @ts-expect-error - redactResponse takes unsafe as string, but the redactResponse before it returns number; TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.
toExpressHandler(HTPipe(San, Pre, Tail, ...redactors));

describe('array-spread-arguments-2', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
