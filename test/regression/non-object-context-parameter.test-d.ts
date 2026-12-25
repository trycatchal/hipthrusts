// A stage whose context parameter is typed as a non-object.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
const P = { preAuthorize: () => true };
const F = { finalAuthorize: () => true };
const X = { execute: () => ({ x: 1 }) };
const R = { redactResponse: (u: { x: number }) => u };
// main: compiles
// @ts-expect-error - preAuthorize's context parameter is not typed as an object, but the lifecycle always calls preAuthorize with the context object
toExpressHandler(HTPipe(San, { preAuthorize: (n: number) => n > 0 }, F, X, R));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - loadResources's context parameter is not typed as an object, but the lifecycle always calls loadResources with the context object
  HTPipe(San, P, { loadResources: (n: number) => ({ d: n }) }, F, X, R)
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize's context parameter is not typed as an object, but the lifecycle always calls finalAuthorize with the context object
  HTPipe(San, P, { finalAuthorize: (n: number) => n > 0 }, X, R)
);
// main: an error too (TS2345)
// @ts-expect-error - execute's context parameter is not typed as an object, but the lifecycle always calls execute with the context object
toExpressHandler(HTPipe(San, P, F, { execute: (n: number) => ({ x: n }) }, R));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse's context parameter is not typed as an object, but the lifecycle always calls redactResponse with the context object
  HTPipe(San, P, F, X, {
    redactResponse: (u: { x: number }, n: number) => ({ x: u.x + n }),
  })
);

describe('non-object-context-parameter', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
