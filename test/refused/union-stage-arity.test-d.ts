// REFUSED CASES from test/regression/union-stage-arity.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A stage typed as a union of functions, one member of which requires an
// argument the lifecycle never passes.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
type Check =
  | ((c: unknown) => boolean)
  | ((c: unknown, role: string) => boolean);
declare const check: Check;
// main: an error too (TS2322)
// @ts-expect-error - a member of preAuthorize's union type requires more than one argument, but the lifecycle calls preAuthorize with one
const inline = HTPipe(San, { preAuthorize: check }, Tail);
type Exec =
  | (() => { x: number })
  | ((c: unknown, db: { q(): number }) => { x: number });
declare const exec: Exec;
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
type Red =
  | ((u: { x: number }) => { x: number })
  | ((u: { x: number }, c: unknown, k: string) => { x: number });
declare const red: Red;
// controls: rest and optional parameters, in every member, are fine
type Loose =
  | ((c: unknown) => boolean)
  | ((c: unknown, k?: string) => boolean)
  | ((...all: unknown[]) => boolean);
declare const loose: Loose;
toExpressHandler(HTPipe(San, { preAuthorize: loose }, Tail)); // refused: union-fn
toExpressHandler({ ...good, preAuthorize: loose }); // refused: plain-config-at-adapter
