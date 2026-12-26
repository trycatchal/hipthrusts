// A stage of a later kind (a loadResources after a preAuthorize, a
// finalAuthorize after either) returning a key an earlier kind provides:
// at run time the later value replaces the earlier one (right wins), so the
// stages after it read the later value. The types intersected the two, so
// a stage that read the earlier type compiled and ran with the later one.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
const Anon = { loadResources: async () => ({ principal: 'anon' }) };

// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUser, Anon, ReadsRole, Exec, Red));
// a finalAuthorize replacing it, read by execute
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.principal as an object, but the stages before execute provide it as string
toExpressHandler(HTPipe(San, GivesUser, { finalAuthorize: () => ({ principal: 'anon' }) }, { execute: (c: { principal: User }) => ({ ok: c.principal.role === 'admin' }) }, Red));
// an inline stage sees the later value
// main: compiles
// prettier-ignore
// @ts-expect-error - TS2339 Property 'role' does not exist on type 'string'.
toExpressHandler(HTPipe(San, GivesUser, Anon, { finalAuthorize: (c) => c.principal.role !== 'banned' }, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - TS2339 Property 'role' does not exist on type 'string'.
toExpressHandler(HTPipe(San, GivesUser, { loadResources: async () => ({ principal: 'anon' }), finalAuthorize: (c) => c.principal.role !== 'banned' }, Exec, Red));
// a union return: the later value in one member
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(HTPipe(San, GivesUser, { loadResources: async () => v<{ principal: string } | {}>() }, ReadsRole, Exec, Red));
// a loader that may be undefined: either value
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but loadResources may be undefined, so finalAuthorize gets ctx.principal from loadResources or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, GivesUser, { loadResources: flag ? Anon.loadResources : undefined }, ReadsRole, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but loadResources may be undefined, so finalAuthorize gets ctx.principal from loadResources or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(HTPipe(San, GivesUser, v<{ loadResources?: () => { principal: string } }>(), ReadsRole, Exec, Red));
// a union of functions
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.principal as an object, but the stages before execute provide it as string
toExpressHandler(HTPipe(San, GivesUser, { finalAuthorize: flag ? () => ({ principal: 'anon' }) : () => true }, { execute: (c: { principal: User }) => ({ ok: c.principal.role === 'a' }) }, Red));
// finishPipe: the pipe's own finalAuthorize runs after the handler's loader
// main: TS2345 Argument of type 'FinishedPipe<…
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
toExpressHandler(finishPipe(HTPipe(San, GivesUser, ReadsRole), { loadResources: async () => ({ principal: 'anon' }), ...Exec, ...Red }));
// main: TS2345 Argument of type 'FinishedPipe<…
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as an object, but loadResources may be undefined, so finalAuthorize gets ctx.principal from loadResources or from the stages before it, and one of them has it as string; declare finalAuthorize's context with a type that takes both
toExpressHandler(finishPipe(HTPipe(San, GivesUser, ReadsRole), { loadResources: flag ? Anon.loadResources : undefined, ...Exec, ...Red }));

// controls: these compile
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, Anon, { finalAuthorize: (c) => c.principal.length > 0 }, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, { loadResources: async () => ({ principal: 'anon' }), finalAuthorize: (c) => c.principal.length > 0 }, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, Anon, { finalAuthorize: (c: { principal: string }) => c.principal !== '' }, Exec, Red));
// a compatible replacement
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, { loadResources: async () => ({ principal: v<User & { team: string }>() }) }, ReadsRole, Exec, Red));
// a loader that may be undefined, read as either value
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, { loadResources: flag ? Anon.loadResources : undefined }, { finalAuthorize: (c: { principal: User | string }) => !!c.principal }, Exec, Red));
// two loaders, the later one replacing doc with a compatible value: compiles
// (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: () => boolean; } & { …)
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: () => true }, { loadResources: async () => ({ doc: { id: 'd' } }) }, { loadResources: async () => ({ doc: { id: 'e' } }) }, { finalAuthorize: (c: { doc: { id: string } }) => !!c.doc.id }, Exec, Red));

describe('cross-kind-shadowing', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
