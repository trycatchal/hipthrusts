// An optional (possibly undefined) fragment argument.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// An optional (possibly undefined) fragment argument.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
declare const maybeAuth: { preAuthorize: () => boolean } | undefined;
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse); TS2345 Argument of type '{ preAuthorize: () => boolean; } | undefined' is not assignable to parameter of type …
toExpressHandler(HTPipe(San, maybeAuth, Tail));
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type 'undefined' is not assignable to parameter of type 'never'.
toExpressHandler(HTPipe(San, undefined, { preAuthorize: () => true }, Tail));

describe('possibly-undefined-fragment', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
