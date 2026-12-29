// Spreading two HTPipe results into one object.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// Spreading two HTPipe results into one object keeps both results'
// recorded problems: the hipthrusts_broken_pipe mark is a real key, so
// the spread keeps it whatever is spread after it. (The one `compiles
// (hole)` note marks a result built from an array spread, which carries no
// mark.)
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import { withDefaultImplementations } from '../../src/core.js';

const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

// (a) chained sanitizers: the second reads `b`, the first returns only `a`
// compiles (main: TS2769 No overload matches this call.)
const inputs = HTPipe(
  { sanitizeInputs: (u: { a: string }) => ({ a: String(u.a) }) },
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { b: string }) => ({ b: u.b.trim() }) }
);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(HTPipe(inputs, Pre, Tail));
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler({ ...inputs, ...HTPipe(Pre, Tail) });
// main: an error too (TS2345)
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(HTPipe({ ...inputs, ...HTPipe(Pre, Tail) }));
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
withDefaultImplementations({ ...inputs, ...HTPipe(Pre, Tail) });
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  finishPipe(
    { ...inputs, ...HTPipe(Pre) },
    {
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (x) => x,
    }
  )
);

// (b) array spread of fragments the types can't check (async preAuthorize)
declare const extras: Array<{ preAuthorize: () => Promise<boolean> }>;
// main: an error too (TS2556)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
const withExtras = HTPipe({ sanitizeInputs: () => ({}) }, ...extras);
// main: compiles
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler(HTPipe(withExtras, Pre, Tail));
// main: compiles
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler({ ...withExtras, ...HTPipe(Pre, Tail) });

// (c) chained redactors: the second reads `s`, the first returns `{ n }`
const red = HTPipe(
  { sanitizeInputs: () => ({}) },
  Pre,
  {
    finalAuthorize: () => true,
    execute: () => 1,
    // compiles (main: TS2322 Type '(x: number) => { n: number; }' is not assignable to type '(unsafe: any, conte…)
    redactResponse: (x: number) => ({ n: x }),
  },
  // main: compiles
  // @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
  { redactResponse: (r: { s: string }) => r.s.length }
);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler(red);
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler({ ...red, ...HTPipe({ execute: () => 2 }) });

// (d) a never-typed argument
declare const nothing: never;
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const withNever = HTPipe({ sanitizeInputs: () => ({}) }, nothing);
// main: TS2345 Argument of type '{ extractAmbient: never; } & { extractInputs: never; } & { saniti…
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler(HTPipe(withNever, Pre, Tail));
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler({ ...withNever, ...HTPipe(Pre, Tail) });

// (e) control: an async preAuthorize IS kept (read from the member type)
const asyncPre = HTPipe(
  { sanitizeInputs: () => ({}) },
  { preAuthorize: async () => true }
);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler({ ...asyncPre, ...HTPipe(Tail) });

describe('spread-two-results', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
