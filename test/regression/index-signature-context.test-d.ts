// A stage's context parameter typed with an index signature whose values
// can't be undefined (`(ctx: Record<string, boolean>) => !ctx.blocked`)
// reads every key as set, but a key no stage provides is undefined at run
// time, so the check passed everyone. It is refused: declare the keys the
// stage reads, or type the values `unknown` (which requires nothing). Only
// the context parameter itself is in scope: an index signature nested in
// it (`inputs: Record<string, string>`) is a key's type like any other.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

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

// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature whose values (boolean) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, boolean>) => !c.blocked), Ok));
// (before this change: compiled; its 1.4.0 base rejected it)
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature whose values (boolean) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(finishPipe(front, { finalAuthorize: (c: Record<string, boolean>) => !c.blocked, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize's context parameter is typed with an index signature whose values (string) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys preAuthorize reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(HTPipe(San, { preAuthorize: (c: { [k: string]: string }) => c.role === 'admin' }, { finalAuthorize: () => true }, Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - loadResources's context parameter is typed with an index signature whose values (an object) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys loadResources reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(HTPipe(front, { loadResources: (c: Record<string, User>) => ({ owner: c.owner.id }) }, { finalAuthorize: () => true }, Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - execute's context parameter is typed with an index signature whose values (number) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys execute reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(HTPipe(front, { finalAuthorize: () => true }, { execute: (c: Record<string, number>) => ({ ok: c.quota > 0 }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - etag's context parameter is typed with an index signature whose values (string) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys etag reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(finishPipe(front, { finalAuthorize: () => true, etag: (c: Record<string, string>) => c.version, ...Ok }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse's context parameter is typed with an index signature whose values (boolean) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys redactResponse reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(HTPipe(front, { finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }, c: Record<string, boolean>) => ({ ok: u.ok && !c.hidden }) }));
// a key declared next to it doesn't help: the index signature still reads
// any other key as set
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature whose values (boolean) can't be undefined, but a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads instead, or type the values unknown (Record<string, unknown>)
toExpressHandler(HTPipe(front, FinalAuthorize((c: { [k: string]: boolean; blocked: boolean }) => !c.blocked && !c.suspended), Ok));

// compiles: the keys declared (the rewrite the sentence asks for)
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: () => ({ blocked: false }) }, FinalAuthorize((c: { blocked: boolean }) => !c.blocked), Ok));
// compiles: unknown or any values require nothing
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, unknown>) => c.blocked === false), Ok));
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, any>) => c.blocked === false), Ok));
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: () => ({ blocked: false }) }, FinalAuthorize((c: { [k: string]: unknown; blocked: boolean }) => !c.blocked), Ok));
// main: an error (TS2345), which reads the index key as one nothing provides
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, string | undefined>) => c.role === 'admin'), Ok));
// compiles: an index signature nested in the context
// prettier-ignore
toExpressHandler(HTPipe({ sanitizeInputs: (u: { query: Record<string, string> }) => ({ tags: u.query }) }, { preAuthorize: (c: { inputs: { tags: Record<string, string> } }) => c.inputs.tags.kind !== 'private' }, { finalAuthorize: () => true }, Ok));
// compiles: a zod-derived context (passthrough gives an unknown index
// signature) and a zod record nested in it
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
toExpressHandler(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }, FinalAuthorize((c: z.infer<typeof Ctx>) => c.principal.role !== 'banned' && c.inputs.meta.flag !== 'x'), Ok));

describe('index-signature-context', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(front).not.toBeAny();
  });
});
