// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe, HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

declare const flag: boolean;
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
const asUser = { preAuthorize: () => ({ role: 'user' as const }) };
// a union fragment, then an inline stage
// (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// two loaders
const loadA = { loadResources: () => ({ doc: { id: 'a' } as User }) };
const loadB = { loadResources: () => ({ doc: { id: 'b' } as User, extra: 1 }) };
const loadC = { loadResources: () => ({ other: 1 }) };
// (left out: refused here, argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// (dropped: refused as union-fragment, follow-on)
describe('union-then-inline-2', () => {
  it('type-checks as recorded', () => {});
});
