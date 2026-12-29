// REFUSED CASES from test/regression/union-then-inline.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A union-typed fragment followed by an inline stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({}) };
const a = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }),
});
const b = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
});
const c = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'c' } }) });
const d = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'c' } }),
  finalAuthorize: () => ({ z: 1 }),
});
// prettier-ignore
HTPipeWithInfer(flag ? a : b, { finalAuthorize: (ctx) => !!ctx.principal.id }); // refused: union-fragment +follow-on
// prettier-ignore
HTPipeWithInfer(flag ? c : d, { execute: (ctx) => ctx.principal.id }); // refused: union-fragment +follow-on
// prettier-ignore
HTPipeWithInfer( // refused: union-fragment
  flag ? a : b,
  { execute: () => 1 },
  { execute: (ctx) => ctx.principal.id } // refused: union-fragment +follow-on
);
const ab = flag ? a : b;
// prettier-ignore
HTPipe(ab, { // refused: union-fragment
  finalAuthorize: (ctx: { principal: { id: string } }) => !!ctx.principal.id,
});
