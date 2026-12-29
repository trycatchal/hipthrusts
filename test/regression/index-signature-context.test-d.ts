// A stage's context parameter typed with an index signature
// (`(ctx: Record<string, boolean>) => !ctx.blocked`) may read any key, and
// a key no stage provides is undefined at run time: the types can't check
// which keys it reads, so a deny check written `!ctx.blocked` passed
// everyone. It is refused whatever its values (`unknown`, `boolean |
// undefined` and a zod `.passthrough()` object too: `!ctx.blocked` reads
// undefined as "not blocked" there as well), and for template-literal and
// number index keys; only `any` values opt out, as a context typed any does.
// Declare the keys the stage reads instead. An index signature nested in the
// context (`inputs: Record<string, string>`) is a key's type like any other.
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
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, boolean>) => !c.blocked), Ok));
// (before this change: compiled; its 1.4.0 base rejected it)
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(finishPipe(front, { finalAuthorize: (c: Record<string, boolean>) => !c.blocked, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys preAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(San, { preAuthorize: (c: { [k: string]: string }) => c.role === 'admin' }, { finalAuthorize: () => true }, Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - loadResources's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys loadResources reads (a context typed any opts out)
toExpressHandler(HTPipe(front, { loadResources: (c: Record<string, User>) => ({ owner: c.owner.id }) }, { finalAuthorize: () => true }, Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - execute's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys execute reads (a context typed any opts out)
toExpressHandler(HTPipe(front, { finalAuthorize: () => true }, { execute: (c: Record<string, number>) => ({ ok: c.quota > 0 }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - etag's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys etag reads (a context typed any opts out)
toExpressHandler(finishPipe(front, { finalAuthorize: () => true, etag: (c: Record<string, string>) => c.version, ...Ok }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys redactResponse reads (a context typed any opts out)
toExpressHandler(HTPipe(front, { finalAuthorize: () => true, execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }, c: Record<string, boolean>) => ({ ok: u.ok && !c.hidden }) }));
// a key declared next to it doesn't help: the index signature still reads
// any other key as set
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out
toExpressHandler(HTPipe(front, FinalAuthorize((c: { [k: string]: boolean; blocked: boolean }) => !c.blocked && !c.suspended), Ok));

// compiles: the keys declared (the rewrite the sentence asks for)
// prettier-ignore
toExpressHandler(HTPipe(front, { loadResources: () => ({ blocked: false }) }, FinalAuthorize((c: { blocked: boolean }) => !c.blocked), Ok));
// unknown values, or values that may be undefined: the deny check still
// reads a key nothing provides as undefined, so these pass everyone too
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(finishPipe(front, { finalAuthorize: (c: Record<string, unknown>) => !c.blocked, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, unknown>) => !c.blocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, boolean | undefined>) => !c.blocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(finishPipe(front, { finalAuthorize: (c: Partial<Record<string, boolean>>) => !c.blocked, ...Ok }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, string | undefined>) => c.role === 'admin'), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out
toExpressHandler(HTPipe(front, { loadResources: () => ({ blocked: false }) }, FinalAuthorize((c: { [k: string]: unknown; blocked: boolean }) => !c.blocked), Ok));
// a reusable "deny if flag" authorizer over a string key
const DenyIfFlag = (flag: string) =>
  FinalAuthorize((c: Record<string, unknown>) => !c[flag]);
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(finishPipe(front, { ...DenyIfFlag('suspended'), ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, DenyIfFlag('suspended'), Ok));
// the rewrite: a key-typed helper, whose key the checks see (an error
// until a stage provides it, then it compiles)
const DenyIfFlagK = <K extends string>(flag: K) =>
  FinalAuthorize((c: { [P in K]?: boolean }) => c[flag] === false);
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.suspended, but no stage that runs before finalAuthorize provides it
toExpressHandler(finishPipe(front, { ...DenyIfFlagK('suspended'), ...Ok }));
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(front, { loadResources: () => ({ suspended: false }) }), { ...DenyIfFlagK('suspended'), ...Ok }));
// a stage that reads no key, typed with an index signature: refused as
// well (the types can't tell); `() => …` or `(c: object) => …` compiles
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys preAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(San, { preAuthorize: (c: Record<string, unknown>) => !!c }, { finalAuthorize: () => true }, Ok));
// prettier-ignore
toExpressHandler(HTPipe(San, { preAuthorize: (c: object) => !!c }, { finalAuthorize: () => true }, Ok));
// template-literal and number index keys
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<`is${string}`, boolean>) => !c.isBlocked), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(finishPipe(front, { finalAuthorize: (c: Record<`is${string}`, boolean>) => !c.isBlocked, ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<number, boolean>) => !c[0]), Ok));

// compiles: any values opt out (as a context typed any does)
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: Record<string, any>) => c.blocked === false), Ok));
// prettier-ignore
toExpressHandler(finishPipe(front, { finalAuthorize: (c: Record<string, any>) => c.blocked === false, ...Ok }));
// prettier-ignore
toExpressHandler(HTPipe(front, FinalAuthorize((c: any) => c.blocked === false), Ok));
// compiles: an index signature nested in the context
// prettier-ignore
toExpressHandler(HTPipe({ sanitizeInputs: (u: { query: Record<string, string> }) => ({ tags: u.query }) }, { preAuthorize: (c: { inputs: { tags: Record<string, string> } }) => c.inputs.tags.kind !== 'private' }, { finalAuthorize: () => true }, Ok));
// compiles: a zod-derived context with declared keys, and a zod record
// nested in it
const Ctx = z.object({
  principal: z.object({ id: z.string(), role: z.string() }),
  inputs: z.object({
    id: z.string(),
    meta: z.record(z.string(), z.string()),
  }),
});
// prettier-ignore
toExpressHandler(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }, FinalAuthorize((c: z.infer<typeof Ctx>) => c.principal.role !== 'banned' && c.inputs.meta.flag !== 'x'), Ok));
// prettier-ignore
toExpressHandler(finishPipe(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }), { finalAuthorize: (c: z.infer<typeof Ctx>) => c.principal.role !== 'banned', ...Ok }));
// a zod `.passthrough()` context (an unknown index signature next to its
// keys) is refused even when it reads only declared keys: the sentence
// says to drop .passthrough(), which compiles (above)
const Loose = Ctx.passthrough();
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out
toExpressHandler(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }, FinalAuthorize((c: z.infer<typeof Loose>) => c.principal.role !== 'banned'), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out
toExpressHandler(finishPipe(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }), { finalAuthorize: (c: z.infer<typeof Loose>) => c.principal.role !== 'banned', ...Ok }));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out
toExpressHandler(HTPipe({ sanitizeInputs: () => ({ id: 'x', meta: v<Record<string, string>>() }) }, { preAuthorize: () => ({ principal: v<User>() }) }, FinalAuthorize((c: z.infer<typeof Loose>) => !c.blocked), Ok));

describe('index-signature-context', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(front).not.toBeAny();
  });
});
