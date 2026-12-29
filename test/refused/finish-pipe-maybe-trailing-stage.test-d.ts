// REFUSED CASES from test/regression/finish-pipe-maybe-trailing-stage.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
const maybeFin: { finalAuthorize?: (c: { principal: User }) => boolean } = {};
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
toExpressHandler(finishPipe(full, { redactResponse: flag ? (u: { id: string }) => u : undefined })); // refused: maybe-stage
// main: an error too (TS2322)
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.other, but the redactResponse before it returns no such key
const readsOther = finishPipe(full, { redactResponse: (u: { id: string; other: string }) => u });
// valid
// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: flag ? loadDoc : undefined, finalAuthorize: (c: { principal: User }) => c.principal.role === 'admin', execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// prettier-ignore
toExpressHandler(finishPipe(front, { loadResources: flag ? loadDoc : undefined, finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// prettier-ignore
toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => true : undefined, finalAuthorize: (c) => c.principal.role === 'admin', execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, GivesUser, Fin), { ...maybeFin, execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, GivesUser, Fin), { etag: flag ? (c: { principal: User }) => c.principal.id : undefined, execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(front, Fin, { execute: () => ({ ok: true }) }), { execute: flag ? () => ({ ok: false }) : undefined, redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// the pipe also provides the key: either value
// prettier-ignore
toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: v<User>() }) : undefined, finalAuthorize: (c) => c.principal.role === 'admin', execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage +follow-on
// the stage that may be undefined in the pipe: the inline stage's context
// hasn't what it returns
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(front, { loadResources: flag ? loadDoc : undefined }), { finalAuthorize: (c) => c.principal.role === 'admin', execute: () => ({ ok: true }), redactResponse: (u) => u })); // refused: maybe-stage
