// REFUSED CASES from test/regression/spread-added-key-keeps-checks.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A pipe spread (or Object.assign'd) with a non-stage key added, such as
// responseMeta, keeps the pipe's checks, also those on a stage that may be
// undefined, whose needs only the pipe's state records. And a pipe whose
// stages were changed afterwards (a spread override, Object.assign, an
// added etag) is re-read from its stage types, which carry what each stage
// reads: also an optional key nothing provides, and what a stage that may
// be undefined (with no definite one of its kind) reads.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import { toHonoHandler } from '../../src/hono.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Exec2 = { execute: () => ({ ok: false }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const meta = { responseMeta: { status: 201 } };
// a stage that may be undefined, the only one of its kind
declare const maybeLoad: {
  loadResources?: (c: { principal: User }) => { doc: number };
};
const p = HTPipe(San, Pre, maybeLoad, Fin, Exec, Red); // refused: maybe-stage
// the CHANGELOG's maybeFinal, then a definite finalAuthorize
declare const maybeFinal: {
  finalAuthorize?: (c: { principal?: User }) => boolean;
};
const q = HTPipe(San, Pre, maybeFinal, Fin, Exec, Red); // refused: maybe-stage
// after a definite one of its kind
declare const maybePre: { preAuthorize?: (c: { principal?: User }) => boolean };
// either value, after a stage that may be undefined
declare const mAnon: { preAuthorize?: () => { principal: string } };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
// a definite stage reading an optional key nothing provides, in a pipe
// whose other stage was replaced (its stage type used to make the context
// parameter optional, which reads as needing nothing)
const NotBanned = {
  finalAuthorize: (c: { principal?: User }) => c.principal?.role !== 'banned',
};
const r = HTPipe(San, Pre, NotBanned, Exec, Red);
// an etag added to the spread is still re-read and checked
const ok = HTPipe(San, GivesUser, Fin, Exec, Red);
const okLoad = HTPipe(San, GivesUser, maybeLoad, Fin, Exec, Red); // refused: maybe-stage
toExpressHandler({ ...okLoad, ...meta }); // refused: maybe-stage
toExpressHandler({ ...okLoad, ...Exec2 }); // refused: maybe-stage
toHonoHandler({ ...okLoad, etag: () => 'v1' }); // refused: maybe-stage
// a spread that replaces the stage that may be undefined: it no longer runs
const onlyMaybe = HTPipe(San, Pre, maybeFinal, Exec, Red); // refused: maybe-stage
toExpressHandler({ ...onlyMaybe, ...Fin, responseMeta: { status: 201 } }); // refused: maybe-stage
