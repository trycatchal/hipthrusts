// REFUSED CASES from test/regression/assign-override-checks.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A stage replaced on a pipe result by Object.assign (or typed as the
// pipe's type intersected with a new stage) is checked like a spread
// override: its context, its arity, an async preAuthorize, and a value that
// isn't a function. Object.assign types such a stage as the pipe's stage
// AND the new value, which reads as both; the checks read the new value.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import { toHonoHandler } from '../../src/hono.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true, internalNote: 'staff only' }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
const good = HTPipe(San, Pre, Fin, Exec, Red);
const red = (
  u: { ok: boolean; internalNote: string },
  c: { principal?: User }
) => (c.principal?.role === 'guest' ? { ok: u.ok } : u);
const deny = (c: { principal?: User }) => c.principal?.role !== 'banned';
// on a finishPipe result, through another adapter, as an intersection
// type, piped again, spread
const fin = finishPipe(HTPipe(San, Pre, Fin), {
  execute: () => ({ ok: true }),
  redactResponse: (u) => ({ ok: u.ok }),
});
// over an etag
const withTag = HTPipe(San, Pre, Fin, Exec, Red, { etag: () => 'v1' });
const tagByUser = (c: { principal?: User }) => c.principal?.id ?? null;
// a stage value typed any is accepted, as elsewhere
toExpressHandler(Object.assign({}, good, { preAuthorize: v<any>() })); // refused: plain-config-at-adapter
