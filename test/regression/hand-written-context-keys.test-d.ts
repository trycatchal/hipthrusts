// A hand-written config (an object literal handed to an adapter, no
// HTPipe) gets the checks HTPipe(config) makes, with the same sentences
// (it was checked per stage by the deps-met types, HipDepNotMet, which
// missed some of them). Before that, two fixes there:
// - A stage whose context parameter declares an optional key made the whole
//   check never, so the adapter said "this handler is typed never …".
//   Now an optional key nothing provides is an error that names the stage
//   and the key. (1.x rejected it with tsc's raw text.)
// - preAuthorize's check only looked at ctx.ambient and ctx.inputs, so a
//   preAuthorize that read any other top-level key compiled. Only
//   extractAmbient and sanitizeInputs run before it, so such a key is one
//   no stage provides: undefined at runtime, which `!ctx.blocked` reads as
//   "not blocked".
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Amb = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};

// an optional key nothing provides
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
toExpressHandler({ ...San, preAuthorize: () => true, finalAuthorize: (c: { doc?: { ownerId: string } }) => c.doc?.ownerId === 'u', ...Ok });
// (the same with the key required: unchanged)
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
toExpressHandler({ ...San, preAuthorize: () => true, finalAuthorize: (c: { doc: { ownerId: string } }) => c.doc.ownerId === 'u', ...Ok });
// one optional key provided, one not
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.extra, but no stage that runs before finalAuthorize provides it
toExpressHandler({ ...San, loadResources: () => ({ doc: { ownerId: 'u' } }), preAuthorize: () => true, finalAuthorize: (c: { doc?: { ownerId: string }; extra?: number }) => c.doc?.ownerId === 'u', ...Ok });
// an optional key a stage provides compiles
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe({ ...San, loadResources: () => ({ doc: { ownerId: 'u' } }), preAuthorize: () => true, finalAuthorize: (c: { doc?: { ownerId: string } }) => c.doc?.ownerId === 'u', ...Ok }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe({ ...San, preAuthorize: () => ({ principal: { id: 'u', role: 'admin' } as User }), finalAuthorize: (c: { principal?: User }) => c.principal?.role === 'admin', ...Ok }));
// (a stage that provides it optional, `{ principal?: User }`, compiles, as
// in HTPipe: the reader declares it optional; 1.x's check asked for the
// key itself)
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe({ ...San, preAuthorize: (): { principal?: User } => ({}), finalAuthorize: (c: { principal?: User }) => c.principal?.role === 'a', ...Ok }));

// preAuthorize reading a top-level key: nothing runs before it that
// provides one
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.blocked, but no stage that runs before preAuthorize provides it
toExpressHandler({ ...Amb, ...San, preAuthorize: (c: { blocked: boolean }) => !c.blocked, finalAuthorize: () => true, ...Ok });
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.blocked, but no stage that runs before preAuthorize provides it
toExpressHandler({ ...Amb, ...San, preAuthorize: (c: { blocked?: boolean }) => !c.blocked, finalAuthorize: () => true, ...Ok });
// ambient, inputs and defer are the lifecycle's, and a key typed any isn't
// checked
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe({ ...Amb, ...San, preAuthorize: (c: { ambient: { reqId: string }; inputs: { id: string }; defer: unknown }) => c.ambient.reqId !== c.inputs.id && !!c.defer, finalAuthorize: () => true, ...Ok }));
// (a key read as any is still read: nothing provides it, as HTPipe says)
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.anything, but no stage that runs before preAuthorize provides it
toExpressHandler({ ...Amb, ...San, preAuthorize: (c: { anything: any }) => !!c, finalAuthorize: () => true, ...Ok });

describe('hand-written-context-keys', () => {
  it('names the stage and the key', () => {
    // prettier-ignore
    // @ts-expect-error - preAuthorize reads ctx.blocked, but no stage that runs before preAuthorize provides it
    const h = toExpressHandler({ ...Amb, ...San, preAuthorize: (c: { blocked: boolean }) => !c.blocked, finalAuthorize: () => true, ...Ok });
    expectTypeOf(h).toBeFunction();
  });
});
