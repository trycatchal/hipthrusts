// A *To / *FromTo helper (and htZodFactory's PojoToValidated) stores its
// value under the one key it is given. A key typed as a union ('suspended'
// | 'archived'), as a non-generic factory's parameter gives every call,
// types the result as one of the one-key objects, not as one object with
// every key: a later stage that reads one of the keys as always set is an
// error (it may be the key the helper didn't store, which is undefined at
// runtime), and one that reads it optional compiles. Before, the result was
// typed as storing under every member, so such a reader compiled and its
// deny check passed everyone.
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
type Flag = 'suspended' | 'archived';
type Raw = { req: { flags: { id: string } }; params: { id: string } };
type Ctx = { inputs: { id: string } };
const { PojoToValidated } = htZodFactory();
const Amb = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};
const San = SanitizeInputs((u: { params: { id?: string } }) => ({
  id: String(u.params.id),
}));
const Pass = HTPipe(
  PreAuthorize(() => true),
  FinalAuthorize(() => true)
);
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
// reusable factories, each given a key of type Flag
const ambientFlag = (key: Flag) =>
  ExtractAmbientTo((raw: Raw) => raw.req.flags, key);
const ambientFlagFrom = (key: Flag) =>
  ExtractAmbientFromTo<'req', Flag, Raw, { id: string }>(
    'req',
    (r) => r.flags,
    key
  );
const inputFlag = (key: Flag) =>
  ExtractInputsTo((raw: Raw) => ({ id: raw.params.id }), key);
const inputFlagFrom = (key: Flag) =>
  ExtractInputsFromTo<'params', Flag, Raw, { id: string }>(
    'params',
    (p) => ({ id: p.id }),
    key
  );
const sanFlag = (key: Flag) =>
  SanitizeInputsTo(
    (u: { params: { id: string } }) => ({ id: u.params.id }),
    key
  );
const sanFlagFrom = (key: Flag) =>
  SanitizeInputsFromTo<
    'params',
    Flag,
    { params: { id: string } },
    { id: string }
  >('params', (p) => ({ id: p.id }), key);
const preFlag = (key: Flag) =>
  PreAuthorizeTo((c: Ctx) => c.inputs.id === 'x', key);
const preFlagFrom = (key: Flag) =>
  PreAuthorizeFromTo<'inputs', Flag, Ctx, boolean>(
    'inputs',
    (i) => i.id === 'x',
    key
  );
const loadFlag = (key: Flag) =>
  LoadResourcesTo(async (c: Ctx) => c.inputs.id === 'x', key);
const loadFlagFrom = (key: Flag) =>
  LoadResourcesFromTo<'inputs', Flag, Ctx, Promise<boolean>>(
    'inputs',
    async (i) => i.id === 'x',
    key
  );
const finFlag = (key: Flag) =>
  FinalAuthorizeTo(async (c: Ctx) => c.inputs.id === 'x', key);
const finFlagFrom = (key: Flag) =>
  FinalAuthorizeFromTo<'inputs', Flag, Ctx, boolean>(
    'inputs',
    (i) => i.id === 'x',
    key
  );
const execFlag = (key: Flag) => ExecuteTo((c: Ctx) => c.inputs.id === 'x', key);
const execFlagFrom = (key: Flag) =>
  ExecuteFromTo<'inputs', Flag, Ctx, boolean>(
    'inputs',
    (i) => i.id === 'x',
    key
  );
const redFlag = (key: Flag) =>
  RedactResponseTo((u: { ok: boolean }) => u.ok, key);
const redFlagFrom = (key: Flag) =>
  RedactResponseFromTo<'ok', Flag, { ok: boolean }, boolean>(
    'ok',
    (ok) => ok,
    key
  );
const validated = (key: Flag) =>
  PojoToValidated('inputs', z.object({ id: z.string() }), key);

// readers of 'suspended' after a helper called with 'archived'
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.suspended, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { suspended?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, ambientFlag('archived'), San, PreAuthorize((c: { ambient: { suspended: { id: string } } }) => c.ambient.suspended.id !== 'x'), FinalAuthorize(() => true), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.ambient.suspended, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { suspended?: … }) and make preAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, ambientFlagFrom('archived'), San, PreAuthorize((c: { ambient: { suspended: { id: string } } }) => c.ambient.suspended.id !== 'x'), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.suspended, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (suspended?: …) and handle the missing case
toExpressHandler(HTPipe(Amb, inputFlag('archived'), SanitizeInputs((u: { suspended: { id: string } }) => ({ id: u.suspended.id })), Pass, Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.suspended, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (suspended?: …) and handle the missing case
toExpressHandler(HTPipe(Amb, inputFlagFrom('archived'), SanitizeInputs((u: { suspended: { id: string } }) => ({ id: u.suspended.id })), Pass, Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.suspended, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(Amb, sanFlag('archived'), PreAuthorize((c: { inputs: { suspended: { id: string } } }) => c.inputs.suspended.id !== 'x'), FinalAuthorize(() => true), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.suspended, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(Amb, sanFlagFrom('archived'), PreAuthorize((c: { inputs: { suspended: { id: string } } }) => c.inputs.suspended.id !== 'x'), FinalAuthorize(() => true), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, preFlag('archived'), FinalAuthorize((c: { suspended: boolean }) => !c.suspended), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, preFlagFrom('archived'), FinalAuthorize((c: { suspended: boolean }) => !c.suspended), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but loadResources may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), loadFlag('archived'), FinalAuthorize((c: { suspended: boolean }) => !c.suspended), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but loadResources may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), loadFlagFrom('archived'), FinalAuthorize((c: { suspended: boolean }) => !c.suspended), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - execute reads ctx.suspended, but finalAuthorize may return a result without it; declare it optional in execute's context (suspended?: …) and handle the missing case
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), finFlag('archived'), { execute: (c: { suspended: boolean }) => ({ ok: c.suspended }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - execute reads ctx.suspended, but finalAuthorize may return a result without it; declare it optional in execute's context (suspended?: …) and handle the missing case
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), finFlagFrom('archived'), { execute: (c: { suspended: boolean }) => ({ ok: c.suspended }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.suspended, but not every execute result has it
toExpressHandler(HTPipe(Amb, San, Pass, execFlag('archived'), RedactResponse((u: { suspended: boolean }) => ({ ok: !u.suspended }))));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.suspended, but not every execute result has it
toExpressHandler(HTPipe(Amb, San, Pass, execFlagFrom('archived'), RedactResponse((u: { suspended: boolean }) => ({ ok: !u.suspended }))));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.suspended, but the redactResponse before it may return a result without it
toExpressHandler(HTPipe(Amb, San, Pass, { execute: () => ({ ok: true }) }, redFlag('archived'), RedactResponse((u: { suspended: boolean }) => ({ ok: !u.suspended }))));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.suspended, but the redactResponse before it may return a result without it
toExpressHandler(HTPipe(Amb, San, Pass, { execute: () => ({ ok: true }) }, redFlagFrom('archived'), RedactResponse((u: { suspended: boolean }) => ({ ok: !u.suspended }))));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but loadResources may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), validated('archived'), FinalAuthorize((c: { suspended: { id: string } }) => c.suspended.id !== 'x'), Ok));
// finishPipe: a helper spread into the trailing handler
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but loadResources may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
toExpressHandler(finishPipe(HTPipe(Amb, San, PreAuthorize(() => true)), { ...loadFlag('archived'), ...FinalAuthorize((c: { suspended: boolean }) => !c.suspended), ...Ok }));
// a variable typed with the union, reading both keys
declare const which: Flag;
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.archived, but loadResources may return a result without it; declare it optional in finalAuthorize's context (archived?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), LoadResourcesTo(async () => false, which), FinalAuthorize((c: { suspended: boolean; archived: boolean }) => !c.suspended && !c.archived), Ok));

// compiles: a reader that takes each key optional, and denies when missing
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), loadFlag('archived'), FinalAuthorize((c: { suspended?: boolean; archived?: boolean }) => c.suspended === false || c.archived === false), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, preFlag('suspended'), FinalAuthorize((c: { suspended?: true }) => c.suspended === true), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(Amb, ambientFlag('archived'), San, PreAuthorize((c: { ambient: { suspended?: { id: string } } }) => c.ambient.suspended?.id === 'x'), FinalAuthorize(() => true), Ok));
// compiles: a literal key, as before
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorize(() => true), LoadResourcesTo(async (c: Ctx) => c.inputs.id === 'x', 'suspended'), FinalAuthorize((c: { suspended: boolean }) => !c.suspended), Ok));

describe('helper-union-store-key', () => {
  it('types a union-keyed result as one member per key', () => {
    expectTypeOf(
      loadFlag('archived').loadResources
    ).returns.resolves.toEqualTypeOf<
      { suspended: boolean } | { archived: boolean }
    >();
    expectTypeOf(preFlag('archived').preAuthorize).returns.toEqualTypeOf<
      false | { suspended: true } | { archived: true }
    >();
    expectTypeOf(validated('archived').loadResources).returns.toEqualTypeOf<
      { suspended: { id: string } } | { archived: { id: string } }
    >();
  });
});
