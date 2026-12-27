// Pipes broken by a union member, finished, overridden and re-piped.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const SanNeedsS = { sanitizeInputs: (u: { s: string }) => u };
const SanNeedsT = { sanitizeInputs: (u: { t: string }) => u };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenA = HTPipe(San, flag ? SanNeedsS : SanNeedsT, Rest);
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const brokenH = HTPipe(San, flag ? SanNeedsS : SanNeedsT, {
  preAuthorize: () => true,
});
toExpressHandler(
  // main: compiles
  // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
  finishPipe(brokenH, {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler({ ...brokenA, preAuthorize: () => true });
toExpressHandler(
  // main: compiles
  // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
  HTPipeWithInfer(brokenH, {
    finalAuthorize: () => true,
    execute: () => 1,
    // (no follow-on error: the stage keeps its context type)
    redactResponse: (x) => x,
  })
);
// CHANGELOG example: union members returning different types
const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
const asMember = { preAuthorize: () => ({ role: 'member' as const }) };
// possibly-undefined argument
declare const maybe: { preAuthorize: () => boolean } | undefined;
// main: an error too (TS2345)
// @ts-expect-error - argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
HTPipe(San, maybe, Rest);
// two broken pipes, one union, combined by spread then adapter
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.y, but the redactResponse before it returns no such key
toExpressHandler({
  ...brokenA,
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse reads unsafe.y, but the redactResponse before it returns no such key
  ...HTPipe(San, Rest, { redactResponse: (u: { y: 1 }) => u }),
});
// broken union pipe with a valid pipe via Object.assign
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(Object.assign({}, brokenA, HTPipe(San, Rest)));
// two union-broken pipes with the SAME sentence via Object.assign
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(Object.assign({}, brokenA, brokenA));

describe('broken-union-results-used', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
