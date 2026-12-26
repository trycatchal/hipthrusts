// A key that only some results of an earlier stage provide (a conditional
// load `{ k } | {}`, a loader's `R | undefined` / `R | null`, which the
// lifecycle reads as `{}`, or a union of functions one of which returns
// `{}`) isn't provided to a later stage that declares it non-optional: at
// run time that stage gets ctx.k === undefined, so a check like `!c.k`
// would let the request through. A stage that declares it optional (or
// `| undefined`) compiles. An authorization stage's nullish result denies,
// so its `R | undefined` / `R | null` still provides R's keys.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there, and a
// `(before this change: …)` note what this branch reported before.

import { HTPipe, finishPipe, FinalAuthorize } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
declare function isBlocked(id: string): Promise<boolean>;
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const front = HTPipe(San, { preAuthorize: () => ({ principal: v<User>() }) });
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const NotBlocked = FinalAuthorize((c: { blocked: boolean }) => !c.blocked);
const MaybeBlocked = {
  loadResources:
    v<(c: { inputs: { id: string } }) => Promise<{ blocked: boolean } | {}>>(),
};
type L<R> = (c: { inputs: { id: string } }) => Promise<R>;

// --- finishPipe: each return shape, read by a declared finalAuthorize

// the inline `return {}` form (TS types it { blocked?: undefined } | { blocked })
// (before this change: … reads ctx.blocked as boolean, but the stages before finalAuthorize provide it as undefined)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it (one may return a value without it, or a falsy one); declare it optional in finalAuthorize's context (blocked?: …) and handle the missing case
toExpressHandler(finishPipe(front, { loadResources: async (c) => { if (c.inputs.id === 'x') return {}; return { blocked: await isBlocked(c.inputs.id) }; }, ...NotBlocked, ...Ok }));
// the inline `if (…) return undefined` form
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it (one may return a value without it, or a falsy one); declare it optional in finalAuthorize's context (blocked?: …) and handle the missing case
toExpressHandler(finishPipe(front, { loadResources: async (c) => { if (c.inputs.id === 'x') return undefined; return { blocked: await isBlocked(c.inputs.id) }; }, ...NotBlocked, ...Ok }));
// annotated R | {}
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(front, { loadResources: async (c): Promise<{ blocked: boolean } | {}> => (c.inputs.id === 'x' ? {} : { blocked: await isBlocked(c.inputs.id) }), ...NotBlocked, ...Ok }));
// a declared fragment typed R | {}, spread in
// (before this change: compiled)
// main: an error (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(front, { ...MaybeBlocked, ...NotBlocked, ...Ok }));
// R | undefined and R | null from a loader
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(front, { loadResources: v<L<{ blocked: boolean } | undefined>>(), ...NotBlocked, ...Ok }));
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(front, { loadResources: v<L<{ blocked: boolean } | null>>(), ...NotBlocked, ...Ok }));
// a union of loader functions, one returning {}
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(front, { loadResources: v<L<{ blocked: boolean }> | (() => Promise<{}>)>(), ...NotBlocked, ...Ok }));
// a preAuthorize typed { suspended } | {}
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but not every result of the stages before finalAuthorize has it (one may return a value without it, or a falsy one); declare it optional in finalAuthorize's context (suspended?: …) and handle the missing case
toExpressHandler(finishPipe(front, { preAuthorize: v<() => { suspended: boolean } | {}>(), finalAuthorize: (c: { suspended: boolean }) => !c.suspended, ...Ok }));

// --- finishPipe: other readers (execute, etag, redactResponse), other
// providers (a union of preAuthorize functions, finalAuthorize { k } | {})

// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - execute reads ctx.blocked, but not every result of the stages before execute has it
toExpressHandler(finishPipe(front, { ...MaybeBlocked, finalAuthorize: () => true, execute: (c: { blocked: boolean }) => ({ ok: !c.blocked }), redactResponse: (u: { ok: boolean }) => u }));
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - etag reads ctx.blocked, but not every result of the stages before etag has it
toExpressHandler(finishPipe(front, { ...MaybeBlocked, finalAuthorize: () => true, etag: (c: { blocked: boolean }) => (c.blocked ? 'a' : 'b'), ...Ok }));
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse reads ctx.k, but not every result of the stages before redactResponse has it
toExpressHandler(finishPipe(front, { finalAuthorize: v<() => Promise<{ k: boolean } | {}>>(), execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }, c: { k: boolean }) => ({ ok: u.ok && !c.k }) }));
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.k, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(front, { preAuthorize: v<(() => { k: boolean }) | (() => {})>(), finalAuthorize: (c: { k: boolean }) => !c.k, ...Ok }));

// --- HTPipe: the same, in one fragment, across fragments, and from the
// pipe into a finishPipe handler

// (before this change: compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(HTPipe(front, MaybeBlocked, NotBlocked, Ok));
// (before this change: compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(HTPipe(front, { loadResources: v<L<{ blocked: boolean } | undefined>>() }, NotBlocked, Ok));
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.k, but not every result of the stages before finalAuthorize has it
toExpressHandler(HTPipe(front, { preAuthorize: v<() => { k: boolean } | {}>() }, { finalAuthorize: (c: { k: boolean }) => !c.k }, Ok));
// (before this change: compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.k, but not every result of the stages before execute has it
toExpressHandler(HTPipe(front, { finalAuthorize: v<() => Promise<{ k: boolean } | {}>>() }, { execute: (c: { k: boolean }) => ({ ok: !c.k }) }, { redactResponse: (u: { ok: boolean }) => u }));
// (before this change: compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(HTPipe(front, { ...MaybeBlocked, ...NotBlocked, ...Ok }));
// the loader in the pipe, the reader in the finishPipe handler
// (before this change: compiled)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blocked, but not every result of the stages before finalAuthorize has it
toExpressHandler(finishPipe(HTPipe(front, MaybeBlocked), { ...NotBlocked, ...Ok }));

// --- compiles: the reader declares the key optional or `| undefined`, or
// reads it inline after narrowing

// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(front, { ...MaybeBlocked, finalAuthorize: (c: { blocked?: boolean }) => c.blocked === false, ...Ok }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(front, { ...MaybeBlocked, finalAuthorize: (c: { blocked: boolean | undefined }) => c.blocked === false, ...Ok }));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: async (c) => { if (c.inputs.id === 'x') return undefined; return { blocked: await isBlocked(c.inputs.id) }; }, finalAuthorize: (c) => 'blocked' in c && c.blocked === false, ...Ok }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(front, MaybeBlocked, { finalAuthorize: (c: { blocked?: boolean }) => c.blocked === false }, Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: v<L<{ blocked: boolean } | null>>(), etag: (c: { blocked?: boolean }) => String(c.blocked), finalAuthorize: () => true, ...Ok }));
// a key every member provides (a union of values) still counts
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: v<L<{ blocked: true; why: string } | { blocked: false }>>(), ...NotBlocked, ...Ok }));

// --- compiles: an authorization stage's nullish result denies, so its
// R | undefined / R | null provides R's keys
// main: an error (TS2345: it reads the nullish result as not providing the key)
// prettier-ignore
toExpressHandler(finishPipe(front, { preAuthorize: v<() => { k: boolean } | undefined>(), finalAuthorize: (c: { k: boolean }) => !c.k, ...Ok }));
// main: an error (TS2345: it reads the nullish result as not providing the key)
// prettier-ignore
toExpressHandler(finishPipe(front, { preAuthorize: v<() => { k: boolean } | null>(), finalAuthorize: (c: { k: boolean }) => !c.k, ...Ok }));
// main: an error (TS2345: it reads the nullish result as not providing the key)
// prettier-ignore
toExpressHandler(finishPipe(front, { finalAuthorize: v<() => Promise<{ k: boolean } | undefined>>(), execute: (c: { k: boolean }) => ({ ok: !c.k }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error (TS2345: it reads the nullish result as not providing the key)
// prettier-ignore
toExpressHandler(HTPipe(front, { preAuthorize: v<() => { k: boolean } | null>() }, { finalAuthorize: (c: { k: boolean }) => !c.k }, Ok));
