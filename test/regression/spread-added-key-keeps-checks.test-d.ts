// A pipe spread (or Object.assign'd) with a non-stage key added, such as
// responseMeta, keeps the pipe's checks (a pipe with a stage that may be
// undefined is refused, and the adapter repeats the refusal; the valid
// cases are in test/refused/spread-added-key-keeps-checks.test-d.ts). And a pipe whose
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
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
const p = HTPipe(San, Pre, maybeLoad, Fin, Exec, Red);
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler({ ...p, responseMeta: { status: 201 } });
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(Object.assign({}, p, meta));
// main: an error too
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(HTPipe({ ...p, ...meta }));
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler({ ...p, ...Exec2 });
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(Object.assign({}, p, Exec2));
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(v<typeof p & typeof Exec2>());
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toHonoHandler({ ...p, etag: () => 'v1' });

// the CHANGELOG's maybeFinal, then a definite finalAuthorize
declare const maybeFinal: {
  finalAuthorize?: (c: { principal?: User }) => boolean;
};
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
const q = HTPipe(San, Pre, maybeFinal, Fin, Exec, Red);
// main: compiles
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler({ ...q, responseMeta: { status: 201 } });
// main: compiles
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler(Object.assign({}, q, meta));
// main: compiles
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler({ ...q, ...Exec2 });
// main: compiles
// @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toHonoHandler({ ...q, etag: () => 'v1' });
// after a definite one of its kind
declare const maybePre: { preAuthorize?: (c: { principal?: User }) => boolean };
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler({ ...HTPipe(San, Pre, maybePre, Fin, Exec, Red), responseMeta: { status: 201 } });
// either value, after a stage that may be undefined
declare const mAnon: { preAuthorize?: () => { principal: string } };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler({ ...HTPipe(San, GivesUser, mAnon, ReadsRole, Exec, Red), responseMeta: { status: 201 } });
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
toExpressHandler({ ...HTPipe(San, GivesUser, mAnon, ReadsRole, Exec, Red), ...Exec2 });

// a definite stage reading an optional key nothing provides, in a pipe
// whose other stage was replaced (its stage type used to make the context
// parameter optional, which reads as needing nothing)
const NotBanned = {
  finalAuthorize: (c: { principal?: User }) => c.principal?.role !== 'banned',
};
const r = HTPipe(San, Pre, NotBanned, Exec, Red);
// main: an error too
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler({ ...r, responseMeta: { status: 201 } });
// main: an error too
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler({ ...r, ...Exec2 });
// main: an error too
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(Object.assign({}, r, Exec2));
// main: an error too
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe({ ...r, ...Exec2 }));
// main: an error too
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toHonoHandler({ ...r, etag: () => 'v1' });
// (nested, and piped again)
// main: an error too
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, Pre, HTPipe(NotBanned), Exec, Red));

// an etag added to the spread is still re-read and checked
const ok = HTPipe(San, GivesUser, Fin, Exec, Red);
// main: compiles
// @ts-expect-error - etag reads ctx.nope, but no stage that runs before etag provides it
toHonoHandler({ ...ok, ...meta, etag: (c: { nope: string }) => c.nope });

// valid
toExpressHandler({ ...ok, responseMeta: { status: 201 } });
toExpressHandler(HTPipe(Object.assign({}, ok, meta, Exec2)));
toHonoHandler(
  HTPipe({
    ...ok,
    ...meta,
    etag: (c: { principal: User }) => c.principal.id,
  })
);
toExpressHandler({
  ...ok,
  responseMeta: (c: { response: { ok: boolean } }) => ({
    status: c.response.ok ? 200 : 500,
  }),
});
// main: an error too (1.x rejects this valid pipe)
toExpressHandler(
  HTPipe({ ...HTPipe(San, GivesUser, NotBanned, Exec, Red), ...Exec2 })
);

describe('spread-added-key-keeps-checks', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(ok).not.toBeAny();
  });
});
