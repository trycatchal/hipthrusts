// Refused: a fragment (an HTPipe argument or a finishPipe handler) typed
// with an index signature (`Record<string, F>`, `{ [k: string]: F;
// preAuthorize?: G }`, `Record<string, F> & { … }`). Refused since 84e9a73
// (and template-literal keys a stage key fits since b9df2b4), because such
// a fragment may hold a function under any stage key, which the lifecycle
// calls although the types can't see it.
//
// Each case below is valid code, as it was written when it was supported:
// before 84e9a73 a stage declared next to the index signature was checked
// as declared, and these compiled. The refusal rejects each with "this
// fragment's type has an index signature (Record<string, …>), so it may
// hold stages the types can't see, which the lifecycle would still call;
// declare the keys the fragment has instead". The rewrite it suggests:
// declare the fragment's keys (`v<{ preAuthorize?: () => boolean }>()`).
//
// Each line the refusal rejects ends with `// refused: index-frag`. pnpm
// check:refused checks that each fails with that sentence and that nothing
// else fails. Reviving support should make the marked lines compile.
// (The rows of index-signature-declared-stage that were errors for another
// reason before the refusal, such as an arity or a Promise-returning
// preAuthorize declared next to the index signature, aren't here: they
// weren't valid. Their sentences before the refusal are in that file at
// 84e9a73^.)

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
type AnyFn = (...a: any[]) => any;

// From index-signature-declared-stage before 84e9a73 ("compiles"; main
// compiled both)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: () => boolean }>(), Fin, Exec, Red)); // refused: index-frag
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn | undefined; finalAuthorize?: (c: { inputs: { id: string } }) => boolean }>(), Fin, Exec, Red)); // refused: index-frag
// The rows 84e9a73 recorded as valid before it ("The fragments these were
// valid as before now need their keys declared"; main compiled them)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<Record<string, unknown>>(), Fin, Exec, Red)); // refused: index-frag
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, Pre), v<Record<string, AnyFn> & { finalAuthorize: () => boolean; execute: () => { ok: boolean }; redactResponse: (u: { ok: boolean }) => { ok: boolean } }>())); // refused: index-frag

describe('refused: index-frag', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(San).not.toBeAny();
  });
});
