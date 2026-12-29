// Fragments whose stage is optional.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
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
declare const optAsync: { preAuthorize?: () => Promise<boolean> };
declare const optNeeds: {
  finalAuthorize?: (c: { principal: User }) => boolean;
};
declare const optNeverUndef: { execute?: undefined };
// A stage that may be undefined runs whenever it is set, so it is checked.
// main: compiles
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, optAsync, Tail));
// main: compiles
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, Tail, optNeeds));
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
toExpressHandler({ ...HTPipe(San, Pre, Tail), ...optAsync });

describe('optional-stage-fragments', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
