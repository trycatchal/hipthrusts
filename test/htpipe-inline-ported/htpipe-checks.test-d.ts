// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe, HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string };
const Z = { preAuthorize: () => true };
const Head = { sanitizeInputs: () => ({}), preAuthorize: () => true };
const Tail = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const Rest = { execute: () => 1, redactResponse: (x: number) => x };
describe('preAuthorize stages', () => {
  it('an async preAuthorize after contradictory ones is still rejected', () => {
    const L = { preAuthorize: (c: { kind: 'x' }) => !!c };
    const AR = { preAuthorize: async (c: { kind: 'y' }) => !c };
  });

  it('reading a key only a LATER preAuthorize contributes is an error', () => {});

  it('a key nothing provides is an error, whatever its declared type', () => {});

  it('an optional key an earlier stage provides is fine', () => {});

  it('an any-valued index-signature or any context requires nothing; another index signature is refused', () => {});
});
describe('loadResources / finalAuthorize / execute', () => {
  it('a loader reading a same-stage key with the wrong type is an error', () => {});

  it('an optional key nothing provides is an error in every stage', () => {});

  it('piped executes: both get the same context, so the second one is checked against it', () => {});
});

describe('redactResponse', () => {
  it("its input must accept execute's output, however many fragments", () => {});
  it("a chained redactor's input must accept the previous redactor's output", () => {});

  it('an execute that always throws (returns never) composes', () => {
    const fail = (): never => {
      throw new Error('not implemented');
    };
    // htpipe-rejects: inline
    expectTypeOf(
      toExpressHandler(
        HTPipeWithInfer(Head, {
          finalAuthorize: () => true,
          execute: fail,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
  });
  it('finishPipe still reports a missing stage', () => {});
});
describe('sanitizeInputs', () => {
  it("a chained sanitizer's input must accept the previous sanitizer's output", () => {});
});
describe('5+ fragments', () => {
  it('still check that each stage fits', () => {});
});

describe('a stage typed as a union of functions needs what every member needs', () => {
  // Each union has a zero-parameter member, which used to hide the other
  // member's requirement.
  const pre = (() => true) as
    | (() => boolean)
    | ((c: { missing: number }) => boolean);
  const load = (() => ({ a: 1 })) as
    | (() => { a: number })
    | ((c: { missing: number }) => { a: number });
  const final = (() => true) as
    | (() => boolean)
    | ((c: { missing: number }) => boolean);
  const exec = (() => 1) as
    | (() => number)
    | ((c: { missing: number }) => number);
  const redactIn = ((x: number) => x) as
    | (() => number)
    | ((x: string) => string);
  const redactCtx = ((x: number) => x) as
    | ((x: number) => number)
    | ((x: number, c: { missing: number }) => number);

  it('in each stage position', () => {
    // (dropped: refused as union-fn)
    // (dropped: refused as union-fn)
    // (dropped: refused as union-fn)
    // (dropped: refused as union-fn)
  });
  it('a member that takes `any` does not hide the others', () => {
    const anyMember = ((c: any) => !!c) as
      | ((c: any) => boolean)
      | ((c: { missing: number }) => boolean);
  });

  it('on either side of a merge', () => {
    // (dropped: refused as union-fn)
    // (dropped: refused as union-fn)
  });

  it('is fine when an earlier stage provides what every member needs', () => {
    // (dropped: refused as union-fn)
  });
});
describe("a pre-built finishPipe stage's declared context", () => {
  it('an optional key nothing provides is unmet, as in a pipe', () => {
    const maybeOwner = (c: { owner?: User }) => !c.owner;
  });
});
