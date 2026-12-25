// Fragments typed any, unknown or never.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import { toFastifyHandler } from '../../src/fastify.js';
import { toHonoHandler } from '../../src/hono.js';
import { toNextHandler } from '../../src/next.js';
import { toTrpcProcedure } from '../../src/trpc.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
declare const anyFrag: any;
declare const unkFrag: unknown;
declare const neverFrag: never;
// any fragment: HTPipe accepts it, the adapter can't check the handler
// main: compiles
// @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
toExpressHandler(HTPipe(San, anyFrag, Tail));
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse); TS2345 Argument of type 'unknown' is not assignable to parameter of type 'Tpl<never, never, never, never, neve…
toExpressHandler(HTPipe(San, unkFrag, Tail));
// main: TS2345 Argument of type '{ extractAmbient: never; } & { extractInputs: never; } & { saniti…; TS2345 Argument of type '{ sanitizeInputs: () => {}; }' is not assignable to parameter of …
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(HTPipe(San, neverFrag, Tail));
// stage typed any
// compiles, as on main: a stage typed any is accepted
toExpressHandler(HTPipe(San, { preAuthorize: anyFrag as any }, Tail));
// all adapters reject async preAuthorize pipe
const bad = HTPipe(San, { preAuthorize: async () => true }, Tail);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toFastifyHandler(bad);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toHonoHandler(bad);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toNextHandler(bad);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toTrpcProcedure(bad);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '{ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execute: (con…
executeHipthrustable(bad, {});
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
withDefaultImplementations(bad);
// unmet dep in all adapters
const bad2 = HTPipe(
  San,
  { preAuthorize: () => true },
  {
    finalAuthorize: (c: { doc: string }) => !!c.doc,
    execute: () => 1,
    redactResponse: (x: number) => x,
  }
);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
toFastifyHandler(bad2);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
toHonoHandler(bad2);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
toNextHandler(bad2);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
toTrpcProcedure(bad2);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '{ finalAuthorize: (context: { doc: string; }) => PromiseOrSync<boolean>; execute: (co…
executeHipthrustable(bad2, {});
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
withDefaultImplementations(bad2);
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
toFastifyHandler(good);
toHonoHandler(good);
toNextHandler(good);
toTrpcProcedure(good);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '{ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execute: (con…
executeHipthrustable(good, {});
withDefaultImplementations(good);

describe('any-unknown-never-fragments', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
