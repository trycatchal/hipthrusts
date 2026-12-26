// After a stage that may be undefined (an optional property, `F |
// undefined`), a value is either what it was before that stage or what that
// stage makes of it, so the stages after it must accept both: a chained
// stage's input, a reader of ctx, a later etag. And a stage's contribution
// that only some members of a union-typed return provide with another type
// may be the one a later stage gets.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x', role: 'user' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };

// a chained stage after one that may be undefined
declare const mSan: { sanitizeInputs?: (u: { id: string }) => { id: number } };
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.role, but the sanitizeInputs before it may be undefined, so sanitizeInputs gets its output or the output before it, and one of them has no such key
toExpressHandler(HTPipe(San, mSan, { sanitizeInputs: (u: { id: string; role: string }) => u }, Pre, Fin, Exec, Red));
declare const mExec: { execute?: () => { secret: string } };
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.ok, but not every execute result has it
toExpressHandler(HTPipe(San, Pre, Fin, Exec, mExec, Red));
declare const mRed: { redactResponse?: (u: { ok: boolean }) => { nope: 1 } };
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.ok, but the redactResponse before it may be undefined, so redactResponse gets its output or the output before it, and one of them has no such key
toExpressHandler(HTPipe(San, Pre, Fin, Exec, Red, mRed, { redactResponse: (u: { ok: boolean }) => u }));
// (with nothing of its kind before it)
declare const mSanFirst: { sanitizeInputs?: () => { id: number } };
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.id as string, but the sanitizeInputs before it may be undefined, so sanitizeInputs gets its output or the output before it, and one of them has it as number
toExpressHandler(HTPipe(mSanFirst, { sanitizeInputs: (u: { id: string }) => u }, Pre, Fin, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.ok, but the redactResponse before it may be undefined, so redactResponse gets its output or the output before it, and one of them has no such key
toExpressHandler(HTPipe(San, Pre, Fin, Exec, HTPipe(mRed, { redactResponse: (u: { ok: boolean }) => u })));

// (a redactor that takes a key the one that may be undefined drops)
type Doc = { title: string; ownerId: string };
const ExecDoc = { execute: (): Doc => ({ title: 't', ownerId: 'u1' }) };
const RedDoc = { redactResponse: (u: Doc) => ({ title: u.title }) };
declare const mTitleOnly: { redactResponse?: (u: Doc) => { title: string } };
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.ownerId, but the redactResponse before it may be undefined, so redactResponse gets its output or the output before it, and one of them has no such key
toExpressHandler(HTPipe(San, Pre, Fin, mTitleOnly, ExecDoc, RedDoc));
// (finishPipe's trailing redactor is typed to take either)
const front = HTPipe(San, Pre, Fin, mTitleOnly);
const viaFinish = finishPipe(front, {
  execute: (): Doc => ({ title: 't', ownerId: 'u1' }),
  redactResponse: (u) => ({ title: u.title }),
});
toExpressHandler(viaFinish);
// main: compiles
// prettier-ignore
// @ts-expect-error - TS2339 Property 'ownerId' does not exist on type 'Doc | { title: string; }'.
toExpressHandler(finishPipe(front, { execute: ExecDoc.execute, redactResponse: (u) => ({ id: u.ownerId }) }));

// a reader of ctx after one that may be undefined
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.inputs.id as string, but sanitizeInputs may be undefined, so finalAuthorize gets ctx.inputs from sanitizeInputs or from the stages before it, and one of them has it as number; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, mSan, Pre, { finalAuthorize: (c: { inputs: { id: string } }) => c.inputs.id !== 'x' }, Exec, Red));
const GivesPrin = { preAuthorize: () => ({ principal: v<User>() }) };
declare const mPrin: { preAuthorize?: () => { principal: string } };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, GivesPrin, mPrin, ReadsRole, Exec, Red));
// (as when it is definite)
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesPrin, { preAuthorize: () => ({ principal: 'anon' }) }, ReadsRole, Exec, Red));
// a reserved key
declare const mPreDefer: { preAuthorize?: () => { defer: string } };
// main: compiles
// @ts-expect-error - preAuthorize contributes ctx.defer, but that key is reserved by the lifecycle; rename it
toExpressHandler(HTPipe(San, Pre, mPreDefer, Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize contributes ctx.defer, but that key is reserved by the lifecycle; rename it
toExpressHandler(HTPipe(San, Pre, { preAuthorize: () => ({ defer: 'x' }) }, Fin, Exec, Red));

// a later etag that may be undefined doesn't hide the earlier one's needs
const tagByUser = {
  etag: (c: { principal?: User }) => c.principal?.id ?? null,
};
// main: an error too (TS2559: it has no etag in an HTPipe fragment)
// prettier-ignore
// @ts-expect-error - etag reads ctx.principal, but no stage that runs before etag provides it
toExpressHandler(HTPipe(San, Pre, Fin, Exec, Red, tagByUser, v<{ etag?: () => string }>()));
// main: an error too (TS2559)
// @ts-expect-error - etag reads ctx.principal, but no stage that runs before etag provides it
toExpressHandler(HTPipe(San, Pre, Fin, Exec, Red, tagByUser));

// a stage that may be undefined, then the definite one (the CHANGELOG's example)
declare const maybeFinal: {
  finalAuthorize?: (c: { principal?: User }) => boolean;
};
// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, Pre, maybeFinal, Fin, Exec, Red));

// a union-typed return: a key some members return with another type
const GivesLoad = { loadResources: () => ({ principal: v<User>() }) };
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, Pre, GivesLoad, v<{ loadResources: () => { principal: string } | { doc: 1 } }>(), ReadsRole, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, Pre, GivesLoad, v<{ loadResources: (() => { principal: string }) | (() => { doc: 1 }) }>(), ReadsRole, Exec, Red));
// an execute result typed as a union: every member must fit redactResponse
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.ok as boolean, but execute returns it as string
toExpressHandler(HTPipe(San, Pre, Fin, v<{ execute: () => { ok: string } | { ok: boolean } }>(), Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse takes unsafe as an object, but execute returns null
toExpressHandler(HTPipe(San, Pre, Fin, v<{ execute: () => { ok: boolean } | null }>(), Red));

// compiles: both values fit
declare const mSanOk: {
  sanitizeInputs?: (u: { id: string }) => { id: string; role: string };
};
// prettier-ignore
toExpressHandler(HTPipe(San, mSanOk, { sanitizeInputs: (u: { id: string; role: string }) => u }, Pre, Fin, Exec, Red));
declare const mPrinOk: { preAuthorize?: () => { principal: User } };
toExpressHandler(HTPipe(San, GivesPrin, mPrinOk, ReadsRole, Exec, Red));
declare const mExecOk: { execute?: () => { ok: boolean; extra: 1 } };
toExpressHandler(HTPipe(San, Pre, Fin, Exec, mExecOk, Red));
// (main: an error, TS2559: it has no etag in an HTPipe fragment)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, Fin, Exec, Red, { etag: () => 'v1' }, v<{ etag?: () => string }>()));
// conditional loads: a key some members don't return isn't provided to a
// stage that declares it non-optional (its `{}` member leaves it undefined)
// (before this change: compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal, but not every result of the stages before finalAuthorize has it (one may return a value without it, or a falsy one); declare it optional in finalAuthorize's context (principal?: …) and handle the missing case
toExpressHandler(HTPipe(San, Pre, v<{ loadResources: () => { principal: User } | {} }>(), ReadsRole, Exec, Red));
// (the stage that declares it optional compiles)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ loadResources: () => { principal: User } | {} }>(), { finalAuthorize: (c: { principal?: User }) => c.principal?.role === 'admin' }, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, Fin, v<{ execute: () => { ok: true } | { ok: false } }>(), Red));

// a union-typed return read by a stage whose context is inferred as the
// same union (or declared as one)
type Found = { item: { id: string; ok: boolean } };
const loadMaybe = async (): Promise<
  { n: 1; item: null } | ({ n: 1 } & Found)
> =>
  Math.random() > 0.5
    ? { n: 1, item: null }
    : { n: 1, item: { id: 'i', ok: true } };
toExpressHandler(
  finishPipe(HTPipe(San, Pre), {
    loadResources: loadMaybe,
    finalAuthorize: (c) => !c.item || c.item.ok,
    execute: (c) => ({ ok: !!c.item }),
    redactResponse: (u) => u,
  })
);
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, { loadResources: loadMaybe }, { finalAuthorize: (c: { item: null } | Found) => !c.item || c.item.ok }, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.item as an object, but the stages before finalAuthorize provide it as null
toExpressHandler(HTPipe(San, Pre, { loadResources: loadMaybe }, { finalAuthorize: (c: Found) => c.item.ok }, Exec, Red));

describe('after-maybe-stage', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(GivesPrin).not.toBeAny();
  });
});
