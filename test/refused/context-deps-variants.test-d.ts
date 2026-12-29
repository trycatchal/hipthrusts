// REFUSED CASES from test/regression/context-deps-variants.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Context needs a stage declares, against what the stages before it provide.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
type Doc = { ownerId: string };
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Red = { redactResponse: (x: number) => x };
declare const maybeDoc: () => { doc: Doc } | {};
// B3: preAuthorize returns {principal} | true ; finalAuthorize reads principal -> true contributes nothing
declare const pt: () => { principal: User } | true;
// B4: overloaded execute hides need via last overload
declare const ovx: { (c: { principal: User }): number; (): number };
// B5: generic execute
declare const gx: <T extends { principal: User }>(c: T) => number;
// B6: stage function intersection
declare const ix: ((c: { principal: User }) => number) &
  ((c: { doc: Doc }) => number);
// B7: union of functions, one any
declare const ux: ((c: any) => number) | ((c: { principal: User }) => number);
// B8: rest params
declare const rx: (...a: [{ principal: User }]) => number;
// B15: union of ctx needs (stage takes {a}|{b})
// compiles: a known gap, as on main: the context matches neither member of the declared union
// prettier-ignore
toExpressHandler(
  HTPipe( // refused: ctx-union
    San,
    Pre,
    Fin,
    { execute: (c: { principal: User } | { doc: Doc }) => 1 }, // refused: ctx-union
    Red
  )
);
