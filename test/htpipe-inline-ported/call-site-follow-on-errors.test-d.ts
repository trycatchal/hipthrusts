// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';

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
// non-function stage + valid inline sibling stages (TS2345 path)
// htpipe-rejects: inline
HTPipeWithInfer(
  San,
  // @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
  {
    // main: TS2769 No overload matches this call.
    preAuthorize: 5,
    // compiles (main: TS7006 Parameter 'ctx' implicitly has an 'any' type.)
    finalAuthorize: (ctx) => true,
    // compiles (main: TS7006 Parameter 'ctx' implicitly has an 'any' type.)
    execute: (ctx) => ctx.inputs,
    // compiles (main: TS7006 Parameter 'u' implicitly has an 'any' type.)
    redactResponse: (u) => u,
  }
);
// chain mismatch + inline siblings in later arguments
HTPipeWithInfer(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  San,
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { s: string }) => u },
  {
    // main: an error too (TS7006)
    preAuthorize: (ctx) => true,
    // main: an error too (TS7006)
    finalAuthorize: (ctx) => true,
    // main: an error too (TS7006)
    execute: (ctx) => ctx.inputs,
    // main: an error too (TS7006)
    redactResponse: (u) => u,
  }
);
// same-kind clash + inline siblings in the same fragment
HTPipeWithInfer(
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
  it('type-checks as recorded', () => {});
});
