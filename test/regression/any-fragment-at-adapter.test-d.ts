// A fragment typed `any` reaching an entry point that runs the handler.
// HTPipe accepts it (as 1.x did), but no check can see what it brings, so
// every adapter, factory and core entry point rejects the result.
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

declare const anyFrag: any;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
// HTPipe itself accepts it
const pipe = HTPipe(San, anyFrag, Tail);
const front = HTPipe(San, anyFrag);
// main: compiles
// @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
toExpressHandler(pipe);
// main: compiles
// @ts-expect-error - (the same)
toHonoHandler(pipe);
// main: compiles
// @ts-expect-error - (the same)
toFastifyHandler(pipe);
// main: compiles
// @ts-expect-error - (the same)
toNextHandler(pipe);
// main: compiles
// @ts-expect-error - (the same)
toTrpcProcedure(pipe);
// main: compiles
// @ts-expect-error - (the same)
makeExpressHandlerFactory({})(pipe);
// main: compiles
// @ts-expect-error - (the same)
makeHonoHandlerFactory({})(pipe);
// main: compiles
// @ts-expect-error - (the same)
makeFastifyHandlerFactory({})(pipe);
// main: compiles
// @ts-expect-error - (the same)
makeNextHandlerFactory({})(pipe);
// main: compiles
// @ts-expect-error - (the same)
withDefaultImplementations(pipe);
// main: compiles
// @ts-expect-error - (the same)
executeHipthrustable(withDefaultImplementations(pipe), {});
// a lone any argument
// main: compiles
// @ts-expect-error - (the same)
toExpressHandler(HTPipe(anyFrag));
// re-piped, spread over, or finished: still unchecked
// main: compiles
// @ts-expect-error - (the same)
toExpressHandler(HTPipe(front, Tail));
// main: compiles
// @ts-expect-error - (the same)
toExpressHandler({ ...front, ...Tail });
// main: compiles
// @ts-expect-error - (the same)
toExpressHandler(Object.assign({}, front, Tail));
// main: an error too (TS2345)
// @ts-expect-error - (the same)
toExpressHandler(finishPipe(front, Tail));
// main: an error too (TS2345)
// @ts-expect-error - (the same)
toExpressHandler(finishPipe(anyFrag, Tail));
// the escape hatches: give the fragment a type, or cast the finished handler
const typed = anyFrag as { preAuthorize: () => boolean };
toExpressHandler(HTPipe(San, typed, Tail));
toExpressHandler(pipe as any);
// (a handler typed any, as a whole, is not a fragment: accepted, as on main)
toExpressHandler(anyFrag);
// a stage typed any is a typed fragment: accepted, as on main
toExpressHandler(HTPipe(San, { preAuthorize: anyFrag as any }, Tail));

describe('any-fragment-at-adapter', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(pipe).not.toBeAny();
  });
});
