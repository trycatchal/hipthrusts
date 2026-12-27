// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HTPipe,
  HipAdapterGate,
  OptionalStagesShape,
  HasResponseMeta,
  HTPipeWithInfer,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// tuple spread claim
const x = { preAuthorize: () => true };
const y = Tail;
// undefined past 16
declare const u: typeof Pre | undefined;
// main: compiles
// @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
HTPipeWithInfer(
  San,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  // compiles (main: TS2554 Expected 0-8 arguments, but got 18.)
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Pre,
  Tail,
  u
);
// tuple with an undefined member
declare const tu: [typeof San, typeof Pre | undefined, typeof Tail];
describe('keys-nothing-provides', () => {
  it('type-checks as recorded', () => {});
});
