// What a stage's result provides is what the lifecycle makes of it:
// - an authorizer (authorizationPassed): an object passes and provides its
//   keys; `true` passes and provides nothing; anything else (false, '', 0,
//   0n, null, undefined) denies, so no later stage runs. So
//   `token && { principal }` (typed `'' | undefined | { principal }`)
//   provides `principal`, and `{ scope } | true` provides `scope` only in
//   some results.
// - a loader (`|| {}`) and execute (spread only if it is an object): a
//   result that isn't an object provides nothing, so `id && { doc }`
//   (typed `'' | { doc }`) provides `doc` only in some results.
// - a `Record<string, never>` member (the lint-clean empty object type) is
//   `{}`; any other index-signature result is refused.
// The "may return a result without it" sentence names the stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  HTPipe,
  HTPipeWithInfer,
  finishPipe,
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

// ---- an authorizer guarded by a falsy primitive: compiles --------------
// (before this change: "no stage that runs before finalAuthorize
// provides it", and TS2339 for the inline reader)
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, { preAuthorize: (c: { ambient: { token?: string } }) => c.ambient.token && { principal: verify(c.ambient.token) } }, NotBanned, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipeWithInfer(Amb, San, { preAuthorize: (c: { ambient: { token?: string } }) => c.ambient.token && { principal: verify(c.ambient.token) }, finalAuthorize: (c) => c.principal.role !== 'banned' }, Ok));
// main: an error too (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(Amb, San), { preAuthorize: (c) => c.ambient.token && { principal: verify(c.ambient.token) }, ...NotBanned, ...Ok }));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, { preAuthorize: () => true }, { finalAuthorize: (c: { inputs: { id: string } }) => c.inputs.id.length && { scope: c.inputs.id } }, { execute: (c: { scope: string }) => ({ ok: c.scope !== '' }), redactResponse: (u: { ok: boolean }) => u }));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: v<() => 0n | { principal: User }>() }, NotBanned, Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(front, { finalAuthorize: async (c) => c.inputs.id && { scope: c.inputs.id }, execute: (c: { scope: string }) => ({ ok: c.scope !== '' }), redactResponse: (u: { ok: boolean }) => u }));

// ---- an authorizer's `{ k } | true`: true provides nothing ---------------
// (before this change: compiled, a known gap; r1 deferred it)
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.scope, but finalAuthorize may return a result without it; declare it optional in execute's context (scope?: …) and handle the missing case
toExpressHandler(HTPipe(front, { finalAuthorize: v<() => Promise<{ scope: string } | true>>() }, { execute: (c: { scope: string }) => ({ ok: c.scope !== '' }), redactResponse: (u: { ok: boolean }) => u }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (principal?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, { preAuthorize: (c: { inputs: { id: string } }) => (c.inputs.id === 'anon' ? true : { principal: v<User>() }) }, NotBanned, Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (principal?: …) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(HTPipe(San), { preAuthorize: v<() => boolean | { principal: User }>(), ...NotBanned, ...Ok }));
// compiles: the reader declares it optional and denies without it
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: (c: { inputs: { id: string } }) => (c.inputs.id === 'anon' ? true : { principal: v<User>() }) }, FinalAuthorize((c: { principal?: User }) => !!c.principal && c.principal.role !== 'banned'), Ok));

// ---- a loader's falsy or `true` result provides nothing ------------------
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(front, { loadResources: (c: { inputs: { id: string } }) => c.inputs.id && { blocked: true } }, NotBlocked, Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ blocked: boolean } | true>>() }, NotBlocked, Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(front, { loadResources: async (c) => c.inputs.id.length && { blocked: true }, ...NotBlocked, ...Ok }));
// compiles: the reader declares it optional, and denies when it is missing
// (before this change: "no stage that runs before finalAuthorize provides
// it")
// main: an error too (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: (c: { inputs: { id: string } }) => c.inputs.id && { blocked: true } }, FinalAuthorize((c: { blocked?: boolean }) => c.blocked === false), Ok));

// ---- two stages that may return a result without the key ----------------
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but preAuthorize or loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, { preAuthorize: v<() => { blocked: boolean } | true>() }, { loadResources: v<() => Promise<{ blocked: boolean } | undefined>>() }, NotBlocked, Ok));

// ---- Record<string, never> is {} -----------------------------------------
// (before this change: "loadResources contributes ctx.defer, but that key
// is reserved by the lifecycle; rename it")
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ blocked: boolean } | Record<string, never>>>() }, NotBlocked, Ok));
// main: an error too (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<{ blocked: boolean } | Record<string, never>>>() }, FinalAuthorize((c: { blocked?: boolean }) => c.blocked === false), Ok));
// main: an error too (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: async (c): Promise<{ blocked: boolean } | Record<string, never>> => (c.inputs.id === 'x' ? {} : { blocked: true }), finalAuthorize: (c: { blocked?: boolean }) => c.blocked === false, ...Ok }));
// any other index-signature result is refused
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(front, { loadResources: v<() => Promise<Record<string, boolean>>>() }, NotBlocked, Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize returns a type with an index signature (its values: unknown), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(San, { preAuthorize: v<() => { ok: boolean } | Record<string, unknown>>() }, NotBanned, Ok));

// ---- execute's result that isn't an object adds no key -------------------
// compiles: a functional responseMeta that narrows
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(front, { finalAuthorize: () => true, execute: (): { created: boolean } | null => null, redactResponse: (u: { created: boolean } | null) => u, responseMeta: (c) => ({ status: 'created' in c && c.created ? 201 : 200 }) }));

describe('falsy-guarded-results', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(front).not.toBeAny();
  });
});
