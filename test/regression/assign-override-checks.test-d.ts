// A stage replaced on a pipe result by Object.assign (or typed as the
// pipe's type intersected with a new stage) is checked like a spread
// override: its context, its arity, an async preAuthorize, and a value that
// isn't a function. Object.assign types such a stage as the pipe's stage
// AND the new value, which reads as both; the checks read the new value.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import { toHonoHandler } from '../../src/hono.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true, internalNote: 'staff only' }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const good = HTPipe(San, Pre, Fin, Exec, Red);
const red = (
  u: { ok: boolean; internalNote: string },
  c: { principal?: User }
) => (c.principal?.role === 'guest' ? { ok: u.ok } : u);
const deny = (c: { principal?: User }) => c.principal?.role !== 'banned';

// what the new stage reads
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
toExpressHandler(Object.assign({}, good, { redactResponse: red }));
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.principal, but no stage that runs before preAuthorize provides it
toExpressHandler(Object.assign({}, good, { preAuthorize: deny }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse's context parameter is not typed as an object
toExpressHandler(Object.assign({}, good, { redactResponse: (u: { ok: boolean }, c: number) => u }));
// the same by spread
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
toExpressHandler({ ...good, redactResponse: red });
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.principal, but no stage that runs before preAuthorize provides it
toExpressHandler({ ...good, preAuthorize: deny });

// on a finishPipe result, through another adapter, as an intersection
// type, piped again, spread
const fin = finishPipe(HTPipe(San, Pre, Fin), {
  execute: () => ({ ok: true }),
  redactResponse: (u) => ({ ok: u.ok }),
});
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.principal, but no stage that runs before preAuthorize provides it
toExpressHandler(Object.assign({}, fin, { preAuthorize: deny }));
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
toHonoHandler(Object.assign({}, good, { redactResponse: red }));
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.principal, but no stage that runs before preAuthorize provides it
toExpressHandler(v<typeof good & { preAuthorize: typeof deny }>());
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize reads ctx.principal, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(Object.assign({}, good, { preAuthorize: deny })));
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads ctx.principal, but no stage that runs before redactResponse provides it
toExpressHandler({ ...Object.assign({}, good, { redactResponse: red }) });
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(Object.assign({}, good, { preAuthorize: () => Promise.resolve(false) }));

// over an etag
const withTag = HTPipe(San, Pre, Fin, Exec, Red, { etag: () => 'v1' });
const tagByUser = (c: { principal?: User }) => c.principal?.id ?? null;
// main: compiles (no etag in an HTPipe fragment)
// @ts-expect-error - etag reads ctx.principal, but no stage that runs before etag provides it
toExpressHandler(Object.assign({}, withTag, { etag: tagByUser }));
// main: compiles
// @ts-expect-error - etag reads ctx.principal, but no stage that runs before etag provides it
toExpressHandler({ ...withTag, etag: tagByUser });
// main: compiles
// @ts-expect-error - etag returns 5, but an etag stage must return a string, a { value, weak } object, null or undefined
toExpressHandler(Object.assign({}, good, { etag: () => 5 }));

// arity, and a value that isn't a function (the intersection with the
// pipe's stage would read as an overload set that takes one argument, and
// as a function)
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(Object.assign({}, good, { preAuthorize: v<(c: unknown, extra: string) => boolean>() }));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse requires more than two arguments, but the lifecycle calls it with two
toExpressHandler(Object.assign({}, good, { redactResponse: v<(u: { ok: boolean }, c: unknown, x: string) => { ok: boolean }>() }));
// main: compiles
// prettier-ignore
// @ts-expect-error - etag requires more than one argument, but the lifecycle calls it with one
toExpressHandler(Object.assign({}, withTag, { etag: v<(c: unknown, x: string) => string>() }));
// main: compiles
// @ts-expect-error - preAuthorize's type is a function type intersected with one that isn't (Object.assign over a stage types it as both the old stage and the new value), so the value may not be a function
toExpressHandler(Object.assign({}, good, { preAuthorize: v<number>() }));
// main: compiles
// @ts-expect-error - sanitizeInputs's type is a function type intersected with one that isn't (Object.assign over a stage types it as both the old stage and the new value), so the value may not be a function
toExpressHandler(Object.assign({}, good, { sanitizeInputs: v<string>() }));
// main: compiles
// @ts-expect-error - preAuthorize's type is a function type intersected with one that isn't (Object.assign over a stage types it as both the old stage and the new value), so the value may not be a function
toExpressHandler({ ...Object.assign({}, good, { preAuthorize: v<number>() }) });

// compiles: overrides that need nothing new
// prettier-ignore
toExpressHandler(Object.assign({}, good, { redactResponse: (u: { ok: boolean }) => ({ ok: !u.ok }) }));
toExpressHandler(Object.assign({}, good, { preAuthorize: () => false }));
toExpressHandler(Object.assign({}, withTag, { etag: () => 'v2' }));
// prettier-ignore
toExpressHandler(Object.assign({}, good, { preAuthorize: v<{ (c: unknown): boolean; (c: unknown, more?: 1): boolean }>() }));
// a declared overload set whose last signature needs more (main: compiles)
// prettier-ignore
toExpressHandler({ ...good, preAuthorize: v<{ (c: unknown): boolean; (c: unknown, more: 1): boolean }>() });
// prettier-ignore
toExpressHandler(Object.assign({}, good, { execute: v<((c: unknown) => { ok: boolean }) & { tag: 'x' }>() }));
// a stage value typed any is accepted, as elsewhere
toExpressHandler(Object.assign({}, good, { preAuthorize: v<any>() }));

describe('assign-override-checks', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
