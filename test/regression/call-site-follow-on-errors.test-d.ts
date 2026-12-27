// The errors that follow a failed call.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
declare const f: boolean;
declare const nev: never;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const m = <K extends string>(k: K) => ({
  preAuthorize: () => ({ [k]: 1 }) as { [P in K]: number },
});
const u1 = f ? m('a1') : m('b1');
const u2 = f ? m('a2') : m('b2');
const u3 = f ? m('a3') : m('b3');
const u4 = f ? m('a4') : m('b4');
const u5 = f ? m('a5') : m('b5');
// 16 states + inline stages: no errors expected
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
HTPipe(San, u1, u2, u3, u4, {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  // main: compiles
  // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.
  execute: (ctx) => ctx.inputs,
  // main: compiles
  // @ts-expect-error - TS7006 Parameter 'u' implicitly has an 'any' type.
  redactResponse: (u) => u,
});
// never-typed argument + valid inline stages
// main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…
// @ts-expect-error - argument 2 is typed never, so it is not a fragment
HTPipe(San, nev, {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  // main: an error too (TS7006)
  // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.
  execute: (ctx) => ctx.inputs,
  // main: an error too (TS7006)
  // @ts-expect-error - TS7006 Parameter 'u' implicitly has an 'any' type.
  redactResponse: (u) => u,
});
// main: compiles
// @ts-expect-error - argument 1 is typed never, so it is not a fragment; TS7006 Parameter 'ctx' implicitly has an 'any' type.
HTPipe(nev, { preAuthorize: (ctx) => true });
// cap + valid inline stages
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
HTPipe(San, u1, u2, u3, u4, u5, {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  // main: compiles
  // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.
  execute: (ctx) => ctx.inputs,
  // main: compiles
  // @ts-expect-error - TS7006 Parameter 'u' implicitly has an 'any' type.
  redactResponse: (u) => u,
});
// non-function stage + valid inline sibling stages (TS2345 path)
HTPipe(San, {
  // main: TS2769 No overload matches this call.
  // @ts-expect-error - TS2322 Type 'number' is not assignable to type 'Slot<{ inputs: { a: number; }; defer: Defer; }, never> | undef…
  preAuthorize: 5,
  // compiles (main: TS7006 Parameter 'ctx' implicitly has an 'any' type.)
  finalAuthorize: (ctx) => true,
  // compiles (main: TS7006 Parameter 'ctx' implicitly has an 'any' type.)
  execute: (ctx) => ctx.inputs,
  // compiles (main: TS7006 Parameter 'u' implicitly has an 'any' type.)
  redactResponse: (u) => u,
});
// chain mismatch + inline siblings in later arguments
HTPipe(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  San,
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { s: string }) => u },
  {
    // main: an error too (TS7006)
    // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.
    preAuthorize: (ctx) => true,
    // main: an error too (TS7006)
    // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.
    finalAuthorize: (ctx) => true,
    // main: an error too (TS7006)
    // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.
    execute: (ctx) => ctx.inputs,
    // main: an error too (TS7006)
    // @ts-expect-error - TS7006 Parameter 'u' implicitly has an 'any' type.
    redactResponse: (u) => u,
  }
);
// same-kind clash + inline siblings in the same fragment
HTPipe(
  San,
  // compiles (main: TS2322 Type '() => { user: string; }' is not assignable to type '(context: any) => boolean…)
  { preAuthorize: () => ({ user: 'x' }) },
  // main: compiles
  // @ts-expect-error - preAuthorize reads ctx.user as number, but the preAuthorize before it provides it as string
  {
    preAuthorize: (c: { user: number }) => true,
    finalAuthorize: (ctx) => true,
    execute: (ctx) => ctx.inputs,
    redactResponse: (u) => u,
  }
);

describe('call-site-follow-on-errors', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
