// REFUSED CASES from test/htpipe-errors.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Type-level tests: the sentence an adapter reports for an HTPipe /
// finishPipe result with a problem. The adapters' argument constraint
// (HipAdapterGate) is then `{ hipthrusts_error: "hipthrusts: <sentence>" }`,
// so tsc's message for e.g. toExpressHandler(pipe) reads
//   Argument of type '…' is not assignable to parameter of type
//   '{ hipthrusts_error: "hipthrusts: <sentence>"; }'.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import type { FoldErr } from '../../src/pipe-state.js';
import { toExpressHandler } from '../../src/express.js';
// The sentence the adapters report for T, or 'ok'.
type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
// The sentence HTPipe reports at the call for these arguments, or 'ok'.
type CallMsg<Ts extends readonly unknown[]> =
  FoldErr<Ts> extends { hipthrusts_error: infer M } ? M : 'ok';
type User = { id: string };
const Sanitize = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Final = { finalAuthorize: () => true };
const Exec = { execute: () => 1 };
const Redact = { redactResponse: (x: number) => x };
const Tail = { ...Final, ...Exec, ...Redact };
// union-typed fragments, two members each (four: 16 combinations)
type U<N extends number> =
  | { preAuthorize: () => { [K in `a${N}`]: 1 } }
  | { preAuthorize: () => { [K in `b${N}`]: 1 } };
declare const u1: U<1>, u2: U<2>, u3: U<3>, u4: U<4>;
describe('a stage the lifecycle calls with arguments it does not declare', () => {
  it('a union whose members take optional or rest parameters is fine', () => {
    type Loose =
      | ((c: unknown) => boolean)
      | ((c: unknown, k?: string) => boolean)
      | ((...all: unknown[]) => boolean);
    const pipe = HTPipe(
      Sanitize,
      { preAuthorize: (() => true) as Loose }, // refused: union-fn
      Tail
    );
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>(); // refused: union-fn
  });
});
