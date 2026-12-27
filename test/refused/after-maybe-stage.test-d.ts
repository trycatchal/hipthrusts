// REFUSED CASES from test/regression/after-maybe-stage.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
declare const mExec: { execute?: () => { secret: string } };
declare const mRed: { redactResponse?: (u: { ok: boolean }) => { nope: 1 } };
// (with nothing of its kind before it)
declare const mSanFirst: { sanitizeInputs?: () => { id: number } };
// (a redactor that takes a key the one that may be undefined drops)
type Doc = { title: string; ownerId: string };
const ExecDoc = { execute: (): Doc => ({ title: 't', ownerId: 'u1' }) };
const RedDoc = { redactResponse: (u: Doc) => ({ title: u.title }) };
declare const mTitleOnly: { redactResponse?: (u: Doc) => { title: string } };
// (finishPipe's trailing redactor is typed to take either)
const front = HTPipe(San, Pre, Fin, mTitleOnly); // refused: maybe-stage
const viaFinish = finishPipe(front, {
  execute: (): Doc => ({ title: 't', ownerId: 'u1' }),
  redactResponse: (u) => ({ title: u.title }),
});
toExpressHandler(viaFinish); // refused: maybe-stage
// main: compiles
// prettier-ignore
// @ts-expect-error - TS2339 Property 'ownerId' does not exist on type 'Doc | { title: string; }'.
toExpressHandler(finishPipe(front, { execute: ExecDoc.execute, redactResponse: (u) => ({ id: u.ownerId }) }));
const GivesPrin = { preAuthorize: () => ({ principal: v<User>() }) };
declare const mPrin: { preAuthorize?: () => { principal: string } };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
// a reserved key
declare const mPreDefer: { preAuthorize?: () => { defer: string } };
// a later etag that may be undefined doesn't hide the earlier one's needs
const tagByUser = {
  etag: (c: { principal?: User }) => c.principal?.id ?? null,
};
// a stage that may be undefined, then the definite one (the CHANGELOG's example)
declare const maybeFinal: {
  finalAuthorize?: (c: { principal?: User }) => boolean;
};
// a union-typed return: a key some members return with another type
const GivesLoad = { loadResources: () => ({ principal: v<User>() }) };
// compiles: both values fit
declare const mSanOk: {
  sanitizeInputs?: (u: { id: string }) => { id: string; role: string };
};
// prettier-ignore
toExpressHandler(HTPipe(San, mSanOk, { sanitizeInputs: (u: { id: string; role: string }) => u }, Pre, Fin, Exec, Red)); // refused: maybe-stage
declare const mPrinOk: { preAuthorize?: () => { principal: User } };
toExpressHandler(HTPipe(San, GivesPrin, mPrinOk, ReadsRole, Exec, Red)); // refused: maybe-stage
declare const mExecOk: { execute?: () => { ok: boolean; extra: 1 } };
toExpressHandler(HTPipe(San, Pre, Fin, Exec, mExecOk, Red)); // refused: maybe-stage
// (main: an error, TS2559: it has no etag in an HTPipe fragment)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, Fin, Exec, Red, { etag: () => 'v1' }, v<{ etag?: () => string }>())); // refused: maybe-stage
// a union-typed return read by a stage whose context is inferred as the
// same union (or declared as one)
type Found = { item: { id: string; ok: boolean } };
const loadMaybe = async (): Promise<
  { n: 1; item: null } | ({ n: 1 } & Found)
> =>
  Math.random() > 0.5
    ? { n: 1, item: null }
    : { n: 1, item: { id: 'i', ok: true } };
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, { loadResources: loadMaybe }, { finalAuthorize: (c: { item: null } | Found) => !c.item || c.item.ok }, Exec, Red)); // refused: ctx-union
