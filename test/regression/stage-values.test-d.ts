// Stage values of many types: callables, overloads, classes, Function, unions.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.
/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const f: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Fin = {
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
// callable object with extra props (valid on main?)
declare const callable: {
  (ctx: { inputs: { a: number } }): boolean;
  label: string;
};
toExpressHandler(HTPipe(San, { preAuthorize: callable }, Fin));
// overloaded function
declare function ovl(ctx: { inputs: { a: number } }): boolean;
declare function ovl(ctx: { inputs: { a: number } }, extra: number): boolean;
toExpressHandler(HTPipe(San, { preAuthorize: ovl }, Fin));
// class constructor
class C {
  constructor(_c: unknown) {}
}
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; } & { finalAuthorize: () …; TS2322 Type 'typeof C' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, { preAuthorize: C }, Fin));
// Function
declare const fnT: Function;
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; } & { finalAuthorize: () …; TS2322 Type 'Function' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, { preAuthorize: fnT }, Fin));
// any-typed stage
declare const anyS: any;
// function | object union
declare const fo: (() => boolean) | { no: 1 };
// main: an error too (TS2322, TS2345)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage; TS2322 Type '{ no: 1; } | (() => boolean)' is not assignable to type '({ no: 1; } | (() => boolean)) & (Slot<{…
toExpressHandler(HTPipe(San, { preAuthorize: fo }, Fin));
// unknown-typed stage
declare const unk: unknown;
// main: an error too (TS2322, TS2345)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage; TS2322 Type 'unknown' is not assignable to type 'Slot<{ inputs: { a: number; }; defer: Defer; }, never> | unde…
toExpressHandler(HTPipe(San, { preAuthorize: unk }, Fin));
// stage needing a missing key, typed as callable object
declare const callableBad: { (ctx: { user: string }): boolean; label: string };
// main: compiles
// @ts-expect-error - preAuthorize reads ctx.user, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(San, { preAuthorize: callableBad }, Fin));
// generic function stage
const gen = <C extends { inputs: { a: number } }>(ctx: C) => ctx.inputs.a > 0;
toExpressHandler(HTPipe(San, { preAuthorize: gen }, Fin));
// function typed with wrong arity: execute taking 2 required params
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute requires more than one argument, but the lifecycle calls it with one
  HTPipe(
    San,
    { preAuthorize: () => true },
    // main: compiles
    // @ts-expect-error - execute requires more than one argument, but the lifecycle calls it with one
    {
      finalAuthorize: () => true,
      // compiles (main: TS2322 Type '(a: unknown, b: string) => { x: number; }' is not assignable to type '(contex…)
      execute: (a: unknown, b: string) => ({ x: 1 }),
      redactResponse: (u: { x: number }) => u,
    }
  )
);
// redactResponse: non-function
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
  HTPipe(
    San,
    { preAuthorize: () => true },
    {
      finalAuthorize: () => true,
      execute: () => ({ x: 1 }),
      // main: TS2353 Object literal may only specify known properties, and 'x' does not exist in type '(…
      // @ts-expect-error - TS2322 Type '{ x: number; }' is not assignable to type '({ x: number; } & Function) | ({ x: number; } & ((unsa…
      redactResponse: { x: 1 },
    }
  )
);
// stage typed as a symbol, a string
// main: an error too (TS2322, TS2345)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage; TS2322 Type '"yes"' is not assignable to type '"yes" & (Slot<{ inputs: { a: number; }; defer: Defer; }, never>…
toExpressHandler(HTPipe(San, { preAuthorize: 'yes' as const }, Fin));
// etag non-function
// main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…
// @ts-expect-error - TS2322 Type 'number' is not assignable to type 'number & (Slot<{ inputs: { a: number; }; defer: Defer; }, unkn…
toExpressHandler(HTPipe(San, { preAuthorize: () => true }, Fin, { etag: 5 }));
// a stage that is an object with a call signature AND is a union with undefined
declare const maybe: (() => boolean) | undefined;
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, { preAuthorize: maybe }, Fin));
// a stage returning a non-boolean primitive
toExpressHandler(HTPipe(San, { preAuthorize: () => 'yes' }, Fin));

describe('stage-values', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
