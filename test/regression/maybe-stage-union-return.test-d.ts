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
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, GivesUser, { preAuthorize: flag ? actAs : undefined }, ReadsRole, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: string } | { other: 1 } }>(), ReadsRole, Exec, Red));
// a union of functions
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: (() => { principal: string }) | (() => { other: 1 }) }>(), ReadsRole, Exec, Red));
// a member typed with another object type
const asGuest = (): { principal: Guest } | Record<never, never> =>
  hdr ? { principal: { id: hdr, guest: true } } : {};
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal.role, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, GivesUser, { preAuthorize: flag ? asGuest : undefined }, ReadsRole, Exec, Red));
// a loader and an extractor
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc as an object, but loadResources may be undefined, so finalAuthorize gets ctx.doc from loadResources or from the stages before it, and one of them has it as null; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, Pre, GivesDoc, v<{ loadResources?: () => Promise<{ doc: null } | { other: 1 }> }>(), ReadsDoc, Exec, Red));
const loadShared = async (): Promise<
  { doc: { sharedWith: string[] } } | {}
> => ({});
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc.ownerId, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, GivesUser, GivesDoc, { loadResources: flag ? loadShared : undefined }, ReadsDoc, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc as an object, but loadResources may be undefined, so finalAuthorize gets ctx.doc from loadResources or from the stages before it, and one of them has it as null; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, Pre, GivesDoc, v<{ loadResources?: (() => Promise<{ doc: null }>) | (() => Promise<{ other: 1 }>) }>(), ReadsDoc, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.isAdmin as boolean, but extractAmbient may be undefined, so preAuthorize gets ctx.ambient from extractAmbient or from the stages before it, and one of them has it as string; declare preAuthorize's context with a type that takes both
toExpressHandler(HTPipe(v<{ extractAmbient: () => { isAdmin: boolean } }>(), v<{ extractAmbient?: () => { isAdmin: string } | {} }>(), San, { preAuthorize: (c: { ambient: { isAdmin: boolean } }) => c.ambient.isAdmin }, Fin, Exec, Red));
// finalAuthorize, read by execute
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.grant as 'all', but finalAuthorize may be undefined, so execute gets ctx.grant from finalAuthorize or from the stages before it, and one of them has it as 'none'; declare execute's context with a type that takes both
toExpressHandler(HTPipe(San, Pre, { finalAuthorize: () => ({ grant: 'all' as const }) }, v<{ finalAuthorize?: () => { grant: 'none' } | {} }>(), { execute: (c: { grant: 'all' }) => ({ ok: c.grant === 'all' }) }, Red));

// read by a later stage of the same kind
// main: an error too
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.principal as an object, but the preAuthorize before it provides it as string
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: string } | {} }>(), { preAuthorize: (c: { principal: User }) => c.principal.role !== 'x' }, Fin, Exec, Red));
// main: an error too
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.principal as an object, but the preAuthorize before it provides it as string
toExpressHandler(HTPipe(San, v<{ preAuthorize: () => { principal: string } | { other: 1 } }>(), { preAuthorize: (c: { principal: User }) => c.principal.role !== 'x' }, Fin, Exec, Red));
// an extractor's union output, read by a later extractor
// main: an error too
// prettier-ignore
// @ts-expect-error - extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string
toExpressHandler(HTPipe(v<{ extractAmbient: () => { isAdmin: string } | {} }>(), v<{ extractAmbient: (raw: { isAdmin: boolean }) => { ok: boolean } }>(), San, Pre, Fin, Exec, Red));
// main: an error too
// prettier-ignore
// @ts-expect-error - extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string
toExpressHandler(HTPipe(v<{ extractAmbient: () => { isAdmin: boolean } }>(), v<{ extractAmbient?: () => { isAdmin: string } | {} }>(), v<{ extractAmbient: (raw: { isAdmin: boolean }) => { ok: boolean } }>(), San, Pre, Fin, Exec, Red));

// a key only some members provide gets the "may be undefined" note
// main: an error too
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it (loadResources may be undefined, so it isn't counted as a stage)
toExpressHandler(HTPipe(San, Pre, v<{ loadResources?: () => { doc: Doc } | {} }>(), ReadsDoc, Exec, Red));
// main: an error too
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it (loadResources may be undefined, so it isn't counted as a stage)
toExpressHandler(HTPipe(San, Pre, v<{ loadResources?: (() => { doc: Doc }) | (() => { other: 1 }) }>(), ReadsDoc, Exec, Red));

// valid: union returns whose members fit
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: User } | {} }>(), ReadsRole, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, GivesDoc, { loadResources: flag ? async (): Promise<{ doc: Doc } | {}> => ({}) : undefined }, { finalAuthorize: (c: { doc: Doc; principal: User }) => c.doc.ownerId === c.principal.id }, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: (() => { principal: User }) | (() => boolean) }>(), ReadsRole, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: User; extra: 1 } | { other: 2 } }>(), ReadsRole, Exec, Red));
// main: an error too (1.x rejects this valid pipe)
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: User } | {} }>(), { preAuthorize: (c: { principal: User }) => c.principal.role !== 'x' }, Fin, Exec, Red));
// main: an error too (1.x rejects this valid pipe)
// prettier-ignore
toExpressHandler(HTPipe(v<{ extractAmbient: () => { isAdmin: boolean } | {} }>(), v<{ extractAmbient: (raw: { isAdmin?: boolean }) => { ok: boolean } }>(), San, Pre, Fin, Exec, Red));

// The sentence for an execute result typed as a union names whether some
// result has the key the redactor reads.
type Full = { id: string; title: string; secret: string };
const RedFull = { redactResponse: (u: Full) => ({ id: u.id }) };
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.secret, but not every execute result has it
toExpressHandler(HTPipe(San, Pre, Fin, { execute: (): Full | { id: string; title: string } => v<Full>() }, RedFull));
// main: an error too
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.secret, but the execute result has no such key
toExpressHandler(HTPipe(San, Pre, Fin, { execute: (): { id: string; title: string } | { id: string } => ({ id: 'x' }) }, RedFull));
// (and after a redactor that may be undefined, the chain sentence says so)
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.title, but the redactResponse before it may be undefined, so redactResponse gets its output or the output before it, and one of them has no such key
toExpressHandler(HTPipe(San, Pre, Fin, { execute: () => v<Full>() }, v<{ redactResponse?: (u: Full) => { id: string } }>(), RedFull));

describe('maybe-stage-union-return', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(GivesUser).not.toBeAny();
  });
});
