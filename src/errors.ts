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

// The HTTP status of each built-in kind.
export const HIP_ERROR_STATUS: Readonly<Record<HipErrorKind, number>> =
  Object.freeze({
    badInputs: 422,
    unauthorized: 401,
    forbidden: 403,
    notFound: 404,
    conflict: 409,
    tooManyRequests: 429,
    internal: 500,
  });

// Headers an error can't carry. The body is always JSON, so Content-Type
// belongs to the adapter. Set-Cookie is refused because some error responses
// (a 404, say) are cacheable by default, and a shared cache that stores one
// would hand its cookie to other clients.
const RESERVED_ERROR_HEADERS = ['content-type', 'set-cookie'];

export interface HipErrorOptions {
  // Chains the underlying failure for logging/debugging (standard Error.cause).
  // Never serialized to clients.
  cause?: unknown;
  // Opt-in to serializing `detail` in HTTP error bodies (see hipErrorToBody).
  // Off by default so unexpected internals stay scrubbed; set it when app code
  // deliberately throws a structured payload the client should render.
  expose?: boolean;
  // Extra HTTP response headers (`WWW-Authenticate`, ...). Content-Type and
  // Set-Cookie throw a TypeError at construction. See hipErrorToHeaders for
  // when the adapters send them.
  headers?: Record<string, string>;
}

// `TKind` defaults to the built-in kinds; a HipCustomError (see
// defineErrorKinds) uses an app-declared kind.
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
  // Frozen copy of HipErrorOptions.headers.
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
    if (options?.headers !== undefined) {
      for (const name of Object.keys(options.headers)) {
        if (RESERVED_ERROR_HEADERS.includes(name.toLowerCase())) {
          throw new TypeError(
            `HipError headers: "${name}" can't be set on an error response`
          );
        }
      }
      this.headers = Object.freeze({ ...options.headers });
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
  // Sent as `Retry-After`: rounded up to whole seconds, at least 1. Not a
  // finite number (NaN, say) → no Retry-After.
  retryAfterSeconds?: number;
}

// The caller sent too many requests (a rate limit or quota was hit).
export class HipTooManyRequests extends HipError {
  public readonly kind = 'tooManyRequests';
  public static readonly defaultMessage = 'Too many requests';
  // The value sent as Retry-After, for transports without headers (tRPC).
  public readonly retryAfterSeconds?: number;
  constructor(
    message?: string,
    detail?: unknown,
    options?: HipTooManyRequestsOptions
  ) {
    const seconds = options?.retryAfterSeconds;
    const retryAfterSeconds = Number.isFinite(seconds)
      ? Math.max(1, Math.ceil(seconds!))
      : undefined;
    super(
      message,
      detail,
      retryAfterSeconds === undefined
        ? options
        : {
            ...options,
            headers: {
              ...options?.headers,
              'Retry-After': String(retryAfterSeconds),
            },
          }
    );
    this.retryAfterSeconds = retryAfterSeconds;
  }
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

// Any HipError, app-declared kinds included, so `kind` is only a string
// here. To switch exhaustively, narrow with isBuiltInHipError, or with the
// `isAppHipError` that defineErrorKinds returns, for your own kinds too.
export function isHipError(thing: unknown): thing is HipError<string> {
  return thing instanceof HipError;
}

// A HipError whose kind is a built-in one, checked at runtime, so an
// exhaustive `switch (error.kind)` over HipErrorKind is sound.
export function isBuiltInHipError(thing: unknown): thing is HipError {
  return (
    thing instanceof HipError && Object.hasOwn(HIP_ERROR_STATUS, thing.kind)
  );
}

// App-declared error kinds, `{ [kind]: status }`, for defineErrorKinds.
// Redeclaring a built-in kind is a type error.
export type HipErrorKinds = { readonly [kind: string]: number } & {
  readonly [K in HipErrorKind]?: never;
};

// Checks defineErrorKinds' map and returns a frozen copy. Throws a TypeError
// for a built-in kind and a RangeError for a status that isn't an integer in
// 400-599.
function validateErrorKinds(
  errorKinds: Readonly<Record<string, number>>
): Readonly<Record<string, number>> {
  const copy: Record<string, number> = Object.create(null);
  for (const [kind, status] of Object.entries(errorKinds)) {
    if (Object.hasOwn(HIP_ERROR_STATUS, kind)) {
      throw new TypeError(
        `defineErrorKinds: "${kind}" is a built-in HipError kind and can't be redeclared`
      );
    }
    if (!Number.isInteger(status) || status < 400 || status > 599) {
      throw new RangeError(
        `defineErrorKinds: the status of "${kind}" must be an integer from 400 to 599, got ${String(status)}`
      );
    }
    copy[kind] = status;
  }
  return Object.freeze(copy);
}

// A HipError with an app-declared kind. It carries its own HTTP `status`, so
// every HTTP adapter maps it the same way, with no adapter configuration.
// Get a concrete class from defineErrorKinds, which types `kind` to exactly
// the declared kinds; this abstract base is for `instanceof` checks across
// registries.
export abstract class HipCustomError<
  K extends string = string,
> extends HipError<K> {
  // The kinds and statuses of this class's registry, set by defineErrorKinds.
  public static readonly errorKinds: Readonly<Record<string, number>> =
    Object.freeze({});
  public readonly kind: K;
  // The HTTP status declared for `kind`.
  public readonly status: number;
  constructor(
    kind: K,
    message?: string,
    detail?: unknown,
    options?: HipErrorOptions
  ) {
    const { errorKinds } = new.target as unknown as typeof HipCustomError;
    // Past the types (a cast, JavaScript), an undeclared kind fails here,
    // where it was thrown, instead of as an unexplained 500.
    if (!Object.hasOwn(errorKinds, kind)) {
      throw new TypeError(
        `HipCustomError: "${String(kind)}" is not declared in this class's defineErrorKinds`
      );
    }
    super(message, detail, options);
    this.kind = kind;
    this.status = errorKinds[kind];
  }
}

// The type of defineErrorKinds' `HipCustomError`: a concrete class whose
// `kind` is one of the declared kinds. Throw it inline or subclass it:
//   new HipCustomError('locked', 'Locked');
//   class HipPaymentRequired extends HipCustomError<'paymentRequired'> {}
export interface HipCustomErrorClass<TKind extends string> {
  new <K extends TKind = TKind>(
    kind: K,
    message?: string,
    detail?: unknown,
    options?: HipErrorOptions
  ): HipCustomError<K>;
  readonly prototype: HipCustomError<TKind>;
  readonly defaultMessage: string | undefined;
  readonly errorKinds: Readonly<Record<TKind, number>>;
}

// What defineErrorKinds returns.
export interface HipErrorKindRegistry<TKind extends string> {
  readonly HipCustomError: HipCustomErrorClass<TKind>;
  // A HipError whose kind is built in or one of this registry's, checked at
  // runtime, so an exhaustive `switch (error.kind)` over both is sound.
  readonly isAppHipError: (
    thing: unknown
  ) => thing is HipError | HipCustomError<TKind>;
}

// Declares an app's own error kinds and their HTTP statuses, once:
//   export const { HipCustomError, isAppHipError } = defineErrorKinds({
//     paymentRequired: 402,
//     locked: 423,
//   });
// Throws a RangeError for a status outside 400-599 and a TypeError for a
// built-in kind, so mistakes fail when the module loads.
export function defineErrorKinds<const TKinds extends HipErrorKinds>(
  errorKinds: TKinds
): HipErrorKindRegistry<keyof TKinds & string> {
  const kinds = validateErrorKinds(errorKinds);
  class RegisteredHipCustomError<K extends string> extends HipCustomError<K> {
    public static readonly errorKinds = kinds;
  }
  Object.defineProperty(RegisteredHipCustomError, 'name', {
    value: 'HipCustomError',
  });
  return Object.freeze({
    HipCustomError: RegisteredHipCustomError as unknown as HipCustomErrorClass<
      keyof TKinds & string
    >,
    isAppHipError: (
      thing: unknown
    ): thing is HipError | HipCustomError<keyof TKinds & string> =>
      isBuiltInHipError(thing) || thing instanceof RegisteredHipCustomError,
  });
}

// The HTTP status for an error: a built-in kind's from HIP_ERROR_STATUS, a
// HipCustomError's own `status`, anything else 500.
export function hipErrorToStatus(error: HipError<string>): number {
  const { kind } = error;
  if (Object.hasOwn(HIP_ERROR_STATUS, kind)) {
    return HIP_ERROR_STATUS[kind as HipErrorKind];
  }
  return error instanceof HipCustomError ? error.status : 500;
}

// The headers an HTTP adapter sends with an error: the error's own (never
// Content-Type or Set-Cookie, which the constructor refuses), and none at
// all on a 500.
export function hipErrorToHeaders(
  error: HipError<string>
): Record<string, string> {
  if (hipErrorToStatus(error) === 500) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(error.headers || {}).filter(
      ([name]) => !RESERVED_ERROR_HEADERS.includes(name.toLowerCase())
    )
  );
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

// The statuses a HipRedirect can answer with: the redirects that send the
// client on to the Location. (300 Multiple Choices, 304 Not Modified and the
// obsolete 305 / 306 don't.)
export type HipRedirectCode = 301 | 302 | 303 | 307 | 308;

const REDIRECT_CODES: readonly unknown[] = [301, 302, 303, 307, 308];

// Control-flow signal, not an error: instructs HTTP-style adapters to issue a
// redirect. Non-HTTP adapters treat it as an internal error. Throws a
// RangeError for a code that isn't a HipRedirectCode (reachable only past the
// types).
export class HipRedirect {
  constructor(
    public readonly redirectUrl: string,
    public readonly redirectCode: HipRedirectCode = 302
  ) {
    if (!REDIRECT_CODES.includes(redirectCode)) {
      throw new RangeError(
        `HipRedirect redirectCode must be 301, 302, 303, 307 or 308, not ${
          typeof redirectCode === 'number' ? redirectCode : typeof redirectCode
        }`
      );
    }
  }
}
