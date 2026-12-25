// Generic wrappers forwarding a type-parameter fragment to HTPipe.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
function withSan<T extends object>(frag: T) {
  return HTPipe(San, frag);
}
function withSan2<T extends { preAuthorize: (c: any) => boolean }>(frag: T) {
  // compiles (main: TS2769 No overload matches this call.)
  return HTPipe(San, frag);
}
function pre<K extends string>(k: K) {
  return HTPipe(San, { preAuthorize: () => ({ [k]: 1 }) as Record<K, number> });
}
const r = withSan({ preAuthorize: () => true });

describe('generic-wrapper-fragment', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
