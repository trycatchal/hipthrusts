// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe, HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const SanNeedsS = { sanitizeInputs: (u: { s: string }) => u };
const SanNeedsT = { sanitizeInputs: (u: { t: string }) => u };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
// (dropped: refused as union-fragment)
// (dropped: refused as union-fragment)
// (dropped: uses brokenH, refused here for another reason)
// (dropped: uses brokenA, refused here for another reason)
// (dropped: uses brokenH, refused here for another reason)
// CHANGELOG example: union members returning different types
const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
const asMember = { preAuthorize: () => ({ role: 'member' as const }) };
// (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// possibly-undefined argument
declare const maybe: { preAuthorize: () => boolean } | undefined;
// main: an error too (TS2345)
// @ts-expect-error - argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
HTPipe(San, maybe, Rest);
// (dropped: uses brokenA, refused here for another reason)
// (dropped: uses brokenA, refused here for another reason)
// (dropped: uses brokenA, refused here for another reason)
describe('broken-union-results-used', () => {
  it('type-checks as recorded', () => {});
});
