// Optional keys nothing provides, in each stage position.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const s = { sanitizeInputs: () => ({ id: 'x' }) };
const p = { preAuthorize: () => true };
const f = { finalAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// optional key nothing provides, in each position
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(s, { preAuthorize: (c: { revoked?: boolean }) => !c.revoked }, Tail)
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize reads ctx.revoked, but no stage that runs before finalAuthorize provides it
  HTPipe(s, p, {
    finalAuthorize: (c: { revoked?: boolean }) => !c.revoked,
    execute: () => 1,
    redactResponse: (x: number) => x,
  })
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.revoked, but no stage that runs before execute provides it
  HTPipe(s, p, f, {
    execute: (c: { revoked?: boolean }) => (c.revoked ? 1 : 2),
    redactResponse: (x: number) => x,
  })
);
toExpressHandler(
  // main: compiles
  // @ts-expect-error - execute reads ctx.revoked, but no stage that runs before execute provides it
  HTPipe(s, p, f, {
    execute: (c: { revoked: any }) => (c.revoked ? 1 : 2),
    redactResponse: (x: number) => x,
  })
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.revoked, but no stage that runs before execute provides it
  HTPipe(s, p, f, {
    execute: (c: { revoked: unknown }) => (c.revoked ? 1 : 2),
    redactResponse: (x: number) => x,
  })
);
// second execute fixed claim, in 2/3/4/5 args
// compiles (main: TS2769 No overload matches this call.)
const a = HTPipe({ execute: () => 1 }, { execute: (c: { inputs: {} }) => 2 });
const b = HTPipe(
  s,
  // compiles (main: TS2322 Type '() => number' is not assignable to type '(context: any) => PromiseOrSync<{ in…)
  { execute: () => 1 },
  { execute: (c: { inputs: {} }) => 2 }
);
const c = HTPipe(
  s,
  p,
  // compiles (main: TS2322 Type '() => number' is not assignable to type '(context: any) => PromiseOrSync<{ in…)
  { execute: () => 1 },
  { execute: (c: { inputs: {} }) => 2 }
);
toExpressHandler(
  HTPipe(
    s,
    p,
    f,
    { execute: () => 1 },
    { execute: (c: { inputs: {} }) => 2, redactResponse: (x: number) => x }
  )
);
// chained redactor across 5 fragments
toExpressHandler(
  // main: compiles
  // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
  HTPipe(
    s,
    p,
    { finalAuthorize: () => true, execute: () => 1 },
    { redactResponse: (x: number) => String(x) },
    // main: compiles
    // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
    { redactResponse: (y: number) => y }
  )
);

describe('optional-keys-nothing-provides', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
