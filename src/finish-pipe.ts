// finishPipe: compose a shared partial pipeline (auth, sanitization, loaders)
// with ONE endpoint-specific trailing handler — the dominant authoring shape —
// such that the trailing handler's stage callbacks get their context parameter
// types INFERRED from the pipe. (HTPipeWithInfer infers inline stages too,
// up to 16 arguments; HTPipe infers none. finishPipe also checks the
// context a PRE-BUILT trailing stage declares, and names the stage when the
// pipe doesn't provide it.)
// finishPipe computes the pipe's accumulated context from the pipe's TYPE,
// so trailing stages need zero annotations and consuming a phantom context
// key is a compile error.
//
// Limitations (by design):
// - The trailing handler may only declare preAuthorize / loadResources /
//   finalAuthorize / etag / execute / redactResponse / responseMeta.
//   Extraction and sanitization stages describe the pipeline's input surface
//   — author them in the pipe (excess-property checking rejects them here).
// - Runtime is literally HTPipe(pipe, handler): pipe stages run first, the
//   handler's stages run after, contributions merge exactly as HTPipe merges
//   them.
// - The composed type keeps the PIPE's stage input requirements visible, so
//   pipe-internal requirements (e.g. findScoped's `queryScope`) still surface
//   through the adapters.
import { HTPipe } from './index.js';
import { ResponseMeta } from './http-adapter.js';
import { ReturnsPromiseLike } from './types.js';
import { assertFragment } from './stage-results.js';
import type {
  AnyState,
  Uninferred,
  UnknownKeysOf,
  CallErr,
  ChainIns,
  CallThis,
  CExecAtRaw,
  CFinalAtRaw,
  CLoadAtRaw,
  CPreAtRaw,
  CResult,
  CUnsafeAtRaw,
  HandlerRefused,
  HipError,
  HipFinishPipeError,
  HipTrailingDepNotMet,
  Init,
  MetaCtxAt,
  PreAuthorizeAsyncMsg,
  RedactSlot,
  ResultOf,
  ShadowMsg,
  Slot,
  StateOf,
  Step,
  Tpl,
} from './pipe-state.js';

// finishPipe(pipe, handler) is HTPipe(pipe, handler) for a trailing handler,
// with its stages' contexts typed from the pipe: the handler is folded onto
// the pipe's state and checked by HTPipe's own checks (at the call, and at
// the adapter's gate), with the same sentences. On top of HTPipe's typing:
// - the handler may only declare preAuthorize / loadResources /
//   finalAuthorize / etag / execute / redactResponse / responseMeta, and
//   excess-property checking rejects anything else (extraction and
//   sanitization stages describe the pipeline's input surface: author them
//   in the pipe);
// - a functional responseMeta is contextually typed with the final context
//   (FinishedContext), and must return a ResponseMeta;
// - an async trailing preAuthorize, or a trailing stage contributing a
//   reserved key, is reported at the finishPipe call.
// Runtime is literally HTPipe(pipe, handler).

// The state of a pipe value (its phantom when it is an HTPipe / finishPipe
// result, else the state of the plain object; for a pipe typed `any`,
// HTPipe's state for an `any` argument, which the adapters reject).
type SOf<TPipe> = 0 extends 1 & TPipe ? AnyState : StateOf<TPipe>;

// ---- the final context ------------------------------------------------------
// (MetaCtxAt: what a functional responseMeta gets; see pipe-state.ts)
type FinishedAt<S, P, L, F, E, R, G> = MetaCtxAt<
  S,
  never,
  never,
  P,
  L,
  F,
  E,
  R,
  G
>;

// ---- the trailing handler's template ----------------------------------------
// HTPipe's template (Tpl) for the stages a trailing handler may declare, with
// the etag's and the redactor's returns inferred too (G, R: the final
// context reads them), and a responseMeta slot. Its context parameters (CP
// … CT) are each their own type parameter, defaulting to HTPipe's context
// at that point: a stage annotated `(ctx: any) =>` infers `any` into its
// own one only, never into a later stage's.
interface FinishTpl<P, L, F, G, E, R, CP, CL, CF, CT, CE, CR, CU, FC> {
  preAuthorize?: Slot<CP, P>;
  loadResources?: Slot<CL, L>;
  finalAuthorize?: Slot<CF, F>;
  etag?: Slot<CT, G>;
  execute?: Slot<CE, E>;
  redactResponse?: RedactSlot<CU, CR, R>;
  // (NoInfer: an annotated responseMeta's context is checked against the
  // final context, and infers nothing into the stages' returns. What it
  // is or returns is checked by the handler's sentence, RespMetaValMsg:
  // any object, or any return, here.)
  responseMeta?: { [key: string]: unknown } | ((ctx: NoInfer<FC>) => unknown);
}
// The handler's type, for HTPipe's state: inferred from this conditional's
// true branch (a naked type parameter, so a union-typed handler is inferred
// as the whole union, as HTPipe infers it), while the parameter the handler
// is checked against is only the template and UnknownKeysOf: excess-property
// checking still applies to it for a stage a trailing handler can't have
// (TS2353 names it).
type Inferred<T> = [T] extends [never] ? T : unknown;
// (UnknownKeysOf: the handler's keys that are neither a stage nor
// responseMeta, so that a misspelt one is reported by HandlerErr's sentence
// rather than by tsc's excess-property check; see pipe-state.ts.)

// ---- problems reported at the finishPipe call -------------------------------
// An async trailing preAuthorize, or a trailing contribution shadowing a
// reserved key (such as `defer`), is reported at the handler argument, as
// HTPipe's CallErr reports the handler's own problems (and, when the
// handler has inline stages, the adapter then says the call failed; else
// finishPipe returns HipFinishPipeError and the adapter repeats the
// sentence).
type TrailingProblem<P, L, F> =
  ReturnsPromiseLike<P> extends true
    ? PreAuthorizeAsyncMsg<'a preAuthorize stage'>
    : [ShadowMsg<'preAuthorize', Awaited<P>>] extends [never]
      ? [ShadowMsg<'loadResources', Awaited<L>>] extends [never]
        ? ShadowMsg<'finalAuthorize', Awaited<F>>
        : ShadowMsg<'loadResources', Awaited<L>>
      : ShadowMsg<'preAuthorize', Awaited<P>>;
// (A handler HTPipe refuses gets the refusal instead: its trailing problems
// come from the shape refused, such as a member of a union of functions.)
type Trailing<S2, T2, P, L, F> = [
  HandlerRefused<S2, T2, [never, never, P, L, F]>,
] extends [never]
  ? TrailingProblem<P, L, F>
  : never;
type HandlerErr<S2, T2, P, L, F> = [Trailing<S2, T2, P, L, F>] extends [never]
  ? CallErr<S2, T2, 2, [never, never, P, L, F]>
  : HipError<Trailing<S2, T2, P, L, F>>;

// The handler's type parameter's default. It has no inference only when the
// call failed (tsc then types the call again without its context-sensitive
// arguments, such as a handler with an inline stage): the result is then
// this error, which the adapter reports with the sentence below, instead
// of a pipe without the handler, which it would report as missing stages.
interface NotInferred {
  readonly '~finishPipeNotInferred': true;
}
type FailedCallMsg =
  "this finishPipe call has a type error (reported at the call), so its handler can't be checked here";

// A responseMeta that is neither a ResponseMeta nor a function returning
// one (in some member of a union handler). It is reported at the call (the
// handler's sentence, or tsc's mismatch against the template); the result is then
// FailedCallMsg's error, not HTPipe's result with the bad responseMeta
// (which the adapter would reject again, in tsc's raw text).
type BadMeta<T> = T extends unknown
  ? 'responseMeta' extends keyof T
    ? [T['responseMeta' & keyof T]] extends [
        ResponseMeta | ((ctx: never) => ResponseMeta) | undefined,
      ]
      ? never
      : true
    : never
  : never;
// What finishPipe returns: HTPipe's result, or the error for a problem
// reported at the call. (A handler typed any gets HTPipe's result, which
// the adapter reports as unchecked: `any` also matches NotInferred.)
type FinishResult<S2, T2, P, L, F> = 0 extends 1 & T2
  ? CResult<S2, T2, 2, [never, never, P, L, F]>
  : [T2] extends [NotInferred]
    ? HipFinishPipeError<FailedCallMsg>
    : [BadMeta<T2>] extends [never]
      ? [Trailing<S2, T2, P, L, F>] extends [never]
        ? CResult<S2, T2, 2, [never, never, P, L, F]>
        : HipFinishPipeError<Trailing<S2, T2, P, L, F>>
      : HipFinishPipeError<FailedCallMsg>;

// HTPipe's 2-argument overload, with the trailing handler's template.
// (finishPipe was the inferring 2-argument form before HTPipeWithInfer and
// stagesAfter; it is kept, deprecated, so code written for it compiles as
// it did, with its own sentences: "this finishPipe call …".)
/**
 * Composes a pipe with a trailing handler whose stages' contexts are
 * inferred from the pipe; the same function as `HTPipe` at run time.
 *
 * @deprecated Use `HTPipeWithInfer(pipe, handler)`, which types the
 * handler's stages the same way, or `HTPipe(pipe, stagesAfter(pipe,
 * handler))`.
 */
// prettier-ignore
export function finishPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never, R1 = never, G1 = never,
  S1 = Init,
  CP1 = CPreAtRaw<S1, A1, Z1>, CL1 = CLoadAtRaw<S1, A1, Z1, P1>, CF1 = CFinalAtRaw<S1, A1, Z1, P1, L1>,
  CE1 = CExecAtRaw<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAtRaw<S1, E1>, CT1 = CE1,
  FC1 = MetaCtxAt<S1, A1, Z1, P1, L1, F1, E1, R1, G1>,
  T2 = NotInferred, P2 = never, L2 = never, F2 = never, G2 = never, E2 = never, R2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAtRaw<S2, never, never>, CL2 = CLoadAtRaw<S2, never, never, P2>, CF2 = CFinalAtRaw<S2, never, never, P2, L2>,
  CT2 = CExecAtRaw<S2, never, never, P2, L2, F2>, CE2 = CExecAtRaw<S2, never, never, P2, L2, F2>,
  CR2 = CExecAtRaw<S2, never, never, P2, L2, F2>, CU2 = CUnsafeAtRaw<S2, E2>,
>(
  this: CallThis<S2, T2, 2, [never, never, P2, L2, F2], [T1, T2]>,
  pipe: T1 & Tpl<A1, Z1, P1, L1, F1, E1, R1, G1, CP1, CL1, CF1, CE1, CR1, CU1, CT1, FC1, ChainIns<S1>>,
  handler: HandlerErr<S2, T2, P2, L2, F2> & Inferred<T2> & UnknownKeysOf<T2> &
    FinishTpl<P2, L2, F2, G2, E2, R2, CP2, CL2, CF2, CT2, CE2, CR2, CU2, FinishedAt<S2, P2, L2, F2, E2, R2, G2>>
): FinishResult<S2, T2, P2, L2, F2>;
export function finishPipe(pipe: object, handler: object): unknown {
  assertFragment(pipe, "finishPipe's pipe", true);
  assertFragment(handler, "finishPipe's handler");
  return (HTPipe as (...objs: any[]) => any)(pipe, handler);
}

// ---- exported helper types --------------------------------------------------
// The full accumulated context a pipe provides (through finalAuthorize), as
// HTPipe types the next stage's: for anyone computing pipe context types by
// hand.
export type PipeContext<TPipe> = CExecAtRaw<
  SOf<TPipe>,
  never,
  never,
  never,
  never,
  never
>;

// The final context a functional responseMeta of a trailing handler gets,
// for a pipe and the handler stages' returns (TETag: its etag's, or never).
export type FinishedContext<TPipe, TPre, TLoad, TFinal, TExec, TResp, TETag> =
  FinishedAt<SOf<TPipe>, TPre, TLoad, TFinal, TExec, TResp, TETag>;

export type FinishPipeResponseMeta<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TExec,
  TResp,
  TETag,
> =
  | ResponseMeta
  | ((
      ctx: NoInfer<
        FinishedContext<TPipe, TPre, TLoad, TFinal, TExec, TResp, TETag>
      >
    ) => ResponseMeta);

/**
 * @deprecated finishPipe infers its handler as HTPipe infers an argument;
 * this is the handler shape for the given stage returns, each stage's
 * context typed as finishPipe types it. The `TReq*` parameters are ignored.
 */
export interface FinishPipeHandler<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TExec,
  TResp,
  TETag = never,
  /* eslint-disable @typescript-eslint/no-unused-vars */
  TReqPre = unknown,
  TReqLoad = unknown,
  TReqFinal = unknown,
  TReqETag = unknown,
  TReqExec = unknown,
  TReqRedact = unknown,
  /* eslint-enable @typescript-eslint/no-unused-vars */
> {
  preAuthorize?: (context: CPreAtRaw<SOf<TPipe>, never, never>) => TPre;
  loadResources?: (
    context: CLoadAtRaw<SOf<TPipe>, never, never, TPre>
  ) => TLoad;
  finalAuthorize?: (
    context: CFinalAtRaw<SOf<TPipe>, never, never, TPre, TLoad>
  ) => TFinal;
  etag?: (
    context: CExecAtRaw<SOf<TPipe>, never, never, TPre, TLoad, TFinal>
  ) => TETag;
  execute?: (
    context: CExecAtRaw<SOf<TPipe>, never, never, TPre, TLoad, TFinal>
  ) => TExec;
  redactResponse?: (
    unsafe: CUnsafeAtRaw<SOf<TPipe>, TExec>,
    context: CExecAtRaw<SOf<TPipe>, never, never, TPre, TLoad, TFinal>
  ) => TResp;
  responseMeta?: FinishPipeResponseMeta<
    TPipe,
    TPre,
    TLoad,
    TFinal,
    TExec,
    TResp,
    TETag
  >;
}

// A handler whose stages return the given types (and read nothing).
type HandlerOf<TPre, TLoad, TFinal, TExec, TResp, TMeta, TETag> = ([
  TPre,
] extends [never]
  ? {}
  : { preAuthorize: () => TPre }) &
  ([TLoad] extends [never] ? {} : { loadResources: () => TLoad }) &
  ([TFinal] extends [never] ? {} : { finalAuthorize: () => TFinal }) &
  ([TETag] extends [never] ? {} : { etag: () => TETag }) &
  ([TExec] extends [never] ? {} : { execute: () => TExec }) &
  ([TResp] extends [never] ? {} : { redactResponse: (unsafe: any) => TResp }) &
  ([TMeta] extends [never] ? {} : { responseMeta: TMeta });
/**
 * @deprecated finishPipe returns what HTPipe(pipe, handler) returns; this is
 * that result for a handler whose stages return the given types.
 */
export type FinishedPipe<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TExec,
  TResp,
  TMeta,
  TETag = never,
> = ResultOf<
  Step<
    SOf<TPipe>,
    HandlerOf<TPre, TLoad, TFinal, TExec, TResp, TMeta, TETag>,
    2
  >
>;

/**
 * @deprecated finishPipe no longer returns it: a trailing stage whose
 * context the pipe doesn't provide is reported by the adapter's sentence,
 * as for any HTPipe result.
 */
export type { HipTrailingDepNotMet };
