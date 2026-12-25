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
// main: an error too (TS2769: 1.x has no etag in an HTPipe fragment)
// @ts-expect-error - etag returns number, but an etag stage must return a string, a { value, weak } object, null or undefined
toExpressHandler(HTPipe(good, { etag: () => 5, responseMeta: {} }));
const etagNumber = { etag: () => 5, finalAuthorize: () => true };
// main: compiles
// @ts-expect-error - etag returns number, but an etag stage must return a string, a { value, weak } object, null or undefined
toExpressHandler(HTPipe(San, Pre, etagNumber, Rest));
declare const sometimes: { etag: () => string | number };
// main: an error too (TS2559, the same reason)
// @ts-expect-error - etag returns number, but an etag stage must return a string, a { value, weak } object, null or undefined
toExpressHandler(HTPipe(San, Pre, Fin, sometimes, Rest));
const etagReads = {
  etag: (c: { principal: User }) => c.principal.id,
  finalAuthorize: () => true,
};
// main: compiles
// @ts-expect-error - etag reads ctx.principal, but no stage that runs before etag provides it
toExpressHandler(HTPipe(San, Pre, etagReads, Rest));
// main: compiles
// @ts-expect-error - etag's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
toExpressHandler({ ...good, etag: 'abc' });
declare const neverEtag: never;
// main: compiles
// @ts-expect-error - etag is typed never, so it is not a stage function
toExpressHandler({ ...good, etag: neverEtag });
// controls: what the stages before it provide, a { value, weak } object,
// null, async, and an etag typed any (1.x rejects the HTPipe ones: no etag
// in an HTPipe fragment)
const Gives = { finalAuthorize: () => ({ principal: { id: 'u' } }) };
toExpressHandler(HTPipe(San, Pre, Gives, etagReads, Rest));
toExpressHandler(
  HTPipe(good, { etag: async () => ({ value: 'v', weak: true }) })
);
toExpressHandler(HTPipe(good, { etag: () => null }));
declare const anyEtag: any;
toExpressHandler({ ...good, etag: anyEtag });

// a union-typed stage with a member whose context parameter isn't an object
declare const either: {
  preAuthorize: ((n: number) => boolean) | ((c: { inputs: {} }) => boolean);
};
// main: compiles
// @ts-expect-error - a member of preAuthorize's union type takes a context parameter not typed as an object, but the lifecycle always calls preAuthorize with the context object
toExpressHandler(HTPipe(San, either, Pre, Fin, Rest));
declare const eitherNever: {
  execute: ((n: never) => { ok: boolean }) | ((c: {}) => { ok: boolean });
};
// main: an error too (TS2345)
// @ts-expect-error - a member of execute's union type takes a context parameter typed never, but the lifecycle always calls execute with the context object
toExpressHandler(HTPipe(San, Pre, Fin, Rest, eitherNever));

describe('etag-and-union-context-checks', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
