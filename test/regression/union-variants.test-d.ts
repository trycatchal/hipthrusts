// Union-typed fragments and results in more positions.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import type {
  // compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'HipAdapterGate'.)
  HipAdapterGate,
  // compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'OptionalStagesShape'.)
  OptionalStagesShape,
  HasResponseMeta,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
// (Padding: an argument typed {} is refused, as `flag ? fragment : {}` is
// typed {}, so the padding is a fragment with only a responseMeta object.)
const Pad = { responseMeta: { status: 200 } };
type User = { id: string };
declare const flag: boolean;
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, Pre, Tail);
const unmetFinish = finishPipe(HTPipe(San, Pre), {
  finalAuthorize: (c: { principal: User }) => !!c.principal.id,
  execute: () => 1,
  redactResponse: (x) => x,
});
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it with a compatible type
toExpressHandler(flag ? good : unmetFinish);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type 'void | ({ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execu…
toExpressHandler(flag ? good : (undefined as void));
// main: an error too (TS2345)
// @ts-expect-error - the handler may be null
toExpressHandler(flag ? good : null);
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler({ ...(flag ? good : HTPipe(San, Tail)) });
// main: an error too (TS2345)
// @ts-expect-error - argument 1 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? fragment : {} as {}, which hides the fragment's stages; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
toExpressHandler(HTPipe(San, HTPipe(flag ? Pre : {}, {}), Tail));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - argument 17's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
  HTPipe(
    San,
    Pre,
    Pad,
    Pad,
    Pad,
    Pad,
    Pad,
    Pad,
    // compiles (main: TS2554 Expected 0-8 arguments, but got 17.)
    Pad,
    Pad,
    Pad,
    Pad,
    Pad,
    Pad,
    Pad,
    Pad,
    flag ? Tail : { execute: () => 1 }
  )
);
// generic wrapper with union
function wrap<
  T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
>(h: T) {
  return toExpressHandler(h);
}
wrap(flag ? good : good);
// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it with a compatible type
wrap(flag ? good : unmetFinish);
// a stage typed as union of async/sync inside union member
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
  flag
    ? good
    : HTPipe(
        San,
        // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
        {
          preAuthorize: (() => true) as
            | (() => boolean)
            | (() => Promise<boolean>),
        },
        Tail
      )
);

describe('union-variants', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
