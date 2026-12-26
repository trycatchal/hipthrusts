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
// main: compiles (reported at the adapter)
// @ts-expect-error - preAuthorize reads ctx.user as number, but the preAuthorize before it provides it as string
const f1 = finishPipe(base, { preAuthorize: preNum });
// main: an error too (TS2322)
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
const f2 = finishPipe(base, { redactResponse: redS });
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.user as number, but the preAuthorize before it provides it as string
toExpressHandler(f1);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler(f2);
// main: TS2345 Argument of type '{ responseMeta: { status: number; }; __hipTrailingDepNotMet: ["pr…
// @ts-expect-error - preAuthorize reads ctx.user as number, but the preAuthorize before it provides it as string
toExpressHandler({ ...f1, responseMeta: { status: 200 } });
// main: TS2345 Argument of type '{ responseMeta: { status: number; }; sanitizeInputs: () => { q: s…
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler({ ...f2, responseMeta: { status: 200 } });

describe('finish-pipe-same-kind', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
