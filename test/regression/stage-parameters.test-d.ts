// Stage parameters: a non-object context, a parameter the lifecycle never passes.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Fin = {
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
// a context stage whose parameter is not the context at all
toExpressHandler(
  // main: compiles
  // @ts-expect-error - preAuthorize's context parameter is not typed as an object, but the lifecycle always calls preAuthorize with the context object
  HTPipe(San, { preAuthorize: (ctx: string) => ctx.length > 0 }, Fin)
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - finalAuthorize's context parameter is not typed as an object, but the lifecycle always calls finalAuthorize with the context object
  HTPipe(
    San,
    { preAuthorize: () => true },
    // main: compiles
    // @ts-expect-error - finalAuthorize's context parameter is not typed as an object, but the lifecycle always calls finalAuthorize with the context object
    {
      finalAuthorize: (n: number) => n.toFixed() === '1',
      execute: () => ({ x: 1 }),
      redactResponse: (u: { x: number }) => u,
    }
  )
);
// a second required parameter the lifecycle never passes
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
  HTPipe(
    San,
    // main: TS2322 Type '(_c: unknown, token: string) => boolean' is not assignable to type '(context:…
    // @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
    { preAuthorize: (_c: unknown, token: string) => token.length > 0 },
    Fin
  )
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute requires more than one argument, but the lifecycle calls it with one
  HTPipe(
    San,
    { preAuthorize: () => true },
    // main: compiles
    // @ts-expect-error - execute requires more than one argument, but the lifecycle calls it with one
    {
      finalAuthorize: () => true,
      // compiles (main: TS2322 Type '(_c: unknown, db: { q(): number; }) => { x: number; }' is not assignable to t…)
      execute: (_c: unknown, db: { q(): number }) => ({ x: db.q() }),
      redactResponse: (u: { x: number }) => u,
    }
  )
);
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse requires more than two arguments, but the lifecycle calls it with two
  HTPipe(
    San,
    { preAuthorize: () => true },
    // main: compiles
    // @ts-expect-error - redactResponse requires more than two arguments, but the lifecycle calls it with two
    {
      finalAuthorize: () => true,
      execute: () => ({ x: 1 }),
      // compiles (main: TS2322 Type '(u: { x: number; }, _c: unknown, k: string) => { x: number; k: string; }' is …)
      redactResponse: (u: { x: number }, _c: unknown, k: string) => ({
        x: u.x,
        k,
      }),
    }
  )
);
// etag
// main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…
// @ts-expect-error - etag's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, { preAuthorize: () => true }, Fin, { etag: 5 }));
toExpressHandler(
  // compiles (main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…)
  HTPipe(San, { preAuthorize: () => true }, Fin, { etag: () => 'v1' })
);
toExpressHandler(
  // main: compiles
  // @ts-expect-error - etag's context parameter is not typed as an object, but the lifecycle always calls etag with the context object
  HTPipe(San, { preAuthorize: () => true }, Fin, {
    // compiles (main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…)
    etag: (n: number) => n.toFixed(),
  })
);
// pre-typed fragment const (not inline)
const BadPre = { preAuthorize: (ctx: string) => ctx.length > 0 };
// main: compiles
// @ts-expect-error - preAuthorize's context parameter is not typed as an object, but the lifecycle always calls preAuthorize with the context object
toExpressHandler(HTPipe(San, BadPre, Fin));
// sanitizeInputs / extractAmbient with a second required param
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - sanitizeInputs requires more than one argument, but the lifecycle calls it with one
  HTPipe(
    // main: TS2322 Type '(_u: unknown, k: string) => { k: string; }' is not assignable to type '(unsaf…
    // @ts-expect-error - sanitizeInputs requires more than one argument, but the lifecycle calls it with one
    { sanitizeInputs: (_u: unknown, k: string) => ({ k }) },
    { preAuthorize: () => true },
    Fin
  )
);

describe('stage-parameters', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
