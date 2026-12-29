// The make*HandlerFactory converters and the core entry points.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { makeExpressHandlerFactory } from '../../src/express.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const mk = makeExpressHandlerFactory({});
mk(HTPipe(San, { preAuthorize: () => true }, Tail));
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
mk(HTPipe(San, { preAuthorize: async () => true }, Tail));
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
mk(HTPipe(San, Tail));
// hand-written to core entry points
const hw = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: (c: { doc: string }) => !!c.doc,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '{ sanitizeInputs: () => {}; preAuthorize: () => boolean; finalAuthorize: (c: { doc: s…
withDefaultImplementations(hw);

describe('adapter-factories-and-core', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
