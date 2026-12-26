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
const viaLoad = HTPipe(San, Pre, { loadResources: loadsUser }, NeedsUser, Tail);
// (a loader that may return any key may return the reserved `defer`; as
// when it is definite, that is an error, with the index-signature
// sentence)
const viaAny = HTPipe(
  San,
  Pre,
  // main: compiles
  // @ts-expect-error - loadResources returns a type with an index signature (its values: unknown), so it may hold any key, the lifecycle's reserved defer included; declare the keys it returns (Record<string, never> or {} for none)
  { loadResources: loadsAnything },
  NeedsUser,
  Tail
);
const other = HTPipe(San, Pre, { loadResources: loadsOther }, NeedsUser, Tail);
const ReadsInPre = { preAuthorize: (c: { user: User }) => !!c.user.id };
const after = HTPipe(
  San,
  ReadsInPre,
  { loadResources: loadsUser },
  Final,
  Tail
);
// could have provided it: the note
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.user, but no stage that runs before finalAuthorize provides it (loadResources may be undefined, so it isn't counted as a stage)
toExpressHandler(viaLoad);
// main: an error too (TS2345)
// @ts-expect-error - loadResources returns a type with an index signature (its values: unknown), so it may hold any key, the lifecycle's reserved defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(viaAny);
// provides something else: no note
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.user, but no stage that runs before finalAuthorize provides it
toExpressHandler(other);
// runs after the reader: no note
// main: compiles
// @ts-expect-error - preAuthorize reads ctx.user, but no stage that runs before preAuthorize provides it
toExpressHandler(after);

describe('maybe-stage-note', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(NeedsUser).not.toBeAny();
  });
});
