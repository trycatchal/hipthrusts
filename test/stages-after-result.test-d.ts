// A stagesAfter result holds only the stages written after its pipe (it
// returns its `stages` argument as it is). Used on its own as a handler,
// the pipe's stages would not run: a gate before it would be skipped. It is
// refused there, and as HTPipe's first argument; composed after its pipe,
// it is a fragment like any other. stagesAfter's first argument must be a
// pipe or fragment. Each sentence is checked as the type that reports it.
import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  PreAuthorize,
  stagesAfter,
} from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import type { AfterFront, AfterFrontThis, FoldErr } from '../src/pipe-state.js';
import { toExpressHandler } from '../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
type CallMsg<Ts extends readonly unknown[]> =
  FoldErr<Ts> extends { hipthrusts_error: infer M } ? M : 'ok';
type ErrOf<T> = T extends { hipthrusts_error: infer M } ? M : 'ok';

declare const purgeEnabled: boolean;
const WhenPurgeEnabled = PreAuthorize(() => purgeEnabled);
const Purge = stagesAfter(WhenPurgeEnabled, {
  sanitizeInputs: (u: { query: { days?: string } }) => ({
    days: Number(u.query.days ?? 30),
  }),
  preAuthorize: (c) => c.inputs.days > 0,
  finalAuthorize: () => true,
  execute: (c) => ({ purgedOlderThan: c.inputs.days }),
  redactResponse: (u) => u,
});
type HandlerMsg =
  'hipthrusts: this handler is a stagesAfter result, or spreads one, which holds only the stages written after its pipe; compose it after its pipe with HTPipe, not by spreading it into an object: HTPipe(pipe, stagesAfter(pipe, { … }))';
type FirstArgMsg =
  'hipthrusts: argument 1 is a stagesAfter result, which holds only the stages written after its pipe, so nothing would run before them here; put the pipe first: HTPipe(pipe, stagesAfter(pipe, { … }))';

describe('a stagesAfter result on its own', () => {
  it('is refused as a handler (the gate before it would not run)', () => {
    expectTypeOf<Msg<typeof Purge>>().toEqualTypeOf<HandlerMsg>();
    // @ts-expect-error - this handler is a stagesAfter result, …
    toExpressHandler(Purge);
    const spread = { ...Purge };
    expectTypeOf<Msg<typeof spread>>().toEqualTypeOf<HandlerMsg>();
    // spread after its pipe by hand (it said the handler holds none of
    // the pipe's stages; it does, but the types can't tell which pipe the
    // stages were typed after)
    const byHand = { ...WhenPurgeEnabled, ...Purge };
    expectTypeOf<Msg<typeof byHand>>().toEqualTypeOf<HandlerMsg>();
  });

  it("is refused as HTPipe's first argument", () => {
    expectTypeOf<CallMsg<[typeof Purge]>>().toEqualTypeOf<FirstArgMsg>();
    expectTypeOf<
      CallMsg<[typeof Purge, typeof WhenPurgeEnabled]>
    >().toEqualTypeOf<FirstArgMsg>();
    // @ts-expect-error - argument 1 is a stagesAfter result, …
    HTPipe(Purge);
    // @ts-expect-error - argument 1 is a stagesAfter result, …
    HTPipeWithInfer(Purge, { finalAuthorize: () => true });
    // (finishPipe's pipe: the result reports it)
    const finished = finishPipe(Purge, { finalAuthorize: () => true });
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<'hipthrusts: argument 1 is a stagesAfter result, which holds only the stages written after its pipe, so nothing would run before them here; put the pipe first: HTPipe(pipe, stagesAfter(pipe, { … }))'>();
  });

  it('composed after its pipe, is a fragment like any other', () => {
    const pipe = HTPipe(WhenPurgeEnabled, Purge);
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
    toExpressHandler(HTPipeWithInfer(WhenPurgeEnabled, Purge));
    toExpressHandler(finishPipe(WhenPurgeEnabled, Purge));
    // (the result is not marked: it holds the pipe's stages)
    toExpressHandler(HTPipe(HTPipe(WhenPurgeEnabled, Purge)));
  });
});

describe("stagesAfter's first argument", () => {
  it('must be a pipe or fragment', () => {
    expectTypeOf<
      ErrOf<AfterFront<5>>
    >().toEqualTypeOf<"hipthrusts: stagesAfter's first argument is 5, not a pipe or fragment (an object of stages); pass the pipe the stages run after">();
    expectTypeOf<
      ErrOf<AfterFront<() => boolean>>
    >().toEqualTypeOf<"hipthrusts: stagesAfter's first argument is a function, not a pipe or fragment (an object of stages); pass the pipe the stages run after">();
    expectTypeOf<
      ErrOf<AfterFrontThis<undefined>>
    >().toEqualTypeOf<"hipthrusts: stagesAfter's first argument is undefined, not a pipe or fragment (an object of stages); pass the pipe the stages run after">();
    expectTypeOf<
      ErrOf<AfterFrontThis<typeof WhenPurgeEnabled | undefined>>
    >().toEqualTypeOf<"hipthrusts: stagesAfter's first argument may be undefined; hipthrusts doesn't type stages after a pipe that may be missing: pass the pipe the stages run after">();
    // @ts-expect-error - stagesAfter's first argument is 5, …
    stagesAfter(5, { finalAuthorize: () => true });
    // @ts-expect-error - stagesAfter's first argument is undefined, …
    stagesAfter(undefined, { finalAuthorize: () => true });
  });

  it('is not a stagesAfter result (its pipe would be missing)', () => {
    expectTypeOf<
      ErrOf<AfterFront<typeof Purge>>
    >().toEqualTypeOf<"hipthrusts: stagesAfter's first argument is a stagesAfter result, which holds only the stages written after its own pipe; pass the whole pipe they make: stagesAfter(HTPipe(pipe, stages), { … })">();
    // @ts-expect-error - stagesAfter's first argument is a stagesAfter result, …
    stagesAfter(Purge, { finalAuthorize: () => true });
    stagesAfter(HTPipe(WhenPurgeEnabled, Purge), {
      finalAuthorize: () => true,
    });
  });

  it('accepts a pipe, a plain fragment, and {}', () => {
    expectTypeOf<
      ErrOf<AfterFront<typeof WhenPurgeEnabled>>
    >().toEqualTypeOf<'ok'>();
    expectTypeOf<ErrOf<AfterFront<{}>>>().toEqualTypeOf<'ok'>();
    stagesAfter({}, { finalAuthorize: () => true });
  });
});
