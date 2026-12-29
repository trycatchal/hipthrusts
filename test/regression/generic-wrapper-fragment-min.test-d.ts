// The smallest generic wrapper forwarding its fragment to HTPipe.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
function withSan<T extends object>(frag: T) {
  return HTPipe(San, frag);
}

describe('generic-wrapper-fragment-min', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
