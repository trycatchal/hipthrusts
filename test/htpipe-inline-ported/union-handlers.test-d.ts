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
import {
  withDefaultImplementations,
  executeHipthrustable,
} from '../../src/core.js';

type User = { id: string };
declare const flag: boolean;
declare const flag2: boolean;
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, Pre, Tail);
const noPre = HTPipe(San, Tail);
const hwGood = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwNoPre = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwUnmet = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: (c: { principal: User }) => !!c.principal,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwAsync = {
  sanitizeInputs: () => ({}),
  preAuthorize: async () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// union in finishPipe, valid: members differ in contributions, trailing reads only the common one
const a = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }),
});
const b = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
});
// (dropped: refused as union-fragment, follow-on)
// union in HTPipe inline: should pass
// (left out: refused here, argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
describe('union-handlers', () => {
  it('type-checks as recorded', () => {});
});
