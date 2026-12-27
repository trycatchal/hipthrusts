export type Constructor<T = {}> = new (...args: any[]) => T;

// The out-of-band channel slice-style sanitizers use to hand the raw,
// not-yet-sanitized remainder to the next sanitizer in a chain. Core DELETES
// this key after the sanitize stage, so raw input can flow BETWEEN chained
// sanitizers but can never reach preAuthorize or anything after it — nothing
// survives sanitization except what a sanitizer explicitly returned.
// Symbol.for() so the marker survives dual-package (ESM+CJS) loading; the
// unique-symbol assertion lets it be used as a literal key in types.
export const UNSAFE_SLICES: unique symbol = Symbol.for(
  'hipthrusts.unsafeSlices'
) as never;

// The type-level face of the raw-remainder channel. A named interface (rather
// than an inline computed symbol key) so declaration emit in dependent
// modules can reference it.
export interface HasUnsafeSlices {
  [UNSAFE_SLICES]: Record<string, any>;
}

// What downstream stages actually see as `ctx.inputs`: the sanitize output
// minus the raw-remainder channel (core strips it at runtime; this strips it
// from the type).
export type SanitizedOnly<T> = T extends object
  ? Omit<T, typeof UNSAFE_SLICES>
  : T;

// Derives a nested requirement type from a dot path — the "key of a key"
// indication used by selector composers (RedactResponseByKey) and the
// mongoose loaders' ctxRef specs:
// 'inputs.body.user' -> { inputs: { body: { user: unknown } } }
export type NestedPathReq<TPath extends string> =
  TPath extends `${infer THead}.${infer TRest}`
    ? { [K in THead]: NestedPathReq<TRest> }
    : { [K in TPath]: unknown };

export type PromiseOrSync<T> = Promise<T> | T;
export type PromiseResolveOrSync<T> = T extends Promise<infer U> ? U : T;

// Post-response work a stage schedules with `ctx.defer(task)`. Tasks run only
// after a successful response (including a 304), in registration order, one
// after another; a throwing/rejecting task is routed to the adapter's onError
// with phase 'defer' and never affects the response.
export type DeferredTask = () => PromiseOrSync<void>;
export type Defer = (task: DeferredTask) => void;

// `defer` is provided by the lifecycle itself on every stage context from
// preAuthorize onward (and on the final context responseMeta receives). It is
// RESERVED: a stage contribution named `defer` is a compile error
// (ReservedKeysUnshadowed) and a runtime HipInternal.
export interface HasDefer {
  defer: Defer;
}

export type ReservedContextKey = 'defer';

// What an `etag` stage may return: the opaque tag (unquoted — the library adds
// the quotes and the W/ prefix), optionally marked weak, or null/undefined for
// "no validator for this response".
export type ETagValue = string | { value: string; weak?: boolean };
export type ETagResult = ETagValue | null | undefined;

// The optional conditional-GET stage. It runs after finalAuthorize and before
// execute, for GET/HEAD requests on the HTTP adapters only. A match with the
// request's If-None-Match skips execute + redactResponse and answers 304.
// Single-valued: composing two fragments that both declare `etag` keeps the
// right one (like responseMeta), it does not chain.
export interface OptionallyHasETag<TContextIn> {
  etag?: (context: TContextIn) => PromiseOrSync<ETagResult>;
}

export type AllAsyncStageKeys = 'loadResources' | 'finalAuthorize' | 'execute';
export type AllSyncStageKeys =
  | 'extractAmbient'
  | 'extractInputs'
  | 'sanitizeInputs'
  | 'preAuthorize'
  | 'redactResponse';
export type AllStageKeys = AllAsyncStageKeys | AllSyncStageKeys;

export interface OptionallyHasExtractAmbient<TUnsafe, TContextInit> {
  extractAmbient?: (unsafe: TUnsafe) => TContextInit;
}

export interface HasExtractAmbient<TUnsafe, TContextInit> {
  extractAmbient: (unsafe: TUnsafe) => TContextInit;
}

export interface OptionallyHasExtractInputs<TContextIn, TUnsafeInputs> {
  extractInputs?: (context: TContextIn) => TUnsafeInputs;
}

export interface HasExtractInputs<TContextIn, TUnsafeInputs> {
  extractInputs: (context: TContextIn) => TUnsafeInputs;
}

export interface OptionallyHasSanitizeInputs<TUnsafeInputs, TSafeInputs> {
  sanitizeInputs?: (unsafeInputs: TUnsafeInputs) => TSafeInputs;
}

export interface HasSanitizeInputs<TUnsafeInputs, TSafeInputs> {
  sanitizeInputs: (unsafeInputs: TUnsafeInputs) => TSafeInputs;
}

export interface HasPreAuthorize<TContextIn, TContextOut> {
  preAuthorize: (context: TContextIn) => TContextOut;
}

export interface OptionallyHasPreAuthorize<TContextIn, TContextOut> {
  preAuthorize?: (context: TContextIn) => TContextOut;
}

export interface OptionallyHasLoadResources<TContextIn, TContextOut> {
  loadResources?: (context: TContextIn) => PromiseOrSync<TContextOut>;
}

export interface HasLoadResources<TContextIn, TContextOut> {
  loadResources: (context: TContextIn) => PromiseOrSync<TContextOut>;
}

export interface OptionallyHasFinalAuthorize<TContextIn, TContextOut> {
  finalAuthorize?: (context: TContextIn) => PromiseOrSync<TContextOut>;
}

export interface HasFinalAuthorize<TContextIn, TContextOut> {
  finalAuthorize: (context: TContextIn) => PromiseOrSync<TContextOut>;
}

export interface OptionallyHasExecute<TContextIn, TUnsafeResponse> {
  execute?: (context: TContextIn) => PromiseOrSync<TUnsafeResponse>;
}

export interface HasExecute<TContextIn, TUnsafeResponse> {
  execute: (context: TContextIn) => PromiseOrSync<TUnsafeResponse>;
}

// The second parameter is the final lifecycle context (everything execute
// saw), so redaction can depend on e.g. the caller's role without smuggling
// authz flags through the execute return value. The runtime always passes it;
// it is declared optional so existing one-argument call sites keep compiling,
// and TS's parameter-optionality laxity means two-parameter redactors with a
// required, precisely-typed context still satisfy the shape.
export interface OptionallyHasRedactResponse<TUnsafeResponse, TResponse> {
  redactResponse?: (unsafe: TUnsafeResponse, context?: any) => TResponse;
}

export interface HasRedactResponse<TUnsafeResponse, TResponse> {
  redactResponse: (unsafe: TUnsafeResponse, context?: any) => TResponse;
}

export type HasRequiredStages = HasSanitizeInputs<any, any> &
  HasPreAuthorize<any, any> &
  HasFinalAuthorize<any, any> &
  HasExecute<any, any> &
  HasRedactResponse<any, any>;

export type OptionalStagesShape = OptionallyHasExtractAmbient<any, any> &
  OptionallyHasExtractInputs<any, any> &
  OptionallyHasLoadResources<any, any>;

export type HasAllStagesDefined = HasExtractAmbient<any, any> &
  HasExtractInputs<any, any> &
  HasSanitizeInputs<any, any> &
  HasPreAuthorize<any, any> &
  HasLoadResources<any, any> &
  HasFinalAuthorize<any, any> &
  HasExecute<any, any> &
  HasRedactResponse<any, any>;

export type AllStagesOptionalShape = OptionallyHasExtractAmbient<any, any> &
  OptionallyHasExtractInputs<any, any> &
  OptionallyHasSanitizeInputs<any, any> &
  OptionallyHasPreAuthorize<any, any> &
  OptionallyHasLoadResources<any, any> &
  OptionallyHasFinalAuthorize<any, any> &
  OptionallyHasExecute<any, any> &
  OptionallyHasRedactResponse<any, any>;

/*
type Funcs = {
  a: () => void;
  v: (text: string) => number;
};
type IPFuncs = IntersectProperties<Funcs>;
// type IPFuncs = (() => void) & ((text: string) => number) 👍
type Foo = { a: string; b: number };
type Bar = IntersectProperties<Foo>;
// type Bar = string & number 😕
*/

// (`-?`: a stage's context parameter may declare optional keys, whose
// entries here would be optional too, and an optional property doesn't
// match the Record below: the whole check would then be never, so the
// handler's type would be inferred as never.)
type IntersectProperties<T extends object> = keyof T extends never
  ? {}
  : { [K in keyof T]-?: (arg: T[K]) => void } extends Record<
        keyof T,
        (arg: infer A) => void
      >
    ? A
    : never;

// The canonical any-detection trick: `any` is the only type where `0 extends 1 & T`.
type IsAny<T> = 0 extends 1 & T ? true : false;

// Resolved (unmet) constraint marker. Instead of collapsing the whole deps-met
// intersection to `never` — which makes TS report the useless "not assignable
// to parameter of type 'never'" — an unmet dependency resolves to this branded
// type, so the compiler error names the consuming stage and the missing
// context key.
export interface HipDepNotMet<TStage extends string, TKey> {
  __hipDepNotMet: [TStage, TKey];
}

// A stage's (promise-resolved) return type, or `never` when the stage is
// absent/optional on T.
type StageReturnOf<T, K extends AllStageKeys> =
  T extends Record<K, (...args: any[]) => infer R>
    ? PromiseResolveOrSync<R>
    : never;

// Does any union member of TReturn carry TKey with a TValue-compatible value?
// Distributing via Extract (a) tolerates conditional stage returns like
// `{} | { doc: Doc }`, and (b) naturally ignores the `false` members of
// authorization-stage returns.
type ProvidesKey<TReturn, TKey extends PropertyKey, TValue> = [
  Extract<TReturn, Record<TKey, TValue>>,
] extends [never]
  ? false
  : true;

// ctx.inputs / ctx.ambient for a stage after preAuthorize: the lifecycle's,
// unless a stage before it returns the key, whose value then replaces it
// (each stage's result is spread over the context): the last such stage
// must provide it.
type InitKeyUpTo<
  T,
  TValue,
  TKey extends PropertyKey,
  TStage extends string,
  TBefore extends AllStageKeys[],
> = TBefore extends [
  ...infer Init extends AllStageKeys[],
  infer K extends AllStageKeys,
]
  ? TKey extends KeysOf<StageReturnOf<T, K>>
    ? IsAny<TValue> extends true
      ? {}
      : ProvidesKey<StageReturnOf<T, K>, TKey, TValue> extends true
        ? {}
        : HipDepNotMet<TStage, TKey>
    : InitKeyUpTo<T, TValue, TKey, TStage, Init>
  : ReturnedTypeUpToPreAuthorize<TValue, TKey>;
type KeysOf<T> = T extends object ? keyof T : never;
type AfterFinalStages = ['preAuthorize', 'loadResources', 'finalAuthorize'];

type ReturnedTypeUpToPreAuthorize<TValue, TKey> = TKey extends 'inputs'
  ? HasSanitizeInputs<any, TValue>
  : TKey extends 'ambient'
    ? HasExtractAmbient<any, TValue>
    : {};

// preAuthorize is synchronous: the lifecycle does not await it. A Promise is
// an object, so an `async` preAuthorize would pass authorization even when it
// resolves to false (the runtime now rejects it with a 500). This marker is
// what a Promise-returning preAuthorize must satisfy, so the compiler error
// names the problem. Move async checks to finalAuthorize.
export interface HipPreAuthorizeMustBeSync {
  __hipPreAuthorizeMustBeSync: 'preAuthorize must be synchronous: it returned a Promise';
}

// Does any union member of a stage's return type look like a Promise?
// `any` / `unknown` returns are let through (nothing to check).
export type ReturnsPromiseLike<TReturn> =
  IsAny<TReturn> extends true
    ? false
    : [Extract<TReturn, PromiseLike<any>>] extends [never]
      ? false
      : true;

// `{}`, or the HipPreAuthorizeMustBeSync marker under the `preAuthorize` key
// when a preAuthorize return type TOut includes a Promise. Takes the return
// type alone for the define* helpers and finishPipe, which infer it.
export type PreAuthorizeOutIsSync<TOut> =
  ReturnsPromiseLike<TOut> extends true
    ? { preAuthorize: HipPreAuthorizeMustBeSync }
    : {};

// The same check on a whole config, for the adapters (via PreAuthorizeDepsMet).
export type PreAuthorizeIsSync<T extends HasPreAuthorize<any, any>> =
  PreAuthorizeOutIsSync<ReturnType<T['preAuthorize']>>;

// The falsy values an authorization stage may return besides false, which
// deny as false does (the `token && { scope }` idiom). NaN, the other falsy
// number, has no type of its own.
export type AuthorizeDenial = null | undefined | '' | 0 | 0n;

// What a synchronous authorization stage may return: a boolean, a denial, or
// an object that is not a Promise. A constraint, not a conditional type, so
// it keeps inference intact (PreAuthorize(...) and friends).
export type SyncAuthorizeResult =
  | boolean
  | AuthorizeDenial
  | (object & { then?: undefined });

// (Only extractAmbient and sanitizeInputs run before preAuthorize, so a
// top-level key other than ambient, inputs and defer is one no stage
// provides: undefined at run time, which a deny check written
// `!ctx.blocked` reads as "not blocked". A key typed any, or an index
// signature, isn't checked, as in the other stages' checks.)
export type PreAuthorizeDepsMet<T extends HasPreAuthorize<any, any>> =
  IntersectProperties<{
    [P in keyof Parameters<T['preAuthorize']>[0]]: [P] extends [AllInitKeys]
      ? ReturnedTypeUpToPreAuthorize<Parameters<T['preAuthorize']>[0][P], P>
      : string extends P
        ? {}
        : number extends P
          ? {}
          : IsAny<Parameters<T['preAuthorize']>[0][P]> extends true
            ? {}
            : HipDepNotMet<'preAuthorize', P>;
  }> &
    PreAuthorizeIsSync<T>;

type OptionalLoadResourcesParams<T> = [T] extends [HasLoadResources<any, any>]
  ? Parameters<T['loadResources']>[0]
  : {};

type ReturnedSomewhereUpToLoadResources<
  TOut,
  TValue,
  TKey extends string | symbol | number,
> =
  IsAny<TValue> extends true
    ? {}
    : ProvidesKey<
          StageReturnOf<TOut, 'preAuthorize'>,
          TKey,
          TValue
        > extends true
      ? {}
      : HipDepNotMet<'loadResources', TKey>;

// Keys the lifecycle itself provides (not a stage contribution): `ambient`
// and `inputs` are checked against extractAmbient/sanitizeInputs, `defer`
// is always present.
type AllInitKeys = 'ambient' | 'inputs' | ReservedContextKey;

export type LoadResourcesDepsMet<T> = IntersectProperties<{
  [P in keyof OptionalLoadResourcesParams<T>]: [P] extends [AllInitKeys]
    ? InitKeyUpTo<
        T,
        OptionalLoadResourcesParams<T>[P],
        P,
        'loadResources',
        ['preAuthorize']
      >
    : ReturnedSomewhereUpToLoadResources<
        T,
        OptionalLoadResourcesParams<T>[P],
        P
      >;
}>;

type ReturnedSomewhereUpToFinalAuthorize<
  TOut,
  TValue,
  TKey extends string | symbol | number,
> =
  IsAny<TValue> extends true
    ? {}
    : ProvidesKey<
          StageReturnOf<TOut, 'loadResources'>,
          TKey,
          TValue
        > extends true
      ? {}
      : ProvidesKey<
            StageReturnOf<TOut, 'preAuthorize'>,
            TKey,
            TValue
          > extends true
        ? {}
        : HipDepNotMet<'finalAuthorize', TKey>;

export type FinalAuthorizeDepsMet<T extends HasFinalAuthorize<any, any>> =
  IntersectProperties<{
    [P in keyof Parameters<T['finalAuthorize']>[0]]: [P] extends [AllInitKeys]
      ? InitKeyUpTo<
          T,
          Parameters<T['finalAuthorize']>[0][P],
          P,
          'finalAuthorize',
          ['preAuthorize', 'loadResources']
        >
      : ReturnedSomewhereUpToFinalAuthorize<
          T,
          Parameters<T['finalAuthorize']>[0][P],
          P
        >;
  }>;

type OptionalExecuteParams<T> = [T] extends [HasExecute<any, any>]
  ? Parameters<T['execute']>[0]
  : {};

type ReturnedSomewhereUpToExecute<
  TOut,
  TValue,
  TKey extends string | symbol | number,
  TStage extends string = 'execute',
> =
  IsAny<TValue> extends true
    ? {}
    : ProvidesKey<
          StageReturnOf<TOut, 'finalAuthorize'>,
          TKey,
          TValue
        > extends true
      ? {}
      : ProvidesKey<
            StageReturnOf<TOut, 'loadResources'>,
            TKey,
            TValue
          > extends true
        ? {}
        : ProvidesKey<
              StageReturnOf<TOut, 'preAuthorize'>,
              TKey,
              TValue
            > extends true
          ? {}
          : HipDepNotMet<TStage, TKey>;

export type ExecuteDepsMet<T> = IntersectProperties<{
  [P in keyof OptionalExecuteParams<T>]: [P] extends [AllInitKeys]
    ? InitKeyUpTo<
        T,
        OptionalExecuteParams<T>[P],
        P,
        'execute',
        AfterFinalStages
      >
    : ReturnedSomewhereUpToExecute<T, OptionalExecuteParams<T>[P], P>;
}>;

type ReturnedSomewhereUpToRedactResponse<TOut, TValue> =
  IsAny<TValue extends Record<any, infer V> ? V : never> extends true
    ? {}
    : [Extract<StageReturnOf<TOut, 'execute'>, TValue>] extends [never]
      ? HipDepNotMet<'redactResponse', keyof TValue>
      : {};

// Infers the declared type of a redactor's optional context parameter; for a
// one-parameter redactor this resolves to `unknown` (no context requirements).
type RedactResponseCtxParam<T> = T extends {
  redactResponse: (unsafe: any, context: infer C) => any;
}
  ? C
  : unknown;

export type RedactResponseDepsMet<T extends HasRedactResponse<any, any>> =
  IntersectProperties<{
    [P in keyof Parameters<
      T['redactResponse']
    >[0]]: ReturnedSomewhereUpToRedactResponse<
      T,
      Record<P, Parameters<T['redactResponse']>[0][P]>
    >;
  }> &
    // A two-parameter redactor's declared context keys participate in the
    // deps-met machinery like execute's do (the runtime passes execute's
    // context to redactResponse).
    IntersectProperties<{
      [P in keyof RedactResponseCtxParam<T>]: [P] extends [AllInitKeys]
        ? InitKeyUpTo<
            T,
            RedactResponseCtxParam<T>[P],
            P,
            'redactResponse',
            AfterFinalStages
          >
        : ReturnedSomewhereUpToExecute<
            T,
            RedactResponseCtxParam<T>[P],
            P,
            'redactResponse'
          >;
    }>;

// Resolved marker for a stage whose object contribution would shadow a key the
// lifecycle reserves (`defer`): the compiler error names the stage and key,
// and its third argument is the sentence (see ReservedKeyMarker).
export interface HipReservedContextKey<
  TStage extends string,
  TKey,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  TMessage extends string = string,
> {
  __hipReservedContextKey: [TStage, TKey];
}
// (through a conditional, so that tsc names the interface, with the
// sentence, rather than this alias)
type ReservedKeyMarker<TStage extends string, TKey> = TStage extends string
  ? HipReservedContextKey<
      TStage,
      TKey,
      `hipthrusts: ${TStage} contributes ctx.${TKey & string}, but that key is reserved by the lifecycle; rename it`
    >
  : never;

// Distributes over the union of a stage's returns (boolean members drop out).
type ShadowedReservedKeys<TReturn> =
  IsAny<TReturn> extends true
    ? never
    : TReturn extends object
      ? keyof TReturn & ReservedContextKey
      : never;

type StageUnshadowed<T, K extends AllStageKeys> = [
  ShadowedReservedKeys<StageReturnOf<T, K>>,
] extends [never]
  ? {}
  : Record<K, ReservedKeyMarker<K, ShadowedReservedKeys<StageReturnOf<T, K>>>>;

// The same check on the stage returns a define*Handler helper infers
// (TPreAuthOut, TLoadResourcesOut, TFinalAuthOut).
export type StageOutsUnshadowed<TPre, TLoad, TFinal> = OutUnshadowed<
  'preAuthorize',
  TPre
> &
  OutUnshadowed<'loadResources', PromiseResolveOrSync<TLoad>> &
  OutUnshadowed<'finalAuthorize', PromiseResolveOrSync<TFinal>>;
// (a predicate tested against true, as PreAuthorizeOutIsSync does: a
// return type that is a type parameter then gives {}, not a conditional
// type nothing is assignable to)
type OutUnshadowed<K extends AllStageKeys, TReturn> =
  HasReservedKey<TReturn> extends true
    ? Record<K, ReservedKeyMarker<K, ShadowedReservedKeys<TReturn>>>
    : {};
type HasReservedKey<TReturn> = [ShadowedReservedKeys<TReturn>] extends [never]
  ? false
  : true;

// No context-contributing stage may return a reserved key.
export type ReservedKeysUnshadowed<T> = StageUnshadowed<T, 'preAuthorize'> &
  StageUnshadowed<T, 'loadResources'> &
  StageUnshadowed<T, 'finalAuthorize'>;
