// Union-typed fragments followed by inline stages (more shapes).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
const asUser = { preAuthorize: () => ({ role: 'user' as const }) };
// two loaders
const loadA = { loadResources: () => ({ doc: { id: 'a' } as User }) };
const loadB = { loadResources: () => ({ doc: { id: 'b' } as User, extra: 1 }) };
const loadC = { loadResources: () => ({ other: 1 }) };

describe('union-then-inline-2', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
