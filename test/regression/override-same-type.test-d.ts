// A spread override whose type matches the pipe's own stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// A spread override whose type is mutually assignable with the pipe's own
// stage type makes StateOf reuse the phantom: the override's needs are not read.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, Pre, Tail);

// main: TS2769 No overload matches this call.
// @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
toExpressHandler(HTPipe(good, { execute: (c: { principal?: User }) => 1 }));
// main: TS2345 Argument of type '{ execute: (c: { principal?: User; }) => number; finalAuthorize: …
// @ts-expect-error - this handler is typed never, so there are no stages to check; combining values whose types conflict (Object.assign, an intersection type) can make a type never
toExpressHandler({
  ...San,
  ...Pre,
  ...Tail,
  execute: (c: { principal?: User }) => 1,
});
// main: TS2345 Argument of type '{ execute: (c: { principal?: User; }) => number; sanitizeInputs: …
// @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
toExpressHandler({ ...good, execute: (c: { principal?: User }) => 1 });
// compiles (main: TS2345 Argument of type '{ finalAuthorize: (c: { tenant?: string; }) => boolean; sanitizeI…)
toExpressHandler({
  ...good,
  // main: compiles
  // @ts-expect-error - finalAuthorize reads ctx.tenant, but no stage that runs before finalAuthorize provides it
  finalAuthorize: (c: { tenant?: string }) => c.tenant !== 'blocked',
});
// compiles (main: TS2345 Argument of type '{ redactResponse: (x: number, c: { principal?: User; }) => number…)
toExpressHandler({
  ...good,
  // main: compiles
  // @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
  redactResponse: (x: number, c: { principal?: User }) => x,
});
// main: TS2345 Argument of type '{ execute: (c: { principal: unknown; }) => number; sanitizeInputs…
// @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
toExpressHandler({ ...good, execute: (c: { principal: unknown }) => 1 });

describe('override-same-type', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
