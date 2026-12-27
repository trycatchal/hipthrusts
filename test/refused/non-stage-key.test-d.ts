// Refused: a fragment (an HTPipe argument, or a pipe result spread at an
// adapter) with a key that is neither a stage nor responseMeta. Refused
// since round 15, with misspelt stage keys (finalAuthorise), which would
// be ignored at run time, the check they were meant to add included; a
// key that is only a note is ignored the same way, so it is refused too.
// (1.x compiles these, and also a misspelt key next to a real stage.)
//
// The cases below are valid code: each extra key is data the lifecycle
// never reads. The refusal rejects them with "<key> is not a stage or
// responseMeta, so it would be ignored; check its spelling (the stages:
// …)". The rewrite: keep notes and other data out of the fragment (in a
// variable or comment of their own).
//
// Each line the refusal rejects ends with `// refused: non-stage-key`.

import { describe, expectTypeOf, it } from 'vitest';
import { FinalAuthorize, HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { role: 'admin' | 'member' };
const Base = HTPipe(
  { sanitizeInputs: () => ({}) },
  { preAuthorize: () => ({ principal: { role: 'admin' } as User }) },
  { execute: () => 1, redactResponse: (x: number) => x }
);
const AdminOnly = FinalAuthorize(
  (c: { principal: User }) => c.principal.role === 'admin'
);
const Documented = { ...AdminOnly, description: 'admins only' };

toExpressHandler(HTPipe(Base, { ...AdminOnly, note: 'admins only' })); // refused: non-stage-key
toExpressHandler(HTPipe(Base, Documented)); // refused: non-stage-key
toExpressHandler({ ...HTPipe(Base, AdminOnly), route: '/admin' }); // refused: non-stage-key

describe('non-stage-key', () => {
  it('compiled while supported', () => {
    expectTypeOf(Documented.description).toBeString();
  });
});
