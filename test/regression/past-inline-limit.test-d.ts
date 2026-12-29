// Problems in calls with more than 16 arguments.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
// (Padding: an argument typed {} is refused, as `flag ? fragment : {}` is
// typed {}, so the padding is a fragment with only a responseMeta object.)
const E = { responseMeta: { status: 200 } };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
declare const arr: Array<{ preAuthorize: () => boolean }>;
const p1 = HTPipe(
  // main: compiles
  // @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
  San,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  E,
  Rest,
  E,
  // compiles (main: TS2556 A spread argument must either have a tuple type or be passed to a rest parameter.)
  ...arr
);
// main: TS2554 Expected 0-8 arguments, but got 17.
// @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
const p2 = HTPipe(San, E, E, E, E, E, E, E, E, E, E, E, E, E, E, Rest, {
  sanitizeInputs: (u: { s: string }) => u,
});
// main: TS2554 Expected 0-8 arguments, but got 17.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
const p3 = HTPipe(San, E, E, E, E, E, E, E, E, E, E, E, E, E, E, Rest, {
  preAuthorize: 5,
});
// main: an error too (TS2345)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(p1);
// main: an error too (TS2345)
// @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
toExpressHandler(p2);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(p3);
// compiles (main: TS2554 Expected 0-8 arguments, but got 17.)
const p4 = HTPipe(San, E, E, E, E, E, E, E, E, E, E, E, E, E, E, Rest, E);
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; } & NonStageKeys<PipedPas…)
toExpressHandler(p4);
// main: TS2554 Expected 0-8 arguments, but got 17.
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
const p5 = HTPipe(San, E, E, E, E, E, E, E, E, E, E, E, E, E, E, Rest, {
  preAuthorize: (_c: unknown, tok: string) => tok.length > 0,
});

describe('past-inline-limit', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
