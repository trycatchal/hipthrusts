import { NextFunction, Request, Response } from 'express';
import type {
  DefineAmbOf,
  DefineCtx,
  DefineLoadOf,
  DefineMetaCheckCtx,
  DefineMetaCtx,
  HipAdapterGate,
  NotNever,
} from './pipe-state.js';
import {
  assertHipthrustable,
  executeHipthrustable,
  LifecycleResult,
  withDefaultImplementations,
} from './core.js';
import {
  assertFragment,
  assertNotThenable,
  assertSpreadContribution,
} from './stage-results.js';
import {
  hipErrorToBody,
  hipErrorToHeaders,
  hipErrorToStatus,
  HipInternal,
  HipRedirect,
  INTERNAL_ERROR_MESSAGE,
  isHipError,
} from './errors.js';
import {
  assertSendableHeaders,
  FinallyInfo,
  HasResponseMeta,
  httpLifecycleOptions,
  HttpAdapterOptions,
  INTERNAL_ERROR_BODY,
  makeAfterResponseRunner,
  makeSentStatusAwareRunner,
  ResponseMeta,
  type DefineChecks,
  type HipNotInferred,
  type DefineMetaSlot,
  responseHeaders,
  safeInvokeOnError,
  withKnownErrorKind,
  withSendableHeaders,
} from './http-adapter.js';
import {
  HasRequiredStages,
  OptionalStagesShape,
  ETagResult,
  PromiseOrSync,
  PromiseResolveOrSync,
  PreAuthorizeOutIsSync,
  StageOutsUnshadowed,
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
  TETagOut extends ETagResult = never,
  TMetaCtx = DefineMetaCtx<
    TSafeInputs,
    TAmbient,
    TPreAuthOut,
    TLoadResourcesOut,
    TFinalAuthOut,
    TUnsafeResponse,
    TResponse,
    TETagOut
  >,
> = {
  extractAmbient?: (raw: ExpressRaw) => TAmbient;
  extractInputs?: (canonical: ExpressRawInputs) => TInputs;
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
    unsafe: PromiseResolveOrSync<TUnsafeResponse>,
    context: DefineCtx<
      TSafeInputs,
      TAmbient,
      TPreAuthOut,
      TLoadResourcesOut,
      TFinalAuthOut
    >
  ) => TResponse;
  etag?: (
    context: DefineCtx<
      TSafeInputs,
      TAmbient,
      TPreAuthOut,
      TLoadResourcesOut,
      TFinalAuthOut
    >
  ) => PromiseOrSync<TETagOut>;
  responseMeta?: DefineMetaSlot<TMetaCtx>;
};

type InferredHandlerConfig = OptionalStagesShape &
  HasRequiredStages &
  HasResponseMeta;

// Identity function for inference-friendly config authoring.
export const defineExpressHandler = <
  TInputs = ExpressRawInputs,
  TSafeInputs = any,
  TAmbient = never,
  TPreAuthOut = HipNotInferred,
  TLoadResourcesOut = HipNotInferred,
  TFinalAuthOut = HipNotInferred,
  TUnsafeResponse = HipNotInferred,
  TResponse = HipNotInferred,
  TETagOut extends ETagResult = never,
  TKeys extends PropertyKey = never,
  TMetaCtx = DefineMetaCtx<
    TSafeInputs,
    DefineAmbOf<TKeys, TAmbient>,
    TPreAuthOut,
    DefineLoadOf<TKeys, TLoadResourcesOut>,
    TFinalAuthOut,
    TUnsafeResponse,
    TResponse,
    TETagOut
  >,
  TMeta = unknown,
>(
  config: ExpressHandlerConfig<
    TInputs,
    TSafeInputs,
    DefineAmbOf<TKeys, TAmbient>,
    TPreAuthOut,
    DefineLoadOf<TKeys, TLoadResourcesOut>,
    TFinalAuthOut,
    TUnsafeResponse,
    TResponse,
    TETagOut,
    TMetaCtx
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
    // and, once the stages' returns are inferred, an annotated
    // responseMeta is checked
    DefineChecks<
      TKeys,
      TMeta,
      NoInfer<
        DefineMetaCheckCtx<
          TSafeInputs,
          DefineAmbOf<TKeys, TAmbient>,
          TPreAuthOut,
          DefineLoadOf<TKeys, TLoadResourcesOut>,
          TFinalAuthOut,
          TUnsafeResponse,
          TResponse,
          TETagOut,
          TMetaCtx
        >
      >,
      NoInfer<
        [
          TPreAuthOut,
          TFinalAuthOut,
          TUnsafeResponse,
          TResponse,
          DefineLoadOf<TKeys, TLoadResourcesOut>,
          TAmbient,
          TETagOut,
        ]
      >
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
  TConf extends HipAdapterGate<TConf, OptionalStagesShape & HasResponseMeta>,
>(
  this: NotNever<TConf>,
  handlingStrategy: TConf,
  options?: HipExpressHandlerOptions
): (req: Request, res: Response, next: NextFunction) => Promise<void>;
// The gate above is a conditional type, which hides the config's members
// from the body; past it, the config is a handler of this shape.
export function toExpressHandler(
  handlingStrategy: OptionalStagesShape & HasResponseMeta & HasRequiredStages,
  options: HipExpressHandlerOptions = {}
) {
  assertFragment(handlingStrategy, "toExpressHandler's handler");
  assertHipthrustable(handlingStrategy);

  // Compose: baseline runs first, handler's extractInputs (if any) chains after.
  const handlerExtract = (handlingStrategy as any).extractInputs;
  const composedExtractInputs = handlerExtract
    ? (raw: ExpressRaw) => {
        const canonical = expressBaselineExtractInputs(raw);
        const extracted = handlerExtract(canonical);
        // Checked here: spreading a Promise below would hide it from core.
        assertNotThenable(extracted, 'extractInputs');
        assertSpreadContribution(extracted, 'extractInputs');
        const additions = extracted || {};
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
    // Every header this handler set, with the value it replaced, so an error
    // response can take them back (a success responseMeta's Set-Cookie or
    // Cache-Control must never ride on a 500).
    const applied: Array<[string, unknown]> = [];
    const setHeaders = (headers: Record<string, string>) => {
      for (const headerName of Object.keys(headers)) {
        applied.push([headerName, res.getHeader?.(headerName)]);
        res.setHeader(headerName, headers[headerName]);
      }
    };
    const restoreHeaders = () => {
      if (res.headersSent) {
        return;
      }
      for (const [headerName, prior] of applied.splice(0).reverse()) {
        if (prior === undefined) {
          res.removeHeader?.(headerName);
        } else {
          res.setHeader(headerName, prior as string);
        }
      }
    };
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
      if (res.headersSent) {
        // A stage answered through res itself. Nothing more is written
        // (not even res.status(), which would change the status finally
        // reports); the error path reports it.
        throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
          reason: SENT_BY_STAGE,
        });
      }
      const meta: ResponseMeta =
        typeof responseMeta === 'function'
          ? responseMeta(lifecycle.context)
          : responseMeta || {};
      const headers = responseHeaders(meta.headers, lifecycle.etag);
      assertSendableHeaders(headers, 'responseMeta');
      setHeaders(headers);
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
      // A failure after the success headers were set (an unserializable
      // body) must not send them with the error.
      restoreHeaders();
      // Under delegateErrors your middleware translates the error as thrown;
      // a redirect is still the adapter's to send, so its URL and code are
      // checked (an invalid one becomes the HipInternal your middleware gets).
      // Once a stage has sent the response, there's no redirect left to
      // send: a HipRedirect is an error like any other.
      const sent = res.headersSent;
      const redirectToSend = thrown instanceof HipRedirect && !sent;
      const exception =
        options.delegateErrors && !redirectToSend
          ? thrown
          : withSendableHeaders(withKnownErrorKind(thrown));
      const delegated =
        options.delegateErrors && !(exception instanceof HipRedirect && !sent);
      if (sent && !delegated) {
        // A stage already answered through res. That response stands, and
        // nothing is written (it could only fail with a spurious
        // ERR_HTTP_HEADERS_SENT, after changing res.statusCode): onError
        // gets the error, a redirect included, and finally reports it with
        // the status that went out.
        const error = exception instanceof HipRedirect ? thrown : exception;
        safeInvokeOnError(options.onError, error, { raw });
        info = { raw, outcome: 'error', status: res.statusCode, error };
      } else {
        if (delegated || !(exception instanceof HipRedirect)) {
          safeInvokeOnError(options.onError, exception, { raw });
        }
        info = delegated
          ? { raw, outcome: 'error', error: exception }
          : exception instanceof HipRedirect
            ? { raw, outcome: 'redirect', status: exception.redirectCode }
            : {
                raw,
                outcome: 'error',
                status: isHipError(exception)
                  ? hipErrorToStatus(exception)
                  : 500,
                error: exception,
              };
        try {
          if (delegated) {
            next(exception);
          } else if (exception instanceof HipRedirect) {
            res.redirect(exception.redirectCode, exception.redirectUrl);
          } else if (isHipError(exception)) {
            // The error's own headers only: success responseMeta never ran.
            setHeaders(hipErrorToHeaders(exception));
            res
              .status(hipErrorToStatus(exception))
              .json(hipErrorToBody(exception));
          } else {
            res.status(500).json(INTERNAL_ERROR_BODY);
          }
        } catch (failure) {
          // Writing the error response failed (an exposed detail that can't
          // be serialized, a header express refused): answer the generic
          // 500 rather than let express's own error page through.
          safeInvokeOnError(options.onError, failure, { raw });
          info = { raw, outcome: 'error', status: 500, error: failure };
          restoreHeaders();
          if (!res.headersSent) {
            res.status(500).json(INTERNAL_ERROR_BODY);
          }
        }
      }
      // Only finally runs for a failed request; deferred tasks are dropped.
      schedule(makeAfterResponseRunner(options, { raw, info: finallyInfo }));
    }
  };
}

const SENT_BY_STAGE =
  'A stage sent the response itself (through res), so the adapter sent nothing';

// Adapter preset factory: bakes shared options into a reusable handler
// converter (mirrors makeNextHandlerFactory); per-call options merge OVER
// the defaults.
export function makeExpressHandlerFactory(defaults: HipExpressHandlerOptions) {
  return function toExpressHandlerWithDefaults<
    TConf extends HipAdapterGate<TConf, OptionalStagesShape & HasResponseMeta>,
  >(
    this: NotNever<TConf>,
    handlingStrategy: TConf,
    options: HipExpressHandlerOptions = {}
  ) {
    return toExpressHandler(handlingStrategy, { ...defaults, ...options });
  };
}
