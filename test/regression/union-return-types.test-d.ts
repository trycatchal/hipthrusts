// Union-typed fragments whose members return different types.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ q: 's' }) };
const Pre = { preAuthorize: () => true };
const loadA = { loadResources: () => ({ doc: 1 }) };
const loadB = { loadResources: () => ({ other: 'x' }) };
const loadC = { loadResources: () => ({ doc: 1, other: 'x' }) };
HTPipe(San, Pre, flag ? loadA : loadB, {
  finalAuthorize: (c) => c.inputs.q === 's',
});
HTPipe(San, Pre, flag ? loadA : loadC, {
  finalAuthorize: (c) => c.inputs.q === 's',
});
const roleA = { preAuthorize: () => ({ role: 'admin' as string }) };
const roleB = { preAuthorize: () => ({ role: 'user' as string }) };
HTPipe(San, flag ? roleA : roleB, {
  finalAuthorize: (c) => c.role === 'admin',
});

describe('union-return-types', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
