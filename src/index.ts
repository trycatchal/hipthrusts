import { HipBadInputs, HipInternal } from './errors.js';
import {
  authorizationPassed,
  isHasExecute,
  isHasExtractAmbient,
  isHasExtractInputs,
  isHasFinalAuthorize,
  isHasLoadResources,
  isHasPreAuthorize,
  isHasRedactResponse,
  isHasSanitizeInputs,
} from './core.js';
import {
  Execute,
  ExtractAmbient,
  ExtractInputs,
  FinalAuthorize,
  LoadResources,
  PreAuthorize,
  RedactResponse,
  SanitizeInputs,
} from './lifecycle-functions.js';
import {
  assertNotThenable,
  assertStoredValueNotPromise,
  projectedAuthorizationPassed,
  type StoredValueSource,
} from './stage-results.js';
import {
  AllStageKeys,
  HasUnsafeSlices,
  HasRedactResponse,
  HasSanitizeInputs,
  NestedPathReq,
  PromiseResolveOrSync,
  UNSAFE_SLICES,
  SyncAuthorizeResult,
} from './types.js';
import type {
  CExecAt,
  CFinalAt,
  CLoadAt,
  CPreAt,
  CallErr,
  CallThis,
  CResult,
  CUnsafeAt,
  FoldAll,
  ResultOf,
  CallThisAll,
  Init,
  Step,
  Tpl,
  Uninferred,
} from './pipe-state.js';

// The sync-stage helpers below store a projector's (or a slice sanitizer's)
// result under a key, where the lifecycle's own check on the stage's result
// can't see it. A native Promise there is a 500, its rejection marked
// handled; any other value, a lazy thenable included, is stored unchanged.
// See assertStoredValueNotPromise.
function notPromise<T>(value: T, source: StoredValueSource): T {
  assertStoredValueNotPromise(value, source);
  return value;
}

// The type of the object a *To / *FromTo helper returns: its value under the
// key it stores under. The helper stores under the one key it is given, so a
// key typed as a union ('a' | 'b') gives a union of one-key objects, not one
// object with every key; a later stage that reads a key must then handle its
// absence. (The authorize helpers store only a passing value, so their value
// type leaves out false.)
type StoredAt<TKey extends string, TValue> = TKey extends string
  ? Record<TKey, TValue>
  : never;

type FunctionTaking<TIn> = (param: TIn) => any;

type HasTypedFunctionOn<T, K extends string> = Record<K, FunctionTaking<T>>;

export function fromWrappedInstanceMethod<
  TIn,
  TOut extends ReturnType<TInstance[TMethodName]>,
  TInstance extends HasTypedFunctionOn<TIn, TMethodName>,
  TMethodName extends string,
>(instanceMethodName: TMethodName) {
  return function (instance: TInstance) {
    return Promise.resolve(function (arg: TIn): Promise<TOut> {
      return Promise.resolve(instance[instanceMethodName](arg) as TOut);
    });
  };
}

export function NoopPreAuth() {
  return PreAuthorize(() => true);
}

export function NoopFinalAuth() {
  return FinalAuthorize(() => true);
}

export function ExtractAmbientFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return ExtractAmbient((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function ExtractAmbientTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return ExtractAmbient((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx), {
        stage: 'extractAmbient',
        helper: 'ExtractAmbientTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

export function ExtractAmbientFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return ExtractAmbient((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx[whereToLook]), {
        stage: 'extractAmbient',
        helper: 'ExtractAmbientFromTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

export function ExtractInputsFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return ExtractInputs((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function ExtractInputsTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return ExtractInputs((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx), {
        stage: 'extractInputs',
        helper: 'ExtractInputsTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

export function ExtractInputsFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return ExtractInputs((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx[whereToLook]), {
        stage: 'extractInputs',
        helper: 'ExtractInputsFromTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

export function SanitizeInputsFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return SanitizeInputs((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function SanitizeInputsTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return SanitizeInputs((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx), {
        stage: 'sanitizeInputs',
        helper: 'SanitizeInputsTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

export function SanitizeInputsFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return SanitizeInputs((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx[whereToLook]), {
        stage: 'sanitizeInputs',
        helper: 'SanitizeInputsFromTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

// Per-slice sanitization for HTTP-style handlers whose inputs are the
// canonical { params, query, body, headers } object. Each named slice is
// sanitized by its function; the RAW remainder travels to the next chained
// sanitizer under UNSAFE_SLICES only — core deletes that key after the
// sanitize stage, so ONLY explicitly-sanitized slices reach later stages
// (want a raw slice through? say so: `{ query: (q) => q }`). Fragments chain
// via HTPipe: a later fragment's slices are added (right wins on a clash,
// re-sanitizing from the raw slice), and its output carries the union of all
// named slices.
export function SanitizeInputsSlices<
  TSanitizers extends Record<string, (unsafeSlice: any) => any>,
>(sanitizers: TSanitizers) {
  type SafeSlices = {
    [K in keyof TSanitizers]: ReturnType<TSanitizers[K]>;
  };
  return SanitizeInputs(
    (unsafeInputs: Record<string, any>): SafeSlices & HasUnsafeSlices => {
      const chained =
        unsafeInputs !== null &&
        typeof unsafeInputs === 'object' &&
        UNSAFE_SLICES in unsafeInputs;
      // First fragment in a chain receives the raw inputs; later fragments
      // receive the previous fragment's { ...safe, [UNSAFE_SLICES]: raw }.
      const rawSlices: Record<string, any> = chained
        ? (unsafeInputs as Record<PropertyKey, any>)[UNSAFE_SLICES]
        : unsafeInputs;
      const out: Record<PropertyKey, any> = chained ? { ...unsafeInputs } : {};
      for (const sliceName of Object.keys(sanitizers)) {
        out[sliceName] = notPromise(
          sanitizers[sliceName](rawSlices[sliceName]),
          { stage: 'sanitizeInputs', slice: sliceName }
        );
      }
      out[UNSAFE_SLICES] = rawSlices;
      return out as SafeSlices & HasUnsafeSlices;
    }
  );
}

function readDotPath(source: any, path: string) {
  return path
    .split('.')
    .reduce((acc, segment) => (acc == null ? acc : acc[segment]), source);
}

// Switch-style input sanitization: picks ONE simple sanitize fragment from
// `cases` by the (stringified) value found at `keyPath` on the UNSAFE inputs
// object — the sanitize stage runs before any context exists, so the
// discriminator can only live in the inputs themselves (e.g. 'body.kind' for
// a discriminated-union create endpoint). An unmatched key rejects the
// request with HipBadInputs. The chosen fragment's sanitizeInputs receives
// the whole unsafe inputs object, so any simple sanitize fragment composes
// here (SanitizeInputs, SanitizeInputsSlices, the zod/mongoose helpers, ...).
export function SanitizeInputsSwitch<
  TPath extends string,
  TCases extends Record<string, HasSanitizeInputs<any, any>>,
>(keyPath: TPath, cases: TCases) {
  return SanitizeInputs(
    (unsafeInputs: any): ReturnType<TCases[keyof TCases]['sanitizeInputs']> => {
      const key = String(readDotPath(unsafeInputs, keyPath));
      const chosen: HasSanitizeInputs<any, any> | undefined = cases[key];
      if (!chosen) {
        // Generic message: the key is untrusted input and error messages
        // reach the client.
        throw new HipBadInputs('Unrecognized input variant', { keyPath });
      }
      return chosen.sanitizeInputs(unsafeInputs);
    }
  );
}

// Switch-style response redaction: picks ONE simple redact fragment from
// `cases` by the (stringified) value found at `keyPath` on the final
// lifecycle context — a dot path, so nested keys work ('principal.role').
// The composed fragment REQUIRES that context key (derived from the path
// string), so deps-met makes "nothing contributes principal.role" a compile
// error. Case values are ordinary redact fragments (RedactResponse,
// RedactResponseWithZod, ...); the chosen one receives both the unsafe
// response and the context, exactly as if it were the handler's own redactor:
//   RedactResponseSwitch('canSeeEmails', {
//     true: RedactResponseWithZod(adminWireSchema),
//     false: RedactResponseWithZod(memberWireSchema),
//   })
// A key with no case is a server bug: HipInternal (the key rides `detail`,
// which is never serialized for internal errors).
export function RedactResponseSwitch<
  TPath extends string,
  TCases extends Record<string, HasRedactResponse<any, any>>,
>(keyPath: TPath, cases: TCases) {
  return {
    redactResponse: (
      unsafe: Parameters<TCases[keyof TCases]['redactResponse']>[0],
      context: NestedPathReq<TPath>
    ): ReturnType<TCases[keyof TCases]['redactResponse']> => {
      const key = String(readDotPath(context, keyPath));
      const chosen: HasRedactResponse<any, any> | undefined = cases[key];
      if (!chosen) {
        throw new HipInternal('No response redactor registered for key', {
          keyPath,
          key,
        });
      }
      return chosen.redactResponse(unsafe, context);
    },
  };
}

export function PreAuthorizeFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends SyncAuthorizeResult,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return PreAuthorize((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function PreAuthorizeTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TContextOut extends SyncAuthorizeResult,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return PreAuthorize((htCtx: TContextIn) => {
    const preAuthorizeResult = projector(htCtx);
    return projectedAuthorizationPassed(preAuthorizeResult, 'preAuthorize')
      ? ({
          [whereToStore]: preAuthorizeResult,
        } as StoredAt<TWhereToStore, Exclude<TContextOut, false>>)
      : false;
  });
}

export function PreAuthorizeFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends SyncAuthorizeResult,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return PreAuthorize((htCtx: TContextIn) => {
    const preAuthorizeResult = projector(htCtx[whereToLook]);
    return projectedAuthorizationPassed(preAuthorizeResult, 'preAuthorize')
      ? ({ [whereToStore]: preAuthorizeResult } as StoredAt<
          TWhereToStore,
          Exclude<TContextOut, false>
        >)
      : false;
  });
}

export function LoadResourcesFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends PromiseResolveOrSync<object>,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return LoadResources((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function LoadResourcesTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TContextOut extends object,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return LoadResources(async (htCtx: TContextIn) => {
    return {
      [whereToStore]: await Promise.resolve(projector(htCtx)),
    } as StoredAt<TWhereToStore, Awaited<TContextOut>>;
  });
}

export function LoadResourcesFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends object,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return LoadResources(async (htCtx: TContextIn) => {
    return {
      [whereToStore]: await Promise.resolve(projector(htCtx[whereToLook])),
    } as StoredAt<TWhereToStore, Awaited<TContextOut>>;
  });
}

export function FinalAuthorizeFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends PromiseResolveOrSync<object | boolean>,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return FinalAuthorize((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function FinalAuthorizeTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TContextOut extends PromiseResolveOrSync<object | boolean>,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return FinalAuthorize(async (htCtx: TContextIn) => {
    const finalAuthorizeResult = await Promise.resolve(projector(htCtx));
    return projectedAuthorizationPassed(finalAuthorizeResult, 'finalAuthorize')
      ? ({ [whereToStore]: finalAuthorizeResult } as StoredAt<
          TWhereToStore,
          Exclude<Awaited<TContextOut>, false>
        >)
      : false;
  });
}

export function FinalAuthorizeFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut extends PromiseResolveOrSync<object | boolean>,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return FinalAuthorize(async (htCtx: TContextIn) => {
    const finalAuthorizeResult = await Promise.resolve(
      projector(htCtx[whereToLook])
    );
    return projectedAuthorizationPassed(finalAuthorizeResult, 'finalAuthorize')
      ? ({ [whereToStore]: finalAuthorizeResult } as StoredAt<
          TWhereToStore,
          Exclude<Awaited<TContextOut>, false>
        >)
      : false;
  });
}

export function ExecuteFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TUnsafeResponse,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TUnsafeResponse
) {
  return Execute((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function ExecuteTo<
  TWhereToStore extends string,
  TContextIn extends object,
  TUnsafeResponse,
>(
  projector: (htCtx: TContextIn) => TUnsafeResponse,
  whereToStore: TWhereToStore
) {
  return Execute(async (htCtx: TContextIn) => {
    return {
      [whereToStore]: await Promise.resolve(projector(htCtx)),
    } as StoredAt<TWhereToStore, Awaited<TUnsafeResponse>>;
  });
}

export function ExecuteFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TUnsafeResponse,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TUnsafeResponse,
  whereToStore: TWhereToStore
) {
  return Execute(async (htCtx: TContextIn) => {
    return {
      [whereToStore]: await Promise.resolve(projector(htCtx[whereToLook])),
    } as StoredAt<TWhereToStore, Awaited<TUnsafeResponse>>;
  });
}

export function RedactResponseFrom<
  TWhereToLook extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut
) {
  return RedactResponse((htCtx: TContextIn) => projector(htCtx[whereToLook]));
}

export function RedactResponseTo<
  TWhereToStore extends string,
  TContextIn,
  TContextOut,
>(projector: (htCtx: TContextIn) => TContextOut, whereToStore: TWhereToStore) {
  return RedactResponse((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx), {
        stage: 'redactResponse',
        helper: 'RedactResponseTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

export function RedactResponseFromTo<
  TWhereToLook extends string,
  TWhereToStore extends string,
  TContextIn extends { [key in TWhereToLook]: TContextIn[TWhereToLook] },
  TContextOut,
>(
  whereToLook: TWhereToLook,
  projector: (htCtx: TContextIn[TWhereToLook]) => TContextOut,
  whereToStore: TWhereToStore
) {
  return RedactResponse((htCtx: TContextIn) => {
    return {
      [whereToStore]: notPromise(projector(htCtx[whereToLook]), {
        stage: 'redactResponse',
        helper: 'RedactResponseFromTo',
      }),
    } as StoredAt<TWhereToStore, TContextOut>;
  });
}

// The context an unannotated inline stage gets past the 16th argument: an
// empty type whose name says what to do, so reading anything from it is an
// error that explains itself.
export interface HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with_HTPipe {}
type NestCtx =
  HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with_HTPipe;
interface PastInlineLimitShape {
  extractAmbient?(raw: any): unknown;
  extractInputs?(canonical: any): unknown;
  sanitizeInputs?(unsafeInputs: any): unknown;
  preAuthorize?(context: NestCtx): unknown;
  loadResources?(context: NestCtx): unknown;
  finalAuthorize?(context: NestCtx): unknown;
  etag?(context: NestCtx): unknown;
  execute?(context: NestCtx): unknown;
  redactResponse?(unsafe: NestCtx, context: NestCtx): unknown;
}

// Internal calls skip the overloads (resolving the inline-inference overloads with
// `any` arguments is expensive: TS2590).
const pipeAny = (...objs: any[]): any =>
  (HTPipe as (...objs: any[]) => any)(...objs);

const ALL_STAGE_KEYS: AllStageKeys[] = [
  'extractAmbient',
  'extractInputs',
  'sanitizeInputs',
  'preAuthorize',
  'loadResources',
  'finalAuthorize',
  'execute',
  'redactResponse',
];

function nonStageKeysOf(obj: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const key of Object.keys(obj)) {
    if (!(ALL_STAGE_KEYS as string[]).includes(key)) {
      out[key] = obj[key];
    }
  }
  return out;
}

// Each argument is converted to a pipe state on its own (or reuses the
// phantom state of an HTPipe result); the result's state is the left fold of
// those states, and its stage functions are typed from that state (see
// pipe-state.ts). Up to 16 arguments, an inline stage's context is inferred
// from the arguments before it; past that, use nested HTPipe calls.
// GEN-BEGIN (scripts/gen-htpipe-overload.mjs 16)
// 1 to 16 arguments, each inline stage contextually typed from the
// arguments before it (and its own fragment's earlier stages).
export interface HTPipeWithInferFn {
  (): {};
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  >(
    this: CallThis<S1, T1, 1, [A1, Z1, P1, L1, F1], [T1]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>
  ): CResult<S1, T1, 1, [A1, Z1, P1, L1, F1]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  >(
    this: CallThis<S2, T2, 2, [A2, Z2, P2, L2, F2], [T1, T2]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>
  ): CResult<S2, T2, 2, [A2, Z2, P2, L2, F2]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  >(
    this: CallThis<S3, T3, 3, [A3, Z3, P3, L3, F3], [T1, T2, T3]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>
  ): CResult<S3, T3, 3, [A3, Z3, P3, L3, F3]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  >(
    this: CallThis<S4, T4, 4, [A4, Z4, P4, L4, F4], [T1, T2, T3, T4]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>
  ): CResult<S4, T4, 4, [A4, Z4, P4, L4, F4]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  >(
    this: CallThis<S5, T5, 5, [A5, Z5, P5, L5, F5], [T1, T2, T3, T4, T5]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>
  ): CResult<S5, T5, 5, [A5, Z5, P5, L5, F5]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  >(
    this: CallThis<S6, T6, 6, [A6, Z6, P6, L6, F6], [T1, T2, T3, T4, T5, T6]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>
  ): CResult<S6, T6, 6, [A6, Z6, P6, L6, F6]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  >(
    this: CallThis<S7, T7, 7, [A7, Z7, P7, L7, F7], [T1, T2, T3, T4, T5, T6, T7]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>
  ): CResult<S7, T7, 7, [A7, Z7, P7, L7, F7]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  >(
    this: CallThis<S8, T8, 8, [A8, Z8, P8, L8, F8], [T1, T2, T3, T4, T5, T6, T7, T8]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>
  ): CResult<S8, T8, 8, [A8, Z8, P8, L8, F8]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  >(
    this: CallThis<S9, T9, 9, [A9, Z9, P9, L9, F9], [T1, T2, T3, T4, T5, T6, T7, T8, T9]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>
  ): CResult<S9, T9, 9, [A9, Z9, P9, L9, F9]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  >(
    this: CallThis<S10, T10, 10, [A10, Z10, P10, L10, F10], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>
  ): CResult<S10, T10, 10, [A10, Z10, P10, L10, F10]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
    T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
    S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
    CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
    CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
  >(
    this: CallThis<S11, T11, 11, [A11, Z11, P11, L11, F11], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
    obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>
  ): CResult<S11, T11, 11, [A11, Z11, P11, L11, F11]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
    T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
    S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
    CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
    CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
    T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
    S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
    CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
    CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
  >(
    this: CallThis<S12, T12, 12, [A12, Z12, P12, L12, F12], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
    obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
    obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>
  ): CResult<S12, T12, 12, [A12, Z12, P12, L12, F12]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
    T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
    S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
    CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
    CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
    T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
    S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
    CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
    CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
    T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
    S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
    CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
    CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
  >(
    this: CallThis<S13, T13, 13, [A13, Z13, P13, L13, F13], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
    obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
    obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
    obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>
  ): CResult<S13, T13, 13, [A13, Z13, P13, L13, F13]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
    T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
    S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
    CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
    CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
    T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
    S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
    CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
    CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
    T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
    S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
    CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
    CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
    T14 = Uninferred, A14 = never, Z14 = never, P14 = never, L14 = never, F14 = never, E14 = never,
    S14 = Step<S13, T13, 13, [A13, Z13, P13, L13, F13]>,
    CP14 = CPreAt<S14, A14, Z14>, CL14 = CLoadAt<S14, A14, Z14, P14>, CF14 = CFinalAt<S14, A14, Z14, P14, L14>,
    CE14 = CExecAt<S14, A14, Z14, P14, L14, F14>, CR14 = CE14, CU14 = CUnsafeAt<S14, E14>, CT14 = CE14,
  >(
    this: CallThis<S14, T14, 14, [A14, Z14, P14, L14, F14], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
    obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
    obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
    obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>,
    obj14: CallErr<S14, T14, 14, [A14, Z14, P14, L14, F14]> & T14 & Tpl<A14, Z14, P14, L14, F14, E14, CP14, CL14, CF14, CE14, CR14, CU14, CT14>
  ): CResult<S14, T14, 14, [A14, Z14, P14, L14, F14]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
    T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
    S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
    CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
    CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
    T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
    S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
    CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
    CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
    T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
    S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
    CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
    CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
    T14 = Uninferred, A14 = never, Z14 = never, P14 = never, L14 = never, F14 = never, E14 = never,
    S14 = Step<S13, T13, 13, [A13, Z13, P13, L13, F13]>,
    CP14 = CPreAt<S14, A14, Z14>, CL14 = CLoadAt<S14, A14, Z14, P14>, CF14 = CFinalAt<S14, A14, Z14, P14, L14>,
    CE14 = CExecAt<S14, A14, Z14, P14, L14, F14>, CR14 = CE14, CU14 = CUnsafeAt<S14, E14>, CT14 = CE14,
    T15 = Uninferred, A15 = never, Z15 = never, P15 = never, L15 = never, F15 = never, E15 = never,
    S15 = Step<S14, T14, 14, [A14, Z14, P14, L14, F14]>,
    CP15 = CPreAt<S15, A15, Z15>, CL15 = CLoadAt<S15, A15, Z15, P15>, CF15 = CFinalAt<S15, A15, Z15, P15, L15>,
    CE15 = CExecAt<S15, A15, Z15, P15, L15, F15>, CR15 = CE15, CU15 = CUnsafeAt<S15, E15>, CT15 = CE15,
  >(
    this: CallThis<S15, T15, 15, [A15, Z15, P15, L15, F15], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
    obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
    obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
    obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>,
    obj14: CallErr<S14, T14, 14, [A14, Z14, P14, L14, F14]> & T14 & Tpl<A14, Z14, P14, L14, F14, E14, CP14, CL14, CF14, CE14, CR14, CU14, CT14>,
    obj15: CallErr<S15, T15, 15, [A15, Z15, P15, L15, F15]> & T15 & Tpl<A15, Z15, P15, L15, F15, E15, CP15, CL15, CF15, CE15, CR15, CU15, CT15>
  ): CResult<S15, T15, 15, [A15, Z15, P15, L15, F15]>;
  // prettier-ignore
  <
    T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
    S1 = Init,
    CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
    CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
    T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
    S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
    CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
    CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
    T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
    S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
    CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
    CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
    T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
    S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
    CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
    CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
    T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
    S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
    CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
    CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
    T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
    S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
    CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
    CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
    T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
    S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
    CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
    CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
    T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
    S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
    CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
    CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
    T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
    S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
    CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
    CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
    T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
    S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
    CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
    CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
    T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
    S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
    CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
    CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
    T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
    S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
    CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
    CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
    T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
    S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
    CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
    CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
    T14 = Uninferred, A14 = never, Z14 = never, P14 = never, L14 = never, F14 = never, E14 = never,
    S14 = Step<S13, T13, 13, [A13, Z13, P13, L13, F13]>,
    CP14 = CPreAt<S14, A14, Z14>, CL14 = CLoadAt<S14, A14, Z14, P14>, CF14 = CFinalAt<S14, A14, Z14, P14, L14>,
    CE14 = CExecAt<S14, A14, Z14, P14, L14, F14>, CR14 = CE14, CU14 = CUnsafeAt<S14, E14>, CT14 = CE14,
    T15 = Uninferred, A15 = never, Z15 = never, P15 = never, L15 = never, F15 = never, E15 = never,
    S15 = Step<S14, T14, 14, [A14, Z14, P14, L14, F14]>,
    CP15 = CPreAt<S15, A15, Z15>, CL15 = CLoadAt<S15, A15, Z15, P15>, CF15 = CFinalAt<S15, A15, Z15, P15, L15>,
    CE15 = CExecAt<S15, A15, Z15, P15, L15, F15>, CR15 = CE15, CU15 = CUnsafeAt<S15, E15>, CT15 = CE15,
    T16 = Uninferred, A16 = never, Z16 = never, P16 = never, L16 = never, F16 = never, E16 = never,
    S16 = Step<S15, T15, 15, [A15, Z15, P15, L15, F15]>,
    CP16 = CPreAt<S16, A16, Z16>, CL16 = CLoadAt<S16, A16, Z16, P16>, CF16 = CFinalAt<S16, A16, Z16, P16, L16>,
    CE16 = CExecAt<S16, A16, Z16, P16, L16, F16>, CR16 = CE16, CU16 = CUnsafeAt<S16, E16>, CT16 = CE16,
  >(
    this: CallThis<S16, T16, 16, [A16, Z16, P16, L16, F16], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16]>,
    obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
    obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
    obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
    obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
    obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
    obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
    obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
    obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
    obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
    obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
    obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
    obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
    obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>,
    obj14: CallErr<S14, T14, 14, [A14, Z14, P14, L14, F14]> & T14 & Tpl<A14, Z14, P14, L14, F14, E14, CP14, CL14, CF14, CE14, CR14, CU14, CT14>,
    obj15: CallErr<S15, T15, 15, [A15, Z15, P15, L15, F15]> & T15 & Tpl<A15, Z15, P15, L15, F15, E15, CP15, CL15, CF15, CE15, CR15, CU15, CT15>,
    obj16: CallErr<S16, T16, 16, [A16, Z16, P16, L16, F16]> & T16 & Tpl<A16, Z16, P16, L16, F16, E16, CP16, CL16, CF16, CE16, CR16, CU16, CT16>
  ): CResult<S16, T16, 16, [A16, Z16, P16, L16, F16]>;
  // Past the inline limit: pre-typed fragments still fold exactly, but an
  // inline, unannotated stage's `ctx` is a named, empty type, so reading
  // anything from it is an error whose text says what to do. 17 required
  // parameters, so a shorter call the overloads above reject is reported
  // against its one overload, on the offending argument. (T1..T17 are
  // unconstrained, so a fragment that doesn't fit the shape is still
  // inferred as itself and folded: the result then carries its problem.)
  // prettier-ignore
  <T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17, R extends PastInlineLimitShape[]>(
    this: CallThisAll<[T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17, ...R]>,
    obj1: T1 & PastInlineLimitShape, obj2: T2 & PastInlineLimitShape, obj3: T3 & PastInlineLimitShape, obj4: T4 & PastInlineLimitShape, obj5: T5 & PastInlineLimitShape, obj6: T6 & PastInlineLimitShape, obj7: T7 & PastInlineLimitShape, obj8: T8 & PastInlineLimitShape, obj9: T9 & PastInlineLimitShape, obj10: T10 & PastInlineLimitShape, obj11: T11 & PastInlineLimitShape, obj12: T12 & PastInlineLimitShape, obj13: T13 & PastInlineLimitShape, obj14: T14 & PastInlineLimitShape, obj15: T15 & PastInlineLimitShape, obj16: T16 & PastInlineLimitShape, obj17: T17 & PastInlineLimitShape, ...more: R
  ): ResultOf<FoldAll<[T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17, ...R]>>;
}
export function HTPipe(): {};
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
>(
  this: CallThis<S1, T1, 1, [A1, Z1, P1, L1, F1], [T1]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>
): CResult<S1, T1, 1, [A1, Z1, P1, L1, F1]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
>(
  this: CallThis<S2, T2, 2, [A2, Z2, P2, L2, F2], [T1, T2]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>
): CResult<S2, T2, 2, [A2, Z2, P2, L2, F2]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
>(
  this: CallThis<S3, T3, 3, [A3, Z3, P3, L3, F3], [T1, T2, T3]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>
): CResult<S3, T3, 3, [A3, Z3, P3, L3, F3]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
>(
  this: CallThis<S4, T4, 4, [A4, Z4, P4, L4, F4], [T1, T2, T3, T4]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>
): CResult<S4, T4, 4, [A4, Z4, P4, L4, F4]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
>(
  this: CallThis<S5, T5, 5, [A5, Z5, P5, L5, F5], [T1, T2, T3, T4, T5]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>
): CResult<S5, T5, 5, [A5, Z5, P5, L5, F5]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
>(
  this: CallThis<S6, T6, 6, [A6, Z6, P6, L6, F6], [T1, T2, T3, T4, T5, T6]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>
): CResult<S6, T6, 6, [A6, Z6, P6, L6, F6]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
>(
  this: CallThis<S7, T7, 7, [A7, Z7, P7, L7, F7], [T1, T2, T3, T4, T5, T6, T7]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>
): CResult<S7, T7, 7, [A7, Z7, P7, L7, F7]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
>(
  this: CallThis<S8, T8, 8, [A8, Z8, P8, L8, F8], [T1, T2, T3, T4, T5, T6, T7, T8]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>
): CResult<S8, T8, 8, [A8, Z8, P8, L8, F8]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
>(
  this: CallThis<S9, T9, 9, [A9, Z9, P9, L9, F9], [T1, T2, T3, T4, T5, T6, T7, T8, T9]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>
): CResult<S9, T9, 9, [A9, Z9, P9, L9, F9]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
>(
  this: CallThis<S10, T10, 10, [A10, Z10, P10, L10, F10], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>
): CResult<S10, T10, 10, [A10, Z10, P10, L10, F10]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
  S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
  CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
  CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
>(
  this: CallThis<S11, T11, 11, [A11, Z11, P11, L11, F11], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
  obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>
): CResult<S11, T11, 11, [A11, Z11, P11, L11, F11]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
  S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
  CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
  CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
  T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
  S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
  CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
  CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
>(
  this: CallThis<S12, T12, 12, [A12, Z12, P12, L12, F12], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
  obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
  obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>
): CResult<S12, T12, 12, [A12, Z12, P12, L12, F12]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
  S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
  CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
  CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
  T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
  S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
  CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
  CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
  T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
  S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
  CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
  CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
>(
  this: CallThis<S13, T13, 13, [A13, Z13, P13, L13, F13], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
  obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
  obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
  obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>
): CResult<S13, T13, 13, [A13, Z13, P13, L13, F13]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
  S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
  CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
  CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
  T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
  S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
  CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
  CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
  T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
  S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
  CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
  CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
  T14 = Uninferred, A14 = never, Z14 = never, P14 = never, L14 = never, F14 = never, E14 = never,
  S14 = Step<S13, T13, 13, [A13, Z13, P13, L13, F13]>,
  CP14 = CPreAt<S14, A14, Z14>, CL14 = CLoadAt<S14, A14, Z14, P14>, CF14 = CFinalAt<S14, A14, Z14, P14, L14>,
  CE14 = CExecAt<S14, A14, Z14, P14, L14, F14>, CR14 = CE14, CU14 = CUnsafeAt<S14, E14>, CT14 = CE14,
>(
  this: CallThis<S14, T14, 14, [A14, Z14, P14, L14, F14], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
  obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
  obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
  obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>,
  obj14: CallErr<S14, T14, 14, [A14, Z14, P14, L14, F14]> & T14 & Tpl<A14, Z14, P14, L14, F14, E14, CP14, CL14, CF14, CE14, CR14, CU14, CT14>
): CResult<S14, T14, 14, [A14, Z14, P14, L14, F14]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
  S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
  CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
  CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
  T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
  S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
  CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
  CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
  T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
  S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
  CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
  CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
  T14 = Uninferred, A14 = never, Z14 = never, P14 = never, L14 = never, F14 = never, E14 = never,
  S14 = Step<S13, T13, 13, [A13, Z13, P13, L13, F13]>,
  CP14 = CPreAt<S14, A14, Z14>, CL14 = CLoadAt<S14, A14, Z14, P14>, CF14 = CFinalAt<S14, A14, Z14, P14, L14>,
  CE14 = CExecAt<S14, A14, Z14, P14, L14, F14>, CR14 = CE14, CU14 = CUnsafeAt<S14, E14>, CT14 = CE14,
  T15 = Uninferred, A15 = never, Z15 = never, P15 = never, L15 = never, F15 = never, E15 = never,
  S15 = Step<S14, T14, 14, [A14, Z14, P14, L14, F14]>,
  CP15 = CPreAt<S15, A15, Z15>, CL15 = CLoadAt<S15, A15, Z15, P15>, CF15 = CFinalAt<S15, A15, Z15, P15, L15>,
  CE15 = CExecAt<S15, A15, Z15, P15, L15, F15>, CR15 = CE15, CU15 = CUnsafeAt<S15, E15>, CT15 = CE15,
>(
  this: CallThis<S15, T15, 15, [A15, Z15, P15, L15, F15], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
  obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
  obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
  obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>,
  obj14: CallErr<S14, T14, 14, [A14, Z14, P14, L14, F14]> & T14 & Tpl<A14, Z14, P14, L14, F14, E14, CP14, CL14, CF14, CE14, CR14, CU14, CT14>,
  obj15: CallErr<S15, T15, 15, [A15, Z15, P15, L15, F15]> & T15 & Tpl<A15, Z15, P15, L15, F15, E15, CP15, CL15, CF15, CE15, CR15, CU15, CT15>
): CResult<S15, T15, 15, [A15, Z15, P15, L15, F15]>;
// prettier-ignore
export function HTPipe<
  T1 = Uninferred, A1 = never, Z1 = never, P1 = never, L1 = never, F1 = never, E1 = never,
  S1 = Init,
  CP1 = CPreAt<S1, A1, Z1>, CL1 = CLoadAt<S1, A1, Z1, P1>, CF1 = CFinalAt<S1, A1, Z1, P1, L1>,
  CE1 = CExecAt<S1, A1, Z1, P1, L1, F1>, CR1 = CE1, CU1 = CUnsafeAt<S1, E1>, CT1 = CE1,
  T2 = Uninferred, A2 = never, Z2 = never, P2 = never, L2 = never, F2 = never, E2 = never,
  S2 = Step<S1, T1, 1, [A1, Z1, P1, L1, F1]>,
  CP2 = CPreAt<S2, A2, Z2>, CL2 = CLoadAt<S2, A2, Z2, P2>, CF2 = CFinalAt<S2, A2, Z2, P2, L2>,
  CE2 = CExecAt<S2, A2, Z2, P2, L2, F2>, CR2 = CE2, CU2 = CUnsafeAt<S2, E2>, CT2 = CE2,
  T3 = Uninferred, A3 = never, Z3 = never, P3 = never, L3 = never, F3 = never, E3 = never,
  S3 = Step<S2, T2, 2, [A2, Z2, P2, L2, F2]>,
  CP3 = CPreAt<S3, A3, Z3>, CL3 = CLoadAt<S3, A3, Z3, P3>, CF3 = CFinalAt<S3, A3, Z3, P3, L3>,
  CE3 = CExecAt<S3, A3, Z3, P3, L3, F3>, CR3 = CE3, CU3 = CUnsafeAt<S3, E3>, CT3 = CE3,
  T4 = Uninferred, A4 = never, Z4 = never, P4 = never, L4 = never, F4 = never, E4 = never,
  S4 = Step<S3, T3, 3, [A3, Z3, P3, L3, F3]>,
  CP4 = CPreAt<S4, A4, Z4>, CL4 = CLoadAt<S4, A4, Z4, P4>, CF4 = CFinalAt<S4, A4, Z4, P4, L4>,
  CE4 = CExecAt<S4, A4, Z4, P4, L4, F4>, CR4 = CE4, CU4 = CUnsafeAt<S4, E4>, CT4 = CE4,
  T5 = Uninferred, A5 = never, Z5 = never, P5 = never, L5 = never, F5 = never, E5 = never,
  S5 = Step<S4, T4, 4, [A4, Z4, P4, L4, F4]>,
  CP5 = CPreAt<S5, A5, Z5>, CL5 = CLoadAt<S5, A5, Z5, P5>, CF5 = CFinalAt<S5, A5, Z5, P5, L5>,
  CE5 = CExecAt<S5, A5, Z5, P5, L5, F5>, CR5 = CE5, CU5 = CUnsafeAt<S5, E5>, CT5 = CE5,
  T6 = Uninferred, A6 = never, Z6 = never, P6 = never, L6 = never, F6 = never, E6 = never,
  S6 = Step<S5, T5, 5, [A5, Z5, P5, L5, F5]>,
  CP6 = CPreAt<S6, A6, Z6>, CL6 = CLoadAt<S6, A6, Z6, P6>, CF6 = CFinalAt<S6, A6, Z6, P6, L6>,
  CE6 = CExecAt<S6, A6, Z6, P6, L6, F6>, CR6 = CE6, CU6 = CUnsafeAt<S6, E6>, CT6 = CE6,
  T7 = Uninferred, A7 = never, Z7 = never, P7 = never, L7 = never, F7 = never, E7 = never,
  S7 = Step<S6, T6, 6, [A6, Z6, P6, L6, F6]>,
  CP7 = CPreAt<S7, A7, Z7>, CL7 = CLoadAt<S7, A7, Z7, P7>, CF7 = CFinalAt<S7, A7, Z7, P7, L7>,
  CE7 = CExecAt<S7, A7, Z7, P7, L7, F7>, CR7 = CE7, CU7 = CUnsafeAt<S7, E7>, CT7 = CE7,
  T8 = Uninferred, A8 = never, Z8 = never, P8 = never, L8 = never, F8 = never, E8 = never,
  S8 = Step<S7, T7, 7, [A7, Z7, P7, L7, F7]>,
  CP8 = CPreAt<S8, A8, Z8>, CL8 = CLoadAt<S8, A8, Z8, P8>, CF8 = CFinalAt<S8, A8, Z8, P8, L8>,
  CE8 = CExecAt<S8, A8, Z8, P8, L8, F8>, CR8 = CE8, CU8 = CUnsafeAt<S8, E8>, CT8 = CE8,
  T9 = Uninferred, A9 = never, Z9 = never, P9 = never, L9 = never, F9 = never, E9 = never,
  S9 = Step<S8, T8, 8, [A8, Z8, P8, L8, F8]>,
  CP9 = CPreAt<S9, A9, Z9>, CL9 = CLoadAt<S9, A9, Z9, P9>, CF9 = CFinalAt<S9, A9, Z9, P9, L9>,
  CE9 = CExecAt<S9, A9, Z9, P9, L9, F9>, CR9 = CE9, CU9 = CUnsafeAt<S9, E9>, CT9 = CE9,
  T10 = Uninferred, A10 = never, Z10 = never, P10 = never, L10 = never, F10 = never, E10 = never,
  S10 = Step<S9, T9, 9, [A9, Z9, P9, L9, F9]>,
  CP10 = CPreAt<S10, A10, Z10>, CL10 = CLoadAt<S10, A10, Z10, P10>, CF10 = CFinalAt<S10, A10, Z10, P10, L10>,
  CE10 = CExecAt<S10, A10, Z10, P10, L10, F10>, CR10 = CE10, CU10 = CUnsafeAt<S10, E10>, CT10 = CE10,
  T11 = Uninferred, A11 = never, Z11 = never, P11 = never, L11 = never, F11 = never, E11 = never,
  S11 = Step<S10, T10, 10, [A10, Z10, P10, L10, F10]>,
  CP11 = CPreAt<S11, A11, Z11>, CL11 = CLoadAt<S11, A11, Z11, P11>, CF11 = CFinalAt<S11, A11, Z11, P11, L11>,
  CE11 = CExecAt<S11, A11, Z11, P11, L11, F11>, CR11 = CE11, CU11 = CUnsafeAt<S11, E11>, CT11 = CE11,
  T12 = Uninferred, A12 = never, Z12 = never, P12 = never, L12 = never, F12 = never, E12 = never,
  S12 = Step<S11, T11, 11, [A11, Z11, P11, L11, F11]>,
  CP12 = CPreAt<S12, A12, Z12>, CL12 = CLoadAt<S12, A12, Z12, P12>, CF12 = CFinalAt<S12, A12, Z12, P12, L12>,
  CE12 = CExecAt<S12, A12, Z12, P12, L12, F12>, CR12 = CE12, CU12 = CUnsafeAt<S12, E12>, CT12 = CE12,
  T13 = Uninferred, A13 = never, Z13 = never, P13 = never, L13 = never, F13 = never, E13 = never,
  S13 = Step<S12, T12, 12, [A12, Z12, P12, L12, F12]>,
  CP13 = CPreAt<S13, A13, Z13>, CL13 = CLoadAt<S13, A13, Z13, P13>, CF13 = CFinalAt<S13, A13, Z13, P13, L13>,
  CE13 = CExecAt<S13, A13, Z13, P13, L13, F13>, CR13 = CE13, CU13 = CUnsafeAt<S13, E13>, CT13 = CE13,
  T14 = Uninferred, A14 = never, Z14 = never, P14 = never, L14 = never, F14 = never, E14 = never,
  S14 = Step<S13, T13, 13, [A13, Z13, P13, L13, F13]>,
  CP14 = CPreAt<S14, A14, Z14>, CL14 = CLoadAt<S14, A14, Z14, P14>, CF14 = CFinalAt<S14, A14, Z14, P14, L14>,
  CE14 = CExecAt<S14, A14, Z14, P14, L14, F14>, CR14 = CE14, CU14 = CUnsafeAt<S14, E14>, CT14 = CE14,
  T15 = Uninferred, A15 = never, Z15 = never, P15 = never, L15 = never, F15 = never, E15 = never,
  S15 = Step<S14, T14, 14, [A14, Z14, P14, L14, F14]>,
  CP15 = CPreAt<S15, A15, Z15>, CL15 = CLoadAt<S15, A15, Z15, P15>, CF15 = CFinalAt<S15, A15, Z15, P15, L15>,
  CE15 = CExecAt<S15, A15, Z15, P15, L15, F15>, CR15 = CE15, CU15 = CUnsafeAt<S15, E15>, CT15 = CE15,
  T16 = Uninferred, A16 = never, Z16 = never, P16 = never, L16 = never, F16 = never, E16 = never,
  S16 = Step<S15, T15, 15, [A15, Z15, P15, L15, F15]>,
  CP16 = CPreAt<S16, A16, Z16>, CL16 = CLoadAt<S16, A16, Z16, P16>, CF16 = CFinalAt<S16, A16, Z16, P16, L16>,
  CE16 = CExecAt<S16, A16, Z16, P16, L16, F16>, CR16 = CE16, CU16 = CUnsafeAt<S16, E16>, CT16 = CE16,
>(
  this: CallThis<S16, T16, 16, [A16, Z16, P16, L16, F16], [T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16]>,
  obj1: CallErr<S1, T1, 1, [A1, Z1, P1, L1, F1]> & T1 & Tpl<A1, Z1, P1, L1, F1, E1, CP1, CL1, CF1, CE1, CR1, CU1, CT1>,
  obj2: CallErr<S2, T2, 2, [A2, Z2, P2, L2, F2]> & T2 & Tpl<A2, Z2, P2, L2, F2, E2, CP2, CL2, CF2, CE2, CR2, CU2, CT2>,
  obj3: CallErr<S3, T3, 3, [A3, Z3, P3, L3, F3]> & T3 & Tpl<A3, Z3, P3, L3, F3, E3, CP3, CL3, CF3, CE3, CR3, CU3, CT3>,
  obj4: CallErr<S4, T4, 4, [A4, Z4, P4, L4, F4]> & T4 & Tpl<A4, Z4, P4, L4, F4, E4, CP4, CL4, CF4, CE4, CR4, CU4, CT4>,
  obj5: CallErr<S5, T5, 5, [A5, Z5, P5, L5, F5]> & T5 & Tpl<A5, Z5, P5, L5, F5, E5, CP5, CL5, CF5, CE5, CR5, CU5, CT5>,
  obj6: CallErr<S6, T6, 6, [A6, Z6, P6, L6, F6]> & T6 & Tpl<A6, Z6, P6, L6, F6, E6, CP6, CL6, CF6, CE6, CR6, CU6, CT6>,
  obj7: CallErr<S7, T7, 7, [A7, Z7, P7, L7, F7]> & T7 & Tpl<A7, Z7, P7, L7, F7, E7, CP7, CL7, CF7, CE7, CR7, CU7, CT7>,
  obj8: CallErr<S8, T8, 8, [A8, Z8, P8, L8, F8]> & T8 & Tpl<A8, Z8, P8, L8, F8, E8, CP8, CL8, CF8, CE8, CR8, CU8, CT8>,
  obj9: CallErr<S9, T9, 9, [A9, Z9, P9, L9, F9]> & T9 & Tpl<A9, Z9, P9, L9, F9, E9, CP9, CL9, CF9, CE9, CR9, CU9, CT9>,
  obj10: CallErr<S10, T10, 10, [A10, Z10, P10, L10, F10]> & T10 & Tpl<A10, Z10, P10, L10, F10, E10, CP10, CL10, CF10, CE10, CR10, CU10, CT10>,
  obj11: CallErr<S11, T11, 11, [A11, Z11, P11, L11, F11]> & T11 & Tpl<A11, Z11, P11, L11, F11, E11, CP11, CL11, CF11, CE11, CR11, CU11, CT11>,
  obj12: CallErr<S12, T12, 12, [A12, Z12, P12, L12, F12]> & T12 & Tpl<A12, Z12, P12, L12, F12, E12, CP12, CL12, CF12, CE12, CR12, CU12, CT12>,
  obj13: CallErr<S13, T13, 13, [A13, Z13, P13, L13, F13]> & T13 & Tpl<A13, Z13, P13, L13, F13, E13, CP13, CL13, CF13, CE13, CR13, CU13, CT13>,
  obj14: CallErr<S14, T14, 14, [A14, Z14, P14, L14, F14]> & T14 & Tpl<A14, Z14, P14, L14, F14, E14, CP14, CL14, CF14, CE14, CR14, CU14, CT14>,
  obj15: CallErr<S15, T15, 15, [A15, Z15, P15, L15, F15]> & T15 & Tpl<A15, Z15, P15, L15, F15, E15, CP15, CL15, CF15, CE15, CR15, CU15, CT15>,
  obj16: CallErr<S16, T16, 16, [A16, Z16, P16, L16, F16]> & T16 & Tpl<A16, Z16, P16, L16, F16, E16, CP16, CL16, CF16, CE16, CR16, CU16, CT16>
): CResult<S16, T16, 16, [A16, Z16, P16, L16, F16]>;
// Past the inline limit: pre-typed fragments still fold exactly, but an
// inline, unannotated stage's `ctx` is a named, empty type, so reading
// anything from it is an error whose text says what to do. 17 required
// parameters, so a shorter call the overloads above reject is reported
// against its one overload, on the offending argument. (T1..T17 are
// unconstrained, so a fragment that doesn't fit the shape is still
// inferred as itself and folded: the result then carries its problem.)
// prettier-ignore
export function HTPipe<T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17, R extends PastInlineLimitShape[]>(
  this: CallThisAll<[T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17, ...R]>,
  obj1: T1 & PastInlineLimitShape, obj2: T2 & PastInlineLimitShape, obj3: T3 & PastInlineLimitShape, obj4: T4 & PastInlineLimitShape, obj5: T5 & PastInlineLimitShape, obj6: T6 & PastInlineLimitShape, obj7: T7 & PastInlineLimitShape, obj8: T8 & PastInlineLimitShape, obj9: T9 & PastInlineLimitShape, obj10: T10 & PastInlineLimitShape, obj11: T11 & PastInlineLimitShape, obj12: T12 & PastInlineLimitShape, obj13: T13 & PastInlineLimitShape, obj14: T14 & PastInlineLimitShape, obj15: T15 & PastInlineLimitShape, obj16: T16 & PastInlineLimitShape, obj17: T17 & PastInlineLimitShape, ...more: R
): ResultOf<FoldAll<[T1, T2, T3, T4, T5, T6, T7, T8, T9, T10, T11, T12, T13, T14, T15, T16, T17, ...R]>>; // GEN-END (a trailing comment: on its own line, tsc would emit it)
export function HTPipe(...objs: any[]) {
  if (objs.length === 0) {
    return {};
  }
  if (objs.length === 1) {
    return pipeAny(objs[0], {});
  }
  if (objs.length === 2) {
    const left = objs[0];
    const right = objs[1];
    return {
      // Non-stage keys (adapter config like responseMeta) pass through,
      // right-wins. Stage keys are rebuilt below and never leak through here.
      ...nonStageKeysOf(left),
      ...nonStageKeysOf(right),
      ...((isHasExtractAmbient(left) && isHasExtractAmbient(right)
        ? {
            extractAmbient: (context: any) => {
              const leftOut = left.extractAmbient(context) || {};
              assertNotThenable(leftOut, 'extractAmbient');
              const rightIn = {
                ...context,
                ...(leftOut as {}),
              };
              const rightOut = right.extractAmbient(rightIn) || {};
              assertNotThenable(rightOut, 'extractAmbient');
              return {
                ...(leftOut as {}),
                ...(rightOut as {}),
              };
            },
          }
        : isHasExtractAmbient(left)
          ? { extractAmbient: left.extractAmbient }
          : isHasExtractAmbient(right)
            ? { extractAmbient: right.extractAmbient }
            : {}) as {}),
      ...((isHasExtractInputs(left) && isHasExtractInputs(right)
        ? {
            extractInputs: (context: any) => {
              const leftOut = left.extractInputs(context) || {};
              assertNotThenable(leftOut, 'extractInputs');
              const rightIn = {
                ...context,
                ...(leftOut as {}),
              };
              const rightOut = right.extractInputs(rightIn) || {};
              assertNotThenable(rightOut, 'extractInputs');
              return {
                ...(leftOut as {}),
                ...(rightOut as {}),
              };
            },
          }
        : isHasExtractInputs(left)
          ? { extractInputs: left.extractInputs }
          : isHasExtractInputs(right)
            ? { extractInputs: right.extractInputs }
            : {}) as {}),
      ...((isHasSanitizeInputs(left) && isHasSanitizeInputs(right)
        ? {
            sanitizeInputs: (context: any) => {
              const leftOut = left.sanitizeInputs(context) || {};
              assertNotThenable(leftOut, 'sanitizeInputs');
              const rightIn = leftOut;
              const rightOut = right.sanitizeInputs(rightIn) || {};
              assertNotThenable(rightOut, 'sanitizeInputs');
              return rightOut as {};
            },
          }
        : isHasSanitizeInputs(left)
          ? { sanitizeInputs: left.sanitizeInputs }
          : isHasSanitizeInputs(right)
            ? { sanitizeInputs: right.sanitizeInputs }
            : {}) as {}),
      ...((isHasPreAuthorize(left) && isHasPreAuthorize(right)
        ? {
            preAuthorize: (context: any) => {
              const leftOut = left.preAuthorize(context);
              const leftPassed = authorizationPassed(
                leftOut as boolean | object,
                'preAuthorize'
              );
              if (!leftPassed) {
                return false;
              }
              const leftContextOut =
                leftOut === true ? {} : (leftOut as object);
              const rightIn = {
                ...context,
                ...leftContextOut,
              };
              const rightOut = right.preAuthorize(rightIn);
              const rightPassed = authorizationPassed(
                rightOut as boolean | object,
                'preAuthorize'
              );
              if (!rightPassed) {
                return false;
              }
              if (leftOut === true && rightOut === true) {
                return true;
              }
              const rightContextOut =
                rightOut === true ? {} : (rightOut as object);
              return {
                ...leftContextOut,
                ...rightContextOut,
              };
            },
          }
        : isHasPreAuthorize(left)
          ? { preAuthorize: left.preAuthorize }
          : isHasPreAuthorize(right)
            ? { preAuthorize: right.preAuthorize }
            : {}) as {}),
      ...((isHasLoadResources(left) && isHasLoadResources(right)
        ? {
            loadResources: async (context: any) => {
              const leftOut =
                (await Promise.resolve(left.loadResources(context))) || {};
              const rightIn = {
                ...context,
                ...(leftOut as {}),
              };
              const rightOut =
                (await Promise.resolve(right.loadResources(rightIn))) || {};
              return {
                ...(leftOut as {}),
                ...(rightOut as {}),
              };
            },
          }
        : isHasLoadResources(left)
          ? { loadResources: left.loadResources }
          : isHasLoadResources(right)
            ? { loadResources: right.loadResources }
            : {}) as {}),
      ...((isHasFinalAuthorize(left) && isHasFinalAuthorize(right)
        ? {
            finalAuthorize: async (context: any) => {
              const leftOut = await Promise.resolve(
                left.finalAuthorize(context)
              );
              const leftPassed = authorizationPassed(
                leftOut as boolean | object,
                'finalAuthorize'
              );
              if (!leftPassed) {
                return false;
              }
              const leftContextOut =
                leftOut === true ? {} : (leftOut as object);
              const rightIn = {
                ...context,
                ...leftContextOut,
              };
              const rightOut = await Promise.resolve(
                right.finalAuthorize(rightIn)
              );
              const rightPassed = authorizationPassed(
                rightOut as boolean | object,
                'finalAuthorize'
              );
              if (!rightPassed) {
                return false;
              }
              if (leftOut === true && rightOut === true) {
                return true;
              }
              const rightContextOut =
                rightOut === true ? {} : (rightOut as object);
              return {
                ...leftContextOut,
                ...rightContextOut,
              };
            },
          }
        : isHasFinalAuthorize(left)
          ? { finalAuthorize: left.finalAuthorize }
          : isHasFinalAuthorize(right)
            ? { finalAuthorize: right.finalAuthorize }
            : {}) as {}),
      ...((isHasExecute(left) && isHasExecute(right)
        ? {
            execute: async (context: any) => {
              await Promise.resolve(left.execute(context));
              return await Promise.resolve(right.execute(context));
            },
          }
        : isHasExecute(left)
          ? { execute: left.execute }
          : isHasExecute(right)
            ? { execute: right.execute }
            : {}) as {}),
      ...((isHasRedactResponse(left) && isHasRedactResponse(right)
        ? {
            redactResponse: (unsafeResponse: any, context: any) => {
              const leftOut =
                left.redactResponse(unsafeResponse, context) || {};
              assertNotThenable(leftOut, 'redactResponse');
              const rightOut = right.redactResponse(leftOut, context) || {};
              assertNotThenable(rightOut, 'redactResponse');
              return rightOut;
            },
          }
        : isHasRedactResponse(left)
          ? { redactResponse: left.redactResponse }
          : isHasRedactResponse(right)
            ? { redactResponse: right.redactResponse }
            : {}) as {}),
    };
  }

  return objs.reduce((prev: any, curr: any) => pipeAny(prev, curr), {});
}

// HTPipe, typed to infer inline stages: each unannotated stage's context
// is inferred from the arguments before it (up to 16 arguments).
export const HTPipeWithInfer = HTPipe as unknown as HTPipeWithInferFn;

export { UNSAFE_SLICES } from './types.js';
// The pipe-state types that appear in HTPipe / finishPipe results and the
// adapters' signatures, so a consumer's declaration emit can name them.
export type {
  ConfigDepsMet,
  HipAdapterGate,
  HipPipeState,
  HTPipeState,
  PipeResult,
  UncheckedPipe,
} from './pipe-state.js';
export type {
  Defer,
  DeferredTask,
  ETagResult,
  ETagValue,
  HasDefer,
  HasUnsafeSlices,
  HipPreAuthorizeMustBeSync,
  HipReservedContextKey,
  NestedPathReq,
  OptionallyHasETag,
  OptionalStagesShape,
  ReservedContextKey,
  ReservedKeysUnshadowed,
  SanitizedOnly,
} from './types.js';
export * from './core.js';
export * from './errors.js';
export * from './http-adapter.js';
export * from './user.js';
export * from './lifecycle-functions.js';
// finish-pipe imports HTPipe from this module; the cycle is safe because the
// reference is only dereferenced at call time.
export * from './finish-pipe.js';
