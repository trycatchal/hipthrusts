// A stage whose output is a union of objects (a zod discriminatedUnion,
// z.union or .or(), or a hand-typed union) provides each member's keys to
// the stages after it: a reader typed with the union compiles, and so does
// an inline reader that narrows by the discriminant, and a reader that
// declares a key only one member has as optional. Before, a sanitizer's
// union output lost every key its members don't share (ctx.inputs read as
// `{ kind: 'card' | 'bank' }`, or `{}`), so those readers got "reads
// ctx.inputs.kind as 'card' | 'bank', but … provide it as 'card' |
// 'bank'", or "no stage … provides it". A reader that takes a key only one
// member has as always set is still an error, which names the stage whose
// result may lack it. Per stage kind: extractAmbient, extractInputs,
// sanitizeInputs, preAuthorize, loadResources, finalAuthorize, execute
// (read by redactResponse and responseMeta) and a redactResponse chain.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  Execute,
  ExtractAmbient,
  ExtractInputs,
  FinalAuthorize,
  HTPipe,
  LoadResources,
  PreAuthorize,
  RedactResponse,
  SanitizeInputs,
  SanitizeInputsSwitch,
  finishPipe,
} from '../../src/index.js';
import { htZodFactory } from '../../src/zod.js';
import { toExpressHandler } from '../../src/express.js';
const { SanitizeInputsWithZod, RedactResponseWithZod } = htZodFactory();
type User = { id: string; role: string };
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const ReqId = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};
const San = SanitizeInputs((u: { params: { id: string } }) => ({
  id: String(u.params.id),
}));
const Allow = PreAuthorize(() => true);
const Final = FinalAuthorize(() => true);

// the union forms, as zod schemas and as hand-typed unions
const Pay = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('card'), last4: z.string() }),
  z.object({
    kind: z.literal('bank'),
    iban: z.string(),
    note: z.string().optional(),
  }),
]);
type Pay = z.infer<typeof Pay>;
const Contact = z.union([
  z.object({ email: z.string() }),
  z.object({ phone: z.string() }),
]);
type Contact = z.infer<typeof Contact>;
const ContactOr = z
  .object({ email: z.string() })
  .or(z.object({ phone: z.string() }));
type Mode =
  | { mode: 'staff'; staffId: string }
  | { mode: 'guest'; token: string };

// ---- sanitizeInputs ---------------------------------------------------------
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), PreAuthorize((c: { inputs: Pay }) => c.inputs.kind === 'card' ? c.inputs.last4.length === 4 : c.inputs.iban !== ''), Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), { preAuthorize: (c) => c.inputs.kind === 'card' ? c.inputs.last4.length === 4 : c.inputs.iban !== '' }, Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), PreAuthorize((c: { inputs: { kind: string; note?: string } }) => c.inputs.note !== 'blocked'), Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), PreAuthorize(() => true), FinalAuthorize((c: { inputs: Pay }) => c.inputs.kind === 'card'), Execute((c: { inputs: Pay }) => ({ ok: c.inputs.kind === 'bank' })), RedactResponse((u: { ok: boolean }) => u)));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Contact), PreAuthorize((c: { inputs: Contact }) => 'email' in c.inputs ? c.inputs.email !== '' : c.inputs.phone !== ''), Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(ContactOr), PreAuthorize((c: { inputs: { email?: string } }) => c.inputs.email !== ''), Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputs((u: { body: { email?: string; phone?: string } }): Contact => u.body.email ? { email: u.body.email } : { phone: String(u.body.phone) }), PreAuthorize((c: { inputs: Contact }) => 'email' in c.inputs), Final, Ok));
// SanitizeInputsSwitch's output is the union of its cases' outputs
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsSwitch('body.kind', { card: SanitizeInputsWithZod(z.object({ kind: z.literal('card'), last4: z.string() })), bank: SanitizeInputsWithZod(z.object({ kind: z.literal('bank'), iban: z.string() })) }), PreAuthorize((c: { inputs: { kind: 'card'; last4: string } | { kind: 'bank'; iban: string } }) => c.inputs.kind === 'card' ? c.inputs.last4 !== '' : c.inputs.iban !== ''), Final, Ok));
// a full-replace sanitizer chained after it reads the union
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), SanitizeInputs((u: Pay) => ({ id: u.kind === 'card' ? u.last4 : u.iban })), PreAuthorize((c: { inputs: { id: string } }) => c.inputs.id !== ''), Final, Ok));
// a finishPipe trailing stage, annotated and inline
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, SanitizeInputsWithZod(Pay), Allow), { finalAuthorize: (c: { inputs: Pay }) => c.inputs.kind === 'card' ? c.inputs.last4 !== '' : c.inputs.iban !== '', ...Ok }));
// main: an error (TS2339: the inline reader sees ctx.inputs as { kind })
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, SanitizeInputsWithZod(Pay), Allow), { finalAuthorize: (c) => c.inputs.kind === 'card' ? c.inputs.last4 !== '' : c.inputs.iban !== '', ...Ok }));
// still an error: a key only one member has, read as always set
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.last4, but sanitizeInputs may return a result without it; declare it optional in preAuthorize's context (inputs: { last4?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), PreAuthorize((c: { inputs: { last4: string } }) => c.inputs.last4.length === 4), Final, Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.inputs.email, but sanitizeInputs may return a result without it; declare it optional in finalAuthorize's context (inputs: { email?: … }) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(HTPipe(ReqId, SanitizeInputsWithZod(Contact), Allow), { finalAuthorize: (c: { inputs: { email: string } }) => c.inputs.email !== '', ...Ok }));
// and a key no member has, read optional
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.blocked, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pay), PreAuthorize((c: { inputs: { kind: string; blocked?: boolean } }) => !c.inputs.blocked), Final, Ok));

// ---- extractAmbient ---------------------------------------------------------
type Caller = { kind: 'user'; user: User } | { kind: 'key'; apiKey: string };
const CallerExt = ExtractAmbient(
  (raw: { req: { user?: User; key?: string } }): Caller =>
    raw.req.user
      ? { kind: 'user', user: raw.req.user }
      : { kind: 'key', apiKey: String(raw.req.key) }
);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(CallerExt, San, PreAuthorize((c: { ambient: Caller }) => c.ambient.kind === 'user' ? c.ambient.user.role === 'admin' : c.ambient.apiKey !== ''), Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(CallerExt, San, { preAuthorize: (c) => c.ambient.kind === 'user' ? c.ambient.user.role === 'admin' : c.ambient.apiKey !== '' }, Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(CallerExt, San, PreAuthorize((c: { ambient: { kind: string; user?: User } }) => c.ambient.user?.role === 'admin'), Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(CallerExt, San, Allow), { finalAuthorize: (c: { ambient: Caller }) => c.ambient.kind === 'user', ...Ok }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.user, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { user?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(CallerExt, San, PreAuthorize((c: { ambient: { user: User } }) => c.ambient.user.role === 'admin'), Final, Ok));

// ---- extractInputs ----------------------------------------------------------
type Body = { kind: 'a'; a: string } | { kind: 'b'; b: number };
const BodyExt = ExtractInputs(
  (raw: { req: { body?: { a?: string } } }): Body =>
    raw.req.body?.a ? { kind: 'a', a: raw.req.body.a } : { kind: 'b', b: 1 }
);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, BodyExt, SanitizeInputs((u: Body) => ({ id: u.kind === 'a' ? u.a : String(u.b) })), Allow, Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, BodyExt, { sanitizeInputs: (u) => ({ id: u.kind === 'a' ? u.a : String(u.b) }) }, Allow, Final, Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, BodyExt, SanitizeInputs((u: { kind: string; a?: string }) => ({ id: String(u.a) })), Allow, Final, Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.a, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (a?: …) and handle the missing case
toExpressHandler(HTPipe(ReqId, BodyExt, SanitizeInputs((u: { a: string }) => ({ id: u.a })), Allow, Final, Ok));

// ---- preAuthorize -----------------------------------------------------------
const ModePre = PreAuthorize(
  (c: { inputs: { id: string } }): Mode =>
    c.inputs.id === 'x'
      ? { mode: 'staff', staffId: 's' }
      : { mode: 'guest', token: 't' }
);
const PayPre = PreAuthorize((c: { inputs: { id: string } }) =>
  Pay.parse({ kind: 'card', last4: c.inputs.id })
);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, ModePre, FinalAuthorize((c: Mode) => c.mode === 'staff' ? c.staffId !== '' : c.token !== ''), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, ModePre, { finalAuthorize: (c) => c.mode === 'staff' ? c.staffId !== '' : c.token !== '' }, Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, ModePre, FinalAuthorize((c: { mode: string; staffId?: string }) => c.staffId !== undefined), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, PayPre, FinalAuthorize((c: Pay) => c.kind === 'card' ? c.last4 !== '' : c.iban !== ''), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, ModePre), { finalAuthorize: (c: Mode) => c.mode === 'staff', ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.staffId, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (staffId?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(ReqId, San, ModePre, FinalAuthorize((c: { staffId: string }) => c.staffId !== ''), Ok));

// ---- loadResources ----------------------------------------------------------
type Found =
  | { found: true; doc: { ownerId: string } }
  | { found: false; reason: string };
const FoundLoad = LoadResources(
  (c: { inputs: { id: string } }): Found =>
    c.inputs.id
      ? { found: true, doc: { ownerId: 'o' } }
      : { found: false, reason: 'r' }
);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, FoundLoad, FinalAuthorize((c: Found) => c.found ? c.doc.ownerId !== '' : c.reason === ''), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, FoundLoad, { finalAuthorize: (c) => c.found ? c.doc.ownerId !== '' : c.reason === '' }, Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, FoundLoad, FinalAuthorize((c: { found: boolean; doc?: { ownerId: string } }) => c.doc?.ownerId === 'o'), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, FoundLoad), { finalAuthorize: (c: Found) => c.found, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.doc, but loadResources may return a result without it; declare it optional in finalAuthorize's context (doc?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(ReqId, San, Allow, FoundLoad, FinalAuthorize((c: { doc: { ownerId: string } }) => c.doc.ownerId === 'o'), Ok));

// ---- finalAuthorize ---------------------------------------------------------
type Tier = { tier: 'pro'; quota: number } | { tier: 'free'; ads: true };
const TierFinal = FinalAuthorize(
  (c: { inputs: { id: string } }): Tier =>
    c.inputs.id ? { tier: 'pro', quota: 1 } : { tier: 'free', ads: true }
);
const Red = RedactResponse((u: { ok: boolean }) => u);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, TierFinal, Execute((c: Tier) => ({ ok: c.tier === 'pro' ? c.quota > 0 : c.ads })), Red));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, TierFinal, { execute: (c) => ({ ok: c.tier === 'pro' ? c.quota > 0 : c.ads }) }, Red));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, TierFinal, Execute((c: { tier: string; quota?: number }) => ({ ok: (c.quota ?? 0) > 0 })), Red));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, TierFinal), { execute: (c: Tier) => ({ ok: c.tier === 'pro' }), redactResponse: (u: { ok: boolean }) => u }));
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.quota, but finalAuthorize may return a result without it; declare it optional in execute's context (quota?: …) and handle the missing case
toExpressHandler(HTPipe(ReqId, San, Allow, TierFinal, Execute((c: { quota: number }) => ({ ok: c.quota > 0 })), Red));

// ---- execute, read by redactResponse and responseMeta ------------------------
type Out = { status: 'ok'; data: string } | { status: 'err'; code: number };
const OutExec = Execute(
  (c: { inputs: { id: string } }): Out =>
    c.inputs.id ? { status: 'ok', data: 'd' } : { status: 'err', code: 1 }
);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, RedactResponse((u: Out) => (u.status === 'ok' ? { d: u.data } : { c: u.code }))));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, { redactResponse: (u) => (u.status === 'ok' ? { d: u.data } : { c: u.code }) }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, RedactResponse((u: { status: string; data?: string }) => ({ d: u.data }))));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, Final), { execute: (): Out => ({ status: 'ok', data: 'd' }), redactResponse: (u) => (u.status === 'ok' ? { d: u.data } : { c: u.code }), responseMeta: (ctx) => ({ status: ctx.status === 'ok' ? 200 : 500 }) }));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, Final, OutExec), { redactResponse: (u: Out) => (u.status === 'ok' ? { d: u.data } : { c: u.code }), responseMeta: (ctx) => ({ status: ctx.status === 'ok' && ctx.data !== '' ? 200 : 500 }) }));
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, Final, OutExec), { redactResponse: (u: Out) => u, responseMeta: (ctx: { status: string; code?: number }) => ({ status: ctx.code ? 500 : 200 }) }));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.data, but not every execute result has it
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, RedactResponse((u: { data: string }) => ({ d: u.data }))));

// ---- a redactResponse chain -------------------------------------------------
type View = { view: 'full'; secret: string } | { view: 'min'; id: string };
const ViewRed = RedactResponse(
  (u: Out): View =>
    u.status === 'ok'
      ? { view: 'full', secret: u.data }
      : { view: 'min', id: String(u.code) }
);
const ViewZ = z.discriminatedUnion('view', [
  z.object({ view: z.literal('full'), secret: z.string() }),
  z.object({ view: z.literal('min'), id: z.string() }),
]);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, ViewRed, RedactResponse((u: View) => (u.view === 'full' ? { s: u.secret } : { i: u.id }))));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, ViewRed, { redactResponse: (u) => (u.view === 'full' ? { s: u.secret } : { i: u.id }) }));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, ViewRed, RedactResponse((u: { view: string; secret?: string }) => ({ s: u.secret }))));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, RedactResponseWithZod(ViewZ), RedactResponse((u: z.infer<typeof ViewZ>) => (u.view === 'full' ? { s: u.secret } : { i: u.id }))));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.secret, but the redactResponse before it may return a result without it
toExpressHandler(HTPipe(ReqId, San, Allow, Final, OutExec, ViewRed, RedactResponse((u: { secret: string }) => ({ s: u.secret }))));

describe('union-stage-outputs', () => {
  it('keeps each member of a sanitizer union output', () => {
    HTPipe(ReqId, SanitizeInputsWithZod(Pay), {
      preAuthorize: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<Pay>();
        return true;
      },
    });
  });
});
