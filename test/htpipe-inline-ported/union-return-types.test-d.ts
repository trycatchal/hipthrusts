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
const San = { sanitizeInputs: () => ({ q: 's' }) };
const Pre = { preAuthorize: () => true };
const loadA = { loadResources: () => ({ doc: 1 }) };
const loadB = { loadResources: () => ({ other: 'x' }) };
const loadC = { loadResources: () => ({ doc: 1, other: 'x' }) };
// (left out: refused here, argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// htpipe-rejects: inline
HTPipeWithInfer(San, Pre, flag ? loadA : loadC, {
  finalAuthorize: (c) => c.inputs.q === 's',
});
const roleA = { preAuthorize: () => ({ role: 'admin' as string }) };
const roleB = { preAuthorize: () => ({ role: 'user' as string }) };
// htpipe-rejects: inline
HTPipeWithInfer(San, flag ? roleA : roleB, {
  finalAuthorize: (c) => c.role === 'admin',
});
describe('union-return-types', () => {
  it('type-checks as recorded', () => {});
});
