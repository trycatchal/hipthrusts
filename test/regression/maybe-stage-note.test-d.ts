// A loader that may be undefined, which once got the "(<stage> may be
// undefined, so it isn't counted as a stage)" note on a "no stage provides
// it" sentence: HTPipe now refuses a stage that may be undefined, at the
// call and again at the adapter (the valid cases are in
// test/refused/maybe-stage-note.test-d.ts).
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
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
const viaLoad = HTPipe(San, Pre, { loadResources: loadsUser }, NeedsUser, Tail);
// (a loader that may return any key may return the reserved `defer`; as
// when it is definite, that is an error, with the index-signature
// sentence)
const viaAny = HTPipe(
  San,
  Pre,
  // main: compiles
  // @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
  { loadResources: loadsAnything },
  NeedsUser,
  Tail
);
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
const other = HTPipe(San, Pre, { loadResources: loadsOther }, NeedsUser, Tail);
const ReadsInPre = { preAuthorize: (c: { user: User }) => !!c.user.id };
const after = HTPipe(
  San,
  ReadsInPre,
  // @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
  { loadResources: loadsUser },
  Final,
  Tail
);
// could have provided it: the note
// main: an error too (TS2345)
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(viaLoad);
// main: an error too (TS2345)
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(viaAny);
// provides something else: no note
// main: an error too (TS2345)
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(other);
// runs after the reader: no note
// main: compiles
// @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
toExpressHandler(after);

describe('maybe-stage-note', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(NeedsUser).not.toBeAny();
  });
});
