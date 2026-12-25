import { FastifyReply, FastifyRequest } from 'fastify';
import { executeHipthrustable } from './core.js';
import {
  hipErrorToBody,
  hipErrorToHeaders,
  hipErrorToStatus,
  HipRedirect,
  isHipError,
} from './errors.js';
import {
  assertSendableHeaders,
  composeHttpHipthrustable,
  FinallyInfo,
  HasResponseMeta,
  httpLifecycleOptions,
  HttpAdapterOptions,
  HttpHandlerConfig,
  HttpRawInputs,
  INTERNAL_ERROR_BODY,
  makeAfterResponseRunner,
  makeSentStatusAwareRunner,
  resolveResponseMeta,
  responseHeaders,
  safeInvokeOnError,
  withKnownErrorKind,
  withSendableHeaders,
} from './http-adapter.js';
import {
  ExecuteDepsMet,
  FinalAuthorizeDepsMet,
  HasRequiredStages,
  LoadResourcesDepsMet,
  OptionalStagesShape,
  PreAuthorizeDepsMet,
  RedactResponseDepsMet,
  ReservedKeysUnshadowed,
  PreAuthorizeOutIsSync,
} from './types.js';

// The raw envelope a fastify handler receives. Fastify parses params/query/body
// for us, so the baseline reads them straight off the request.
export interface FastifyRaw {
  req: FastifyRequest;
  reply: FastifyReply;
}

function fastifyBaselineExtractInputs(raw: FastifyRaw): HttpRawInputs {
  return {
    params: raw.req.params,
    query: raw.req.query,
    body: raw.req.body || {},
    headers: raw.req.headers,
  };
}

type InferredHandlerConfig = OptionalStagesShape &
  HasRequiredStages &
  HasResponseMeta;

// Identity function for inference-friendly fastify config authoring. Mirrors
// defineExpressHandler; pass the result to toFastifyHandler.
export const defineFastifyHandler = <
  TInputs = HttpRawInputs,
  TSafeInputs = any,
  TAmbient = never,
  TPreAuthOut = unknown,
  TLoadResourcesOut = unknown,
  TFinalAuthOut = unknown,
  TUnsafeResponse = unknown,
  TResponse = unknown,
>(
  config: HttpHandlerConfig<
    FastifyRaw,
    TInputs,
    TSafeInputs,
    TAmbient,
    TPreAuthOut,
    TLoadResourcesOut,
    TFinalAuthOut,
    TUnsafeResponse,
    TResponse
  > &
    // preAuthorize is synchronous: a Promise-returning one is a compile
    // error here, since the erased result can't be checked by the adapter.
    PreAuthorizeOutIsSync<TPreAuthOut>
): InferredHandlerConfig => config as unknown as InferredHandlerConfig;

export function toFastifyHandler<
  TConf extends OptionalStagesShape &
    HasRequiredStages &
    PreAuthorizeDepsMet<TConf> &
    LoadResourcesDepsMet<TConf> &
    FinalAuthorizeDepsMet<TConf> &
    ExecuteDepsMet<TConf> &
    RedactResponseDepsMet<TConf> &
    ReservedKeysUnshadowed<TConf> &
    HasResponseMeta,
>(handlingStrategy: TConf, options: HttpAdapterOptions = {}) {
  const fullHipthrustable = composeHttpHipthrustable<FastifyRaw>(
    handlingStrategy,
    fastifyBaselineExtractInputs
  );
  const responseMeta = handlingStrategy.responseMeta;

  return async (req: FastifyRequest, reply: FastifyReply) => {
    const raw: FastifyRaw = { req, reply };
    let info: FinallyInfo;
    // Fastify's per-request "onResponse": the raw response's finish (or
    // close, for an aborted response) — once. Called after the reply was
    // handed to fastify.
    const schedule = (run: (() => Promise<void>) | undefined) => {
      if (!run) {
        return;
      }
      if (options.scheduleAfterResponse) {
        options.scheduleAfterResponse(run);
        return;
      }
      const rawResponse = reply.raw as FastifyReply['raw'] | undefined;
      if (!rawResponse || typeof rawResponse.on !== 'function') {
        // No Node response to observe (a stubbed reply): off the
        // response path is the best available approximation.
        setImmediate(run);
        return;
      }
      let started = false;
      const once = () => {
        if (!started) {
          started = true;
          void run();
        }
      };
      if (rawResponse.writableFinished) {
        once();
        return;
      }
      rawResponse.on('finish', once);
      rawResponse.on('close', once);
    };
    // Every header this handler set, with the value it replaced, so an error
    // response can take them back (a success responseMeta's Set-Cookie or
    // Cache-Control must never ride on a 500). An array value is copied:
    // fastify's header() appends a Set-Cookie to the array already there.
    const applied: Array<[string, unknown]> = [];
    const setHeaders = (headers: Record<string, string>) => {
      for (const headerName of Object.keys(headers)) {
        const prior = reply.getHeader?.(headerName);
        applied.push([headerName, Array.isArray(prior) ? [...prior] : prior]);
        reply.header(headerName, headers[headerName]);
      }
    };
    // Puts each header back as it was. It removes the header before setting
    // the saved value, because header() would append to a Set-Cookie.
    const restoreHeaders = () => {
      for (const [headerName, prior] of applied.splice(0).reverse()) {
        reply.removeHeader?.(headerName);
        if (prior !== undefined) {
          reply.header(headerName, prior);
        }
      }
    };
    // Set when fastify fails to serialize a body this handler sent, and the
    // guard answered the generic 500 in its place.
    let serializationError: unknown;
    const sendJson = (status: number, payload: unknown) => {
      reply.status(status);
      guardSerialization(reply, payload, (error) => {
        restoreHeaders();
        serializationError = error;
        safeInvokeOnError(options.onError, error, { raw });
      });
      return reply.send(payload);
    };
    try {
      const lifecycle = await executeHipthrustable(
        fullHipthrustable as any,
        raw,
        httpLifecycleOptions(req.method, req.headers)
      );
      const meta = resolveResponseMeta(responseMeta, lifecycle.context);
      const headers = responseHeaders(meta.headers, lifecycle.etag);
      assertSendableHeaders(headers, 'responseMeta');
      setHeaders(headers);
      const status = lifecycle.notModified ? 304 : meta.status || 200;
      info = {
        raw,
        outcome: lifecycle.notModified ? 'not-modified' : 'success',
        status,
      };
      const sent = lifecycle.notModified
        ? reply.status(304).send()
        : sendJson(status, lifecycle.response);
      // Serialization happens after this point (in send, or after async
      // preSerialization hooks), so the chain checks the status actually
      // sent: the guard's 500 runs the error path.
      const rawResponse = reply.raw as FastifyReply['raw'] | undefined;
      schedule(
        makeSentStatusAwareRunner(options, {
          raw,
          lifecycle,
          info,
          sentStatus: () =>
            rawResponse?.headersSent ? rawResponse.statusCode : undefined,
          sentError: () => serializationError,
        })
      );
      return sent;
    } catch (thrown) {
      restoreHeaders();
      const exception = withSendableHeaders(withKnownErrorKind(thrown));
      if (!(exception instanceof HipRedirect)) {
        safeInvokeOnError(options.onError, exception, { raw });
      }
      let sent: FastifyReply;
      try {
        if (exception instanceof HipRedirect) {
          info = { raw, outcome: 'redirect', status: exception.redirectCode };
          sent = reply.redirect(exception.redirectUrl, exception.redirectCode);
        } else if (isHipError(exception)) {
          const status = hipErrorToStatus(exception);
          info = { raw, outcome: 'error', status, error: exception };
          setHeaders(hipErrorToHeaders(exception));
          sent = sendJson(status, hipErrorToBody(exception));
        } else {
          info = { raw, outcome: 'error', status: 500, error: exception };
          sent = reply.status(500).send(INTERNAL_ERROR_BODY);
        }
      } catch (failure) {
        safeInvokeOnError(options.onError, failure, { raw });
        info = { raw, outcome: 'error', status: 500, error: failure };
        restoreHeaders();
        sent = reply.status(500).send(INTERNAL_ERROR_BODY);
      }
      // A guarded serialization failure (an exposed detail) is a 500 too.
      schedule(
        makeAfterResponseRunner(options, {
          raw,
          info: () =>
            serializationError === undefined
              ? info
              : {
                  raw,
                  outcome: 'error',
                  status: 500,
                  error: serializationError,
                },
        })
      );
      return sent;
    }
  };
}

// Fastify serializes a JSON body after the handler hands it over (inside
// send(), or after async preSerialization hooks), and answers a failure
// through its error handler, whose default puts the error's message in the
// body. So the adapter wraps the reply's serializer: the same serialization
// fastify would do, but a failure calls `onFailure` and answers the generic
// 500 instead. A body fastify would not serialize (a string, a Buffer, a
// stream, a non-JSON content type) is left alone, as is a stubbed reply.
function guardSerialization(
  reply: FastifyReply,
  payload: unknown,
  onFailure: (error: unknown) => void
) {
  if (
    typeof reply.serializer !== 'function' ||
    typeof reply.serialize !== 'function'
  ) {
    return;
  }
  // A serializer set on this reply earlier (in a hook) is honored, wrapped.
  const prior = ownReplySerializer(reply);
  if (!prior) {
    if (!serializedAsJson(reply, payload)) {
      return;
    }
    // A reply serializer bypasses fastify's JSON content-type defaulting, so
    // apply it here, as send() would.
    const contentType = reply.getHeader('content-type');
    if (contentType === undefined) {
      reply.type('application/json; charset=utf-8');
    } else if (!/;\s*charset=/i.test(String(contentType))) {
      reply.type(`${String(contentType)}; charset=utf-8`);
    }
  }
  const guarded = (body: unknown): string => {
    try {
      if (prior) {
        return prior(body);
      }
      reply.serializer(null as unknown as (body: unknown) => string);
      return serializeAsFastify(reply, body);
    } catch (error) {
      onFailure(error);
      reply.code(500);
      reply.type('application/json; charset=utf-8');
      return JSON.stringify(INTERNAL_ERROR_BODY);
    }
  };
  reply.serializer(guarded);
}

// What fastify itself does with a JSON body when no reply serializer is set
// (fastify 5, lib/reply.js preSerializationHookEnd): the instance's reply
// serializer, else the route's response schema for the status and the
// reply's content type, else JSON.stringify. reply.serialize() takes the same
// path but passes no content type, so the adapter picks the serializer of a
// response schema keyed by content type itself.
function serializeAsFastify(reply: FastifyReply, body: unknown): string {
  const entry = responseSchemaEntry(reply, reply.statusCode);
  if (
    typeof entry !== 'object' ||
    typeof routeContextValue(reply, 'fastify.replySerializerDefault') ===
      'function'
  ) {
    return reply.serialize(body) as string;
  }
  // As in fastify's getSchemaSerializer (lib/schemas.js): the media type's
  // serializer, else '*/*', else JSON.stringify. A content type that doesn't
  // parse fails, as it does in fastify.
  const mediaType = parseMediaType(reply.getHeader('content-type'));
  if (mediaType === undefined) {
    throw new TypeError(
      'The reply content type is not a valid media type, so no response schema applies'
    );
  }
  const byType = entry as Record<string, unknown>;
  const serializer = byType[mediaType] || byType['*/*'];
  return typeof serializer === 'function'
    ? serializer(body)
    : JSON.stringify(body);
}

// The route's response schema entry for `statusCode`, as fastify picks it:
// the status's own, else its class's ('2xx'), else 'default'. A compiled
// serializer function, or an object keyed by content type; undefined when
// the route has none.
function responseSchemaEntry(reply: FastifyReply, statusCode: number) {
  if (typeof reply.getSerializationFunction !== 'function') {
    return undefined;
  }
  const keys = [statusCode, `${String(statusCode)[0]}xx`, 'default'];
  for (const key of keys) {
    const entry: unknown = reply.getSerializationFunction(key as any);
    if (entry) {
      return entry;
    }
  }
  return undefined;
}

// The media type of a content type value, lower-cased (`type/subtype`,
// without parameters), as fastify's ContentType parses it; undefined if it
// doesn't parse.
function parseMediaType(contentType: unknown): string | undefined {
  if (typeof contentType !== 'string') {
    return undefined;
  }
  const match =
    /^\s*([\w!#$%&'*+.^`|~-]+)\/([\w!#$%&'*+.^`|~-]+)\s*(?:;|$)/.exec(
      contentType
    );
  return match ? `${match[1]}/${match[2]}`.toLowerCase() : undefined;
}

// A value fastify keeps on the route's context (itself on the request) under
// an internal symbol, found by the symbol's description: there is no public
// getter.
function routeContextValue(reply: FastifyReply, description: string): unknown {
  const request = reply.request as object | undefined;
  const context =
    request !== null && typeof request === 'object'
      ? symbolValue(request, 'fastify.context')
      : undefined;
  return context !== null && typeof context === 'object'
    ? symbolValue(context, description)
    : undefined;
}

function symbolValue(target: object, description: string): unknown {
  const key = Object.getOwnPropertySymbols(target).find(
    (symbol) => symbol.description === description
  );
  return key ? (target as any)[key] : undefined;
}

// The serializer set on this reply with reply.serializer(), which fastify
// keeps under an internal symbol with no public getter. Undefined when none
// is set (or the symbol can't be found).
function ownReplySerializer(
  reply: FastifyReply
): ((body: unknown) => string) | undefined {
  const key = Object.getOwnPropertySymbols(reply).find(
    (symbol) => symbol.description === 'fastify.reply.serializer'
  );
  const serializer = key ? (reply as any)[key] : undefined;
  return typeof serializer === 'function' ? serializer : undefined;
}

// Would fastify's send() serialize this payload as JSON? Mirrors its checks
// (fastify 5, no reply serializer set).
function serializedAsJson(reply: FastifyReply, payload: unknown): boolean {
  if (payload === undefined || typeof payload === 'string') {
    return false;
  }
  const value = payload as any;
  if (
    value !== null &&
    (typeof value.pipe === 'function' ||
      typeof value.getReader === 'function' ||
      Object.prototype.toString.call(value) === '[object Response]' ||
      value.buffer instanceof ArrayBuffer)
  ) {
    return false;
  }
  const contentType = reply.getHeader('content-type');
  return (
    contentType === undefined ||
    String(contentType).toLowerCase().includes('json')
  );
}

// Adapter preset factory: bakes shared options into a reusable handler
// converter (mirrors makeNextHandlerFactory); per-call options merge OVER
// the defaults.
export function makeFastifyHandlerFactory(defaults: HttpAdapterOptions) {
  return function toFastifyHandlerWithDefaults<
    TConf extends OptionalStagesShape &
      HasRequiredStages &
      PreAuthorizeDepsMet<TConf> &
      LoadResourcesDepsMet<TConf> &
      FinalAuthorizeDepsMet<TConf> &
      ExecuteDepsMet<TConf> &
      RedactResponseDepsMet<TConf> &
      ReservedKeysUnshadowed<TConf> &
      HasResponseMeta,
  >(handlingStrategy: TConf, options: HttpAdapterOptions = {}) {
    return toFastifyHandler(handlingStrategy, { ...defaults, ...options });
  };
}
