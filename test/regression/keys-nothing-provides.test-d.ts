// Optional, unknown and any keys nothing provides.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import type {
  // compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'HipAdapterGate'.)
  HipAdapterGate,
  // compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'OptionalStagesShape'.)
  OptionalStagesShape,
  HasResponseMeta,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// claim: optional and unknown keys nothing provides "were already rejected" (on main)
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(San, { preAuthorize: (c: { revoked?: boolean }) => !c.revoked }, Tail)
);
toExpressHandler(
  // main: compiles
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(San, { preAuthorize: (c: { revoked: unknown }) => !c.revoked }, Tail)
);
toExpressHandler(
  // main: compiles
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(San, { preAuthorize: (c: { revoked: any }) => !c.revoked }, Tail)
);
// tuple spread claim
const x = { preAuthorize: () => true };
const y = Tail;
toExpressHandler(HTPipe(San, ...([x, y] as const)));
// undefined past 16
declare const u: typeof Pre | undefined;
// main: compiles
// @ts-expect-error - argument 18 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
HTPipe(
  San,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  // compiles (main: TS2554 Expected 0-8 arguments, but got 18.)
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Tail,
  u
);
// tuple with an undefined member
declare const tu: [typeof San, typeof Pre | undefined, typeof Tail];
// main: an error too (TS2345)
// @ts-expect-error - argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
HTPipe(...tu);

describe('keys-nothing-provides', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
