// Object.assign of pipe results that make a valid handler.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, Pre, Tail);
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => {}; } & { preAuthorize: () => boolean; } …)
  HTPipe(Object.assign({}, good, HTPipe({ extractAmbient: () => ({}) })))
);
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => {}; } & { preAuthorize: () => boolean; } …)
toExpressHandler(HTPipe(Object.assign({}, HTPipe(San, Pre), HTPipe(Tail))));
const both = Object.assign({}, HTPipe(San, Pre), HTPipe(Tail));
type K = keyof typeof both;

describe('assign-valid', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
