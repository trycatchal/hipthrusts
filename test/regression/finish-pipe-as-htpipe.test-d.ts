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

// A trailing stage that replaces a key: later inline stages read the new type
// (before this change: rejected, "…reads ctx.principal as a string
// intersected with an object type…")
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(front, { preAuthorize: (c) => ({ principal: c.principal.id }), finalAuthorize: (c) => c.principal.length > 0, execute: (c) => ({ who: c.principal }), redactResponse: (u) => u }));
// (before this change: rejected, "…reads ctx.role as \"admin\" | \"user\"…")
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, { preAuthorize: () => ({ role: v<Role>() }) }), { preAuthorize: (c) => ({ role: String(c.role) }), finalAuthorize: (c) => c.role.startsWith('a'), ...Ok }));
// (and a declared stage that reads the old type is rejected)
// (before this change: "…reads ctx.principal as a string intersected with
// an object type…")
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(finishPipe(front, { preAuthorize: () => ({ principal: 'anon' }), finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned', ...Ok }));
// (an inline stage: the error is at the read; before this change, at the
// adapter: "…reads ctx.principal as a string intersected with an object
// type…")
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(front, { preAuthorize: () => ({ principal: 'anon' }), finalAuthorize: (c) => (
  // main: compiles
  // @ts-expect-error - TS2339 Property 'role' does not exist on type 'string'.
  c.principal.role !== 'banned'), ...Ok }));
// (a trailing loader typed `X | undefined` replaces the key too; before this
// change it compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(finishPipe(front, { loadResources: v<() => { principal: string } | undefined>(), finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned', ...Ok }));

// A trailing handler typed as a union: each member is checked (before this
// change these compiled, and valid unions were rejected with tsc's own error)
// main: compiles
// prettier-ignore
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(finishPipe(front, flag ? { loadResources: loadLock, finalAuthorize: (c: { locked: boolean }) => !c.locked, ...Ok } : { finalAuthorize: (c: { locked: boolean }) => !c.locked, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(finishPipe(front, flag ? { preAuthorize: isAdmin, finalAuthorize: (c: { isAdmin: boolean }) => c.isAdmin, ...Ok } : { finalAuthorize: (c: { isAdmin: boolean }) => c.isAdmin, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(finishPipe(front, flag ? { finalAuthorize: (c: { principal: User }) => c.principal.role === 'admin', ...Ok } : { ...Ok }));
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
declare const either: typeof adminOnly | typeof hasLoader;

// A conditional load (a union return) doesn't provide the key to a stage
// that declares it non-optional (see conditional-load-readers.test-d.ts)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but loadResources may return a result without it; declare it optional in finalAuthorize's context (doc?: …) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(front, { loadResources: (): { doc: { ownerId: string } } | {} => ({}), finalAuthorize: (c: { doc: { ownerId: string } }) => !!c.doc, ...Ok }));
// (before this change: compiled)
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but loadResources may return a result without it; declare it optional in finalAuthorize's context (doc?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(front, { loadResources: (): { doc: { ownerId: string } } | {} => ({}), finalAuthorize: (c: { doc: { ownerId: string } }) => !!c.doc, ...Ok }));

// Excess properties on the handler literal
// main: an error too (TS2353)
// prettier-ignore
// @ts-expect-error - TS2353 Object literal may only specify known properties, and 'extractAmbient' does not exist
toExpressHandler(finishPipe(front, { extractAmbient: () => ({}), finalAuthorize: () => true, ...Ok }));
// main: an error too (TS2353)
// prettier-ignore
// @ts-expect-error - TS2353 Object literal may only specify known properties, and 'extractInputs' does not exist
toExpressHandler(finishPipe(front, { extractInputs: () => ({}), finalAuthorize: () => true, ...Ok }));
// main: an error too (TS2353)
// prettier-ignore
// @ts-expect-error - extra is not a stage or responseMeta, so it would be ignored; did you mean extractAmbient?
toExpressHandler(finishPipe(front, { finalAuthorize: () => true, ...Ok, extra: 1 }));
// main: an error too (TS2561)
// prettier-ignore
// @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler(finishPipe(front, { finalAuthorise: () => true, ...Ok }));
// (and the adapter says the call failed, not that a stage is missing)
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
toExpressHandler(finishPipe(front, { finalAuthorise: (c) => c.principal.role === 'admin', ...Ok }));

describe('finishPipe as HTPipe', () => {
  it('types a functional responseMeta with the finished context', () => {
    const finished = finishPipe(front, {
      loadResources: () => ({ doc: { ownerId: 'u1' } }),
      finalAuthorize: (c) => c.doc.ownerId === c.principal.id,
      execute: () => ({ n: 1 }),
      redactResponse: (u) => ({ m: u.n }),
      responseMeta: (c) => {
        expectTypeOf(c.response).toEqualTypeOf<{ m: number }>();
        expectTypeOf(c.doc).toEqualTypeOf<{ ownerId: string }>();
        expectTypeOf(c.principal).toEqualTypeOf<User>();
        expectTypeOf(c.inputs).toEqualTypeOf<{ id: string }>();
        // @ts-expect-error - TS2339 Property 'nope' does not exist
        void c.nope;
        return { status: 201 };
      },
    });
    expectTypeOf<Msg<typeof finished>>().toEqualTypeOf<'ok'>();
  });

  it("makes responseMeta's response optional when there is an etag (a 304 has none)", () => {
    finishPipe(HTPipe(front, { finalAuthorize: () => true }), {
      etag: () => 'v1',
      ...Ok,
      responseMeta: (c) => {
        // @ts-expect-error - TS18048 'c.response' is possibly 'undefined'.
        void c.response.ok;
        return { status: c.response ? 200 : 304 };
      },
    });
  });

  it("checks responseMeta's return", () => {
    finishPipe(HTPipe(front, { finalAuthorize: () => true }), {
      ...Ok,
      // @ts-expect-error - TS2322 Type '() => { status: string; }' is not assignable to type 'ResponseMeta | ((ctx: NoInfer<
      responseMeta: () => ({ status: '201' }),
    });
    expectTypeOf<{ status: 201 }>().toExtend<ResponseMeta>();
  });

  it("doesn't let a stage typed `(ctx: any) =>` make later contexts any", () => {
    finishPipe(front, {
      finalAuthorize: (_c: any) => true,
      execute: (c) => {
        expectTypeOf(c.principal).toEqualTypeOf<User>();
        // @ts-expect-error - TS2339 Property 'nope' does not exist
        void c.nope;
        return { ok: true };
      },
      redactResponse: (u) => u,
      responseMeta: (c) => {
        // @ts-expect-error - TS2339 Property 'nope' does not exist
        void c.nope;
        return {};
      },
    });
  });

  it('reports an async trailing preAuthorize at the call', () => {
    // main: an error too (TS2345)
    // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
    finishPipe(HTPipe(San, Pre), { preAuthorize: async () => true, ...Ok });
  });

  it('types a nested HTPipe built from a type parameter', () => {
    function build<T extends object>(frag: T) {
      return HTPipe(HTPipe(San, Pre, frag), {
        finalAuthorize: () => true,
        ...Ok,
      });
    }
    // (before this change: TS2589 and TS2590 at the adapter)
    // main: an error (TS2345, TS2590)
    expectTypeOf(
      toExpressHandler(build({ loadResources: () => ({ doc: 1 }) }))
    ).toBeFunction();
  });
});
