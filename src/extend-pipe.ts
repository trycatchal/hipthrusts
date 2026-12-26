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
import type {
  CExecAt,
  CFinalAt,
  CLoadAt,
  CPreAt,
  CUnsafeAt,
  FoldAll,
  HipError,
  Init,
  ResultOf,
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
type Stages<S, A, Z, Pr, L, F, E> = Tpl<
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
> & {
  responseMeta?:
    | ResponseMeta
    | ((ctx: NoInfer<CExecAt<S, A, Z, Pr, L, F>>) => ResponseMeta);
};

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
>(
  pipe: P,
  stages: T & Stages<After<P>, A, Z, Pr, L, F, E> & NoExcess<T>
): T {
  void pipe;
  return stages;
}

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
>(
  pipe: P,
  stages: T & Stages<After<P>, A, Z, Pr, L, F, E> & NoExcess<T>
): ResultOf<FoldAll<[P, T]>> {
  return (HTPipe as (...objs: any[]) => any)(pipe, stages);
}

/**
 * @deprecated Use `extendPipe` (same arguments): it types the stages from
 * the pipe and leaves the checking to HTPipe; it doesn't finish anything.
 */
export const finishPipe = extendPipe;

/** @deprecated Use `ContextAt<P, 'finalAuthorize'>`. */
export type PipeContext<P> = ContextAt<P, 'finalAuthorize'>;
