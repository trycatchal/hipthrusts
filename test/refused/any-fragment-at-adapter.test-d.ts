// REFUSED CASES from test/regression/any-fragment-at-adapter.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
// the escape hatches: give the fragment a type, or cast the finished handler
const typed = anyFrag as { preAuthorize: () => boolean };
// a stage typed any is a typed fragment: accepted, as on main
toExpressHandler(HTPipe(San, { preAuthorize: anyFrag as any }, Tail)); // refused: any-stage
