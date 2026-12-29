// Object.assign over a pipe result, and a generic wrapper around an adapter.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'HipAdapterGate'.)
import { HTPipe, HipAdapterGate } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import type { HasResponseMeta } from '../../src/http-adapter.js';
import type { OptionalStagesShape } from '../../src/types.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
// Object.assign keeps the phantom of `good` but replaces the stage at runtime
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(Object.assign({}, good, { preAuthorize: async () => true }));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
  Object.assign({}, good, {
    execute: (c: { principal: User }) => c.principal.id.length,
  })
);
// generic wrapper per CHANGELOG
function wrap<
  T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
>(t: T) {
  return toExpressHandler(t);
}
wrap(good);
// main: compiles
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
wrap(HTPipe(San, { preAuthorize: async () => true }, Tail));
// intersection type annotated
const typed: typeof good & { preAuthorize: () => Promise<boolean> } = null!;
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(typed);

describe('assign-and-generic-wrapper', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
