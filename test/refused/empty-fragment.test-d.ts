// REFUSED CASES: HTPipe arguments typed {} (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// An argument typed {} (or object) has no stages, but TypeScript types
// `flag ? fragment : {}` as {} when the fragment isn't an object literal,
// hiding the fragment's stages, so an argument typed {} is refused, with
// the maybe-stage refusal's rewrite: make the stages conditional, or
// choose between two whole pipes. Rewrite of an empty fragment: leave it
// out. (Moved here from htpipe-single-arg, htpipe-arguments,
// non-fragment-arguments, index, zero-param-stages, many-arguments,
// past-inline-limit, finish-pipe-as-htpipe and generic-pipe-then-adapt.)

import { expectTypeOf } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const Full = HTPipe(San, Pre, Tail);
// an empty fragment, a trailing one, an empty handler
// prettier-ignore
toExpressHandler(HTPipe(Full, {})); // refused: maybe-stage
// prettier-ignore
HTPipe({}, {}); // refused: maybe-stage
// prettier-ignore
HTPipe(San, {}, Pre); // refused: maybe-stage
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, Pre), {})); // refused: maybe-stage
// padding past the inline limit
const E = {};
// prettier-ignore
HTPipe(San, E, E, E, E, E, E, E, E, E, E, E, E, E, E, E, Pre, Tail); // refused: maybe-stage
// typed object
const asObject: object = {};
// prettier-ignore
HTPipe(San, asObject); // refused: maybe-stage
// a generic wrapper given {}
function build<T extends object>(frag: T) {
  return HTPipe(HTPipe(San, Pre, frag), Tail);
}
// prettier-ignore
expectTypeOf(toExpressHandler(build({}))).toBeFunction(); // refused: maybe-stage +follow-on
