// A preAuthorize or finalAuthorize whose return type includes null or
// undefined (both deny), and a loadResources whose return type does (the
// lifecycle reads it as `{}`): the object members still contribute their
// keys. They used to contribute nothing, so a key they replaced kept its
// earlier type, and a key only they provide was "not provided".
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};

// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { finalAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUser, { preAuthorize: () => v<{ principal: string } | undefined>() }, ReadsRole, Exec, Red));
// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { finalAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUser, { preAuthorize: () => v<{ principal: string } | null>() }, ReadsRole, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUser, { loadResources: () => v<{ principal: string } | undefined>() }, ReadsRole, Exec, Red));
// main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc as an object | undefined, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUser, { loadResources: async () => v<{ doc: User } | null>() }, { loadResources: async () => v<{ doc: string } | undefined>() }, { finalAuthorize: (c: { doc?: User }) => !!c.doc }, Exec, Red));

// controls: these compile
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: () => v<{ principal: User } | undefined>() }, ReadsRole, Exec, Red));
// (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …)
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, { loadResources: () => v<{ doc: User } | undefined>() }, { finalAuthorize: (c: { doc?: User }) => !!c.doc }, Exec, Red));
// (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: …)
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, { loadResources: async () => v<{ doc: User } | null>() }, { finalAuthorize: (c: { doc?: User }) => !!c.doc }, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: () => v<{ principal: User } | false>() }, ReadsRole, Exec, Red));

describe('nullish-stage-returns', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
