// The type model behind HTPipe and finishPipe: the "pipe state".
//
// Each HTPipe argument is converted ON ITS OWN into a flat state record
// (FromObj): what each stage contributes, and what each stage's context
// annotation requires. A pipe's state is the left fold of its arguments'
// states (Join). An HTPipe result carries its state as a phantom
// (HipPipeState), so piping it again reuses that state instead of re-deriving
// it from the stage function types. The adapters check a pipe through
// HipAdapterGate, which reports its first problem as a sentence.
//
// Type-only module: nothing here exists at runtime.
import type {
  AllStageKeys,
  ETagResult,
  ExecuteDepsMet,
  FinalAuthorizeDepsMet,
  HasDefer,
  HasRequiredStages,
  LoadResourcesDepsMet,
  OptionalStagesShape,
  PreAuthorizeDepsMet,
  PromiseOrSync,
  RedactResponseDepsMet,
  ReservedContextKey,
  ReservedKeysUnshadowed,
  ReturnsPromiseLike,
  UNSAFE_SLICES,
} from './types.js';
import type { HasResponseMeta } from './http-adapter.js';

// ---- the state ------------------------------------------------------------
// A positional interface, so hovers and errors print it as
// `HTPipeState<…>` (type arguments only) instead of a record whose field
// names leak into every message.
export interface HTPipeState<
  ambient,
  ex,
  san,
  pre extends object,
  load extends object,
  final extends object,
  out,
  resp,
  has extends string,
  preAsync extends boolean,
  iRaw,
  iEx,
  iUnsafe,
  iPre extends object,
  iLoad extends object,
  iFinal extends object,
  iExec extends object,
  iRedIn,
  iRedCtx extends object,
  meta extends object,
  problem extends string,
> {
  // what the pipe produces, per stage
  ambient: ambient; // extractAmbient output (merged, right wins)
  ex: ex; // extractInputs output (merged, right wins)
  san: san; // sanitizeInputs output (chained), incl. the UNSAFE_SLICES carrier
  pre: pre; // preAuthorize contributions (object returns, merged, right wins)
  load: load;
  final: final;
  out: out; // execute output (the last execute's)
  resp: resp; // redactResponse output (chained: the last redactor's)
  has: has; // the stage keys present
  preAsync: preAsync; // some preAuthorize returns a PromiseLike
  // what the pipe's stages declare they read (minus what an earlier stage
  // of the same kind already provides)
  iRaw: iRaw; // extractAmbient's raw input
  iEx: iEx; // extractInputs' input
  iUnsafe: iUnsafe; // the first sanitizer's input
  iPre: iPre;
  iLoad: iLoad;
  iFinal: iFinal;
  iExec: iExec; // every execute's (they all get the same context)
  iRedIn: iRedIn; // the first redactor's `unsafe` input
  iRedCtx: iRedCtx; // the redactors' declared context
  meta: meta; // non-stage keys (responseMeta, etag, ...), right wins
  // the first problem found while folding (a chained stage that can't take
  // the previous one's output, a stage typed `never`), as a sentence
  problem: problem;
}
export type St = HTPipeState<
  unknown,
  unknown,
  unknown,
  object,
  object,
  object,
  unknown,
  unknown,
  string,
  boolean,
  unknown,
  unknown,
  unknown,
  object,
  object,
  object,
  object,
  unknown,
  object,
  object,
  string
>;

export type Init = HTPipeState<
  {},
  {},
  unknown,
  {},
  {},
  {},
  never,
  never,
  never,
  false,
  unknown,
  unknown,
  unknown,
  {},
  {},
  {},
  {},
  unknown,
  {},
  {},
  never
>;

// Forces every field NOW (a conditional's check type is evaluated eagerly),
// so a chain of folds doesn't leave a chain of lazy property types behind.
// Each element is wrapped in { v } so one generic field (e.g. zod's
// output<S> inside a generic factory) doesn't defer the whole check.
// prettier-ignore
type Flat<T extends Record<keyof St, unknown>> = [{ v: T['ambient'] }, { v: T['ex'] }, { v: T['san'] }, { v: T['pre'] }, { v: T['load'] }, { v: T['final'] }, { v: T['out'] }, { v: T['resp'] }, { v: T['has'] }, { v: T['preAsync'] }, { v: T['iRaw'] }, { v: T['iEx'] }, { v: T['iUnsafe'] }, { v: T['iPre'] }, { v: T['iLoad'] }, { v: T['iFinal'] }, { v: T['iExec'] }, { v: T['iRedIn'] }, { v: T['iRedCtx'] }, { v: T['meta'] }, { v: T['problem'] }] extends [{ v: infer ambient }, { v: infer ex }, { v: infer san }, { v: infer pre extends object }, { v: infer load extends object }, { v: infer final extends object }, { v: infer out }, { v: infer resp }, { v: infer has extends string }, { v: infer preAsync extends boolean }, { v: infer iRaw }, { v: infer iEx }, { v: infer iUnsafe }, { v: infer iPre extends object }, { v: infer iLoad extends object }, { v: infer iFinal extends object }, { v: infer iExec extends object }, { v: infer iRedIn }, { v: infer iRedCtx extends object }, { v: infer meta extends object }, { v: infer problem extends string }]
  ? HTPipeState<ambient, ex, san, pre, load, final, out, resp, has, preAsync, iRaw, iEx, iUnsafe, iPre, iLoad, iFinal, iExec, iRedIn, iRedCtx, meta, problem>
  : never;

// ---- small helpers --------------------------------------------------------
type IsAny<T> = 0 extends 1 & T ? true : false;
type Fn = (...args: any[]) => any;
// What a function, a class or a value typed Function is assignable to.
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
type Callable = Function;
type UnionToIntersection<U> = (
  U extends unknown ? (u: U) => void : never
) extends (i: infer I) => void
  ? I
  : never;
// (Distributes, rather than building an intersection of the members: the
// fold asks this of every argument.)
// (by assignability, as the checks read types: members that are assignable
// to each other, such as two copies of one function type, or one reading an
// optional key the other doesn't declare, are read as one)
type IsUnion<T, U = T> = [T] extends [never]
  ? false
  : (T extends unknown ? ([U] extends [T] ? false : true) : never) extends false
    ? false
    : true;
// One member of a union (stable for a given program).
export type OneOf<U> =
  UnionToIntersection<U extends unknown ? () => U : never> extends () => infer L
    ? L
    : never;

type ParamAt<F, I extends 0 | 1> = I extends 0
  ? F extends (a: infer A, ...r: any[]) => any
    ? A
    : unknown
  : F extends (a: any, b: infer B, ...r: any[]) => any
    ? B
    : unknown;
// The parameter at index I a stage function declares. A stage typed as a
// union of functions may be any of them, so it needs what ALL of them
// need: the intersection over the members (a member that declares no
// parameter adds no requirement). Inferring from the whole union at once
// (not distributed) gives that intersection, except that one `any` member
// makes it `any`; only then are the members walked one by one, with `any`
// adding no requirement. (Union detection by assignability can't tell
// `((c: any) => R) | ((c: X) => R)` from one function, so none is used.)
type ParamWhole<F, I extends 0 | 1> = I extends 0
  ? [F] extends [(a: infer A, ...r: any[]) => any]
    ? A
    : unknown
  : [F] extends [(a: any, b: infer B, ...r: any[]) => any]
    ? B
    : unknown;
type ParamEach<F, I extends 0 | 1> =
  UnionToIntersection<
    F extends unknown
      ? [IsAny<ParamAt<F, I>> extends true ? unknown : ParamAt<F, I>]
      : never
  > extends { 0: infer A }
    ? A
    : unknown;
type ParamOf<F, I extends 0 | 1> = [F] extends [never]
  ? unknown
  : IsAny<ParamWhole<F, I>> extends false
    ? ParamWhole<F, I>
    : unknown extends ParamEach<F, I>
      ? any
      : ParamEach<F, I>;
export type P0<F> = ParamOf<F, 0>;
type P1<F> = ParamOf<F, 1>;
type Ret<F> = F extends (...a: any[]) => infer O ? O : never;
// A declared context requirement: `any` / `unknown` / non-objects require
// nothing. The lifecycle always passes the context object, so a parameter
// typed `X | undefined` or `X | null` (or optional) needs what X needs.
export type Need<C> =
  IsAny<C> extends true
    ? {}
    : unknown extends C
      ? {}
      : DeNormalized<Relaxed<NeedOf<Exclude<C, null | undefined>>, true>>;
type NeedOf<C> = C extends object ? C : {};
// A key read as required but typed with undefined (`doc: Doc | undefined`,
// or zod's `.optional()` output `q?: string | undefined` read as `q:
// string | undefined`) takes a value the stages may leave out: what it
// reads then is undefined, which it allows. So it needs what the optional
// key needs. (Top-level keys and the keys of ctx.inputs / ctx.ambient; the
// type is kept as written when it has no such key.)
type Relaxed<C, Deep extends boolean> = C extends unknown
  ? [
      ReqUndefKeys<C> | (Deep extends true ? NestedRelaxKeys<C> : never),
    ] extends [never]
    ? C
    : {
          [K in keyof C as K extends ReqUndefKeys<C> ? never : K]: RelaxedAt<
            C,
            K,
            Deep
          >;
        } & {
          [K in ReqUndefKeys<C>]?: RelaxedAt<C, K, Deep>;
        } extends infer M
      ? { [K in keyof M]: M[K] }
      : never
  : never;
type RelaxedAt<C, K extends keyof C, Deep extends boolean> = Deep extends true
  ? K extends LifecycleObjKey
    ? Relaxed<C[K], false>
    : C[K]
  : C[K];
// (undefined first: most keys don't take it, and need no Pick)
type ReqUndefKeys<C> = keyof {
  [K in keyof C as undefined extends C[K]
    ? IsAny<C[K]> extends true
      ? never
      : {} extends Pick<C, K>
        ? never
        : K
    : never]: 0;
};
type NestedRelaxKeys<C> = keyof {
  [K in keyof C & LifecycleObjKey as [
    ReqUndefKeys<Exclude<C[K], undefined>>,
  ] extends [never]
    ? never
    : K]: 0;
};
// An inline stage typed with a union context (see Normalized) reads only
// the keys each member really has: the optional undefined keys added to a
// member for the others' keys require nothing.
type DeNormalized<C> =
  IsUnion<C> extends true
    ? C extends unknown
      ? { [K in keyof C as OptUndefined<C, K> extends true ? never : K]: C[K] }
      : never
    : C;
type OptUndefined<C, K extends keyof C> =
  {} extends Pick<C, K> ? ([C[K]] extends [undefined] ? true : false) : false;
// never / boolean-only / non-object → {} (one never would annihilate a
// context intersection)
export type ObjOr<T> = [T] extends [never] ? {} : [T] extends [object] ? T : {};
// A member typed `Record<string, never>` (typescript-eslint's suggestion
// for an empty object type) can only be `{}`: read it as `{}`, not as an
// index signature that would hold every key.
type NoEmptyIndex<T> = T extends unknown
  ? string extends keyof T
    ? [T[string & keyof T]] extends [never]
      ? {}
      : T
    : T
  : never;
// An authorization stage's contribution, as `authorizationPassed` reads it:
// an object passes and contributes its keys, `true` passes and contributes
// nothing (`{}`), and anything else (`false`, `''`, `0`, `0n`, null,
// undefined, any other primitive) denies, so no later stage runs. Thus
// `token && { principal }`, typed `'' | undefined | { principal }`,
// provides `principal`, and `{ scope } | true` provides it only in some
// results.
export type AuthContrib<T> =
  | ObjOr<NoEmptyIndex<Extract<Awaited<T>, object>>>
  | (true extends Awaited<T> ? {} : never);
// What spreading a stage's result into the context adds: an object's keys;
// any other value adds none (a loader's falsy result, which the lifecycle's
// `|| {}` reads as `{}`, or an execute result that isn't an object). So a
// loader's `X | undefined`, or `id && { doc }` (typed `'' | { doc }`), is
// `X | {}`.
export type SpreadContrib<T> = [Exclude<T, object>] extends [never]
  ? ObjOr<NoEmptyIndex<T>>
  : ObjOr<NoEmptyIndex<Extract<T, object>>> | {};
type LoadContrib<T> = SpreadContrib<Awaited<T>>;
// `never` is not empty: a contradictory requirement must survive the fold.
type IsEmpty<T> = [T] extends [never]
  ? false
  : [
        T extends unknown ? (keyof T extends never ? true : false) : never,
      ] extends [true]
    ? true
    : false;
// Right-wins merge of two contribution types (left keys a right key shadows
// are dropped).
type RW<A, B> =
  IsEmpty<B> extends true ? A : IsEmpty<A> extends true ? B : RWEach<A, B>;
// (each member of a union B on its own: a key that only some members
// return replaces A's in those members only)
type RWEach<A, B> = B extends unknown
  ? [keyof A & keyof B] extends [never]
    ? A & B
    : OmitOver<A, keyof B> & B
  : never;
// (Omit, but of a type with a string index signature, which Omit reduces
// to the index signature, dropping its declared keys: those are kept.)
type OmitOver<A, K extends PropertyKey> = string extends keyof A
  ? { [P in keyof A as P extends K ? never : P]: A[P] }
  : Omit<A, K>;
// What a stage sees after an earlier context A and a later stage kind's
// contribution B: at run time the later value replaces the earlier one
// (right wins). Per member of either union (a `{ … } | {}` return keeps A's
// value in its `{}` member).
type Over<A, B> = [B] extends [never]
  ? A
  : // (no key in common: nothing to replace)
    [KeysOfAny<B> & KeysOfAny<A>] extends [never]
    ? A & B
    : B extends unknown
      ? [keyof B] extends [never]
        ? A
        : [keyof B & KeysOfAny<A>] extends [never]
          ? A & B
          : OmitEach<A, keyof B> & B
      : never;
type OmitEach<A, K extends PropertyKey> = A extends unknown
  ? Omit<A, K>
  : never;
// Two stages' context needs, both of which the context must meet.
// An intersection reads a key typed `any` in one need as `any` whatever
// the other need's type there (`{ role: 'admin' } & any` is any), so a
// stage that reads ctx.inputs as any (a helper's context, a stage that
// only passes the key on) would erase another stage's requirement of the
// key's type. Such a key is merged instead: the other need's type wins
// (also below the top level), and a key both read as any stays any (it
// must still be provided).
type NeedAnd<A, B> =
  IsEmpty<B> extends true
    ? A
    : IsEmpty<A> extends true
      ? B
      : [AnyClash<A, B>] extends [never]
        ? A & B
        : MergeNeed<A, B>;
// The keys both needs read where one of them reads any (at the key, or
// below it, down to a few levels).
type AnyClash<A, B, D extends 0[] = []> = D['length'] extends 4
  ? never
  : {
      [K in keyof A & keyof B]-?: IsAny<A[K]> extends true
        ? IsAny<B[K]> extends true
          ? never
          : K
        : IsAny<B[K]> extends true
          ? K
          : [
                PlainObj<Exclude<A[K], undefined>>,
                PlainObj<Exclude<B[K], undefined>>,
              ] extends [true, true]
            ? [
                AnyClash<
                  Exclude<A[K], undefined>,
                  Exclude<B[K], undefined>,
                  [...D, 0]
                >,
              ] extends [never]
              ? never
              : K
            : never;
    }[keyof A & keyof B];
// (Homomorphic in A & B: a key is optional only where both needs read it
// optional.)
type MergeNeed<A, B, D extends 0[] = []> = {
  [K in keyof (A & B)]: K extends AnyClash<A, B, D>
    ? MergeVal<A[K & keyof A], B[K & keyof B], D>
    : (A & B)[K];
};
type MergeVal<X, Y, D extends 0[]> =
  IsAny<X> extends true
    ? Y
    : IsAny<Y> extends true
      ? X
      :
          | MergeNeed<Exclude<X, undefined>, Exclude<Y, undefined>, [...D, 0]>
          | (undefined extends X
              ? undefined extends Y
                ? undefined
                : never
              : never);
type KnownKeys<T> = {
  [K in keyof T as string extends K
    ? never
    : number extends K
      ? never
      : symbol extends K
        ? never
        : K]: T[K];
};
type IsIndexKey<K> = string extends K
  ? true
  : number extends K
    ? true
    : symbol extends K
      ? true
      : false;
// The part of a later stage's need C that the earlier same-kind
// contributions Av don't provide with a compatible type. (Av may be a
// union: a key only some members have is provided for a stage that reads
// it optional, or as `| undefined`, which handles the results without it;
// one that reads it as always set still needs it, from a stage of an
// earlier kind: see PartMarks for its sentence.)
type Missing<C, Av> =
  IsAny<C> extends true
    ? {}
    : [Av] extends [Required<C>]
      ? {}
      : {
          [K in keyof C as K extends keyof Av
            ? [Av[K]] extends [C[K]]
              ? never
              : K
            : K extends KeysOfAny<Av>
              ? {} extends Pick<C, K>
                ? never
                : undefined extends C[K]
                  ? never
                  : K
              : K]: C[K];
        };
// `has` markers (not stage keys): a key a later stage reads as always set
// that the earlier stages of its kind (G after S) provide in only some
// results, `~part <stage>: <key>`, so that the sentence names them.
type PartMarks<S extends St, G extends St> =
  | (Both<S, G, 'preAuthorize'> extends true
      ? PartMark<'preAuthorize', G['iPre'], S['pre']>
      : never)
  | (Both<S, G, 'loadResources'> extends true
      ? PartMark<'loadResources', G['iLoad'], S['load']>
      : never)
  | (Both<S, G, 'finalAuthorize'> extends true
      ? PartMark<'finalAuthorize', G['iFinal'], S['final']>
      : never);
// (An execute added after a redactor that was composed with an earlier
// execute's result, as an inferred one is: for RedInMsg's sentence, and
// HipResponseBody's unknown.)
type AddedExec<S extends St, G extends St> =
  In<'execute', G['has']> extends true
    ? In<'execute', S['has']> extends true
      ? In<'redactResponse', S['has']> extends true
        ? RedMarked<S> extends true
          ? KeptRedMark
          : never
        : never
      : never
    : never;
// (Two redactors composed: the composed one answers a falsy output with {}
// (`out || {}`, see index.ts). `resp` stays the last one's output; the
// composed redactor's type in PipeResult (StageFns) is OrEmpty of it, so
// HipResponseBody, and a redactor reused by reference, say what may be
// sent.)
type ChainedRed<S extends St, G extends St> =
  Both<S, G, 'redactResponse'> extends true
    ? ChainedRedMark | AsyncRedMark<S['resp']>
    : never;
type ChainedRedMark = '~redactResponse chained';
// A redactor typed in an earlier pipe (or an earlier HTPipe argument) gives
// HipResponseBody unknown once a stage that runs before it and can feed it
// (FeedKey) is replaced, added or left out: its declared return type was
// worked out from that pipe's context, and an inferred execute or redactor
// that passes context on (`c => c.user`, a rest-spread) sends whatever the
// new stages give it. Here, G adds such a stage after S's redactor, or G is
// a pipe whose redactor gets S's stages, or S's redactor (even a RedFree
// one: G's redactor takes its output), before its own. (A redactor written
// in that later call is typed against the new pipe; one chained after a
// stale one still takes its output, so stays unknown. Both are checked:
// with a redactor on each side, G's still gets S's stages.)
type StaleRed<S extends St, G extends St> =
  | (In<'redactResponse', S['has']> extends true
      ? [Extract<G['has'], FeedKey>] extends [never]
        ? never
        : RedFree<S> extends true
          ? never
          : StaleRedMark
      : never)
  | (FixedRedMark extends G['has']
      ? [Extract<S['has'], FeedKey | 'redactResponse'>] extends [never]
        ? never
        : StaleRedMark
      : never);
type StaleRedMark = '~redactResponse stale';
// (A pipe argument's redactor, typed in the call that made the pipe: see
// ArgStateOf1. Only while it isn't free of the context.)
type FixedRedMark = '~redactResponse fixed';
type FeedKey =
  | 'extractAmbient'
  | 'extractInputs'
  | 'sanitizeInputs'
  | 'preAuthorize'
  | 'loadResources'
  | 'finalAuthorize'
  | 'execute';
// A redactor whose `unsafe` parameter is unknown or any, as
// RedactResponseWithZod's is, and which reads no context: its return type
// can't come from the stages before it (a schema's output, which strips
// unknown keys), so it stays what it says.
type RedFree<S extends St> = unknown extends S['iRedIn']
  ? [keyof S['iRedCtx']] extends [never]
    ? true
    : false
  : false;
type PartMark<Stage extends string, C, Av> = [PartKeys<C, Av>] extends [never]
  ? never
  : `~part ${Stage}: ${Str<PartKeys<C, Av>>}`;
type In<K extends string, H extends string> = K extends H ? true : false;
type FirstStr<T extends string[]> = T extends [
  infer H extends string,
  ...infer R extends string[],
]
  ? [H] extends [never]
    ? FirstStr<R>
    : H
  : never;

// Sanitizers CHAIN (right consumes left's output): slice style keeps the
// left's named slices, full-replace style replaces them.
// (KnownKeys goes before Omit in both: Omit of a type with an index signature
// keeps only the index, so a looseObject / passthrough output would lose its
// declared keys.)
// (Per member of either output, so that a union output, such as a
// discriminated union, keeps each member's keys. A slice-style sanitizer
// keeps the named slices of a slice-style one before it only: after a
// full-replace one, it gets that output as its raw slices, and returns its
// own slices alone.)
type ChainedSanitize<L, R> = R extends unknown
  ? typeof UNSAFE_SLICES extends keyof R
    ? R & SlicesKept<L, R>
    : R
  : never;
type SlicesKept<L, R> =
  IsAny<L> extends true
    ? Omit<Omit<KnownKeys<L>, typeof UNSAFE_SLICES>, keyof KnownKeys<R>>
    : L extends unknown
      ? typeof UNSAFE_SLICES extends keyof L
        ? Omit<Omit<KnownKeys<L>, typeof UNSAFE_SLICES>, keyof KnownKeys<R>>
        : {}
      : never;
// What the checks compare an annotated stage's ctx.inputs with: the
// sanitizer's output without the slices it hands a chained sanitizer. (An
// index signature is kept: a key only it covers is provided to a reader
// that declares it optional, as for the ambient. An inline stage's view is
// InputsInline.)
type InputsOf<San> = IsAny<San> extends true ? any : InputsEach<Awaited<San>>;
// (Per member: a union output, such as a discriminated union, keeps each
// member's keys, where Omit of the whole union would keep only the keys
// every member has. A member that isn't an object, such as undefined, is
// kept as it is.)
type InputsEach<S> = S extends object
  ? { [K in keyof S as K extends typeof UNSAFE_SLICES ? never : K]: S[K] }
  : S;
// ctx.inputs as an inline stage is typed: the declared keys only. With the
// index signature, TypeScript would type any key's read as present, though
// the sanitizer may not have returned it (an annotated stage that reads one
// optional is checked against the index signature instead: InputsOf).
type InputsInline<San> =
  IsAny<San> extends true ? {} : InputsInlineEach<Awaited<San>>;
type InputsInlineEach<S> = S extends object
  ? Expand<Omit<KnownKeys<S>, typeof UNSAFE_SLICES>>
  : S;
type Expand<T> = { [K in keyof T]: T[K] } & {};
type NonStageKeys<T> = Omit<
  KnownKeys<T>,
  AllStageKeys | '~hipState' | '~stagesAfter'
>;

// ---- one fragment → state -------------------------------------------------
type Get<T, K extends string> = T extends { [P in K]: infer F extends Fn }
  ? F
  : never;
// The stage function at K, for the checks on the function itself (its
// arity, its context parameter, what it reads, a chained stage's input, an
// async preAuthorize). (A stage that may be undefined is refused before
// these checks run: see RefusedStageMsg. A key declared next to an index
// signature is read as declared; a key only the index signature covers
// isn't a declared stage.)
type GetM<T, K extends string> = T extends unknown
  ? K extends keyof T
    ? string extends keyof T
      ? K extends keyof KnownKeys<T>
        ? [Exclude<KnownKeys<T>[K], undefined>] extends [infer F extends Fn]
          ? F
          : never
        : Get<T, K>
      : [Exclude<T[K], undefined>] extends [infer F extends Fn]
        ? F
        : never
    : never
  : never;
type GetK<T, K extends string, Keep> = Keep extends true
  ? GetM<T, K>
  : Get<T, K>;
type HasK<T, K extends string> = [Get<T, K>] extends [never] ? never : K;
// The keys whose value the lifecycle calls (the stages, and etag).
type CalledKeys = AllStageKeys | 'etag';
// Stage keys a fragment has but typed `never` (not a function at all).
type NeverStageKeys<T> = {
  [K in keyof T & CalledKeys]-?: [T[K]] extends [never] ? K : never;
}[keyof T & CalledKeys];
type NeverStageMsg<T> = [NeverStageKeys<T>] extends [never]
  ? never
  : `${NeverStageKeys<T> & string} is typed never, so it is not a stage function`;
// Stage keys whose value is neither a function nor `never` (`undefined`
// still means "no stage here").
type NonFnStageKeys<T> = {
  [K in keyof T & CalledKeys]-?: [T[K]] extends [never]
    ? never
    : [Exclude<T[K], undefined>] extends [never]
      ? never
      : [Exclude<T[K], undefined>] extends [Fn]
        ? never
        : K;
}[keyof T & CalledKeys];
type NonFnStageMsg<T> = [NonFnStageKeys<T>] extends [never]
  ? never
  : OneOf<NonFnStageKeys<T>> extends infer K extends keyof T & string
    ? NonFnMsg<K>
    : never;
// (Says only what the check found: a value typed Function, a class or an
// unknown can be a function at run time, and the types can't say which.)
type NonFnMsg<K extends string> =
  `${K}'s type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage`;
// A stage the lifecycle calls with the context object (redactResponse:
// as its second argument; a functional responseMeta: the final context)
// whose parameter there can't be an object.
type CtxParamMsg<T> = FirstStr<
  [
    CtxOf<'preAuthorize', GetM<T, 'preAuthorize'>, 0>,
    CtxOf<'loadResources', GetM<T, 'loadResources'>, 0>,
    CtxOf<'finalAuthorize', GetM<T, 'finalAuthorize'>, 0>,
    CtxOf<'etag', GetM<T, 'etag'>, 0>,
    CtxOf<'execute', GetM<T, 'execute'>, 0>,
    CtxOf<'redactResponse', GetM<T, 'redactResponse'>, 1>,
    CtxOf<'responseMeta', GetM<T, 'responseMeta'>, 0>,
    ArrayCtxOf<'preAuthorize', GetM<T, 'preAuthorize'>, 0>,
    ArrayCtxOf<'loadResources', GetM<T, 'loadResources'>, 0>,
    ArrayCtxOf<'finalAuthorize', GetM<T, 'finalAuthorize'>, 0>,
    ArrayCtxOf<'etag', GetM<T, 'etag'>, 0>,
    ArrayCtxOf<'execute', GetM<T, 'execute'>, 0>,
    ArrayCtxOf<'redactResponse', GetM<T, 'redactResponse'>, 1>,
    ArrayCtxOf<'responseMeta', GetM<T, 'responseMeta'>, 0>,
    IndexCtxOf<'preAuthorize', GetM<T, 'preAuthorize'>, 0>,
    IndexCtxOf<'loadResources', GetM<T, 'loadResources'>, 0>,
    IndexCtxOf<'finalAuthorize', GetM<T, 'finalAuthorize'>, 0>,
    IndexCtxOf<'etag', GetM<T, 'etag'>, 0>,
    IndexCtxOf<'execute', GetM<T, 'execute'>, 0>,
    IndexCtxOf<'redactResponse', GetM<T, 'redactResponse'>, 1>,
    IndexCtxOf<'responseMeta', GetM<T, 'responseMeta'>, 0>,
  ]
>;
// A context parameter typed with an index signature (`(ctx: Record<string,
// boolean>) => !ctx.blocked`, `Record<string, unknown>`, a zod
// `.passthrough()` object, a template-literal or number index) may read any
// key, and a key no stage provides is undefined at run time: the types
// can't check which keys it reads, so it is refused, whatever its values
// (a deny check written `!ctx.blocked` passes everyone on an `unknown` or
// `boolean | undefined` value too). Only values typed `any` opt out, as a
// context typed `any` does. (An index signature nested in the context,
// `inputs: Record<string, string>`, is a key's type like any other.)
type IndexCtxOf<Stage extends string, F, I extends 0 | 1> = [F] extends [never]
  ? never
  : IndexCtxEach<F, I> extends infer V
    ? [V] extends [never]
      ? never
      : `${Stage}'s context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; ${'declared' extends V ? 'declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out' : `declare the keys ${Stage} reads (a context typed any opts out)`}`
    : never;
// A context parameter typed as an array or tuple (an object, so the check
// above passes it, and one with a number index signature).
type ArrayCtxOf<Stage extends string, F, I extends 0 | 1> = [F] extends [never]
  ? never
  : true extends (
        F extends unknown
          ? IsAny<ParamOf<F, I>> extends true
            ? false
            : Exclude<
                  ParamOf<F, I>,
                  null | undefined
                > extends readonly unknown[]
              ? [Exclude<ParamOf<F, I>, null | undefined>] extends [never]
                ? false
                : true
              : false
          : never
      )
    ? `${Stage}'s context parameter is typed as an array, but the lifecycle passes ${Stage} one context object: type it as an object type with the keys ${Stage} reads`
    : never;
type IndexCtxEach<F, I extends 0 | 1> = F extends unknown
  ? IndexVal<Exclude<ParamOf<F, I>, null | undefined>>
  : never;
// 'declared' or 'bare' for a context type with an index signature (string,
// number, symbol or template-literal keys) whose values aren't all `any`
// (with or without declared keys next to it), else never.
type IndexVal<P> =
  IsAny<P> extends true
    ? never
    : P extends object
      ? [IndexKeysOf<P>] extends [never]
        ? never
        : IsAny<P[IndexKeysOf<P>]> extends true
          ? never
          : [keyof KnownCtxKeys<P>] extends [never]
            ? 'bare'
            : 'declared'
      : never;
// The keys of P that are index-signature keys: a key K that `{}` has
// (`{} extends Record<K, 1>`) is a pattern, not a literal.
type IndexKeysOf<P> = keyof P extends infer K
  ? K extends keyof P
    ? {} extends Record<K, 1>
      ? K
      : never
    : never
  : never;
type KnownCtxKeys<P> = {
  [K in keyof P as {} extends Record<K, 1> ? never : K]: P[K];
};
// A fragment typed with an index signature (`Record<string, F>`) may hold
// a function under any stage key, which the lifecycle calls, but which the
// types can't see: refused, so its stages are declared.
// (A template-literal index key counts where a stage key fits it:
// `${string}Authorize` may hold preAuthorize.)
type IndexFragMsg<T> =
  IsAny<T> extends true
    ? never
    : true extends (
          T extends unknown
            ? string extends keyof T
              ? true
              : CalledKeys extends infer S
                ? S extends IndexKeysOf<T>
                  ? true
                  : never
                : never
            : never
        )
      ? `this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead`
      : never;
// (A stage typed as a union of functions is refused before this: see
// RefusedStageMsg.)
type CtxOf<Stage extends string, F, I extends 0 | 1> = [F] extends [never]
  ? never
  : CtxEach<Stage, F, I>;
type CtxEach<Stage extends string, F, I extends 0 | 1> = F extends unknown
  ? NonObjCtx<Stage, ParamOf<F, I>>
  : never;
// A stage that requires more arguments than the lifecycle passes it (the
// context; redactResponse: the unsafe response and the context).
type ArityMsg<T> = FirstStr<
  [
    TooMany<'extractAmbient', GetM<T, 'extractAmbient'>, 'one'>,
    TooMany<'extractInputs', GetM<T, 'extractInputs'>, 'one'>,
    TooMany<'sanitizeInputs', GetM<T, 'sanitizeInputs'>, 'one'>,
    TooMany<'preAuthorize', GetM<T, 'preAuthorize'>, 'one'>,
    TooMany<'loadResources', GetM<T, 'loadResources'>, 'one'>,
    TooMany<'finalAuthorize', GetM<T, 'finalAuthorize'>, 'one'>,
    TooMany<'etag', GetM<T, 'etag'>, 'one'>,
    TooMany<'execute', GetM<T, 'execute'>, 'one'>,
    TooMany<'redactResponse', GetM<T, 'redactResponse'>, 'two'>,
  ]
>;
// (Flagged only if F fits neither `(a: any) => any`, which an overload or
// optional parameters can, nor a call with `never` arguments, which a
// parameter typed `never` can.)
type TooMany<Stage extends string, F, N extends 'one' | 'two'> = [F] extends [
  never,
]
  ? never
  : [F] extends [Takes<N>]
    ? never
    : true extends NeedsMore<F, N>
      ? `${Stage} requires more than ${N} argument${N extends 'one' ? '' : 's'}, but the lifecycle calls it with ${N}`
      : never;
type NeedsMore<F, N extends 'one' | 'two'> = F extends unknown
  ? [F] extends [Takes<N>]
    ? false
    : true extends AcceptsSome<NeverArgs<N>, Params<F>>
      ? false
      : true
  : never;
type Takes<N extends 'one' | 'two'> = N extends 'one'
  ? (a: any) => any
  : (a: any, b: any) => any;
type Params<F> = F extends (...a: infer A) => any ? A : never;
type NeverArgs<N extends 'one' | 'two'> = N extends 'one'
  ? [] | [never]
  : [] | [never] | [never, never];
type AcceptsSome<Args, P> = Args extends unknown
  ? [Args] extends [P]
    ? true
    : false
  : never;
// An etag stage whose result the lifecycle can't use as an entity-tag.
type EtagRetMsg<T> = 'etag' extends keyof T ? EtagRet<GetM<T, 'etag'>> : never;
type EtagRet<F> = [F] extends [never]
  ? never
  : IsAny<F> extends true
    ? never
    : IsAny<Ret<F>> extends true
      ? never
      : [Ret<F>] extends [PromiseOrSync<ETagResult>]
        ? never
        : `etag returns ${TName<Exclude<Awaited<Ret<F>>, ETagResult>>}, but an etag stage must return a string, a { value, weak } object, null or undefined`;
// redactResponse is a sync stage: the lifecycle answers a redactor's Promise
// (any thenable) with a 500, so one that returns or may return one is
// refused. (Not one whose return type is any, unknown or never. Reported at
// the call (CallProblem) and by the adapter gate (RedSyncGate), not in a
// state's problem: a redactor that returns a type parameter's type, such as
// a schema's generic output, leaves it unresolved, which would fail the
// gate's Settled.)
type RedAsyncMsg<T> = 'redactResponse' extends keyof T
  ? RedAsync<GetM<T, 'redactResponse'>> | ChainedAsync<PipeStates<T>>
  : never;
type RedAsync<F> = [F] extends [never]
  ? never
  : IsAny<F> extends true
    ? never
    : F extends (...a: any[]) => infer R
      ? RedAsyncRet<R>
      : never;
type RedAsyncRet<R> = [R] extends [never]
  ? never
  : IsAny<R> extends true
    ? never
    : [R] extends [PromiseLike<unknown>]
      ? RedAsyncSentence<'returns'>
      : // (every member has a then method: a thenable that isn't a
        // PromiseLike, as `{ then() {} }`)
        [R] extends [{ then: (...a: any[]) => unknown }]
        ? RedAsyncSentence<'returns', 'a Promise or thenable'>
        : // (a member has a then method, as `T | Promise<T>` or
          // `T | { then(): void; x: 1 }`, checked first, so that one
          // {} fits, as `Partial<T> | Promise<Partial<T>>`, is still
          // refused; or a member is one: a Promise fits it, and {}
          // doesn't)
          true extends ThenMember<R>
          ? RedAsyncSentence<'may return'>
          : ((r: R) => void) extends (r: Promise<never>) => void
            ? ((r: R) => void) extends (r: {}) => void
              ? never
              : RedAsyncSentence<'may return'>
            : never;
// (A redactor chained before another one: the composed redactor's type is
// the last one's, so an async one earlier in the chain is recorded in the
// state when they are joined (ChainedRed), for a pipe built in a generic
// wrapper, where the call couldn't check it.)
type AsyncRedMark<R> = `~redactResponse async: ${RedAsyncRet<R>}`;
type ChainedAsync<S> = S extends St
  ? S['has'] extends infer H
    ? H extends `~redactResponse async: ${infer M}`
      ? M
      : never
    : never
  : never;
// (a member that declares a then method; not one an index signature
// gives, as Record<string, any>, nor one typed any)
type ThenMember<R> = R extends unknown
  ? 'then' extends DeclaredKeys<R>
    ? IsAny<R['then' & keyof R]> extends true
      ? never
      : R['then' & keyof R] extends (...a: any[]) => unknown
        ? true
        : never
    : never
  : never;
type DeclaredKeys<R> = keyof {
  [K in keyof R as string extends K ? never : K]: 0;
};
export type RedAsyncSentence<
  V extends string,
  W extends string = 'a Promise',
> = `redactResponse ${V} ${W}, but it runs synchronously (the lifecycle answers it with a 500); return the redacted value itself; do the async work in execute`;
// An authorizer passes with true or an object and denies with a falsy
// value: one that may return a string, a number (other than '' and 0) or a
// symbol fails the request with a 500 when it does (core's
// authorizationPassed), so it is a type error rather than a check.
type AuthRetMsg<T> = FirstStr<
  [
    AuthRet<'preAuthorize', GetM<T, 'preAuthorize'>>,
    AuthRet<'finalAuthorize', GetM<T, 'finalAuthorize'>>,
  ]
>;
type AuthRet<Stage extends string, F> = [F] extends [never]
  ? never
  : IsAny<F> extends true
    ? never
    : IsAny<Ret<F>> extends true
      ? never
      : unknown extends Awaited<Ret<F>>
        ? never
        : [BadAuth<Awaited<Ret<F>>>] extends [never]
          ? [RefusedAuthObj<Awaited<Ret<F>>>] extends [never]
            ? never
            : `${Stage} may return ${RefusedAuthName<RefusedAuthObj<Awaited<Ret<F>>>>}, which the lifecycle refuses from an authorizer (the request fails with a 500); return true, false or a plain object (to pass with what it found, return it in an object: { found })`
          : `${Stage} may return ${TName<BadAuth<Awaited<Ret<F>>>>}, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)`;
// The objects authorizationPassed throws on (see core.ts): an iterable
// (array, Map, Set, generator), an Error, a thenable. (Of its objects: a
// string is an Iterable to TypeScript too.)
type RefusedAuthObj<R> = Extract<
  Exclude<Extract<R, object>, string | number | bigint | symbol>,
  Iterable<unknown> | Error | PromiseLike<unknown>
>;
// (A ReadonlyMap or ReadonlySet is matched structurally, which
// URLSearchParams and FormData also are: those, with getAll, are named
// iterables.)
type RefusedAuthName<R> = [Extract<R, readonly unknown[]>] extends [never]
  ? [
      | Extract<R, Map<unknown, unknown>>
      | Exclude<Extract<R, ReadonlyMap<unknown, unknown>>, { getAll: unknown }>,
    ] extends [never]
    ? [Exclude<Extract<R, ReadonlySet<unknown>>, { getAll: unknown }>] extends [
        never,
      ]
      ? [Extract<R, Error>] extends [never]
        ? [Extract<R, PromiseLike<unknown>>] extends [never]
          ? 'an iterable'
          : 'a thenable'
        : 'an Error'
      : 'a Set'
    : 'a Map'
  : 'an array';
type BadAuth<R> =
  | Exclude<R, object | boolean | null | undefined | void | '' | 0 | 0n>
  // a branded primitive (string & { __brand }) is an object to Exclude
  | Exclude<Extract<R, string | number | bigint | symbol>, '' | 0 | 0n>;
// What an etag stage reads (it is single-valued, kept in meta: the last
// fragment's runs), with the context execute gets.
type EtagNeed<M> = 'etag' extends keyof M ? Need<P0<GetM<M, 'etag'>>> : {};
type NonObjCtx<Stage extends string, P> =
  IsAny<P> extends true
    ? never
    : unknown extends P
      ? never
      : [P] extends [never]
        ? `${Stage}'s context parameter is typed never, but the lifecycle always calls ${Stage} with the context object`
        : [Extract<P, object>] extends [never]
          ? `${Stage}'s context parameter is not typed as an object, but the lifecycle always calls ${Stage} with the context object`
          : never;
// (Extra: a problem the caller found, reported after the fragment's own.
// Keep: the state is joined after others (an HTPipe argument): a stage's
// fields are read through GetM, as its checks are. Own: the redactor of the
// pipe T was made from, which Recomposed checks as KeptRed: see ReusedRed.)
type FromObj<
  T,
  Extra extends string = never,
  Keep = false,
  Own = never,
> = Flat<{
  ambient: [GetK<T, 'extractAmbient', Keep>] extends [never]
    ? {}
    : Ret<GetK<T, 'extractAmbient', Keep>>;
  ex: [GetK<T, 'extractInputs', Keep>] extends [never]
    ? {}
    : Ret<GetK<T, 'extractInputs', Keep>>;
  san: [GetK<T, 'sanitizeInputs', Keep>] extends [never]
    ? unknown
    : Ret<GetK<T, 'sanitizeInputs', Keep>>;
  pre: AuthContrib<Ret<GetK<T, 'preAuthorize', Keep>>>;
  load: LoadContrib<Ret<GetK<T, 'loadResources', Keep>>>;
  final: AuthContrib<Ret<GetK<T, 'finalAuthorize', Keep>>>;
  out: [GetK<T, 'execute', Keep>] extends [never]
    ? never
    : Awaited<Ret<GetK<T, 'execute', Keep>>>;
  resp: [GetK<T, 'redactResponse', Keep>] extends [never]
    ? never
    : Ret<GetK<T, 'redactResponse', Keep>>;
  has:
    | HasK<T, 'extractAmbient'>
    | HasK<T, 'extractInputs'>
    | HasK<T, 'sanitizeInputs'>
    | HasK<T, 'preAuthorize'>
    | HasK<T, 'loadResources'>
    | HasK<T, 'finalAuthorize'>
    | HasK<T, 'execute'>
    | HasK<T, 'redactResponse'>
    | ReusedRed<GetM<T, 'redactResponse'>, Own>;
  preAsync: ReturnsPromiseLike<Ret<GetM<T, 'preAuthorize'>>>;
  iRaw: P0<GetM<T, 'extractAmbient'>>;
  iEx: P0<GetM<T, 'extractInputs'>>;
  iUnsafe: P0<GetM<T, 'sanitizeInputs'>>;
  iPre: Need<P0<GetM<T, 'preAuthorize'>>>;
  iLoad: Need<P0<GetM<T, 'loadResources'>>>;
  iFinal: Need<P0<GetM<T, 'finalAuthorize'>>>;
  iExec: Need<P0<GetM<T, 'execute'>>>;
  iRedIn: P0<GetM<T, 'redactResponse'>>;
  iRedCtx: Need<P1<GetM<T, 'redactResponse'>>>;
  meta: NonStageKeys<T>;
  problem: FirstStr<
    [
      IndexFragMsg<T>,
      NeverStageMsg<T>,
      NonFnStageMsg<T>,
      ArityMsg<T>,
      CtxParamMsg<T>,
      RespMetaValMsg<MetaVal<T>>,
      EtagRetMsg<T>,
      AuthRetMsg<T>,
      Extra,
    ]
  >;
}>;

// ---- G's stages run after S's ---------------------------------------------
// (Written as nested conditionals, not a tuple of In<>s compared to
// [true, true]: the fold evaluates these for every pair of states, and the
// tuples cost about 2% of a typical handler's instantiations.)
type Both<S extends St, G extends St, K extends string> = K extends S['has']
  ? K extends G['has']
    ? true
    : false
  : false;
// A chained stage (sanitizeInputs, redactResponse) takes the previous one's
// output: its declared input must accept it.
type ChainMsg<Stage extends string, Root extends string, Need, Got> =
  IsAny<Need> extends true
    ? never
    : unknown extends Need
      ? never
      : IsAny<Got> extends true
        ? never
        : [Got] extends [ChainNeed<Need, Got>]
          ? never
          : [PlainObj<Need>, PlainObj<Got>] extends [true, true]
            ? Explain<Need, Got, Root> extends infer E
              ? E extends ['missing', infer Path extends string]
                ? Path extends `${Root}.${Str<KeysOfAny<Got>>}`
                  ? `${Stage} reads ${Path}, but the ${Stage} before it may return a result without it`
                  : `${Stage} reads ${Path}, but the ${Stage} before it returns no such key`
                : E extends [
                      'type',
                      infer Path extends string,
                      infer N,
                      infer P,
                    ]
                  ? AsBoth<
                      `${Stage} reads ${Path}`,
                      N,
                      `the ${Stage} before it returns`,
                      P
                    >
                  : E extends [
                        'index',
                        infer Path extends string,
                        infer Key extends string,
                      ]
                    ? `${Stage} reads ${Path}.${Key}, but the ${Stage} before it returns a type with an index signature, which may not have it; declare ${Key} in its result`
                    : never
              : never
            : TakesBoth<
                `${Stage} takes ${Root}`,
                Need,
                `the ${Stage} before it returns`,
                Unfit<Got, Need>
              >;
// A chained stage's declared input, as its predecessor's output is compared
// with it: an input whose keys are all optional (`(u: { dryRun?: boolean })
// => …`, which handles a result without them) is a weak type, which tsc
// refuses from a member of a union output that has none of its keys
// ({ kind: 'bank'; iban }), though that member is exactly a result without
// them; so it is compared as `& object` (not weak) when some member of the
// output has one of its keys (as a context's are: see NoWeak). (An input
// none of whose keys any member has is still refused: nothing provides
// them.)
type ChainNeed<Need, Got> =
  PlainObj<Need> extends false
    ? Need
    : IsWeak<Need> extends true
      ? WeakObj<Need, Got>
      : [WeakKeys<Need>] extends [never]
        ? Need
        : NoWeak<Need, Got>;
// The members of P not assignable to N (all of P if none is: P may be one
// that the caller found not assignable as a whole only through a key).
type Unfit<P, N> = [Exclude<P, N>] extends [never] ? P : Exclude<P, N>;
// A later stage of the same kind sees an earlier one's contribution in place
// of whatever else provided that key, so a key the earlier one provides with
// an incompatible type is a problem even when another stage provides it right.
// (Av may be a union: a key that only some members provide is checked
// against those members.)
type SameKindKeys<Need, Av> = {
  [K in keyof Need & KeysOfAny<Av>]-?: [ValAt<Av, K>] extends [Need[K]]
    ? never
    : K;
}[keyof Need & KeysOfAny<Av>];
// The keys a stage's declared input Need reads as always set (not
// optional, no `| undefined`) that only some members of Got have, or have
// optional.
type PartKeys<Need, Got> =
  IsAny<Got> extends true
    ? never
    : {
        [K in keyof Need & KeysOfAny<Got>]-?: {} extends Pick<Need, K>
          ? never
          : undefined extends Need[K]
            ? never
            : LackIn<Got, K> extends true
              ? K
              : never;
      }[keyof Need & KeysOfAny<Got>];
type SameKindMsg<Stage extends string, Need, Av> =
  IsAny<Need> extends true
    ? never
    : [SameKindKeys<Need, Av>] extends [never]
      ? never
      : OneOf<SameKindKeys<Need, Av>> extends infer K extends keyof Need
        ? Explain<Need[K], ValAt<Av, K>, Str<K>> extends infer E
          ? E extends ['missing', infer Path extends string]
            ? // (the earlier one returned inputs / ambient, which the
              // lifecycle reserves: name that, as ShadowMsg does)
              Path extends `${infer K extends LifecycleObjKey}.${infer Sub}`
              ? Sub extends `${string}.${string}`
                ? `${Stage} reads ctx.${Path}, but the ${Stage} before it provides no such key`
                : `${Stage} contributes ctx.${K}, but that key is reserved by the lifecycle; rename it`
              : `${Stage} reads ctx.${Path}, but the ${Stage} before it provides no such key`
            : E extends ['type', infer Path extends string, infer N, infer P]
              ? AsBoth<
                  `${Stage} reads ctx.${Path}`,
                  N,
                  `the ${Stage} before it provides`,
                  P
                >
              : E extends [
                    'index',
                    infer Path extends string,
                    infer Key extends string,
                  ]
                ? `${Stage} reads ctx.${Path}.${Key}, but the ${Stage} before it returns a type with an index signature, which may not have it; declare ${Key} in its result`
                : never
          : never
        : never;
// The problems joining G after S introduces that no later argument (and
// no fragment piped in front of the result) can fix, as a sentence:
// reported at the HTPipe call, on G's argument (see CallErr).
type PairProblem<S extends St, G extends St> = FirstStr<
  [
    Both<S, G, 'preAuthorize'> extends true
      ? SameKindMsg<'preAuthorize', G['iPre'], S['pre']>
      : never,
    Both<S, G, 'loadResources'> extends true
      ? SameKindMsg<'loadResources', G['iLoad'], S['load']>
      : never,
    Both<S, G, 'finalAuthorize'> extends true
      ? SameKindMsg<'finalAuthorize', G['iFinal'], S['final']>
      : never,
    Both<S, G, 'sanitizeInputs'> extends true
      ? ChainMsg<
          'sanitizeInputs',
          'unsafeInputs',
          G['iUnsafe'],
          SanIn<S['san']>
        >
      : never,
    Both<S, G, 'redactResponse'> extends true
      ? ChainMsg<'redactResponse', 'unsafe', G['iRedIn'], SanIn<S['resp']>>
      : never,
    // (the checks below apply only to extractor chains: most joins skip
    // them)
    [Extract<G['has'], 'extractAmbient' | 'extractInputs'>] extends [never]
      ? never
      : MorePairProblem<S, G>,
  ]
>;
type MorePairProblem<S extends St, G extends St> = FirstStr<
  [
    Both<S, G, 'extractAmbient'> extends true
      ? ExtractChainMsg<
          'extractAmbient',
          'raw',
          G['iRaw'],
          SpreadContrib<S['ambient']>
        >
      : never,
    Both<S, G, 'extractInputs'> extends true
      ? ExtractChainMsg<
          'extractInputs',
          'canonical',
          G['iEx'],
          SpreadContrib<S['ex']>
        >
      : never,
    Both<S, G, 'extractAmbient'> extends true
      ? IndexMergeMsg<
          'extractAmbient',
          SpreadContrib<S['ambient']>,
          SpreadContrib<G['ambient']>
        >
      : never,
    Both<S, G, 'extractInputs'> extends true
      ? IndexMergeMsg<
          'extractInputs',
          SpreadContrib<S['ex']>,
          SpreadContrib<G['ex']>
        >
      : never,
  ]
>;
// Two extractors' results are merged into one object, so a result typed
// with an index signature (Record<string, V>) beside another's key of a
// type V doesn't allow makes a type that no value has, which a stage that
// reads the merged object as Record<string, V> would trust (and the merge
// may replace the key with an index value, or the index values with it).
// Refused: such a result belongs under a key of its own.
type IndexMergeMsg<Stage extends string, A, B> = [
  IndexClash<A, B> | IndexClash<B, A>,
] extends [never]
  ? never
  : Str<OneOf<IndexClash<A, B> | IndexClash<B, A>>> extends infer K extends
        string
    ? `two ${Stage} stages' results are merged into one object, but one returns a type with an index signature and the other returns ${K} with a type that index signature doesn't allow; return the index-signature type under a key (${K extends 'flags' ? 'values' : 'flags'}: Record<string, …>)`
    : never;
// The keys of O whose type the string index signature of I doesn't allow.
type IndexClash<I, O> = I extends unknown
  ? string extends keyof I
    ? O extends unknown
      ? keyof {
          [K in keyof KnownCtxKeys<O> as [O[K & keyof O]] extends [
            I[string & keyof I],
          ]
            ? never
            : K]: 0;
        }
      : never
    : never
  : never;
// A later extractor gets the raw input with the earlier one's output
// spread over it, so a key the earlier one returns must have the type the
// later one reads it as.
// (Av: the earlier one's output as the composed stage reads it, a falsy
// result as {}; a key it has in only some members may be missing, and is
// then the input's own value: compared without the undefined of the
// members without it, as ExTypeKeys does for a sanitizer. Its index
// signature covers a key it doesn't declare.)
type ExtractChainMsg<Stage extends string, Root extends string, Need, Av> = [
  PlainObj<Need>,
  PlainObj<Av>,
] extends [true, true]
  ? [ExTypeKeys<Need, Av>] extends [never]
    ? [PartKeys<KnownKeys<Need>, Av>] extends [never]
      ? never
      : `${Stage} reads ${Root}.${Str<OneOf<PartKeys<KnownKeys<Need>, Av>>>}, but the ${Stage} before it may return a result without it; declare it optional in its ${Root} parameter (${Str<OneOf<PartKeys<KnownKeys<Need>, Av>>>}?: …) and handle the missing case`
    : OneOf<ExTypeKeys<Need, Av>> extends infer K extends keyof Need
      ? Explain<
          Need[K],
          LackIn<Av, K> extends true
            ? Exclude<ValAt<Av, K>, undefined>
            : ValAt<Av, K>,
          `${Root}.${Str<K>}`
        > extends infer E
        ? E extends ['missing', infer Path extends string]
          ? `${Stage} reads ${Path}, but the ${Stage} before it returns no such key`
          : E extends ['type', infer Path extends string, infer N, infer P]
            ? AsBoth<
                `${Stage} reads ${Path}`,
                N,
                `the ${Stage} before it returns`,
                P
              >
            : E extends [
                  'index',
                  infer Path extends string,
                  infer Key extends string,
                ]
              ? `${Stage} reads ${Path}.${Key}, but the ${Stage} before it returns a type with an index signature, which may not have it; declare ${Key} in its result`
              : never
        : never
      : never
  : never;
// The keys some member of B has (keyof a union is only the common ones).
type KeysOfAny<B> = B extends unknown ? keyof B : never;
// The non-stage keys, right wins; but an etag that may be undefined doesn't
// replace the one before it (at runtime it does only when it is set), so the
// etag is then either.
type MetaRW<A, B> = 'etag' extends keyof B
  ? 'etag' extends keyof A
    ? undefined extends B['etag' & keyof B]
      ? Omit<RW<A, B>, 'etag'> & {
          etag: A['etag' & keyof A] | B['etag' & keyof B];
        }
      : RW<A, B>
    : RW<A, B>
  : RW<A, B>;
// Distributes: a union state folds member by member, so every member is
// checked on its own. (A union-typed argument is refused, see ArgRefused;
// what remains are unions whose members are assignable to each other, which
// IsUnion reads as one type.)
export type Join<S extends St, G extends St> = S extends unknown
  ? G extends unknown
    ? JoinPlain<S, G>
    : never
  : never;
// Two extractors of a kind compose into one that reads each one's result
// as `out || {}` and merges them (`{ ...left, ...right }`, see HTPipe), so
// a falsy result (`session && { readOnly }`, `X | undefined`) contributes
// nothing: each side is read as SpreadContrib reads a loader's. (A single
// extractor's result is the stage's output as it is.)
type ComposedOut<A, B> = RW<SpreadContrib<A>, SpreadContrib<B>>;
type JoinedOut<S extends St, G extends St, K extends string, A, B> =
  Both<S, G, K> extends true ? ComposedOut<A, B> : RW<A, B>;
type JoinPlain<S extends St, G extends St> = Flat<{
  ambient: JoinedOut<S, G, 'extractAmbient', S['ambient'], G['ambient']>;
  ex: JoinedOut<S, G, 'extractInputs', S['ex'], G['ex']>;
  san: Both<S, G, 'sanitizeInputs'> extends true
    ? ChainedSanitize<S['san'], G['san']>
    : In<'sanitizeInputs', S['has']> extends true
      ? S['san']
      : G['san'];
  pre: RW<S['pre'], G['pre']>;
  load: RW<S['load'], G['load']>;
  final: RW<S['final'], G['final']>;
  out: In<'execute', G['has']> extends true ? G['out'] : S['out'];
  // (chained, the composed redactor answers a falsy output with {}: its
  // type in PipeResult says so, see OrEmpty)
  resp: In<'redactResponse', G['has']> extends true ? G['resp'] : S['resp'];
  has:
    | S['has']
    | G['has']
    | PartMarks<S, G>
    | AddedExec<S, G>
    | ChainedRed<S, G>
    | StaleRed<S, G>;
  preAsync: S['preAsync'] extends true ? true : G['preAsync'];
  // a later extractor sees `{ ...raw, ...earlierOut }`
  iRaw: Both<S, G, 'extractAmbient'> extends true
    ? S['iRaw'] & Omit<G['iRaw'], keyof S['ambient']>
    : In<'extractAmbient', S['has']> extends true
      ? S['iRaw']
      : G['iRaw'];
  iEx: Both<S, G, 'extractInputs'> extends true
    ? S['iEx'] & Omit<G['iEx'], keyof S['ex']>
    : In<'extractInputs', S['has']> extends true
      ? S['iEx']
      : G['iEx'];
  iUnsafe: In<'sanitizeInputs', S['has']> extends true
    ? S['iUnsafe']
    : G['iUnsafe'];
  iPre: NeedAnd<S['iPre'], Missing<G['iPre'], S['pre']>>;
  iLoad: NeedAnd<S['iLoad'], Missing<G['iLoad'], S['load']>>;
  iFinal: NeedAnd<S['iFinal'], Missing<G['iFinal'], S['final']>>;
  iExec: NeedAnd<S['iExec'], G['iExec']>;
  iRedIn: In<'redactResponse', S['has']> extends true
    ? S['iRedIn']
    : G['iRedIn'];
  iRedCtx: NeedAnd<S['iRedCtx'], G['iRedCtx']>;
  meta: MetaRW<S['meta'], G['meta']>;
  // Every problem found so far: CallErr reports G's at its argument, and
  // the result's hipthrusts_broken_pipe mark (see ResultOf) carries them
  // to wherever the result is used.
  problem: FirstStr<[S['problem'], G['problem'], PairProblem<S, G>]>;
}>;
// ---- the phantom ----------------------------------------------------------
// A type-only property (nothing at runtime), so `{ ...pipe }` keeps it.
export declare class HipPipeState<S> {
  private constructor();
  readonly '~hipState': S;
}
// (An optional key, so a plain function is still assignable where a pipe's
// is expected. O is the redactor's origin, RedOrigin: what the pipe it was
// typed in gives it, its `unsafe` value and the context. A spread,
// Object.assign, a rest that leaves the redactor out, or a reference
// (`redactResponse: Me.redactResponse`) moves the function to other stages,
// and its brand with it, whichever spread wins the phantom. A branded
// redactor is read with the phantom's state only while its origin is that
// state's (OwnRed compares the whole branded type, origin included; KeptRed
// then checks the stages before it): anywhere else it is stale
// (ReusedRed). Two pipes collide only if what they give the redactor has
// the same declared types, so it is typed by what those types allow.)
/** Type-only brand on a pipe's redactResponse, naming the context it was typed in; see https://github.com/trycatchal/hipthrusts/blob/main/docs/adapters.md#a-redactor-typed-in-an-earlier-pipe. */
export interface HipRedactor<O = unknown> {
  readonly '~hipRedactor'?: O;
}
// (What a redactor typed in state S was typed against: the execute result it
// takes, then everything BeforeExec builds its context from:
// extractAmbient's, sanitizeInputs', preAuthorize's, loadResources' and
// finalAuthorize's outputs, and which of extractAmbient and sanitizeInputs
// there are, since only those put `ambient` and `inputs` on the context (no
// extractAmbient gives `{}`, as one declared `{}` does; no sanitizeInputs
// gives unknown, as `(u: unknown) => u` does). `defer` is always there.
// Last, whether it was already stale there (StaleRedMark, KeptRedMark): a
// stale redactor reused by reference in a pipe whose own redactor has the
// same types would otherwise read as that pipe's own, and precise again.
// Labelled so a hover names each member; resolved through a conditional so
// it prints as the tuple, not the alias.)
type RedOrigin<S extends St> = S extends unknown
  ? [
      result: S['out'],
      ambient: S['ambient'],
      inputs: S['san'],
      preAuthorize: S['pre'],
      resources: S['load'],
      finalAuthorize: S['final'],
      keys: Extract<S['has'], 'extractAmbient' | 'sanitizeInputs'>,
      stale: Extract<S['has'], StaleRedMark | KeptRedMark>,
    ]
  : never;
// (A redactor reused where it isn't the phantom's own (its brand, origin
// included, isn't OwnRed's, even when the function types match): a spread
// of another pipe over its own (`{ ...Me, ...Other }`,
// `{ ...Me, ...OtherNoRed }`, Object.assign), a plain object, or a
// reference written in a later call. Its declared return type was worked out from its first pipe's
// stages, which aren't these: HipResponseBody's unknown, unless it is free
// of the context (RedFree).)
type ReusedRed<F, Own> = [F] extends [never]
  ? never
  : true extends (
        F extends unknown
          ? '~hipRedactor' extends keyof F
            ? SameT<F, Own> extends true
              ? false
              : RedFreeFn<F> extends true
                ? false
                : true
            : false
          : never
      )
    ? StaleRedMark
    : never;
type RedFreeFn<F> =
  unknown extends P0<F>
    ? [keyof Need<P1<F>>] extends [never]
      ? true
      : false
    : false;
type OwnRed<S extends St> =
  In<'redactResponse', S['has']> extends true
    ? StageFns<S>['redactResponse']
    : never;
// A union argument is a union of states (distributive). An HTPipe result's
// phantom state is used only while its members are still exactly the ones
// that state describes; once a spread override, Object.assign or an
// intersection changed them, the state is re-read from the members (whose
// types carry everything the checks need), keeping the phantom's recorded
// problem.
export type StateOf<T> =
  T extends HipPipeState<infer S extends St>
    ? [T] extends [PipeResult<S>]
      ? [PipeResult<S>] extends [T]
        ? In<AnyMark, S['has']> extends true
          ? S
          : SameT<T, PipeResult<S>> extends true
            ? S
            : SameStages<T, S> extends true
              ? S
              : Recomposed<T, S>
        : // (T has more keys than the pipe, such as a spread or
          // Object.assign that adds responseMeta: if its stages and etag are
          // still the pipe's, so is the state, with T's non-stage keys)
          In<AnyMark, S['has']> extends true
          ? Recomposed<T, S>
          : SameStages<T, S> extends true
            ? WithMeta<S, NonStageKeys<T>>
            : Recomposed<T, S>
      : Recomposed<T, S>
    : // (No phantom, so no own redactor: Own stays never, and a branded
      // redactor here reads as reused. Passing the redactor itself as Own
      // instead changes no body type: HipResponseBody checks an object with
      // no phantom itself, without StateOf, and HTPipe, HTPipeWithInfer and
      // finishPipe over such an object still give unknown.)
      FromObj<T>;
type WithMeta<S extends St, M> = M extends object
  ? Flat<Omit<S, 'meta'> & { meta: M }>
  : never;
// StateOf, for an HTPipe argument (which is joined after the others).
type ArgStateOf1<T> =
  T extends HipPipeState<any> ? FixedRed<StateOf<T>> : FromObj<T, never, true>;
type FixedRed<S> = S extends St
  ? In<'redactResponse', S['has']> extends true
    ? RedFree<S> extends true
      ? S
      : WithHas<S, FixedRedMark>
    : S
  : S;
type SameT<A, B> =
  (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2
    ? true
    : false;
type SameStages<T, S extends St> = false extends {
  [K in keyof T & CalledKeys]: K extends keyof PipeResult<S>
    ? SameT<T[K], PipeResult<S>[K]>
    : false;
}[keyof T & CalledKeys]
  ? false
  : true;
// A pipe result whose stages were changed afterwards (a spread override,
// Object.assign): re-read from its stage types. An inline or finishPipe
// stage's type reads every key contributed before it, so dropping a
// stage that contributed one fails that stage's check. For each stage
// still taken from the pipe, `has` gets a `~composed <stage>: <key>`
// marker (not a stage key) per key its context had there, so the sentence
// says that instead of claiming the stage reads the key.
type Recomposed<T, S extends St> =
  ReplacedRefused<T, S> extends infer M extends string
    ? [M] extends [never]
      ? FromObj<T, OverMsg<T, S>, false, OwnRed<S>> extends infer R extends St
        ? [ComposedMarks<T, S>] extends [never]
          ? R
          : WithHas<R, ComposedMarks<T, S>>
        : never
      : ProblemState<M>
    : never;
// Object.assign over a stage (or an intersection type) types it as the
// pipe's stage AND the new value, though the value is only the new one.
// tsc reads an intersection of functions as an overload set, so the arity
// check (which accepts a stage if any signature takes the arguments the
// lifecycle passes) would see the pipe's signature; and a value that isn't
// a function, intersected with one, is still assignable to a function. So
// on a pipe whose stages were changed, a stage whose next-to-last
// signature takes the pipe's stage's parameters (as the pipe's stage
// intersected with a new one does; a declared overload set doesn't) has its
// arity checked on its last signature (the new value's, where inference
// reads it), and a stage type that is also a primitive is reported.
type OverMsg<T, S extends St> = FirstStr<[PrimStageMsg<T>, OverArityMsg<T, S>]>;
type OverArityKeys<T, S extends St> = {
  [K in keyof T & CalledKeys]-?: LastNeedsMore<
    GetM<T, K>,
    K extends 'redactResponse' ? 'two' : 'one'
  > extends true
    ? PipeStage<S, K> extends infer C
      ? [C] extends [never]
        ? never
        : [PrevParams<T[K]>, Params<C>] extends [Params<C>, PrevParams<T[K]>]
          ? K
          : never
      : never
    : never;
}[keyof T & CalledKeys];
type OverArityMsg<T, S extends St> = [OverArityKeys<T, S>] extends [never]
  ? never
  : OneOf<OverArityKeys<T, S>> extends infer K extends keyof T & string
    ? TooMany<
        K,
        LastSig<GetM<T, K>>,
        K extends 'redactResponse' ? 'two' : 'one'
      >
    : never;
// Whether F's last signature (one of them, for a union) requires more
// arguments than the lifecycle passes.
type LastNeedsMore<F, N extends 'one' | 'two'> = [F] extends [never]
  ? false
  : true extends (
        F extends unknown
          ? IsAny<F> extends true
            ? false
            : true extends AcceptsSome<LastArgs<N>, Params<F>>
              ? false
              : true
          : never
      )
    ? true
    : false;
type LastArgs<N extends 'one' | 'two'> = N extends 'one'
  ? [] | [any] | [never]
  : [] | [any] | [any, any] | [never] | [never, never];
// The pipe's own stage K (its etag is kept with the non-stage keys).
type PipeStage<S extends St, K extends string> = K extends S['has']
  ? K extends keyof StageFns<S>
    ? StageFns<S>[K]
    : never
  : K extends 'etag'
    ? S['meta'] extends { etag: infer E }
      ? E
      : never
    : never;
type PrevParams<F> = F extends { (...a: infer A): any; (...a: any[]): any }
  ? A
  : never;
type LastSig<F> = F extends unknown
  ? IsAny<F> extends true
    ? F
    : (...a: Params<F>) => Ret<F>
  : never;
type Primitive = string | number | boolean | bigint | symbol;
type PrimStageKeys<T> = {
  [K in keyof T & CalledKeys]-?: IsAny<T[K]> extends true
    ? never
    : [Exclude<T[K], undefined>] extends [never]
      ? never
      : [Exclude<T[K], undefined>] extends [Primitive]
        ? K
        : never;
}[keyof T & CalledKeys];
type PrimStageMsg<T> = [Extract<T[keyof T & CalledKeys], Primitive>] extends [
  never,
]
  ? never
  : [PrimStageKeys<T>] extends [never]
    ? never
    : `${OneOf<PrimStageKeys<T>> & string}'s type is a function type intersected with one that isn't (Object.assign over a stage types it as both the old stage and the new value), so the value may not be a function`;
type WithHas<S extends St, H extends string> = Flat<
  Omit<S, 'has'> & { has: S['has'] | H }
>;
type ComposedMarks<T, S extends St> =
  | Kept<T, S, 'preAuthorize', S['iPre'], Base<S>>
  | Kept<T, S, 'loadResources', S['iLoad'], BeforeLoad<S>>
  | Kept<T, S, 'finalAuthorize', S['iFinal'], BeforeFinal<S>>
  | Kept<T, S, 'execute', S['iExec'], BeforeExec<S>>
  | Kept<T, S, 'redactResponse', S['iRedCtx'], BeforeExec<S>>
  | KeptRed<T, S>
  | KeptAsync<T, S>
  | KeptMeta<T, S>;
// (An async redactor chained before the pipe's last one, in a generic
// wrapper: its mark (AsyncRedMark) stays while the composed redactor is
// kept, so the adapter gate still refuses it.)
type KeptAsync<T, S extends St> = 'redactResponse' extends keyof T
  ? 'redactResponse' extends keyof PipeResult<S>
    ? SameT<
        T['redactResponse' & keyof T],
        PipeResult<S>['redactResponse']
      > extends true
      ? Extract<S['has'], `~redactResponse async: ${string}`>
      : never
    : never
  : never;
// (A redactor kept from the pipe whose unsafe parameter is the pipe's
// execute result, as an inferred one's is: for RedInMsg's sentence, and
// HipResponseBody's unknown.)
type KeptRed<T, S extends St> = 'redactResponse' extends keyof T
  ? 'redactResponse' extends keyof PipeResult<S>
    ? SameT<
        T['redactResponse' & keyof T],
        PipeResult<S>['redactResponse']
      > extends true
      ? // (A chained one needs no mark: FromObj reads its resp from the
          // composed redactor's return type, already OrEmpty, which a
          // later PipeResult's OrEmpty leaves as it is.)
          | (RedMarked<S> extends true
              ? KeptExec<T, S> extends true
                ? never
                : KeptRedMark
              : never)
          | Extract<S['has'], StaleRedMark>
          // (stale: see StaleRed. A stage before it replaced, added or left
          // out, or the pipe's redactor was already kept across an execute)
          | (FeedChanged<T, S> extends true
              ? RedFree<S> extends true
                ? never
                : StaleRedMark
              : KeptRedMark extends S['has']
                ? StaleRedMark
                : never)
      : never
    : never
  : never;
// (Whether a stage that runs before the redactor and can feed it is not the
// pipe's own: replaced, added or left out.)
type FeedChanged<T, S extends St> = true extends {
  [K in FeedKey]: K extends keyof T
    ? K extends S['has']
      ? SameT<T[K], PipeResult<S>[K & keyof PipeResult<S>]> extends true
        ? false
        : true
      : true
    : K extends S['has']
      ? true
      : false;
}[FeedKey]
  ? true
  : false;
// (The pipe's execute, kept too: the redactor then takes the result it was
// typed for. Left out, it is marked, as an execute added later may return
// more.)
type KeptExec<T, S extends St> = 'execute' extends keyof T
  ? 'execute' extends keyof PipeResult<S>
    ? SameT<T['execute' & keyof T], PipeResult<S>['execute']>
    : false
  : false;
// (A functional responseMeta kept from the pipe: an inferred one's context
// is the whole final context, so it is marked with the keys it was composed
// with, and those the old execute's result gave it, for RespMetaMsg. One
// annotated with less reads what it declares.)
type KeptMeta<T, S extends St> = [GetM<S['meta'], 'responseMeta'>] extends [
  never,
]
  ? never
  : [P0<GetM<S['meta'], 'responseMeta'>>, FinalCtx<S>] extends [
        FinalCtx<S>,
        P0<GetM<S['meta'], 'responseMeta'>>,
      ]
    ? Need<P0<GetM<S['meta'], 'responseMeta'>>> extends infer N
      ?
          | Kept<T, S, 'responseMeta', N, FinalCtx<S>>
          | (Kept<T, S, 'responseMeta', N, FinalCtx<S>> extends never
              ? never
              : `~composed responseMeta exec: ${Str<keyof N & keyof ExecKeys<S>>}`)
      : never
    : never;
// The keys stage K was composed with (its need, minus what the pipe left
// unmet), if T's K is still the pipe's.
type Kept<T, S extends St, K extends string, Need, Before> = K extends keyof T
  ? K extends keyof PipeResult<S>
    ? [T[K], PipeResult<S>[K]] extends [PipeResult<S>[K], T[K]]
      ? `~composed ${K}: ${Str<Exclude<keyof Need, UnmetKeys<Need, Before>>>}`
      : never
    : never
  : never;
type ComposedMark<Stage extends string, K> = `~composed ${Stage}: ${Str<K>}`;
// A state that only carries a problem.
type ProblemState<M extends string> = HTPipeState<
  {},
  {},
  unknown,
  {},
  {},
  {},
  never,
  never,
  never,
  false,
  unknown,
  unknown,
  unknown,
  {},
  {},
  {},
  {},
  unknown,
  {},
  {},
  M
>;
// The state of HTPipe's argument N. A `never` argument (HTPipe throws on
// whatever value it really holds) would make the whole result `never`,
// which every adapter accepts. (An `undefined` / `null` argument, or a
// union member that is, is rejected by the overloads' parameter types.)
type NeverArgMsg<N extends number> =
  `argument ${N} is typed never, so it is not a fragment`;
// (I: what the inline stages of argument N were typed with, for
// RefusedCtx: [the state before it, its own A, Z, P, L, F], or never.)
type ArgState<T, N extends number, I = never> =
  IsAny<T> extends true ? AnyState : ArgStateOf<T, N, I>;
type ArgStateOf<T, N extends number, I> = [T] extends [never]
  ? ProblemState<NeverArgMsg<N>>
  : [AfterFirstMsg<T, N>] extends [never]
    ? ArgStateOfAny<T, N, I>
    : ProblemState<AfterFirstMsg<T, N>>;
type ArgStateOfAny<T, N extends number, I> = [NotFragMsg<T, N>] extends [never]
  ? [InlineKey<T>] extends [never]
    ? ArgStateOfFrag<T, N, I>
    : ProblemState<InlineMsg>
  : ProblemState<NotFragMsg<T, N>>;
// ---- a stagesAfter result ---------------------------------------------------
// stagesAfter(pipe, stages) returns only the stages, typed with the context
// the pipe gives them: it is marked (a type-only key, kept by a spread), so
// that it is refused where it would run without its pipe: at an adapter (or
// a core entry point), and as the first argument of HTPipe (nothing runs
// before it there). Composed after a pipe (any later HTPipe argument), the
// mark is dropped with the other non-stage keys.
export interface HipStagesAfter {
  readonly '~stagesAfter': true;
}
type AfterFirstMsg<T, N extends number> = N extends 1
  ? T extends HipStagesAfter
    ? `argument 1 is a stagesAfter result, which holds only the stages written after its pipe, so nothing would run before them here; put the pipe first: HTPipe(pipe, stagesAfter(pipe, { … }))`
    : never
  : never;
// stagesAfter's first argument: the pipe (or fragment) its stages run after.
// (One that is or may be null or undefined is reported through the call's
// `this`: intersected with the sentence, its type would be never.)
export type AfterFront<P> = Report<Ok<P, FrontProblem<P>>, FrontProblem<P>>;
export type AfterFrontThis<P> = Report<Ok<P, FrontNullish<P>>, FrontNullish<P>>;
type FrontNullish<P> =
  IsAny<P> extends true
    ? never
    : unknown extends P
      ? never
      : [Extract<P, null | undefined>] extends [never]
        ? never
        : [Exclude<P, null | undefined>] extends [never]
          ? `stagesAfter's first argument is ${TName<P>}, not a pipe or fragment (an object of stages); pass the pipe the stages run after`
          : `stagesAfter's first argument may be ${TName<Extract<P, null | undefined>>}; hipthrusts doesn't type stages after a pipe that may be missing: pass the pipe the stages run after`;
type FrontProblem<P> =
  IsAny<P> extends true
    ? never
    : unknown extends P
      ? never
      : [P] extends [never]
        ? `stagesAfter's first argument is typed never, so it is not a pipe or fragment`
        : [Extract<P, null | undefined>] extends [never]
          ? P extends HipStagesAfter
            ? `stagesAfter's first argument is a stagesAfter result, which holds only the stages written after its own pipe; pass the whole pipe they make: stagesAfter(HTPipe(pipe, stages), { … })`
            : [P] extends [readonly unknown[]]
              ? `stagesAfter's first argument is an array, not a pipe or fragment (an object of stages); pass the pipe the stages run after`
              : [P] extends [Callable]
                ? `stagesAfter's first argument is a function, not a pipe or fragment (an object of stages); pass the pipe the stages run after`
                : [P] extends [object]
                  ? never
                  : `stagesAfter's first argument is ${TName<P>}, not a pipe or fragment (an object of stages); pass the pipe the stages run after`
          : never;
type AfterHandlerMsg =
  'this handler is a stagesAfter result, or spreads one, which holds only the stages written after its pipe; compose it after its pipe with HTPipe, not by spreading it into an object: HTPipe(pipe, stagesAfter(pipe, { … }))';
type ArgStateOfFrag<T, N extends number, I> = [MarkMsg<T>] extends [never]
  ? ArgRefused<T, N, I> extends infer M extends string
    ? [M] extends [never]
      ? ArgStateOfPipe<T>
      : ProblemState<M>
    : never
  : WithProblem<ArgStateOfPipe<T>, OneOf<MarkMsg<T>> & string>;

// ---- shapes HTPipe refuses ------------------------------------------------
// Fragment and stage types whose checks took a lot of machinery and kept
// failing open, each refused with the way to write it instead: a union-typed
// argument (flag ? a : b, also of two HTPipe results), and in a fragment a
// stage that may be undefined, a stage typed as a union of functions, one
// typed any, and a context parameter that is optional or a union type.
// never when the argument is none of them. (A pipe result's own stages were
// checked when it was built: only stages a spread or Object.assign replaced
// are, in Recomposed.) Each test runs on the argument or on one stage value.
type ArgRefused<T, N extends number, I> =
  IsUnion<T> extends true
    ? UnionFragmentMsg<N>
    : T extends HipPipeState<any>
      ? never
      : string extends keyof T
        ? never // (an index signature: IndexFragMsg's)
        : HttpConfigShaped<T> extends true
          ? HttpConfigMsg
          : StagesRefused<T, keyof T & RefusedKeys, I>;
// A config typed with the exported HttpHandlerConfig (deprecated) has every
// optional stage key a stage that may be undefined, written or not: the
// sentence names the annotation, not a key the user never wrote.
type HttpConfigShaped<T> = [
  Exclude<
    'extractAmbient' | 'extractInputs' | 'loadResources' | 'etag',
    OptionalKeyOf<T>
  >,
] extends [never]
  ? true
  : false;
type OptionalKeyOf<T> = {
  [K in keyof T]-?: {} extends Pick<T, K> ? K : never;
}[keyof T];
type HttpConfigMsg =
  `${HttpConfigWhy}: drop the HttpHandlerConfig annotation, and annotate the stages`;
type HttpConfigWhy =
  "this config's type makes extractAmbient, extractInputs, loadResources and etag optional, as HttpHandlerConfig does, and hipthrusts doesn't compose a stage that may be missing";
// (At a define call, which types the stages.)
type DefineHttpConfigMsg<Name extends string> =
  `${HttpConfigWhy}: drop the HttpHandlerConfig annotation, and let ${Name} type the stages`;
// The keys the refusals look at: the stages, and a functional responseMeta
// (the adapters call it with the final context, so it is a stage too).
type RefusedKeys = CalledKeys | 'responseMeta';
export type UnionFragmentMsg<N extends number> =
  `argument ${N}'s type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)`;
// The first refused stage among the keys Ks of T, as a sentence.
type StagesRefused<T, Ks, I> = {
  [K in Ks & keyof T]-?: RefusedStageMsg<K & string, T, T[K], I>;
}[Ks & keyof T] extends infer M
  ? [M] extends [never]
    ? never
    : OneOf<M>
  : never;
// (A value typed unknown, null or undefined is not a stage function: the
// fold's own sentences say so. An optional key is a stage that may be
// undefined also where `?:` adds no undefined to its type.)
type RefusedStageMsg<K extends string, T, V, I> = K extends 'responseMeta'
  ? [Exclude<V, null | undefined>] extends [Fn]
    ? StageRefusedMsg<K, T, V, I>
    : IsAny<V> extends true
      ? StageRefusedMsg<K, T, V, I>
      : never // (a ResponseMeta object, optional or not)
  : StageRefusedMsg<K, T, V, I>;
type StageRefusedMsg<K extends string, T, V, I> =
  IsAny<V> extends true
    ? `${K} is typed any, so hipthrusts can't check it; give it a function type`
    : unknown extends V
      ? never
      : [Exclude<V, null | undefined>] extends [never]
        ? never
        : [Extract<V, null | undefined>] extends [never]
          ? T extends Record<K, unknown>
            ? [V] extends [Fn]
              ? IsUnion<V> extends true
                ? `${K}'s type is a union of functions (as from flag ? f : g); write one function that branches: ${BranchFix<K>}`
                : RefusedCtx<K, V, I>
              : never
            : MaybeMsg<K>
          : MaybeMsg<K>;
type BranchFix<K extends string> = K extends 'redactResponse'
  ? '(u, c) => (flag ? f(u, c) : g(u, c))'
  : K extends 'extractAmbient' | 'extractInputs'
    ? '(raw) => (flag ? f(raw) : g(raw))'
    : K extends 'sanitizeInputs'
      ? '(u) => (flag ? f(u) : g(u))'
      : '(c) => (flag ? f(c) : g(c))';
export type MaybeMsg<K extends string> =
  `${K} may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: ${MaybeFix<K>}`;
// The rewrite that keeps what the stage does when it is set, and does
// nothing when it isn't (per kind: what "nothing" is for it). Each compiles
// as written and types the stages after it (see maybe-stage-rewrites
// test): TypeScript types `flag ? x : {}` as {} and `flag ? x : y`, where x
// is a subtype of y, as y, so where the two branches are objects the
// rewrite declares the stage's result type. (A loader's undefined adds
// nothing, as its {} would.)
type MaybeFix<K extends string> = K extends 'preAuthorize' | 'finalAuthorize'
  ? 'branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes'
  : K extends 'loadResources'
    ? 'branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes'
    : K extends 'extractAmbient'
      ? 'branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes'
      : K extends 'extractInputs'
        ? 'branch inside it, declaring its result type, as TypeScript may type flag ? x : y as the wider of the two: (raw: Raw): Extracted | Raw => (flag ? extract(raw) : raw), or choose between two whole pipes'
        : K extends 'sanitizeInputs'
          ? 'choose between two whole pipes, or, after another sanitizer, branch inside it, declaring its result type, as TypeScript may type flag ? x : y as the wider of the two: (u: In): Out | In => (flag ? sanitize(u) : u)'
          : K extends 'redactResponse'
            ? 'branch inside it, (u) => (flag ? redact(u) : u), or choose between two whole pipes'
            : K extends 'etag'
              ? 'branch inside it, (c) => (flag ? tag(c) : undefined), or choose between two whole pipes'
              : K extends 'responseMeta'
                ? 'branch inside it, (c) => (flag ? meta(c) : {}), or choose between two whole pipes'
                : 'choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)';
// A context parameter that is optional (or `| undefined`) or a union type.
// The lifecycle passes one context object, which the checks compare with
// the parameter's type as a whole; a union parameter's members can't be
// told apart, so a stage that narrows to a member the context doesn't
// match fails open. Not refused: an inline stage's parameter typed as the
// context HTPipe gives it (a union when an earlier stage returns one, such
// as a loader's `{ doc } | {}`), whatever its members are, and an optional
// parameter with no keys (an HTPipe result's stage that reads nothing).
type RefusedCtx<K extends string, V, I> =
  CtxParamOf<K, V> extends infer P
    ? unknown extends P
      ? never
      : undefined extends P
        ? [keyof Exclude<P, undefined>] extends [never]
          ? never
          : CtxRefusedMsg<K>
        : IsUnion<P> extends true
          ? // (a union of non-objects, such as boolean: CtxParamMsg's; one
            // with an object member, such as { doc: D } | true, is refused)
            [Extract<P, object>] extends [never]
            ? [Extract<P, null>] extends [never]
              ? never
              : CtxRefusedMsg<K>
            : K extends 'responseMeta'
              ? ResponseSplit<P> extends true
                ? never
                : CtxRefusedMsg<K>
              : SameT<P, Offered<K, I>> extends true
                ? never
                : SameT<P, OfferedRaw<K, I>> extends true
                  ? never
                  : CtxRefusedMsg<K>
          : never
    : never;
// (A responseMeta's final context is a union when an etag may answer 304:
// with `response` after execute, without it on a 304. A parameter whose
// members all declare `response` is that split, which it narrows.)
type ResponseSplit<P> = [
  P extends unknown ? ('response' extends keyof P ? true : false) : never,
] extends [true]
  ? true
  : false;
type CtxParamOf<K extends string, V> = K extends
  | 'extractAmbient'
  | 'extractInputs'
  | 'sanitizeInputs'
  ? unknown
  : V extends (...a: infer A) => any
    ? K extends 'redactResponse'
      ? A extends [any, ...infer R]
        ? R extends []
          ? unknown
          : R[0]
        : unknown
      : A extends []
        ? unknown
        : A[0]
    : unknown;
// The context an inline stage of kind K was typed with (see the overloads'
// CP … CT defaults), from I.
type Offered<K extends string, I> = I extends [
  infer S,
  infer A,
  infer Z,
  infer P,
  infer L,
  infer F,
]
  ? K extends 'preAuthorize'
    ? CPreAt<S, A, Z>
    : K extends 'loadResources'
      ? CLoadAt<S, A, Z, P>
      : K extends 'finalAuthorize'
        ? CFinalAt<S, A, Z, P, L>
        : CExecAt<S, A, Z, P, L, F>
  : never;
// (finishPipe's handler: the union as it is)
type OfferedRaw<K extends string, I> = I extends [
  infer S,
  infer A,
  infer Z,
  infer P,
  infer L,
  infer F,
]
  ? K extends 'preAuthorize'
    ? CPreAtRaw<S, A, Z>
    : K extends 'loadResources'
      ? CLoadAtRaw<S, A, Z, P>
      : K extends 'finalAuthorize'
        ? CFinalAtRaw<S, A, Z, P, L>
        : CExecAtRaw<S, A, Z, P, L, F>
  : never;
export type CtxRefusedMsg<K extends string> =
  `${K}'s context parameter is optional or a union type; the lifecycle always passes ${K} one context object: type it as one object type, with the keys that may be missing optional`;
// The stages of a pipe result that a spread or Object.assign replaced
// (T's stages that aren't the pipe's own), refused as HTPipe refuses a
// fragment's. One of the stages a handler needs replaced by one that may
// be undefined gets the missing-stage sentence (branching it to pass would
// make the handler allow when it isn't set).
type ReplacedRefused<T, S extends St> = KeysRefused<T, ReplacedKeys<T, S>>;
// A hand-written config (not an HTPipe or finishPipe result) given to an
// adapter: each of its stages is refused as HTPipe refuses a fragment's.
// (An index-signature config is left to the per-stage checks.)
type HandRefused<T> = string extends keyof T
  ? never
  : SameT<T, Defined> extends true
    ? never
    : SameT<T, Defined & HasResponseMeta> extends true
      ? never
      : KeysRefused<T, keyof T & RefusedKeys>;
// What define*Handler (define*Procedure: without responseMeta) returns: its
// stages were checked against each other when it was defined, and its type
// no longer says what they read (each optional stage and responseMeta is
// typed loosely, with any contexts).
type Defined = OptionalStagesShape & HasRequiredStages;
type KeysRefused<T, Ks> =
  StagesRefused<T, Ks, never> extends infer M extends string
    ? [M] extends [never]
      ? never
      : M extends `${infer K extends RequiredStage} may be undefined (${string}`
        ? `the handler's ${K} stage may be undefined (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)`
        : M
    : never;
type RequiredStage =
  | 'sanitizeInputs'
  | 'preAuthorize'
  | 'finalAuthorize'
  | 'execute'
  | 'redactResponse';
type ReplacedKeys<T, S extends St> = {
  [K in keyof T & RefusedKeys]-?: K extends keyof PipeResult<S>
    ? SameT<T[K], PipeResult<S>[K]> extends true
      ? never
      : K
    : K;
}[keyof T & RefusedKeys];

// ---- arguments that aren't fragments -------------------------------------
// The lifecycle runs only the stages of a fragment (an object whose stage
// keys hold the stage functions), so anything else HTPipe is given would
// be dropped at run time, the checks it was meant to add included: an
// array, a function (a stage that isn't under its stage key), a primitive,
// or a fragment with a key that is neither a stage nor responseMeta (a
// misspelt stage key, such as finalAuthorise). Each is refused.
// (An argument typed unknown is one tsc couldn't infer, past the inline
// limit: the inline-limit context type reports it.)
type NotFragMsg<T, N extends number> = unknown extends T
  ? never
  : [T] extends [readonly unknown[]]
    ? `argument ${N} is an array, not a fragment (an object of stages); pass each fragment as its own argument`
    : [Extract<T, null | undefined>] extends [never]
      ? NotFragOf<T, N>
      : [Exclude<T, null | undefined>] extends [never]
        ? `argument ${N} is ${TName<T>}, not a fragment (an object of stages)`
        : FragMaybeMsg<N, TName<Extract<T, null | undefined>>>;
type FragMaybeMsg<
  N extends number,
  W extends string,
> = `argument ${N} may be ${W}; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes`;
type NotFragOf<T, N extends number> = '~uninferred' extends keyof T
  ? never
  : [T] extends [Callable]
    ? `argument ${N} is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }`
    : [T] extends [object]
      ? [keyof T] extends [never]
        ? IsUnion<T> extends true
          ? UnknownKeyMsg<T> // (members with no key in common: ArgRefused's)
          : EmptyFragMsg<N>
        : UnknownKeyMsg<T>
      : `argument ${N} is ${TName<T>}, not a fragment (an object of stages)`;
// The overloads' default for an argument's type, which tsc uses while it
// checks a call with its context-sensitive arguments (an inline stage with
// an unannotated parameter) left out: it stands for an argument whose type
// isn't inferred yet, so nothing about it is reported (a default of {}
// would read as an empty fragment, refused below).
export interface Uninferred {
  readonly '~uninferred'?: never;
}
// A fragment whose type has no keys ({}, object) has no stages to compose:
// as written it does nothing, and it is what TypeScript makes of
// `flag ? Frag : {}` when Frag is a const (subtype reduction keeps the
// supertype, {}), whose stages the lifecycle still runs when the flag is
// on, unseen by the checks.
type EmptyFragMsg<N extends number> =
  `argument ${N} is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? fragment : {} as {}, which hides the fragment's stages; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes`;
// The keys a fragment or pipe result may have besides its stages: what the
// adapters read (responseMeta), and the type-only marks of an HTPipe or
// finishPipe result (a spread of one keeps them).
type FragKey =
  | CalledKeys
  | 'responseMeta'
  | '~hipState'
  | 'hipthrusts_broken_pipe'
  | 'hipthrusts_unchecked'
  | '__hipFinishPipeError'
  | '__hipTrailingDepNotMet'
  | '~finishPipeNotInferred'
  | '~stagesAfter'
  | '~uninferred';
// (Index-signature and template-literal pattern keys are left to
// IndexFragMsg; symbol keys hold nothing the lifecycle reads.)
export type UnknownKeys<T> = keyof {
  [K in keyof T as K extends FragKey
    ? never
    : K extends string
      ? {} extends Record<K, 1>
        ? never
        : K
      : never]: 0;
};
type UnknownKeyMsg<T> = [UnknownKeys<T>] extends [never]
  ? never
  : OneOf<UnknownKeys<T>> extends infer K extends string
    ? K extends AdapterOptionKey
      ? AdapterOptionMsg<K>
      : `${K} is not a stage or responseMeta, so it would be ignored; ${[
          Closest<K>,
        ] extends [never]
          ? 'check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse), or keep other data outside the stages: { note, handler }'
          : `did you mean ${Closest<K>}?`}`
    : never;
// The adapters' options (their second argument), which a fragment can't
// hold: the lifecycle never reads them from the pipe.
type AdapterOptionKey =
  | 'onError'
  | 'afterResponse'
  | 'finally'
  | 'scheduleAfterResponse'
  | 'delegateErrors'
  | 'allowMalformedBody'
  | 'gatherContext';
type AdapterOptionMsg<K extends string> =
  `${K} is an adapter option, not a stage: pass it as the adapter's second argument, as toExpressHandler(pipe, { ${K} })`;
// The stage key (or responseMeta) a misspelt key K was most likely meant
// to be: the one it equals ignoring case, `_`, `-` and s for z
// (finalAuthorise), else the one it shares the longest prefix with, of at
// least 5 letters (execut, loadResource); never for none.
type Closest<
  K extends string,
  C extends string[] = [
    'extractAmbient',
    'extractInputs',
    'sanitizeInputs',
    'preAuthorize',
    'loadResources',
    'finalAuthorize',
    'etag',
    'execute',
    'redactResponse',
    'responseMeta',
  ],
  Best extends string = never,
  BL extends 0[] = [0, 0, 0, 0],
> = C extends [infer H extends string, ...infer R extends string[]]
  ? Norm<K> extends Norm<H>
    ? H
    : Prefix<Norm<K>, Norm<H>> extends infer L extends 0[]
      ? L extends [...BL, 0, ...0[]]
        ? Closest<K, R, H, L>
        : Closest<K, R, Best, BL>
      : never
  : Best;
type Norm<
  S extends string,
  Acc extends string = '',
> = S extends `${infer H}${infer R}`
  ? Norm<
      R,
      `${Acc}${H extends '_' | '-' ? '' : H extends 's' | 'S' ? 'z' : Lowercase<H>}`
    >
  : Acc;
type Prefix<
  A extends string,
  B extends string,
  N extends 0[] = [],
> = A extends `${infer H}${infer RA}`
  ? B extends `${H}${infer RB}`
    ? Prefix<RA, RB, [...N, 0]>
    : N
  : N;
// A result built from an `any` fragment stays unchecked when it is piped
// again, also after a spread or Object.assign changed its stages.
type ArgStateOfPipe<T> = T extends UncheckedPipe
  ? StateOf<T> extends infer S extends St
    ? WithHas<S, AnyMark>
    : never
  : ArgStateOf1<T>;
type WithProblem<S, M extends string> = S extends St
  ? Flat<Omit<S, 'problem'> & { problem: M }>
  : never;
type ArraySpreadMsg =
  "HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple";
export type FoldAll<Ts extends readonly unknown[], U = false> =
  FoldSteps<Ts, U> extends infer S extends St ? S : never;
// (Each step's state is passed on as the Step type, not resolved first with
// `extends infer N extends St`: in a generic function's exported pipe, a
// declaration file prints the result's type, and printing that form, with
// the steps before the type parameter's argument resolved, ran out of
// memory.)
type FoldSteps<Ts, U, S = Init, I extends 0[] = [0]> = Ts extends readonly []
  ? S
  : Ts extends readonly [infer H, ...infer R]
    ? FoldSteps<
        R,
        U,
        U extends true ? StepU<S, H, I['length']> : Step<S, H, I['length']>,
        [...I, 0]
      >
    : S extends St
      ? Join<S, ProblemState<ArraySpreadMsg>>
      : never;

type AnyMark = '~any';
// An argument typed `any` is accepted by HTPipe, as in 1.x: it may have
// every stage and contribute anything, so it brings no problem, and the
// stages after it find every key they read provided. Its `~any` marker (not
// a stage key) gives the result a hipthrusts_unchecked key, so that every
// entry point that runs a handler rejects it (see UncheckedMsg).
export type AnyState = HTPipeState<
  any,
  any,
  any,
  any,
  any,
  any,
  any,
  any,
  AllStageKeys | AnyMark,
  false,
  unknown,
  unknown,
  unknown,
  {},
  {},
  {},
  {},
  unknown,
  {},
  {},
  never
>;

// ---- problems reported at the HTPipe call ------------------------------
// What argument N (type T, state G) brings that no later argument and no
// re-pipe can fix: its own problem (a stage typed never or not a
// function, one with a required parameter the lifecycle never passes or a
// context parameter that can't be an object, a failed HTPipe result's), or
// a chain / same-kind clash with the arguments before it.
type CallProblemOne<S extends St, G extends St> = FirstStr<
  [G['problem'], PairProblem<S, G>]
>;
// X: argument N's inline-typing parameters [A, Z, P, L, F] (see the
// overloads); with S, what its inline stages were typed with. For an
// argument with none (HTPipe's, the fold's), they are read from T's own
// stages' returns: what stagesAfter would have typed its stages with.
type Inl<S, X, T> = [X] extends [never]
  ? [
      S,
      RetOf<T, 'extractAmbient'>,
      RetOf<T, 'sanitizeInputs'>,
      RetOf<T, 'preAuthorize'>,
      RetOf<T, 'loadResources'>,
      RetOf<T, 'finalAuthorize'>,
    ]
  : X extends [infer A, infer Z, infer P, infer L, infer F]
    ? [S, A, Z, P, L, F]
    : never;
type RetOf<T, K extends string> = K extends keyof T
  ? T[K] extends (...a: any[]) => infer R
    ? R
    : never
  : never;
// The refusal of finishPipe's handler T (after a pipe of state S), if any:
// it is reported before the handler's trailing problems (finish-pipe.ts).
export type HandlerRefused<S, T, X> = S extends St
  ? ArgRefused<T, 2, Inl<S, X, T>>
  : never;
type CallProblem<S, T, N extends number, X = never> = S extends St
  ? ArgState<T, N, Inl<S, X, T>> extends infer G
    ? G extends St
      ? FirstStr<[CallProblemOne<S, G>, RedAsyncMsg<T>]>
      : never
    : never
  : never;
// The call-site checks below report problem P (a union of sentences, or
// never) for an argument of type T. When T is a type parameter (a generic
// wrapper forwarding its own fragment: `<T extends object>(frag: T) =>
// HTPipe(San, frag)`), tsc can't resolve the check, and relates the call's
// `this` / argument to the unresolved conditional type. It then skips the
// HipError branch only if the check, with every type parameter replaced
// by a wildcard `any`, is not `[never]`; Ok is written so that it then
// gives 'ok' (`T extends unknown ? …` short-circuits to the wildcard, and
// `[0]` is assignable to it), so such a call is accepted, as on 1.x, and
// the check happens where the wrapper is called with a concrete type. For
// a concrete T, Ok is never exactly when P isn't (or T is never).
type Report<Ok, P> = [Ok] extends [never]
  ? HipError<OneOf<P> & string>
  : unknown;
type Ok<T, P> = [0] extends [T extends unknown ? Zero<P> : never]
  ? 'ok'
  : never;
type Zero<P> = [P] extends [never] ? 0 : never;

// Intersected into argument N's parameter type: unknown, or the sentence.
// (Not for a union-typed argument: tsc would elaborate the mismatch against
// one member's type and never print the sentence; the result's
// hipthrusts_broken_pipe mark still reports it where the pipe is used.)
export type CallErr<S, T, N extends number, X = never> = Report<
  Ok<T, IsUnion<T> extends true ? never : CallProblem<S, T, N, X>>,
  CallProblem<S, T, N, X>
>;
// The overloads' `this` type: unknown, or the sentence of a problem no
// argument's parameter type can report: a union-typed argument's refusal
// (as a parameter type, its mismatch is explained member by member, without
// the sentence) and a never-typed argument (which every parameter type
// accepts). A plain call's `this` is void, so tsc reports the sentence on
// the call itself (TS2684, at the HTPipe name).
// (Ts: all the call's arguments, for a union-typed argument's refusal.)
export type CallThis<
  S,
  T,
  N extends number,
  X = never,
  Ts extends unknown[] = [],
> = Report<
  Ok<Ts[number] | T, ThisProblem<S, T, N, X, Ts>>,
  ThisProblem<S, T, N, X, Ts>
>;
type ThisProblem<S, T, N extends number, X, Ts extends unknown[]> = [
  S,
] extends [St]
  ? FirstStr<[ThisArgs<Ts>, ThisP<Step<S, T, N, X>['problem']>]>
  : never;
// The first union-typed argument's own refusal (a union of fragments, or
// one that may be undefined; not one a pipe result carries from its own
// call, which its use reports).
type ThisArgs<Ts, I extends 0[] = [0]> = Ts extends [infer H, ...infer R]
  ? ThisArg<H, I['length']> extends infer M
    ? [M] extends [never]
      ? ThisArgs<R, [...I, 0]>
      : M
    : never
  : never;
type ThisArg<T, N extends number> =
  IsUnion<T> extends true
    ? Extract<
        ArgState<T, N>['problem'],
        UnionFragmentMsg<N> | FragMaybeMsg<N, string>
      >
    : never;
// The same for the past-the-inline-limit overload, whose parameters report
// nothing: so any problem its fold finds.
// (Ts[number]: a union of the argument types, which is the wildcard when
// one of them is.)
export type CallThisAll<Ts extends readonly unknown[]> = Report<
  Ok<Ts[number], AnyP<FoldAll<Ts>['problem']>>,
  AnyP<FoldAll<Ts>['problem']>
>;
// A fold's problem (never for none; an `any` or `string` one, from an
// argument typed `any`, isn't a sentence).
type AnyP<P> = IsAny<P> extends true ? never : string extends P ? never : P;
type ThisP<P> = Extract<AnyP<P>, NeverArgMsg<number>>;
// For the tests: the sentence a call reports on its arguments (CallErr's,
// argument by argument), or unknown.
export type FoldErr<
  Ts extends readonly unknown[],
  S extends St = Init,
  I extends 0[] = [0],
> = Ts extends readonly []
  ? unknown
  : Ts extends readonly [infer H, ...infer R]
    ? [CallProblem<S, H, I['length']>] extends [never]
      ? Join<
          S,
          ArgState<H, I['length'], Inl<S, never, H>>
        > extends infer N extends St
        ? FoldErr<R, N, [...I, 0]>
        : unknown
      : HipError<OneOf<CallProblem<S, H, I['length']>> & string>
    : HipError<ArraySpreadMsg>;

// ---- what an HTPipe result looks like -------------------------------------
type PreOut<S extends St> =
  IsEmpty<S['pre']> extends true ? boolean : S['pre'] | false;
type FinalOut<S extends St> =
  IsEmpty<S['final']> extends true ? boolean : S['final'] | false;
// A stage that requires nothing may be called with no argument (as the
// zero-parameter functions it came from could) or with a context (as the
// lifecycle calls it). One that reads a key, also an optional one, takes
// the context: re-read from this type (a spread override, Object.assign),
// an optional parameter would read as needing nothing. So does one whose
// input {} doesn't fit (a raw request typed string | { q: boolean }, which
// has no key every member has): its `| undefined` would fit neither
// way.
type Arg<N> = unknown extends N
  ? [arg?: unknown]
  : [keyof N] extends [never]
    ? {} extends N
      ? [context?: N]
      : [context: N]
    : [context: N];
interface StageFns<S extends St> {
  extractAmbient: (...raw: Arg<S['iRaw']>) => S['ambient'];
  extractInputs: (...canonical: Arg<S['iEx']>) => S['ex'];
  sanitizeInputs: (...unsafeInputs: Arg<S['iUnsafe']>) => S['san'];
  preAuthorize: (
    ...context: Arg<S['iPre']>
  ) => S['preAsync'] extends true ? PreOut<S> | Promise<PreOut<S>> : PreOut<S>;
  loadResources: (...context: Arg<S['iLoad']>) => PromiseOrSync<S['load']>;
  finalAuthorize: (...context: Arg<S['iFinal']>) => PromiseOrSync<FinalOut<S>>;
  execute: (...context: Arg<S['iExec']>) => PromiseOrSync<S['out']>;
  redactResponse: ((
    unsafe: S['iRedIn'],
    ...context: Arg<S['iRedCtx']>
  ) => ChainedRedMark extends S['has'] ? OrEmpty<S['resp']> : S['resp']) &
    HipRedactor<RedOrigin<S>>;
}
// Resolved through a conditional so the result carries no alias: it prints
// as its stage surface (`{ preAuthorize: (context: …) => …; … }`), the way a
// hand-written handler would, with the opaque phantom last.
export type PipeResult<S extends St> = S extends unknown
  ? In<AnyMark, S['has']> extends true
    ? { [K in S['has'] & keyof StageFns<S>]: StageFns<S>[K] } & S['meta'] &
        HipPipeState<S> &
        UncheckedPipe
    : { [K in S['has'] & keyof StageFns<S>]: StageFns<S>[K] } & S['meta'] &
        HipPipeState<S>
  : never;
// Marks a pipe result built from a fragment typed `any`. A real (type-only)
// key, like hipthrusts_broken_pipe's, so a spread keeps it.
export interface UncheckedPipe {
  readonly hipthrusts_unchecked: true;
}

// ---- what each stage sees -------------------------------------------------
// Gate view: an `any` sanitizer output satisfies any `inputs` need.
type Base<S extends St> = (In<'extractAmbient', S['has']> extends true
  ? { ambient: S['ambient'] }
  : {}) &
  (In<'sanitizeInputs', S['has']> extends true
    ? { inputs: InputsOf<S['san']> }
    : {}) &
  HasDefer;
// Contextual view (finishPipe trailing stages, inline arguments): an `any`
// sanitizer output gives ctx.inputs `{}`. A union state (a union-typed pipe)
// gives a union of contexts, so a stage can only read what every member
// provides.
export type CtxBase<S extends St> = S extends unknown
  ? (In<'extractAmbient', S['has']> extends true
      ? { ambient: S['ambient'] }
      : {}) &
      (In<'sanitizeInputs', S['has']> extends true
        ? { inputs: InputsInline<S['san']> }
        : {}) &
      HasDefer
  : never;
// (a later kind's key replaces an earlier kind's, as the lifecycle spreads
// each stage's result over the context: see Over. A stage may not return
// the lifecycle's own `inputs`, `ambient` or `defer`: ShadowMsg refuses
// it, and the lifecycle answers a 500.)
type BeforeLoad<S extends St> = Over<Base<S>, S['pre']>;
type BeforeFinal<S extends St> = Over<BeforeLoad<S>, S['load']>;
type BeforeExec<S extends St> = Over<BeforeFinal<S>, S['final']>;
export type PipeExec<S extends St> =
  In<'execute', S['has']> extends true ? S['out'] : never;
export type PipeRedacted<S extends St> =
  In<'redactResponse', S['has']> extends true ? S['resp'] : never;

// ---- the adapter gate: a handler's first problem, as a sentence ------------
// The adapters' argument constraint (HipAdapterGate below) is, for an HTPipe
// / finishPipe result with a problem, ONLY this object, so tsc reports
//   Argument of type '<the pipe>' is not assignable to parameter of type
//   '{ hipthrusts_error: "hipthrusts: <sentence>"; }'.
export type HipError<M extends string> = M extends unknown
  ? { hipthrusts_error: `hipthrusts: ${M}` }
  : never;

export type Str<K> = K extends string | number ? `${K}` : 'symbol';

// "X reads K as N, but Y provides it as P", for a read whose type isn't
// assignable from what is provided; when the two short names are the same
// (two object types, say), naming them would say nothing, so the sentence
// says the types don't fit instead.
type AsBoth<
  Reads extends string,
  N,
  Gives extends string,
  P,
  To extends string = 'the one read there',
> =
  SameName<N, P> extends true
    ? `${Reads}, but ${Gives} it with a type that isn't assignable to ${To}`
    : `${Reads} as ${TName<N>}, but ${Gives} it as ${TName<P>}`;
type TakesBoth<
  Takes extends string,
  N,
  Gives extends string,
  P,
  To extends string = 'the one it takes',
> =
  SameName<N, P> extends true
    ? `${Takes}, but ${Gives} a value whose type isn't assignable to ${To}`
    : `${Takes} as ${TName<N>}, but ${Gives} ${TName<P>}`;
type SameName<N, P> = [TName<N>] extends [TName<P>]
  ? [TName<P>] extends [TName<N>]
    ? true
    : false
  : false;

// A short human name for a type, for messages (template literals can't
// print object types).
type TName<T> =
  IsAny<T> extends true
    ? 'any'
    : unknown extends T
      ? 'unknown'
      : [T] extends [never]
        ? 'never'
        : [T] extends [string]
          ? string extends T
            ? 'string'
            : IsUnion<T> extends true
              ? LitUnion<T>
              : // (a literal or a pattern names itself; a string
                // intersected with an object type, such as a branded
                // string, can't be spelled in a template)
                [`${T & string}`] extends [T]
                ? `'${T & string}'`
                : 'a string intersected with an object type (such as a branded string)'
          : [T] extends [number]
            ? number extends T
              ? 'number'
              : IsUnion<T> extends true
                ? LitUnion<T>
                : {} extends Record<T & number, 1>
                  ? 'a number intersected with an object type (such as a branded number)'
                  : `${T & number}`
            : [T] extends [boolean]
              ? boolean extends T
                ? 'boolean'
                : `${T & boolean}`
              : [T] extends [bigint]
                ? 'bigint'
                : [T] extends [null]
                  ? 'null'
                  : [T] extends [undefined]
                    ? 'undefined'
                    : [T] extends [symbol]
                      ? 'symbol'
                      : [T] extends [Callable]
                        ? 'a function'
                        : [T] extends [readonly unknown[]]
                          ? 'an array'
                          : [T] extends [object]
                            ? 'an object'
                            : [Exclude<T, null | undefined>] extends [never]
                              ? 'null | undefined'
                              : [T] extends [Exclude<T, null | undefined>]
                                ? 'a union'
                                : `${TName<Exclude<T, null | undefined>>} | ${TName<Extract<T, null | undefined>>}`;

// "a" | "b" | "c" (up to 4 members, else a summary).
type LitUnion<T, D extends 0[] = []> = D['length'] extends 4
  ? 'a literal union'
  : IsUnion<T> extends false
    ? TName<T>
    : OneOf<T> extends infer L
      ? `${LitUnion<Exclude<T, L>, [...D, 0]>} | ${TName<L>}`
      : never;

// The members of B that have key K, at K (never when none has it).
type At<B, K extends PropertyKey> = B extends unknown
  ? K extends keyof B
    ? B[K]
    : never
  : never;
// Does some member of P have key K only through an index signature?
type IndexOnly<P, K> = true extends (
  P extends unknown
    ? K extends keyof KnownCtxKeys<P>
      ? false
      : K extends keyof P
        ? true
        : false
    : never
)
  ? true
  : false;
type PlainObj<T> =
  IsAny<T> extends true
    ? false
    : [T] extends [Fn]
      ? false
      : [T] extends [readonly unknown[]]
        ? false
        : [T] extends [object]
          ? true
          : false;
// Keys of Need that no member of B provides with an assignable type
// (plain assignability: optional and `any` keys are met; used below the top
// level of a context).
type BadKeys<Need, B> = keyof {
  [K in keyof Need as IsAny<Need[K]> extends true
    ? never
    : {} extends Pick<Need, K>
      ? never
      : [Extract<B, { [P in K]: Need[K] }>] extends [never]
        ? K
        : never]: 0;
};
// Does some member of B have key K, with a type assignable to V?
type HasKeyOf<B, K extends PropertyKey, V> =
  IsAny<B> extends true
    ? true
    : true extends (
          B extends unknown
            ? K extends keyof B
              ? [B[K]] extends [V]
                ? true
                : false
              : false
            : never
        )
      ? true
      : false;
// The top-level keys of a stage's context need that what runs before it (B)
// doesn't provide. B may be a union (a stage that returns `{} | { doc }`):
// for a key the stage declares non-optional (and not `| undefined`), every
// member must provide it (MissingIn); for an optional one, some member
// must; and no member may provide it with a type the stage doesn't take.
// Index signatures require no particular
// key. Any other key nothing provides is unmet whatever its declared type,
// optional, `any` or `unknown`: at runtime it is always undefined.
export type UnmetKeys<Need, B, All = Need> =
  | ([WeakKeys<Need>] extends [never]
      ? UnmetIn<Need, B, All>
      : UnmetIn<NoWeak<Need, B>, B, NoWeak<All, B>>)
  | NestedUnmet<Need, B>;
// ctx.ambient and ctx.inputs are objects the lifecycle builds from the
// extractors' and sanitizers' outputs, so the rule above holds one level
// down too: a key the stage declares optional under one of them
// (`ambient: { reqId: string; blocked?: boolean }`) that no member of what
// the stages provide there has is always undefined, and a negation check
// (`!ctx.ambient.blocked`) passes everyone. (A required one is refused by
// the comparison above; an index signature there may hold the key.)
type LifecycleObjKey = 'ambient' | 'inputs';
type NestedUnmet<Need, B> = keyof {
  [K in keyof Need & LifecycleObjKey as [
    NestedAbsent<Need[K], At<B, K>> | NestedIndexWrong<Need[K], At<B, K>>,
  ] extends [never]
    ? never
    : K]: 0;
};
// The optional keys of N that some member of P has only through an index
// signature whose values the stage doesn't take there (`ambient: { user?:
// { role } }` from an extractAmbient typed Record<string, boolean>): tsc
// doesn't compare an index signature with an optional key, but at run
// time the value may be there, with the index signature's type.
type NestedIndexWrong<N, P> =
  IsAny<N> extends true
    ? never
    : IsAny<P> extends true
      ? never
      : PlainObj<Exclude<N, undefined>> extends true
        ? IndexWrongKeys<Exclude<N, undefined>, P>
        : never;
type IndexWrongKeys<N, P> = keyof {
  [NK in keyof KnownKeys<N> as {} extends Pick<N, NK & keyof N>
    ? IndexOnly<P, NK> extends true
      ? [IndexValAt<P, NK>] extends [N[NK & keyof N]]
        ? never
        : NK
      : never
    : never]: 0;
};
type IndexWrongMsg<
  Stage extends string,
  K extends string,
  N,
  P,
  Ctb extends CtbList,
> =
  OneOf<NestedIndexWrong<N, P>> extends infer NK extends keyof Exclude<
    N,
    undefined
  >
    ? `${Stage} reads ctx.${K}.${Str<NK>} as ${TName<
        Exclude<Exclude<N, undefined>[NK], undefined>
      >}, but the stages before ${Stage} provide ctx.${K} with an index signature, so ${Str<NK>} may be there as ${TName<
        IndexValAt<P, NK>
      >}; declare ${Str<NK>} in ${DeclareIn<K, CtbBefore<Stage, Ctb>>}`
    : never;
// Where to declare a key of ctx.Path that an index signature covers: the
// result type of the stage that provides ctx.Path (L: the contributing
// stages before the reader; the last one that returns Path replaced the
// lifecycle's).
type DeclareIn<Path extends string, L = []> =
  LastWith<L, Path> extends infer Name extends string
    ? [Name] extends [never]
      ? DeclareInLifecycle<Path>
      : `${Name}'s ${Path}`
    : never;
type DeclareInLifecycle<Path extends string> = Path extends 'ambient'
  ? "extractAmbient's result type"
  : Path extends 'inputs'
    ? "sanitizeInputs's result type"
    : `the type that provides ctx.${Path}`;
type LastWith<L, K extends string> = L extends [
  ...infer Init,
  [infer C, infer Name extends string],
]
  ? K extends KeysOfAny<C>
    ? Name
    : LastWith<Init, K>
  : never;
// (the values of the members of P that have key K only through an index
// signature)
type IndexValAt<P, K> = P extends unknown
  ? K extends keyof KnownCtxKeys<P>
    ? never
    : K extends keyof P
      ? P[K]
      : never
  : never;
// The optional keys of the stage's N (ctx.ambient / ctx.inputs as the stage
// declares it) that no member of P (as the stages provide it) has.
type NestedAbsent<N, P> =
  IsAny<N> extends true
    ? never
    : IsAny<P> extends true
      ? never
      : PlainObj<Exclude<N, undefined>> extends true
        ? keyof {
            [NK in keyof KnownKeys<Exclude<N, undefined>> as NK extends
              | KeysOfAny<P>
              | keyof Exclude<N, undefined>
              ? NK extends KeysOfAny<P>
                ? never
                : {} extends Pick<Exclude<N, undefined>, NK>
                  ? NK
                  : never
              : never]: 0;
          }
        : never;
type UnmetIn<Need, B, All> = keyof {
  [K in keyof Need as IsIndexKey<K> extends true
    ? never
    : IsAny<Need[K]> extends true
      ? HasKeyOf<B, K, any> extends true
        ? never
        : K
      : {} extends Pick<Need, K>
        ? HasKeyOf<B, K, Need[K]> extends true
          ? WrongIn<B, K, ValAt<All, K>>
          : K
        : [B] extends [{ [P in K]: Need[K] }]
          ? never
          : [Extract<B, { [P in K]: Need[K] }>] extends [never]
            ? K
            : MissingIn<B, K, Need[K]> extends true
              ? K
              : WrongIn<B, K, ValAt<All, K>>]: 0;
};
// A key's object type, as compared above: one whose keys are all optional
// (`ambient: { readOnly?: boolean }`, the deny-safe reader of a key that
// only some results have) is a "weak type", which tsc's assignability
// refuses from an object that has none of its keys ({ reqId }), though
// such an object is exactly the result without the key; `& object` makes
// it an intersection, which tsc doesn't treat as weak. Only where some
// member of what the stages provide (B) has one of its keys: one none of
// them has is still refused, as an optional key nothing provides is.
// (Only the key's own type, and only an all-optional object: a branded
// string or a type with a required key is compared as written; deeper
// optional-only objects keep tsc's check. Need is used as written when
// none of its keys is weak, the common case, which keeps tsc's
// comparisons cached.)
type WeakKeys<Need> = keyof {
  [K in keyof Need as IsWeak<Need[K]> extends true ? K : never]: 0;
};
type IsWeak<V> =
  IsAny<V> extends true
    ? false
    : true extends (
          V extends object
            ? V extends Fn
              ? false
              : {} extends V
                ? true
                : false
            : false
        )
      ? true
      : false;
type NoWeak<Need, B> = {
  [K in keyof Need]: IsWeak<Need[K]> extends true
    ? WeakObj<Need[K], At<B, K>>
    : Need[K];
};
type WeakObj<V, Got> = V extends object
  ? {} extends V
    ? [keyof V & KeysOfAny<Got>] extends [never]
      ? V
      : V & object
    : V
  : V;
// Does some member of B lack key K, or have it optional, while the stage
// takes no undefined there? That member may be the one the stage gets: a
// conditional return (`{ doc } | {}`, or TS's `{ doc?: undefined } | { doc }`
// for `return {}` on one path), a loader's falsy result (read as `{}`), or
// one function of a union.
type MissingIn<B, K extends PropertyKey, V> = undefined extends V
  ? false
  : true extends (
        B extends unknown
          ? K extends keyof B
            ? {} extends Pick<B, K>
              ? true
              : false
            : true
          : never
      )
    ? true
    : false;
// (Need may be a union, which the mapping above takes member by member: a
// member of B fits if its value fits any of Need's members, All.)
type ValAt<T, K extends PropertyKey> = T extends unknown
  ? K extends keyof T
    ? T[K]
    : never
  : never;
// K if some member of B has key K with a type not assignable to V (that
// member may be the one the stage gets).
type WrongIn<B, K extends PropertyKey, V> = true extends (
  B extends unknown
    ? K extends keyof B
      ? [B[K]] extends [V]
        ? false
        : true
      : false
    : never
)
  ? K
  : never;
// Walk down to the first segment that's missing or mismatched:
// ['missing', path] | ['type', path, need, provided] | ['index', path,
// key] (key, read below path, is only covered by an index signature there:
// the value may not have it). (Provided: the members that don't fit; all
// of it when those are only null / undefined, so that `string |
// undefined` against `string` isn't named as undefined alone.)
type Explain<N, P, Path extends string, D extends 0[] = []> = ExplainU<
  N,
  Unfit<P, N>,
  Path,
  D,
  P
>;
type ShownP<P, P0> = [Exclude<P, null | undefined>] extends [never]
  ? [Exclude<P0, null | undefined>] extends [never]
    ? P
    : P0
  : P;
type ExplainU<N, P, Path extends string, D extends 0[], P0 = P> =
  IsAny<N> extends true
    ? never
    : IsAny<P> extends true
      ? never
      : D['length'] extends 6
        ? ['type', Path, N, P]
        : [P] extends [never]
          ? ['missing', Path]
          : [PlainObj<N>, PlainObj<P>] extends [true, true]
            ? [BadKeys<N, P>] extends [never]
              ? ExplainOpt<N, P, Path, D>
              : OneOf<BadKeys<N, P>> extends infer K extends keyof N
                ? IndexOnly<P, K> extends true
                  ? ['index', Path, Str<K>]
                  : Explain<N[K], At<P, K>, `${Path}.${Str<K>}`, [...D, 0]>
                : ['type', Path, N, P]
            : ['type', Path, N, ShownP<P, P0>];
// A top-level key read as optional (`user?: …`, `user: X | undefined`):
// its type without undefined against what is provided, without undefined
// (which the read allows), so the sentence names the actual difference
// (`ctx.user.id as number, … as string`), not the undefined.
type ExplainTop<N, P, Path extends string> = undefined extends N
  ? IsAny<N> extends true
    ? Explain<N, P, Path>
    : Explain<Exclude<N, undefined>, Exclude<P, undefined>, Path>
  : Explain<N, P, Path>;
// When no required key explains it: a key N declares optional that some
// member of P has with another type (compared without undefined, which
// the optional key allows), else a key N declares as any, required, that
// some member of P lacks.
type ExplainOpt<N, P, Path extends string, D extends 0[]> = [
  OptBadKeys<N, P>,
] extends [never]
  ? [AnyLackKeys<N, P>] extends [never]
    ? // (a type whose keys are all optional, none of which P has: tsc's
      // weak-type check refuses it, as the checks refuse an optional key
      // nothing provides)
      [keyof N & KeysOfAny<P>] extends [never]
      ? [keyof KnownKeys<N>] extends [never]
        ? ['type', Path, N, P]
        : ['missing', `${Path}.${Str<OneOf<keyof KnownKeys<N>>>}`]
      : ['type', Path, N, P]
    : ['missing', `${Path}.${Str<OneOf<AnyLackKeys<N, P>>>}`]
  : OneOf<OptBadKeys<N, P>> extends infer K extends keyof N
    ? Explain<
        Exclude<N[K], undefined>,
        Exclude<At<P, K>, undefined>,
        `${Path}.${Str<K>}`,
        [...D, 0]
      >
    : ['type', Path, N, P];
type OptBadKeys<N, P> = keyof {
  [K in keyof N as IsAny<N[K]> extends true
    ? never
    : {} extends Pick<N, K>
      ? [Exclude<At<P, K>, undefined>] extends [never]
        ? never
        : IndexOnly<P, K> extends true
          ? never
          : [Exclude<At<P, K>, undefined>] extends [Exclude<N[K], undefined>]
            ? never
            : K
      : never]: 0;
};
type AnyLackKeys<N, P> = keyof {
  [K in keyof N as IsAny<N[K]> extends true
    ? {} extends Pick<N, K>
      ? never
      : LackIn<P, K> extends true
        ? K
        : K extends KeysOfAny<P>
          ? never
          : K
    : never]: 0;
};

// (Ctb: what preAuthorize, loadResources and finalAuthorize contribute, to
// name the stage whose result may lack a key.)
// (All: every member's state, for a union state: see UnionNote.)
type DepMsg<
  Stage extends string,
  Need,
  Before,
  Has = never,
  Ctb extends CtbList = [{}, {}, {}],
  All = never,
> = [Need] extends [never]
  ? `the ${Stage} stages declare context types that contradict each other, so no context satisfies them all`
  : [UnmetKeys<Need, Before>] extends [never]
    ? never
    : OneOf<UnmetKeys<Need, Before>> extends infer K extends keyof Need
      ? [At<Before, K>] extends [never]
        ? ComposedMark<Stage, K> extends Has
          ? `${Stage} was composed with ctx.${Str<K>} in its context, but ${Changed}no stage that runs before ${Stage} provides it`
          : `~part ${Stage}: ${Str<K>}` extends Has
            ? `${Stage} reads ctx.${Str<K>}, but ${SomeLack<Stage, `${Str<K>}?: …`, `the ${Stage} before it`>}`
            : `${Stage} reads ctx.${Str<K>}, but no stage that runs before ${Stage} provides it${UnionNote<Stage, All, Str<K>>}`
        : K extends NestedUnmet<Need, Before>
          ? [NestedAbsent<Need[K], At<Before, K>>] extends [never]
            ? IndexWrongMsg<Stage, Str<K>, Need[K], At<Before, K>, Ctb>
            : Str<
                  OneOf<NestedAbsent<Need[K], At<Before, K>>>
                > extends infer NK extends string
              ? ComposedMark<Stage, K> extends Has
                ? `${Stage} was composed with ctx.${Str<K>}.${NK} in its context, but ${Changed}no stage that runs before ${Stage} provides it`
                : ReplacedMsg<
                      Stage,
                      `${Str<K>}.${NK}`,
                      Ctb
                    > extends infer RM extends string
                  ? [RM] extends [never]
                    ? `${Stage} reads ctx.${Str<K>}.${NK}, but no stage that runs before ${Stage} provides it${UnionNote<Stage, All, Str<K>, NK>}`
                    : RM
                  : never
              : never
          : (
                {} extends Pick<Need, K> ? false : MissingIn<Before, K, Need[K]>
              ) extends true
            ? ComposedMark<Stage, K> extends Has
              ? `${Stage} was composed with ctx.${Str<K>} in its context, but ${Changed}${SomeLack<Stage, `${Str<K>}?: …`, Lackers<Stage, K, Ctb, Has>>}`
              : K extends LifecycleObjKey
                ? LifecycleLackMsg<Stage, K, Need[K], At<Before, K>, Ctb>
                : `${Stage} reads ctx.${Str<K>}, but ${SomeLack<Stage, `${Str<K>}?: …`, Lackers<Stage, K, Ctb, Has>>}`
            : ExplainTop<Need[K], At<Before, K>, Str<K>> extends [
                  'type',
                  infer Path extends string,
                  infer N,
                  infer P,
                ]
              ? ComposedMark<Stage, K> extends Has
                ? AsBoth<
                    `${Stage} was composed with ctx.${Path}`,
                    N,
                    `${Changed}the stages before ${Stage} provide`,
                    P
                  >
                : Path extends LifecycleObjKey
                  ? [Exclude<P, object>] extends [never]
                    ? AsBoth<
                        `${Stage} reads ctx.${Path}`,
                        N,
                        `the stages before ${Stage} provide`,
                        P
                      >
                    : NonObjLast<
                          CtbBefore<Stage, Ctb>,
                          Path
                        > extends infer Later extends string
                      ? [Later] extends [never]
                        ? `${Stage} reads ctx.${Path} as ${TName<N>}, but ${LifecycleStage<Path>} may return ${TName<Exclude<P, object>>}, which the lifecycle passes on as ctx.${Path}; return an object in every case`
                        : `${Stage} reads ctx.${Path} as ${TName<N>}, but ${Later} may return ${Path} as ${TName<Exclude<P, object>>}, and its ${Path} replaces ${LifecycleStage<Path>}'s; return an object in every case`
                      : never
                  : AsBoth<
                      `${Stage} reads ctx.${Path}`,
                      N,
                      `the stages before ${Stage} provide`,
                      P
                    >
              : ExplainTop<Need[K], At<Before, K>, Str<K>> extends [
                    'missing',
                    infer Path extends string,
                  ]
                ? ComposedMark<Stage, K> extends Has
                  ? `${Stage} was composed with ctx.${Path} in its context, but ${Changed}no stage that runs before ${Stage} provides it`
                  : ObjLacks<Path, Before> extends infer L
                    ? [L] extends [never]
                      ? ReplacedMsg<Stage, Path, Ctb> extends infer RM
                        ? [RM] extends [never]
                          ? `${Stage} reads ctx.${Path}, but no stage that runs before ${Stage} provides it${UnionNote<Stage, All, Path>}`
                          : RM
                        : never
                      : L extends [
                            infer R extends LifecycleObjKey,
                            infer N extends string,
                          ]
                        ? `${Stage} reads ctx.${Path}, but ${SomeLack<Stage, `${R}: { ${N}?: … }`, R extends 'ambient' ? 'extractAmbient' : 'sanitizeInputs'>}`
                        : never
                    : never
                : ExplainTop<Need[K], At<Before, K>, Str<K>> extends [
                      'index',
                      infer Path extends string,
                      infer Key extends string,
                    ]
                  ? `${Stage} reads ctx.${Path}.${Key}, but the stages before ${Stage} provide ctx.${Path} as a type with an index signature, which may not have it; declare ${Key} in ${DeclareIn<Path, CtbBefore<Stage, Ctb>>}`
                  : // not expected (Explain names every flagged key); never let a
                    // flagged key pass silently
                    `${Stage} reads ctx.${Str<K>}, but the stages before ${Stage} don't provide it with a compatible type`
      : never;

// A read of ctx.K.Sub that an earlier stage's K has, but a later stage
// (still before Stage) returns K without Sub, which replaces the earlier
// K at run time (the context is merged key by key, not deeply).
type ReplacedMsg<
  Stage extends string,
  Path extends string,
  Ctb extends CtbList,
> = Path extends `${infer K}.${infer Sub}`
  ? Sub extends `${string}.${string}`
    ? never
    : Replaced<CtbBefore<Stage, Ctb>, K, Sub> extends infer R
      ? [R] extends [never]
        ? K extends LifecycleObjKey
          ? BaseReplaced<
              CtbBefore<Stage, Ctb>,
              K,
              Sub
            > extends infer Later extends string
            ? `${Stage} reads ctx.${Path}, but ${Later} returns ${K} without ${Sub}, and its ${K} replaces ${K extends 'ambient' ? 'extractAmbient' : 'sanitizeInputs'}'s; return ${Sub} in ${Later}'s ${K} too (${K}: { ...ctx.${K}, … }), or return it under another key`
            : never
          : // (the stage kind whose K is the one read: of two stages of that
            // kind, the later one's K replaced the earlier one's, which
            // the fold no longer tells apart)
            BaseReplaced<
                CtbBefore<Stage, Ctb>,
                K,
                Sub
              > extends infer Last extends string
            ? `${Stage} reads ctx.${Path}, but the last ${Last} that returns ${K} returns it without ${Sub}; return ${Sub} in that ${K} (a stage's ${K} replaces the ${K} of any stage before it, one of its own kind too)`
            : never
        : R extends [infer Earlier extends string, infer Later extends string]
          ? `${Stage} reads ctx.${Path}, but ${Later}, which runs after ${Earlier}, returns ${K} without ${Sub}, and its ${K} replaces ${Earlier}'s; return ${Sub} in ${Later}'s ${K} too, or return it under another key`
          : never
      : never
  : never;
type CtbBefore<
  Stage extends string,
  Ctb extends CtbList,
> = Stage extends 'preAuthorize'
  ? []
  : Stage extends 'loadResources'
    ? [[Ctb[0], 'preAuthorize']]
    : Stage extends 'finalAuthorize'
      ? [[Ctb[0], 'preAuthorize'], [Ctb[1], 'loadResources']]
      : Ctb extends [unknown, unknown, unknown, infer X]
        ? [
            [Ctb[0], 'preAuthorize'],
            [Ctb[1], 'loadResources'],
            [Ctb[2], 'finalAuthorize'],
            [X, 'execute'],
          ]
        : [
            [Ctb[0], 'preAuthorize'],
            [Ctb[1], 'loadResources'],
            [Ctb[2], 'finalAuthorize'],
          ];
// What preAuthorize, loadResources and finalAuthorize contribute, and for
// responseMeta what execute's result does (see FinalCtx).
type CtbList =
  | [unknown, unknown, unknown]
  | [unknown, unknown, unknown, unknown];
// A read of ctx.inputs / ctx.ambient (K) that some result may leave
// undefined: the lifecycle always sets them, so that is a stage whose
// result replaces K (see BeforeLoad), with undefined in some members
// (`{ inputs: { x }, ok } | { ok }` is typed as `inputs?: undefined` in
// the second member). The members that do set K are explained first: one
// may lack a key the stage reads.
type LifecycleLackMsg<
  Stage extends string,
  K extends LifecycleObjKey,
  N,
  P,
  Ctb extends CtbList,
> = [Exclude<P, undefined>] extends [N]
  ? LifecycleUndefMsg<Stage, K, Ctb>
  : ExplainTop<N, Exclude<P, undefined>, K> extends infer E
    ? [E] extends [never]
      ? LifecycleUndefMsg<Stage, K, Ctb>
      : E extends ['missing', infer Path extends string]
        ? ReplacedMsg<Stage, Path, Ctb> extends infer RM
          ? [RM] extends [never]
            ? `${Stage} reads ctx.${Path}, but no stage that runs before ${Stage} provides it`
            : RM
          : never
        : E extends ['type', infer Path extends string, infer N2, infer P2]
          ? AsBoth<
              `${Stage} reads ctx.${Path}`,
              N2,
              `the stages before ${Stage} provide`,
              P2
            >
          : LifecycleUndefMsg<Stage, K, Ctb>
    : never;
// (the members that set K fit: some result leaves it undefined; a union
// of object literals types the key as `K?: undefined` in the members
// without it)
type LifecycleUndefMsg<
  Stage extends string,
  K extends LifecycleObjKey,
  Ctb extends CtbList,
> =
  NonObjLast<CtbBefore<Stage, Ctb>, K> extends infer Later
    ? [Later] extends [never]
      ? `${Stage} reads ctx.${K}, but a stage before ${Stage} may leave it undefined; return an object in every case`
      : `${Stage} reads ctx.${K}, but ${Later & string} may return ${K} as undefined, and its ${K} replaces ${LifecycleStage<K>}'s; return ${K} in every result`
    : never;
// The last stage of L that may return K as a value that isn't an object
// (`{ inputs: admin ? { … } : undefined }`): its K replaces the earlier
// one, so ctx.K may not be an object.
type NonObjLast<L, K extends string> = L extends [
  ...infer Init,
  [infer C, infer Name extends string],
]
  ? K extends KeysOfAny<C>
    ? [Exclude<ValAt<C, K>, object>] extends [never]
      ? NonObjLast<Init, K>
      : Name
    : NonObjLast<Init, K>
  : never;
type LifecycleStage<K extends string> = K extends 'ambient'
  ? 'extractAmbient'
  : 'sanitizeInputs';
// The last stage of L that returns K, when it returns K without Sub:
// its K replaced the lifecycle's ctx.ambient / ctx.inputs (see BeforeLoad).
type BaseReplaced<L, K extends string, Sub extends string> = L extends [
  ...infer Init,
  [infer C, infer Name extends string],
]
  ? K extends KeysOfAny<C>
    ? CtbHasSub<C, K, Sub> extends true
      ? never
      : Name
    : BaseReplaced<Init, K, Sub>
  : never;
// [the earlier stage, the later one], or never
type Replaced<L, K extends string, Sub extends string> = L extends [
  ...infer Init,
  [infer C, infer Name extends string],
]
  ? K extends KeysOfAny<C>
    ? CtbHasSub<C, K, Sub> extends true
      ? never
      : [EarlierWith<Init, K, Sub>] extends [never]
        ? never
        : [EarlierWith<Init, K, Sub>, Name]
    : Replaced<Init, K, Sub>
  : never;
type EarlierWith<L, K extends string, Sub extends string> = L extends [
  ...infer Init,
  [infer C, infer Name extends string],
]
  ? CtbHasSub<C, K, Sub> extends true
    ? Name
    : EarlierWith<Init, K, Sub>
  : never;
type CtbHasSub<C, K extends string, Sub extends string> =
  K extends KeysOfAny<C>
    ? Sub extends KeysOfAny<Exclude<ValAt<C, K>, null | undefined>>
      ? true
      : false
    : false;
// The stages before Stage whose result may lack the key it reads, named,
// and what to do about it: an authorizer must deny when the key is missing
// (`(ctx: { blocked?: boolean }) => !ctx.blocked` compiles but passes
// everyone a result without it reaches).
// (Hint: how the key reads declared optional, `blocked?: …`.)
type SomeLack<
  Stage extends string,
  Hint extends string,
  L extends string,
> = `${[L] extends [never] ? `not every result of the stages before ${Stage} has it (one may return a value without it, or a falsy one)` : `${L} may return a result without it`}; declare it optional in ${Stage}'s context (${Hint}) and ${Stage extends 'preAuthorize' | 'finalAuthorize' ? `make ${Stage} deny when it is missing` : 'handle the missing case'}`;
// The key N of a stage's ctx.ambient.N or ctx.inputs.N read (Path) that
// the output there has in some members only, as [ambient or inputs, N]
// (two composed extractors read a falsy result as {}: see ComposedOut; a
// sanitizer's output may be a union, such as a discriminated union), else
// never.
type ObjLacks<Path extends string, Before> = Path extends `${infer R extends
  LifecycleObjKey}.${infer N}`
  ? N extends `${string}.${string}`
    ? never
    : N extends Str<KeysOfAny<At<Before, R>>>
      ? [R, N]
      : never
  : never;
// The stage kinds before Stage (that contribute context keys) whose
// contribution has key K in some members but not all (or optional), as
// "preAuthorize", "preAuthorize or loadResources", ..., and the stages of
// Stage's own kind before it that do (a `~part` marker in Has).
type Lackers<
  Stage extends string,
  K,
  Ctb extends CtbList,
  Has = never,
> = OrList<
  [
    ...(Stage extends 'loadResources' | 'finalAuthorize' | AfterFinal
      ? LackIn<Ctb[0], K> extends true
        ? ['preAuthorize']
        : []
      : []),
    ...(Stage extends 'finalAuthorize' | AfterFinal
      ? LackIn<Ctb[1], K> extends true
        ? ['loadResources']
        : []
      : []),
    ...(Stage extends AfterFinal
      ? LackIn<Ctb[2], K> extends true
        ? ['finalAuthorize']
        : []
      : []),
    ...(`~part ${Stage}: ${Str<K>}` extends Has
      ? [`the ${Stage} before it`]
      : []),
  ]
>;
type AfterFinal = 'etag' | 'execute' | 'redactResponse';
type LackIn<C, K> =
  K extends KeysOfAny<C>
    ? true extends (
        C extends unknown
          ? K extends keyof C
            ? {} extends Pick<C, K>
              ? true
              : false
            : true
          : never
      )
      ? true
      : false
    : false;
type OrList<T extends string[]> = T extends [infer A extends string]
  ? A
  : T extends [infer A extends string, infer B extends string]
    ? `${A} or ${B}`
    : T extends [
          infer A extends string,
          infer B extends string,
          infer C extends string,
        ]
      ? `${A}, ${B} or ${C}`
      : never;

// A union-typed handler at an adapter (`flag ? pipeA : pipeB`) is checked
// member by member: a key only some members provide is unmet in the
// others, which the "no stage provides it" sentence (a failing member's)
// then says. (Key: a top-level key, or a
// dot path; NK: a key under it. Computed only for that sentence.)
type UnionNote<
  Stage extends string,
  All,
  Key extends string,
  NK extends string = never,
> = [All] extends [never]
  ? ''
  : true extends SomeHas<AnyBefore<Stage, All>, Key, NK>
    ? ' (some members of a union-typed fragment or handler provide it, but each member is checked on its own)'
    : '';
type AnyBefore<Stage extends string, All> = All extends St
  ? Stage extends 'preAuthorize'
    ? Base<All>
    : Stage extends 'loadResources'
      ? BeforeLoad<All>
      : Stage extends 'finalAuthorize'
        ? BeforeFinal<All>
        : Stage extends 'responseMeta'
          ? FinalCtx<All>
          : BeforeExec<All>
  : never;
type SomeHas<
  B,
  Key extends string,
  NK extends string,
> = Key extends `${infer H}.${infer T}`
  ? SomeHas<B, H, T>
  : B extends unknown
    ? Key extends keyof B
      ? [NK] extends [never]
        ? true
        : NK extends KeysOfAny<B[Key]>
          ? true
          : false
      : false
    : never;
type Changed =
  "after the pipe's stages were changed (a spread override, Object.assign, a stage left out), ";

// The first redactor's `unsafe` input must accept the execute output. A
// redactor kept from a pipe whose execute was replaced (left out, then
// added again), or one an execute is added after, is checked the same way:
// the new result must be assignable to its parameter, extra keys included.
// The sentence then says it was typed for an earlier execute, and to leave
// it out and add one after the new execute, as an allowlist. (No code: the
// way to leave it out depends on the path, and leaving out a replaced
// execute matters too. One annotated with exactly the old result's type
// can't be told from an inferred one, so it is marked too.)
type RedInMsg<S extends St> = KeptRedMark extends S['has']
  ? `${RedInRaw<S, true>}; leave that redactResponse out and add an allowlist one after the new execute`
  : RedInRaw<S, false>;
type KeptRedHead = "redactResponse is typed for an earlier execute's result";
// (Was the redactor's unsafe parameter inferred from the execute result?
// Its type is then the result's, normalised for a union of objects. A
// redactor is marked once, and stays marked through every step after it.)
type RedMarked<S extends St> =
  SameT<S['iRedIn'], Normalized<S['out']>> extends true
    ? true
    : [Extract<S['has'], KeptRedMark>] extends [never]
      ? false
      : true;
type KeptRedMark = '~composed redactResponse unsafe';
type RedInRaw<S extends St, K extends boolean> =
  In<'redactResponse', S['has']> extends false
    ? never
    : In<'execute', S['has']> extends false
      ? never
      : IsAny<S['iRedIn']> extends true
        ? never
        : unknown extends S['iRedIn']
          ? never
          : IsAny<S['out']> extends true
            ? never
            : [S['out']] extends [ChainNeed<S['iRedIn'], S['out']>]
              ? never
              : // (every member of an execute result typed as a union must
                // fit: the lifecycle passes whichever one execute returned)
                [PlainObj<S['iRedIn']>, PlainObj<S['out']>] extends [true, true]
                ? Explain<S['iRedIn'], S['out'], 'unsafe'> extends infer E
                  ? E extends ['missing', infer Path extends string]
                    ? [Extract<S['out'], S['iRedIn']>] extends [never]
                      ? `${RedReads<K>} ${Path}, but the execute result has no such key`
                      : // (a union result some of whose members fit)
                        `${RedReads<K>} ${Path}, but not every execute result has it`
                    : E extends [
                          'type',
                          infer Path extends string,
                          infer N,
                          infer P,
                        ]
                      ? AsBoth<
                          `${RedReads<K>} ${Path}`,
                          N,
                          'execute returns',
                          P,
                          K extends true ? 'that one' : 'the one read there'
                        >
                      : E extends [
                            'index',
                            infer Path extends string,
                            infer Key extends string,
                          ]
                        ? `${RedReads<K>} ${Path}.${Key}, but execute returns a type with an index signature, which may not have it${K extends true ? '' : `; declare ${Key} in execute's result`}`
                        : never
                  : never
                : TakesBoth<
                    K extends true
                      ? KeptRedHead
                      : 'redactResponse takes unsafe',
                    S['iRedIn'],
                    'execute returns',
                    Unfit<S['out'], S['iRedIn']>,
                    K extends true ? 'its parameter' : 'the one it takes'
                  >;

type RedReads<K> = K extends true
  ? `${KeptRedHead} with`
  : 'redactResponse reads';

type FirstMissing<
  Has extends string,
  L extends string[] = [
    'sanitizeInputs',
    'preAuthorize',
    'finalAuthorize',
    'execute',
    'redactResponse',
  ],
> = L extends [infer H extends string, ...infer R extends string[]]
  ? H extends Has
    ? FirstMissing<Has, R>
    : H
  : never;
// (A member with an index signature is IndexRet's: a `Record<string,
// never>` one is `{}`.)
type Shadow<T> =
  IsAny<T> extends true
    ? never
    : T extends object
      ? string extends keyof T
        ? never
        : keyof T & ReservedContextKey
      : never;
// The value type of a member of a stage's result typed with an index
// signature (other than `Record<string, never>`): it may hold any key.
// (A key that stands for many: string, or a template literal pattern such
// as `flag_${string}`. `{}` has none of them, so it is assignable to a
// record of one, and to no record of a literal key.)
type PatternKeyOf<T> = PatternKeys<keyof T>;
type PatternKeys<K> = K extends string
  ? {} extends Record<K, 1>
    ? K
    : never
  : never;
type IndexRet<T> =
  IsAny<T> extends true
    ? never
    : T extends object
      ? [PatternKeyOf<T>] extends [never]
        ? never
        : [T[PatternKeyOf<T> & keyof T]] extends [never]
          ? never
          : T[PatternKeyOf<T> & keyof T]
      : never;
export type ShadowMsg<Stage extends string, T> = [IndexRet<T>] extends [never]
  ? [Shadow<T>] extends [never]
    ? never
    : `${Stage} contributes ctx.${Str<OneOf<Shadow<T>>>}, but that key is reserved by the lifecycle; rename it`
  : `${Stage} returns a type with an index signature (its values: ${TName<IndexRet<T>>}), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)`;
export type PreAuthorizeAsyncMsg<Which extends string> =
  `preAuthorize must be synchronous (the lifecycle does not await it), but ${Which} returns a Promise; move async checks to finalAuthorize`;

type Ctb<S extends St> = [S['pre'], S['load'], S['final']];
// The first sanitizer gets the adapter's canonical inputs with the
// extractInputs output spread over them, a falsy output as {}: a key the
// sanitizer reads as always set that the output has in only some members
// may be missing (a key only the sanitizer input's index signature covers
// is not read as set); and a key every member has is the output's value,
// so it must fit the type the sanitizer reads it as. (A key the output
// lacks is the request's, which the types don't model.) The sanitizer gets
// an object either way, so an input typed with a primitive member too
// (string | { tenant: boolean }) is checked by its object members.
type ExInMsg<S extends St> =
  In<'extractInputs', S['has']> extends true
    ? In<'sanitizeInputs', S['has']> extends true
      ? PlainObj<ObjPart<S['iUnsafe']>> extends true
        ? ExInMsgOf<ObjPart<S['iUnsafe']>, SpreadContrib<S['ex']>>
        : never
      : never
    : never;
type ObjPart<T> =
  IsAny<T> extends true
    ? T
    : Exclude<
        T,
        string | number | bigint | boolean | symbol | null | undefined
      >;
type ExInMsgOf<Need, Ex> =
  PartKeys<KnownKeys<Need>, Ex> extends infer K
    ? [K] extends [never]
      ? ExTypeKeys<Need, Ex> extends infer T extends keyof Need
        ? [T] extends [never]
          ? never
          : OneOf<T> extends infer T1 extends keyof Need
            ? ExplainTop<
                Need[T1],
                LackIn<Ex, T1> extends true
                  ? Exclude<ValAt<Ex, T1>, undefined>
                  : ValAt<Ex, T1>,
                Str<T1>
              > extends infer E
              ? E extends ['type', infer Path extends string, infer N, infer P]
                ? AsBoth<
                    `sanitizeInputs reads unsafeInputs.${Path}`,
                    N,
                    'extractInputs returns',
                    P
                  >
                : E extends ['missing', infer Path extends string]
                  ? `sanitizeInputs reads unsafeInputs.${Path}, but extractInputs returns no such key`
                  : E extends [
                        'index',
                        infer Path extends string,
                        infer Key extends string,
                      ]
                    ? `sanitizeInputs reads unsafeInputs.${Path}.${Key}, but extractInputs returns a type with an index signature, which may not have it; declare ${Key} in its result`
                    : never
              : never
            : never
        : never
      : `sanitizeInputs reads unsafeInputs.${Str<OneOf<K>>}, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (${Str<OneOf<K>>}?: …) and handle the missing case`
    : never;
// The keys of Ex whose value doesn't fit what Need reads: a key only some
// members have (set) is compared without the undefined of the others, as
// the request's value is left where it is missing. (Need's index signature
// covers a key it doesn't declare.)
type ExTypeKeys<Need, Ex> = {
  [K in keyof Need & KeysOfAny<Ex>]-?: [
    LackIn<Ex, K> extends true
      ? Exclude<ValAt<Ex, K>, undefined>
      : ValAt<Ex, K>,
  ] extends [Need[K]]
    ? never
    : K;
}[keyof Need & KeysOfAny<Ex>];
// The FIRST problem of a complete handler's state, as a sentence (never
// when the handler is valid). Per member of a union state.
type StateMessage<S extends St, All = S> = S extends unknown
  ? StateMessageOne<S, All>
  : never;
type StateMessageOne<S extends St, All> = FirstStr<
  [
    S['problem'],
    [FirstMissing<S['has']>] extends [never]
      ? never
      : `the handler has no ${FirstMissing<S['has']>} stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)`,
    S['preAsync'] extends true
      ? PreAuthorizeAsyncMsg<'a preAuthorize stage'>
      : never,
    ExInMsg<S>,
    ShadowMsg<'preAuthorize', S['pre']>,
    ShadowMsg<'loadResources', S['load']>,
    ShadowMsg<'finalAuthorize', S['final']>,
    DepMsg<'preAuthorize', S['iPre'], Base<S>, S['has'], [{}, {}, {}], All>,
    DepMsg<'loadResources', S['iLoad'], BeforeLoad<S>, S['has'], Ctb<S>, All>,
    DepMsg<
      'finalAuthorize',
      S['iFinal'],
      BeforeFinal<S>,
      S['has'],
      Ctb<S>,
      All
    >,
    DepMsg<'etag', EtagNeed<S['meta']>, BeforeExec<S>, S['has'], Ctb<S>, All>,
    DepMsg<'execute', S['iExec'], BeforeExec<S>, S['has'], Ctb<S>, All>,
    RedInMsg<S>,
    DepMsg<
      'redactResponse',
      S['iRedCtx'],
      BeforeExec<S>,
      S['has'],
      Ctb<S>,
      All
    >,
    RespMetaValMsg<MetaVal<S['meta']>>,
    RespMetaMsg<S, All>,
  ]
>;
// A functional responseMeta (the last one: right wins) reads the final
// context: what execute got, execute's result's keys (they are spread into
// it), and `response`, the redacted response. When an etag may answer 304,
// execute and redactResponse don't run, so those keys may be missing: a
// reader must declare them optional.
type RespMetaMsg<S extends St, All> = 'responseMeta' extends keyof S['meta']
  ? [GetM<S['meta'], 'responseMeta'>] extends [never]
    ? never
    : DepMsg<
          'responseMeta',
          Need<P0<GetM<S['meta'], 'responseMeta'>>>,
          FinalCtx<S>,
          S['has'],
          [
            S['pre'],
            S['load'],
            S['final'],
            OmitEach<ExecKeys<S>, ReservedContextKey>,
          ],
          All
        > extends infer M extends string
      ? [M] extends [never]
        ? never
        : IsAny<Awaited<PipeExec<S>>> extends true
          ? AnyExecMsg<Need<P0<GetM<S['meta'], 'responseMeta'>>>, M>
          : KeptMetaMsg<M, S['has']>
      : never
  : never;
// (A responseMeta kept from a pipe whose execute was replaced, composed with
// a key of the old execute's result: it may not read it, so the sentence
// says how it was typed, and how to type it from the new execute.)
type KeptMetaMsg<
  M extends string,
  Has,
> = M extends `responseMeta was composed with ctx.${infer P} in its context, but ${string}`
  ? `~composed responseMeta exec: ${P extends `${infer H}.${string}` ? H : P}` extends Has
    ? `responseMeta was composed with ctx.${P}, as the old execute returned it, but the new execute doesn't return it; leave responseMeta out too and add it again with the new execute, or annotate its parameter with only what it reads`
    : M
  : M extends `responseMeta was composed with ctx.${infer P} ${string}`
    ? `~composed responseMeta exec: ${TopKey<P extends `${infer Q},` ? Q : P>}` extends Has
      ? `${M}; leave responseMeta out too and add it again with the new execute`
      : M
    : M;
type TopKey<P extends string> = P extends `${infer H}.${string}` ? H : P;
// A static responseMeta, or what a functional one returns, is the
// response's metadata: a status (a number) and headers (header names to
// string values). The adapters read nothing else, so another key (a
// misspelt `header`) would be dropped without a word; the stage slots take
// any value, so that this sentence, rather than tsc's mismatch against the
// template, reports it. Each member of a union is checked as what it is (a
// function by what it returns), and one that fits ResponseMeta with no
// other key is fine; any other gets one of a few fixed sentences. (A value
// typed Function or any, and a function whose return type is any, opt
// out.)
export type RespMetaValMsg<V> =
  IsAny<V> extends true
    ? never
    : unknown extends V
      ? never
      : OneOf<MetaMember<Exclude<V, undefined>>> & string;
// The responseMeta value of a fragment's (or a state's meta) type.
export type MetaVal<T> = 'responseMeta' extends keyof T
  ? T['responseMeta' & keyof T]
  : never;
// (F: the member is a function, and R what it returns.)
type MetaMember<M> = M extends unknown
  ? IsAny<M> extends true
    ? never
    : [M] extends [Fn]
      ? M extends (...a: any[]) => infer R
        ? MetaCheck<R, true>
        : never
      : [M] extends [Callable]
        ? never
        : MetaCheck<M, false>
  : never;
// (Assignability first, keys after: a value whose status or headers is
// typed by a type parameter fits by its constraint. Headers typed by an
// interface, with no index signature, fit when its values are strings.)
type MetaCheck<R, F extends boolean> =
  IsAny<R> extends true
    ? never
    : [R] extends [PromiseLike<any>]
      ? F extends true
        ? "responseMeta returns a Promise, which the adapters don't await; return { status, headers } synchronously (compute what it needs in an earlier stage)"
        : MetaNotObjMsg
      : F extends true
        ? unknown extends R
          ? MetaNotObjMsg
          : undefined extends R
            ? MetaUndefMsg
            : void extends R
              ? MetaUndefMsg
              : MetaObjCheck<R, F>
        : MetaObjCheck<R, F>;
type MetaUndefMsg =
  'responseMeta returns undefined, but it must be an object with an optional status (a number) and optional headers (header names to string values)';
type MetaObjCheck<R, F extends boolean> = [R] extends [ResponseMetaShape]
  ? MetaExtraMsg<R, F>
  : PlainObj<R> extends true
    ? FirstStr<[MetaExtraMsg<R, F>, MetaStatusMsg<R>, MetaHeadersMsg<R>]>
    : MetaNotObjMsg;
type ResponseMetaShape = { status?: number; headers?: Record<string, string> };
type MetaNotObjMsg =
  'responseMeta must be an object ({ status, headers }) or a function of the context that returns one';
// (An index signature may hold any key: header names put at the top level
// would be dropped, so it is refused too.)
type MetaExtraMsg<R, F extends boolean> = string extends keyof R
  ? MetaIndexMsg<F>
  : number extends keyof R
    ? MetaIndexMsg<F>
    : Exclude<keyof R, 'status' | 'headers' | symbol> extends infer K
      ? [K] extends [never]
        ? never
        : Str<OneOf<K>> extends infer K1 extends string
          ? `responseMeta ${F extends true ? 'returns an object with' : 'has'} a key ${K1}, which the adapters don't read: they read only status and headers${MetaHint<K1>}`
          : never
      : never;
type MetaIndexMsg<F extends boolean> =
  `responseMeta ${F extends true ? 'returns an object with' : 'has'} an index signature, so it may hold keys the adapters don't read: they read only status and headers; put header names under headers`;
type MetaHint<K extends string> =
  Lowercase<K> extends `head${string}`
    ? '; did you mean headers?'
    : Lowercase<K> extends `stat${string}` | 'code'
      ? '; did you mean status?'
      : K extends `${string}-${string}`
        ? '; put header names under headers'
        : K extends `${infer C}${string}`
          ? C extends Lowercase<C>
            ? ''
            : '; put header names under headers'
          : '';
type MetaStatusMsg<R> = 'status' extends keyof R
  ? [R['status' & keyof R]] extends [number | undefined]
    ? never
    : "responseMeta's status must be a number (the HTTP status code)"
  : never;
type MetaHeadersMsg<R> = 'headers' extends keyof R
  ? Exclude<R['headers' & keyof R], undefined> extends infer H
    ? IsAny<H> extends true
      ? never
      : PlainObj<H> extends true
        ? [{ [K in keyof H]: H[K] }] extends [Record<string, string>]
          ? never
          : MetaHeadersBad
        : MetaHeadersBad
    : never
  : never;
type MetaHeadersBad =
  "responseMeta's headers must be a plain object of header names to string values";
// (A responseMeta after an execute typed any: every key of the context but
// the lifecycle's own may be one execute's result replaced, so the refusal
// names execute, not the key's type.)
type AnyExecMsg<N, M extends string> =
  Exclude<keyof N, 'response' | ReservedContextKey> extends infer K
    ? [K] extends [never]
      ? M
      : `responseMeta reads ctx.${Str<OneOf<K>>}, but execute returns any, which the lifecycle spreads over the context, so the types can't tell what it holds; give execute a return type`
    : never;
// (The lifecycle spreads execute's result over the context, then sets
// `response` and re-applies its own `inputs`, `ambient` and `defer`, so
// only execute's other keys replace one of the same name. A 304
// skips execute: that context is the one execute would have got, with
// `response` set to undefined.)
type FinalCtx<S extends St> = 'etag' extends keyof S['meta']
  ?
      | ExecSpread<BeforeExec<S>, ExecKeys<S>, PipeRedacted<S>>
      | Over<BeforeExec<S>, { response?: undefined }>
  : ExecSpread<BeforeExec<S>, ExecKeys<S>, PipeRedacted<S>>;
// (The lifecycle's own keys are laid back on top, so an execute typed any,
// whose reserved keys Omit can't remove, doesn't replace them either.)
type ExecSpread<C, X, R> = Over<
  Over<C, OmitEach<X, ReservedContextKey>>,
  { response: R } & Pick<C, Extract<keyof C, ReservedContextKey>>
>;
type ExecKeys<S extends St> = [PipeExec<S>] extends [never]
  ? {}
  : SpreadContrib<Awaited<PipeExec<S>>>;

// finishPipe's return when a pre-built trailing stage declares a context
// requirement the computed context doesn't satisfy.
export interface HipTrailingDepNotMet<TStage extends string, TKeys> {
  __hipTrailingDepNotMet: [TStage, TKeys];
}
type TrailingMsg<
  Stage extends string,
  Keys,
> = `${Stage} reads ctx.${Str<OneOf<Keys>>}, but no stage that runs before ${Stage} provides it with a compatible type`;

// finishPipe's return when its trailing handler has a stage-local problem
// (already reported at the finishPipe call): the adapter repeats the sentence.
export interface HipFinishPipeError<M extends string> {
  __hipFinishPipeError: M;
}

// The problem of one member of an adapter's argument, as a sentence (never
// for a valid HTPipe / finishPipe result, and for a hand-written config,
// which the per-stage deps-met checks below cover).
// (All: the states of every member of the handler, for UnionNote: a
// union-typed fragment makes the pipe a union of pipes.)
// (Ad: true for an adapter, where a member that isn't a pipe is refused;
// never for the core entry points, which check a hand-written config.)
type MemberMsg<T, All = never, Ad = never> = T extends null | undefined
  ? `the handler may be ${T extends null ? 'null' : 'undefined'}`
  : T extends HipStagesAfter
    ? AfterHandlerMsg
    : MemberMsgOf<T, All, Ad>;
type MemberMsgOf<T, All, Ad> = [MarkMsg<T>] extends [never]
  ? T extends UncheckedPipe
    ? UncheckedMsg
    : MemberMsgUnmarked<T, All, Ad>
  : OneOf<MarkMsg<T>>;
type MemberMsgUnmarked<T, All, Ad> =
  // (before the phantom: a spread of finishPipe's error with a pipe has
  // both, and its stages are not the finished pipe's)
  T extends HipTrailingDepNotMet<infer Stage, infer Keys>
    ? TrailingMsg<Stage, Keys>
    : T extends HipFinishPipeError<infer M>
      ? M
      : T extends HipPipeState<infer S extends St>
        ? // (a pipe result with a key added by a spread or Object.assign:
          // a misspelt stage key would be ignored at run time; only looked
          // for once T isn't exactly the pipe's result)
          (
            SameT<T, PipeResult<S>> extends true
              ? never
              : FirstStr<[UnknownKeyMsg<T>, ChangedPipeMsg<T, S, Ad>]>
          ) extends infer M
          ? [M] extends [never]
            ? StateMessage<StateOf<T>, All>
            : M
          : never
        : [Ad] extends [never]
          ? HandMsg<T>
          : PlainConfigMsg<Ad>;
// An adapter takes a pipe (an HTPipe, HTPipeWithInfer or finishPipe
// result, or a define function's), not an object written or put together
// by hand: each of those is typed by the pipe's own checks. A pipe whose
// stages were changed afterwards (a spread override, Object.assign, a
// stage left out by destructuring) is refused too, with its own sentence
// (ChangedPipeMsg); adding responseMeta by a spread is not a change of its
// stages. (Ad: the adapter's define function's name, which the sentence
// names; any, a generic wrapper's HipAdapterGate<T, Shape>, names none, so
// that the wrapper's constraint still satisfies the adapter's.)
type PlainConfigMsg<Ad> =
  `pass a pipe to the adapter, not an object: wrap it in ${DefCall<Ad>}, or in HTPipe({ … }) if its stages are annotated`;
type DefCall<Ad> =
  IsAny<Ad> extends true
    ? NeutralDefCall
    : Ad extends string
      ? `${Ad}({ … })`
      : NeutralDefCall;
type NeutralDefCall =
  "the adapter's define function (defineExpressHandler({ … }) for Express)";
// A pipe whose stages a spread, Object.assign or destructuring changed: the
// first stage left out, replaced or added, and the rewrite that does what
// the change meant. (An HTPipeWithInfer argument ADDS its stages to the
// pipe's: a second execute runs too, a second authorizer must pass too;
// to replace a stage, leave it out of the pipe first. The rest is then
// checked from its stages' types, which keep what each was composed
// with.)
type ChangedPipeMsg<T, S extends St, Ad> = [Ad] extends [never]
  ? never
  : // (a new responseMeta, of any type, is a replacement of a non-stage:
    // StateOf takes the state's meta from T, which checks it)
    [T] extends [Omit<PipeResult<S>, 'responseMeta'>]
    ? SameStages<T, S> extends true
      ? never
      : StageChangeMsg<T, S, Ad>
    : StageChangeMsg<T, S, Ad>;
type StageChangeMsg<T, S extends St, Ad> = FirstStr<
  [
    LeftOutMsg<
      Exclude<keyof PipeResult<S> & CalledKeys, keyof T>,
      Ad,
      'responseMeta' extends keyof T ? true : false
    >,
    SwappedMsg<
      SwappedKeys<T, S>,
      Ad,
      'responseMeta' extends keyof T ? true : false
    >,
    AddedMsg<Exclude<keyof T & CalledKeys, keyof PipeResult<S>>>,
    PlainConfigMsg<Ad>,
  ]
>;
type SwappedKeys<T, S extends St> = {
  [K in keyof T & CalledKeys]: K extends keyof PipeResult<S>
    ? SameT<T[K], PipeResult<S>[K]> extends true
      ? never
      : K
    : never;
}[keyof T & CalledKeys];
// (A new extractAmbient, extractInputs or sanitizeInputs is the first of
// its kind, whose parameter is the adapter's raw request or canonical
// inputs: HTPipeWithInfer doesn't know them, and leaves an unannotated
// one unknown, but the adapter's define function types it, and checks the
// rest's stages against it as HTPipeWithInfer would. defineTrpcProcedure
// types tRPC's input and ctx unknown, so its stage needs an annotation, and
// it takes no responseMeta, which a pipe shared with the HTTP adapters may
// carry: M, whether the pipe has one.)
type LeftOutMsg<K, Ad, M> = [K] extends [never]
  ? never
  : OneOf<K> extends infer O extends string
    ? O extends FirstOfKind
      ? [Ad] extends ['defineTrpcProcedure']
        ? `a pipe with its ${O} stage left out is no longer checked as a pipe: ${M extends true ? `leave responseMeta out too and give it a new ${O} with an annotated parameter` : "give it a new one with an annotated parameter (tRPC's input is unknown)"}: defineTrpcProcedure({ ...rest, ${O}: (${O extends 'extractAmbient' ? 'raw: Raw' : 'i: Input'}) => … })`
        : `a pipe with its ${O} stage left out is no longer checked as a pipe: pipe the rest again, HTPipeWithInfer(rest), or give it a new ${O} with ${DefWith<Ad, `{ ...rest, ${O}: (…) => … }`>}, which types its parameter`
      : `a pipe with its ${O} stage left out is no longer checked as a pipe: pipe the rest again, HTPipeWithInfer(rest), or HTPipeWithInfer(rest, { ${O}: … }) to give it a new ${O}`
    : never;
type SwappedMsg<K, Ad, M> = [K] extends [never]
  ? never
  : OneOf<K> extends infer O extends string
    ? O extends FirstOfKind
      ? [[Ad], M] extends [['defineTrpcProcedure'], true]
        ? `a pipe whose ${O} was replaced by a spread or Object.assign is no longer checked as a pipe: leave it out, and responseMeta too: const { ${O}: _, responseMeta: _m, ...rest } = pipe; defineTrpcProcedure({ ...rest, ${O} })`
        : `a pipe whose ${O} was replaced by a spread or Object.assign is no longer checked as a pipe: HTPipeWithInfer(pipe, { ${O} }) would add a second one; leave it out: const { ${O}: _, ...rest } = pipe; ${DefWith<Ad, `{ ...rest, ${O} }`>}`
      : `a pipe whose ${O} was replaced by a spread or Object.assign is no longer checked as a pipe: HTPipeWithInfer(pipe, { ${O} }) would add a second one; leave it out: const { ${O}: _, ...rest } = pipe; HTPipeWithInfer(rest, { ${O} })`
    : never;
type FirstOfKind = 'extractAmbient' | 'extractInputs' | 'sanitizeInputs';
// The adapter's define function called with A.
type DefWith<Ad, A extends string> =
  IsAny<Ad> extends true
    ? `the adapter's define function (defineExpressHandler(${A}) for Express)`
    : Ad extends string
      ? `${Ad}(${A})`
      : `the adapter's define function (defineExpressHandler(${A}) for Express)`;
type AddedMsg<K> = [K] extends [never]
  ? never
  : OneOf<K> extends infer O extends string
    ? `a pipe given ${O} by a spread is no longer checked as a pipe: add the stage with HTPipeWithInfer(pipe, { ${O}: … }); if it came from another pipe spread into this one, compose the two with HTPipe(a, b), not a spread`
    : never;
// A hand-written config: its refused stages, else what HTPipe(config)
// would report, the same checks with the same sentences (the per-stage
// deps-met checks in HipGate remain, for a config whose state can't be
// read: one with an index signature, and define*Handler's result, whose
// stages were checked when it was defined).
type HandMsg<T> =
  HandRefused<T> extends infer M
    ? [M] extends [never]
      ? HandFolds<T> extends true
        ? StateMessage<Step<Init, T, 1>>
        : never
      : M
    : never;
// (A config with no stage key, as an adapter's TConf is while tsc infers
// a literal with an unannotated stage, which tsc reports itself: the
// per-stage checks report what is missing.)
type HandFolds<T> = string extends keyof T
  ? false
  : [keyof T & RequiredStage] extends [never]
    ? false
    : SameT<T, Defined> extends true
      ? false
      : SameT<T, Defined & HasResponseMeta> extends true
        ? false
        : true;
type PipeStates<T> = T extends HipPipeState<any> ? StateOf<T> : never;
// A union-typed handler (`flag ? a : b`) passes only if every member does.
// (Distributes over an inferred copy of TConf: distributing over TConf
// itself would make the adapters' `TConf extends HipAdapterGate<TConf, …>`
// constraint circular.)
type GateMsg<TConf, Ad = never> = [TConf] extends [infer U]
  ? UntypedLiteral<U, Ad> extends true
    ? UntypedLiteralMsg<Ad>
    : OneOf<MemberMsg<U, PipeStates<U>, Ad>>
  : never;
// An adapter's TConf is unknown while tsc infers an object literal written
// in the call that has a stage or responseMeta with an unannotated
// parameter (no type parameter infers from it), and the call's error is
// the sentence for that TConf: so it covers a config written there and a
// pipe spread there with a stage or a functional responseMeta (whose
// context the adapter can't type: only an entry point that composes
// stages, a define function or HTPipeWithInfer, types one).
type UntypedLiteral<U, Ad> = [Ad] extends [never]
  ? false
  : IsAny<U> extends true
    ? false
    : unknown extends U
      ? true
      : false;
// (tRPC has no responseMeta: its sentence doesn't suggest adding one.)
type UntypedLiteralMsg<Ad> =
  IsAny<Ad> extends true
    ? UntypedHttpMsg<Ad>
    : [Ad] extends ['defineTrpcProcedure']
      ? "a stage in this adapter call has an unannotated parameter, which an adapter doesn't type: write a config as defineTrpcProcedure({ … }); add a stage to a pipe with HTPipeWithInfer(pipe, { … }) (to replace a stage, leave it out first)"
      : UntypedHttpMsg<Ad>;
type UntypedHttpMsg<Ad> =
  `a stage or responseMeta in this adapter call has an unannotated parameter, which an adapter doesn't type: write a config as ${DefCall<Ad>}; add a stage or responseMeta to a pipe with HTPipeWithInfer(pipe, { … }) (to replace a stage, leave it out first)`;
// The `this` of every entry point that takes a handler. A `never` argument
// satisfies any constraint, HipAdapterGate's and ConfigDepsMet's included
// (whatever they compute), so the entry points reject it through their
// `this` instead.
// (In Report's form, so that a generic wrapper forwarding its own handler
// type still compiles.)
export type NotNever<T> = Report<Ok<T, never>, NeverHandlerMsg>;
type NeverHandlerMsg =
  'this handler is typed never, so there are no stages to check; combining values whose types conflict (Object.assign, an intersection type) can make a type never';

// What every adapter requires of its argument: a pipe (an HTPipe,
// HTPipeWithInfer or finishPipe result, or a define function's; see
// PlainConfigMsg). `Shape` when the pipe is valid, else ONLY the sentence
// object (so tsc's message is the sentence). Generic wrappers that forward
// a TConf with the same constraint still compile.
export type HipAdapterGate<TConf, Shape, Def = any> = HipGate<
  HipError<UncheckedMsg>,
  TConf,
  Shape,
  Def
>;
// (E is the unchecked sentence's object, passed in so that when the check
// can't be resolved, inside a generic function, tsc's message, which names
// this alias with its type arguments, shows the sentence.)
export type HipGate<E, TConf, Shape, Def = true> = [
  Settled<TConf, Def>,
] extends ['ok']
  ? [GateMsg<TConf, Def>] extends [never]
    ? GateShape<Shape> & HipPipeState<any> & RedSyncGate<TConf>
    : GateError<GateMsg<TConf, Def> & string>
  : E;
// An async redactor (RedAsyncMsg), outside GateMsg: in Report's form, so
// that a generic factory whose redactor returns a type parameter's type
// (a schema's output) still compiles. (HTPipe and the define functions
// report it at the call; this is for a pipe whose redactor was replaced
// with a spread or Object.assign.)
type RedSyncGate<TConf> = [TConf] extends [infer U]
  ? [Ok<U, RedAsyncMsg<U>>] extends [never]
    ? GateError<RedAsyncMsg<U> & string>
    : unknown
  : never;
// The sentence's object, which also takes any other key: tsc's
// excess-property check would otherwise report an object literal given to
// an adapter at its first key (TS2353, "'sanitizeInputs' does not exist in
// type '{ hipthrusts_error: … }'"), whatever stage is wrong; this way it
// reports the argument (TS2345, "Property 'hipthrusts_error' is
// missing"). (Through a conditional, so that tsc prints the object, with
// the sentence, rather than this alias.) Its stages take any, so that an
// unannotated stage of a refused literal (`toExpressHandler({ …,
// execute: (c) => … })`) adds no error of its own (TS7006) to the
// sentence.
// (Written out here, not as named interfaces, so that tsc's message
// doesn't print internal names after the sentence.)
type GateError<M extends string> = M extends unknown
  ? HipError<M> & {
      extractAmbient?(raw: any): unknown;
      extractInputs?(canonical: any): unknown;
      sanitizeInputs?(unsafeInputs: any): unknown;
      preAuthorize?(context: any): unknown;
      loadResources?(context: any): unknown;
      finalAuthorize?(context: any): unknown;
      etag?(context: any): unknown;
      execute?(context: any): unknown;
      redactResponse?(unsafe: any, context: any): unknown;
      responseMeta?: unknown;
    } & { readonly [key: string]: unknown }
  : never;
// The adapter's shape without its stages and responseMeta, which the
// pipe's own checks cover.
type GateShape<Shape> = Omit<Shape, AllStageKeys | 'etag' | 'responseMeta'>;
// The members of TConf the per-stage checks are for: hand-written configs
// whose state can't be read (see HandMsg; the others got HTPipe's checks).
// (Not HTPipe / finishPipe results; see GateMsg on why it doesn't
// distribute over TConf directly.)
type Unfolded<TConf> = [TConf] extends [infer U]
  ? U extends HipPipeState<any>
    ? never
    : HandFolds<U> extends true
      ? never
      : U
  : never;

type HandWrittenDepsMet<TConf> = [TConf] extends [never]
  ? {}
  : [TConf] extends [HasRequiredStages]
    ? PreAuthorizeDepsMet<TConf> &
        LoadResourcesDepsMet<TConf> &
        FinalAuthorizeDepsMet<TConf> &
        ExecuteDepsMet<TConf> &
        RedactResponseDepsMet<TConf> &
        ReservedKeysUnshadowed<TConf>
    : {};

// The same check for the core entry points (executeHipthrustable,
// withDefaultImplementations), as an intersection with their own shape.
export type ConfigDepsMet<TConf> = HipConfigGate<HipError<UncheckedMsg>, TConf>;
export type HipConfigGate<E, TConf> = [Settled<TConf>] extends ['ok']
  ? [GateMsg<TConf>] extends [never]
    ? [TConf] extends [HipPipeState<any>]
      ? {}
      : HandWrittenDepsMet<Unfolded<TConf>>
    : HipError<GateMsg<TConf>>
  : E;

// Inside a generic function, a check that depends on the function's type
// parameter (a pipe built from a type-parameter fragment, or a stage whose
// context parameter is typed by one) can't be resolved, and tsc relates
// the call to the unresolved check with the type parameter replaced by a
// wildcard that every check accepts. Settled is 'ok' when the handler's
// first problem (or that it has none) is known, and otherwise stays
// unresolved, with a constraint ('ok' | 'no') that isn't 'ok', so the gate
// rejects. (A pipe whose checks don't depend on the type parameter, such as
// one whose sanitizer returns a schema's generic output that no stage
// reads a key of, is still accepted.)
type Settled<TConf, Ad = never> = [GateMsg<TConf, Ad>] extends [
  GateMsg<TConf, Ad>,
]
  ? 'ok'
  : 'no';
type UncheckedMsg =
  "this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)";

// ---- contextual typing of inline HTPipe arguments --------------------------
// One positional template per argument: per-stage RETURN type params (so a
// fragment's own earlier stages feed its later ones) and per-stage CONTEXT
// type params whose DEFAULT is what's available at that point (so an
// unannotated stage sees it, and an annotated one just records what it reads).
type Simplify<T> = { [K in keyof T]: T[K] } & {};
// A stage slot of the template: a function of the context whose return
// type R is inferred (an inline stage's later neighbours see it), or any
// other function. The template only infers and supplies types; the fold
// checks the stages (their context needs, a required parameter the
// lifecycle never passes, a context parameter that can't be the context),
// so for functions it must not reject anything itself:
// - `(context: C) => unknown`: for a union-typed argument whose members'
//   stages return unrelated types, R is inferred from one member only, and
//   the other member must still fit;
// - Callable (`Function`): a member whose declared context differs from
//   the one C was inferred from, and any other function. It has no call
//   signature, so it takes no part in contextual typing.
// Any other value is the fold's to report, with its sentence (NotAStage).
export type Slot<C, R> =
  | ((context: C) => R)
  | ((context: C) => unknown)
  | Callable
  | NotAStage;
// (Any other value, which the fold reports with its own sentence, as
// HTPipe's slots do: tsc's TS2322 against the slot would name the template.)
type NotAStage = {} | null | undefined;
// The parameter type of an inline stages object after state S, as argument
// N: HTPipe's check of it against S (CallErr) and the template its stages
// are typed by (Tpl). A, Z, P, L, F, E, R, G: the per-stage return type
// parameters (so a stage sees what the object's earlier stages contribute,
// and a functional responseMeta what they all do); CP, CL, CF, CE, CR, CU,
// CT, FC: the per-stage context type parameters, each defaulting to the
// context at that point (so an unannotated stage sees it, and a stage
// annotated `(ctx: any) =>` infers any into its own only).
// stagesAfter's stages and each HTPipeWithInfer argument have this type:
// scripts/gen-htpipe-overload.mjs writes this body out at each of them, as
// tsc's message would otherwise start with this alias's name rather than
// the sentence.
// prettier-ignore
export type StagesArg<S, T, N extends number, A, Z, P, L, F, E, R, G, CP, CL, CF, CE, CR, CU, CT, FC, CX> =
  CallErr<S, T, N, [A, Z, P, L, F]> & T & UnknownKeysOf<T> & Tpl<A, Z, P, L, F, E, R, G, CP, CL, CF, CE, CR, CU, CT, FC, CX>;
// The keys of an argument that are neither a stage nor responseMeta, as
// optional keys of any type: so that tsc's excess-property check (TS2561,
// which names the whole template type) doesn't reject a misspelt stage
// before T is inferred, and CallErr reports it with its sentence. (Through
// infer: inferring T from a mapped type over its own keys would lose an
// empty argument's type.)
export type UnknownKeysOf<T> =
  UnknownKeys<T> extends infer K extends PropertyKey
    ? { [P in K]?: unknown }
    : never;
// (The first extractor's or sanitizer's parameter is the raw request's or
// the canonical inputs' shape, which no type here knows: unannotated, it
// is unknown, so reading it is an error until it is annotated, not any.
// A later one's is the stage before it's output: CX, see ChainIns.)
export interface Tpl<
  A,
  Z,
  P,
  L,
  F,
  E,
  R,
  G,
  CP,
  CL,
  CF,
  CE,
  CR,
  CU,
  CT,
  FC,
  CX,
> {
  extractAmbient?: Slot<ChainIn<CX, 0>, A>;
  extractInputs?: Slot<ChainIn<CX, 1>, unknown>;
  sanitizeInputs?: Slot<ChainIn<CX, 2>, Z>;
  preAuthorize?: Slot<CP, P>;
  loadResources?: Slot<CL, L>;
  finalAuthorize?: Slot<CF, F>;
  etag?: Slot<CT, G>;
  execute?: Slot<CE, E>;
  redactResponse?: RedactSlot<CU, CR, R>;
  // (NoInfer: an annotated responseMeta infers nothing into the stages'
  // returns. Callable: as in Slot, an annotated one isn't checked here
  // (a context typed { title?: number } has no key in common with a member
  // of the final context without it); the adapters check its context
  // against the whole pipe's final context, and what it returns.)
  responseMeta?: ((ctx: NoInfer<FC>) => unknown) | Callable | NotAStage;
}
// ---- define*Handler / defineTrpcProcedure -------------------------------
// A define function is HTPipeWithInfer with one argument, the whole
// handler: its stages are typed and checked as HTPipeWithInfer types and
// checks them, except that an unannotated extractAmbient gets the adapter's
// raw request (Raw), an unannotated extractInputs its canonical inputs
// (Canon), and an unannotated sanitizeInputs what extractInputs returns
// (X), else the canonical inputs; and that what an HTPipeWithInfer
// argument leaves to the arguments after it (a missing stage, a key no
// stage before its reader provides, a responseMeta's context) is reported
// at the call, as the argument is the whole handler. The result is a pipe,
// which every adapter takes.
// (The define functions' type; the parameters are HTPipeWithInferFn's
// first overload's, with X, and NoTypeArgs: Name is the function's name,
// for its sentences.)
// (NoTypeArgs: 1.4.0's define functions took type arguments,
// `defineExpressHandler<In, Safe>(…)`; given any, the handler's parameter
// is only the sentence, with every stage taking any, so that the stale
// arguments, which would type the handler, add no misleading error of
// their own, and an unannotated stage no TS7006. (Not a constraint on
// NoTypeArgs, whose TS2344 fails the call's resolution, which leaves
// every unannotated parameter untyped.) The first extractor's and
// sanitizer's parameters take any too: typed as the raw request and the
// canonical inputs, they would fail where the stale arguments typed them.
// `<any>` and `<never>` count as type arguments.)
// prettier-ignore
export interface DefineFn<Raw, Canon, Name extends string = 'the define function'> {
  <
    NoTypeArgs = DefineTypeArgsMsg<Name>,
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never, R1 = never, G1 = never,
    X1 = never,
    S1 = Init,
    CP1 = NoArgs<NoTypeArgs, Name, CPreAt<S1, A1, Z1>, any>, CL1 = NoArgs<NoTypeArgs, Name, CLoadAt<S1, A1, Z1, P1>, any>, CF1 = NoArgs<NoTypeArgs, Name, CFinalAt<S1, A1, Z1, P1, L1>, any>,
    CE1 = NoArgs<NoTypeArgs, Name, CExecAt<S1, A1, Z1, P1, L1, F1>, any>, CR1 = CE1, CU1 = NoArgs<NoTypeArgs, Name, CUnsafeAt<S1, E1>, any>, CT1 = CE1,
    FC1 = NoArgs<NoTypeArgs, Name, MetaCtxAt<S1, A1, Z1, P1, L1, F1, E1, R1, G1>, any>,
  >(
    this: NoArgs<NoTypeArgs, Name, CallThis<S1, T1, 1, [A1, Z1, P1, L1, F1], [T1]>>,
    handler: TypeArgsGiven<NoTypeArgs, Name> & NoArgs<NoTypeArgs, Name, DefineCallErr<S1, T1, [A1, Z1, P1, L1, F1], Name> & DefineErr<S1, T1, [A1, Z1, P1, L1, F1]> & T1 & UnknownKeysOf<T1>> & DefineTpl<NoArgs<NoTypeArgs, Name, Raw, any>, NoArgs<NoTypeArgs, Name, Canon, any>, X1, A1, Z1, P1, L1, F1, E1, R1, G1, CP1, CL1, CF1, CE1, CR1, CU1, CT1, FC1>
  ): NoArgs<NoTypeArgs, Name, DefinedPipe<T1, Name>, BrokenPipe<StaleResultMsg<Name>>>;
}
// (defineTrpcProcedure types tRPC's input unknown: the stage that read it
// through a type argument needs an annotation.)
type DefineTypeArgsMsg<Name extends string> = Name extends 'defineTrpcProcedure'
  ? `${Name} takes no type arguments: remove them, and annotate the parameter of the stage that reads the input with the input's type (tRPC's input is unknown)`
  : `${Name} takes no type arguments: remove them (the define function types the stages)`;
type TypeArgsGiven<NoTypeArgs, Name extends string> =
  NoTypeArgsGiven<NoTypeArgs, Name> extends true
    ? unknown
    : HipError<DefineTypeArgsMsg<Name>>;
// Y without type arguments, else N (the stale arguments would type T1,
// the handler's own type, which then mismatches it).
type NoArgs<NoTypeArgs, Name extends string, Y, N = unknown> =
  NoTypeArgsGiven<NoTypeArgs, Name> extends true ? Y : N;
// (Whether NoTypeArgs is its default: `<any>` and `<never>` are assignable
// to it, but are type arguments too.)
type NoTypeArgsGiven<NoTypeArgs, Name extends string> =
  IsAny<NoTypeArgs> extends true
    ? false
    : [NoTypeArgs] extends [never]
      ? false
      : [NoTypeArgs] extends [DefineTypeArgsMsg<Name>]
        ? true
        : false;
type StaleResultMsg<Name extends string> =
  `this ${Name} call was given type arguments (reported at the call), so its result can't be checked here`;
// CallErr, but an inline stage's sentence (InlineMsg) is a define call's
// own: a define function types every stage, and a stage it can't type is
// one whose context depends on a type parameter (a define call in a
// generic function whose stages return values typed by it), which tsc
// can't infer through. (Annotating the stages that read those values
// works.)
type DefineCallErr<S, T, X, Name extends string> = Report<
  Ok<T, IsUnion<T> extends true ? never : DefineQ<S, T, X, Name>>,
  DefineQ<S, T, X, Name>
>;
type DefineQ<S, T, X, Name extends string> = Name extends 'defineTrpcProcedure'
  ? 'responseMeta' extends keyof T
    ? TrpcMetaMsg
    : DefineP<CallProblem<S, T, 1, X>, Name>
  : DefineP<CallProblem<S, T, 1, X>, Name>;
// (toTrpcProcedure still takes a pipe shared with the HTTP adapters that
// has one, and ignores it.)
type TrpcMetaMsg =
  'tRPC has no responseMeta: a procedure returns its value, with no status or headers to set; remove responseMeta from this defineTrpcProcedure call';
type DefineP<P, Name extends string> = P extends InlineMsg
  ? DefineGenericMsg<Name>
  : P extends HttpConfigMsg
    ? DefineHttpConfigMsg<Name>
    : P;
type DefineGenericMsg<Name extends string> =
  `a stage of this ${Name} call reads a value typed by a type parameter, which ${Name} can't infer through: annotate the stages that read it, as execute: (c: { inputs: T }) => …`;
// A define call's result. When the call fails, tsc types the result again
// without the handler (it has a stage with an unannotated parameter), so
// T1 is Uninferred: the result is then only the mark, whose sentence says
// the define call failed (HTPipeWithInfer's would name HTPipeWithInfer).
type DefinedPipe<T1, Name extends string> =
  SameT<T1, Uninferred> extends true
    ? BrokenPipe<`this ${Name} call has a type error (reported at the call), so its result can't be checked here`>
    : InferredPipe<[T1], readonly unknown[]>;
// The template a define function's handler is typed by: Tpl's, with the
// adapter's raw request and canonical inputs for the first extractor and
// sanitizer (see DefineFn). (Its own interface, rather than Tpl with
// three slots replaced, so that tsc's messages name the stages.)
export interface DefineTpl<
  Raw,
  Canon,
  X,
  A,
  Z,
  P,
  L,
  F,
  E,
  R,
  G,
  CP,
  CL,
  CF,
  CE,
  CR,
  CU,
  CT,
  FC,
> {
  extractAmbient?: Slot<Raw, A>;
  extractInputs?: Slot<Canon, X>;
  sanitizeInputs?: Slot<[X] extends [never] ? Canon : X, Z>;
  preAuthorize?: Slot<CP, P>;
  loadResources?: Slot<CL, L>;
  finalAuthorize?: Slot<CF, F>;
  etag?: Slot<CT, G>;
  execute?: Slot<CE, E>;
  redactResponse?: RedactSlot<CU, CR, R>;
  // (as Tpl's)
  responseMeta?: ((ctx: NoInfer<FC>) => unknown) | Callable | NotAStage;
}
// What a define function reports at its call besides CallErr's problems:
// what StateMessage reports of the handler (once CallErr reports nothing,
// so that a call reports one sentence). (Not for a union-typed handler,
// as CallErr: its use reports it.)
export type DefineErr<S, T, X> = Report<
  Ok<T, IsUnion<T> extends true ? never : DefineProblem<S, T, X>>,
  DefineProblem<S, T, X>
>;
// (Nothing while T isn't inferred yet: see Uninferred.)
type DefineProblem<S, T, X> =
  SameT<T, Uninferred> extends true
    ? never
    : [CallProblem<S, T, 1, X>] extends [never]
      ? Step<S, T, 1, X> extends infer N extends St
        ? StateMessage<N>
        : never
      : never;

// What an unannotated extractAmbient, extractInputs and sanitizeInputs get
// after state S, as [raw, canonical, unsafeInputs]: unknown for the first
// of its kind (the adapter's shape), and for a later one what the one
// before it returned as the lifecycle passes it on: a sanitizer gets the
// previous output (a falsy one as {}), an extractor the previous
// extractor's output spread over the raw request, typed as that output
// alone (so that reading a key of the raw request still needs an
// annotation). (A union output gives each member the keys of the others
// as optional undefined, as for an inline context: see Normalized.)
export type ChainIns<S> = S extends St
  ? [
      ChainOut<In<'extractAmbient', S['has']>, SpreadContrib<S['ambient']>>,
      ChainOut<In<'extractInputs', S['has']>, SpreadContrib<S['ex']>>,
      ChainOut<In<'sanitizeInputs', S['has']>, SanIn<S['san']>>,
    ]
  : [unknown, unknown, unknown];
type ChainIn<CX, I extends 0 | 1 | 2> = CX extends readonly [
  unknown,
  unknown,
  unknown,
]
  ? CX[I]
  : unknown;
type ChainOut<Has, Out> = Has extends true
  ? IsAny<Out> extends true
    ? unknown
    : Normalized<Simplify<Out>>
  : unknown;
// What a chained sanitizer or redactor gets from the one before it: its
// output, a falsy one as {} (the lifecycle passes `out || {}`).
type Falsy = false | 0 | 0n | '' | null | undefined;
// What a composed redactor may send (`out || {}`, see index.ts), for a
// redactor chained after another: a falsy member is {}, and a primitive
// type that has a falsy value (string, number, bigint) may be {} too.
type OrEmpty<R> =
  IsAny<R> extends true
    ? any
    : R extends unknown
      ? [R] extends [Falsy | void]
        ? {}
        : R extends string
          ? '' extends R
            ? R | {}
            : R
          : R extends number
            ? 0 extends R
              ? R | {}
              : R
            : R extends bigint
              ? 0n extends R
                ? R | {}
                : R
              : R
      : never;
type SanIn<T> =
  IsAny<T> extends true
    ? any
    : Exclude<T, Falsy> | ([Extract<T, Falsy>] extends [never] ? never : {});
// (a redactor slot whose return type R is inferred: finishPipe's)
export type RedactSlot<CU, CR, R> =
  | ((unsafe: CU, context: CR) => R)
  | ((unsafe: CU, context: CR) => unknown)
  | Callable
  | NotAStage;
type WithAZ<S extends St, A, Z> = JoinPlain<
  S,
  Flat<
    Init extends infer I extends St
      ? {
          [K in keyof St]: K extends 'ambient'
            ? [A] extends [never]
              ? {}
              : A
            : K extends 'san'
              ? [Z] extends [never]
                ? unknown
                : Z
              : K extends 'has'
                ?
                    | ([A] extends [never] ? never : 'extractAmbient')
                    | ([Z] extends [never] ? never : 'sanitizeInputs')
                : I[K];
        }
      : never
  >
>;
type AvPreAt<S extends St, A, Z> = Simplify<
  Over<CtxBase<WithAZ<S, A, Z>>, S['pre']>
>;
// (in the order the stages run: the earlier arguments' preAuthorize, this
// one's, the earlier arguments' loadResources, this one's, …; a later
// value replaces an earlier one: see Over)
type AvLoadAt<S extends St, A, Z, P> = Simplify<
  Over<Over<AvPreAt<S, A, Z>, AuthContrib<P>>, S['load']>
>;
type AvFinalAt<S extends St, A, Z, P, L> = Simplify<
  Over<Over<AvLoadAt<S, A, Z, P>, LoadContrib<L>>, S['final']>
>;
type AvExecAt<S extends St, A, Z, P, L, F> = Simplify<
  Over<AvFinalAt<S, A, Z, P, L>, AuthContrib<F>>
>;
// (what an inline redactor's `unsafe` is: the earlier redactors' output,
// else execute's)
type UnsafeAt<S extends St, E> =
  In<'redactResponse', S['has']> extends true
    ? S['resp']
    : [E] extends [never]
      ? PipeExec<S>
      : Awaited<E>;

// Chained-state helpers for the generated overloads: each position's "state
// so far" is its own defaulted type parameter (S_k = Step<S_k-1, T_k-1>), so
// position k reuses position k-1's state instead of re-folding the prefix.
type StepRaw<S, T, N extends number, X> = S extends St
  ? Join<S, ArgState<T, N, Inl<S, X, T>>>
  : never;
// (The IsUnion<T> test, with the same step on both sides, is kept for an
// argument typed with a type parameter: the step then stays deferred, and
// the call's `this` (CallThis) accepts it, so a generic wrapper that
// returns the pipe compiles; StepRaw alone is resolved far enough to fail
// it, TS2684.)
export type Step<S, T, N extends number, X = never> =
  IsUnion<T> extends true ? StepRaw<S, T, N, X> : StepRaw<S, T, N, X>;
// (Each Normalized, see there; the Raw ones, as the union is, are
// finishPipe's, which types its handler as 1.4.0 did.)
export type CPreAt<S, A, Z> = Normalized<CPreAtRaw<S, A, Z>>;
export type CLoadAt<S, A, Z, P> = Normalized<CLoadAtRaw<S, A, Z, P>>;
export type CFinalAt<S, A, Z, P, L> = Normalized<CFinalAtRaw<S, A, Z, P, L>>;
export type CExecAt<S, A, Z, P, L, F> = Normalized<
  CExecAtRaw<S, A, Z, P, L, F>
>;
// (a redactor after another one gets its output, a falsy one as {}, as
// the lifecycle passes it; finishPipe's keeps 1.4.0's type, the output)
export type CUnsafeAt<S, E> = Normalized<
  S extends St
    ? In<'redactResponse', S['has']> extends true
      ? SanIn<S['resp']>
      : UnsafeAt<S, E>
    : never
>;
export type CPreAtRaw<S, A, Z> = S extends St ? AvPreAt<S, A, Z> : never;
export type CLoadAtRaw<S, A, Z, P> = S extends St
  ? AvLoadAt<S, A, Z, P>
  : never;
export type CFinalAtRaw<S, A, Z, P, L> = S extends St
  ? AvFinalAt<S, A, Z, P, L>
  : never;
export type CExecAtRaw<S, A, Z, P, L, F> = S extends St
  ? AvExecAt<S, A, Z, P, L, F>
  : never;
export type CUnsafeAtRaw<S, E> = S extends St ? UnsafeAt<S, E> : never;
// A context (or input) that is a union, such as after a loader that may
// return nothing ({ inputs } | { inputs; doc }), with each member given
// the keys only other members have as optional undefined, as TypeScript
// types the object literals of a conditional: so that an inline stage can
// read c.doc?.owner (on the plain union, a member without doc makes it
// TS2339) and still narrow on a discriminant or with c.doc !== undefined.
// ('doc' in c then narrows nothing, as on TypeScript's own union of object
// literals.) (Not a union: as it is.)
// (Only plain-object members, and their keys: a null, array or function
// member stays as it is.)
type Normalized<U, All = U> =
  IsAny<U> extends true
    ? U
    : U extends unknown
      ? PlainObj<U> extends true
        ? [Exclude<ObjKeysOfAny<All>, keyof U>] extends [never]
          ? U
          : Simplify<
              U & { [K in Exclude<ObjKeysOfAny<All>, keyof U>]?: undefined }
            >
        : U
      : never;
type ObjKeysOfAny<B> = B extends unknown
  ? PlainObj<B> extends true
    ? keyof B
    : never
  : never;
// ---- the final context ------------------------------------------------------
// What execute returned: the stages' own execute (E), else the pipe's.
type ExecOutAt<S extends St, E> = [E] extends [never]
  ? PipeExec<S>
  : Awaited<E>;
// What the response is: the stages' own redactor output (R) when they have
// one (HTPipe chains the pipe's redactor into it), else the pipe's.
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
// afterResponse), for stages written after state S (A … G: their returns):
// everything execute saw, execute's output keys, and `response`. When an
// etag stage exists (G: the stages' own etag returns), a 304 is possible:
// execute and redactResponse were skipped, so that branch has no execute
// keys and no `response`; narrow with `if (ctx.response)` (or `'response'
// in ctx`). (A responseMeta written before the pipe's last stages gets the
// context as of where it is written; the adapter checks what it reads
// against the whole pipe's final context, as it checks any responseMeta.)
export type MetaCtxAt<S, A, Z, P, L, F, E, R, G> = S extends St
  ?
      | ExecSpread<
          CExecAt<S, A, Z, P, L, F>,
          SpreadContrib<ExecOutAt<S, E>>,
          RespAt<S, R>
        >
      | ([G] extends [never]
          ? HasETag<S> extends true
            ? Over<CExecAt<S, A, Z, P, L, F>, { response?: undefined }>
            : never
          : Over<CExecAt<S, A, Z, P, L, F>, { response?: undefined }>)
  : never;
export type CResult<S, T, N extends number, X = never> = ResultOf<
  Step<S, T, N, X>
>;
// A pipe for each state; one whose fold found a problem is marked.
// (`infer S extends St`, not `J extends St`: in a generic function that
// pipes an HTPipe result built from its type parameter, the latter's
// narrowed J, instantiated once the type parameter is known, made tsc
// give up: TS2590.)
export type ResultOf<J> = J extends infer S extends St
  ? [S['problem']] extends [never]
    ? PipeResult<S>
    : PipeResult<S> & BrokenPipe<S['problem']>
  : never;
// Marks an HTPipe result whose fold found a problem. A real (type-only) key,
// unlike the phantom: a spread keeps it whatever is spread after it. Not the
// HipError of the problem, so no adapter's constraint (which is) accepts it;
// ArgState and MemberMsg report it wherever the result is used.
// The mark is an object with one key per sentence, so two marked results
// combined (Object.assign, an intersection type, HTPipe(a, b) whose meta
// keeps one mark next to the result's own) have both keys; a property of
// two different literal types would make the whole object `never`.
export type BrokenPipe<M extends string> = M extends unknown
  ? {
      readonly hipthrusts_broken_pipe: {
        readonly [K in `hipthrusts: ${M}`]: true;
      };
    }
  : never;
// The sentences a (possibly combined) mark carries.
type MarkMsg<T> = T extends {
  readonly hipthrusts_broken_pipe: infer B extends object;
}
  ? MarkKey<keyof B>
  : never;
type MarkKey<K> = K extends `hipthrusts: ${infer M}` ? M : never;

// ---- HTPipe's per-argument check (the single variadic signature) --------
// Argument I's parameter type is intersected with this: unknown, or the
// sentence of the problem argument I brings (CallErr, against the state of
// the arguments before it). The states before each argument are folded once
// per call (StatesBefore), so the check stays linear in the argument count.
type StatesBefore<
  Ts extends readonly unknown[],
  S extends St = Init,
  I extends 0[] = [0],
  Acc extends unknown[] = [],
> = Ts extends readonly [infer H, ...infer R]
  ? Join<S, ArgState<H, I['length'], Inl<S, never, H>>> extends infer N extends
      St
    ? StatesBefore<R, N, [...I, 0], [...Acc, S]>
    : Acc
  : Acc;
type IndexNum<I> = I extends `${infer N extends number}` ? N : never;
type NextNum<N extends number, A extends 0[] = []> = A['length'] extends N
  ? [...A, 0]['length']
  : NextNum<N, [...A, 0]>;
type ArgErrAt<Ts extends readonly unknown[], I> = [IndexNum<I>] extends [never]
  ? unknown
  : CallErr<
      StatesBefore<Ts>[IndexNum<I>],
      Ts[IndexNum<I>],
      NextNum<IndexNum<I>> & number
    >;
// The whole rest parameter's check. An array spread (the types don't know
// how many fragments) fails every element with the sentence. (When tsc
// can't infer the arguments at all, Ts is the constraint C; the call's
// error is then tsc's own, and the result says so: AssembledPipe.)
export type ArgChecks<Ts extends readonly unknown[], C> = {
  [I in keyof Ts]: number extends Ts['length']
    ? SameT<Ts, C> extends true
      ? unknown
      : HipError<ArraySpreadMsg>
    : ArgErrAt<Ts, I>;
};
// The context HTPipe's own slots give an unannotated inline stage (see
// AssemblyStages in index.ts): a named type, so that reading from it is an
// error that says what to do, and so that the stage is told apart from an
// annotated one (by its marker key, whose type no annotation has).
export interface HTPipe_does_not_type_inline_ctx__annotate_it_or_use_stagesAfter_or_HTPipeWithInfer {
  readonly '~inlineCtx': InlineCtxMark;
}
interface InlineCtxMark {
  readonly '~inlineCtxMark': true;
}
type NoCtx =
  HTPipe_does_not_type_inline_ctx__annotate_it_or_use_stagesAfter_or_HTPipeWithInfer;
// A stage of T typed by those slots (a context parameter typed NoCtx). Not
// an identity check: in a generic wrapper's fragment (a context type built
// from a type parameter) tsc relates it with the type parameters replaced
// by any, and must see no inline stage there (see Report).
type InlineKey<T> = keyof {
  [K in keyof T & RefusedKeys as T[K] extends (...a: infer A) => any
    ? IsNoCtx<A[0]> extends true
      ? K
      : IsNoCtx<A[1]> extends true
        ? K
        : never
    : never]: 0;
};
type IsNoCtx<C> = [C] extends [never]
  ? false
  : IsAny<C> extends true
    ? false
    : [C] extends [NoCtx]
      ? true
      : false;
export type InlineMsg =
  "a stage in this HTPipe call has an unannotated parameter, and HTPipe doesn't infer stage types: annotate it, (c: { … }) => …, write those stages with stagesAfter(pipe, { … }), which types them from the pipe before them, or call HTPipeWithInfer, which infers them";
// HTPipe's result for the arguments Ts (C: as above).
export type AssembledPipe<
  Ts extends readonly unknown[],
  C,
> = number extends Ts['length']
  ? SameT<Ts, C> extends true
    ? ResultOf<ProblemState<HTPipeFailedMsg>>
    : ResultOf<FoldAll<Ts>>
  : ResultOf<FoldAll<Ts, true>>;
type HTPipeFailedMsg =
  "this HTPipe call has a type error (reported at the call), so its result can't be checked here";
// HTPipeWithInfer's result: when its call fails, tsc types it again without
// its context-sensitive arguments (an inline stage with an unannotated
// parameter), whose types are then the overloads' default, Uninferred; the
// fold would report what those stages lack ("the handler has no
// finalAuthorize stage"), so the result says the call failed instead.
// (A problem the fold finds in the other arguments, such as a refused
// shape, is still the result's.)
export type InferredPipe<Ts extends readonly unknown[], C> =
  HasUninferred<Ts> extends true
    ? [FoldAll<Ts, true>['problem']] extends [never]
      ? ResultOf<ProblemState<InferFailedMsg>>
      : AssembledPipe<Ts, C>
    : AssembledPipe<Ts, C>;
type HasUninferred<Ts> = Ts extends readonly [infer H, ...infer R]
  ? SameT<H, Uninferred> extends true
    ? true
    : HasUninferred<R>
  : false;
type InferFailedMsg =
  "this HTPipeWithInfer call has a type error (reported at the call), so its result can't be checked here";
// (FoldAll's U: an argument typed unknown gives the result UnknownArgMsg's
// problem, so that it is reported where it is used.) When a call
// has an error, tsc types the result with the arguments it can infer
// without their unannotated stages, and gives those arguments the type
// unknown: so an inline stage's argument is unknown there too, and its
// sentence (InlineMsg) is at the call. (Not reported at the call itself:
// while an inline stage is contextually typed, its argument is unknown in
// the parameter types and in `this`.)
type StepU<S, T, N extends number> = unknown extends T
  ? IsAny<T> extends true
    ? Step<S, T, N>
    : S extends St
      ? Join<S, ProblemState<UnknownArgMsg<N>>>
      : never
  : Step<S, T, N>;
type UnknownArgMsg<N extends number> =
  `argument ${N}'s type is unknown: it is typed unknown, or (in an HTPipe call with an error) it has a stage with an unannotated parameter, which HTPipe doesn't type; pass a fragment whose stages have declared types`;
// HTPipe's `this`: a union-typed or never argument's sentence (see
// CallThis).
export type AssembledThis<Ts extends readonly unknown[]> =
  number extends Ts['length']
    ? unknown
    : Report<
        Ok<Ts[number], FirstStr<[ThisArgs<[...Ts]>, NeverArgP<Ts>]>>,
        FirstStr<[ThisArgs<[...Ts]>, NeverArgP<Ts>]>
      >;
type NeverAt<
  Ts extends readonly unknown[],
  I extends 0[] = [0],
> = Ts extends readonly [infer H, ...infer R]
  ? [H] extends [never]
    ? I['length']
    : NeverAt<R, [...I, 0]>
  : never;
type NeverArgP<Ts extends readonly unknown[]> = [NeverAt<Ts>] extends [never]
  ? never
  : NeverArgMsg<NeverAt<Ts> & number>;

// ---- what a handler sends -------------------------------------------------
// HipResponseBody<P>: the body a pipe (or a define function's result, or
// any handler object with a redactResponse) sends on success: the type
// redactResponse is DECLARED to return, before JSON serialization, and what
// toTrpcProcedure's procedure resolves to. Not the error bodies
// (hipErrorToBody's), a 304 (no body) or responseMeta's status and headers.
// `never` for an object with no redactResponse; a union of pipes gives the
// union of their bodies. (An async redactor is a compile error at the
// adapters, RedAsyncMsg; at run time its Promise is answered with a 500, so
// a thenable member is left out, not awaited.)
//
// It is never narrower than the redactor's declared types allow, so it is
// `unknown` for:
// - a redactor typed in an earlier pipe, once any earlier stage is
//   replaced, added or left out (StaleRedMark, see StaleRed; KeptRedMark,
//   kept across an execute, too), and one reused outside its own pipe (a
//   spread over another pipe's stages, a reference in a later call:
//   ReusedRed). Its declared return type was worked out from the earlier
//   context, and says nothing about what it passes through (a pass-through
//   `r => r.user`, a rest-spread one, a nested key, an inferred
//   `execute: c => c.user`). Leaving it out and writing an allowlist
//   redactor in the same call gives a precise type again.
// - a redactor whose return type is `any`.
// (Not proof of redaction: a redactor that spreads or passes on a value
// instead of picking fields sends whatever it holds at run time, which a
// value typed Safe may hold more of. So it is narrower than what is sent
// for an annotated pass-through redactor, a wrapper or annotated variable
// around a pipe's redactor, a pass-through written in a call that keeps an
// inferred stage whose upstream changed, or a conditional spread of a stage
// (TypeScript reduces it to the pipe's own stage type); see
// docs/adapters.md#when-it-is-narrower-than-what-is-sent. An allowlist
// redactor, which builds a new object from primitives it picks, is
// precise; a key whose value is an object it was given passes that on.)
// (Chained redactors: the composed one's type is already OrEmpty.)
export type HipResponseBody<P> = P extends unknown
  ? 'redactResponse' extends keyof P
    ? P extends HipPipeState<any>
      ? StateOf<P> extends infer S extends St
        ? S extends unknown
          ? [Extract<S['has'], KeptRedMark | StaleRedMark>] extends [never]
            ? BodyOf<P['redactResponse' & keyof P]>
            : unknown
          : never
        : never
      : [ReusedRed<GetM<P, 'redactResponse'>, never>] extends [never]
        ? BodyOf<P['redactResponse' & keyof P]>
        : unknown
    : never
  : never;
type BodyOf<F> =
  Exclude<Ret<F>, PromiseLike<unknown>> extends infer B
    ? 0 extends 1 & B
      ? unknown
      : B
    : never;
