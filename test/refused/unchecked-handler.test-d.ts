// Refused: a handler that can't be checked, because a fragment's type is
// `any` (or a check depends on a type parameter), given to an adapter, a
// handler factory or a core entry point. Refused since 0a763bf: no check
// can see what an `any` fragment brings, so the handler's checks would pass
// whatever it holds. HTPipe itself still accepts the fragment.
//
// The case below is valid code, as it was written when it was supported
// ("compiles, as on main: a fragment typed any is accepted"). The refusal
// rejects it with "this handler can't be checked: a fragment's type is any,
// or a check depends on a type parameter; give the fragment a type, or
// adapt the pipe where its types are concrete (a generic function can
// return the pipe instead)". The rewrite it suggests: give the fragment a
// type, or, knowing the check is skipped, cast the finished handler (`pipe
// as any`).
//
// Each line the refusal rejects ends with `// refused: unchecked-handler`.
// pnpm check:refused checks that each fails with that sentence and that
// nothing else fails. Reviving support should make the marked lines
// compile.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({}) };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
declare const anyFrag: any;

// From any-unknown-never-fragments before 0a763bf ("any fragment with
// nothing else (adapter takes any anyway)"; main compiled it)
toExpressHandler(HTPipe(San, anyFrag, Tail)); // refused: unchecked-handler

describe('refused: unchecked-handler', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(San).not.toBeAny();
  });
});
