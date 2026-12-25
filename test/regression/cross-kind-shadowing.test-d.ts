// A later stage kind replacing an earlier kind's key at run time.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// A later stage kind overrides an earlier kind's key at runtime (right wins); the types intersect.
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
// compiles: a known gap, as on main: loadResources replaces ctx.principal
// with a string at run time, and execute reads it as a User
toExpressHandler(
  HTPipe(
    San,
    { preAuthorize: () => ({ principal: { id: 'u' } as User }) },
    { loadResources: () => ({ principal: 'spoof' as string }) },
    {
      finalAuthorize: () => true,
      execute: (c: { principal: User }) => c.principal.id,
      redactResponse: (x: string) => x,
    }
  )
);

describe('cross-kind-shadowing', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
