// REFUSED CASES from test/regression/index-signature-declared-stage.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A fragment typed with an index signature (`Record<string, F>`, `{ [k:
// string]: F; preAuthorize?: G }`, `Record<string, F> & { preAuthorize?:
// G }`) is refused: it may hold a function under any stage key, which the
// lifecycle calls but the types can't see (a stage key only the index
// signature declares was a known gap). Before, a stage declared next to the
// index signature was checked as declared, and one only the index
// signature covered wasn't read as a stage at all. The fix is to declare
// the keys the fragment has.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; role: string };
declare function v<T>(): T;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => ({ ok: u.ok }) };
type AnyFn = (...a: any[]) => any;
type Two = (c: unknown, role: string) => boolean;
// compiles: the rewrite the sentence asks for (the keys declared)
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ preAuthorize?: () => boolean }>(), Fin, Exec, Red)); // refused: maybe-stage
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, v<{ finalAuthorize?: (c: { inputs: { id: string } }) => boolean }>(), Fin, Exec, Red)); // refused: maybe-stage
