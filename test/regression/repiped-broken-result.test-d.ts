// A pipe result with a problem, piped again.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
// compiles (main: TS2769 No overload matches this call.)
const inputs = HTPipe(
  { sanitizeInputs: () => ({ a: 1 }) },
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { b: string }) => u }
);
const Pre = { preAuthorize: () => true };
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
const p = HTPipe(inputs, Pre);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
const q = HTPipe({ ...inputs }, Pre);

describe('repiped-broken-result', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
