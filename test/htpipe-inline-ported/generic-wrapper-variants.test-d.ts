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

const San = { sanitizeInputs: () => ({ a: 1 }) };
const Pre = { preAuthorize: () => true };
// generic over a document type (not a naked fragment)
// htpipe-rejects: inline
function crud<D extends { id: string }>(load: () => Promise<D>) {
  return HTPipeWithInfer(
    San,
    Pre,
    { loadResources: async () => ({ doc: await load() }) },
    {
      finalAuthorize: (c) => !!c.doc.id,
      execute: (c) => c.doc,
      redactResponse: (d) => ({ id: d.id }),
    }
  );
}
// a fragment typed by a generic stage
function withPre<R extends boolean>(f: () => R) {
  return HTPipe(San, { preAuthorize: f });
}
// naked generic fragment
function wrap<T extends { finalAuthorize: () => boolean }>(t: T) {
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  return HTPipe(San, Pre, t);
}
describe('generic-wrapper-variants', () => {
  it('type-checks as recorded', () => {});
});
