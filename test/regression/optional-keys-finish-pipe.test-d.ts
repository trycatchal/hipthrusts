// Optional context keys with finishPipe and in short pipes.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const s = { sanitizeInputs: () => ({ id: 'x' }) };
const pipe = HTPipe(s, { preAuthorize: () => true });
const fin = (c: { revoked?: boolean }) => !c.revoked;
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize reads ctx.revoked, but no stage that runs before finalAuthorize provides it with a compatible type
  finishPipe(pipe, {
    finalAuthorize: fin,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// optional key in a 2-fragment pipe
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(
    {
      sanitizeInputs: () => ({}),
      preAuthorize: (c: { revoked?: boolean }) => !c.revoked,
    },
    {
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);
// optional key in a 1-fragment config through HTPipe
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe({
    sanitizeInputs: () => ({}),
    preAuthorize: (c: { revoked?: boolean }) => !c.revoked,
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x: number) => x,
  })
);

describe('optional-keys-finish-pipe', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
