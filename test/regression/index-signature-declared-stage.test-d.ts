// A stage declared next to an index signature (`{ [k: string]: F;
// preAuthorize?: G }`, `Record<string, F> & { preAuthorize?: G }`) is read
// as declared, so every check on a stage applies to it, also when it may
// be undefined. Before, such a stage that may be undefined was read
// through the index signature.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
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
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn | undefined; preAuthorize?: Two }>(), Fin, Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, Pre, Fin, v<{ [k: string]: AnyFn | undefined; finalAuthorize?: (c: { principal?: User }) => boolean }>(), Exec, Red));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn | undefined; preAuthorize?: () => Promise<boolean> }>(), Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn; preAuthorize: Two }>(), Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: Two }>(), Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: number }>(), Fin, Exec, Red));

// compiles
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<Record<string, AnyFn> & { preAuthorize?: () => boolean }>(), Fin, Exec, Red));
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ [k: string]: AnyFn | undefined; finalAuthorize?: (c: { inputs: { id: string } }) => boolean }>(), Fin, Exec, Red));

describe('index-signature-declared-stage', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(Pre).not.toBeAny();
  });
});
