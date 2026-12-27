// finishPipe: compose a shared partial pipeline (auth, sanitization, loaders)
// with ONE endpoint-specific trailing handler — the dominant authoring shape —
// such that the trailing handler's stage callbacks get their context parameter
// types INFERRED from the pipe. (HTPipe infers inline stages too, up to 16
// arguments; finishPipe also checks the context a PRE-BUILT trailing stage
// declares, and names the stage when the pipe doesn't provide it.)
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
import type {
  AnyState,
  Uninferred,
  UnknownKeys,
  CallErr,
  CallThis,
  CExecAt,
  CFinalAt,
  CLoadAt,
  CPreAt,
  CResult,
  CUnsafeAt,
  HandlerRefused,
  HipError,
  HipFinishPipeError,
  HipTrailingDepNotMet,
  Init,
  PipeExec,
  PipeRedacted,
  PreAuthorizeAsyncMsg,
  RedactSlot,
  ResultOf,
  ShadowMsg,
  Slot,
  SpreadContrib,
  St,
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
// What execute returned: the handler's execute (E), else the pipe's.
type ExecOutAt<S extends St, E> = [E] extends [never]
  ? PipeExec<S>
  : Awaited<E>;
// What the response is: the handler's redactor output (R) when it has one
// (HTPipe chains the pipe's redactor into it), else the pipe's.
type RespAt<S extends St, R> = [R] extends [never]
  ? [PipeRedacted<S>] extends [never]
    ? unknown
    : PipeRedacted<S>
  : R;
// (an etag that may be undefined, or one in some members of a union
// pipe's meta, may run too)
type HasETag<S extends St> = true extends MetaETag<S['meta']> ? true : false;
type MetaETag<M> = M extends unknown
  ? 'etag' extends keyof M
    ? [Exclude<M['etag' & keyof M], null | undefined>] extends [never]
      ? false
      : true
    : false
  : never;
// The final context the adapters hand to a functional responseMeta (and to
// afterResponse): everything execute saw, execute's output keys, and
// `response`. When an etag stage exists (G: the handler's etag returns), a
// 304 is possible: execute and redactResponse were skipped, so that branch
// has no execute keys and no `response`; narrow with `if (ctx.response)`
// (or `'response' in ctx`).
type FinishedAt<S, P, L, F, E, R, G> = S extends St
  ?
      | (CExecAt<S, never, never, P, L, F> &
          SpreadContrib<ExecOutAt<S, E>> & { response: RespAt<S, R> })
      | ([G] extends [never]
          ? HasETag<S> extends true
            ? CExecAt<S, never, never, P, L, F> & { response?: undefined }
            : never
          : CExecAt<S, never, never, P, L, F> & { response?: undefined })
  : never;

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
  // final context, and infers nothing into the stages' returns)
  responseMeta?: ResponseMeta | ((ctx: NoInfer<FC>) => ResponseMeta);
}
// The handler's type, for HTPipe's state: inferred from this conditional's
// true branch (a naked type parameter, so a union-typed handler is inferred
// as the whole union, as HTPipe infers it), while the parameter the handler
// is checked against is only the template and UnknownKeysOf: excess-property
// checking still applies to it for a stage a trailing handler can't have
// (TS2353 names it).
type Inferred<T> = [T] extends [never] ? T : unknown;
// The handler's keys that are neither a stage nor responseMeta, so that a
// misspelt one is reported by HandlerErr's sentence (as HTPipe reports it)
// rather than by tsc's excess-property check (TS2561, which names the
// whole template type).
// (Through infer: inferring the handler's type from a mapped type over its
// own keys would lose an empty handler's type.)
type UnknownKeysOf<T> =
  UnknownKeys<T> extends infer K extends PropertyKey
    ? { [P in K]?: unknown }
    : never;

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
// one (in some member of a union handler). It is reported at the property,
// where the handler is checked against the template; the result is then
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
// prettier-ignore
export function finishPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = NotInferred, P2 = never, L2 = never, F2 = never, G2 = never, E2 = never, R2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, never, never>, CL2 = CLoadAt<S2, never, never, P2>, CF2 = CFinalAt<S2, never, never, P2, L2>,
  CT2 = CExecAt<S2, never, never, P2, L2, F2>, CE2 = CExecAt<S2, never, never, P2, L2, F2>,
  CR2 = CExecAt<S2, never, never, P2, L2, F2>, CU2 = CUnsafeAt<S2, E2>,
>(
  this: CallThis<S2, T2, 2, [never, never, P2, L2, F2], [T1, T2]>,
  pipe: T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  handler: HandlerErr<S2, T2, P2, L2, F2> & Inferred<T2> & UnknownKeysOf<T2> &
    FinishTpl<P2, L2, F2, G2, E2, R2, CP2, CL2, CF2, CT2, CE2, CR2, CU2, FinishedAt<S2, P2, L2, F2, E2, R2, G2>>
): FinishResult<S2, T2, P2, L2, F2>;
export function finishPipe(pipe: object, handler: object): unknown {
  return (HTPipe as (...objs: any[]) => any)(pipe, handler);
}

// ---- exported helper types --------------------------------------------------
// The full accumulated context a pipe provides (through finalAuthorize), as
// HTPipe types the next stage's: for anyone computing pipe context types by
// hand.
export type PipeContext<TPipe> = CExecAt<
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
  preAuthorize?: (context: CPreAt<SOf<TPipe>, never, never>) => TPre;
  loadResources?: (context: CLoadAt<SOf<TPipe>, never, never, TPre>) => TLoad;
  finalAuthorize?: (
    context: CFinalAt<SOf<TPipe>, never, never, TPre, TLoad>
  ) => TFinal;
  etag?: (
    context: CExecAt<SOf<TPipe>, never, never, TPre, TLoad, TFinal>
  ) => TETag;
  execute?: (
    context: CExecAt<SOf<TPipe>, never, never, TPre, TLoad, TFinal>
  ) => TExec;
  redactResponse?: (
    unsafe: CUnsafeAt<SOf<TPipe>, TExec>,
    context: CExecAt<SOf<TPipe>, never, never, TPre, TLoad, TFinal>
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
