// A generic function that builds a pipe from its own type parameter and
// adapts it (or runs it) inside the generic body.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import {
  toExpressHandler,
  makeExpressHandlerFactory,
} from '../../src/express.js';
import { toHonoHandler, makeHonoHandlerFactory } from '../../src/hono.js';
import {
  toFastifyHandler,
  makeFastifyHandlerFactory,
} from '../../src/fastify.js';
import { toNextHandler, makeNextHandlerFactory } from '../../src/next.js';
import { toTrpcProcedure } from '../../src/trpc.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';

const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const Rest = { execute: Tail.execute, redactResponse: Tail.redactResponse };
const toExpress = makeExpressHandlerFactory({});
const toHono = makeHonoHandlerFactory({});
const toFastify = makeFastifyHandlerFactory({});
const toNext = makeNextHandlerFactory({});

// (a) a type-parameter fragment, piped and adapted in the generic body
function route<T extends object>(frag: T) {
  // main: an error too (TS2345)
  // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
  return toExpressHandler(HTPipe(San, Pre, frag, Rest));
}
route({ finalAuthorize: () => true });
function everyEntryPoint<T extends object>(frag: T) {
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; }' is not assignable to p…)
  const pipe = HTPipe(San, Pre, frag, Tail);
  // main: an error too (TS2345)
  // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
  toHonoHandler(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toFastifyHandler(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toNextHandler(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toTrpcProcedure(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toExpress(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toHono(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toFastify(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  toNext(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  withDefaultImplementations(pipe);
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  return executeHipthrustable(withDefaultImplementations(pipe), {});
}
// (b) a fragment that is only the type parameter
function bare<T extends object>(frag: T) {
  // main: an error too (TS2345)
  // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
  return toExpressHandler(HTPipe(frag));
}
// (c) constrained to have a stage
function constrained<T extends { finalAuthorize: (c: any) => boolean }>(
  frag: T
) {
  // main: an error too (TS2345)
  // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
  return toExpressHandler(HTPipe(San, Pre, frag, Rest));
}
// (d) the type parameter only types a stage's context parameter
function contextOf<C>() {
  return toExpressHandler(
    // main: an error too (TS2345)
    // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
    HTPipe(San, Pre, { finalAuthorize: (c: C) => !!c }, Rest)
  );
}
// (e) a class method piping `this` (its type is a type parameter)
class Handler {
  sanitizeInputs = (u: { b: string }) => u;
  build() {
    // main: an error too (TS2345)
    // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
    return toExpressHandler(HTPipe(San, this, Pre, Tail));
  }
}
// (f) finishPipe of a type-parameter pipe
function finish<T extends object>(pipe: T) {
  // main: an error too (TS2590, TS2345)
  // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
  toExpressHandler(finishPipe(HTPipe(San, Pre, pipe), Tail));
  // main: an error too (TS2345)
  // @ts-expect-error - (the same)
  return toExpressHandler(finishPipe(pipe, Tail));
}
// (g) returning the pipe instead compiles; its use is checked
function withPre<T extends object>(frag: T) {
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; }' is not assignable to p…)
  return HTPipe(San, Pre, frag);
}
function finished<T extends object>(frag: T) {
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; }' is not assignable to p…)
  return finishPipe(HTPipe(San, Pre, frag), Tail);
}
// compiles (main: TS2345 Argument of type '{ preAuthorize: () => boolean; } & { finalAuthorize: () => bo…)
toExpressHandler(withPre(Tail));
// compiles (main: TS2345 Argument of type 'FinishedPipe<{ preAuthorize: () => boolean; } & NonStageKeys<Pi…)
toExpressHandler(finished({ loadResources: () => ({ doc: 1 }) }));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
  withPre({
    ...Tail,
    finalAuthorize: (c: { principal: string }) => !!c.principal,
  })
);
// main: an error too (TS2345)
// @ts-expect-error - the handler has no finalAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(withPre(Rest));
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - loadResources reads ctx.principal, but no stage that runs before loadResources provides it
  finished({
    loadResources: (c: { principal: string }) => ({ p: c.principal }),
  })
);
// (h) a contribution typed by a type parameter: compiles while no stage
// reads it, and can't be checked once one does
function loaded<D extends { id: string }>(load: () => Promise<D>) {
  toExpressHandler(
    HTPipe(
      San,
      Pre,
      { loadResources: async () => ({ doc: await load() }) },
      Tail
    )
  );
  return toExpressHandler(
    // main: an error too (TS2345)
    // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
    HTPipe(San, Pre, {
      loadResources: async () => ({ doc: await load() }),
      finalAuthorize: (c: { doc: { id: string } }) => !!c.doc.id,
      execute: () => ({ ok: true }),
      redactResponse: (u: { ok: boolean }) => u,
    })
  );
}

describe('generic-pipe-then-adapt', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(route).toBeFunction();
    expectTypeOf(everyEntryPoint).toBeFunction();
    expectTypeOf(bare).toBeFunction();
    expectTypeOf(constrained).toBeFunction();
    expectTypeOf(contextOf).toBeFunction();
    expectTypeOf(Handler).toBeConstructibleWith();
    expectTypeOf(finish).toBeFunction();
    expectTypeOf(loaded).toBeFunction();
  });
});
