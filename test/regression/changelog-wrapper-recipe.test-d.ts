// The CHANGELOG's generic-wrapper recipe, importing from the package entry.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// The CHANGELOG's migration recipe, importing from `hipthrusts` as it says.
import {
  HTPipe,
  // compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'HipAdapterGate'.)
  type HipAdapterGate,
  // compiles (main: TS2305 Module '"hipthrusts"' has no exported member 'OptionalStagesShape'.)
  type OptionalStagesShape,
  type HasResponseMeta,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
function wrap<
  T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
>(t: T) {
  return toExpressHandler(t);
}
wrap(
  HTPipe({
    sanitizeInputs: () => ({}),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x: number) => x,
  })
);

describe('changelog-wrapper-recipe', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
