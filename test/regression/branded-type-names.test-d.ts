// A stage that reads a key as a branded string or number (a primitive
// intersected with an object type), where the stages before it provide a
// plain one: the sentence named the type as an unresolved template
// ('${string & { __brand: "Id" }}'). Now it says what kind of type it is.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type Id = string & { __brand: 'Id' };
type Count = number & { __brand: 'Count' };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const GivesUid = { preAuthorize: () => ({ uid: 'x' as string }) };
const GivesN = { preAuthorize: () => ({ n: 1 as number }) };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => u };

// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.uid as a string intersected with an object type (such as a branded string), but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUid, { finalAuthorize: (c: { uid: Id }) => !!c.uid }, Exec, Red));
// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.n as a number intersected with an object type (such as a branded number), but the stages before finalAuthorize provide it as number
toExpressHandler(HTPipe(San, GivesN, { finalAuthorize: (c: { n: Count }) => !!c.n }, Exec, Red));
// (literals and patterns name themselves, as before)
// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.uid as 'u-${string}', but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUid, { finalAuthorize: (c: { uid: `u-${string}` }) => !!c.uid }, Exec, Red));
// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.n as 5, but the stages before finalAuthorize provide it as number
toExpressHandler(HTPipe(San, GivesN, { finalAuthorize: (c: { n: 5 }) => !!c.n }, Exec, Red));

// controls: a branded value provided as one compiles
const GivesId = { preAuthorize: () => ({ uid: 'x' as Id }) };
toExpressHandler(
  HTPipe(
    San,
    GivesId,
    { finalAuthorize: (c: { uid: Id }) => !!c.uid },
    Exec,
    Red
  )
);

describe('branded-type-names', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
