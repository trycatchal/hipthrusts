// Union-typed handlers given to the adapters.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import {
  withDefaultImplementations,
  executeHipthrustable,
} from '../../src/core.js';
type User = { id: string };
declare const flag: boolean;
declare const flag2: boolean;
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, Pre, Tail);
const noPre = HTPipe(San, Tail);
const hwGood = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwNoPre = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwUnmet = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: (c: { principal: User }) => !!c.principal,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwAsync = {
  sanitizeInputs: () => ({}),
  preAuthorize: async () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

// valid
toExpressHandler(flag ? good : hwGood);
// invalid
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '({ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execute: (co…
toExpressHandler(flag ? good : hwNoPre);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '({ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execute: (co…
toExpressHandler(flag ? good : hwUnmet);
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(flag ? noPre : hwGood);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '({ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execute: (co…
toExpressHandler(flag ? good : hwAsync);
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '{ sanitizeInputs: () => {}; preAuthorize: () => boolean; finalAuthorize: (c: { princi…
toExpressHandler(flag ? hwGood : hwUnmet);
// nested unions
// main: an error too (TS2345)
// @ts-expect-error - the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(flag ? good : flag2 ? good : noPre);
// main: an error too (TS2345)
// @ts-expect-error - the handler has no sanitizeInputs stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(HTPipe(flag ? (flag2 ? San : {}) : San, Pre, Tail));
// union of a fragment with undefined inside a nested position
toExpressHandler(HTPipe(San, flag ? Pre : (undefined as never), Tail));
// union in finishPipe, valid: members differ in contributions, trailing reads only the common one
const a = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }),
});
const b = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
});
toExpressHandler(
  finishPipe(flag ? a : b, {
    finalAuthorize: (c) => !!c.principal.id,
    execute: (c) => c.principal.id,
    redactResponse: (x) => x,
  })
);
// union in HTPipe inline: should pass
toExpressHandler(
  HTPipe(flag ? a : b, {
    finalAuthorize: (c) => !!c.principal.id,
    execute: (c) => c.principal.id,
    redactResponse: (x) => x,
  })
);
// core with union
// main: an error too (TS2345)
// @ts-expect-error - TS2345 Argument of type '({ finalAuthorize: (context?: {} | undefined) => PromiseOrSync<boolean>; execute: (co…
withDefaultImplementations(flag ? good : hwNoPre);
executeHipthrustable(
  // main: an error too (TS2345)
  // @ts-expect-error - TS2345 Argument of type '{ sanitizeInputs: () => {}; preAuthorize: () => boolean; finalAuthorize: () => boolea…
  flag
    ? HTPipe(
        {
          extractAmbient: () => ({}),
          extractInputs: () => ({}),
          loadResources: () => ({}),
        },
        good
      )
    : hwGood,
  {}
);

describe('union-handlers', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
