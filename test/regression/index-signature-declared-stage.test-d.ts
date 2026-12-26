// A fragment typed with an index signature (`Record<string, F>`, `{ [k:
// string]: F; preAuthorize?: G }`, `Record<string, F> & { preAuthorize?:
// G }`) is refused: it may hold a function under any stage key, which the
// lifecycle calls but the types can't see (a stage key only the index
// signature declares was a known gap). Before, a stage declared next to the
// index signature was checked as declared, and one only the index
// signature covered wasn't read as a stage at all. The fix is to declare
// the keys the fragment has.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
type AnyFn = (...a: any[]) => any;
type Two = (c: unknown, role: string) => boolean;

// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn | undefined; preAuthorize?: Two }>(), Fin, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, Fin, v<{ [k: string]: AnyFn | undefined; finalAuthorize?: (c: { principal?: User }) => boolean }>(), Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn | undefined; preAuthorize?: () => Promise<boolean> }>(), Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn; preAuthorize: Two }>(), Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: Two }>(), Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: number }>(), Fin, Exec, Red));
// A stage key only the index signature declares (the old known gap): the
// lifecycle calls `preAuthorize` with one argument, so `role` is undefined.
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<Record<string, Two>>(), Fin, Exec, Red));
// The fragments these were valid as before now need their keys declared.
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: () => boolean }>(), Fin, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<Record<string, unknown>>(), Fin, Exec, Red));
// finishPipe's trailing handler is a fragment too.
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(finishPipe(HTPipe(San, Pre), v<Record<string, AnyFn> & { finalAuthorize: () => boolean; execute: () => { ok: boolean }; redactResponse: (u: { ok: boolean }) => { ok: boolean } }>()));
// A template-literal index key that a stage key fits (`${string}Authorize`
// may hold preAuthorize or finalAuthorize), in HTPipe and in finishPipe's
// trailing handler.
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(HTPipe(San, Pre, v<{ [k: `${string}Authorize`]: (c: unknown) => boolean }>(), Fin, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
toExpressHandler(finishPipe(HTPipe(San, Pre), v<{ [k: `${string}Authorize`]: AnyFn } & { finalAuthorize: () => boolean; execute: () => { ok: boolean }; redactResponse: (u: { ok: boolean }) => { ok: boolean } }>()));

// compiles: a template-literal index no stage key fits, or a number index
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ [k: `data-${string}`]: string }>(), Fin, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ [k: number]: string }>(), Fin, Exec, Red));
// compiles: the rewrite the sentence asks for (the keys declared)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ preAuthorize?: () => boolean }>(), Fin, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ finalAuthorize?: (c: { inputs: { id: string } }) => boolean }>(), Fin, Exec, Red));
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, Pre), v<{ finalAuthorize: () => boolean; execute: () => { ok: boolean }; redactResponse: (u: { ok: boolean }) => { ok: boolean } }>()));
// compiles: an index signature nested inside a stage's context, or in a
// stage's input, is not a fragment's
// prettier-ignore
toExpressHandler(HTPipe({ sanitizeInputs: (u: { query: Record<string, string> }) => ({ q: u.query.q ?? '' }) }, Pre, Fin, { execute: (c: { inputs: { q: string } }) => ({ ok: c.inputs.q !== '' }) }, Red));

describe('index-signature-declared-stage', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(Pre).not.toBeAny();
  });
});
