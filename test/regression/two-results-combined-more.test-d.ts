// Combining pipe results that have problems with other pipes.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

// 1. a stage typed never inside a pipe, then spread with another pipe
// main: compiles
// @ts-expect-error - preAuthorize is typed never, so it is not a stage function
const withNeverStage = HTPipe(San, { preAuthorize: null as never });
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize is typed never, so it is not a stage function
toExpressHandler({ ...withNeverStage, ...HTPipe(Tail) });

// 2. finishPipe with a pre-built trailing stage whose need is unmet
const finalNeedsPrincipal = (c: { principal: User }) => !!c.principal.id;
const unmetFinish = finishPipe(HTPipe(San, Pre), {
  finalAuthorize: finalNeedsPrincipal,
  execute: () => 1,
  redactResponse: (x) => x,
});
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it with a compatible type
toExpressHandler(unmetFinish);
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it with a compatible type
toExpressHandler({ ...unmetFinish, ...HTPipe({ extractAmbient: () => ({}) }) });

// 3. Object.assign of two phantoms (problem in the LEFT)
// compiles (main: TS2769 No overload matches this call.)
const ps = HTPipe(
  { sanitizeInputs: () => ({ a: 1 }) },
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { b: string }) => ({ b: u.b }) }
);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(Object.assign({}, ps, HTPipe(Pre, Tail)));
// problem in the RIGHT
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(Object.assign({}, HTPipe(Pre, Tail), ps));
const good = HTPipe(San, Pre, Tail);
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => {}; } & { preAuthorize: () => boolean; } …)
  HTPipe(Object.assign({}, good, HTPipe({ extractAmbient: () => ({}) })))
);
// compiles (main: TS2345 Argument of type '{ loadResources: unknown; finalAuthorize: unknown; execute: unkno…)
toExpressHandler(
  HTPipe({ ...good, ...HTPipe({ extractAmbient: () => ({}) }) })
);

describe('two-results-combined-more', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
