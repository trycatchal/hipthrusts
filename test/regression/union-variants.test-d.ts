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
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(HTPipe(San, HTPipe(flag ? Pre : {}, {}), Tail));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - the handler has no finalAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
  HTPipe(
    San,
    Pre,
    {},
    {},
    {},
    {},
    {},
    {},
    // compiles (main: TS2554 Expected 0-8 arguments, but got 17.)
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    {},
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
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
  flag
    ? good
    : HTPipe(
        San,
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
