// The *To and *FromTo helpers store the projector's value under the key
// they are given (`PreAuthorizeTo(f, 'roles')` contributes ctx.roles), and
// htZodFactory's PojoToValidated stores the parsed value under its third
// argument; their results are typed with that key, so a later stage can
// read it. One full handler per helper, each with a reader of the key.
// (A *From / *FromTo helper is called before HTPipe sees it, so neither an
// unannotated projector, whose parameter is then unknown, nor an annotated
// one, which doesn't infer the context type, works, on main too: the
// FromTo rows pass the type arguments,
// `PreAuthorizeFromTo<'ambient', 'principal', { ambient: { user: User } },
// User>('ambient', (a) => a.user, 'principal')`.)
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  ExecuteFromTo,
  ExecuteTo,
  ExtractAmbientFromTo,
  ExtractAmbientTo,
  ExtractInputsFromTo,
  ExtractInputsTo,
  FinalAuthorize,
  FinalAuthorizeFromTo,
  FinalAuthorizeTo,
  HTPipe,
  LoadResourcesFromTo,
  LoadResourcesTo,
  PreAuthorize,
  PreAuthorizeFromTo,
  PreAuthorizeTo,
  RedactResponse,
  RedactResponseFromTo,
  RedactResponseTo,
  SanitizeInputs,
  SanitizeInputsFromTo,
  SanitizeInputsTo,
  finishPipe,
} from '../../src/index.js';
import { htZodFactory } from '../../src/zod.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; roles: string[] };
type Raw = { req: { user: User }; params: { id: string } };
const { PojoToValidated } = htZodFactory();
const Amb = {
  extractAmbient: (raw: { req: { user: User } }) => ({ user: raw.req.user }),
};
const San = SanitizeInputs((u: { params: { id: string } }) => ({
  id: String(u.params.id),
}));
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const Pass = HTPipe(
  PreAuthorize(() => true),
  FinalAuthorize(() => true)
);

// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ExtractAmbientTo((raw: Raw) => raw.req.user, 'user'), San, PreAuthorize((c: { ambient: { user: User } }) => c.ambient.user.roles.length > 0), FinalAuthorize(() => true), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ExtractAmbientFromTo<'req', 'user', Raw, User>('req', (r) => r.user, 'user'), San, PreAuthorize((c: { ambient: { user: User } }) => c.ambient.user.roles.length > 0), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ExtractInputsTo((raw: Raw) => ({ id: raw.params.id }), 'route'), SanitizeInputs((u: { route: { id: string } }) => ({ id: u.route.id })), Pass, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ExtractInputsFromTo<'params', 'route', Raw, { id: string }>('params', (p) => ({ id: p.id }), 'route'), SanitizeInputs((u: { route: { id: string } }) => ({ id: u.route.id })), Pass, Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(SanitizeInputsTo((u: { params: { id: string } }) => ({ id: u.params.id }), 'route'), PreAuthorize((c: { inputs: { route: { id: string } } }) => c.inputs.route.id !== ''), FinalAuthorize(() => true), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(SanitizeInputsFromTo<'params', 'route', { params: { id: string } }, { id: string }>('params', (p) => ({ id: p.id }), 'route'), PreAuthorize((c: { inputs: { route: { id: string } } }) => c.inputs.route.id !== ''), FinalAuthorize(() => true), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo((c: { ambient: { user: User } }) => c.ambient.user.roles, 'roles'), FinalAuthorize((c: { roles: string[] }) => c.roles.includes('admin')), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeFromTo<'ambient', 'principal', { ambient: { user: User } }, User>('ambient', (a) => a.user, 'principal'), FinalAuthorize((c: { principal: User }) => c.principal.roles.length > 0), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), LoadResourcesTo(async (c: { inputs: { id: string } }) => ({ title: c.inputs.id }), 'doc'), FinalAuthorize((c: { doc: { title: string } }) => c.doc.title !== ''), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), LoadResourcesFromTo<'inputs', 'doc', { inputs: { id: string } }, Promise<{ title: string }>>('inputs', async (i) => ({ title: i.id }), 'doc'), FinalAuthorize((c: { doc: { title: string } }) => c.doc.title !== ''), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), FinalAuthorizeTo(async (c: { ambient: { user: User } }) => c.ambient.user.roles.includes('admin'), 'isAdmin'), { execute: (c: { isAdmin: boolean }) => ({ ok: c.isAdmin }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), FinalAuthorizeFromTo<'ambient', 'who', { ambient: { user: User } }, { id: string }>('ambient', (a) => ({ id: a.user.id }), 'who'), { execute: (c: { who: { id: string } }) => ({ ok: c.who.id !== '' }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, Pass, ExecuteTo((c: { inputs: { id: string } }) => c.inputs.id, 'out'), RedactResponse((u: { out: string }) => u)));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, Pass, ExecuteFromTo<'inputs', 'out', { inputs: { id: string } }, string>('inputs', (i) => i.id, 'out'), RedactResponse((u: { out: string }) => u)));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, Pass, { execute: () => ({ id: 'a', secret: 's' }) }, RedactResponseTo((u: { id: string }) => u.id, 'id'), RedactResponse((u: { id: string }) => ({ ok: u.id !== '' }))));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, Pass, { execute: () => ({ row: { id: 'a', secret: 's' } }) }, RedactResponseFromTo<'row', 'id', { row: { id: string } }, string>('row', (r) => r.id, 'id'), RedactResponse((u: { id: string }) => ({ ok: u.id !== '' }))));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), LoadResourcesTo(async () => ({ n: 1 }), 'raw'), PojoToValidated('raw', z.object({ n: z.number() }), 'validated'), FinalAuthorize((c: { validated: { n: number } }) => c.validated.n > 0), Ok));
// finishPipe forms
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(Amb, San), { ...PreAuthorizeTo((c: { ambient: { user: User } }) => c.ambient.user.roles, 'roles'), ...FinalAuthorize((c: { roles: string[] }) => c.roles.includes('admin')), ...Ok }));
// the docs example (docs/lifecycle.md): the projector's context typed
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo((ctx: { ambient: { user: User } }) => ctx.ambient.user.roles, 'roles'), FinalAuthorize((c: { roles: string[] }) => c.roles.length > 0), Ok));

// still checked: a reader of a key the helper doesn't store
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.role, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo((c: { ambient: { user: User } }) => c.ambient.user.roles, 'roles'), FinalAuthorize((c: { role: string }) => c.role === 'admin'), Ok));
// ...or reads it as another type
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.roles as string, but the stages before finalAuthorize provide it as an array
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo((c: { ambient: { user: User } }) => c.ambient.user.roles, 'roles'), FinalAuthorize((c: { roles: string }) => c.roles === 'admin'), Ok));
// main: an error (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.validated.n as string, but the stages before finalAuthorize provide it as number
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), LoadResourcesTo(async () => ({ n: 1 }), 'raw'), PojoToValidated('raw', z.object({ n: z.number() }), 'validated'), FinalAuthorize((c: { validated: { n: string } }) => c.validated.n !== ''), Ok));

describe('helper-stored-keys', () => {
  it('types each helper result with its key', () => {
    expectTypeOf(
      PreAuthorizeTo((c: { a: string[] }) => c.a, 'roles').preAuthorize
    ).returns.toEqualTypeOf<false | { roles: string[] }>();
    expectTypeOf(
      PojoToValidated('raw', z.object({ n: z.number() }), 'validated')
        .loadResources
    ).returns.toEqualTypeOf<{ validated: { n: number } }>();
  });
});
