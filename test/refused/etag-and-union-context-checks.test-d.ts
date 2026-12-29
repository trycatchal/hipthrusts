// REFUSED CASES from test/regression/etag-and-union-context-checks.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// An etag stage is checked as the other stages are: its arity, its context
// parameter, what it reads (with the context execute gets), what it returns,
// and a value that isn't a function. And a stage typed as a union of
// functions has each member's context parameter checked (their
// intersection, the context the stage needs, can be an object when one of
// them isn't).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Rest = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const good = HTPipe(San, Pre, Fin, Rest);
const etagNumber = { etag: () => 5, finalAuthorize: () => true };
declare const sometimes: { etag: () => string | number };
const etagReads = {
  etag: (c: { principal: User }) => c.principal.id,
  finalAuthorize: () => true,
};
declare const neverEtag: never;
// controls: what the stages before it provide, a { value, weak } object,
// null, async, and an etag typed any (1.x rejects the HTPipe ones: no etag
// in an HTPipe fragment)
const Gives = { finalAuthorize: () => ({ principal: { id: 'u' } }) };
declare const anyEtag: any;
toExpressHandler({ ...good, etag: anyEtag }); // refused: plain-config-at-adapter
// a union-typed stage with a member whose context parameter isn't an object
declare const either: {
  preAuthorize: ((n: number) => boolean) | ((c: { inputs: {} }) => boolean);
};
declare const eitherNever: {
  execute: ((n: never) => { ok: boolean }) | ((c: {}) => { ok: boolean });
};
