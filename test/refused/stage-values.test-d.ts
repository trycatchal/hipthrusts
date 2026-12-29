// REFUSED CASES from test/regression/stage-values.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
// overloaded function
declare function ovl(ctx: { inputs: { a: number } }): boolean;
declare function ovl(ctx: { inputs: { a: number } }, extra: number): boolean;
// class constructor
class C {
  constructor(_c: unknown) {}
}
// Function
declare const fnT: Function;
// any-typed stage
declare const anyS: any;
toExpressHandler(HTPipe(San, { preAuthorize: anyS }, Fin)); // refused: any-stage
// function | object union
declare const fo: (() => boolean) | { no: 1 };
// unknown-typed stage
declare const unk: unknown;
// stage needing a missing key, typed as callable object
declare const callableBad: { (ctx: { user: string }): boolean; label: string };
// generic function stage
const gen = <C extends { inputs: { a: number } }>(ctx: C) => ctx.inputs.a > 0;
// a stage that is an object with a call signature AND is a union with undefined
declare const maybe: (() => boolean) | undefined;
