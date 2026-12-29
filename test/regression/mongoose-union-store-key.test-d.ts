// hipthrusts/mongoose's keyed loaders (LoadManyTo, LoadOneTo,
// LoadByIdRequiredTo, LoadDocByIdRequiredTo, LoadScopedTo, FindScoped)
// store their rows or document under the one key they are given. A key
// typed as a union ('blockedByOrg' | 'blockedByUser'), as a non-generic
// factory's parameter gives every call, types the result as one of the
// one-key objects, not as one object with every key: a later stage that
// reads one of the keys as always set is an error (it may be the key the
// loader didn't store, which is undefined at runtime), and one that reads
// it optional compiles. Before, the result was typed as storing under
// every member, so `(c: { blockedByOrg: Block | null }) => !c.blockedByOrg`
// compiled and passed a request whose block was stored under blockedByUser.
// (The same class as helper-union-store-key.test-d.ts, for these helpers.)
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import type { HydratedDocument, Model } from 'mongoose';
import { describe, expectTypeOf, it } from 'vitest';
import {
  Execute,
  FinalAuthorize,
  HTPipe,
  LoadResources,
  PreAuthorize,
  SanitizeInputs,
} from '../../src/index.js';
import {
  FindScoped,
  LoadByIdRequiredTo,
  LoadDocByIdRequiredTo,
  LoadManyTo,
  LoadOneTo,
  LoadScopedTo,
  ctxRef,
} from '../../src/mongoose.js';
import type { LeanDocOf } from '../../src/mongoose.js';
import { toExpressHandler } from '../../src/express.js';

type Block = { by: string };
type Flag = 'blockedByOrg' | 'blockedByUser';
type Ctx = { inputs: { id: string } };
const BlockModel = {} as unknown as Model<Block>;
const San = SanitizeInputs((u: { params: { id?: string } }) => ({
  id: String(u.params.id),
}));
const Pre = PreAuthorize(() => true);
const Scope = LoadResources(() => ({
  queryScope: { tenant: 't1' } as Record<string, unknown>,
}));
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const Rows = { redactResponse: (rows: unknown) => ({ rows }) };

// reusable factories, each given a key of type Flag
const many = (k: Flag) =>
  LoadManyTo(BlockModel, k, (c: Ctx) => ({ by: c.inputs.id }));
const manySpec = (k: Flag) =>
  LoadManyTo(BlockModel, k, { by: ctxRef('inputs.id') });
const one = (k: Flag) =>
  LoadOneTo(BlockModel, k, (c: Ctx) => ({ by: c.inputs.id }));
const oneSpec = (k: Flag) =>
  LoadOneTo(BlockModel, k, { by: ctxRef('inputs.id') });
const byId = (k: Flag) =>
  LoadByIdRequiredTo(BlockModel, k, (c: Ctx) => c.inputs.id);
const byIdRef = (k: Flag) =>
  LoadByIdRequiredTo(BlockModel, k, ctxRef('inputs.id'));
const docById = (k: Flag) =>
  LoadDocByIdRequiredTo(BlockModel, k, (c: Ctx) => c.inputs.id);
const docByIdRef = (k: Flag) =>
  LoadDocByIdRequiredTo(BlockModel, k, ctxRef('inputs.id'));
const scoped = (k: Flag) => LoadScopedTo(BlockModel, k);
const found = (k: Flag) => FindScoped(BlockModel, undefined, k);
const foundOpts = (k: Flag) =>
  FindScoped(BlockModel, undefined, { docsKey: k, limit: 10 });

// readers of 'blockedByOrg' as always set, after a loader called with
// 'blockedByUser'
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, many('blockedByUser'), FinalAuthorize((c: { blockedByOrg: Block[] }) => c.blockedByOrg.length === 0), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, manySpec('blockedByUser'), FinalAuthorize((c: { blockedByOrg: Block[] }) => c.blockedByOrg.length === 0), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, one('blockedByUser'), FinalAuthorize((c: { blockedByOrg: Block | null }) => !c.blockedByOrg), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, oneSpec('blockedByUser'), FinalAuthorize((c: { blockedByOrg: Block | null }) => !c.blockedByOrg), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, byId('blockedByUser'), FinalAuthorize((c: { blockedByOrg: Block }) => c.blockedByOrg.by !== 'x'), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, byIdRef('blockedByUser'), FinalAuthorize((c: { blockedByOrg: Block }) => c.blockedByOrg.by !== 'x'), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, docById('blockedByUser'), FinalAuthorize((c: { blockedByOrg: { by: string } }) => c.blockedByOrg.by !== 'x'), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, docByIdRef('blockedByUser'), FinalAuthorize((c: { blockedByOrg: { by: string } }) => c.blockedByOrg.by !== 'x'), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blockedByOrg?: …) and make finalAuthorize deny when it is missing
toExpressHandler(HTPipe(San, Pre, Scope, scoped('blockedByUser'), FinalAuthorize((c: { blockedByOrg: any[] }) => c.blockedByOrg.length === 0), Ok));

// FindScoped's own execute reads the rows under its key, so with a union
// key it reads every member as set, which loadResources doesn't provide:
// refused even with no other reader (and with a later execute too, since
// its own still runs).
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in execute's context (blockedByOrg?: …) and handle the missing case
toExpressHandler(HTPipe(San, Pre, Scope, found('blockedByUser'), FinalAuthorize(() => true), Rows));
// main: compiles
// prettier-ignore
// @ts-expect-error - execute reads ctx.blockedByOrg, but loadResources may return a result without it; declare it optional in execute's context (blockedByOrg?: …) and handle the missing case
toExpressHandler(HTPipe(San, Pre, Scope, foundOpts('blockedByUser'), FinalAuthorize(() => true), Rows));

// compiles: a reader that takes each key optional, and denies when missing
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, one('blockedByUser'), FinalAuthorize((c: { blockedByOrg?: Block | null; blockedByUser?: Block | null }) => c.blockedByOrg === null || c.blockedByUser === null), Ok));
// compiles: a literal key, as before
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, LoadOneTo(BlockModel, 'blockedByOrg', (c: Ctx) => ({ by: c.inputs.id })), FinalAuthorize((c: { blockedByOrg: Block | null }) => !c.blockedByOrg), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, LoadManyTo(BlockModel, 'blockedByOrg', { by: ctxRef('inputs.id') }), FinalAuthorize((c: { blockedByOrg: Block[] }) => c.blockedByOrg.length === 0), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, LoadByIdRequiredTo(BlockModel, 'blockedByOrg', ctxRef('inputs.id')), FinalAuthorize((c: { blockedByOrg: Block }) => c.blockedByOrg.by !== 'x'), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, LoadDocByIdRequiredTo(BlockModel, 'blockedByOrg', (c: Ctx) => c.inputs.id), FinalAuthorize((c: { blockedByOrg: { by: string } }) => c.blockedByOrg.by !== 'x'), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, Scope, LoadScopedTo(BlockModel, 'blockedByOrg'), FinalAuthorize((c: { blockedByOrg: any[] }) => c.blockedByOrg.length === 0), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, Scope, FindScoped(BlockModel, undefined, 'blockedByOrg'), FinalAuthorize((c: { blockedByOrg: any[] }) => c.blockedByOrg.length === 0), Rows));
// LoadScopedTo with a union key, and an execute that reads each key
// optional
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, Scope, scoped('blockedByUser'), FinalAuthorize(() => true), Execute((c: { blockedByOrg?: any[]; blockedByUser?: any[] }) => c.blockedByOrg ?? c.blockedByUser ?? []), Rows));

describe('mongoose-union-store-key', () => {
  it('types a union-keyed result as one member per key', () => {
    type L = LeanDocOf<Block>;
    expectTypeOf(
      many('blockedByOrg').loadResources
    ).returns.resolves.toEqualTypeOf<
      { blockedByOrg: L[] } | { blockedByUser: L[] }
    >();
    expectTypeOf(
      one('blockedByOrg').loadResources
    ).returns.resolves.toEqualTypeOf<
      { blockedByOrg: L | null } | { blockedByUser: L | null }
    >();
    expectTypeOf(
      byId('blockedByOrg').loadResources
    ).returns.resolves.toEqualTypeOf<
      { blockedByOrg: L } | { blockedByUser: L }
    >();
    expectTypeOf(
      docById('blockedByOrg').loadResources
    ).returns.resolves.toEqualTypeOf<
      | { blockedByOrg: HydratedDocument<Block> }
      | { blockedByUser: HydratedDocument<Block> }
    >();
    expectTypeOf(
      scoped('blockedByOrg').loadResources
    ).returns.resolves.toEqualTypeOf<
      { blockedByOrg: any[] } | { blockedByUser: any[] }
    >();
    expectTypeOf(
      found('blockedByOrg').loadResources
    ).returns.resolves.toEqualTypeOf<
      { blockedByOrg: any[] } | { blockedByUser: any[] }
    >();
  });
});
