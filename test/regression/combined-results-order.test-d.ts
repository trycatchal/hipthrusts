// Combining broken results in each order.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
const brokenU = HTPipe(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  San,
  flag
    ? { sanitizeInputs: (u: { s: string }) => u }
    : { sanitizeInputs: (u: { t: string }) => u },
  Rest
);
const brokenU2 = HTPipe(
  San,
  // compiles (main: TS2345 Argument of type '{ preAuthorize: () => boolean; finalAuthorize: () => boolean; exe…)
  Rest,
  flag
    ? { redactResponse: (u: { y: 1 }) => u }
    : { redactResponse: (u: { z: 1 }) => u }
);
const valid = HTPipe(San, Rest);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.t, but the sanitizeInputs before it returns no such key
toExpressHandler(Object.assign({}, valid, brokenU));
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.t, but the sanitizeInputs before it returns no such key
toExpressHandler({ ...valid, ...brokenU });
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.t, but the sanitizeInputs before it returns no such key
toExpressHandler({ ...brokenU, ...valid });
declare const inter: typeof brokenU & typeof brokenU2;
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler(inter);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler(HTPipe(brokenU, valid, brokenU2));
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toExpressHandler(HTPipe(valid, brokenU2, brokenU));

describe('combined-results-order', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
