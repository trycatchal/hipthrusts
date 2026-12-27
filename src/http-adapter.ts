// Shared base for HTTP-style adapters (Hono, Fastify, Next.js). These adapters
// all share the canonical { params, query, body, headers } input shape and
// respond with a raw HTTP status + JSON body. This module has NO framework
// imports so importing one adapter never drags in another framework's runtime.
import {
  assertHipthrustable,
  LifecycleOptions,
  LifecycleResult,
  withDefaultImplementations,
} from './core.js';
import {
  assertNotThenable,
  markPromiseRejectionHandled,
} from './stage-results.js';
import {
  HIP_ERROR_STATUS,
  HipCustomError,
  hipErrorToHeaders,
  HipInternal,
  HipRedirect,
  INTERNAL_ERROR_MESSAGE,
  isHipError,
} from './errors.js';
import {
  ETagResult,
  ETagValue,
  PromiseOrSync,
  PromiseResolveOrSync,
} from './types.js';
import type {
  DefineCtx,
  DefineMetaCtx,
  SpreadContrib,
  Str,
} from './pipe-state.js';

// Canonical input shape produced by every HTTP adapter baseline.
export interface HttpRawInputs {
  params: any;
  query: any;
  body: any;
  headers: any;
}

// HTTP response metadata a handler may emit (mirrors the express adapter).
export interface ResponseMeta {
  status?: number;
  headers?: Record<string, string>;
}

export interface HasResponseMeta<TCtx = any> {
  responseMeta?: ResponseMeta | ((ctx: TCtx) => ResponseMeta);
}

// Info the adapters hand to onError alongside the error itself. `phase` is
// absent for request-lifecycle errors (the ones that become an error
// response). The post-response phases mark errors that could no longer affect
// the already-sent response: 'defer' (a ctx.defer task threw or rejected),
// 'afterResponse' (the afterResponse hook), 'finally' (the finally hook).
export interface OnErrorInfo {
  raw?: unknown;
  phase?: 'defer' | 'afterResponse' | 'finally';
}

// What the `finally` hook learns about the request it closes out.
export interface FinallyInfo {
  raw?: unknown;
  // 'success' (2xx from the handler), 'not-modified' (the etag stage matched
  // → 304), 'redirect' (a HipRedirect), 'error' (any error response,
  // including an unexpected 500, or an error delegated to express's next()).
  outcome: 'success' | 'not-modified' | 'redirect' | 'error';
  // The HTTP status sent. Undefined only where the adapter can't know it
  // (tRPC; express when an error is delegated and no response was finished).
  status?: number;
  // The error behind an 'error' outcome.
  error?: unknown;
}

// Options shared by every HTTP adapter.
export interface HttpAdapterOptions {
  // Observability seam: called with every error the adapter converts to an
  // error response (HipErrors and unknown failures alike; redirects excluded),
  // AND with errors thrown from afterResponse (identified by
  // info.phase === 'afterResponse') — a failed audit write is observable even
  // though it can never affect the already-sent response. With unknown-error
  // cause-chaining, `error.cause` holds the real underlying failure. A
  // throwing onError never affects the response, and neither does an async
  // one that rejects (the rejection is swallowed, never left unhandled).
  onError?: (error: unknown, info: OnErrorInfo) => void;
  // Post-response side effects (audit logs, notifications) with access to the
  // full final lifecycle context (inputs, ambient, loaded resources, response).
  // Runs only after a SUCCESSFUL lifecycle; failures never fire it. Errors
  // thrown from it never affect the response, but they are routed to onError
  // with phase 'afterResponse'.
  afterResponse?: (context: Record<string, unknown>) => void | Promise<void>;
  // Runs exactly once per request, after the response is sent and after every
  // ctx.defer task and afterResponse have settled — for EVERY outcome:
  // success, 304, redirect, HipError, unexpected 500. The place for "flush
  // the log exporter before the serverless function freezes". Errors thrown
  // from it are routed to onError with phase 'finally'.
  finally?: (info: FinallyInfo) => void | Promise<void>;
  // Overrides how the post-response runner (deferred tasks → afterResponse →
  // finally) is scheduled. Each adapter's default is the framework's own
  // after-the-response mechanism (Next: after(); Hono: waitUntil; Express /
  // Fastify: the response's finish/close event). The runner never rejects.
  // The test seam: collect the runner and await it deterministically.
  //   const runs: Array<() => Promise<void>> = [];
  //   toNextHandler(h, { scheduleAfterResponse: (run) => runs.push(run) });
  //   ...; await Promise.all(runs.map((run) => run()));
  scheduleAfterResponse?: (run: () => Promise<void>) => void;
}

// The error an HTTP adapter answers with: the thrown one, unless it is a
// HipError with no status (a kind that is neither built in nor a
// HipCustomError's, reachable only past the types). That becomes a 500
// HipInternal, chaining the original as `cause`, with the reason in
// `detail.reason` for onError.
export function withKnownErrorKind(exception: unknown): unknown {
  if (
    !isHipError(exception) ||
    Object.hasOwn(HIP_ERROR_STATUS, exception.kind) ||
    exception instanceof HipCustomError
  ) {
    return exception;
  }
  return new HipInternal(
    INTERNAL_ERROR_MESSAGE,
    {
      reason: `HipError kind ${JSON.stringify(exception.kind)} has no HTTP status; declare it with defineErrorKinds`,
    },
    { cause: exception }
  );
}

// RFC 9110 field-name (a token) and field-value (visible characters, SP,
// HTAB, obs-text), matching what Node accepts. A CR or LF in a value would
// inject a header; the frameworks reject one by throwing, at a point where
// the adapter can no longer answer cleanly, so the adapters check first.
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;

// Why `headers` can't go on the wire, or undefined when every name and value
// is valid. A value may be a string, a number or an array of them (what the
// frameworks accept); never echoes the offending value.
function invalidHeaderReason(headers: Record<string, unknown>) {
  for (const [name, value] of Object.entries(headers)) {
    if (!HEADER_NAME.test(name)) {
      return 'has an invalid header name';
    }
    const values = Array.isArray(value) ? value : [value];
    if (!values.every((v) => HEADER_VALUE.test(String(v)))) {
      return `header ${JSON.stringify(name)} has an invalid value (CR, LF or another control character)`;
    }
  }
  return undefined;
}

// Throws HipInternal (the generic 500, with the reason in `detail.reason`
// for onError) unless every header can be sent. Call before setting any of
// them, so a bad one never leaves the others half-applied.
export function assertSendableHeaders(
  headers: Record<string, unknown>,
  source: string
): void {
  const reason = invalidHeaderReason(headers);
  if (reason !== undefined) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: `${source} ${reason}`,
    });
  }
}

// A HipRedirect URL may not hold a control character (U+0000-U+001F, HTAB
// included, or U+007F): CR or LF would inject a header, and the frameworks
// disagree on the rest (encode, strip or send as is).
// eslint-disable-next-line no-control-regex -- matching them is the point
const LOCATION_CONTROL = /[\x00-\x1f\x7f]/;
// Every character above U+007E, one code point at a time.
const LOCATION_NON_ASCII = /[\u007f-\u{10ffff}]/gu;
// A lone surrogate (which encodeURIComponent refuses) is encoded as U+FFFD,
// as Express and Next.js did.
const LONE_SURROGATE = /^[\ud800-\udfff]$/;

// The Location value for a redirect URL: every character above U+007E
// percent-encoded as UTF-8, everything else (an existing %XX escape
// included) left as it is. The frameworks disagree on those characters
// (Fastify refuses one above U+00FF and sends a Latin-1 one raw, as Hono
// does), so the adapters encode them first and all send the same value.
// Undefined for a URL that can't be sent: not a string, or with a control
// character.
function redirectLocation(url: unknown): string | undefined {
  if (typeof url !== 'string' || LOCATION_CONTROL.test(url)) {
    return undefined;
  }
  return url.replace(LOCATION_NON_ASCII, (char) =>
    encodeURIComponent(LONE_SURROGATE.test(char) ? '\ufffd' : char)
  );
}

// The error an HTTP adapter answers with, once its headers are checked: a
// HipError whose headers are invalid (or throw when read), or a HipRedirect
// whose URL is no valid Location value or whose code is no HipRedirectCode,
// becomes a 500 HipInternal chaining the original as `cause`. A valid
// HipRedirect comes back as a new one with the URL to send as its Location
// (see redirectLocation). Apply after withKnownErrorKind.
export function withSendableHeaders(exception: unknown): unknown {
  let reason: string | undefined;
  try {
    if (exception instanceof HipRedirect) {
      const location = redirectLocation(exception.redirectUrl);
      if (location === undefined) {
        reason = 'HipRedirect URL is not a valid Location header value';
      } else {
        try {
          return new HipRedirect(location, exception.redirectCode);
        } catch {
          reason = 'HipRedirect redirectCode is not 301, 302, 303, 307 or 308';
        }
      }
    } else if (isHipError(exception)) {
      const invalid = invalidHeaderReason(hipErrorToHeaders(exception));
      if (invalid) {
        reason = `HipError ${invalid}`;
      }
    }
  } catch {
    reason = isHipError(exception)
      ? 'HipError headers could not be read'
      : 'HipRedirect could not be read';
  }
  if (reason === undefined) {
    return exception;
  }
  return new HipInternal(
    INTERNAL_ERROR_MESSAGE,
    { reason },
    { cause: exception }
  );
}

// The body of the generic 500, shared by every HTTP adapter.
export const INTERNAL_ERROR_BODY: Readonly<{ error: string }> = Object.freeze({
  error: INTERNAL_ERROR_MESSAGE,
});

// Formats an `etag` stage result as an entity-tag header value (RFC 9110
// §8.8.3): "value", or W/"value" for a weak tag. The value is opaque but must
// be etagc characters (no DQUOTE, whitespace or controls), so a malformed tag
// can't corrupt or inject headers; a bad tag is a server bug → HipInternal.
export function formatETag(tag: ETagValue): string {
  const { value, weak } =
    typeof tag === 'string' ? { value: tag, weak: false } : tag;
  if (typeof value !== 'string' || !/^[\x21\x23-\x7e\x80-\xff]*$/.test(value)) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason:
        'etag stage returned an invalid entity-tag value (return the bare value, without quotes or W/)',
    });
  }
  return `${weak ? 'W/' : ''}"${value}"`;
}

// Does an If-None-Match header match the current entity-tag? RFC 9110
// §13.1.2: `*` matches any current representation; otherwise the header is a
// comma-separated list of entity-tags compared with the WEAK comparison
// function (the W/ prefix is ignored on both sides). Quoted values may contain
// commas, so the list is scanned tag by tag rather than split on ','.
// Malformed members never match.
export function ifNoneMatchMatches(
  header: string | readonly string[] | null | undefined,
  etag: string
): boolean {
  if (header === null || header === undefined) {
    return false;
  }
  const raw = typeof header === 'string' ? header : header.join(',');
  const current = opaqueTag(etag);
  if (current === undefined) {
    return false;
  }
  const member = /\s*(?:(\*)|(?:W\/)?"([^"]*)")\s*(?:,|$)/y;
  let index = 0;
  while (index < raw.length) {
    member.lastIndex = index;
    const match = member.exec(raw);
    if (!match) {
      // Skip a malformed member up to the next comma.
      const nextComma = raw.indexOf(',', index);
      if (nextComma === -1) {
        break;
      }
      index = nextComma + 1;
      continue;
    }
    if (match[1] === '*' || match[2] === current) {
      return true;
    }
    index = member.lastIndex;
  }
  return false;
}

function opaqueTag(etag: string): string | undefined {
  const match = /^(?:W\/)?"([^"]*)"$/.exec(etag);
  return match ? match[1] : undefined;
}

const CONDITIONAL_METHODS = ['GET', 'HEAD'];

// The lifecycle options every HTTP adapter passes: the etag stage runs only
// for GET/HEAD (for a mutation, a tag computed before execute would describe
// the pre-mutation state), and its tag is compared against If-None-Match.
export function httpLifecycleOptions(
  method: string | undefined,
  headers: Record<string, unknown> | undefined
): LifecycleOptions {
  if (!CONDITIONAL_METHODS.includes(String(method).toUpperCase())) {
    return {};
  }
  const ifNoneMatch = headers?.['if-none-match'] as
    | string
    | string[]
    | undefined;
  return {
    resolveETag: (tag) => {
      const etag = formatETag(tag);
      return { etag, notModified: ifNoneMatchMatches(ifNoneMatch, etag) };
    },
  };
}

// The headers a successful (or 304) response carries: responseMeta's, plus
// the ETag when the etag stage produced one. The stage's tag wins over a
// hand-set ETag header, since it is the one If-None-Match was compared to.
export function responseHeaders(
  metaHeaders: Record<string, string> | undefined,
  etag: string | undefined
): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(metaHeaders || {})) {
    if (etag === undefined || name.toLowerCase() !== 'etag') {
      headers[name] = value;
    }
  }
  if (etag !== undefined) {
    headers.ETag = etag;
  }
  return headers;
}

// Everything that happens after the response: the ctx.defer tasks (success
// and 304 only, registration order, one at a time), then afterResponse
// (success and 304 only), then finally (always). Each failure is routed to
// onError with its phase and never stops the next step; the runner itself
// never rejects. Returns undefined when there is nothing to run, so adapters
// skip scheduling entirely.
export function makeAfterResponseRunner(
  options: HttpAdapterOptions,
  outcome: {
    raw?: unknown;
    // Present only when the lifecycle succeeded (incl. 304).
    lifecycle?: LifecycleResult;
    info: () => FinallyInfo;
  }
): (() => Promise<void>) | undefined {
  const { lifecycle, raw } = outcome;
  const hasDeferred = !!lifecycle && lifecycle.deferred.size > 0;
  const hasAfterResponse = !!lifecycle && !!options.afterResponse;
  if (!hasDeferred && !hasAfterResponse && !options.finally) {
    lifecycle?.deferred.drain();
    return undefined;
  }
  const report =
    (phase: NonNullable<OnErrorInfo['phase']>) => (error: unknown) =>
      safeInvokeOnError(options.onError, error, { raw, phase });
  return async () => {
    if (lifecycle) {
      for (const task of lifecycle.deferred.drain()) {
        await settle(task, report('defer'));
      }
      const { afterResponse } = options;
      if (afterResponse) {
        await settle(
          () => afterResponse(lifecycle.context),
          report('afterResponse')
        );
      }
    }
    const { finally: finallyHook } = options;
    if (finallyHook) {
      await settle(() => finallyHook(outcome.info()), report('finally'));
    }
  };
}

// For adapters that hand the body to the framework to write (Express,
// Fastify): the framework can still turn that write into an error response of
// its own (Fastify answers an unserializable body with a 500 itself), so the
// chain is chosen when it RUNS, from the status actually sent. Success-path
// work (deferred tasks, afterResponse) never runs after an error response;
// finally then reports outcome 'error' with the sent status. Schedule the
// result only AFTER handing the response to the framework.
export function makeSentStatusAwareRunner(
  options: HttpAdapterOptions,
  outcome: {
    raw?: unknown;
    lifecycle: LifecycleResult;
    info: FinallyInfo;
    // The status on the wire, or undefined while/where it can't be read.
    sentStatus: () => number | undefined;
    // The error behind an error status the adapter sent itself after
    // handing the response over (Fastify's guarded serialization), if any.
    sentError?: () => unknown;
  }
): (() => Promise<void>) | undefined {
  const { raw, lifecycle, info, sentStatus, sentError } = outcome;
  const success = makeAfterResponseRunner(options, {
    raw,
    lifecycle,
    info: () => {
      const status = sentStatus();
      return status === undefined ? info : { ...info, status };
    },
  });
  if (!success) {
    return undefined;
  }
  const failure = makeAfterResponseRunner(options, {
    raw,
    info: () => {
      const error = sentError?.();
      return error === undefined
        ? { raw, outcome: 'error', status: sentStatus() }
        : { raw, outcome: 'error', status: sentStatus(), error };
    },
  });
  return async () => {
    const status = sentStatus();
    if (status !== undefined && status >= 400 && (info.status ?? 0) < 400) {
      lifecycle.deferred.drain();
      await failure?.();
      return;
    }
    await success();
  };
}

async function settle(
  fn: () => PromiseOrSync<void>,
  onFailure: (error: unknown) => void
) {
  try {
    await fn();
  } catch (error) {
    onFailure(error);
  }
}

// Invokes onError so that a broken logging hook can never break the response
// or the process: a sync throw is swallowed, and so is the rejection of an
// async onError (left unhandled, it would terminate Node by default). As for
// a value a sync stage helper stores, only a Promise gets the handler, and
// through the built-in `then`, not the value's own (see
// markPromiseRejectionHandled): a Promise whose own `then` is overridden is
// still marked, and a lazy thenable returned from onError is not started.
export function safeInvokeOnError(
  onError: HttpAdapterOptions['onError'],
  error: unknown,
  info: OnErrorInfo
) {
  if (!onError) {
    return;
  }
  try {
    markPromiseRejectionHandled(onError(error, info));
  } catch {
    // Logging failures are intentionally swallowed.
  }
}

// Fire-and-forget afterResponse; sync throws and async rejections can never
// affect the (already sent) response — they are routed to onError with
// phase 'afterResponse' so failed side effects stay observable.
export function safeInvokeAfterResponse(
  afterResponse: HttpAdapterOptions['afterResponse'],
  context: Record<string, unknown>,
  onError?: HttpAdapterOptions['onError'],
  raw?: unknown
) {
  if (!afterResponse) {
    return;
  }
  const report = (error: unknown) =>
    safeInvokeOnError(onError, error, { raw, phase: 'afterResponse' });
  try {
    Promise.resolve(afterResponse(context)).catch(report);
  } catch (error) {
    report(error);
  }
}

// Generic HTTP handler config, parameterized by the framework raw type so each
// adapter supplies its own shape for extractAmbient/extractInputs. Everything
// from sanitizeInputs onward is framework-independent.
export type HttpHandlerConfig<
  TRaw,
  TInputs = HttpRawInputs,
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
  extractAmbient?: (raw: TRaw) => TAmbient;
  extractInputs?: (canonical: HttpRawInputs) => TInputs;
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

// A define*Handler config's responseMeta: an object, or a function of the
// final context (TCtx: the define helper's own type parameter, defaulting
// to DefineMetaCtx). An annotated one is checked by DefineMetaChecked, not
// here: tsc checks an annotated function against its slot before the
// stages whose context it types have been inferred, so a slot typed by
// their returns would refuse it (and NoInfer: it infers nothing into
// them).
export type DefineMetaSlot<TCtx> =
  | ResponseMeta
  | ((ctx: NoInfer<TCtx>) => ResponseMeta)
  | AnyFunction;
// eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
type AnyFunction = Function;
// The check of an annotated responseMeta (TMeta) against the final context
// (TCtx), once the stages' returns are inferred. tsc first checks the
// config with the stages whose context it types left out, their returns
// unknown (never for extractAmbient and etag): the check is lenient while
// a stage the config has (TKeys: its keys) has such a return, as only then.
export type DefineMetaChecked<
  TKeys,
  TMeta,
  TCtx,
  TReturns extends DefineReturns,
> =
  DefinePending<TKeys, TReturns> extends true
    ? {}
    : TMeta extends (ctx: infer P) => unknown
      ? [TCtx] extends [P]
        ? {}
        : { responseMeta: (ctx: TCtx) => ResponseMeta }
      : {};
// (the returns of preAuthorize, finalAuthorize, execute, redactResponse,
// loadResources, extractAmbient and etag)
type DefineReturns = [
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
  unknown,
];
type DefinePending<TKeys, R extends DefineReturns> = unknown extends
  | R[0]
  | R[1]
  | R[2]
  | R[3]
  ? true
  : 'loadResources' extends TKeys
    ? unknown extends R[4]
      ? true
      : DefinePendingOptional<TKeys, R>
    : DefinePendingOptional<TKeys, R>;
type DefinePendingOptional<
  TKeys,
  R extends DefineReturns,
> = 'extractAmbient' extends TKeys
  ? [R[5]] extends [never]
    ? true
    : 'etag' extends TKeys
      ? [R[6]] extends [never]
        ? true
        : false
      : false
  : 'etag' extends TKeys
    ? [R[6]] extends [never]
      ? true
      : false
    : false;

// The checks a define*Handler helper makes once the stages' returns are
// inferred (TKeys: the config's keys; TMeta: its responseMeta; A: the
// context before loadResources, the final context and the returns).
export type DefineChecks<
  TKeys extends PropertyKey,
  TMeta,
  A extends [unknown, unknown, DefineReturns],
> = { responseMeta?: TMeta } & { [K in TKeys]?: unknown } & DefineStagesPresent<
    TKeys,
    NoInfer<A[0]>,
    NoInfer<A[2][4]>,
    NoInfer<A[2][5]>
  > &
  DefineMetaChecked<TKeys, TMeta, NoInfer<A[1]>, NoInfer<A[2]>>;
// A define*Handler config with no loadResources (or extractAmbient) whose
// annotated stage reads a key, or a key's type, only that stage could
// provide: tsc infers that stage's return from the annotation, so the read
// compiled, and failed at runtime. So without the stage, what was inferred
// for it must hold of the context before it (TBefore; at runtime, ambient
// is {}). (TKeys: the config's keys; TLoad / TAmb: the inferred returns,
// unknown / never when nothing reads them.)
export type DefineStagesPresent<TKeys, TBefore, TLoad, TAmb> =
  ('loadResources' extends TKeys
    ? {}
    : unknown extends TLoad
      ? {}
      : [TBefore] extends [SpreadContrib<Awaited<TLoad>>]
        ? {}
        : {
            loadResources: HipMissingStage<`hipthrusts: a stage reads ctx.${Str<
              NotHeld<TBefore, SpreadContrib<Awaited<TLoad>>>
            >}, but no stage provides it with that type (the config has no loadResources)`>;
          }) &
    ('extractAmbient' extends TKeys
      ? {}
      : [TAmb] extends [never]
        ? {}
        : [{}] extends [TAmb]
          ? {}
          : {
              extractAmbient: HipMissingStage<'hipthrusts: a stage reads ctx.ambient, but the config has no extractAmbient, so it is {}'>;
            });
// (the keys of C that B lacks, or has with a type not assignable to C's)
type NotHeld<B, C> = C extends unknown
  ? {
      [K in keyof C]: K extends keyof B
        ? [B[K]] extends [C[K]]
          ? never
          : K
        : K;
    }[keyof C]
  : never;
// (the type a missing stage is required as: its sentence says why)
export interface HipMissingStage<M extends string> {
  __hipMissingStage: M;
}

// Validates the handler, composes the framework baseline extractInputs with the
// handler's optional extractInputs, then fills optional stages with defaults.
// Call once per handler (at factory/import time), not per request.
export function composeHttpHipthrustable<TRaw>(
  handlingStrategy: any,
  baselineExtractInputs: (raw: TRaw) => HttpRawInputs
) {
  assertHipthrustable(handlingStrategy);

  const handlerExtract = handlingStrategy.extractInputs;
  const composedExtractInputs = handlerExtract
    ? (raw: TRaw) => {
        const canonical = baselineExtractInputs(raw);
        const extracted = handlerExtract(canonical);
        // Checked here: spreading a Promise below would hide it from core.
        assertNotThenable(extracted, 'extractInputs');
        const additions = extracted || {};
        return { ...canonical, ...additions };
      }
    : baselineExtractInputs;

  return withDefaultImplementations({
    ...handlingStrategy,
    extractInputs: composedExtractInputs,
  } as any);
}

// Resolves a possibly-functional responseMeta against the final lifecycle context.
export function resolveResponseMeta(
  responseMeta: ResponseMeta | ((ctx: any) => ResponseMeta) | undefined,
  context: any
): ResponseMeta {
  return typeof responseMeta === 'function'
    ? responseMeta(context)
    : responseMeta || {};
}
