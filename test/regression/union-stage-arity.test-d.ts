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
// @ts-expect-error - a member of preAuthorize's union type requires more than one argument, but the lifecycle calls preAuthorize with one
const inline = HTPipe(San, { preAuthorize: check }, Tail);
// main: an error too (TS2345)
// @ts-expect-error - a member of preAuthorize's union type requires more than one argument, but the lifecycle calls preAuthorize with one
toExpressHandler(inline);
type Exec =
  | (() => { x: number })
  | ((c: unknown, db: { q(): number }) => { x: number });
declare const exec: Exec;
const good = HTPipe(San, { preAuthorize: () => true }, Tail);
// main: an error too (TS2322)
// @ts-expect-error - a member of execute's union type requires more than one argument, but the lifecycle calls execute with one
HTPipe(San, { preAuthorize: () => true }, { ...Tail, execute: exec });
// main: an error too (TS2322)
// @ts-expect-error - a member of preAuthorize's union type requires more than one argument, but the lifecycle calls preAuthorize with one
toExpressHandler({ ...good, preAuthorize: check });
type Red =
  | ((u: { x: number }) => { x: number })
  | ((u: { x: number }, c: unknown, k: string) => { x: number });
declare const red: Red;
// main: an error too (TS2322)
// @ts-expect-error - a member of redactResponse's union type requires more than two arguments, but the lifecycle calls redactResponse with two
HTPipe(San, { preAuthorize: () => true }, { ...Tail, redactResponse: red });
// (finishPipe's trailing handler: HTPipe's sentence, at the handler;
// main: tsc's own message, at the stage)
// main: an error too (TS2322)
// @ts-expect-error - a member of finalAuthorize's union type requires more than one argument, but the lifecycle calls finalAuthorize with one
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
toExpressHandler(HTPipe(San, { preAuthorize: loose }, Tail));
toExpressHandler({ ...good, preAuthorize: loose });

describe('union-stage-arity', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
