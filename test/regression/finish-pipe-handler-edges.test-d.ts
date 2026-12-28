// finishPipe's own typing at its edges: the 304 branch of a functional
// responseMeta's context when the pipe's etag may be undefined (or only
// some members of a union pipe have one), a handler typed any, and a
// responseMeta of the wrong type. And, in HTPipe and finishPipe alike, an
// inline stage after a stage that may be undefined and replaces a key.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there, and a
// `(before this change: …)` note what this branch reported before.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer, finishPipe } from '../../src/index.js';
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
  it('has a response when no etag may run', () => {
    finishPipe(HTPipe(front, { etag: undefined }), {
      ...Body,
      responseMeta: (ctx) => ({ headers: { t: ctx.response.title } }),
    });
    finishPipe(front, {
      ...Body,
      responseMeta: (ctx) => ({ headers: { t: ctx.response.title } }),
    });
  });
});

declare const anyH: any;
describe('a handler typed any', () => {
  it('is reported as unchecked, not as a failed call', () => {
    // (before this change: … this finishPipe call has a type error (reported at the call), …)
    // main: an error (TS2345)
    // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
    toExpressHandler(finishPipe(front, anyH));
    // (as HTPipe reports it)
    // @ts-expect-error - this handler can't be checked: a fragment's type is any
    toExpressHandler(HTPipe(front, anyH));
    // (before this change: … this finishPipe call has a type error (reported at the call), …)
    // main: an error (TS2345)
    // prettier-ignore
    // @ts-expect-error - this handler can't be checked: a fragment's type is any
    toExpressHandler(finishPipe(front, { ...anyH, finalAuthorize: () => true }));
  });
});

describe('a responseMeta of the wrong type', () => {
  it('is reported at the call, and the adapter says the call failed', () => {
    // (before this change: the adapter also printed tsc's raw "Types of
    // property 'responseMeta' are incompatible")
    // main: an error too (TS2322), at the property only
    // @ts-expect-error - responseMeta has status string, but a status must be a number (the HTTP status code)
    const r1 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      responseMeta: { status: '201' },
    });
    expectTypeOf<Msg<typeof r1>>().toEqualTypeOf<typeof FailedCall>();
    // @ts-expect-error - responseMeta returns a status that is string, but a status must be a number (the HTTP status code)
    const r2 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      responseMeta: () => ({ status: '201' }),
    });
    expectTypeOf<Msg<typeof r2>>().toEqualTypeOf<typeof FailedCall>();
    const Meta = { responseMeta: { status: '201' } };
    // main: an error too (TS2345)
    // @ts-expect-error - TS2345 Argument of type '{ responseMeta: { status: string; }; execute
    const r3 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      ...Meta,
    });
    expectTypeOf<Msg<typeof r3>>().toEqualTypeOf<typeof FailedCall>();
  });

  it('compiles when it is a ResponseMeta or returns one', () => {
    const r1 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      responseMeta: { status: 201, headers: { a: 'b' } },
    });
    expectTypeOf<Msg<typeof r1>>().toEqualTypeOf<'ok'>();
    const r2 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      responseMeta: (ctx) => ({ headers: { id: ctx.principal.id } }),
    });
    expectTypeOf<Msg<typeof r2>>().toEqualTypeOf<'ok'>();
  });
});

describe('an inline stage after a stage that may be undefined and replaces a key', () => {
  it('names the stage that may be undefined', () => {
    // (before this change: … reads ctx.principal as string, but the stages before finalAuthorize provide it as an object)
    // main: compiles
    // prettier-ignore
    // @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
    toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c) => c.principal.length > 0, ...Ok }));
    // (before this change: … reads ctx.principal as string, but the stages before finalAuthorize provide it as an object)
    // main: an error (TS7006: its inline ctx is untyped)
    // prettier-ignore
    // @ts-expect-error - the handler has no finalAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
    toExpressHandler(HTPipeWithInfer(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c) => c.principal.length > 0, ...Ok }));
    // a declared reader of the old type gets the same sentence
    // prettier-ignore
    // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned', ...Ok }));
  });
});
