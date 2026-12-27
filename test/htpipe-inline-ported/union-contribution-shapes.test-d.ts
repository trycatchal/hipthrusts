// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';

type User = { id: string; isAdmin: boolean };
declare const flag: boolean;
const Ambient = {
  extractAmbient: (req: { user: User | null }) => ({ user: req.user }),
};
const San = { sanitizeInputs: () => ({}) };
// A: principal vs principal+extra (subtype)  -> expect fine
const A = flag
  ? {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user
          ? { principal: c.ambient.user, isAdmin: true as const }
          : false,
    }
  : {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user ? { principal: c.ambient.user } : false,
    };
// htpipe-rejects: inline
HTPipeWithInfer(Ambient, San, A, { finalAuthorize: (c) => !!c.principal });
// B: unrelated contributions
const B = flag
  ? {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user ? { principal: c.ambient.user, adminId: 'x' } : false,
    }
  : {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user ? { principal: c.ambient.user, memberId: 'y' } : false,
    };
// (left out: refused here, argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// C: literal-discriminated
const C = flag
  ? {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user
          ? { principal: c.ambient.user, role: 'admin' as const }
          : false,
    }
  : {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user
          ? { principal: c.ambient.user, role: 'member' as const }
          : false,
    };
// (left out: refused here, argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// D: two different loaders
const D = flag
  ? {
      loadResources: async (c: { inputs: {} }) => ({
        post: { id: '1', draft: true },
      }),
    }
  : {
      loadResources: async (c: { inputs: {} }) => ({
        post: { id: '1' },
        archived: false,
      }),
    };
// (left out: refused here, argument 4's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
describe('union-contribution-shapes', () => {
  it('type-checks as recorded', () => {});
});
