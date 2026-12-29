// REFUSED CASES from test/regression/union-stage-outputs.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
// ---- extractAmbient ---------------------------------------------------------
type Caller = { kind: 'user'; user: User } | { kind: 'key'; apiKey: string };
const CallerExt = ExtractAmbient(
  (raw: { req: { user?: User; key?: string } }): Caller =>
    raw.req.user
      ? { kind: 'user', user: raw.req.user }
      : { kind: 'key', apiKey: String(raw.req.key) }
);
// ---- extractInputs ----------------------------------------------------------
type Body = { kind: 'a'; a: string } | { kind: 'b'; b: number };
const BodyExt = ExtractInputs(
  (raw: { req: { body?: { a?: string } } }): Body =>
    raw.req.body?.a ? { kind: 'a', a: raw.req.body.a } : { kind: 'b', b: 1 }
);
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
toExpressHandler(HTPipe(ReqId, San, ModePre, FinalAuthorize((c: Mode) => c.mode === 'staff' ? c.staffId !== '' : c.token !== ''), Ok)); // refused: ctx-union
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, PayPre, FinalAuthorize((c: Pay) => c.kind === 'card' ? c.last4 !== '' : c.iban !== ''), Ok)); // refused: ctx-union
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, ModePre), { finalAuthorize: (c: Mode) => c.mode === 'staff', ...Ok })); // refused: ctx-union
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
toExpressHandler(HTPipe(ReqId, San, Allow, FoundLoad, FinalAuthorize((c: Found) => c.found ? c.doc.ownerId !== '' : c.reason === ''), Ok)); // refused: ctx-union
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, FoundLoad), { finalAuthorize: (c: Found) => c.found, ...Ok })); // refused: ctx-union
// ---- finalAuthorize ---------------------------------------------------------
type Tier = { tier: 'pro'; quota: number } | { tier: 'free'; ads: true };
const TierFinal = FinalAuthorize(
  (c: { inputs: { id: string } }): Tier =>
    c.inputs.id ? { tier: 'pro', quota: 1 } : { tier: 'free', ads: true }
);
const Red = RedactResponse((u: { ok: boolean }) => u);
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, TierFinal, Execute((c: Tier) => ({ ok: c.tier === 'pro' ? c.quota > 0 : c.ads })), Red)); // refused: ctx-union
// main: compiles
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, TierFinal), { execute: (c: Tier) => ({ ok: c.tier === 'pro' }), redactResponse: (u: { ok: boolean }) => u })); // refused: ctx-union
// ---- execute, read by redactResponse and responseMeta ------------------------
type Out = { status: 'ok'; data: string } | { status: 'err'; code: number };
const OutExec = Execute(
  (c: { inputs: { id: string } }): Out =>
    c.inputs.id ? { status: 'ok', data: 'd' } : { status: 'err', code: 1 }
);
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
