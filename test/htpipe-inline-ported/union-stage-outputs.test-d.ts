// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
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
  HTPipeWithInfer,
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
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, SanitizeInputsWithZod(Pay), { preAuthorize: (c) => c.inputs.kind === 'card' ? c.inputs.last4.length === 4 : c.inputs.iban !== '' }, Final, Ok));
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
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(CallerExt, San, { preAuthorize: (c) => c.ambient.kind === 'user' ? c.ambient.user.role === 'admin' : c.ambient.apiKey !== '' }, Final, Ok));
// ---- extractInputs ----------------------------------------------------------
type Body = { kind: 'a'; a: string } | { kind: 'b'; b: number };
const BodyExt = ExtractInputs(
  (raw: { req: { body?: { a?: string } } }): Body =>
    raw.req.body?.a ? { kind: 'a', a: raw.req.body.a } : { kind: 'b', b: 1 }
);
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, BodyExt, { sanitizeInputs: (u) => ({ id: u.kind === 'a' ? u.a : String(u.b) }) }, Allow, Final, Ok));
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
// (dropped: refused as ctx-union)
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, San, ModePre, { finalAuthorize: (c) => c.mode === 'staff' ? c.staffId !== '' : c.token !== '' }, Ok));
// (dropped: refused as ctx-union)
// (dropped: refused as ctx-union)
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
// (dropped: refused as ctx-union)
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, San, Allow, FoundLoad, { finalAuthorize: (c) => c.found ? c.doc.ownerId !== '' : c.reason === '' }, Ok));
// (dropped: refused as ctx-union)
// ---- finalAuthorize ---------------------------------------------------------
type Tier = { tier: 'pro'; quota: number } | { tier: 'free'; ads: true };
const TierFinal = FinalAuthorize(
  (c: { inputs: { id: string } }): Tier =>
    c.inputs.id ? { tier: 'pro', quota: 1 } : { tier: 'free', ads: true }
);
const Red = RedactResponse((u: { ok: boolean }) => u);
// (dropped: refused as ctx-union)
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, San, Allow, TierFinal, { execute: (c) => ({ ok: c.tier === 'pro' ? c.quota > 0 : c.ads }) }, Red));
// (dropped: refused as ctx-union)
// ---- execute, read by redactResponse and responseMeta ------------------------
type Out = { status: 'ok'; data: string } | { status: 'err'; code: number };
const OutExec = Execute(
  (c: { inputs: { id: string } }): Out =>
    c.inputs.id ? { status: 'ok', data: 'd' } : { status: 'err', code: 1 }
);
// main: compiles
// prettier-ignore
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, San, Allow, Final, OutExec, { redactResponse: (u) => (u.status === 'ok' ? { d: u.data } : { c: u.code }) }));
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
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, San, Allow, Final, OutExec, ViewRed, { redactResponse: (u) => (u.view === 'full' ? { s: u.secret } : { i: u.id }) })); // refused: inline

describe('union-stage-outputs', () => {
  it('keeps each member of a sanitizer union output', () => {
    // htpipe-rejects: inline
    HTPipeWithInfer(ReqId, SanitizeInputsWithZod(Pay), {
      preAuthorize: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<Pay>();
        return true;
      },
    });
  });
});
