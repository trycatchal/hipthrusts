// REFUSED CASES from test/regression/finish-pipe-as-htpipe.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// finishPipe(pipe, handler) typed as HTPipe(pipe, handler): the handler is
// checked as HTPipe checks a fragment (each member of a union handler, a
// trailing stage that may be undefined or returns `| undefined`, a key a
// trailing stage replaces), and finishPipe adds what a trailing handler
// literal needs: its inline stages' contexts typed from the pipe, excess
// property checks, a functional responseMeta typed with the finished
// context, and no `any` leaking from one stage's context into the next.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import type { HipAdapterGate, ResponseMeta } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
type Role = 'admin' | 'user';
declare function v<T>(): T;
declare const flag: boolean;
// The sentence the adapters report for T, or 'ok'.
type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Pre = { preAuthorize: () => true };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const front = HTPipe(San, GivesUser);
const loadLock = async (c: { inputs: { id: string } }) => ({
  locked: c.inputs.id === 'locked',
});
const isAdmin = (c: { principal: User }) => ({
  isAdmin: c.principal.role === 'admin',
});
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
// (valid unions)
const hasLoader = {
  loadResources: loadLock,
  finalAuthorize: (c: { locked: boolean }) => !c.locked,
  ...Ok,
};
const adminOnly = {
  finalAuthorize: (c: { principal: User }) => c.principal.role === 'admin',
  ...Ok,
};
// main: compiles
toExpressHandler(finishPipe(front, flag ? hasLoader : adminOnly)); // refused: union-fragment
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(front, flag ? { loadResources: loadLock, finalAuthorize: (c: { locked: boolean }) => !c.locked, ...Ok } : { finalAuthorize: (c: { principal: User }) => c.principal.role === 'admin', ...Ok })); // refused: union-fragment
declare const either: typeof adminOnly | typeof hasLoader;
// main: compiles
toExpressHandler(finishPipe(front, either)); // refused: union-fragment
