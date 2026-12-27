// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  HTPipe,
  finishPipe,
  HTPipeWithInfer,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string; role: string };
declare function v<T>(): T;
declare function verify(token: string): User;
const Amb = {
  extractAmbient: (raw: { req: { headers: { authorization?: string } } }) => ({
    token: raw.req.headers.authorization,
  }),
};
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const NotBanned = FinalAuthorize(
  (c: { principal: User }) => c.principal.role !== 'banned'
);
const NotBlocked = FinalAuthorize((c: { blocked: boolean }) => !c.blocked);
const front = HTPipe(San, { preAuthorize: () => ({ principal: v<User>() }) });
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(Amb, San, { preAuthorize: (c: { ambient: { token?: string } }) => c.ambient.token && { principal: verify(c.ambient.token) }, finalAuthorize: (c) => c.principal.role !== 'banned' }, Ok));
describe('falsy-guarded-results', () => {
  it('type-checks as recorded', () => {});
});
