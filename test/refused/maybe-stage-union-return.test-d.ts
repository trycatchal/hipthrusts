// REFUSED CASES from test/regression/maybe-stage-union-return.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A stage that may be undefined (an optional property, `flag ? f :
// undefined`) whose return is a union, or which is typed as a union of
// functions: a key that only some members return still makes the value
// either what it was before or what the stage returns, so a later stage
// that reads it must take both. (The same stage, definite, was rejected; the
// maybe one wasn't, because only the keys every member returns were merged.)
// Also a union contribution read by a later stage of the same kind, and an
// extractor's union output read by a later extractor.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
type Guest = { id: string; guest: true };
type Doc = { ownerId: string };
declare function v<T>(): T;
declare const flag: boolean;
declare const hdr: string | undefined;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
const GivesDoc = { loadResources: async () => ({ doc: v<Doc>() }) };
const ReadsDoc = {
  finalAuthorize: (c: { doc: Doc }) => c.doc.ownerId === 'u1',
};
// a feature-flagged preAuthorize, annotated `{ principal: string } | {}`
const actAs = (): { principal: string } | {} => (hdr ? { principal: hdr } : {});
// a member typed with another object type
const asGuest = (): { principal: Guest } | Record<never, never> =>
  hdr ? { principal: { id: hdr, guest: true } } : {};
const loadShared = async (): Promise<
  { doc: { sharedWith: string[] } } | {}
> => ({});
// valid: union returns whose members fit
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: User } | {} }>(), ReadsRole, Exec, Red)); // refused: maybe-stage
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, GivesDoc, { loadResources: flag ? async (): Promise<{ doc: Doc } | {}> => ({}) : undefined }, { finalAuthorize: (c: { doc: Doc; principal: User }) => c.doc.ownerId === c.principal.id }, Exec, Red)); // refused: maybe-stage
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: (() => { principal: User }) | (() => boolean) }>(), ReadsRole, Exec, Red)); // refused: maybe-stage
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: User; extra: 1 } | { other: 2 } }>(), ReadsRole, Exec, Red)); // refused: maybe-stage
// main: an error too (1.x rejects this valid pipe)
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: User } | {} }>(), { preAuthorize: (c: { principal: User }) => c.principal.role !== 'x' }, Fin, Exec, Red)); // refused: maybe-stage
// The sentence for an execute result typed as a union names whether some
// result has the key the redactor reads.
type Full = { id: string; title: string; secret: string };
const RedFull = { redactResponse: (u: Full) => ({ id: u.id }) };
