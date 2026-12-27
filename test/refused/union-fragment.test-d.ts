// Refused: an HTPipe call whose union-typed fragments make more than 8
// combinations (each union-typed argument multiplies the states the types
// fold, member by member). Refused since c308103, which lowered the cap
// from 16 to 8 to keep the check fast; before it, 9 to 16 combinations
// compiled. (1.x compiles the one-argument forms, a union of 9 or 16
// fragments, and rejects these four-argument ones with raw text.)
//
// The cases below are valid code, as they were written when they were
// supported ("16 combinations pass", "counts the members of one
// union-typed argument too"). The refusal rejects them with "this HTPipe
// call has more than 8 combinations of union-typed fragments (each
// union-typed argument multiplies them); give some of those fragments a
// single type", at the HTPipe call and again where the pipe is used. The
// rewrite it suggests: give some of those fragments a single type (a
// fragment whose stage returns a union, rather than a union of fragments).
//
// Each line the refusal rejects ends with `// refused: union-fragment`.
// pnpm check:refused checks that each fails with that sentence and that
// nothing else fails. Reviving support (raising the cap) should make the
// marked lines compile.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// a union of N fragments
type Many<N extends number, A extends 0[] = []> = A['length'] extends N
  ? never
  :
      | { preAuthorize: () => { [K in `k${A['length']}`]: 1 } }
      | Many<N, [...A, 0]>;
declare const nine: Many<9>;
declare const sixteen: Many<16>;
// (one union-typed argument each, with two members)
declare const u1:
  | { preAuthorize: () => { a1: 1 } }
  | { preAuthorize: () => { b1: 1 } };
declare const u2:
  | { preAuthorize: () => { a2: 1 } }
  | { preAuthorize: () => { b2: 1 } };
declare const u3:
  | { preAuthorize: () => { a3: 1 } }
  | { preAuthorize: () => { b3: 1 } };
declare const u4:
  | { preAuthorize: () => { a4: 1 } }
  | { preAuthorize: () => { b4: 1 } };

// From htpipe-arguments before c308103 ("16 combinations pass")
toExpressHandler(HTPipe(San, u1, u2, u3, u4, Tail)); // refused: union-fragment
// ("counts the members of one union-typed argument too")
toExpressHandler(HTPipe(San, sixteen, Tail)); // refused: union-fragment
// and the smallest count past the cap, both ways
toExpressHandler(HTPipe(San, nine, Tail)); // refused: union-fragment
toExpressHandler(HTPipe(San, u1, u2, u3, { ...u4 }, Tail)); // refused: union-fragment

describe('refused: union-cap', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(San).not.toBeAny();
  });
});
