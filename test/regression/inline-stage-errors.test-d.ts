// An inline stage that reads a key that isn't there, or returns the wrong type.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
// 3 args, an inline stage reads a key that isn't there (a typo)
toExpressHandler(
  HTPipeWithInfer(
    { sanitizeInputs: () => ({ id: 'x' }) },
    { preAuthorize: () => ({ principal: { id: 'u' } }) },
    {
      // main: compiles
      // @ts-expect-error - TS2551 Property 'principl' does not exist on type '{ inputs: { id: string; }; defer: Defer; principal: { id: s…
      finalAuthorize: (c) => c.principl.id === c.inputs.id,
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);
// 3 args, inline stage returns wrong type for an annotated redactor
toExpressHandler(
  // main: compiles
  // @ts-expect-error - redactResponse takes unsafe as number, but execute returns string
  HTPipeWithInfer(
    { sanitizeInputs: () => ({ id: 'x' }) },
    {
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: (c) => c.inputs.id,
    },
    { redactResponse: (x: number) => x }
  )
);

describe('inline-stage-errors', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
