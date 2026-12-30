// REFUSED CASES from test/regression/maybe-stage-note.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// The "(<stage> may be undefined, so it isn't counted as a stage)" note on
// a "no stage provides it" sentence: added only when the possibly
// undefined stage runs earlier and could have provided the key.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Pre = { preAuthorize: () => true };
const Tail = {
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
const Final = { finalAuthorize: () => true };
const NeedsUser = { finalAuthorize: (c: { user: User }) => !!c.user.id };
declare const loadsUser: (() => { user: User }) | undefined;
declare const loadsOther: (() => { warmed: boolean }) | undefined;
declare const loadsAnything: (() => Record<string, unknown>) | undefined;
const viaLoad = HTPipe(San, Pre, { loadResources: loadsUser }, NeedsUser, Tail); // refused: maybe-stage
// (a loader that may return any key may return the reserved `defer`; as
// when it is definite, that is an error, with the index-signature
// sentence)
const viaAny = HTPipe(
  San,
  Pre,
  // main: compiles
  // @ts-expect-error - loadResources returns a type with an index signature (its values: unknown), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
  { loadResources: loadsAnything },
  NeedsUser,
  Tail
);
const other = HTPipe(San, Pre, { loadResources: loadsOther }, NeedsUser, Tail); // refused: maybe-stage
const ReadsInPre = { preAuthorize: (c: { user: User }) => !!c.user.id };
const after = HTPipe(
  San,
  ReadsInPre,
  { loadResources: loadsUser }, // refused: maybe-stage
  Final,
  Tail
);
