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
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(HTPipe(San, Pre, Tail, ...extras));
declare const needy: Array<{
  finalAuthorize: (c: { principal: User }) => boolean;
}>;

// main: an error too (TS2345, TS2556)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(HTPipe(San, Pre, Tail, ...needy));
declare const redactors: Array<{ redactResponse: (x: string) => string }>;

// main: an error too (TS2345, TS2556)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(HTPipe(San, Pre, Tail, ...redactors));

describe('array-spread-arguments-2', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
