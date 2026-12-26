// The inference half of the split: type the stages written after a pipe
// from that pipe. These helpers CHECK NOTHING about the stages (HTPipe and
// the adapters do, on the fully typed result); they only supply each
// unannotated stage's context:
//
//   stagesAfter(pipe, stages) -> the stages, typed (a fragment; compose it
//                                with HTPipe wherever you like)
//   extendPipe(pipe, stages)  -> HTPipe(pipe, stagesAfter(pipe, stages))
//   ContextAt<typeof pipe, 'finalAuthorize'>
//                             -> the context a stage of that kind gets
//                                after the pipe (for a named stage's
//                                parameter annotation)
//
// Neither needs a complete pipe. Within `stages`, a stage also sees what
// the stages before it in the same object contribute (in lifecycle order),
// as inline stages of one HTPipe argument did.
import { HTPipe } from './index.js';
import type { ResponseMeta } from './http-adapter.js';
import type { ReturnsPromiseLike } from './types.js';
import type {
  BrokenPipe,
  CallErr,
  CExecAt,
  CFinalAt,
  FirstStr,
  Ok,
  PreAuthorizeAsyncMsg,
  Report,
  ShadowMsg,
  CLoadAt,
  CPreAt,
  CUnsafeAt,
  FoldAll,
  HipError,
  In,
  Init,
  PipeExec,
  PipeRedacted,
  ResultOf,
  St,
  Step,
  Tpl,
} from './pipe-state.js';

// The state after the pipe (an HTPipe result's phantom, or a plain
// fragment's state).
type After<P> = Step<Init, P, 1>;

type StageKey =
  | 'extractAmbient'
  | 'extractInputs'
  | 'sanitizeInputs'
  | 'preAuthorize'
  | 'loadResources'
  | 'finalAuthorize'
  | 'etag'
  | 'execute'
  | 'redactResponse';
type ExtraKey = 'responseMeta';
type ExcessMsg<K> = K extends string
  ? `${K} is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse)`
  : never;
// A key that is neither a stage nor responseMeta: an error naming it, as
// excess-property checking would (the stages object's type is inferred, so
// tsc's own check doesn't run).
type NoExcess<T> = {
  [K in Exclude<keyof T, StageKey | ExtraKey>]: HipError<ExcessMsg<K>>;
};

// The problems HTPipe would report for these stages that no later stage can
// fix, reported here on the stages object (where the rebuild's finishPipe
// reported them) as well as where the result is used: what HTPipe reports
// at its call for this argument (a chain or same-kind clash, a stage that
// isn't a function, takes too many arguments, or whose context parameter
// can't be the context), an async preAuthorize, and a contribution named
// like a reserved key. This only reuses HTPipe's checks: the helper adds
// none of its own.
type StageRet<T, K extends string> = K extends keyof T
  ? T[K] extends (...a: any[]) => infer R
    ? R
    : never
  : never;
type OwnProblem<P, T> = FirstStr<
  [
    ReturnsPromiseLike<StageRet<T, 'preAuthorize'>> extends true
      ? PreAuthorizeAsyncMsg<'this preAuthorize'>
      : never,
    ShadowOf<'preAuthorize', T>,
    ShadowOf<'loadResources', T>,
    ShadowOf<'finalAuthorize', T>,
    MetaMsg<T>,
  ]
>;
// (a functional responseMeta's return isn't checked by its slot: a
// function is assignable to the all-optional ResponseMeta)
type MetaMsg<T> = 'responseMeta' extends keyof T
  ? T['responseMeta'] extends (...a: any[]) => infer R
    ? [R] extends [ResponseMeta]
      ? never
      : 'responseMeta returns a value that is not response metadata ({ status?: number, headers?: Record<string, string> })'
    : never
  : never;
// (a stage that returns `any`, e.g. after an error in its body, names no key)
type ShadowOf<K extends string, T> =
  0 extends 1 & Awaited<StageRet<T, K>>
    ? never
    : ShadowMsg<K, Awaited<StageRet<T, K>>>;
type StagesErr<P, T> = CallErr<After<P>, T, 2> &
  Report<Ok<T, OwnProblem<P, T>>, OwnProblem<P, T>>;

// The context a stage of kind K gets after pipe P: what an unannotated stage
// in stagesAfter / extendPipe sees, for annotating a named stage.
export type ContextAt<
  P,
  K extends
    | 'preAuthorize'
    | 'loadResources'
    | 'finalAuthorize'
    | 'etag'
    | 'execute'
    | 'redactResponse',
> = K extends 'preAuthorize'
  ? CPreAt<After<P>, never, never>
  : K extends 'loadResources'
    ? CLoadAt<After<P>, never, never, never>
    : K extends 'finalAuthorize'
      ? CFinalAt<After<P>, never, never, never, never>
      : CExecAt<After<P>, never, never, never, never, never>;
// The `unsafe` a redactResponse after pipe P gets (the pipe's execute
// output, or its last redactor's).
export type UnsafeAt<P> = CUnsafeAt<After<P>, never>;

// The stages object's contextual type: per-stage return type parameters
// (so a stage sees what the stages before it in the object contribute), and
// each stage's context computed from those, behind NoInfer (a stage whose
// context parameter is typed `any`, such as a spread-in redactor built
// elsewhere, must not infer `any` back into the others' contexts).
type Stages<S, A, Z, Pr, L, F, E, R, G> = Omit<
  Tpl<
    A,
    Z,
    Pr,
    L,
    F,
    E,
    NoInfer<CPreAt<S, A, Z>>,
    NoInfer<CLoadAt<S, A, Z, Pr>>,
    NoInfer<CFinalAt<S, A, Z, Pr, L>>,
    NoInfer<CExecAt<S, A, Z, Pr, L, F>>,
    NoInfer<CExecAt<S, A, Z, Pr, L, F>>,
    NoInfer<CUnsafeAt<S, E>>,
    NoInfer<CExecAt<S, A, Z, Pr, L, F>>
  >,
  'redactResponse' | 'etag'
> & {
  // (their returns inferred too, for responseMeta's context)
  redactResponse?:
    | ((
        unsafe: NoInfer<CUnsafeAt<S, E>>,
        context: NoInfer<CExecAt<S, A, Z, Pr, L, F>>
      ) => R)
    | ((
        unsafe: NoInfer<CUnsafeAt<S, E>>,
        context: NoInfer<CExecAt<S, A, Z, Pr, L, F>>
      ) => unknown)
    | Callable;
  etag?:
    | ((context: NoInfer<CExecAt<S, A, Z, Pr, L, F>>) => G)
    | ((context: NoInfer<CExecAt<S, A, Z, Pr, L, F>>) => unknown)
    | Callable;
  responseMeta?:
    | ResponseMeta
    | ((ctx: NoInfer<MetaCtx<S, A, Z, Pr, L, F, E, R, G>>) => ResponseMeta);
};
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
type Callable = Function;
// What a functional responseMeta gets: the context execute got, execute's
// output (when it is an object), and the redacted response (absent on a
// 304, so optional when there is an etag stage).
type Resp<S, E, R> = [R] extends [never]
  ? [E] extends [never]
    ? S extends St
      ? PipeRedacted<S>
      : never
    : S extends St
      ? In<'redactResponse', S['has']> extends true
        ? PipeRedacted<S>
        : unknown
      : unknown
  : R;
type Out<S, E> = [E] extends [never]
  ? S extends St
    ? PipeExec<S>
    : never
  : Awaited<E>;
type HasETag<S, G> = [G] extends [never]
  ? S extends St
    ? 'etag' extends keyof S['meta']
      ? true
      : false
    : false
  : true;
type MetaCtx<S, A, Z, Pr, L, F, E, R, G> = Simplify<
  CExecAt<S, A, Z, Pr, L, F> &
    (Out<S, E> extends object ? Omit<Out<S, E>, 'response' | 'defer'> : {}) &
    (HasETag<S, G> extends true
      ? { response?: Resp<S, E, R> }
      : { response: Resp<S, E, R> })
>;
type Simplify<T> = { [K in keyof T]: T[K] } & {};

/**
 * Types `stages` from the pipe they will run after, and returns them as is:
 * a fragment whose stages have declared types, to compose with `HTPipe`.
 * Checks nothing itself.
 *
 * ```ts
 * const LoadDoc = stagesAfter(Base, {
 *   loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
 * });
 * const endpoint = HTPipe(Base, LoadDoc, RequireOwner, Exec);
 * ```
 */
export function stagesAfter<
  P extends object,
  T extends object = {},
  A = never,
  Z = never,
  Pr = never,
  L = never,
  F = never,
  E = never,
  R = never,
  G = never,
>(
  pipe: P,
  stages: T &
    Stages<After<P>, A, Z, Pr, L, F, E, R, G> &
    NoExcess<T> &
    StagesErr<P, T>
): T {
  void pipe;
  return stages;
}

// When the stages object fails its check at the call and one of its stages
// has an unannotated parameter, tsc gives up inferring T (it is {}), so the
// result would claim the stages are missing: say why instead.
type EmptyMsg =
  'this extendPipe call has a type error (reported at the call), or no stages, so the stages after the pipe can\'t be checked here';

/**
 * `HTPipe(pipe, stagesAfter(pipe, stages))`: the pipe with `stages` after
 * it, each unannotated stage typed from the pipe (and from the stages
 * before it in `stages`). The pipe need not be complete, nor the result.
 *
 * ```ts
 * const endpoint = extendPipe(HTPipe(Auth, San), {
 *   loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
 *   finalAuthorize: (c) => c.doc.ownerId === c.principal.id,
 *   execute: (c) => c.doc,
 * });
 * ```
 */
export function extendPipe<
  P extends object,
  T extends object = {},
  A = never,
  Z = never,
  Pr = never,
  L = never,
  F = never,
  E = never,
  R = never,
  G = never,
>(
  pipe: P,
  stages: T &
    Stages<After<P>, A, Z, Pr, L, F, E, R, G> &
    NoExcess<T> &
    StagesErr<P, T>
): [keyof T] extends [never]
  ? ResultOf<FoldAll<[P]>> & BrokenPipe<EmptyMsg>
  : ResultOf<FoldAll<[P, T]>> {
  return (HTPipe as (...objs: any[]) => any)(pipe, stages);
}

/**
 * @deprecated Use `extendPipe` (same arguments): it types the stages from
 * the pipe and leaves the checking to HTPipe; it doesn't finish anything.
 */
export const finishPipe = extendPipe;

/** @deprecated Use `ContextAt<P, 'finalAuthorize'>`. */
export type PipeContext<P> = ContextAt<P, 'finalAuthorize'>;
