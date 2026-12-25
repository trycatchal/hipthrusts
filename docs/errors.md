# Errors & failure routing

*Part of the [HipThrusTS docs](./README.md) · [← back to the overview](../README.md)*

Flow control on the unhappy path is just as fixed as the happy path.
Throw a `HipError` from any stage and the adapter translates it to the
right transport response (HTTP status, or propagation for tRPC).
Anything *unexpected* thrown from a stage is routed by **which stage it
escaped from** — so a dropped DB connection can never masquerade as "not
found," and no stack trace ever leaks to the caller.

```mermaid
flowchart LR
    subgraph STAGES["Stage that threw"]
        direction TB
        S1["extractInputs / sanitizeInputs"]
        S2["preAuthorize / finalAuthorize<br/>returned false"]
        S3["any stage:<br/>threw a HipError deliberately"]
        S4["extractAmbient / preAuthorize / loadResources /<br/>finalAuthorize / execute / redactResponse:<br/>unknown throw (bug, outage)"]
    end

    subgraph OUT["What the client sees"]
        direction TB
        E422["HipBadInputs → 422<br/>(these stages exist to reject bad input;<br/>original error chained as cause)"]
        E403["HipForbidden → 403"]
        EMAP["That error's own status (and headers):<br/>HipNotFound → 404, HipConflict → 409,<br/>HipTooManyRequests → 429, your defineErrorKinds, …"]
        E500["HipInternal → 500<br/>one scrubbed message,<br/>cause chained for logging"]
    end

    S1 --> E422
    S2 --> E403
    S3 --> EMAP
    S4 --> E500
```


The lifecycle has a small, semantic error vocabulary. Throw one of these
from any stage and the adapter takes care of the HTTP details:

| Throw                | HTTP                  | Default message         | Meaning                                          |
|----------------------|-----------------------|-------------------------|--------------------------------------------------|
| `HipBadInputs()`     | 422                   | `Inputs not valid`      | Input validation failed.                         |
| `HipUnauthorized()`  | 401                   | `Unauthorized`          | No authenticated principal.                      |
| `HipForbidden()`     | 403                   | `Forbidden`             | Authenticated, but not permitted.                |
| `HipNotFound()`      | 404                   | `Resource not found`    | A required resource is missing.                  |
| `HipConflict()`      | 409                   | `Conflict`              | The request conflicts with current state.        |
| `HipTooManyRequests()` | 429                 | `Too many requests`     | A rate limit or quota was hit.                   |
| `HipInternal()`      | 500                   | `Internal server error` | Unexpected failure (default for anything else).  |
| `new HipRedirect(u)` | 302 (or the code you pass: 301, 303, 307, 308) | — | Control-flow signal; HTTP-style adapters honor.  |

The message is optional: constructed without one, each subclass uses its own
default (above), so the HTTP status and the message a client sees stay bound to
a single symbol. That means you can hand the **class** to something that decides
*whether* to deny — a reusable authorization gate, say — and let it do
`new DenialError()` at each denial, instead of sharing one prebuilt instance
across every request or wrapping the constructor in a factory:

```ts
function requireOwner(DenialError: new () => HipError = HipForbidden) {
  return {
    finalAuthorize: (ctx) => {
      if (ctx.principal.isOwner) return true;
      throw new DenialError(); // fresh error, own stack, every time
    },
  };
}

// 403 "Forbidden" by default; pass HipNotFound to answer a denial exactly as a
// missing row does (404 "Resource not found"), hiding whether the id exists.
requireOwner(HipNotFound);
```

## Your own error kinds

The built-in kinds (`HipErrorKind`) are a closed list, and their statuses
are fixed inside hipthrusts. A subclass of a built-in class answers with
that class's status. For a status the vocabulary doesn't name, declare your
own kinds **once**, with `defineErrorKinds`. It returns a `HipCustomError`
class typed to exactly those kinds, and an `isAppHipError` guard:

```ts
// lib/errors.ts, once
export const { HipCustomError, isAppHipError } = defineErrorKinds({
  paymentRequired: 402,
  locked: 423,
});

export class HipPaymentRequired extends HipCustomError<'paymentRequired'> {
  static readonly defaultMessage = 'Payment required';
  constructor(message?: string) {
    super('paymentRequired', message);
  }
}

// anywhere
throw new HipPaymentRequired();               // 402 { "error": "Payment required" }
throw new HipCustomError('locked', 'Locked'); // 423, inline works too

export type AppErrorKind =
  | HipErrorKind
  | InstanceType<typeof HipCustomError>['kind'];
```

`HipCustomError` takes `(kind, message?, detail?, options?)`; everything
else about it (`detail`, `expose`, `cause`, `headers`) works as for the
built-ins. Each error carries its HTTP status as `error.status`, so every
HTTP adapter (Express, Hono, Fastify, Next.js), through a factory or a
plain call, maps it the same way, with no adapter configuration.

The types catch the usual mistakes:

- a misspelled kind when throwing (`new HipCustomError('paymentRequird')`),
- a subclass of an undeclared kind (`HipCustomError<'lockd'>`),
- an exhaustive `switch` over `AppErrorKind` that misses a declared kind,
- redeclaring a built-in kind (`defineErrorKinds({ notFound: 410 })`).

At runtime, `defineErrorKinds` throws when your module loads: a
`RangeError` for a status that isn't an integer in 400–599, a `TypeError`
for a built-in kind. Past the types (a cast, JavaScript), building a
`HipCustomError` with an undeclared kind throws a `TypeError` where it is
thrown. A `HipError` whose kind has no status at all (a hand-rolled
subclass, say) answers `500 { "error": "Internal server error" }`, and
`onError` receives a `HipInternal` whose `detail.reason` names the kind and
whose `cause` is the original error.

**Narrowing.** `isHipError` matches every `HipError`, so it narrows `kind`
only to `string`. To switch exhaustively:

- `isBuiltInHipError(error)` narrows to the built-in kinds;
- `isAppHipError(error)` narrows to the built-in kinds plus yours;
- `error instanceof HipCustomError` narrows to yours.

Each checks the kind at runtime, so the `never` branch of a switch really
is unreachable. The `HipCustomError` exported from `hipthrusts/errors` is
the abstract base of every registry's class, for `instanceof` checks
across registries.

The tRPC adapter lets a `HipCustomError` propagate unchanged with its
`kind` and `status`; map it in your `errorFormatter`.

> **Exhaustive switches:** `'tooManyRequests'` joined `HipErrorKind` in
> 1.4. A `switch (error.kind)` that ends in a `never` check needs a case
> for it.

## Error response headers

An error can carry HTTP response headers — `WWW-Authenticate` on a 401,
`Retry-After` on a 429 or 503 — through the `headers` option:

```ts
throw new HipUnauthorized('Sign in', undefined, {
  headers: { 'WWW-Authenticate': 'Bearer realm="api"' },
});
```

Where a subclass has a typed option, use that instead of a raw header
string. `HipTooManyRequests` takes `retryAfterSeconds` and sends
`Retry-After` in whole seconds, rounded up and never below 1 (a value that
isn't a finite number, such as `NaN`, sends no `Retry-After`; the response
is still a 429). Set `Retry-After` through this option, not through
`headers`:

```ts
// A rate-limit gate as a loadResources fragment, after sanitizeInputs:
const RateLimited = LoadResources(async (ctx: { inputs: { email: string } }) => {
  const verdict = await limiter.check(ctx.inputs.email);
  if (!verdict.allowed) {
    throw new HipTooManyRequests('Too many attempts', undefined, {
      retryAfterSeconds: verdict.resetInSeconds,
    });
  }
  return {};
});
// -> 429 Retry-After: 120 { "error": "Too many attempts" }
```

The rules:

- **`Content-Type` and `Set-Cookie` are refused** (any case): building
  the error throws a `TypeError`. The body is always JSON, so the adapter
  owns `Content-Type`. `Set-Cookie` is refused because some error
  responses (a 404, say) are cacheable by default, and a shared cache that
  stored one would hand its cookie to other clients.
- **No headers on a 500.** `HipInternal`, and any error that maps to 500,
  never sends its headers, just as it never sends `detail`.
- **Success `responseMeta` is not applied to errors.** An error response
  carries only the error's own headers.
- **Invalid headers make the response a generic 500.** Before setting
  anything, the adapters check every header name (an RFC 9110 token) and
  value (only HTAB, U+0020–U+007E and U+0080–U+00FF: no CR, LF, other
  C0 control character or DEL). An error with an invalid
  one answers `500` `{ "error": "Internal server error" }` with none of its
  headers, and `onError` receives a `HipInternal` whose `cause` is the
  original error and whose `detail.reason` names the problem. The same
  check applies to `responseMeta` headers on a success. A `HipRedirect`
  has its own rules: see [Redirects](./adapters.md#redirects).
- The headers are frozen on the instance (`error.headers`).
  `HipTooManyRequests` also exposes the rounded `error.retryAfterSeconds`
  for transports without headers.

`hipErrorToHeaders(error)` from `hipthrusts/errors` applies those rules
and returns exactly the headers the adapters send. Use it next to
`hipErrorToStatus` / `hipErrorToBody` in your own express error middleware
under `delegateErrors`, or in a custom adapter.

Every HTTP adapter (**Express / Hono / Fastify / Next.js**) responds
directly with the mapped status and a JSON body. If you'd rather have
your own express error middleware handle errors, pass
`{ delegateErrors: true }` to `toExpressHandler` — every error (the
`HipError` itself, or the raw unknown exception) is forwarded to
`next()`, and `hipErrorToStatus` / `hipErrorToBody` /
`hipErrorToHeaders` from `hipthrusts/errors` do the translation in your
middleware. The **tRPC** adapter lets `HipError` propagate with its
`.kind` (and `.status`, `.headers`); map it in your `errorFormatter` if
you want specific `TRPCError` codes.

## What the error body contains

The HTTP error body is `{ error, issues?, detail? }`:

- `error` — the message, always.
- `issues` — when the error's `detail` is a `ZodError` (as thrown by the
  zod helpers), it is projected to `[{ path, message }]` so forms can
  render per-field errors. Paths and messages only — received input
  values never reach the wire.
- `detail` — arbitrary structured payload, included **only** when the
  error was constructed with the explicit opt-in:

  ```ts
  throw new HipConflict('blocked by open items', { blockedBy }, { expose: true });
  // -> 409 { "error": "blocked by open items", "detail": { "blockedBy": [...] } }
  ```

`HipInternal` never exposes `issues` or `detail`, opt-in or not.

## Unexpected errors

Anything thrown that *isn't* a `HipError` is scrubbed and routed by
stage. The input stages (`extractInputs` / `sanitizeInputs`) map unknown
throws to `422` (they exist to reject bad input — a raw `schema.parse()`
works fine there). Every other stage — `extractAmbient`, `preAuthorize`,
`loadResources`, `finalAuthorize`, `execute` — maps them to a `500` with
the body `{ "error": "Internal server error" }`, because an unexpected
throw there is an app bug or infra failure, not a client-attributable
outcome. In particular `extractAmbient` runs *before* any input is
validated and merely lifts trusted ambient (auth principal, request id,
locale) off the raw request, so a crash there says nothing about the
caller's input and is deliberately **not** a `422` (nor a default `401` —
an outage in ambient extraction must not masquerade as an auth failure).
The original error is chained as `Error.cause` on the `HipError`, so the
adapters' `onError` hook (see
[Adapter options](./adapters.md#adapter-options)) can log the real
failure.

Errors that happen **after the response was sent** can't change it, but
they still reach `onError`, tagged with `info.phase`: `'defer'` (a
[`ctx.defer`](./lifecycle.md#post-response-work-ctxdefer) task threw or
rejected), `'afterResponse'`, or `'finally'`. Request-lifecycle errors —
the ones that become an error response — carry no phase.

A *deliberate* status from `extractAmbient` stays fully expressible: throw
a `HipError` (e.g. `HipUnauthorized`) and it passes through unwrapped —
this is what powers the auth-before-validation gate below.

> **403 vs 404:** `finalAuthorize` returning `false` is always a `403`.
> If "the resource doesn't exist" should read as `404`, throw
> `HipNotFound` from `loadResources` (the mongoose helper
> `findByIdRequired` does exactly this). A `loadResources` that merely
> returns nothing is NOT a 404 by itself.

## Rejecting a caller before validating their inputs (the auth gate)

The default lifecycle validates first: `extractInputs` / `sanitizeInputs`
run before `preAuthorize`, so an unauthenticated caller who also sends a
malformed payload sees the `422` before the `401`. That ordering is the
right default — many teams want it — but it is not universal. The other
camp of the perennial 422-vs-401 debate wants authentication checked
*first*, so an anonymous caller is turned away without their inputs ever
being examined.

You don't need a framework flag or a lifecycle reorder to get it. Because
`extractAmbient` is the **first** stage and a thrown `HipError` passes
through every stage unwrapped, a tiny `extractAmbient` fragment that
*rejects* (rather than merely lifting) turns the endpoint into
auth-first — and, composed with `HTPipe`, opts in per endpoint:

```ts
import { HTPipe, ExtractAmbient, PreAuthorize } from 'hipthrusts';
import { HipUnauthorized } from 'hipthrusts/errors';

// A gate: extractAmbient runs before any input stage, so throwing here
// makes the 401 precede any 422. HipUnauthorized passes through unwrapped.
const RequireAuthenticated = ExtractAmbient(
  (raw: { principal: Principal | null }) => {
    if (!raw.principal) throw new HipUnauthorized('Please sign in');
    return { principal: raw.principal }; // narrowed: non-null downstream
  },
);

// A trivial preAuthorize lift keeps the contributed principal visible to
// later stages exactly as the validate-first `Authed` pipeline does.
const CarryPrincipal = PreAuthorize(
  (ctx: { ambient: { principal: Principal } }) => ({
    principal: ctx.ambient.principal,
  }),
);

// Auth-first: 401 before 422. Compare with the validate-first `Authed`
// pipeline in docs/composition.md, which lifts a maybe-null principal and
// denies in preAuthorize (so input validation runs first). Same
// primitives — the only difference is WHERE the rejection lives.
export const AuthedFirst = HTPipe(RequireAuthenticated, CarryPrincipal);
```

Both orderings fall out of the same primitives: keep the rejection in
`preAuthorize` for validate-first, move it up into `extractAmbient` for
auth-first. Neither camp needs a framework change.

What the gate does **not** preempt: the HTTP adapters read and JSON-parse
the request body, and run `gatherContext`, *before* the lifecycle starts.
So a malformed JSON body can still produce a `422` (or a `gatherContext`
failure its own error) ahead of the gate's `401`; the gate governs stage
ordering, not the transport-level parse that precedes every stage.

