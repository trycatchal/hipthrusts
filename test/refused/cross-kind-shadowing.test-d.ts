// REFUSED CASES from test/regression/cross-kind-shadowing.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A stage of a later kind (a loadResources after a preAuthorize, a
// finalAuthorize after either) returning a key an earlier kind provides:
// at run time the later value replaces the earlier one (right wins), so the
// stages after it read the later value. The types intersected the two, so
// a stage that read the earlier type compiled and ran with the later one.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
declare const flag: boolean;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const GivesUser = { preAuthorize: () => ({ principal: v<User>() }) };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const ReadsRole = {
  finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
};
const Anon = { loadResources: async () => ({ principal: 'anon' }) };
// a loader that may be undefined, read as either value
// prettier-ignore
toExpressHandler(HTPipe(San, GivesUser, { loadResources: flag ? Anon.loadResources : undefined }, { finalAuthorize: (c: { principal: User | string }) => !!c.principal }, Exec, Red)); // refused: maybe-stage
