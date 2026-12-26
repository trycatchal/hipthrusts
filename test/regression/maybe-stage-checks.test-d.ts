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
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, optTwo, Pre, Fin, Rest));
const condTwo = { finalAuthorize: flag ? two : undefined };
// main: an error too (TS2322)
// @ts-expect-error - finalAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, condTwo, Fin, Rest));
declare const optLoad: {
  loadResources?: (c: unknown, db: string) => { doc: number };
};
// main: an error too (TS2345)
// @ts-expect-error - loadResources requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, optLoad, Fin, Rest));
const partialTwo: Partial<{ preAuthorize: Two }> = {};
// main: an error too (TS2345)
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, partialTwo, Pre, Fin, Rest));
declare const optFin: { finalAuthorize?: Two };
// after the definite stage of the same kind
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, Fin, optFin, Rest));
const good = HTPipe(San, Pre, Fin, Rest);
// after a complete pipe
// main: an error too (TS2769)
// @ts-expect-error - finalAuthorize requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(good, optFin));
declare const red3: (
  u: { ok: boolean },
  c: unknown,
  extra: string
) => { ok: boolean };
const condRed = { redactResponse: flag ? red3 : undefined };
// main: an error too (TS2322)
// @ts-expect-error - redactResponse requires more than two arguments, but the lifecycle calls it with two
toExpressHandler(HTPipe(San, Pre, Fin, Rest, condRed));
declare const exec2: (c: unknown, db: string) => { ok: boolean };
const condExec = { execute: flag ? exec2 : undefined };
// main: an error too (TS2322)
// @ts-expect-error - execute requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, Fin, condExec, Rest));
declare const etag2: (c: unknown, x: string) => string;
const condEtag = { etag: flag ? etag2 : undefined };
// main: an error too (TS2353, no etag in an HTPipe fragment)
// @ts-expect-error - etag requires more than one argument, but the lifecycle calls it with one
toExpressHandler(HTPipe(San, Pre, Fin, Rest, condEtag));
const condPre = { preAuthorize: flag ? two : undefined };
// main: an error too (TS2322)
// @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
const core = withDefaultImplementations(HTPipe(San, condPre, Pre, Fin, Rest));
void executeHipthrustable(core, {});

// what it reads, beside a definite stage of the same kind
declare const optNeeds: {
  finalAuthorize?: (c: { principal?: User }) => boolean;
};
// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, Pre, optNeeds, Fin, Rest));
declare const maybeFn: ((c: { principal?: User }) => boolean) | undefined;
// main: compiles
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
toExpressHandler(HTPipe(San, Pre, { finalAuthorize: maybeFn }, Fin, Rest));
// an async preAuthorize
declare const optAsync: { preAuthorize?: () => Promise<boolean> };
// main: compiles
// @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
toExpressHandler(HTPipe(San, optAsync, Pre, Fin, Rest));
// its context parameter
declare const optCtx: { loadResources?: (n: number) => {} };
// main: compiles
// @ts-expect-error - loadResources's context parameter is not typed as an object, but the lifecycle always calls loadResources with the context object
toExpressHandler(HTPipe(San, Pre, optCtx, Fin, Rest));
// a chained stage's input
declare const optSan: {
  sanitizeInputs?: (u: { b: string }) => { b: string };
};
// main: compiles
// @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
toExpressHandler(HTPipe(San, optSan, Pre, Fin, Rest));
declare const optRed: { redactResponse?: (u: { nope: string }) => {} };
// main: compiles
// @ts-expect-error - redactResponse reads unsafe.nope, but the redactResponse before it returns no such key
toExpressHandler(HTPipe(San, Pre, Fin, Rest, optRed));
// the first redactor may be undefined: the next one may get its output,
// or the execute output
declare const optRedFirst: { redactResponse?: (u: { ok: boolean }) => {} };
const NeedsTitle = { redactResponse: (u: { title: string }) => u };
const Exec = { execute: () => ({ ok: true }) };
// main: an error too (TS2345)
// @ts-expect-error - redactResponse reads unsafe.title, but the redactResponse before it may be undefined, so redactResponse gets its output or the output before it, and one of them has no such key
toExpressHandler(HTPipe(San, Pre, Fin, Exec, optRedFirst, NeedsTitle));

// still not counted as present, nor as providing anything
declare const optOnlyPre: { preAuthorize?: () => true };
// main: an error too (TS2345)
// @ts-expect-error - the handler's preAuthorize stage may be undefined (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)
toExpressHandler(HTPipe(San, optOnlyPre, Fin, Rest));
declare const optGives: { loadResources?: () => { principal: User } };
const ReadsPrincipal = {
  finalAuthorize: (c: { principal: User }) => c.principal.role === 'admin',
};
// main: an error too (TS2345)
// @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it (loadResources may be undefined, so it isn't counted as a stage)
toExpressHandler(HTPipe(San, Pre, optGives, ReadsPrincipal, Rest));

// controls: the same shapes, valid
declare const optOk: {
  preAuthorize?: (c: { inputs: { id: string } }) => boolean;
};
toExpressHandler(HTPipe(San, Pre, optOk, Fin, Rest));
toExpressHandler(
  HTPipe(San, Pre, Fin, Rest, {
    redactResponse: flag ? (u: { ok: boolean }) => u : undefined,
  })
);
toExpressHandler(finishPipe(HTPipe(San, Pre, optOk, Fin), Rest));

describe('maybe-stage-checks', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
