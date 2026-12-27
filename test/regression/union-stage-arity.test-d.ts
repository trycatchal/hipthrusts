// A stage typed as a union of functions, one member of which requires an
// argument the lifecycle never passes.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

const San = { sanitizeInputs: () => ({ a: 1 }) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
type Check =
  | ((c: unknown) => boolean)
  | ((c: unknown, role: string) => boolean);
declare const check: Check;
// main: an error too (TS2322)
// @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
const inline = HTPipe(San, { preAuthorize: check }, Tail);
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
toExpressHandler(inline);
type Exec =
  | (() => { x: number })
  | ((c: unknown, db: { q(): number }) => { x: number });
declare const exec: Exec;
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
// main: an error too (TS2322)
// @ts-expect-error - execute's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
HTPipe(San, { preAuthorize: () => true }, { ...Tail, execute: exec });
// main: an error too (TS2322)
// @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
toExpressHandler({ ...good, preAuthorize: check });
type Red =
  | ((u: { x: number }) => { x: number })
  | ((u: { x: number }, c: unknown, k: string) => { x: number });
declare const red: Red;
// main: an error too (TS2322)
// @ts-expect-error - redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))
HTPipe(San, { preAuthorize: () => true }, { ...Tail, redactResponse: red });
// (finishPipe's trailing handler: HTPipe's sentence, at the handler;
// main: tsc's own message, at the stage)
// main: an error too (TS2322)
// @ts-expect-error - finalAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
finishPipe(HTPipe(San, { preAuthorize: () => true }), {
  ...Tail,
  finalAuthorize: check,
});
// controls: rest and optional parameters, in every member, are fine
type Loose =
  | ((c: unknown) => boolean)
  | ((c: unknown, k?: string) => boolean)
  | ((...all: unknown[]) => boolean);
declare const loose: Loose;

describe('union-stage-arity', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
