// REFUSED CASES from test/regression/union-return-types.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Union-typed fragments whose members return different types.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ q: 's' }) };
const Pre = { preAuthorize: () => true };
const loadA = { loadResources: () => ({ doc: 1 }) };
const loadB = { loadResources: () => ({ other: 'x' }) };
const loadC = { loadResources: () => ({ doc: 1, other: 'x' }) };
// prettier-ignore
HTPipe(San, Pre, flag ? loadA : loadB, { // refused: union-fragment
  finalAuthorize: (c) => c.inputs.q === 's', // refused: union-fragment +follow-on
});
const roleA = { preAuthorize: () => ({ role: 'admin' as string }) };
const roleB = { preAuthorize: () => ({ role: 'user' as string }) };
