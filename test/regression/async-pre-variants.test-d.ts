// An async preAuthorize in its various forms (a union of functions, an overload).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// union of functions, one async
declare const u: (() => boolean) | (() => Promise<boolean>);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
toExpressHandler(HTPipe(San, { preAuthorize: u }, Tail));
// overloaded: last overload sync
declare const ov: { (): Promise<boolean>; (c: {}): boolean };
// compiles: a known gap, as on main: only the last overload's return type is checked for a Promise
toExpressHandler(HTPipe(San, { preAuthorize: ov }, Tail));
// generic function
declare const gen: <T>(c: T) => Promise<boolean>;
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, { preAuthorize: gen }, Tail));
// returns PromiseLike
declare const pl: () => PromiseLike<boolean>;
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, { preAuthorize: pl }, Tail));
// boolean | Promise
declare const bp: () => boolean | Promise<boolean>;
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, { preAuthorize: bp }, Tail));
// nested
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(HTPipe(San, { preAuthorize: async () => true }), Tail));
// past 16 args
// (Padding: an argument typed {} is refused, as `flag ? fragment : {}` is
// typed {}, so the padding is a fragment with only a responseMeta object.)
const E = { responseMeta: { status: 200 } };
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
  HTPipe(
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    // compiles (main: TS2554 Expected 0-8 arguments, but got 19.)
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    San,
    { preAuthorize: async () => true },
    Tail
  )
);
// past 16 missing stage
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - the handler has no finalAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
  HTPipe(
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    // compiles (main: TS2554 Expected 0-8 arguments, but got 19.)
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    E,
    San,
    { preAuthorize: () => true },
    { execute: () => 1, redactResponse: (x: number) => x }
  )
);
// finishPipe trailing async
toExpressHandler(
  // main: TS2345 Argument of type 'FinishedPipe<{ sanitizeInputs: () => {}; } & { finalAuthorize: ()…
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but this preAuthorize returns a Promise; move async checks to finalAuthorize
  finishPipe(HTPipe(San, { finalAuthorize: () => true }), {
    // compiles (main: TS2322 Type '() => Promise<boolean>' is not assignable to type '((context: NoInfer<CtxForP…)
    preAuthorize: async () => true,
    execute: () => 1,
    redactResponse: (x: number) => x,
  })
);
// object contribution, async
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, { preAuthorize: async () => ({ a: 1 }) }, Tail));
// any-returning preAuthorize (allowed by design?)
declare const anyRet: () => any;
toExpressHandler(HTPipe(San, { preAuthorize: anyRet }, Tail));

describe('async-pre-variants', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
