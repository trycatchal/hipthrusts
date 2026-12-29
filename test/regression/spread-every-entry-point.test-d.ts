// A spread pipe result given to every entry point.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import {
  toExpressHandler,
  makeExpressHandlerFactory,
} from '../../src/express.js';
import { toFastifyHandler } from '../../src/fastify.js';
import { toHonoHandler } from '../../src/hono.js';
import { toNextHandler } from '../../src/next.js';
import { toTrpcProcedure } from '../../src/trpc.js';
import { executeHipthrustable } from '../../src/core.js';
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const All = {
  extractAmbient: () => ({}),
  extractInputs: () => ({}),
  loadResources: () => ({}),
};
// compiles (main: TS2769 No overload matches this call.)
const inputs = HTPipe(
  { sanitizeInputs: (u: { a: string }) => ({ a: String(u.a) }) },
  // main: compiles
  // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
  { sanitizeInputs: (u: { b: string }) => ({ b: u.b.trim() }) }
);
const h = { ...inputs, ...HTPipe(Pre, Tail) };
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(h);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toFastifyHandler(h);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toHonoHandler(h);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toNextHandler(h);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toTrpcProcedure(h);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
makeExpressHandlerFactory({})(h);
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
executeHipthrustable({ ...inputs, ...HTPipe(All, Pre, Tail) }, {});
// controls
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toTrpcProcedure(HTPipe(inputs, Pre, Tail));
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
executeHipthrustable(HTPipe(All, inputs, Pre, Tail), {});

describe('spread-every-entry-point', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
