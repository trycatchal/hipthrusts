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
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, GivesUser, { preAuthorize: flag ? actAs : undefined }, ReadsRole, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: () => { principal: string } | { other: 1 } }>(), ReadsRole, Exec, Red));
// a union of functions
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, GivesUser, v<{ preAuthorize?: (() => { principal: string }) | (() => { other: 1 }) }>(), ReadsRole, Exec, Red));
// a member typed with another object type
const asGuest = (): { principal: Guest } | Record<never, never> =>
  hdr ? { principal: { id: hdr, guest: true } } : {};
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, GivesUser, { preAuthorize: flag ? asGuest : undefined }, ReadsRole, Exec, Red));
// a loader and an extractor
// main: compiles
// prettier-ignore
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, GivesDoc, v<{ loadResources?: () => Promise<{ doc: null } | { other: 1 }> }>(), ReadsDoc, Exec, Red));
const loadShared = async (): Promise<
  { doc: { sharedWith: string[] } } | {}
> => ({});
// main: compiles
// prettier-ignore
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(HTPipe(San, GivesUser, GivesDoc, { loadResources: flag ? loadShared : undefined }, ReadsDoc, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, GivesDoc, v<{ loadResources?: (() => Promise<{ doc: null }>) | (() => Promise<{ other: 1 }>) }>(), ReadsDoc, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - extractAmbient may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes
toExpressHandler(HTPipe(v<{ extractAmbient: () => { isAdmin: boolean } }>(), v<{ extractAmbient?: () => { isAdmin: string } | {} }>(), San, { preAuthorize: (c: { ambient: { isAdmin: boolean } }) => c.ambient.isAdmin }, Fin, Exec, Red));
// finalAuthorize, read by execute
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, { finalAuthorize: () => ({ grant: 'all' as const }) }, v<{ finalAuthorize?: () => { grant: 'none' } | {} }>(), { execute: (c: { grant: 'all' }) => ({ ok: c.grant === 'all' }) }, Red));

// read by a later stage of the same kind
// main: an error too
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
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
// @ts-expect-error - extractAmbient may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes
toExpressHandler(HTPipe(v<{ extractAmbient: () => { isAdmin: boolean } }>(), v<{ extractAmbient?: () => { isAdmin: string } | {} }>(), v<{ extractAmbient: (raw: { isAdmin: boolean }) => { ok: boolean } }>(), San, Pre, Fin, Exec, Red));

// a key only some members provide gets the "may be undefined" note
// main: an error too
// prettier-ignore
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, v<{ loadResources?: () => { doc: Doc } | {} }>(), ReadsDoc, Exec, Red));
// main: an error too
// prettier-ignore
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, v<{ loadResources?: (() => { doc: Doc }) | (() => { other: 1 }) }>(), ReadsDoc, Exec, Red));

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
// @ts-expect-error - redactResponse may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (u) => (flag ? redact(u) : u), or choose between two whole pipes
toExpressHandler(HTPipe(San, Pre, Fin, { execute: () => v<Full>() }, v<{ redactResponse?: (u: Full) => { id: string } }>(), RedFull));

describe('maybe-stage-union-return', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(GivesUser).not.toBeAny();
  });
});
