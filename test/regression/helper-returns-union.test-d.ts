// A helper with an if, whose return type is a union nobody asked for.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; isAdmin: boolean };

// A helper with an if: its return type is a union without the author asking for one.
const requireRole = (role: 'admin' | 'member') =>
  role === 'admin'
    ? {
        preAuthorize: (c: { ambient: { user: User | null } }) =>
          c.ambient.user?.isAdmin
            ? { principal: c.ambient.user, isAdmin: true as const }
            : false,
      }
    : {
        preAuthorize: (c: { ambient: { user: User | null } }) =>
          c.ambient.user ? { principal: c.ambient.user } : false,
      };

const Ambient = {
  extractAmbient: (req: { user: User | null }) => ({ user: req.user }),
};
const San = { sanitizeInputs: () => ({}) };

const h = toExpressHandler(
  HTPipeWithInfer(Ambient, San, requireRole('admin'), {
    finalAuthorize: () => true,
    execute: (ctx) => ctx.principal.id,
    redactResponse: (id) => ({ id }),
  })
);
void h;

describe('helper-returns-union', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
