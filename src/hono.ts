import { Context } from 'hono';
import type {
  DefineAmbOf,
  DefineLoadOf,
  DefineMetaCheckCtx,
  DefineMetaCtx,
  HipAdapterGate,
  NotNever,
} from './pipe-state.js';
import type { ETagResult } from './types.js';
import { executeHipthrustable, LifecycleResult } from './core.js';
import {
  hipErrorToBody,
  hipErrorToHeaders,
  hipErrorToStatus,
  HipRedirect,
  isHipError,
} from './errors.js';
import { HipBadInputs } from './errors.js';
import {
  assertSendableHeaders,
  composeHttpHipthrustable,
  FinallyInfo,
  HasResponseMeta,
  httpLifecycleOptions,
  HttpAdapterOptions,
  HttpHandlerConfig,
  type DefineChecks,
  type HipNotInferred,
  HttpRawInputs,
  INTERNAL_ERROR_BODY,
  makeAfterResponseRunner,
  resolveResponseMeta,
  responseHeaders,
  safeInvokeOnError,
  withKnownErrorKind,
  withSendableHeaders,
} from './http-adapter.js';
import {
  HasRequiredStages,
  OptionalStagesShape,
  PreAuthorizeOutIsSync,
  StageOutsUnshadowed,
} from './types.js';

// The raw envelope a hono handler receives: the hono Context plus the values
// pre-extracted from the request (hono body parsing is async, so it happens in
// the adapter before the synchronous lifecycle runs).
export interface HonoRaw extends HttpRawInputs {
  c: Context;
}

export interface HipHonoHandlerOptions extends HttpAdapterOptions {
  // A non-empty request body that fails to parse as JSON responds 422 by
  // default (previously it silently became `{}`). Set true to restore the old
  // coerce-to-{} behavior.
  allowMalformedBody?: boolean;
}

const BODYLESS_METHODS = ['GET', 'HEAD', 'DELETE'];

function honoBaselineExtractInputs(raw: HonoRaw): HttpRawInputs {
  return {
    params: raw.params,
    query: raw.query,
    body: raw.body,
    headers: raw.headers,
  };
}

type InferredHandlerConfig = OptionalStagesShape &
  HasRequiredStages &
  HasResponseMeta;

// Identity function for inference-friendly hono config authoring. Mirrors
// defineExpressHandler; pass the result to toHonoHandler.
export const defineHonoHandler = <
  TInputs = HttpRawInputs,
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
  config: HttpHandlerConfig<
    HonoRaw,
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

export function toHonoHandler<
  TConf extends HipAdapterGate<TConf, OptionalStagesShape & HasResponseMeta>,
>(
  this: NotNever<TConf>,
  handlingStrategy: TConf,
  options?: HipHonoHandlerOptions
): (c: Context) => Promise<Response>;
// The gate above is a conditional type, which hides the config's members
// from the body; past it, the config is a handler of this shape.
export function toHonoHandler(
  handlingStrategy: OptionalStagesShape & HasResponseMeta & HasRequiredStages,
  options: HipHonoHandlerOptions = {}
) {
  const fullHipthrustable = composeHttpHipthrustable<HonoRaw>(
    handlingStrategy,
    honoBaselineExtractInputs,
    'toHonoHandler'
  );
  const responseMeta = handlingStrategy.responseMeta;

  return async (c: Context) => {
    let raw: HonoRaw | undefined;
    let lifecycle: LifecycleResult | undefined;
    let info: FinallyInfo;
    let response: Response;
    try {
      let body: any = {};
      if (!BODYLESS_METHODS.includes(c.req.method)) {
        const text = await c.req.text();
        if (text.trim() !== '') {
          try {
            body = JSON.parse(text);
          } catch {
            if (options.allowMalformedBody) {
              body = {};
            } else {
              throw new HipBadInputs('Malformed JSON body');
            }
          }
        }
      }
      raw = {
        c,
        params: c.req.param(),
        query: c.req.query(),
        body,
        headers: c.req.header(),
      };
      lifecycle = await executeHipthrustable(
        fullHipthrustable as any,
        raw,
        httpLifecycleOptions(c.req.method, raw.headers)
      );
      const meta = resolveResponseMeta(responseMeta, lifecycle.context);
      const headers = responseHeaders(meta.headers, lifecycle.etag);
      assertSendableHeaders(headers, 'responseMeta');
      // Passed with the body rather than set on the context first: c.json
      // serializes before it applies them, so an unserializable body leaves
      // no success header behind for the error response.
      const headersOut = honoHeaders(headers);
      if (lifecycle.notModified) {
        response = c.body(null, 304, headersOut);
        info = { raw, outcome: 'not-modified', status: 304 };
      } else {
        const status = meta.status || 200;
        response = c.json(lifecycle.response, status as any, headersOut);
        info = { raw, outcome: 'success', status };
      }
    } catch (thrown) {
      const exception = withSendableHeaders(withKnownErrorKind(thrown));
      lifecycle = undefined;
      if (!(exception instanceof HipRedirect)) {
        safeInvokeOnError(options.onError, exception, { raw });
      }
      try {
        if (exception instanceof HipRedirect) {
          response = c.redirect(exception.redirectUrl, exception.redirectCode);
          info = { raw, outcome: 'redirect', status: response.status };
        } else if (isHipError(exception)) {
          const status = hipErrorToStatus(exception);
          response = c.json(
            hipErrorToBody(exception) as any,
            status as any,
            honoHeaders(hipErrorToHeaders(exception))
          );
          info = { raw, outcome: 'error', status, error: exception };
        } else {
          response = c.json(INTERNAL_ERROR_BODY, 500);
          info = { raw, outcome: 'error', status: 500, error: exception };
        }
      } catch (failure) {
        // Building the error response failed (an exposed detail that can't
        // be serialized): answer the generic 500 rather than let it escape
        // to hono's own error handler.
        safeInvokeOnError(options.onError, failure, { raw });
        response = c.json(INTERNAL_ERROR_BODY, 500);
        info = { raw, outcome: 'error', status: 500, error: failure };
      }
    }
    const run = makeAfterResponseRunner(options, {
      raw,
      lifecycle,
      info: () => info,
    });
    if (run) {
      if (options.scheduleAfterResponse) {
        options.scheduleAfterResponse(run);
      } else {
        try {
          // On edge runtimes waitUntil keeps the worker alive for the
          // post-response work; on Node hono has no executionCtx, so fall
          // back to a task.
          c.executionCtx.waitUntil(Promise.resolve().then(run));
        } catch {
          setTimeout(run, 0);
        }
      }
    }
    return response;
  };
}

// Header values as strings, as c.header() coerced them (c.json's headers
// argument treats any non-string as a list of values).
function honoHeaders(headers: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    out[name] = String(value);
  }
  return out;
}

// Adapter preset factory: bakes shared options into a reusable handler
// converter (mirrors makeNextHandlerFactory); per-call options merge OVER
// the defaults.
export function makeHonoHandlerFactory(defaults: HipHonoHandlerOptions) {
  return function toHonoHandlerWithDefaults<
    TConf extends HipAdapterGate<TConf, OptionalStagesShape & HasResponseMeta>,
  >(
    this: NotNever<TConf>,
    handlingStrategy: TConf,
    options: HipHonoHandlerOptions = {}
  ) {
    return toHonoHandler(handlingStrategy, { ...defaults, ...options });
  };
}
