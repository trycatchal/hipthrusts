// REFUSED CASES from test/regression/union-contribution-shapes.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Union-typed fragments: subtype, unrelated, discriminated, two loaders.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
type User = { id: string; isAdmin: boolean };
declare const flag: boolean;
const Ambient = {
  extractAmbient: (req: { user: User | null }) => ({ user: req.user }),
};
const San = { sanitizeInputs: () => ({}) };
// A: principal vs principal+extra (subtype)  -> expect fine
const A = flag
  ? {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user
          ? { principal: c.ambient.user, isAdmin: true as const }
          : false,
    }
  : {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user ? { principal: c.ambient.user } : false,
    };
// B: unrelated contributions
const B = flag
  ? {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user ? { principal: c.ambient.user, adminId: 'x' } : false,
    }
  : {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user ? { principal: c.ambient.user, memberId: 'y' } : false,
    };
// prettier-ignore
HTPipeWithInfer(Ambient, San, B, { finalAuthorize: (c) => !!c.principal }); // refused: union-fragment +follow-on
// C: literal-discriminated
const C = flag
  ? {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user
          ? { principal: c.ambient.user, role: 'admin' as const }
          : false,
    }
  : {
      preAuthorize: (c: { ambient: { user: User | null } }) =>
        c.ambient.user
          ? { principal: c.ambient.user, role: 'member' as const }
          : false,
    };
// prettier-ignore
HTPipeWithInfer(Ambient, San, C, { finalAuthorize: (c) => c.role === 'admin' }); // refused: union-fragment +follow-on
// D: two different loaders
const D = flag
  ? {
      loadResources: async (c: { inputs: {} }) => ({
        post: { id: '1', draft: true },
      }),
    }
  : {
      loadResources: async (c: { inputs: {} }) => ({
        post: { id: '1' },
        archived: false,
      }),
    };
// prettier-ignore
HTPipeWithInfer(Ambient, San, { preAuthorize: () => true }, D, { // refused: union-fragment
  finalAuthorize: (c) => !!c.post, // refused: union-fragment +follow-on
});
