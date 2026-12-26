// finishPipe trailing stages of a kind the pipe already has.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ q: 'x' }) };
const base = HTPipe(
  San,
  { preAuthorize: () => ({ user: 'u' }) },
  {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x: number) => ({ n: x }),
  }
);
const preNum = (c: { user: number }) => c.user > 0;
const redS = (r: { s: string }) => r.s;
const f1 = finishPipe(base, { preAuthorize: preNum });
// main: an error too (TS2322)
// @ts-expect-error - TS2322 Type '(r: { s: string; }) => string' is not assignable to type '((unsafe: { n: number; }, context: NoIn…
const f2 = finishPipe(base, { redactResponse: redS });
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.user, but no stage that runs before preAuthorize provides it with a compatible type
toExpressHandler(f1);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler(f2);
// main: TS2345 Argument of type '{ responseMeta: { status: number; }; __hipTrailingDepNotMet: ["pr…
// @ts-expect-error - preAuthorize reads ctx.user, but no stage that runs before preAuthorize provides it with a compatible type
toExpressHandler({ ...f1, responseMeta: { status: 200 } });
// main: TS2345 Argument of type '{ responseMeta: { status: number; }; sanitizeInputs: () => { q: s…
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler({ ...f2, responseMeta: { status: 200 } });

describe('finish-pipe-same-kind', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
