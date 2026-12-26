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
  ArgChecks,
  AssembledPipe,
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
    };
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
    };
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
    };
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
    };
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
    };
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
    };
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
      ? {
          [whereToStore]: preAuthorizeResult,
        }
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
      ? { [whereToStore]: preAuthorizeResult }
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
    };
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
    };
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
      ? { [whereToStore]: finalAuthorizeResult }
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
      ? { [whereToStore]: finalAuthorizeResult }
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
    };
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
    };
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
    };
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
    };
  });
}

// The context an unannotated inline stage gets in an HTPipe argument: an
// empty type whose name says what to do, so reading anything from it is an
// error that explains itself.
export interface HTPipe_does_not_type_inline_ctx__annotate_it_or_use_extendPipe {}
type NoCtx = HTPipe_does_not_type_inline_ctx__annotate_it_or_use_extendPipe;
// The shape an argument is contextually typed by. Each slot is a function
// of the empty context (what an unannotated inline stage's parameter gets)
// or `{}`, which any value is assignable to: the constraint rejects
// nothing, so a stage that isn't a function, or takes more arguments than
// the lifecycle passes, is reported by the fold with its own sentence.
type Slot = ((context: NoCtx) => unknown) | {};
interface AssemblyArg {
  extractAmbient?: ((raw: any) => unknown) | {};
  extractInputs?: ((canonical: any) => unknown) | {};
  sanitizeInputs?: ((unsafeInputs: any) => unknown) | {};
  preAuthorize?: Slot;
  loadResources?: Slot;
  finalAuthorize?: Slot;
  etag?: Slot;
  execute?: Slot;
  redactResponse?: ((unsafe: NoCtx, context: NoCtx) => unknown) | {};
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

// HTPipe only ASSEMBLES: every argument is a fragment whose stages have
// declared types (or an HTPipe / extendPipe result). Each argument is
// converted to a pipe state on its own (or reuses the phantom state of an
// HTPipe result); the result's state is the left fold of those states, and
// its stage functions are typed from that state (see pipe-state.ts).
// HTPipe infers nothing: an unannotated inline stage's context is
// HTPipe_does_not_type_inline_ctx__annotate_it_or_use_extendPipe, so
// reading from it is an error that says what to do. To type stages from
// the pipe they follow, use extendPipe / stagesAfter (extend-pipe.ts).
export function HTPipe(): {};
// (No `this` check: tsc checks it before an inline argument's type is
// known. A problem no argument's own parameter type reports, such as an
// argument typed never, is reported where the pipe is used.)
export function HTPipe<Ts extends readonly AssemblyArg[]>(
  ...objs: { [I in keyof Ts]: Ts[I] & ArgChecks<Ts, readonly AssemblyArg[]>[I] }
): AssembledPipe<Ts, readonly AssemblyArg[]>;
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
// extend-pipe imports HTPipe from this module; the cycle is safe because the
// reference is only dereferenced at call time.
export * from './extend-pipe.js';
