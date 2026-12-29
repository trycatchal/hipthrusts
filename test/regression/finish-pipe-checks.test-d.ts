// finishPipe with pipes that lack what its trailing stages need.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const withPrincipal = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'u' } as User }),
});
const noPrincipal = HTPipe(San, { preAuthorize: () => true });
const noPre = HTPipe(San);
declare const flag: boolean;
toExpressHandler(
  // @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
  finishPipe(flag ? withPrincipal : noPrincipal, {
    // main: an error too (TS2339)
    // @ts-expect-error - TS7006 Parameter 'c' implicitly has an 'any' type.
    finalAuthorize: (c) => !!c.principal.id,
    execute: () => 1,
    // @ts-expect-error - TS7006 Parameter 'x' implicitly has an 'any' type.
    redactResponse: (x) => x,
  })
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
  finishPipe(flag ? withPrincipal : noPre, {
    finalAuthorize: () => true,
    execute: () => 1,
    // @ts-expect-error - TS7006 Parameter 'x' implicitly has an 'any' type.
    redactResponse: (x) => x,
  })
);
// pre-built trailing stage requiring principal, pipe lacks it
const needs = (c: { principal: User }) => !!c.principal.id;
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
  finishPipe(noPrincipal, {
    finalAuthorize: needs,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// trailing handler missing redactResponse
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - the handler has no redactResponse stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
  finishPipe(noPrincipal, { finalAuthorize: () => true, execute: () => 1 })
);
// trailing redactor whose input doesn't accept execute output
toExpressHandler(
  // main: an error too (TS2322, at execute)
  // @ts-expect-error - redactResponse takes unsafe as string, but execute returns number
  finishPipe(noPrincipal, {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x: string) => x,
  })
);
// finishPipe on an async-preAuthorize pipe
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
  finishPipe(HTPipe(San, { preAuthorize: async () => true }), {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// nested HTPipe with problems deep inside
toExpressHandler(
  // main: compiles
  // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
  HTPipe(
    HTPipe(HTPipe(San, { preAuthorize: () => true }), {
      finalAuthorize: () => true,
      execute: () => 1,
    }),
    // main: TS2769 No overload matches this call.
    // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
    HTPipe(
      { redactResponse: (x: number) => String(x) },
      // main: compiles
      // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
      { redactResponse: (y: number) => y }
    )
  )
);
// valid: finishPipe inference works
toExpressHandler(
  finishPipe(withPrincipal, {
    finalAuthorize: (c) => !!c.principal.id,
    execute: (c) => c.principal.id,
    redactResponse: (x) => ({ id: x }),
  })
);

describe('finish-pipe-checks', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
