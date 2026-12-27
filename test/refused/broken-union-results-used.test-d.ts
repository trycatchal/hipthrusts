// REFUSED CASES from test/regression/broken-union-results-used.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Pipes broken by a union member, finished, overridden and re-piped.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const SanNeedsS = { sanitizeInputs: (u: { s: string }) => u };
const SanNeedsT = { sanitizeInputs: (u: { t: string }) => u };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
// prettier-ignore
const brokenA = HTPipe(San, flag ? SanNeedsS : SanNeedsT, Rest); // refused: union-fragment
// compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
// prettier-ignore
const brokenH = HTPipe(San, flag ? SanNeedsS : SanNeedsT, { // refused: union-fragment
  preAuthorize: () => true,
});
// CHANGELOG example: union members returning different types
const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
const asMember = { preAuthorize: () => ({ role: 'member' as const }) };
// prettier-ignore
const u = HTPipe(San, flag ? asAdmin : asMember, { // refused: union-fragment
  finalAuthorize: (c) => c.role === 'admin', // refused: union-fragment +follow-on
  execute: () => 1,
  redactResponse: (x) => x, // refused: union-fragment +follow-on
});
// prettier-ignore
toExpressHandler(u); // refused: union-fragment
// possibly-undefined argument
declare const maybe: { preAuthorize: () => boolean } | undefined;
