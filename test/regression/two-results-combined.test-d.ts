// Combining two HTPipe results in one object.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// Combining two HTPipe results in one object: is the left one's recorded
// (phantom-only) problem kept?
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

// chained-sanitizer problem (recorded only in state.problem)
// compiles (main: TS2769 No overload matches this call.)
const ps = HTPipe(
  { sanitizeInputs: () => ({ a: 1 }) },
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { b: string }) => ({ b: u.b.toUpperCase() }) }
);
const rest = HTPipe(Pre, Tail);
// baseline: piping them is an error
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(HTPipe(ps, rest));
// spread of both
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler({ ...ps, ...rest }); // EXPECT error
// Object.assign of both
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(Object.assign({}, ps, rest)); // EXPECT error
// re-piped spread
// main: an error too (TS2345)
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(HTPipe({ ...ps, ...rest })); // EXPECT error

// array-spread problem, then combined
const extras: Array<{ preAuthorize: () => Promise<boolean> }> = [];
// main: an error too (TS2556)
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
const withExtras = HTPipe(San, ...extras);
// main: compiles
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
toExpressHandler({ ...withExtras, ...HTPipe(Pre, Tail) });

// never-typed argument problem
declare const nothing: never;
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
const withNever = HTPipe(San, nothing);
// main: compiles
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
toExpressHandler({ ...withNever, ...HTPipe(Pre, Tail) }); // EXPECT error

// same-kind key mismatch (pre contributes principal as string; later pre reads it as User)
const sameKind = HTPipe(
  San,
  // compiles (main: TS2322 Type '() => { principal: string; }' is not assignable to type '(context: any) => bo…)
  { preAuthorize: () => ({ principal: 'x' }) },
  // main: compiles
  // @ts-expect-error - preAuthorize reads ctx.principal as an object, but the preAuthorize before it provides it as string
  {
    preAuthorize: (c: { principal: User }) => !!c.principal.id,
  }
);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.principal as an object, but the preAuthorize before it provides it as string
toExpressHandler({ ...sameKind, ...HTPipe(Tail) }); // EXPECT error

// redactor chain problem
const red = HTPipe(
  San,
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
toExpressHandler({ ...HTPipe(Tail), ...red }); // right has the problem: kept?
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.s, but the redactResponse before it returns no such key
toExpressHandler({ ...red, ...HTPipe({ execute: () => 2 }) }); // EXPECT error

describe('two-results-combined', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
