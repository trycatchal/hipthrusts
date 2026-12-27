// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

// 3 args, an inline stage reads a key that isn't there (a typo)
// htpipe-rejects: inline
toExpressHandler(
  HTPipeWithInfer(
    { sanitizeInputs: () => ({ id: 'x' }) },
    { preAuthorize: () => ({ principal: { id: 'u' } }) },
    {
      // main: compiles
      // @ts-expect-error - TS2551 Property 'principl' does not exist on type '{ inputs: { id: string; }; defer: Defer; princ…
      finalAuthorize: (c) => c.principl.id === c.inputs.id,
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);
// 3 args, inline stage returns wrong type for an annotated redactor
// htpipe-rejects: inline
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
  it('type-checks as recorded', () => {});
});
