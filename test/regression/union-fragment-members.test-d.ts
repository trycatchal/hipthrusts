// A fragment typed as a union of objects, only some of which carry a stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// A fragment typed as a union of objects, only some of which carry a required stage.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const maybeAuth: { preAuthorize: () => true } | {};
declare const maybeFinal: { finalAuthorize: () => true } | { execute: () => 1 };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(HTPipe({ sanitizeInputs: () => ({}) }, maybeAuth, Tail));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
  HTPipe({ sanitizeInputs: () => ({}), preAuthorize: () => true }, maybeFinal, {
    execute: () => 1,
    redactResponse: (x: number) => x,
  })
);
const flag = Math.random() > 0.5;
// realistic: a conditional fragment
const auth = flag ? { preAuthorize: () => true as const } : {};
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(HTPipe({ sanitizeInputs: () => ({}) }, auth, Tail));

describe('union-fragment-members', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
