// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';

declare const flag: boolean;
const San = { sanitizeInputs: () => ({}) };
const a = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }),
});
const b = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
});
const c = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'c' } }) });
const d = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'c' } }),
  finalAuthorize: () => ({ z: 1 }),
});
// (left out: refused here, argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// htpipe-rejects: inline
HTPipeWithInfer(flag ? a : c, { finalAuthorize: (ctx) => !!ctx.principal.id });
// (left out: refused here, argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// (left out: refused here, argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
const ab = flag ? a : b;
// (dropped: refused as union-fragment)
describe('union-then-inline', () => {
  it('type-checks as recorded', () => {});
});
