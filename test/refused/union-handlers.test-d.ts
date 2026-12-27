// REFUSED CASES from test/regression/union-handlers.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Union-typed handlers given to the adapters.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import {
  withDefaultImplementations,
  executeHipthrustable,
} from '../../src/core.js';
type User = { id: string };
declare const flag: boolean;
declare const flag2: boolean;
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const good = HTPipe(San, Pre, Tail);
const noPre = HTPipe(San, Tail);
const hwGood = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwNoPre = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwUnmet = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => true,
  finalAuthorize: (c: { principal: User }) => !!c.principal,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const hwAsync = {
  sanitizeInputs: () => ({}),
  preAuthorize: async () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
// union in finishPipe, valid: members differ in contributions, trailing reads only the common one
const a = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }),
});
const b = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
});
// prettier-ignore
toExpressHandler(
  finishPipe(flag ? a : b, { // refused: union-fragment +follow-on
    finalAuthorize: (c) => !!c.principal.id, // refused: union-fragment +follow-on
    execute: (c) => c.principal.id, // refused: union-fragment +follow-on
    redactResponse: (x) => x, // refused: union-fragment +follow-on
  })
);
// union in HTPipe inline: should pass
// prettier-ignore
toExpressHandler(
  HTPipe(flag ? a : b, { // refused: union-fragment
    finalAuthorize: (c) => !!c.principal.id, // refused: union-fragment +follow-on
    execute: (c) => c.principal.id, // refused: union-fragment +follow-on
    redactResponse: (x) => x, // refused: union-fragment +follow-on
  })
);
