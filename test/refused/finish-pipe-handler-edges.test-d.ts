// REFUSED CASES from test/regression/finish-pipe-handler-edges.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// finishPipe's own typing at its edges: the 304 branch of a functional
// responseMeta's context when the pipe's etag may be undefined (or only
// some members of a union pipe have one), a handler typed any, and a
// responseMeta of the wrong type. And, in HTPipe and finishPipe alike, an
// inline stage after a stage that may be undefined and replaces a key.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there, and a
// `(before this change: …)` note what this branch reported before.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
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
const front = HTPipe(San, { preAuthorize: () => ({ principal: v<User>() }) });
const Body = {
  finalAuthorize: () => true,
  execute: () => ({ title: 't' }),
  redactResponse: (u: { title: string }) => ({ title: u.title }),
};
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const FailedCall =
  "hipthrusts: this finishPipe call has a type error (reported at the call), so its handler can't be checked here" as const;
describe("a functional responseMeta's 304 branch", () => {
  it('has no response when the pipe has an etag that may be undefined', () => {
    // (before this change: compiled, and a 304 threw on undefined.title)
    // main: an error (TS2769: no etag in an HTPipe fragment)
    // prettier-ignore
    finishPipe(HTPipe(front, { etag: flag ? () => 'x' : undefined }), { // refused: maybe-stage
      ...Body,
      responseMeta: (ctx) => {
        // @ts-expect-error - TS18048 'ctx.response' is possibly 'undefined'. // refused: maybe-stage +follow-on
        void ctx.response.title;
        return {};
      },
    });
  });
  it('has no response when the pipe gets an etag from a conditional spread', () => {
    // (before this change: compiled)
    // main: an error (TS2769)
    // prettier-ignore
    finishPipe(HTPipe(front, { ...(flag ? { etag: () => 'x' } : {}) }), { // refused: maybe-stage
      ...Body,
      responseMeta: (ctx) => {
        // @ts-expect-error - TS18048 'ctx.response' is possibly 'undefined'. // refused: maybe-stage +follow-on
        void ctx.response.title;
        return {};
      },
    });
  });
  it('has no response when a member of a union pipe has an etag', () => {
    const withETag = HTPipe(front, { etag: () => 'x' });
    const either = v<typeof withETag | typeof front>();
    // (before this change: compiled)
    // prettier-ignore
    finishPipe(either, { // refused: union-fragment
      ...Body,
      responseMeta: (ctx) => { // refused: union-fragment +follow-on
        // @ts-expect-error - TS18048 'ctx.response' is possibly 'undefined'. // refused: union-fragment +follow-on
        void ctx.response.title;
        return {};
      },
    });
    // compiles: a known gap. `flag ? withETag : front` is typed as front's
    // type (withETag's is a subtype of it, so TypeScript reduces the
    // union), so the etag is lost before finishPipe sees it; a 304 then
    // throws in responseMeta (a 500: fail-closed). Declare the union, or
    // narrow ctx.response.
    finishPipe(flag ? withETag : front, {
      ...Body,
      responseMeta: (ctx) => ({ headers: { t: ctx.response.title } }),
    });
  });
});
declare const anyH: any;
describe('an inline stage after a stage that may be undefined and replaces a key', () => {
  it('compiles as the sentence says: with a declared context that takes both', () => {
    // prettier-ignore
    toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c: { principal: User | string }) => typeof c.principal === 'string' || c.principal.role !== 'banned', ...Ok })); // refused: maybe-stage
    // prettier-ignore
    toExpressHandler(HTPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c: { principal: User | string }) => typeof c.principal === 'string' || c.principal.role !== 'banned', ...Ok })); // refused: maybe-stage
  });
  it('compiles with the stage that may be undefined moved into the pipe', () => {
    // prettier-ignore
    toExpressHandler(finishPipe(HTPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined }), { finalAuthorize: (c) => typeof c.principal === 'string' || c.principal.role !== 'banned', ...Ok })); // refused: maybe-stage
  });
});
