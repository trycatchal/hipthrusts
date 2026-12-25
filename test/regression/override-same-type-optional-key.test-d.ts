// An override typed like the pipe's stage that reads an optional key.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const p = HTPipe(
  San,
  { preAuthorize: () => ({ principal: { id: 'u' } as User }) },
  {
    finalAuthorize: (c: { principal: User }) => !!c.principal.id,
    execute: () => 1,
    redactResponse: (x: number) => x,
  }
);
type FA = (typeof p)['finalAuthorize'];
// override whose type is mutually assignable with FA but also reads an optional key nothing provides
// compiles (main: TS2345 Argument of type '{ finalAuthorize: (c: { principal: User; revoked?: boolean; }) =>…)
toExpressHandler({
  ...p,
  // main: compiles
  // @ts-expect-error - finalAuthorize reads ctx.revoked, but no stage that runs before finalAuthorize provides it
  finalAuthorize: (c: { principal: User; revoked?: boolean }) => !c.revoked,
});
// control: the same stage as a fragment
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize reads ctx.revoked, but no stage that runs before finalAuthorize provides it
  HTPipe(p, {
    finalAuthorize: (c: { principal: User; revoked?: boolean }) => !c.revoked,
  })
);

describe('override-same-type-optional-key', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
