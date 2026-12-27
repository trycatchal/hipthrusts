// ctx.ambient and ctx.inputs are objects the lifecycle builds from the
// extractors' and sanitizers' outputs. A key a stage declares optional
// under one of them (`ambient: { reqId: string; blocked?: boolean }`) that
// no stage provides is always undefined, so a negation deny check
// (`!ctx.ambient.blocked`) passes everyone: it is an error, as an optional
// top-level key nothing provides is, whether or not a required key sits
// next to it. Before, the lone form (a weak type) got the sentence "reads
// ctx.ambient as an object, but … provide it as an object", and the form
// with a required sibling compiled. A key some extractor result has (even
// in only some of its results) is provided, so the deny-safe optional
// reader of it compiles.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  HTPipe,
  HTPipeWithInfer,
  PreAuthorize,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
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
const MaybeUser = {
  extractAmbient: (raw: { req: { user?: User } }) =>
    raw.req.user && { user: raw.req.user },
};
declare const maybeUser: {
  extractAmbient?: (raw: { req: { user?: User } }) => { user: User };
};

// the key alone (a weak type)
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.user, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, San, PreAuthorize((c: { ambient: { user?: User } }) => !!c.ambient.user), FinalAuthorize(() => true), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.ambient.user, but no stage that runs before finalAuthorize provides it
toExpressHandler(finishPipe(HTPipe(ReqId, San, PreAuthorize(() => true)), { finalAuthorize: (c: { ambient: { user?: User } }) => !!c.ambient.user, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.inputs.page, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(ReqId, San, PreAuthorize(() => true), FinalAuthorize((c: { inputs: { page?: number } }) => (c.inputs.page ?? 0) < 10), Ok));
// next to a required key the stages provide
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.blocked, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, San, PreAuthorize((c: { ambient: { reqId: string; blocked?: boolean } }) => !c.ambient.blocked), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.ambient.blocked, but no stage that runs before finalAuthorize provides it
toExpressHandler(finishPipe(HTPipe(ReqId, San, PreAuthorize(() => true)), { finalAuthorize: (c: { ambient: { reqId: string; blocked?: boolean } }) => !c.ambient.blocked, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.admin, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, San, PreAuthorize((c: { inputs: { id: string; admin?: boolean } }) => !c.inputs.admin), FinalAuthorize(() => true), Ok));
// ctx.ambient itself optional
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.blocked, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, San, PreAuthorize((c: { ambient?: { reqId: string; blocked?: boolean } }) => !c.ambient?.blocked), FinalAuthorize(() => true), Ok));
// an extractor that may be undefined isn't counted as a stage (as at the
// top level: see maybe-stage-checks)
// main: compiles
// prettier-ignore
// @ts-expect-error - extractAmbient may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes
toExpressHandler(HTPipe(ReqId, maybeUser, San, PreAuthorize((c: { ambient: { reqId: string; user?: User } }) => c.ambient.user?.role === 'admin'), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - extractAmbient may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes
toExpressHandler(HTPipe(ReqId, maybeUser, San, PreAuthorize((c: { ambient: { user?: User } }) => c.ambient.user?.role === 'admin'), FinalAuthorize(() => true), Ok));
// an inline reader is typed with what the stages provide (TypeScript's own
// error)
// main: compiles
// prettier-ignore
// @ts-expect-error - Property 'blocked' does not exist on type '{ reqId: string; }'
toExpressHandler(HTPipeWithInfer(ReqId, San, { preAuthorize: (c) => !c.ambient.blocked }, FinalAuthorize(() => true), Ok));

// compiles: the key provided, in every result or only in some
// prettier-ignore
toExpressHandler(HTPipe(ReqId, { extractAmbient: () => ({ blocked: false }) }, San, PreAuthorize((c: { ambient: { reqId: string; blocked?: boolean } }) => !c.ambient.blocked), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(ReqId, MaybeUser, San, PreAuthorize((c: { ambient: { reqId: string; user?: User } }) => c.ambient.user?.role === 'admin'), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(ReqId, MaybeUser, San, PreAuthorize((c: { ambient: { user?: User } }) => c.ambient.user?.role === 'admin'), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, MaybeUser, San, PreAuthorize(() => true)), { finalAuthorize: (c: { ambient: { user?: User } }) => c.ambient.user?.role === 'admin', ...Ok }));
// prettier-ignore
toExpressHandler(HTPipe(ReqId, { sanitizeInputs: (u: { query: { page?: string } }) => ({ page: u.query.page ? Number(u.query.page) : undefined }) }, PreAuthorize(() => true), FinalAuthorize((c: { inputs: { page?: number } }) => (c.inputs.page ?? 0) < 10), Ok));
// compiles: an index signature where the key would be (it may hold it)
// prettier-ignore
toExpressHandler(HTPipe({ extractAmbient: (raw: { headers: Record<string, string> }) => raw.headers }, San, PreAuthorize((c: { ambient: { 'x-admin'?: string } }) => c.ambient['x-admin'] === '1'), FinalAuthorize(() => true), Ok));
// compiles: a nested key under any other context key keeps tsc's own
// comparison (a loaded document's optional field)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, PreAuthorize(() => true), { loadResources: () => ({ doc: { id: 'd' } }) }, FinalAuthorize((c: { doc: { id: string; archived?: boolean } }) => c.doc.archived !== true), Ok));

describe('nested-optional-keys', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(ReqId).not.toBeAny();
  });
});
