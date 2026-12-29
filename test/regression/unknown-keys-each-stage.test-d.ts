// An unknown-typed key nothing provides, in each stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Ex = { execute: () => 1 };
const Red = { redactResponse: (x: number) => x };
toExpressHandler(
  // main: compiles
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(
    San,
    { preAuthorize: (c: { revoked: unknown }) => !c.revoked },
    Fin,
    Ex,
    Red
  )
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - loadResources reads ctx.revoked, but no stage that runs before loadResources provides it
  HTPipe(
    San,
    Pre,
    { loadResources: (c: { revoked: unknown }) => ({}) },
    Fin,
    Ex,
    Red
  )
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize reads ctx.revoked, but no stage that runs before finalAuthorize provides it
  HTPipe(
    San,
    Pre,
    { finalAuthorize: (c: { revoked: unknown }) => !c.revoked },
    Ex,
    Red
  )
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.revoked, but no stage that runs before execute provides it
  HTPipe(San, Pre, Fin, { execute: (c: { revoked: unknown }) => 1 }, Red)
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - loadResources reads ctx.revoked, but no stage that runs before loadResources provides it
  HTPipe(
    San,
    Pre,
    { loadResources: (c: { revoked?: boolean }) => ({}) },
    Fin,
    Ex,
    Red
  )
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse reads ctx.revoked, but no stage that runs before redactResponse provides it
  HTPipe(San, Pre, Fin, Ex, {
    redactResponse: (x: number, c: { revoked?: boolean }) => x,
  })
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse reads ctx.revoked, but no stage that runs before redactResponse provides it
  HTPipe(San, Pre, Fin, Ex, {
    redactResponse: (x: number, c: { revoked: unknown }) => x,
  })
);

describe('unknown-keys-each-stage', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
