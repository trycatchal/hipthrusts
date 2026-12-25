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
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, Pre, optAsync, Tail));
// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, Pre, Tail, optNeeds));
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler({ ...HTPipe(San, Pre, Tail), ...optAsync });

describe('optional-stage-fragments', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
