// REFUSED CASES from test/htpipe-checks.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Type-level tests: what the adapters check about an HTPipe composition.
// Each rejected case matches what the lifecycle does at runtime: a stage
// sees only what the stages before it provided.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const Z = { preAuthorize: () => true };
const Head = { sanitizeInputs: () => ({}), preAuthorize: () => true };
const Tail = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const Rest = { execute: () => 1, redactResponse: (x: number) => x };
describe('a stage typed as a union of functions needs what every member needs', () => {
  // Each union has a zero-parameter member, which used to hide the other
  // member's requirement.
  const pre = (() => true) as
    | (() => boolean)
    | ((c: { missing: number }) => boolean);
  const load = (() => ({ a: 1 })) as
    | (() => { a: number })
    | ((c: { missing: number }) => { a: number });
  const final = (() => true) as
    | (() => boolean)
    | ((c: { missing: number }) => boolean);
  const exec = (() => 1) as
    | (() => number)
    | ((c: { missing: number }) => number);
  const redactIn = ((x: number) => x) as
    | (() => number)
    | ((x: string) => string);
  const redactCtx = ((x: number) => x) as
    | ((x: number) => number)
    | ((x: number, c: { missing: number }) => number);
  it('is fine when an earlier stage provides what every member needs', () => {
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(
        HTPipe( // refused: union-fn
          { preAuthorize: () => ({ missing: 1 }) },
          { preAuthorize: pre }, // refused: union-fn
          Tail
        )
      )
    ).toBeFunction();
  });
});
