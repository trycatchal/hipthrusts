// stagesAfter(pipe, stages): types the stages written after a pipe from
// that pipe, and returns them as they are. It CHECKS NOTHING about them
// itself beyond what HTPipe would report for them as the next argument (the
// pipe's own problems are HTPipe's, where the pipe is used); it supplies
// each unannotated stage's context, so the stages object is a fragment with
// declared types, for HTPipe:
//
//   HTPipe(Base, stagesAfter(Base, { finalAuthorize: (c) => … }), Exec)
//
// Within `stages`, a stage also sees what the stages before it in the same
// object contribute (in lifecycle order), as in an HTPipeWithInfer call,
// whose arguments are typed with the same parameter type (StagesArg in
// pipe-state.ts, written out here so tsc's message starts with the
// sentence rather than the alias's name).
// ContextAt / UnsafeAt name the same contexts, for annotating a named stage.
import type {
  AfterFront,
  AfterFrontThis,
  BrokenPipe,
  CallErr,
  ChainIns,
  CExecAt,
  CFinalAt,
  CLoadAt,
  CPreAt,
  CUnsafeAt,
  HipStagesAfter,
  Init,
  MetaCtxAt,
  Step,
  Tpl,
  Uninferred,
  UnknownKeysOf,
} from './pipe-state.js';

// The state after the pipe (an HTPipe result's phantom, or a plain
// fragment's state).
type After<P> = Step<Init, P, 1>;

// When the call fails (tsc then types it again without its
// context-sensitive arguments, so T is the default), the result says so
// where it is used, instead of reporting what the uninferred stages lack.
type FailedCallMsg =
  "this stagesAfter call has a type error (reported at the call), so its stages can't be checked here";
type SameT<A, B> =
  (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2
    ? true
    : false;
// (Marked as a stagesAfter result: HTPipe composes it after its pipe, and
// an adapter refuses it on its own, where its pipe's stages wouldn't run.)
type StagesOut<T> =
  SameT<T, Uninferred> extends true
    ? BrokenPipe<FailedCallMsg>
    : T & HipStagesAfter;

/**
 * Types `stages` from the pipe they will run after, and returns them as is:
 * a fragment whose stages have declared types, to compose with `HTPipe`.
 * Checks nothing itself (HTPipe and the adapters check the pipe it is
 * composed into); it has no effect at run time. The result holds only
 * `stages`, not the pipe's own: compose it after the pipe (on its own at
 * an adapter, or as HTPipe's first argument, it is a type error).
 *
 * ```ts
 * const LoadDoc = stagesAfter(Base, {
 *   loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
 * });
 * const endpoint = HTPipe(Base, LoadDoc, RequireOwner, Exec);
 * ```
 */
// prettier-ignore
export function stagesAfter<
  P,
  T = Uninferred, A = never, Z = never, Pr = never, L = never, F = never, E = never, R = never, G = never,
  S = After<P>,
  CP = CPreAt<S, A, Z>, CL = CLoadAt<S, A, Z, Pr>, CF = CFinalAt<S, A, Z, Pr, L>,
  CE = CExecAt<S, A, Z, Pr, L, F>, CR = CE, CU = CUnsafeAt<S, E>, CT = CE,
  FC = MetaCtxAt<S, A, Z, Pr, L, F, E, R, G>, CX = ChainIns<S>,
>(
  this: AfterFrontThis<P>,
  pipe: P & AfterFront<P>,
  stages: CallErr<S, T, 2, [A, Z, Pr, L, F]> & T & UnknownKeysOf<T> & Tpl<A, Z, Pr, L, F, E, R, G, CP, CL, CF, CE, CR, CU, CT, FC, CX>
): StagesOut<T>;
export function stagesAfter(pipe: unknown, stages: unknown): unknown {
  void pipe;
  return stages;
}

/**
 * The context a stage of kind `K` gets after pipe `P`: what an unannotated
 * stage in `stagesAfter(P, { … })` (or the next `HTPipeWithInfer`
 * argument) sees, for annotating a named stage.
 */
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
/**
 * The `unsafe` a redactResponse after pipe `P` gets (the pipe's execute
 * output, or its last redactor's).
 */
export type UnsafeAt<P> = CUnsafeAt<After<P>, never>;
