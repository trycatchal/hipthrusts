// A stage result typed with a template-literal pattern index signature
// (Record<`flag_${string}`, boolean>, or what a *To / *FromTo helper
// returns when its store key is typed `flag_${string}`, as a non-generic
// factory's parameter gives every call) may hold any key that fits the
// pattern, so the types can't say which key it holds. It is refused, as a
// result typed with a string index signature is: declare the keys it
// returns (for a factory, make it generic in the key, `<K extends
// `flag_${string}`>(key: K) => …`, so that each call's result has its own
// key). Before, it counted as providing every key that fits, so a later
// stage that read another one optional compiled, and its deny check
// (`!ctx.flag_suspended`) passed everyone. Results under ctx.ambient and
// ctx.inputs keep their nested index sentence.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  ExtractAmbientTo,
  FinalAuthorize,
  FinalAuthorizeFromTo,
  FinalAuthorizeTo,
  HTPipe,
  LoadResourcesFromTo,
  LoadResourcesTo,
  PreAuthorize,
  PreAuthorizeFromTo,
  PreAuthorizeTo,
  SanitizeInputsTo,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const ReqId = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Allow = PreAuthorize(() => true);
type Ctx = { inputs: { id: string } };
type Flags = Record<`flag_${string}`, boolean>;
// factories whose key parameter is a pattern: every call's result is typed
// with the pattern, whatever key it is given
const loadFlag = (key: `flag_${string}`) =>
  LoadResourcesTo(async (c: Ctx) => c.inputs.id === 'x', key);
const loadFlagFrom = (key: `flag_${string}`) =>
  LoadResourcesFromTo<'inputs', `flag_${string}`, Ctx, Promise<boolean>>(
    'inputs',
    async (i) => i.id === 'x',
    key
  );
const preFlag = (key: `is_${string}`) =>
  PreAuthorizeTo((c: Ctx) => c.inputs.id === 'admin', key);
const preFlagFrom = (key: `is_${string}`) =>
  PreAuthorizeFromTo<'inputs', `is_${string}`, Ctx, boolean>(
    'inputs',
    (i) => i.id === 'admin',
    key
  );
const finFlag = (key: `may_${string}`) =>
  FinalAuthorizeTo(async (c: Ctx) => c.inputs.id !== 'x', key);
const finFlagFrom = (key: `may_${string}`) =>
  FinalAuthorizeFromTo<'inputs', `may_${string}`, Ctx, boolean>(
    'inputs',
    (i) => i.id !== 'x',
    key
  );
// ---- loadResources ----------------------------------------------------------
// a hand-written loader typed with the pattern record, read optional
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, Allow, { loadResources: (): Flags => ({ flag_archived: true }) }, FinalAuthorize((c: { flag_suspended?: boolean }) => !c.flag_suspended), Ok));
// read as always set (before, "reads ctx.flag_suspended as boolean, but …
// provide it as boolean")
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, Allow, { loadResources: (): Flags => ({ flag_archived: true }) }, FinalAuthorize((c: { flag_suspended: boolean }) => !c.flag_suspended), Ok));
// in finishPipe's trailing handler (reported at the call, and again by the
// adapter)
// main: an error too (TS2345)
// prettier-ignore
toExpressHandler(
  // @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
  finishPipe(HTPipe(ReqId, San, Allow), { loadResources: (): Flags => ({ flag_archived: true }), finalAuthorize: (c: { flag_suspended?: boolean }) => !c.flag_suspended, ...Ok })
);
// a *To helper through the factory, in HTPipe and in finishPipe
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, Allow, loadFlag('flag_archived'), FinalAuthorize((c: { flag_suspended?: boolean }) => !c.flag_suspended), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, Allow, loadFlagFrom('flag_archived'), FinalAuthorize((c: { flag_suspended?: boolean }) => !c.flag_suspended), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(finishPipe(HTPipe(ReqId, San, Allow, loadFlag('flag_archived')), { finalAuthorize: (c: { flag_suspended?: boolean }) => !c.flag_suspended, ...Ok }));
// a key typed with a branded string (before, tsc's own text)
declare const branded: string & { __brand: 'key' };
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, Allow, LoadResourcesTo(async (c: Ctx) => c.inputs.id === 'x', branded), FinalAuthorize((c: { suspended: boolean }) => !c.suspended), Ok));

// ---- preAuthorize -----------------------------------------------------------
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, preFlag('is_admin'), FinalAuthorize((c: { is_blocked?: boolean }) => !c.is_blocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, preFlagFrom('is_admin'), FinalAuthorize((c: { is_blocked?: boolean }) => !c.is_blocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(ReqId, San, { preAuthorize: (): Record<`is_${string}`, true> => ({ is_admin: true }) }, FinalAuthorize((c: { is_blocked?: true }) => !c.is_blocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
toExpressHandler(
  // @ts-expect-error - preAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
  finishPipe(HTPipe(ReqId, San), { preAuthorize: (): Record<`is_${string}`, true> => ({ is_admin: true }), finalAuthorize: (c: { is_blocked?: true }) => !c.is_blocked, ...Ok })
);

// ---- finalAuthorize ---------------------------------------------------------
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(San, Allow, finFlag('may_read'), { execute: (c: { may_write?: true }) => ({ ok: !c.may_write }) }, { redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(HTPipe(San, Allow, finFlagFrom('may_read'), { execute: (c: { may_write?: true }) => ({ ok: !c.may_write }) }, { redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize returns a type with an index signature (its values: true), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
toExpressHandler(finishPipe(HTPipe(San, Allow, finFlag('may_read')), { execute: (c: { may_write?: true }) => ({ ok: !c.may_write }), redactResponse: (u: { ok: boolean }) => u }));

// ---- the rewrite: a factory generic in its key ------------------------------
const loadFlagK = <K extends `flag_${string}`>(key: K) =>
  LoadResourcesTo(async (c: Ctx) => c.inputs.id === 'x', key);
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(ReqId, San, Allow, loadFlagK('flag_suspended'), FinalAuthorize((c: { flag_suspended?: boolean }) => !c.flag_suspended), Ok));
// and a reader of a key it doesn't store
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.flag_suspended, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(ReqId, San, Allow, loadFlagK('flag_archived'), FinalAuthorize((c: { flag_suspended?: boolean }) => !c.flag_suspended), Ok));

// ---- under ctx.ambient and ctx.inputs: the nested index sentence -------------
const ambFlag = (key: `x_${string}`) =>
  ExtractAmbientTo(
    (raw: { req: { blocked?: boolean } }) => ({
      blocked: !!raw.req.blocked,
    }),
    key
  );
const sanFlag = (key: `s_${string}`) =>
  SanitizeInputsTo(
    (u: { query: { admin?: string } }) => ({
      admin: u.query.admin === '1',
    }),
    key
  );
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.x_blocked, but the stages before preAuthorize provide ctx.ambient as a type with an index signature, which may not have it; declare x_blocked in extractAmbient's result type
toExpressHandler(HTPipe(ambFlag('x_other'), San, PreAuthorize((c: { ambient: { x_blocked: boolean } }) => !c.ambient.x_blocked), FinalAuthorize(() => true), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.s_admin, but the stages before preAuthorize provide ctx.inputs as a type with an index signature, which may not have it; declare s_admin in sanitizeInputs's result type
toExpressHandler(HTPipe(ReqId, sanFlag('s_other'), PreAuthorize((c: { inputs: { s_admin: boolean } }) => c.inputs.s_admin), FinalAuthorize(() => true), Ok));

describe('pattern-key-results', () => {
  it('types a pattern-keyed factory result with the pattern', () => {
    expectTypeOf<
      Awaited<ReturnType<ReturnType<typeof loadFlag>['loadResources']>>
    >().toEqualTypeOf<Record<`flag_${string}`, boolean>>();
  });
});
