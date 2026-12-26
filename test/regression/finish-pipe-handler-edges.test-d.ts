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
    finishPipe(HTPipe(front, { etag: flag ? () => 'x' : undefined }), {
      ...Body,
      responseMeta: (ctx) => {
        // @ts-expect-error - TS18048 'ctx.response' is possibly 'undefined'.
        void ctx.response.title;
        return {};
      },
    });
  });

  it('has no response when the pipe gets an etag from a conditional spread', () => {
    // (before this change: compiled)
    // main: an error (TS2769)
    finishPipe(HTPipe(front, { ...(flag ? { etag: () => 'x' } : {}) }), {
      ...Body,
      responseMeta: (ctx) => {
        // @ts-expect-error - TS18048 'ctx.response' is possibly 'undefined'.
        void ctx.response.title;
        return {};
      },
    });
  });

  it('has no response when a member of a union pipe has an etag', () => {
    const withETag = HTPipe(front, { etag: () => 'x' });
    const either = v<typeof withETag | typeof front>();
    // (before this change: compiled)
    finishPipe(either, {
      ...Body,
      responseMeta: (ctx) => {
        // @ts-expect-error - TS18048 'ctx.response' is possibly 'undefined'.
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
  it('is reported at the property, and the adapter says the call failed', () => {
    // (before this change: the adapter also printed tsc's raw "Types of
    // property 'responseMeta' are incompatible")
    // main: an error too (TS2322), at the property only
    const r1 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      // @ts-expect-error - TS2322 Type 'string' is not assignable to type 'number'.
      responseMeta: { status: '201' },
    });
    expectTypeOf<Msg<typeof r1>>().toEqualTypeOf<typeof FailedCall>();
    const r2 = finishPipe(front, {
      finalAuthorize: () => true,
      ...Ok,
      // @ts-expect-error - TS2322 Type '() => { status: string; }' is not assignable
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
    // @ts-expect-error - finalAuthorize reads ctx.principal as string, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as an object; declare finalAuthorize's context with a type that takes both
    toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c) => c.principal.length > 0, ...Ok }));
    // (before this change: … reads ctx.principal as string, but the stages before finalAuthorize provide it as an object)
    // main: an error (TS7006: its inline ctx is untyped)
    // prettier-ignore
    // @ts-expect-error - finalAuthorize reads ctx.principal as string, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as an object
    toExpressHandler(HTPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c) => c.principal.length > 0, ...Ok }));
    // a declared reader of the old type gets the same sentence
    // prettier-ignore
    // @ts-expect-error - finalAuthorize reads ctx.principal as an object, but preAuthorize may be undefined, so finalAuthorize gets ctx.principal from preAuthorize or from the stages before it, and one of them has it as string
    toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned', ...Ok }));
  });

  it('compiles as the sentence says: with a declared context that takes both', () => {
    // prettier-ignore
    toExpressHandler(finishPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c: { principal: User | string }) => typeof c.principal === 'string' || c.principal.role !== 'banned', ...Ok }));
    // prettier-ignore
    toExpressHandler(HTPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined, finalAuthorize: (c: { principal: User | string }) => typeof c.principal === 'string' || c.principal.role !== 'banned', ...Ok }));
  });

  it('compiles with the stage that may be undefined moved into the pipe', () => {
    // prettier-ignore
    toExpressHandler(finishPipe(HTPipe(front, { preAuthorize: flag ? () => ({ principal: 'anon' }) : undefined }), { finalAuthorize: (c) => typeof c.principal === 'string' || c.principal.role !== 'banned', ...Ok }));
  });
});
