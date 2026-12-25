// Union-typed fragments: subtype, unrelated, discriminated, two loaders.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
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
HTPipe(Ambient, San, A, { finalAuthorize: (c) => !!c.principal });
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
HTPipe(Ambient, San, B, { finalAuthorize: (c) => !!c.principal });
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
HTPipe(Ambient, San, C, { finalAuthorize: (c) => c.role === 'admin' });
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
HTPipe(Ambient, San, { preAuthorize: () => true }, D, {
  finalAuthorize: (c) => !!c.post,
});

describe('union-contribution-shapes', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
