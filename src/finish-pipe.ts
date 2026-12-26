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
import { ETagResult, PromiseOrSync, ReturnsPromiseLike } from './types.js';
import type {
  AnyState,
  AuthContrib,
  CtxBase,
  HipError,
  HipFinishPipeError,
  HipTrailingDepNotMet,
  Join,
  ObjOr,
  PipeExec as StatePipeExec,
  PipeMaybeRedacted,
  PipeRedacted as StatePipeRedacted,
  PipeResult,
  PreAuthorizeAsyncMsg,
  ShadowMsg,
  StateOf,
  UnmetKeys,
} from './pipe-state.js';

// Every pipe-derived type below reads the pipe's STATE (its phantom when it
// is an HTPipe / finishPipe result, else the state of the plain object; for
// a pipe typed `any`, HTPipe's state for an `any` argument, which the
// adapters reject).
type SOf<TPipe> = 0 extends 1 & TPipe ? AnyState : StateOf<TPipe>;
// Hover shows the context's keys, not the alias chain.
type Simplify<T> = { [K in keyof T]: T[K] } & {};
type PipeBase<TPipe> = CtxBase<SOf<TPipe>>;
type PipePre<TPipe> = SOf<TPipe>['pre'];
type PipeLoad<TPipe> = SOf<TPipe>['load'];
type PipeFinal<TPipe> = SOf<TPipe>['final'];
type PipeExec<TPipe> = StatePipeExec<SOf<TPipe>>;
type PipeRedacted<TPipe> = StatePipeRedacted<SOf<TPipe>>;

type CtxForPreAuthorize<TPipe> = PipeBase<TPipe> & PipePre<TPipe>;
type CtxForLoadResources<TPipe, TPre> = CtxForPreAuthorize<TPipe> &
  AuthContrib<TPre> &
  PipeLoad<TPipe>;
type CtxForFinalAuthorize<TPipe, TPre, TLoad> = CtxForLoadResources<
  TPipe,
  TPre
> &
  ObjOr<Awaited<TLoad>> &
  PipeFinal<TPipe>;
type CtxForExecute<TPipe, TPre, TLoad, TFinal> = CtxForFinalAuthorize<
  TPipe,
  TPre,
  TLoad
> &
  AuthContrib<TFinal>;

// The full accumulated context a pipe provides (through finalAuthorize) — the
// first-class utility behind finishPipe, exported for anyone computing pipe
// context types by hand.
export type PipeContext<TPipe> = CtxForFinalAuthorize<TPipe, never, never>;

// What the trailing handler's redactResponse receives as `unsafe`: the pipe's
// redactor output if the pipe has one (HTPipe chains redactors left-to-right),
// otherwise the execute output (the handler's if declared, else the pipe's),
// or what the pipe's redactors that may be undefined return, when they are
// set.
type ExecOut<TPipe, TExec> = [TExec] extends [never]
  ? PipeExec<TPipe>
  : Awaited<TExec>;
type UnsafeForRedact<TPipe, TExec> = [PipeRedacted<TPipe>] extends [never]
  ? [ExecOut<TPipe, TExec>] extends [never]
    ? unknown
    : ExecOut<TPipe, TExec> | PipeMaybeRedacted<SOf<TPipe>>
  : PipeRedacted<TPipe>;

// What the response is: the handler's redactor output when it declares one
// (HTPipe chains the pipe's redactor into it), else the pipe's.
type RespOut<TPipe, TResp> = [TResp] extends [never]
  ? [PipeRedacted<TPipe>] extends [never]
    ? unknown
    : PipeRedacted<TPipe>
  : TResp;

type PipeResponseMeta<TPipe> = 'responseMeta' extends keyof SOf<TPipe>['meta']
  ? Exclude<
      SOf<TPipe>['meta']['responseMeta' & keyof SOf<TPipe>['meta']],
      undefined
    >
  : never;

type PipeHasETag<TPipe> = SOf<TPipe>['meta'] extends {
  etag: (context: any) => any;
}
  ? true
  : false;

// The final context the adapters hand to a functional responseMeta (and to
// afterResponse): everything execute saw, execute's output keys, and
// `response`. When an etag stage exists, a 304 is possible: execute and
// redactResponse were skipped, so that branch has no execute keys and no
// `response` — narrow with `if (ctx.response)` (or `'response' in ctx`).
export type FinishedContext<TPipe, TPre, TLoad, TFinal, TExec, TResp, TETag> =
  | (CtxForExecute<TPipe, TPre, TLoad, TFinal> &
      ObjOr<ExecOut<TPipe, TExec>> & {
        response: RespOut<TPipe, TResp>;
      })
  | ([TETag] extends [never]
      ? PipeHasETag<TPipe> extends true
        ? NotModifiedContext<TPipe, TPre, TLoad, TFinal>
        : never
      : NotModifiedContext<TPipe, TPre, TLoad, TFinal>);

type NotModifiedContext<TPipe, TPre, TLoad, TFinal> = CtxForExecute<
  TPipe,
  TPre,
  TLoad,
  TFinal
> & { response?: undefined };

// The stage surface the trailing handler may declare. Contextual param types
// all derive from TPipe (and earlier handler stages' returns), so callbacks
// need no annotations.
//
// Every context parameter is `NoInfer<computed ctx> & TReq*`:
// - NoInfer: TPre/TLoad/TFinal are inferred from stage RETURNS only.
//   Otherwise a stage built elsewhere with an `any` parameter — e.g. a spread
//   RedactResponseWithZod, whose redactor takes `context?: any` — infers
//   `any` back into them and silently erases every other stage's ctx to `any`.
// - TReq*: a stage built elsewhere (a spread RedactResponseSwitch, a shared
//   authorizer) declares the context it needs. That declaration is inferred
//   into its own type parameter instead, where an `any` is harmless, and is
//   checked against the real context in finishPipe's return type, once
//   inference is complete (checking it in the parameter would reject the
//   call before the earlier stages' returns are known). An inline,
//   unannotated callback leaves TReq* at `unknown`, so it sees exactly the
//   computed context.
//
// Declare stages in lifecycle order (responseMeta last): each stage's context
// is computed from the returns of the stages before it.
export interface FinishPipeHandler<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TExec,
  TResp,
  TETag = never,
  TReqPre = unknown,
  TReqLoad = unknown,
  TReqFinal = unknown,
  TReqETag = unknown,
  TReqExec = unknown,
  TReqRedact = unknown,
> {
  preAuthorize?: (
    context: NoInfer<Simplify<CtxForPreAuthorize<TPipe>>> & TReqPre
  ) => TPre;
  loadResources?: (
    context: NoInfer<Simplify<CtxForLoadResources<TPipe, TPre>>> & TReqLoad
  ) => TLoad;
  finalAuthorize?: (
    context: NoInfer<Simplify<CtxForFinalAuthorize<TPipe, TPre, TLoad>>> &
      TReqFinal
  ) => TFinal;
  // Conditional GET (see OptionallyHasETag): runs after finalAuthorize, so it
  // sees finalAuthorize's contributions.
  etag?: (
    context: NoInfer<Simplify<CtxForExecute<TPipe, TPre, TLoad, TFinal>>> &
      TReqETag
  ) => TETag;
  execute?: (
    context: NoInfer<Simplify<CtxForExecute<TPipe, TPre, TLoad, TFinal>>> &
      TReqExec
  ) => TExec;
  // `unsafe` stays inferable: a pre-built redactor's declared input is a
  // legitimate TExec candidate alongside execute's return.
  redactResponse?: (
    unsafe: UnsafeForRedact<TPipe, TExec>,
    context: NoInfer<Simplify<CtxForExecute<TPipe, TPre, TLoad, TFinal>>> &
      TReqRedact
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

// A pre-built trailing stage whose declared context requirement the computed
// context doesn't satisfy. finishPipe RETURNS this instead of the finished
// pipe, so handing it to an adapter fails with the stage and the key named.
// (Declared in pipe-state, where the adapters' gate reads it.)
export type { HipTrailingDepNotMet };

// `any` / `unknown` requirements (inline callbacks, `(ctx: any) =>` stages)
// are always met.
type UnmetReq<TStage extends string, TCtx, TReq> = 0 extends 1 & TReq
  ? never
  : unknown extends TReq
    ? never
    : [TCtx] extends [TReq]
      ? // Assignable, but an optional or `any` key nothing provides is
        // still always undefined at runtime: unmet, as in a pipe.
        [TReq] extends [object]
        ? [UnmetKeys<TReq, TCtx>] extends [never]
          ? never
          : HipTrailingDepNotMet<TStage, UnmetKeys<TReq, TCtx>>
        : never
      : HipTrailingDepNotMet<
          TStage,
          // Name the absent keys when there are any, else every required key
          // (a key is present with an incompatible type).
          [Exclude<keyof TReq, keyof TCtx>] extends [never]
            ? keyof TReq
            : Exclude<keyof TReq, keyof TCtx>
        >;

type TrailingReqsUnmet<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TReqPre,
  TReqLoad,
  TReqFinal,
  TReqETag,
  TReqExec,
  TReqRedact,
> =
  | UnmetReq<'preAuthorize', CtxForPreAuthorize<TPipe>, TReqPre>
  | UnmetReq<'loadResources', CtxForLoadResources<TPipe, TPre>, TReqLoad>
  | UnmetReq<
      'finalAuthorize',
      CtxForFinalAuthorize<TPipe, TPre, TLoad>,
      TReqFinal
    >
  | UnmetReq<'etag', CtxForExecute<TPipe, TPre, TLoad, TFinal>, TReqETag>
  | UnmetReq<'execute', CtxForExecute<TPipe, TPre, TLoad, TFinal>, TReqExec>
  | UnmetReq<
      'redactResponse',
      CtxForExecute<TPipe, TPre, TLoad, TFinal>,
      TReqRedact
    >;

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

// The trailing handler's own stage-local problems (an async preAuthorize, a
// contribution shadowing a reserved key such as `defer`) are reported through
// finishPipe's `this` parameter instead of the handler parameter: a failed
// argument check made tsc report with the first inference pass's types and
// cascade (`redactResponse ... not assignable to never`, then "no
// redactResponse stage" at the adapter). `this` is checked first and alone.
type TrailingProblem<TPre, TLoad, TFinal> =
  ReturnsPromiseLike<TPre> extends true
    ? PreAuthorizeAsyncMsg<'this preAuthorize'>
    : [ShadowMsg<'preAuthorize', Awaited<TPre>>] extends [never]
      ? [ShadowMsg<'loadResources', Awaited<TLoad>>] extends [never]
        ? ShadowMsg<'finalAuthorize', Awaited<TFinal>>
        : ShadowMsg<'loadResources', Awaited<TLoad>>
      : ShadowMsg<'preAuthorize', Awaited<TPre>>;
type FinishThis<TPre, TLoad, TFinal> = [
  TrailingProblem<TPre, TLoad, TFinal>,
] extends [never]
  ? unknown
  : HipError<TrailingProblem<TPre, TLoad, TFinal>>;

// --- Composed result type -------------------------------------------------
// The trailing handler is one more fragment, already typed: its state is
// joined onto the pipe's, exactly as HTPipe(pipe, handler) folds.
type HasIf<T, K extends string> = [T] extends [never] ? never : K;
type TrailingStageKey =
  | 'preAuthorize'
  | 'loadResources'
  | 'finalAuthorize'
  | 'execute'
  | 'redactResponse';
// The trailing stages present. A stage whose return type is `never` (it
// always throws) leaves its type parameter at `never`, as an absent stage
// does, so finishPipe also passes the handler's own keys (TKeys).
type HandlerHas<TPre, TLoad, TFinal, TExec, TResp, TKeys> =
  | HasIf<TPre, 'preAuthorize'>
  | HasIf<TLoad, 'loadResources'>
  | HasIf<TFinal, 'finalAuthorize'>
  | HasIf<TExec, 'execute'>
  | HasIf<TResp, 'redactResponse'>
  | (TKeys & TrailingStageKey);
type HandlerMeta<TPipe, TPre, TLoad, TFinal, TExec, TResp, TMeta, TETag> = ([
  TMeta,
] extends [never]
  ? {
      responseMeta?:
        | PipeResponseMeta<TPipe>
        | ((
            ctx: FinishedContext<
              TPipe,
              TPre,
              TLoad,
              TFinal,
              TExec,
              TResp,
              TETag
            >
          ) => ResponseMeta);
    }
  : { responseMeta: TMeta }) &
  ([TETag] extends [never]
    ? {}
    : { etag: (context: CtxForExecute<TPipe, TPre, TLoad, TFinal>) => TETag });
// What the stages before a trailing stage contributed (its context minus
// the lifecycle's own ambient / inputs / defer).
type ContribBeforeLoad<TPipe, TPre> = PipePre<TPipe> &
  AuthContrib<TPre> &
  PipeLoad<TPipe>;
type ContribBeforeFinal<TPipe, TPre, TLoad> = ContribBeforeLoad<TPipe, TPre> &
  ObjOr<Awaited<TLoad>> &
  PipeFinal<TPipe>;
type ContribBeforeExec<TPipe, TPre, TLoad, TFinal> = ContribBeforeFinal<
  TPipe,
  TPre,
  TLoad
> &
  AuthContrib<TFinal>;
type TrailingNeed<
  Stage extends string,
  Has extends string,
  Ctx,
> = Stage extends Has ? Ctx : {};
type HandlerState<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TExec,
  TResp,
  TMeta,
  TETag,
  TKeys,
  TKeysOf extends string = HandlerHas<TPre, TLoad, TFinal, TExec, TResp, TKeys>,
> = {
  ambient: {};
  ex: {};
  san: unknown;
  pre: AuthContrib<TPre>;
  load: ObjOr<Awaited<TLoad>>;
  final: AuthContrib<TFinal>;
  out: Awaited<TExec>;
  resp: TResp;
  has: TKeysOf;
  preAsync: false;
  iRaw: unknown;
  iEx: unknown;
  iUnsafe: unknown;
  // A trailing stage may read anything stages contributed before it, so
  // (as for an inline HTPipe stage) its need is all of that: if the
  // result's stages are changed afterwards, those keys are re-checked.
  iPre: TrailingNeed<'preAuthorize', TKeysOf, PipePre<TPipe>>;
  iLoad: TrailingNeed<'loadResources', TKeysOf, ContribBeforeLoad<TPipe, TPre>>;
  iFinal: TrailingNeed<
    'finalAuthorize',
    TKeysOf,
    ContribBeforeFinal<TPipe, TPre, TLoad>
  >;
  iExec: TrailingNeed<
    'execute',
    TKeysOf,
    ContribBeforeExec<TPipe, TPre, TLoad, TFinal>
  >;
  iRedIn: UnsafeForRedact<TPipe, TExec>;
  iRedCtx: TrailingNeed<
    'redactResponse',
    TKeysOf,
    ContribBeforeExec<TPipe, TPre, TLoad, TFinal>
  >;
  meta: HandlerMeta<TPipe, TPre, TLoad, TFinal, TExec, TResp, TMeta, TETag>;
  problem: never;
};

export type FinishedPipe<
  TPipe,
  TPre,
  TLoad,
  TFinal,
  TExec,
  TResp,
  TMeta,
  TETag = never,
  // The trailing handler's own keys (see HandlerHas); finishPipe infers them.
  TKeys = never,
> = PipeResult<
  Join<
    SOf<TPipe>,
    HandlerState<TPipe, TPre, TLoad, TFinal, TExec, TResp, TMeta, TETag, TKeys>
  >
>;

export function finishPipe<
  TPipe extends object,
  TPre = never,
  TLoad = never,
  TFinal = never,
  TExec = never,
  TResp = never,
  // Inferred only from a STATIC responseMeta object, so the result keeps its
  // exact type. A functional responseMeta is contextually typed by the final
  // context instead (a type parameter there would fix TExec/TResp early).
  TMeta extends ResponseMeta = never,
  TETag extends PromiseOrSync<ETagResult> = never,
  TReqPre = unknown,
  TReqLoad = unknown,
  TReqFinal = unknown,
  TReqETag = unknown,
  TReqExec = unknown,
  TReqRedact = unknown,
  TKeys extends TrailingStageKey | 'etag' | 'responseMeta' = never,
>(
  this: FinishThis<TPre, TLoad, TFinal>,
  pipe: TPipe,
  handler: Omit<
    FinishPipeHandler<
      TPipe,
      TPre,
      TLoad,
      TFinal,
      TExec,
      TResp,
      TETag,
      TReqPre,
      TReqLoad,
      TReqFinal,
      TReqETag,
      TReqExec,
      TReqRedact
    >,
    'responseMeta'
  > & {
    responseMeta?:
      | TMeta
      | FinishPipeResponseMeta<TPipe, TPre, TLoad, TFinal, TExec, TResp, TETag>;
  } & { [K in TKeys]?: unknown }
): [TrailingProblem<TPre, TLoad, TFinal>] extends [never]
  ? [
      TrailingReqsUnmet<
        TPipe,
        TPre,
        TLoad,
        TFinal,
        TReqPre,
        TReqLoad,
        TReqFinal,
        TReqETag,
        TReqExec,
        TReqRedact
      >,
    ] extends [never]
    ? FinishedPipe<
        TPipe,
        TPre,
        TLoad,
        TFinal,
        TExec,
        TResp,
        TMeta,
        TETag,
        TKeys
      >
    : TrailingReqsUnmet<
        TPipe,
        TPre,
        TLoad,
        TFinal,
        TReqPre,
        TReqLoad,
        TReqFinal,
        TReqETag,
        TReqExec,
        TReqRedact
      >
  : HipFinishPipeError<TrailingProblem<TPre, TLoad, TFinal>> {
  return (HTPipe as (...objs: any[]) => any)(pipe, handler);
}
