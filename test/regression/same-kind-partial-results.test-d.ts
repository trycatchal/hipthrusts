// A later stage of the same kind (two preAuthorize, two loadResources, two
// finalAuthorize) reads a key an earlier one provides in only some of its
// results: `token ? { principal } : true`, `id && { blocked }`, `X |
// undefined`. A reader that declares the key optional handles the results
// without it, so it compiles; one that reads it as always set is an error
// that names the stage before it (not "no stage provides it": one does,
// sometimes).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  HTPipe,
  LoadResources,
  PreAuthorize,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
declare function verify(token: string): User;
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Amb = {
  extractAmbient: (raw: { req: { headers: { authorization?: string } } }) => ({
    token: raw.req.headers.authorization,
  }),
};
const front = HTPipe(San, { preAuthorize: () => ({ principal: v<User>() }) });
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
// an optional-auth preAuthorize: anonymous passes with no principal
const OptionalAuth = {
  preAuthorize: (c: { ambient: { token?: string } }) =>
    c.ambient.token ? { principal: verify(c.ambient.token) } : true,
};

// compiles: an optional reader that denies when the key is missing
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, OptionalAuth, PreAuthorize((c: { principal?: User }) => !!c.principal && c.principal.role === 'admin'), FinalAuthorize(() => true), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(front, { finalAuthorize: v<() => Promise<{ blocked: boolean } | true>>() }, FinalAuthorize((c: { blocked?: boolean }) => c.blocked === false), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: v<() => { blocked: boolean } | true>() }, PreAuthorize((c: { blocked?: boolean }) => c.blocked === false), FinalAuthorize(() => true), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: (c: { inputs: { id: string } }) => c.inputs.id && { blocked: true } }, LoadResources((c: { blocked?: boolean }) => ({ seen: c.blocked === false })), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ blocked: boolean } | {}>>() }, LoadResources((c: { blocked?: boolean }) => ({ seen: c.blocked === false })), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ blocked: boolean } | undefined>>() }, LoadResources((c: { blocked: boolean | undefined }) => ({ seen: c.blocked === false })), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(front, { finalAuthorize: v<() => Promise<{ blocked: boolean } | true>>() }), { finalAuthorize: (c: { blocked?: boolean }) => c.blocked === false, ...Ok }));
// compiles: a stage of an earlier kind provides it in every result, so the
// later stage gets that value when the earlier same-kind one has none
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ principal: User } | undefined>>() }, LoadResources((c: { principal: User }) => ({ owner: c.principal.id })), FinalAuthorize(() => true), Ok));

// an error: the reader takes the key as always set
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.principal, but the preAuthorize before it may return a result without it; declare it optional in preAuthorize's context (principal?: …) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, OptionalAuth, PreAuthorize((c: { principal: User }) => c.principal.role === 'admin'), FinalAuthorize(() => true), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but the finalAuthorize before it may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(front, { finalAuthorize: v<() => Promise<{ blocked: boolean } | true>>() }, FinalAuthorize((c: { blocked: boolean }) => !c.blocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources reads ctx.blocked, but the loadResources before it may return a result without it; declare it optional in loadResources's context (blocked?: …) and handle the missing case
toExpressHandler(HTPipe(front, { loadResources: (c: { inputs: { id: string } }) => c.inputs.id && { blocked: true } }, LoadResources((c: { blocked: boolean }) => ({ seen: !c.blocked })), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but the finalAuthorize before it may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(HTPipe(front, { finalAuthorize: v<() => Promise<{ blocked: boolean } | true>>() }), { finalAuthorize: (c: { blocked: boolean }) => !c.blocked, ...Ok }));
// an earlier kind's stage and the same-kind one before it both may lack it
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources or the finalAuthorize before it may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ blocked: boolean } | undefined>>() }, { finalAuthorize: v<() => Promise<{ blocked: boolean } | true>>() }, FinalAuthorize((c: { blocked: boolean }) => !c.blocked), Ok));

describe('same-kind-partial-results', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(front).not.toBeAny();
  });
});
