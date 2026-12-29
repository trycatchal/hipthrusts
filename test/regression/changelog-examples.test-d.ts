// The examples in the CHANGELOG's list of stricter checks.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
type R = number;
declare const user: User;
const s = { sanitizeInputs: () => ({ id: 'x' }) };
const p = { preAuthorize: () => true };
const f = { finalAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// 1 later-contributed key
toExpressHandler(
  // main: compiles
  // @ts-expect-error - preAuthorize reads ctx.user, but no stage that runs before preAuthorize provides it
  HTPipe(
    s,
    { preAuthorize: (c: { user: User }) => !!c.user },
    { preAuthorize: () => ({ user }) },
    Tail
  )
);
// 2 optional key nothing provides
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize reads ctx.revoked, but no stage that runs before preAuthorize provides it
  HTPipe(s, { preAuthorize: (c: { revoked?: boolean }) => !c.revoked }, Tail)
);
// 3 same-kind incompatible
toExpressHandler(
  // main: compiles
  // @ts-expect-error - loadResources reads ctx.n as number, but the loadResources before it provides it as string
  HTPipe(
    s,
    p,
    { loadResources: () => ({ n: 'one' }) },
    // main: compiles
    // @ts-expect-error - loadResources reads ctx.n as number, but the loadResources before it provides it as string
    { loadResources: (c: { n: number }) => ({ m: c.n }) },
    Tail
  )
);
// 4 second execute
toExpressHandler(
  // main: compiles
  // @ts-expect-error - execute reads ctx.id, but no stage that runs before execute provides it
  HTPipe(
    s,
    p,
    f,
    { execute: () => ({ id: 1 }) },
    { execute: (c: { id: number }) => c.id, redactResponse: (x: number) => x }
  )
);
// 5 chained redactor across fragments
toExpressHandler(
  // main: compiles
  // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
  HTPipe(
    s,
    p,
    f,
    { execute: () => 1 },
    { redactResponse: (x: number) => String(x) },
    // main: compiles
    // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns string
    { redactResponse: (y: number) => y }
  )
);
// 6 union of functions
declare const load: () => R;
toExpressHandler(
  // main: compiles
  // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
  HTPipe(
    s,
    p,
    // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    { loadResources: load as (() => R) | ((c: { id: string }) => R) },
    Tail
  )
);
// 7 async after contradictory
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
  HTPipe(
    s,
    { preAuthorize: (c: { kind: 'a' }) => !!c },
    { preAuthorize: async (c: { kind: 'b' }) => !!c },
    Tail
  )
);
// fixed: should compile
toExpressHandler(
  HTPipe(
    s,
    p,
    f,
    { execute: () => 1 },
    { execute: (c: { inputs: {} }) => 2, redactResponse: (x: number) => x }
  )
);
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { finalAuthorize: ()…)
  HTPipe(
    s,
    { preAuthorize: () => true },
    { preAuthorize: (c: { inputs: { id: string } }) => !!c.inputs.id },
    Tail
  )
);
// nested path sentence
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.inputs.slug, but no stage that runs before execute provides it
  HTPipe(s, p, f, {
    execute: (c: { inputs: { slug: string } }) => c.inputs.slug.length,
    redactResponse: (x: number) => x,
  })
);
// trailing never-returning finishPipe stage
toExpressHandler(
  // compiles (main: TS2345 Argument of type 'FinishedPipe<{ sanitizeInputs: () => { id: string; }; } & { preAu…)
  finishPipe(HTPipe(s, p, f), {
    execute: (): never => {
      throw new Error();
    },
    redactResponse: (x) => x,
  })
);

describe('changelog-examples', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
