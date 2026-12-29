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
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, { preAuthorize: fo }, Fin));
// unknown-typed stage
declare const unk: unknown;
// main: an error too (TS2322, TS2345)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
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
    // @ts-expect-error - redactResponse's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
    {
      finalAuthorize: () => true,
      execute: () => ({ x: 1 }),
      // main: TS2353 Object literal may only specify known properties, and 'x' does not exist in type '(…
      redactResponse: { x: 1 },
    }
  )
);
// stage typed as a symbol, a string
// main: an error too (TS2322, TS2345)
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, { preAuthorize: 'yes' as const }, Fin));
// etag non-function
// main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…
// @ts-expect-error - etag's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, { preAuthorize: () => true }, Fin, { etag: 5 }));
// a stage that is an object with a call signature AND is a union with undefined
declare const maybe: (() => boolean) | undefined;
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, { preAuthorize: maybe }, Fin));
// an authorizer returning a string or a number (a 500 at run time: only
// true and an object pass, and a falsy value denies)
// main: compiles
// @ts-expect-error - preAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)
toExpressHandler(HTPipe(San, { preAuthorize: () => 'yes' }, Fin));
// main: compiles
HTPipe(
  San,
  { preAuthorize: () => true },
  // @ts-expect-error - finalAuthorize may return number, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)
  { ...Fin, finalAuthorize: async () => 1 }
);
// (a falsy '' or 0, as from `token && { scope }`, denies as false does)
declare const token: string;
declare const count: number;
toExpressHandler(
  HTPipe(San, { preAuthorize: () => token && { scope: token } }, Fin)
);
toExpressHandler(HTPipe(San, { preAuthorize: () => count && { count } }, Fin));

// a context parameter typed as an array (it was refused with the
// index-signature sentence, which spoke of zod's .passthrough())
HTPipe(
  San,
  { preAuthorize: () => true },
  // @ts-expect-error - finalAuthorize's context parameter is typed as an array, but the lifecycle passes finalAuthorize one context object: type it as an object type with the keys finalAuthorize reads
  { ...Fin, finalAuthorize: (c: string[]) => c.length > 0 }
);

describe('stage-values', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
