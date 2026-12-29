// Spread overrides that replace a stage with a value that isn't a function.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.
/* eslint-disable @typescript-eslint/no-unsafe-function-type */
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Fin = {
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
declare const v1: unknown;
declare const v2: {};
declare const v3: Function;
class C {}
declare const v5: Promise<boolean>;
declare const v6: string | number;
declare const v7: object;
declare const v8: Record<string, unknown>;
declare const v9: boolean | (() => true);
declare const v10: (() => boolean) | null;
declare const v11: symbol;
declare const v12: 1 | 2;
const good = HTPipe(San, { preAuthorize: () => true }, Fin);
// main: TS2322 Type 'unknown' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v1 });
// main: TS2322 Type '{}' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v2 });
// main: TS2322 Type 'Function' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v3 });
// main: TS2322 Type 'typeof C' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: C });
// main: TS2322 Type 'Promise<boolean>' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v5 });
// main: TS2322 Type 'string | number' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v6 });
// main: TS2322 Type 'object' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v7 });
// main: TS2322 Type 'Record<string, unknown>' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v8 });
// main: TS2322 Type 'boolean | (() => true)' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v9 });
// main: TS2322 Type '(() => boolean) | null' is not assignable to type '(context: any) => any'.
// @ts-expect-error - the handler's preAuthorize stage may be undefined (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler({ ...good, preAuthorize: v10 });
// main: TS2322 Type 'symbol' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v11 });
// main: TS2322 Type 'number' is not assignable to type '(context: any) => any'.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, preAuthorize: v12 });
// main: TS2769 No overload matches this call.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
HTPipe(San, { preAuthorize: v1 });
// main: TS2769 No overload matches this call.
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
HTPipe(San, { preAuthorize: v2 });

describe('override-with-non-function', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
