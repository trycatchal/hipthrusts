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

type User = { id: string; isAdmin: boolean };
// A helper with an if: its return type is a union without the author asking for one.
const requireRole = (role: 'admin' | 'member') =>
  role === 'admin'
    ? {
        preAuthorize: (c: { ambient: { user: User | null } }) =>
          c.ambient.user?.isAdmin
            ? { principal: c.ambient.user, isAdmin: true as const }
            : false,
      }
    : {
        preAuthorize: (c: { ambient: { user: User | null } }) =>
          c.ambient.user ? { principal: c.ambient.user } : false,
      };
const Ambient = {
  extractAmbient: (req: { user: User | null }) => ({ user: req.user }),
};
const San = { sanitizeInputs: () => ({}) };
// htpipe-rejects: inline
const h = toExpressHandler(
  HTPipeWithInfer(Ambient, San, requireRole('admin'), {
    finalAuthorize: () => true,
    execute: (ctx) => ctx.principal.id,
    redactResponse: (id) => ({ id }),
  })
);
void h;
describe('helper-returns-union', () => {
  it('type-checks as recorded', () => {});
});
