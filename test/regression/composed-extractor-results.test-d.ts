// Two extractAmbient (or extractInputs) stages compose into one that reads
// each one's result as `result || {}` and merges them, so an extractor
// written `session && { readOnly }`, or typed `X | undefined`, contributes
// nothing when its result is falsy. The types read each side that way: a
// key it provides only when its result is an object may be missing, and a
// stage that reads it as always set is an error. (A single extractAmbient's
// result is ctx.ambient as it is; the adapters read a single
// extractInputs' result `|| {}` too.)
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  HTPipe,
  PreAuthorize,
  SanitizeInputs,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type Session = { userId: string; readOnly: boolean };
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const SessionAmb = {
  extractAmbient: (raw: { req: { session?: Session } }) =>
    raw.req.session && { readOnly: raw.req.session.readOnly },
};
const SessionAmbU = {
  extractAmbient: (raw: {
    req: { session?: Session };
  }): { readOnly: boolean } | undefined =>
    raw.req.session ? { readOnly: raw.req.session.readOnly } : undefined,
};
const ReqId = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};
const Write = PreAuthorize(
  (c: { ambient: { readOnly: boolean } }) => !c.ambient.readOnly
);

// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { readOnly?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(SessionAmb, ReqId, San, Write, FinalAuthorize(() => true), Ok));
// the falsy one second
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { readOnly?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(ReqId, SessionAmb, San, Write, FinalAuthorize(() => true), Ok));
// typed `X | undefined`
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { readOnly?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(SessionAmbU, ReqId, San, Write, FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { readOnly?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(ReqId, SessionAmbU, San, Write, FinalAuthorize(() => true), Ok));
// read by a later stage kind, and through finishPipe
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in finalAuthorize's context (ambient: { readOnly?: … }) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(HTPipe(SessionAmb, ReqId, San, PreAuthorize(() => true)), { finalAuthorize: (c: { ambient: { readOnly: boolean } }) => !c.ambient.readOnly, ...Ok }));
// a later extractor that reads the key from its raw input
// main: compiles
// prettier-ignore
// @ts-expect-error - extractAmbient reads raw.readOnly, but the extractAmbient before it may return a result without it; declare it optional in its raw parameter (readOnly?: …) and handle the missing case
toExpressHandler(HTPipe(SessionAmb, { extractAmbient: (raw: { readOnly: boolean }) => ({ canWrite: !raw.readOnly }) }, San, PreAuthorize((c: { ambient: { canWrite: boolean } }) => c.ambient.canWrite), FinalAuthorize(() => true), Ok));

// compiles: the deny-safe reader declares the key optional (also as the
// only key it declares)
// prettier-ignore
toExpressHandler(HTPipe(SessionAmb, ReqId, San, PreAuthorize((c: { ambient: { readOnly?: boolean; reqId: string } }) => c.ambient.readOnly === false), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(SessionAmb, ReqId, San, PreAuthorize((c: { ambient: { readOnly?: boolean } }) => c.ambient.readOnly === false), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(SessionAmb, { extractAmbient: (raw: { readOnly?: boolean }) => ({ canWrite: raw.readOnly === false }) }, San, PreAuthorize((c: { ambient: { canWrite: boolean } }) => c.ambient.canWrite), FinalAuthorize(() => true), Ok));
// compiles: a key every result has, the other's when the first's is falsy
// prettier-ignore
toExpressHandler(HTPipe(ReqId, { extractAmbient: (raw: { req: { id?: string } }) => raw.req.id && { reqId: raw.req.id } }, San, PreAuthorize((c: { ambient: { reqId: string } }) => c.ambient.reqId !== ''), FinalAuthorize(() => true), Ok));
// a single extractor's result is ctx.ambient as it is (not `|| {}`): its
// sentence says so
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient as an object, but the stages before preAuthorize provide it as undefined
toExpressHandler(HTPipe(SessionAmb, San, Write, FinalAuthorize(() => true), Ok));

// extractInputs: the first sanitizer gets the canonical inputs with the
// extractor's result spread over them (a falsy one as {})
const DryRun = {
  extractInputs: (raw: { headers: { 'x-dry-run'?: string } }) =>
    raw.headers['x-dry-run'] && { dryRun: raw.headers['x-dry-run'] === '1' },
};
const Id = {
  extractInputs: (raw: { params: { id: string } }) => ({ id: raw.params.id }),
};
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.dryRun, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (dryRun?: …) and handle the missing case
toExpressHandler(HTPipe(DryRun, Id, { sanitizeInputs: (u: { dryRun: boolean; id: string }) => ({ dryRun: u.dryRun, id: u.id }) }, PreAuthorize(() => true), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.dryRun, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (dryRun?: …) and handle the missing case
toExpressHandler(HTPipe(Id, DryRun, { sanitizeInputs: (u: { dryRun: boolean; id: string }) => ({ dryRun: u.dryRun, id: u.id }) }, PreAuthorize(() => true), FinalAuthorize(() => true), Ok));
// a single one: the adapter reads it `|| {}` too
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.dryRun, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (dryRun?: …) and handle the missing case
toExpressHandler(HTPipe(DryRun, { sanitizeInputs: (u: { dryRun: boolean }) => ({ dryRun: u.dryRun }) }, PreAuthorize(() => true), FinalAuthorize(() => true), Ok));
// compiles: the sanitizer takes it optional, and decides
// prettier-ignore
toExpressHandler(HTPipe(DryRun, Id, { sanitizeInputs: (u: { dryRun?: boolean; id: string }) => ({ dryRun: u.dryRun === true, id: u.id }) }, PreAuthorize(() => true), FinalAuthorize(() => true), Ok));
// prettier-ignore
toExpressHandler(HTPipe(DryRun, Id, SanitizeInputs((u: unknown) => ({ ok: !!u })), PreAuthorize(() => true), FinalAuthorize(() => true), Ok));

describe('composed-extractor-results', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(SessionAmb).not.toBeAny();
  });
});
