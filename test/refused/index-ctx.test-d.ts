// Refused: a stage's context parameter typed with an index signature whose
// values aren't `any` (`Record<string, unknown>`, `Record<string, string |
// undefined>`, `{ [k: string]: unknown; blocked: boolean }`, a zod
// `.passthrough()` / `.catchall()` object, an interface extending
// `Record<string, unknown>`). Refused since 84e9a73 for values that can't be
// undefined (`Record<string, string>`, `.catchall(z.string())`) and since
// b9df2b4 for every other index signature but an `any`-valued one, because
// the types can't tell which keys such a stage reads: `!ctx.blocked` passed
// a request no stage gave `blocked`.
//
// Each case below is valid code, as it was written when it was supported:
// it reads only keys the stages before it provide, or none, or denies when
// a key is missing. The refusal rejects it with "<stage>'s context
// parameter is typed with an index signature, so the types can't check
// which keys it reads, …; declare the keys <stage> reads (a context typed
// any opts out)" (with declared keys next to the index signature: "…
// declare the keys it reads, with no index signature (for zod, drop
// .passthrough()); …"). The rewrite it suggests: declare the keys the stage
// reads (`(c: { principal: User }) => …`), or take `object` for a stage
// that reads none, or drop `.passthrough()`.
//
// Each line the refusal rejects ends with `// refused: index-ctx`. pnpm
// check:refused checks that each fails with that sentence and that nothing
// else fails. Reviving support should make the marked lines compile.

import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { FinalAuthorize, HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const front = HTPipe(San, { preAuthorize: () => ({ principal: v<User>() }) });
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const Tail = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

// From index-signature-context (84e9a73, "compiles: unknown or any values
// require nothing"; refused by b9df2b4). Deny-safe: a key nothing provides
// reads undefined, and `undefined === false` denies.
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, unknown>) => c.blocked === false), Ok)); // refused: index-ctx
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: () => ({ blocked: false }) }, FinalAuthorize((c: { [k: string]: unknown; blocked: boolean }) => !c.blocked), Ok)); // refused: index-ctx
// (main rejected this one, reading the index key as one nothing provides)
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, string | undefined>) => c.role === 'admin'), Ok)); // refused: index-ctx
// a zod-derived context (passthrough gives an unknown index signature)
// that reads provided keys, and a zod record nested in it
const Ctx = z
  .object({
    principal: z.object({ id: z.string(), role: z.string() }),
    inputs: z.object({
      id: z.string(),
      meta: z.record(z.string(), z.string()),
    }),
  })
  .passthrough();
// prettier-ignore
toExpressHandler(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }, FinalAuthorize((c: z.infer<typeof Ctx>) => c.principal.role !== 'banned' && c.inputs.meta.flag !== 'x'), Ok)); // refused: index-ctx
// (b9df2b4's rows of the passthrough context reading a declared key only;
// main compiled the HTPipe form and rejected the finishPipe one)
// prettier-ignore
toExpressHandler(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }, FinalAuthorize((c: z.infer<typeof Ctx>) => c.principal.role !== 'banned'), Ok)); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }), { finalAuthorize: (c: z.infer<typeof Ctx>) => c.principal.role !== 'banned', ...Ok })); // refused: index-ctx

// A stage that reads no key (htpipe-checks "an index-signature or any
// context requires nothing", valid-compositions #6, both before b9df2b4,
// and b9df2b4's own row; main rejected #6, the second, and compiled the
// others). Here on one line each.
// prettier-ignore
expectTypeOf(toExpressHandler(HTPipe({ preAuthorize: (c: Record<string, unknown>) => !!c }, Tail))).toBeFunction(); // refused: index-ctx
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: () => true }, { finalAuthorize: (c: Record<string, unknown>) => !!c, execute: () => 1, redactResponse: (x: number) => x })); // refused: index-ctx
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: (c: Record<string, unknown>) => !!c }, { finalAuthorize: () => true }, Ok)); // refused: index-ctx

// A review sweep of every stage that takes a context, with an
// unknown-valued index signature, in HTPipe (HT) and in finishPipe's
// trailing handler (FP). As mined, each read `blocked`, which nothing
// provided (a fail-open); here a stage before it provides `blocked`, so
// each reads a provided key. (main rejected the finishPipe rows and the
// HTPipe preAuthorize one, and compiled the other HTPipe rows.)
const frontB = HTPipe(San, {
  preAuthorize: () => ({ principal: v<User>(), blocked: v<boolean>() }),
});
// preAuthorize HT, FP
// prettier-ignore
toExpressHandler(HTPipe(frontB, { preAuthorize: (c: Record<string, unknown>) => !c.blocked, finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(frontB, { preAuthorize: (c: Record<string, unknown>) => !c.blocked, finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// loadResources HT, FP
// prettier-ignore
toExpressHandler(HTPipe(frontB, { loadResources: (c: Record<string, unknown>) => ({ x: !c.blocked }), finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(frontB, { loadResources: (c: Record<string, unknown>) => ({ x: !c.blocked }), finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// finalAuthorize HT, FP
// prettier-ignore
toExpressHandler(HTPipe(frontB, { finalAuthorize: (c: Record<string, unknown>) => !c.blocked, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(frontB, { finalAuthorize: (c: Record<string, unknown>) => !c.blocked, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// execute HT, FP
// prettier-ignore
toExpressHandler(HTPipe(frontB, { finalAuthorize: () => true, execute: (c: Record<string, unknown>) => ({ ok: !c.blocked }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(frontB, { finalAuthorize: () => true, execute: (c: Record<string, unknown>) => ({ ok: !c.blocked }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// etag HT, FP
// prettier-ignore
toExpressHandler(HTPipe(frontB, { finalAuthorize: () => true, etag: (c: Record<string, unknown>) => String(c.blocked), execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(frontB, { finalAuthorize: () => true, etag: (c: Record<string, unknown>) => String(c.blocked), execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u })); // refused: index-ctx
// redactResponse's context HT, FP
// prettier-ignore
toExpressHandler(HTPipe(frontB, { finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }, c: Record<string, unknown>) => ({ ok: u.ok && !c.blocked }) })); // refused: index-ctx
// prettier-ignore
toExpressHandler(finishPipe(frontB, { finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }, c: Record<string, unknown>) => ({ ok: u.ok && !c.blocked }) })); // refused: index-ctx

// Realistic contexts from a review's valid-handler sweep, each reading a
// provided key: zod passthrough, catchall(z.unknown()), catchall(z.string())
// (refused since 84e9a73), and an interface extending Record<string,
// unknown>. main compiled all but the catchall(z.string()) one.
const CtxP = z
  .object({ principal: z.object({ id: z.string(), role: z.string() }) })
  .passthrough();
const CtxC = z
  .object({ principal: z.object({ id: z.string(), role: z.string() }) })
  .catchall(z.unknown());
const CtxS = z
  .object({ principal: z.object({ id: z.string(), role: z.string() }) })
  .catchall(z.string());
interface CtxI extends Record<string, unknown> {
  principal: User;
}
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: z.infer<typeof CtxP>) => c.principal.role !== 'b'), Ok)); // refused: index-ctx
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: z.infer<typeof CtxC>) => c.principal.role !== 'b'), Ok)); // refused: index-ctx
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: z.infer<typeof CtxS>) => c.principal.role !== 'b'), Ok)); // refused: index-ctx
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: CtxI) => c.principal.role !== 'b'), Ok)); // refused: index-ctx

describe('refused: index-ctx', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(front).not.toBeAny();
  });
});
