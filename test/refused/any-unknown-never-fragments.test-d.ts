// REFUSED CASES from test/regression/any-unknown-never-fragments.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
// stage typed any
// compiles, as on main: a stage typed any is accepted
toExpressHandler(HTPipe(San, { preAuthorize: anyFrag as any }, Tail)); // refused: any-stage
// all adapters reject async preAuthorize pipe
const bad = HTPipe(San, { preAuthorize: async () => true }, Tail);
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
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
