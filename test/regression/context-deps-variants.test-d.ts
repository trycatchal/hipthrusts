// Context needs a stage declares, against what the stages before it provide.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
type Doc = { ownerId: string };
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Red = { redactResponse: (x: number) => x };
declare const maybeDoc: () => { doc: Doc } | {};
// B1: loadResources returns {doc}|{}; execute requires doc
// (before this change: compiled, a known gap)
// main: compiles
toExpressHandler(
  // @ts-expect-error - execute reads ctx.doc, but loadResources may return a result without it; declare it optional in execute's context (doc?: …) and handle the missing case
  HTPipe(
    San,
    Pre,
    { loadResources: maybeDoc },
    Fin,
    { execute: (c: { doc: Doc }) => c.doc.ownerId.length },
    Red
  )
);
// B2: preAuthorize returns {principal}|false ; finalAuthorize reads principal: fine (false stops)
toExpressHandler(
  HTPipe(
    San,
    { preAuthorize: (): { principal: User } | false => false },
    { finalAuthorize: (c: { principal: User }) => !!c.principal },
    { execute: () => 1 },
    Red
  )
);
// B3: preAuthorize returns {principal} | true ; finalAuthorize reads principal -> true contributes nothing
declare const pt: () => { principal: User } | true;
// (before this change: compiled, a known gap)
// main: compiles
toExpressHandler(
  // @ts-expect-error - finalAuthorize reads ctx.principal, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (principal?: …) and make finalAuthorize deny when it is missing
  HTPipe(
    San,
    { preAuthorize: pt },
    { finalAuthorize: (c: { principal: User }) => !!c.principal },
    { execute: () => 1 },
    Red
  )
);
// B4: overloaded execute hides need via last overload
declare const ovx: { (c: { principal: User }): number; (): number };
// compiles: a known gap, as on main: an overload of execute reads ctx.principal, which nothing provides
toExpressHandler(HTPipe(San, Pre, Fin, { execute: ovx }, Red));
// B5: generic execute
declare const gx: <T extends { principal: User }>(c: T) => number;
// main: an error too (TS2345)
// @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
toExpressHandler(HTPipe(San, Pre, Fin, { execute: gx }, Red));
// B6: stage function intersection
declare const ix: ((c: { principal: User }) => number) &
  ((c: { doc: Doc }) => number);
// main: an error too (TS2345)
// @ts-expect-error - execute reads ctx.doc, but no stage that runs before execute provides it
toExpressHandler(HTPipe(San, Pre, Fin, { execute: ix }, Red));
// B7: union of functions, one any
declare const ux: ((c: any) => number) | ((c: { principal: User }) => number);
// main: compiles
// @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
toExpressHandler(HTPipe(San, Pre, Fin, { execute: ux }, Red));
// B8: rest params
declare const rx: (...a: [{ principal: User }]) => number;
// main: an error too (TS2345)
// @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
toExpressHandler(HTPipe(San, Pre, Fin, { execute: rx }, Red));
// B9: optional param (the lifecycle always passes the context, so it
// still reads ctx.principal, which nothing provides)
toExpressHandler(
  // main: compiles
  // @ts-expect-error - execute's context parameter is optional or a union type; the lifecycle always passes execute one context object: type it as one object type, with the keys that may be missing optional
  HTPipe(
    San,
    Pre,
    Fin,
    // @ts-expect-error - execute's context parameter is optional or a union type; the lifecycle always passes execute one context object: type it as one object type, with the keys that may be missing optional
    { execute: (c?: { principal: User }) => c!.principal.id.length },
    Red
  )
);
// B10: need in a nested key of ctx
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.inputs.id, but no stage that runs before execute provides it
  HTPipe(
    San,
    Pre,
    Fin,
    { execute: (c: { inputs: { id: string } }) => c.inputs.id.length },
    Red
  )
);
// B11: redactor ctx
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
  HTPipe(
    San,
    Pre,
    Fin,
    { execute: () => 1 },
    {
      redactResponse: (x: number, c: { principal: User }) =>
        x + c.principal.id.length,
    }
  )
);
// B12: second execute
toExpressHandler(
  // main: compiles
  // @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
  HTPipe(
    San,
    Pre,
    Fin,
    { execute: () => 1 },
    { execute: (c: { principal: User }) => 2 },
    Red
  )
);
// B13: ctx key typed `never`
toExpressHandler(
  // main: an error too (TS2345)
  // @ts-expect-error - execute reads ctx.principal, but no stage that runs before execute provides it
  HTPipe(San, Pre, Fin, { execute: (c: { principal: never }) => 1 }, Red)
);
// B14: whole ctx typed never
// main: TS2345 Argument of type '{ sanitizeInputs: () => {}; } & { preAuthorize: () => boolean; } …; TS2322 Type '(c: never) => number' is not assignable to type '(context: any) => any'.
// @ts-expect-error - execute's context parameter is typed never, but the lifecycle always calls execute with the context object
toExpressHandler(HTPipe(San, Pre, Fin, { execute: (c: never) => 1 }, Red));

describe('context-deps-variants', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
