import {
  assertHipthrustable,
  executeHipthrustable,
  LifecycleResult,
  withDefaultImplementations,
} from './core.js';
import type {
  DefineAmbOf,
  DefineCtx,
  DefineLoadOf,
  HipAdapterGate,
  NotNever,
} from './pipe-state.js';
import {
  assertFragment,
  assertNotThenable,
  assertSpreadContribution,
} from './stage-results.js';
import { HipRedirect } from './errors.js';
import {
  FinallyInfo,
  HttpAdapterOptions,
  makeAfterResponseRunner,
} from './http-adapter.js';
import {
  HasRequiredStages,
  OptionalStagesShape,
  PromiseOrSync,
  PreAuthorizeOutIsSync,
  StageOutsUnshadowed,
} from './types.js';

// The raw envelope a tRPC procedure resolver receives: a context and a parsed input.
export interface TrpcRaw<TCtx = unknown, TInput = unknown> {
  ctx: TCtx;
  input: TInput;
}

// Adapter-baseline extractInputs for tRPC: the canonical "inputs" IS the input value itself.
// Per-handler extractInputs chains AFTER this and can wrap/augment as desired.
function trpcBaselineExtractInputs<TInput>(
  raw: TrpcRaw<unknown, TInput>
): TInput {
  return raw.input;
}

// Handler config the dev writes for a tRPC procedure. `extractInputs` chains
// AFTER the adapter baseline (which hands through the parsed `input`); if
// omitted, the parsed input flows directly to sanitizeInputs. There is no
// responseMeta/status here — tRPC procedures return their value directly.
type TrpcHandlerConfig<
  TCtx = unknown,
  TInput = unknown,
  TInputs = TInput,
  TSafeInputs = any,
  TAmbient = never,
  TPreAuthOut = unknown,
  TLoadResourcesOut = unknown,
  TFinalAuthOut = unknown,
  TUnsafeResponse = unknown,
  TResponse = unknown,
> = {
  extractAmbient?: (raw: TrpcRaw<TCtx, TInput>) => TAmbient;
  extractInputs?: (canonical: TInput) => TInputs;
  sanitizeInputs: (unsafe: TInputs) => TSafeInputs;
  preAuthorize: (context: DefineCtx<TSafeInputs, TAmbient>) => TPreAuthOut;
  loadResources?: (
    context: DefineCtx<TSafeInputs, TAmbient, TPreAuthOut>
  ) => PromiseOrSync<TLoadResourcesOut>;
  finalAuthorize: (
    context: DefineCtx<TSafeInputs, TAmbient, TPreAuthOut, TLoadResourcesOut>
  ) => PromiseOrSync<TFinalAuthOut>;
  execute: (
    context: DefineCtx<
      TSafeInputs,
      TAmbient,
      TPreAuthOut,
      TLoadResourcesOut,
      TFinalAuthOut
    >
  ) => PromiseOrSync<TUnsafeResponse>;
  redactResponse: (
    unsafe: Awaited<TUnsafeResponse>,
    context: DefineCtx<
      TSafeInputs,
      TAmbient,
      TPreAuthOut,
      TLoadResourcesOut,
      TFinalAuthOut
    >
  ) => TResponse;
};

type InferredTrpcConfig = OptionalStagesShape & HasRequiredStages;

// Identity function for inference-friendly tRPC config authoring. Mirrors
// defineExpressHandler; pass the result to toTrpcProcedure.
export const defineTrpcProcedure = <
  TCtx = unknown,
  TInput = unknown,
  TInputs = TInput,
  TSafeInputs = any,
  TAmbient = never,
  TPreAuthOut = unknown,
  TLoadResourcesOut = unknown,
  TFinalAuthOut = unknown,
  TUnsafeResponse = unknown,
  TResponse = unknown,
  TKeys extends PropertyKey = never,
>(
  config: TrpcHandlerConfig<
    TCtx,
    TInput,
    TInputs,
    TSafeInputs,
    DefineAmbOf<TKeys, TAmbient>,
    TPreAuthOut,
    DefineLoadOf<TKeys, TLoadResourcesOut>,
    TFinalAuthOut,
    TUnsafeResponse,
    TResponse
  > &
    // preAuthorize is synchronous: a Promise-returning one is a compile
    // error here, since the erased result can't be checked by the adapter.
    PreAuthorizeOutIsSync<TPreAuthOut> &
    // and no stage may return the lifecycle's reserved defer
    StageOutsUnshadowed<
      TPreAuthOut,
      DefineLoadOf<TKeys, TLoadResourcesOut>,
      TFinalAuthOut
    > &
    // (the config's keys: a stage's context holds only what the stages it
    // has return)
    { [K in TKeys]?: unknown }
): InferredTrpcConfig => config as unknown as InferredTrpcConfig;

// tRPC has no HTTP response lifecycle, so of the HTTP adapters' options only
// the post-response ones apply. ctx.defer tasks run after the procedure
// resolves successfully (fire-and-forget, on a later task by default), then
// finally runs for every outcome. onError here sees ONLY post-response
// failures (phase 'defer' / 'finally'): lifecycle errors propagate to tRPC
// itself (handle those in your tRPC errorFormatter / onError). There is no
// etag stage (no HTTP caching) and no responseMeta.
export interface TrpcProcedureOptions {
  onError?: HttpAdapterOptions['onError'];
  finally?: HttpAdapterOptions['finally'];
  scheduleAfterResponse?: HttpAdapterOptions['scheduleAfterResponse'];
}

export function toTrpcProcedure<
  TConf extends HipAdapterGate<TConf, OptionalStagesShape>,
>(
  this: NotNever<TConf>,
  handlingStrategy: TConf,
  options?: TrpcProcedureOptions
): <TCtx, TInput>(opts: { ctx: TCtx; input: TInput }) => Promise<unknown>;
// The gate above is a conditional type, which hides the config's members
// from the body; past it, the config is a handler of this shape.
export function toTrpcProcedure(
  handlingStrategy: OptionalStagesShape & HasRequiredStages,
  options: TrpcProcedureOptions = {}
) {
  assertFragment(handlingStrategy, "toTrpcProcedure's handler");
  assertHipthrustable(handlingStrategy);

  const handlerExtract = (handlingStrategy as any).extractInputs;
  const composedExtractInputs = handlerExtract
    ? (raw: TrpcRaw) => {
        const canonical = trpcBaselineExtractInputs(raw);
        const extracted = handlerExtract(canonical);
        // Checked here: spreading a Promise below would hide it from core.
        assertNotThenable(extracted, 'extractInputs');
        const additions = extracted || {};
        if (
          canonical !== null &&
          typeof canonical === 'object' &&
          additions !== null &&
          typeof additions === 'object'
        ) {
          assertSpreadContribution(additions, 'extractInputs');
          return { ...(canonical as object), ...(additions as object) };
        }
        // For non-object inputs, the handler's extractInputs fully owns the result.
        return additions;
      }
    : trpcBaselineExtractInputs;

  const strategyWithBaseline = {
    ...handlingStrategy,
    extractInputs: composedExtractInputs,
  };

  const fullHipthrustable = withDefaultImplementations(
    strategyWithBaseline as any
  );

  const schedule = (run: (() => Promise<void>) | undefined) => {
    if (!run) {
      return;
    }
    if (options.scheduleAfterResponse) {
      options.scheduleAfterResponse(run);
    } else {
      setTimeout(run, 0);
    }
  };

  return async <TCtx, TInput>({ ctx, input }: { ctx: TCtx; input: TInput }) => {
    const raw = { ctx, input };
    let lifecycle: LifecycleResult;
    try {
      // No lifecycle options: the etag stage is never run for tRPC.
      lifecycle = await executeHipthrustable(fullHipthrustable as any, raw);
    } catch (exception) {
      const info: FinallyInfo =
        exception instanceof HipRedirect
          ? { raw, outcome: 'redirect' }
          : { raw, outcome: 'error', error: exception };
      schedule(makeAfterResponseRunner(options, { raw, info: () => info }));
      throw exception;
    }
    schedule(
      makeAfterResponseRunner(options, {
        raw,
        lifecycle,
        info: () => ({ raw, outcome: 'success' }),
      })
    );
    // tRPC procedures return the value directly. A thrown HipError propagates
    // with its `.kind`; map it in your tRPC `errorFormatter` if you want
    // specific TRPCError codes. There is no HTTP response metadata here.
    return lifecycle.response;
  };
}
