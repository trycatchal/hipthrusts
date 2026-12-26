// Refused: a stage that reads a key under ctx.ambient (or ctx.inputs) as
// optional, where only a fragment the types don't count as a stage would
// provide it: an extractor that may be undefined (`{ extractAmbient?: … }`,
// a spread of `flag ? UserExt : {}`), or a fragment typed {} (TypeScript
// types `flag ? UserExt : {}` as {}, so the extractor isn't in the types
// at all). Refused since c1aa475 (the nested rule; round 12's Decision 1):
// it is the rule for a top-level key a stage that may be undefined
// provides, which 1.x enforced there too, applied one level down. The code
// is deny-safe (it reads the key optional and denies without it), and 1.x
// compiled it; it is refused for consistency, not because it fails open.
// (The same rule rejects `!ctx.ambient.blocked` after `flag ? BlockExt :
// {}`, which does fail open when the flag is off: that is why the rule
// stays.)
//
// The cases below are valid code, as they were written when they were
// supported (1.x compiled each). The refusal rejects them with
// "<stage> reads ctx.ambient.user, but no stage that runs before <stage>
// provides it", followed by "(extractAmbient may be undefined, so it isn't
// counted as a stage)" or "(a fragment typed {} provides nothing, and
// TypeScript types `flag ? fragment : {}` as {}: make the stage itself
// conditional instead)". The rewrite: make the extractor definite and its
// result conditional, `{ extractAmbient: (raw) => ({ user: flag ?
// raw.req.user : undefined }) }`.
//
// Each line the refusal rejects ends with `// refused: maybe-provider`.
// pnpm check:refused checks that each fails with that sentence and that
// nothing else fails. Reviving support (counting such a fragment's keys as
// provided for an optional nested reader) should make the marked lines
// compile.

import { describe, expectTypeOf, it } from 'vitest';
import { FinalAuthorize, HTPipe, PreAuthorize } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare const flag: boolean;
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const ReqId = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};
const UserExt = {
  extractAmbient: (raw: { req: { user?: User } }) => ({ user: raw.req.user }),
};
declare const maybeUser: {
  extractAmbient?: (raw: { req: { user?: User } }) => { user: User };
};
const AdminOpt = PreAuthorize(
  (c: { ambient: { reqId: string; user?: User } }) =>
    c.ambient.user?.role === 'admin'
);
const AdminOptWeak = PreAuthorize(
  (c: { ambient: { user?: User } }) => c.ambient.user?.role === 'admin'
);

// From nested-optional-keys (c1aa475's two maybe-extractor rows, written
// as compiling, as 1.x compiled them)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, maybeUser, San, AdminOpt, FinalAuthorize(() => true), Ok)); // refused: maybe-provider
// prettier-ignore
toExpressHandler(HTPipe(ReqId, maybeUser, San, AdminOptWeak, FinalAuthorize(() => true), Ok)); // refused: maybe-provider
// From the round-13 review (its e40 case): a conditionally included
// extractor, the conditional typed {}, with and without a sibling key
// prettier-ignore
toExpressHandler(HTPipe(ReqId, flag ? UserExt : {}, San, AdminOpt, FinalAuthorize(() => true), Ok)); // refused: maybe-provider
// prettier-ignore
toExpressHandler(HTPipe(ReqId, flag ? UserExt : {}, San, AdminOptWeak, FinalAuthorize(() => true), Ok)); // refused: maybe-provider
// spread, which types the extractor as optional
// prettier-ignore
toExpressHandler(HTPipe(ReqId, { ...(flag ? UserExt : {}) }, San, AdminOpt, FinalAuthorize(() => true), Ok)); // refused: maybe-provider

describe('refused: maybe-provider', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(San).not.toBeAny();
  });
});
