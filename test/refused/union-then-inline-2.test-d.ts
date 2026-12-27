// REFUSED CASES from test/regression/union-then-inline-2.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Union-typed fragments followed by inline stages (more shapes).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
type User = { id: string };
const San = { sanitizeInputs: () => ({}) };
const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
const asUser = { preAuthorize: () => ({ role: 'user' as const }) };
// a union fragment, then an inline stage
// prettier-ignore
const h = HTPipe(San, flag ? asAdmin : asUser, { // refused: union-fragment
  finalAuthorize: (c) => c.role === 'admin', // refused: union-fragment +follow-on
  execute: () => 1,
  redactResponse: (x) => x, // refused: union-fragment +follow-on
});
// prettier-ignore
toExpressHandler(h); // refused: union-fragment
// two loaders
const loadA = { loadResources: () => ({ doc: { id: 'a' } as User }) };
const loadB = { loadResources: () => ({ doc: { id: 'b' } as User, extra: 1 }) };
const loadC = { loadResources: () => ({ other: 1 }) };
// prettier-ignore
HTPipe(San, { preAuthorize: () => true }, flag ? loadA : loadC, { // refused: union-fragment
  finalAuthorize: (c) => true, // refused: union-fragment +follow-on
  execute: (c) => 1, // refused: union-fragment +follow-on
  redactResponse: (x) => x, // refused: union-fragment +follow-on
});
// finishPipe equivalent
// prettier-ignore
toExpressHandler(
  finishPipe(HTPipe(San, flag ? asAdmin : asUser), { // refused: union-fragment
    finalAuthorize: (c) => c.role === 'admin', // refused: union-fragment +follow-on
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
