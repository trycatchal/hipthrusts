// Spreading (or Object.assign-ing) an HTPipe result, then using or re-piping it.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// Spreading (or Object.assign-ing) an HTPipe result drops the phantom state;
// the stage surface it falls back to has lost some of what the state knew.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

// (a) async preAuthorize
const pa = HTPipe(
  { sanitizeInputs: () => ({}), preAuthorize: async () => true },
  Tail
);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(pa);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler({ ...pa });
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe({ ...pa }, {}));

// (b) redactor's context need
const pr = HTPipe(
  {
    sanitizeInputs: () => ({}),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: () => 1,
  },
  {
    redactResponse: (x: number, ctx: { principal: User }) => ({
      x,
      by: ctx.principal.id,
    }),
  }
);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
toExpressHandler(pr);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
toExpressHandler({ ...pr });

// (c) folded problem: chained sanitizer mismatch
const ps = HTPipe(
  // compiles (main: TS2322 Type '() => { a: number; }' is not assignable to type '(unsafeInputs: any) => { b: …)
  { sanitizeInputs: () => ({ a: 1 }) },
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { b: string }) => ({ b: u.b.toUpperCase() }) },
  { preAuthorize: () => true },
  Tail
);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(ps);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler({ ...ps });

// (d) override a stage with spread: hand-written path checks it again
toExpressHandler({
  ...HTPipe({ sanitizeInputs: () => ({}), preAuthorize: () => true }, Tail),
  // main: TS2322 Type '() => Promise<boolean>' is not assignable to type '((context: any) => any) & …
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
  preAuthorize: async () => true,
});

describe('spread-keeps-checks', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
