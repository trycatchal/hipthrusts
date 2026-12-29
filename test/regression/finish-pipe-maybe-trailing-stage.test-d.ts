// finishPipe trailing stages that may be undefined (`flag ? f : undefined`,
// a spread optional property): such a stage isn't counted as present, and
// what it returns isn't counted as provided, as in HTPipe. A later inline
// stage's context has what that stage returns (as in HTPipe, for an inline
// stage after one of its own fragment), and an inline stage reads its whole
// context: it is rejected when such a key is in it.
// Also a trailing redactor after the pipe's: its declared input no longer
// counts as the handler's execute.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
type Doc = { id: string; ownerId: string };
declare function v<T>(): T;
declare const flag: boolean;
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Pre = { preAuthorize: () => true };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const Fin = { finalAuthorize: () => true };
const front = HTPipe(San, GivesUser);
const loadDoc = async (c: { inputs: { id: string } }) => ({ doc: v<Doc>() });
const loadLock = async (c: { inputs: { id: string } }) => ({
  locked: true as boolean,
});

// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { loadResources: flag ? loadDoc : undefined, finalAuthorize: (c) => c.doc.ownerId === c.principal.id, execute: (c) => c.doc, redactResponse: (u) => ({ id: u.id }) }));
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { loadResources: flag ? loadLock : undefined, finalAuthorize: (c) => !c.locked, execute: () => ({ ok: true }), redactResponse: (u) => u }));
// an inline loader that may be undefined
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { loadResources: flag ? () => ({ locked: true as boolean }) : undefined, finalAuthorize: (c) => !c.locked, execute: () => ({ ok: true }), redactResponse: (u) => u }));
// an inline execute
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(HTPipe(front, Fin), { loadResources: flag ? loadDoc : undefined, execute: (c) => c.doc, redactResponse: (u) => u }));
// a preAuthorize that may be undefined
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(HTPipe(San, Pre), { preAuthorize: flag ? () => ({ principal: v<User>() }) : undefined, finalAuthorize: (c) => c.principal.role === 'admin', execute: () => ({ ok: true }), redactResponse: (u) => u }));
// (a valid handler, rejected: its inline finalAuthorize doesn't read doc,
// but nothing tells it apart from one that does; declare the context it
// reads, or move the loader into the pipe: the controls below)
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { loadResources: flag ? loadDoc : undefined, finalAuthorize: (c) => c.principal.role === 'admin', execute: () => ({ ok: true }), redactResponse: (u) => u }));
// a declared finalAuthorize
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { loadResources: flag ? loadDoc : undefined, finalAuthorize: (c: { doc: Doc; principal: User }) => c.doc.ownerId === c.principal.id, execute: () => ({ ok: true }), redactResponse: (u) => u }));
// a required stage that may be undefined
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { finalAuthorize: flag ? (c: { principal: User }) => c.principal.role === 'admin' : undefined, execute: () => ({ ok: true }), redactResponse: (u) => u }));
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { finalAuthorize: flag ? (c) => c.principal.role === 'admin' : undefined, execute: () => ({ ok: true }), redactResponse: (u) => u }));
// main: compiles
// prettier-ignore
// @ts-expect-error - execute may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(finishPipe(HTPipe(front, Fin), { execute: flag ? () => ({ ok: true }) : undefined, redactResponse: (u: { ok: boolean }) => u }));
const maybeFin: { finalAuthorize?: (c: { principal: User }) => boolean } = {};
// main: compiles
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { ...maybeFin, execute: () => ({ ok: true }), redactResponse: (u) => u }));

// a trailing redactor after the pipe's
const full = HTPipe(
  San,
  Pre,
  Fin,
  { execute: () => ({ id: 'x', secret: 's' }) },
  {
    redactResponse: (u: { id: string; secret: string }) => ({ id: u.id }),
  }
);
// main: TS2345 Argument of type 'FinishedPipe<…
// prettier-ignore
toExpressHandler(finishPipe(full, { redactResponse: (u: { id: string }) => u }));
// main: an error too (TS2322)
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.other, but the redactResponse before it returns no such key
const readsOther = finishPipe(full, { redactResponse: (u: { id: string; other: string }) => u });
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.other, but the redactResponse before it returns no such key
toExpressHandler(readsOther);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.other, but the redactResponse before it returns no such key
toExpressHandler({ ...readsOther, responseMeta: { status: 201 } });
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.secret, but the execute result has no such key
toExpressHandler(finishPipe(HTPipe(San, Pre, Fin, { execute: () => ({ id: 'x' }) }), { redactResponse: (u: { id: string; secret: string }) => u }));

// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: loadDoc, finalAuthorize: (c) => c.doc.ownerId === c.principal.id, execute: (c) => c.doc, redactResponse: (u) => ({ id: u.id }) }));
// excess properties are still rejected (and the adapter says the call
// failed: these handlers have inline stages)
// prettier-ignore
// main: an error too (TS2353)
// @ts-expect-error - TS2353 Object literal may only specify known properties, and 'sanitizeInputs' does not exist
toExpressHandler(finishPipe(front, { finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u) => u, sanitizeInputs: () => ({}) }));
// prettier-ignore
// main: an error too (TS2353)
// @ts-expect-error - extra is not a stage or responseMeta, so it would be ignored; did you mean extractAmbient?
toExpressHandler(finishPipe(front, { loadResources: flag ? loadDoc : undefined, finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u) => u, extra: 1 }));

describe('finish-pipe-maybe-trailing-stage', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
