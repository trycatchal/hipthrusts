// A handler that lacks a required stage, next to one that has them all.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const h = HTPipe(
  { sanitizeInputs: () => ({}), preAuthorize: () => true },
  {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x: number) => x,
  }
);
toExpressHandler(h);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
  HTPipe(
    { sanitizeInputs: () => ({}) },
    {
      execute: () => 1,
      redactResponse: (x: number) => x,
      finalAuthorize: () => true,
    }
  )
);

describe('missing-stage-basic', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
