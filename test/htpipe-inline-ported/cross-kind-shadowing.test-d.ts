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

type User = { id: string; role: string };
declare function v<T>(): T;
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
const Anon = { loadResources: async () => ({ principal: 'anon' }) };
// controls: these compile
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(San, GivesUser, Anon, { finalAuthorize: (c) => c.principal.length > 0 }, Exec, Red));
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(San, GivesUser, { loadResources: async () => ({ principal: 'anon' }), finalAuthorize: (c) => c.principal.length > 0 }, Exec, Red));
// (dropped: refused as maybe-stage)
describe('cross-kind-shadowing', () => {
  it('type-checks as recorded', () => {});
});
