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

// htpipe-rejects: inline
toExpressHandler(
  // compiles (main: TS2345 Argument of type 'Pick<{ sanitizeInputs: () => { q: string; }; preAuthorize: () => …)
  HTPipeWithInfer({
    sanitizeInputs: () => ({ q: 's' }),
    preAuthorize: () => ({ principal: { id: 'u' } }),
    finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
    execute: (c) => c.principal.id,
    redactResponse: (x) => x,
  })
);
// htpipe-rejects: inline
toExpressHandler(
  HTPipeWithInfer(
    {
      sanitizeInputs: () => ({ q: 's' }),
      preAuthorize: () => ({ principal: { id: 'u' } }),
    },
    {
      finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
      execute: (c) => c.principal.id,
      redactResponse: (x) => x,
    }
  )
);
// (left out: refused here, argument 2 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? …)
// (left out: refused here, argument 2 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? …)
// 17: expect NestCtx error
// (left out: refused here, argument 2 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? …)
describe('many-arguments', () => {
  it('type-checks as recorded', () => {});
});
