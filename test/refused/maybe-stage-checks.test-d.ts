// REFUSED CASES from test/regression/maybe-stage-checks.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A stage typed as a function or undefined (an optional property, `F |
// undefined`, a Partial<…>, `flag ? f : undefined`) isn't counted as a stage
// for whether a required stage is present, but it runs whenever it is set,
// so every check on the stage itself applies to it: its arity, its context
// parameter, what it reads, a chained stage's input and an async
// preAuthorize. Before, none of them did.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
type User = { id: string; role: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Rest = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
type Two = (c: unknown, role: string) => boolean;
declare const flag: boolean;
declare const two: Two;
// arity
declare const optTwo: { preAuthorize?: Two };
const condTwo = { finalAuthorize: flag ? two : undefined };
declare const optLoad: {
  loadResources?: (c: unknown, db: string) => { doc: number };
};
const partialTwo: Partial<{ preAuthorize: Two }> = {};
declare const optFin: { finalAuthorize?: Two };
const good = HTPipe(San, Pre, Fin, Rest);
declare const red3: (
  u: { ok: boolean },
  c: unknown,
  extra: string
) => { ok: boolean };
const condRed = { redactResponse: flag ? red3 : undefined };
declare const exec2: (c: unknown, db: string) => { ok: boolean };
const condExec = { execute: flag ? exec2 : undefined };
declare const etag2: (c: unknown, x: string) => string;
const condEtag = { etag: flag ? etag2 : undefined };
const condPre = { preAuthorize: flag ? two : undefined };
// main: an error too (TS2322)
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
const core = withDefaultImplementations(HTPipe(San, condPre, Pre, Fin, Rest));
// what it reads, beside a definite stage of the same kind
declare const optNeeds: {
  finalAuthorize?: (c: { principal?: User }) => boolean;
};
declare const maybeFn: ((c: { principal?: User }) => boolean) | undefined;
// an async preAuthorize
declare const optAsync: { preAuthorize?: () => Promise<boolean> };
// its context parameter
declare const optCtx: { loadResources?: (n: number) => {} };
// a chained stage's input
declare const optSan: {
  sanitizeInputs?: (u: { b: string }) => { b: string };
};
declare const optRed: { redactResponse?: (u: { nope: string }) => {} };
// the first redactor may be undefined: the next one may get its output,
// or the execute output
declare const optRedFirst: { redactResponse?: (u: { ok: boolean }) => {} };
const NeedsTitle = { redactResponse: (u: { title: string }) => u };
const Exec = { execute: () => ({ ok: true }) };
// still not counted as present, nor as providing anything
declare const optOnlyPre: { preAuthorize?: () => true };
declare const optGives: { loadResources?: () => { principal: User } };
const ReadsPrincipal = {
  finalAuthorize: (c: { principal: User }) => c.principal.role === 'admin',
};
// controls: the same shapes, valid
declare const optOk: {
  preAuthorize?: (c: { inputs: { id: string } }) => boolean;
};
// prettier-ignore
toExpressHandler(HTPipe(San, Pre, optOk, Fin, Rest)); // refused: maybe-stage
// prettier-ignore
toExpressHandler(
  HTPipe(San, Pre, Fin, Rest, { // refused: maybe-stage
    redactResponse: flag ? (u: { ok: boolean }) => u : undefined,
  })
);
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(San, Pre, optOk, Fin), Rest)); // refused: maybe-stage
