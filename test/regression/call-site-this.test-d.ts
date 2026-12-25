// The call-site checks reported on the HTPipe name, called in several ways.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import * as ht from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
declare const nev: never;
// never-typed argument
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const p1 = HTPipe(San, nev, Rest);
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const p2 = ht.HTPipe(San, nev, Rest);
const lib = { HTPipe };
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const p3 = lib.HTPipe(San, nev, Rest);
const { HTPipe: H } = lib;
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const p4 = H(San, nev, Rest);
// main: TS2554 Expected 9 arguments, but got 4.
// @ts-expect-error - TS2555 Expected at least 18 arguments, but got 4.
const p5 = HTPipe.call(undefined, San, nev, Rest);
// main: an error too (TS2345)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
const p6 = HTPipe.apply(undefined, [San, nev, Rest]);
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
// @ts-expect-error - TS2555 Expected at least 17 arguments, but got 3.; HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
const p7 = HTPipe.bind(undefined)(San, nev, Rest);
// main: an error too (TS2345)
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(p1);
// main: an error too (TS2345)
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(p2);
// main: an error too (TS2345)
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(p3);
// main: an error too (TS2345)
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(p4);
// main: an error too (TS2345)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(p5);
// main: an error too (TS2345)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(p6);
// main: an error too (TS2345)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(p7);
// valid calls through the same routes
const v2 = ht.HTPipe(San, Rest);
const v3 = lib.HTPipe(San, Rest);
// main: TS2554 Expected 9 arguments, but got 3.
// @ts-expect-error - TS2555 Expected at least 18 arguments, but got 3.
const v5 = HTPipe.call(undefined, San, Rest);
// main: compiles
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
const v7 = HTPipe.bind(null);
const v8 = [San].map((f) => HTPipe(f, Rest));
toExpressHandler(v2);
toExpressHandler(v3);
class K {
  HTPipe = HTPipe;
  m() {
    // main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
    // @ts-expect-error - argument 2 is typed never, so it is not a fragment
    return this.HTPipe(San, nev, Rest);
  }
}

describe('call-site-this', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
