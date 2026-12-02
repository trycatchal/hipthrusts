// Transport-agnostic error hierarchy.
//
// The core lifecycle throws these semantic errors; each adapter translates
// them to its transport's shape (an HTTP status + JSON body, or propagation
// for tRPC). This keeps HTTP/library specifics out of core.

export type HipErrorKind =
  | 'badInputs'
  | 'unauthorized'
  | 'forbidden'
  | 'notFound'
  | 'conflict'
  | 'tooManyRequests'
  | 'internal';

// The HTTP status of every built-in kind. Closed, like HipErrorKind, and
// typed as a full Record so a new kind can't be missed. An app's own
// `class X extends HipError { kind = 'notFound' }` answers 404 through it.
const BUILT_IN_STATUS: Readonly<Record<HipErrorKind, number>> = {
  badInputs: 422,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  conflict: 409,
  tooManyRequests: 429,
  internal: 500,
};

// App-declared error kinds, `{ [kind]: status }`, given to an HTTP adapter
// factory as `errorKinds`. Every status is an integer in 400-599, and a
// built-in kind can't be redeclared (that is a type error here, and a
// TypeError at runtime).
export type HipErrorKinds = { readonly [kind: string]: number } & {
  readonly [K in HipErrorKind]?: never;
};

function hasOwn(object: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function isValidErrorStatus(status: unknown): status is number {
  return (
    typeof status === 'number' &&
    Number.isInteger(status) &&
    status >= 400 &&
    status <= 599
  );
}

// Checks an `errorKinds` map once, when an adapter or factory is created (so
// a mistake fails at startup), and returns a frozen null-prototype copy. A
// status that isn't an integer in 400-599 throws a RangeError; a built-in
// kind name throws a TypeError.
export function validateErrorKinds(
  errorKinds: Readonly<Record<string, number>> | undefined
): Readonly<Record<string, number>> {
  const copy: Record<string, number> = Object.create(null);
  for (const [kind, status] of Object.entries(errorKinds || {})) {
    if (hasOwn(BUILT_IN_STATUS, kind)) {
      throw new TypeError(
        `errorKinds: "${kind}" is a built-in HipError kind and can't be redeclared`
      );
    }
    if (!isValidErrorStatus(status)) {
      throw new RangeError(
        `errorKinds: the status of "${kind}" must be an integer HTTP error status (400-599), got ${String(status)}`
      );
    }
    copy[kind] = status;
  }
  return Object.freeze(copy);
}

// Headers an error may never set. The adapters own `Content-Type` (an error
// body is always JSON), and an error response must not set cookies.
const RESERVED_ERROR_HEADERS = ['content-type', 'set-cookie'];

// RFC 9110 field-name (token) and a field value free of CR / LF / NUL, so an
// error's headers can't split or inject a response header.
const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_VALUE_FORBIDDEN = /[\r\n\0]/;

export interface HipErrorOptions {
  // Chains the underlying failure for logging/debugging (standard Error.cause).
  // Never serialized to clients.
  cause?: unknown;
  // Opt-in to serializing `detail` in HTTP error bodies (see hipErrorToBody).
  // Off by default so unexpected internals stay scrubbed; set it when app code
  // deliberately throws a structured payload the client should render.
  expose?: boolean;
  // Extra HTTP response headers for this error (`WWW-Authenticate` on a 401,
  // `Retry-After` on a 429 or 503, ...). The HTTP adapters set them on the
  // error response; other transports ignore them. `Content-Type` and
  // `Set-Cookie` are reserved and rejected here, and an error that maps to
  // 500 (`HipInternal`) never sends any. Prefer a subclass's typed option
  // (e.g. `HipTooManyRequests`'s `retryAfterSeconds`) where one exists.
  headers?: Record<string, string>;
}

function validatedHeaders(
  headers: Record<string, string> | undefined,
  className: string
): Readonly<Record<string, string>> | undefined {
  if (headers === undefined) {
    return undefined;
  }
  const copy: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (!HEADER_NAME.test(name)) {
      throw new TypeError(
        `${className}: invalid header name ${JSON.stringify(name)}`
      );
    }
    if (RESERVED_ERROR_HEADERS.includes(name.toLowerCase())) {
      throw new TypeError(
        `${className}: the ${name} header is reserved and can't be set on an error`
      );
    }
    if (typeof value !== 'string' || HEADER_VALUE_FORBIDDEN.test(value)) {
      throw new TypeError(`${className}: invalid value for header ${name}`);
    }
    copy[name] = value;
  }
  return Object.freeze(copy);
}

// `TKind` defaults to the built-in kinds; only an adapter factory's
// HipCustomError (see `errorKinds`) widens it to an app-declared kind.
export abstract class HipError<
  TKind extends string = HipErrorKind,
> extends Error {
  public abstract readonly kind: TKind;
  // Message used when constructed without one. Every concrete subclass below
  // sets its own, so a caller can pass the CLASS itself where an error is
  // wanted and build a fresh, fully-formed instance at each throw site --
  // status and wire message stay coupled to one symbol, and each throw keeps
  // its own stack. Left undefined here so a subclass that declares none
  // behaves as before (empty message).
  public static readonly defaultMessage: string | undefined = undefined;
  public readonly exposeDetail: boolean;
  // Extra response headers (see HipErrorOptions.headers). Frozen.
  public readonly headers?: Readonly<Record<string, string>>;
  constructor(
    message?: string,
    public readonly detail?: unknown,
    options?: HipErrorOptions
  ) {
    super(
      // `??`, not `||`: an explicitly-passed empty message stays empty.
      message ?? new.target.defaultMessage,
      options?.cause !== undefined ? { cause: options.cause } : undefined
    );
    this.exposeDetail = options?.expose === true;
    const headers = validatedHeaders(options?.headers, new.target.name);
    if (headers !== undefined) {
      this.headers = headers;
    }
    // Maintain a correct prototype chain when extending a built-in under
    // ES5-targeted transpilation, and give each subclass a useful `name`.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = new.target.name;
  }
}

// Input sanitization / validation failed (untrusted input rejected).
export class HipBadInputs extends HipError {
  public readonly kind = 'badInputs';
  public static readonly defaultMessage = 'Inputs not valid';
}

// No authenticated principal where one is required.
export class HipUnauthorized extends HipError {
  public readonly kind = 'unauthorized';
  public static readonly defaultMessage = 'Unauthorized';
}

// Authenticated, but not permitted (pre- or final-authorization failed).
export class HipForbidden extends HipError {
  public readonly kind = 'forbidden';
  public static readonly defaultMessage = 'Forbidden';
}

// A required resource could not be found.
export class HipNotFound extends HipError {
  public readonly kind = 'notFound';
  public static readonly defaultMessage = 'Resource not found';
}

// The request conflicts with current state.
export class HipConflict extends HipError {
  public readonly kind = 'conflict';
  public static readonly defaultMessage = 'Conflict';
}

export interface HipTooManyRequestsOptions extends HipErrorOptions {
  // When to try again, in seconds. Sent as `Retry-After`, rounded up to whole
  // seconds and never below 1 (a limiter reporting a 0 or sub-second reset
  // still tells the client to wait). Must be a finite number. Wins over a
  // `Retry-After` passed in `headers`.
  retryAfterSeconds?: number;
}

// The caller sent too many requests (a rate limit or quota was hit).
export class HipTooManyRequests extends HipError {
  public readonly kind = 'tooManyRequests';
  public static readonly defaultMessage = 'Too many requests';
  // The normalized value sent as Retry-After (whole seconds, >= 1), for
  // transports that don't send headers (e.g. a tRPC errorFormatter).
  public readonly retryAfterSeconds?: number;
  constructor(
    message?: string,
    detail?: unknown,
    options?: HipTooManyRequestsOptions
  ) {
    const retryAfterSeconds = normalizeRetryAfter(options?.retryAfterSeconds);
    super(
      message,
      detail,
      retryAfterSeconds === undefined
        ? options
        : {
            ...options,
            headers: {
              ...withoutHeader(options?.headers, 'retry-after'),
              'Retry-After': String(retryAfterSeconds),
            },
          }
    );
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function normalizeRetryAfter(seconds: number | undefined): number | undefined {
  if (seconds === undefined) {
    return undefined;
  }
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) {
    throw new RangeError(
      `HipTooManyRequests: retryAfterSeconds must be a finite number, got ${String(seconds)}`
    );
  }
  return Math.max(1, Math.ceil(seconds));
}

function withoutHeader(
  headers: Record<string, string> | undefined,
  lowerName: string
): Record<string, string> {
  const rest: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers || {})) {
    if (name.toLowerCase() !== lowerName) {
      rest[name] = value;
    }
  }
  return rest;
}

// One scrub message for every unexpected (non-HipError) failure, shared with
// the lifecycle and the adapters' outer catch so clients see a single
// vocabulary. Re-exported from `./core.js` for backward compatibility.
export const INTERNAL_ERROR_MESSAGE = 'Internal server error';

// Unexpected failure; details should not leak to the caller.
export class HipInternal extends HipError {
  public readonly kind = 'internal';
  public static readonly defaultMessage = INTERNAL_ERROR_MESSAGE;
}

// Narrows to the built-in kinds. An adapter factory's HipCustomError is a
// HipError too; check `instanceof HipCustomError` first to narrow its kind.
export function isHipError(thing: unknown): thing is HipError {
  return thing instanceof HipError;
}

// Is the error's kind one the adapter can answer: a built-in kind, or one
// declared in `errorKinds`?
export function hipErrorKindIsKnown(
  error: HipError<string>,
  errorKinds?: Readonly<Record<string, number>>
): boolean {
  return (
    hasOwn(BUILT_IN_STATUS, error.kind) ||
    (!!errorKinds &&
      hasOwn(errorKinds, error.kind) &&
      isValidErrorStatus(errorKinds[error.kind]))
  );
}

// Maps a transport-agnostic HipError to an HTTP status code. Used by every
// adapter that responds with a raw status + JSON body (Express, Hono,
// Fastify, Next.js). Built-in kinds map to their fixed status; an
// app-declared kind maps through the adapter's `errorKinds`; an unknown kind
// is a 500.
export function hipErrorToStatus(
  error: HipError<string>,
  errorKinds?: Readonly<Record<string, number>>
): number {
  if (hasOwn(BUILT_IN_STATUS, error.kind)) {
    return BUILT_IN_STATUS[error.kind as HipErrorKind];
  }
  if (hipErrorKindIsKnown(error, errorKinds)) {
    return errorKinds![error.kind];
  }
  return 500;
}

// The headers an HTTP adapter sets on a HipError response. Re-filters what
// the constructor already checked (a subclass may override `headers`):
// `Content-Type` and `Set-Cookie` are dropped, and an internal error or one
// that maps to 500 sends none. The handler's success `responseMeta` headers
// are never part of an error response.
export function hipErrorToHeaders(
  error: HipError<string>,
  errorKinds?: Readonly<Record<string, number>>
): Record<string, string> {
  const out: Record<string, string> = {};
  if (
    error.kind === 'internal' ||
    hipErrorToStatus(error, errorKinds) === 500
  ) {
    return out;
  }
  for (const [name, value] of Object.entries(error.headers || {})) {
    if (
      typeof value === 'string' &&
      HEADER_NAME.test(name) &&
      !HEADER_VALUE_FORBIDDEN.test(value) &&
      !RESERVED_ERROR_HEADERS.includes(name.toLowerCase())
    ) {
      out[name] = value;
    }
  }
  return out;
}

// Wire shape for HipError responses across the HTTP adapters.
export interface HipErrorBody {
  error: string;
  // Present when `detail` is a ZodError(-like): paths + messages ONLY, never
  // the received input values (those can contain secrets).
  issues?: { path: (string | number)[]; message: string }[];
  // Present only when the error was constructed with `{ expose: true }`.
  detail?: unknown;
}

// Duck-typed so this works with any zod version (and zod-compatible
// validators) without importing zod into core.
function isZodErrorLike(
  detail: unknown
): detail is { issues: { path?: unknown; message?: unknown }[] } {
  return (
    typeof detail === 'object' &&
    detail !== null &&
    Array.isArray((detail as { issues?: unknown }).issues)
  );
}

// Projects a HipError to the JSON body adapters put on the wire. `detail` is
// NEVER dumped verbatim: a ZodError is reduced to paths + messages, anything
// else requires the explicit `{ expose: true }` opt-in at construction time,
// and HipInternal exposes nothing beyond its message.
export function hipErrorToBody(error: HipError<string>): HipErrorBody {
  const body: HipErrorBody = { error: error.message };
  if (error.kind === 'internal' || error.detail === undefined) {
    return body;
  }
  if (isZodErrorLike(error.detail)) {
    body.issues = error.detail.issues.map((issue) => ({
      path: Array.isArray(issue.path)
        ? issue.path.filter(
            (segment): segment is string | number =>
              typeof segment === 'string' || typeof segment === 'number'
          )
        : [],
      message: typeof issue.message === 'string' ? issue.message : '',
    }));
    return body;
  }
  if (error.exposeDetail) {
    body.detail = error.detail;
  }
  return body;
}

// Control-flow signal, not an error: instructs HTTP-style adapters to issue a
// redirect. Non-HTTP adapters treat it as an internal error.
export class HipRedirect {
  constructor(
    public readonly redirectUrl: string,
    public readonly redirectCode = 302
  ) {}
}
