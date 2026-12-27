import { FastifyReply, FastifyRequest } from 'fastify';
import type {
  DefineAmbOf,
  DefineLoadOf,
  DefineMetaCheckCtx,
  DefineMetaCtx,
  HipAdapterGate,
  NotNever,
} from './pipe-state.js';
import type { ETagResult } from './types.js';
import { executeHipthrustable } from './core.js';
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
  makeSentStatusAwareRunner,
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
    FastifyRaw,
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

export function toFastifyHandler<
  TConf extends HipAdapterGate<TConf, OptionalStagesShape & HasResponseMeta>,
>(
  this: NotNever<TConf>,
  handlingStrategy: TConf,
  options?: HttpAdapterOptions
): (req: FastifyRequest, reply: FastifyReply) => Promise<never>;
// The gate above is a conditional type, which hides the config's members
// from the body; past it, the config is a handler of this shape.
export function toFastifyHandler(
  handlingStrategy: OptionalStagesShape & HasResponseMeta & HasRequiredStages,
  options: HttpAdapterOptions = {}
) {
  const fullHipthrustable = composeHttpHipthrustable<FastifyRaw>(
    handlingStrategy,
    fastifyBaselineExtractInputs,
    'toFastifyHandler'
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
//
// A reply serializer makes fastify skip its own content-type handling, so
// the adapter does that part as the running fastify would (see jsonPlan and
// keyedSchemaSerializer): it never sends a body fastify would refuse, nor
// skips a response schema fastify would apply.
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
  // A serializer set on this reply earlier (in a hook) is honored, wrapped:
  // fastify calls it whatever the content type.
  const prior = ownReplySerializer(reply);
  const minor = fastifyMinor(reply);
  let failClosed: string | undefined;
  if (!prior) {
    if (!serializableAsJson(payload)) {
      return;
    }
    const plan = jsonPlan(reply.getHeader('content-type'), minor);
    if (plan === 'not-json') {
      // Fastify refuses an object body with a content type that isn't JSON.
      return;
    }
    if ('failClosed' in plan) {
      failClosed = plan.failClosed;
      if (typeof reply.getHeader('content-type') !== 'string') {
        // fastify 5.10+ would throw parsing it in send(), before the
        // guard runs, and answer with its error's message.
        reply.removeHeader('content-type');
      }
    } else {
      reply.type(plan.contentType);
    }
  }
  const guarded = (body: unknown): string => {
    try {
      if (prior) {
        return prior(body);
      }
      if (failClosed !== undefined) {
        throw new HipInternal(INTERNAL_ERROR_MESSAGE, { reason: failClosed });
      }
      reply.serializer(null as unknown as (body: unknown) => string);
      return serializeAsFastify(reply, body, minor);
    } catch (error) {
      onFailure(error);
      reply.code(500);
      reply.type('application/json; charset=utf-8');
      return JSON.stringify(INTERNAL_ERROR_BODY);
    }
  };
  reply.serializer(guarded);
}

// The minor version of the fastify 5 serving this reply (fastify.version),
// or undefined when it can't be read as 5.x (missing, unparseable, another
// major). With an unknown version, a JSON body whose serialization depends
// on the version's rules fails closed (see jsonPlan and
// serializeAsFastify). A 5.x newer than the last one checked (5.12) gets
// the latest rules; the CI matrix of fastify versions is the guard there.
function fastifyMinor(reply: FastifyReply): number | undefined {
  const version: unknown = (reply.server as { version?: unknown } | undefined)
    ?.version;
  const match =
    typeof version === 'string' ? /^5\.(\d+)\./.exec(version) : null;
  return match ? Number(match[1]) : undefined;
}

const UNKNOWN_VERSION =
  "The fastify version can't be read as 5.x, so its serialization rules are unknown";

const DEFAULT_JSON_TYPE = 'application/json; charset=utf-8';

// Fastify's JSON decision in send() and the content type it sets then
// (lib/reply.js, Reply.prototype.send), which changed in 5.10:
// - up to 5.9: JSON when the header is unset or contains "json" anywhere
//   (case-sensitive); unless the header contains "charset", it becomes
//   the trimmed header plus `; charset=utf-8`;
// - 5.10 on: the header is parsed (lib/content-type.js); JSON when it is
//   unset, doesn't parse (it then becomes application/json) or its media
//   type contains "json"; unless it has a charset parameter, it becomes
//   the normalized header plus `; charset=utf-8`.
// 5.10, 5.11 and 5.12.9 each read parameters differently, so from 5.10 a
// header with parameters outside the form they all read alike fails
// closed (see plainParameters).
function jsonPlan(
  header: unknown,
  minor: number | undefined
): { contentType: string } | { failClosed: string } | 'not-json' {
  if (header === undefined) {
    // Every fastify 5 sends application/json here.
    return { contentType: DEFAULT_JSON_TYPE };
  }
  if (minor === undefined) {
    return { failClosed: UNKNOWN_VERSION };
  }
  if (typeof header !== 'string') {
    return { failClosed: 'The Content-Type header is not a string' };
  }
  if (minor <= 9) {
    if (!header.includes('json')) {
      return 'not-json';
    }
    if (header.includes('charset')) {
      return { contentType: header };
    }
    const trimmed = header.trim();
    return {
      contentType: trimmed.endsWith(';')
        ? `${trimmed} charset=utf-8`
        : `${trimmed}; charset=utf-8`,
    };
  }
  const parsed = parseMediaType(header);
  if (parsed === undefined) {
    return { contentType: DEFAULT_JSON_TYPE };
  }
  const parameters = plainParameters(parsed.parameters);
  if (parameters === undefined) {
    return { failClosed: UNCLEAR_PARAMETERS };
  }
  if (!parsed.mediaType.includes('json')) {
    return 'not-json';
  }
  if (parameters.has('charset')) {
    return { contentType: header };
  }
  const normalized = [
    parsed.mediaType,
    ...[...parameters].map(([name, value]) => `${name}="${value}"`),
  ].join('; ');
  return { contentType: `${normalized}; charset=utf-8` };
}

const UNCLEAR_PARAMETERS =
  'The Content-Type has parameters that fastify versions read differently';

// A content type's media type as fastify's ContentType (lib/content-type.js,
// 5.9 on) reads it: type/subtype lower-cased, and the rest after the first
// ';' (trimmed), unparsed. Undefined when it doesn't parse, which fastify
// treats as no content type at all.
function parseMediaType(
  header: string
): { mediaType: string; parameters: string } | undefined {
  if (header === '' || header === 'undefined') {
    return undefined;
  }
  let separator = header.indexOf(';');
  let type: string;
  let subtype: string;
  let parameters = '';
  if (separator === -1) {
    separator = header.indexOf('/');
    if (separator === -1) {
      return undefined;
    }
    type = header.slice(0, separator).trimStart().toLowerCase();
    subtype = header
      .slice(separator + 1)
      .trimEnd()
      .toLowerCase();
  } else {
    const mediaType = header.slice(0, separator).toLowerCase();
    parameters = header.slice(separator + 1).trim();
    const slash = mediaType.indexOf('/');
    if (slash === -1) {
      return undefined;
    }
    type = mediaType.slice(0, slash).trimStart();
    subtype = mediaType.slice(slash + 1).trimEnd();
  }
  if (!TYPE_NAME.test(type) || !SUBTYPE_NAME.test(subtype)) {
    return undefined;
  }
  return { mediaType: `${type}/${subtype}`, parameters };
}

// The parameters (names lower-cased) of a content type, when they are in
// the form fastify 5.10, 5.11 and 5.12.9+ all read alike: `name=token` or
// `name="text"` (no `\`, `;` or `"` inside), with no space before a `;`.
// Undefined otherwise: 5.12.9 then reads the whole header as unset where
// earlier versions keep its media type, or the versions read different
// values.
function plainParameters(list: string): Map<string, string> | undefined {
  const parameters = new Map<string, string>();
  PLAIN_PARAMETER.lastIndex = 0;
  while (PLAIN_PARAMETER.lastIndex < list.length) {
    const match = PLAIN_PARAMETER.exec(list);
    if (match === null) {
      return undefined;
    }
    if (match[1] !== undefined) {
      const value = match[2];
      parameters.set(
        match[1].toLowerCase(),
        value.startsWith('"') ? value.slice(1, -1) : value
      );
    }
  }
  return parameters;
}

// fastify's typeNameReg and subtypeNameReg, and a stricter form of its
// parameter grammar (lib/content-type.js).
const TYPE_NAME = /^[\w!#$%&'*+.^`|~-]+$/;
const SUBTYPE_NAME = /^[\w!#$%&'*+.^`|~-]+\s*$/;
const PLAIN_PARAMETER =
  /[ \t]*(?:([\w!#$%&'*+.^`|~-]+)=([\w!#$%&'*+.^`|~-]+|"[\t\u0020\u0021\u0023-\u003a\u003c-\u005b\u005d-\u007e\u0080-\u00ff]*"))?(?:;|$)/uy;

// Would fastify's send() consider serializing this payload at all, before
// it looks at the content type? Mirrors its checks in fastify 5: not
// undefined, a string, a stream, a web stream, a Response or binary.
function serializableAsJson(payload: unknown): boolean {
  if (payload === undefined || typeof payload === 'string') {
    return false;
  }
  const value = payload as any;
  return !(
    value !== null &&
    (typeof value.pipe === 'function' ||
      typeof value.getReader === 'function' ||
      Object.prototype.toString.call(value) === '[object Response]' ||
      value.buffer instanceof ArrayBuffer)
  );
}

// What fastify itself does with a JSON body when no reply serializer is set
// (lib/reply.js preSerializationHookEnd): the instance's reply serializer,
// else the route's response schema for the status and the reply's content
// type, else JSON.stringify. reply.serialize() takes the same path but
// passes no content type, so for a response schema keyed by content type
// the adapter picks the serializer itself.
function serializeAsFastify(
  reply: FastifyReply,
  body: unknown,
  minor: number | undefined
): string {
  const entry = responseSchemaEntry(reply, reply.statusCode);
  if (
    typeof entry !== 'object' ||
    typeof routeContextValue(reply, 'fastify.replySerializerDefault') ===
      'function'
  ) {
    return reply.serialize(body) as string;
  }
  if (minor === undefined) {
    // Which schema applies depends on the version's rules.
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, { reason: UNKNOWN_VERSION });
  }
  const serializer = keyedSchemaSerializer(
    entry as Record<string, unknown>,
    reply.getHeader('content-type'),
    minor
  );
  return serializer === undefined
    ? JSON.stringify(body)
    : (serializer(body) as string);
}

// The serializer of a response schema keyed by content type, as fastify's
// getSchemaSerializer (lib/schemas.js) picks it from the reply's
// Content-Type: the entry for its media type, else '*/*', else none
// (undefined: JSON.stringify). The media type is the header up to the first
// ';', as is, up to fastify 5.8, and the parsed, lower-cased one from 5.9.
// A header that gives none makes fastify call the map itself, which
// throws; so does this, as it does for parameters fastify versions read
// differently (see plainParameters).
function keyedSchemaSerializer(
  byType: Record<string, unknown>,
  header: unknown,
  minor: number
): ((body: unknown) => unknown) | undefined {
  let mediaType: string | undefined;
  if (minor <= 8) {
    if (typeof header === 'string' && header !== '') {
      mediaType = header.split(';', 1)[0];
    }
  } else if (typeof header === 'string') {
    const parsed = parseMediaType(header);
    if (
      parsed !== undefined &&
      minor >= 10 &&
      plainParameters(parsed.parameters) === undefined
    ) {
      throw new TypeError(UNCLEAR_PARAMETERS);
    }
    mediaType = parsed?.mediaType;
  }
  if (mediaType === undefined) {
    throw new TypeError(
      'The reply Content-Type gives no media type to pick a response schema by'
    );
  }
  const serializer = byType[mediaType] || byType['*/*'];
  return typeof serializer === 'function'
    ? (serializer as (body: unknown) => unknown)
    : undefined;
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

// Adapter preset factory: bakes shared options into a reusable handler
// converter (mirrors makeNextHandlerFactory); per-call options merge OVER
// the defaults.
export function makeFastifyHandlerFactory(defaults: HttpAdapterOptions) {
  return function toFastifyHandlerWithDefaults<
    TConf extends HipAdapterGate<TConf, OptionalStagesShape & HasResponseMeta>,
  >(
    this: NotNever<TConf>,
    handlingStrategy: TConf,
    options: HttpAdapterOptions = {}
  ) {
    return toFastifyHandler(handlingStrategy, { ...defaults, ...options });
  };
}
