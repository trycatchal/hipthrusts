// Refused: a preAuthorize, loadResources or finalAuthorize result typed
// with a template-literal pattern index signature (Record<`flag_${string}`,
// boolean>, or what a *To / *FromTo helper returns when its store key is
// typed `flag_${string}`, as a non-generic factory's parameter gives every
// call). It may hold any key that fits the pattern, so the types can't say
// which key it holds. Refused in round 13's fix commit, as a result typed
// with a string index signature already was (on 1.x too): before, it
// counted as providing every key that fits, so a reader of a key it never
// stored compiled, and its deny check passed everyone. (1.x rejected these
// calls too, with tsc's raw text: they were legal only on this branch,
// until round 13.)
//
// The cases below are valid code: each reads the key the result does hold.
// The refusal rejects them with "<stage> returns a type with an index
// signature (its values: …), so it may hold any key, the lifecycle's
// reserved inputs, ambient and defer included; declare the keys it returns
// (Record<string, never> or {} for none)". The rewrite: declare the keys; for a factory,
// make it generic in the key (`<K extends `flag_${string}`>(key: K) => …`),
// so that each call's result has its own key.
//
// Each line the refusal rejects ends with `// refused: index-result`.
// pnpm check:refused checks that each fails with that sentence and that
// nothing else fails. Reviving support should make the marked lines
// compile.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  FinalAuthorizeTo,
  HTPipe,
  LoadResourcesTo,
  PreAuthorize,
  PreAuthorizeTo,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
type Ctx = { inputs: { id: string } };
const loadFlag = (key: `flag_${string}`) =>
  LoadResourcesTo(async (c: Ctx) => c.inputs.id === 'x', key);
const preFlag = (key: `is_${string}`) =>
  PreAuthorizeTo((c: Ctx) => c.inputs.id === 'admin', key);
const finFlag = (key: `may_${string}`) =>
  FinalAuthorizeTo(async (c: Ctx) => c.inputs.id !== 'x', key);

// From the round-13 review (its h40 / h41 / h42 cases), each reading the
// key the result holds, deny-safe
// prettier-ignore
toExpressHandler(HTPipe(San, PreAuthorize(() => true), loadFlag('flag_suspended'), FinalAuthorize((c: { flag_suspended?: boolean }) => c.flag_suspended === false), Ok)); // refused: index-result
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, PreAuthorize(() => true), loadFlag('flag_suspended')), { finalAuthorize: (c: { flag_suspended?: boolean }) => c.flag_suspended === false, ...Ok })); // refused: index-result
// prettier-ignore
toExpressHandler(HTPipe(San, PreAuthorize(() => true), { loadResources: (): Record<`flag_${string}`, boolean> => ({ flag_suspended: false }) }, FinalAuthorize((c: { flag_suspended?: boolean }) => c.flag_suspended === false), Ok)); // refused: index-result
// prettier-ignore
toExpressHandler(HTPipe(San, preFlag('is_admin'), FinalAuthorize((c: { is_admin?: true }) => c.is_admin === true), Ok)); // refused: index-result
// prettier-ignore
toExpressHandler(HTPipe(San, PreAuthorize(() => true), finFlag('may_read'), { execute: (c: { may_read?: true }) => ({ ok: c.may_read === true }) }, { redactResponse: (u: { ok: boolean }) => u })); // refused: index-result

describe('refused: index-result', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(San).not.toBeAny();
  });
});
