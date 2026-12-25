// A combination of broken results given to each entry point.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toHonoHandler } from '../../src/hono.js';
import { toFastifyHandler } from '../../src/fastify.js';
import { withDefaultImplementations } from '../../src/core.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
const brokenA = HTPipe(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  San,
  flag
    ? { sanitizeInputs: (u: { s: string }) => u }
    : { sanitizeInputs: (u: { t: string }) => u },
  Rest
);
const brokenB = HTPipe(
  San,
  // compiles (main: TS2345 Argument of type '{ preAuthorize: () => boolean; finalAuthorize: () => boolean; exe…)
  Rest,
  flag
    ? { redactResponse: (u: { y: 1 }) => u }
    : { redactResponse: (u: { z: 1 }) => u }
);
// compiles (main: TS2769 No overload matches this call.)
const both = HTPipe(brokenA, brokenB);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toHonoHandler(both);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
toFastifyHandler(both);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
withDefaultImplementations(both);
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.z, but the redactResponse before it returns no such key
withDefaultImplementations(Object.assign({}, brokenA, brokenB));

describe('broken-results-every-entry-point', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
