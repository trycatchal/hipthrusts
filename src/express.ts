import { NextFunction, Request, Response } from 'express';
import {
  assertHipthrustable,
  executeHipthrustable,
  LifecycleResult,
  withDefaultImplementations,
} from './core.js';
import {
  HipCustomError,
  HipCustomErrorClass,
  HipErrorKinds,
  hipErrorToBody,
  hipErrorToHeaders,
  hipErrorToStatus,
  HipRedirect,
  isHipError,
  validateErrorKinds,
} from './errors.js';
import {
  FinallyInfo,
  HasResponseMeta,
  httpLifecycleOptions,
  HttpAdapterOptions,
  makeAfterResponseRunner,
  makeSentStatusAwareRunner,
  ResponseMeta,
  responseHeaders,
  safeInvokeOnError,
  withKnownErrorKind,
} from './http-adapter.js';
import {
  ExecuteDepsMet,
  FinalAuthorizeDepsMet,
  HasRequiredStages,
  LoadResourcesDepsMet,
  OptionalStagesShape,
  PreAuthorizeDepsMet,
  ETagResult,
  HasDefer,
  PromiseOrSync,
  PromiseResolveOrSync,
  RedactResponseDepsMet,
  ReservedKeysUnshadowed,
} from './types.js';

// Canonical input shape produced by the express adapter baseline extractInputs.
export interface ExpressRawInputs {
  params: any;
  query: any;
  body: any;
  headers: any;
}

export interface ExpressRaw {
  req: Request;
  res: Response;
}

export interface HipExpressHandlerOptions extends HttpAdapterOptions {
  // By default the adapter responds to errors directly (status +
  // { error, issues?, detail? }), matching the other HTTP adapters. Set true
  // to instead forward every error — the HipError itself, or the raw unknown
  // exception — to next() so your own express error middleware handles it
  // (use hipErrorToStatus/hipErrorToBody from 'hipthrusts/errors' there).
  delegateErrors?: boolean;
}

// Handler config the dev writes for an express endpoint.
// `extractInputs` chains AFTER the adapter baseline; if omitted, the canonical
// {params, query, body, headers} shape flows directly to sanitizeInputs.
type ExpressHandlerConfig<
  TInputs = ExpressRawInputs,
  TSafeInputs = any,
  TAmbient = never,
  TPreAuthOut = unknown,
  TLoadResourcesOut = unknown,
  TFinalAuthOut = unknown,
  TUnsafeResponse = unknown,
  TResponse = unknown,
> = {
  extractAmbient?: (raw: ExpressRaw) => TAmbient;
  extractInputs?: (canonical: ExpressRawInputs) => TInputs;
  sanitizeInputs: (unsafe: TInputs) => TSafeInputs;
  preAuthorize: (
    context: { inputs: PromiseResolveOrSync<TSafeInputs> } & HasDefer &
      ([TAmbient] extends [never] ? {} : { ambient: TAmbient })
  ) => TPreAuthOut;
  loadResources?: (
    context: { inputs: PromiseResolveOrSync<TSafeInputs> } & HasDefer &
      ([TAmbient] extends [never] ? {} : { ambient: TAmbient }) &
      PromiseResolveOrSync<TPreAuthOut>
  ) => PromiseOrSync<TLoadResourcesOut>;
  finalAuthorize: (
    context: { inputs: PromiseResolveOrSync<TSafeInputs> } & HasDefer &
      ([TAmbient] extends [never] ? {} : { ambient: TAmbient }) &
      PromiseResolveOrSync<TPreAuthOut> &
      PromiseResolveOrSync<TLoadResourcesOut>
  ) => PromiseOrSync<TFinalAuthOut>;
  execute: (
    context: { inputs: PromiseResolveOrSync<TSafeInputs> } & HasDefer &
      ([TAmbient] extends [never] ? {} : { ambient: TAmbient }) &
      PromiseResolveOrSync<TPreAuthOut> &
      PromiseResolveOrSync<TLoadResourcesOut> &
      PromiseResolveOrSync<TFinalAuthOut>
  ) => PromiseOrSync<TUnsafeResponse>;
  redactResponse: (
    unsafe: PromiseResolveOrSync<TUnsafeResponse>,
    context: { inputs: PromiseResolveOrSync<TSafeInputs> } & HasDefer &
      ([TAmbient] extends [never] ? {} : { ambient: TAmbient }) &
      PromiseResolveOrSync<TPreAuthOut> &
      PromiseResolveOrSync<TLoadResourcesOut> &
      PromiseResolveOrSync<TFinalAuthOut>
  ) => TResponse;
  etag?: (
    context: { inputs: PromiseResolveOrSync<TSafeInputs> } & HasDefer &
      ([TAmbient] extends [never] ? {} : { ambient: TAmbient }) &
      PromiseResolveOrSync<TPreAuthOut> &
      PromiseResolveOrSync<TLoadResourcesOut> &
      PromiseResolveOrSync<TFinalAuthOut>
  ) => PromiseOrSync<ETagResult>;
  responseMeta?: ResponseMeta | ((ctx: any) => ResponseMeta);
};

type InferredHandlerConfig = OptionalStagesShape &
  HasRequiredStages &
  HasResponseMeta;

// Identity function for inference-friendly config authoring.
export const defineExpressHandler = <
  TInputs = ExpressRawInputs,
  TSafeInputs = any,
  TAmbient = never,
  TPreAuthOut = unknown,
  TLoadResourcesOut = unknown,
  TFinalAuthOut = unknown,
  TUnsafeResponse = unknown,
  TResponse = unknown,
>(
  config: ExpressHandlerConfig<
    TInputs,
    TSafeInputs,
    TAmbient,
    TPreAuthOut,
    TLoadResourcesOut,
    TFinalAuthOut,
    TUnsafeResponse,
    TResponse
  >
): InferredHandlerConfig => config as unknown as InferredHandlerConfig;

// Adapter-baseline extractInputs: produces the canonical {params, query, body, headers} shape.
function expressBaselineExtractInputs(raw: ExpressRaw): ExpressRawInputs {
  return {
    params: raw.req.params,
    query: raw.req.query,
    body: raw.req.body,
    headers: raw.req.headers,
  };
}

export function toExpressHandler<
  TConf extends OptionalStagesShape &
    HasRequiredStages &
    PreAuthorizeDepsMet<TConf> &
    LoadResourcesDepsMet<TConf> &
    FinalAuthorizeDepsMet<TConf> &
    ExecuteDepsMet<TConf> &
    RedactResponseDepsMet<TConf> &
    ReservedKeysUnshadowed<TConf> &
    HasResponseMeta,
>(handlingStrategy: TConf, options: HipExpressHandlerOptions = {}) {
  return createExpressHandler(handlingStrategy, options, undefined);
}

// toExpressHandler's body, plus the factory's validated errorKinds. A plain
// toExpressHandler passes none, so a HipCustomError thrown under it is a 500.
function createExpressHandler(
  handlingStrategy: HasRequiredStages & HasResponseMeta,
  options: HipExpressHandlerOptions,
  errorKinds: Readonly<Record<string, number>> | undefined
) {
  assertHipthrustable(handlingStrategy);

  // Compose: baseline runs first, handler's extractInputs (if any) chains after.
  const handlerExtract = (handlingStrategy as any).extractInputs;
  const composedExtractInputs = handlerExtract
    ? (raw: ExpressRaw) => {
        const canonical = expressBaselineExtractInputs(raw);
        const additions = handlerExtract(canonical) || {};
        return { ...canonical, ...additions };
      }
    : expressBaselineExtractInputs;

  const strategyWithBaseline = {
    ...handlingStrategy,
    extractInputs: composedExtractInputs,
  };

  const fullHipthrustable = withDefaultImplementations(
    strategyWithBaseline as any
  );

  const responseMeta = handlingStrategy.responseMeta;

  return async (req: Request, res: Response, next: NextFunction) => {
    const raw: ExpressRaw = { req, res };
    let lifecycle: LifecycleResult | undefined;
    let info: FinallyInfo;
    // Always called AFTER the response was handed to express, so a write
    // that throws (an unserializable body) lands in the error path and only
    // that path's work runs. The status is read when the response actually
    // finishes (it may be written by your own error middleware under
    // delegateErrors).
    const schedule = (run: (() => Promise<void>) | undefined) => {
      if (!run) {
        return;
      }
      if (options.scheduleAfterResponse) {
        options.scheduleAfterResponse(run);
        return;
      }
      // 'close' also fires for an aborted response, where 'finish' never
      // does; the guard keeps it to one run.
      let started = false;
      const once = () => {
        if (!started) {
          started = true;
          void run();
        }
      };
      if (res.writableFinished) {
        once();
        return;
      }
      res.on('finish', once);
      res.on('close', once);
    };
    const sentStatus = () => (res.headersSent ? res.statusCode : undefined);
    const finallyInfo = (): FinallyInfo =>
      info.status !== undefined
        ? info
        : { ...info, status: res.headersSent ? res.statusCode : undefined };
    try {
      lifecycle = await executeHipthrustable(
        fullHipthrustable as any,
        raw,
        httpLifecycleOptions(req.method, req.headers)
      );
      const meta: ResponseMeta =
        typeof responseMeta === 'function'
          ? responseMeta(lifecycle.context)
          : responseMeta || {};
      const headers = responseHeaders(meta.headers, lifecycle.etag);
      for (const headerName of Object.keys(headers)) {
        res.setHeader(headerName, headers[headerName]);
      }
      info = lifecycle.notModified
        ? { raw, outcome: 'not-modified', status: 304 }
        : { raw, outcome: 'success', status: meta.status || 200 };
      if (lifecycle.notModified) {
        res.status(304).end();
      } else {
        res.status(meta.status || 200).json(lifecycle.response);
      }
      schedule(
        makeSentStatusAwareRunner(options, {
          raw,
          lifecycle,
          info,
          sentStatus,
        })
      );
    } catch (thrown) {
      // Under delegateErrors your middleware translates the error as thrown.
      const exception = options.delegateErrors
        ? thrown
        : withKnownErrorKind(thrown, errorKinds);
      if (!(exception instanceof HipRedirect)) {
        safeInvokeOnError(options.onError, exception, { raw });
      }
      info =
        exception instanceof HipRedirect
          ? { raw, outcome: 'redirect', status: exception.redirectCode }
          : options.delegateErrors
            ? { raw, outcome: 'error', error: exception }
            : {
                raw,
                outcome: 'error',
                status: isHipError(exception)
                  ? hipErrorToStatus(exception, errorKinds)
                  : 500,
                error: exception,
              };
      if (exception instanceof HipRedirect) {
        res.redirect(exception.redirectCode, exception.redirectUrl);
      } else if (options.delegateErrors) {
        next(exception);
      } else if (isHipError(exception)) {
        // The error's own headers only: success responseMeta never ran.
        const errorHeaders = hipErrorToHeaders(exception, errorKinds);
        for (const headerName of Object.keys(errorHeaders)) {
          res.setHeader(headerName, errorHeaders[headerName]);
        }
        res
          .status(hipErrorToStatus(exception, errorKinds))
          .json(hipErrorToBody(exception));
      } else {
        res.status(500).json({ error: 'Internal server error' });
      }
      // Only finally runs for a failed request; deferred tasks are dropped.
      schedule(makeAfterResponseRunner(options, { raw, info: finallyInfo }));
    }
  };
}

// Adapter preset factory: bakes shared options into a reusable handler
// converter (mirrors makeNextHandlerFactory); per-call options merge OVER
// the defaults. `errorKinds` is declared here only; the returned converter
// carries `HipCustomError` (typed to exactly those kinds) and the validated
// `errorKinds` as properties.
export function makeExpressHandlerFactory<
  const TKinds extends HipErrorKinds = Record<never, number>,
>(defaults: HipExpressHandlerOptions & { errorKinds?: TKinds }) {
  const { errorKinds: declaredKinds, ...shared } = defaults;
  const errorKinds = validateErrorKinds(declaredKinds);
  function toExpressHandlerWithDefaults<
    TConf extends OptionalStagesShape &
      HasRequiredStages &
      PreAuthorizeDepsMet<TConf> &
      LoadResourcesDepsMet<TConf> &
      FinalAuthorizeDepsMet<TConf> &
      ExecuteDepsMet<TConf> &
      RedactResponseDepsMet<TConf> &
      ReservedKeysUnshadowed<TConf> &
      HasResponseMeta,
  >(handlingStrategy: TConf, options: HipExpressHandlerOptions = {}) {
    return createExpressHandler(
      handlingStrategy,
      { ...shared, ...options },
      errorKinds
    );
  }
  return Object.assign(toExpressHandlerWithDefaults, {
    HipCustomError: HipCustomError as HipCustomErrorClass<
      keyof TKinds & string
    >,
    errorKinds: errorKinds as Readonly<Record<keyof TKinds & string, number>>,
  });
}
