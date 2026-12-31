# Adapters

*Part of the [HipThrusTS docs](./README.md) · [← back to the overview](../README.md)*

The middle is framework-free; only the edges know what framework you're
on. **Endpoint adapters** (~100 lines each) canonicalize the raw request
on the way in and translate the outcome on the way out. **Stage
factories** — Zod for validating inputs and redacting responses against
schemas, Mongoose for loading, role/assignee helpers for authorization —
emit fragments for one specific stage. The same handler object runs
unchanged under any of them.

![Endpoint adapters wrap the handler's edges; stage factories plug fragments into single stages](./img/adapters.svg)

## HTTP response metadata

HTTP-style adapters (Express, Hono, Fastify, Next.js) accept an optional
`responseMeta` field on the handler config. Use it for non-200 statuses
or response headers without leaving the declarative shape:

```ts
import { HTPipeWithInfer } from 'hipthrusts';
import { toExpressHandler } from 'hipthrusts/express';

toExpressHandler(HTPipeWithInfer({
  sanitizeInputs:  (i: { body: { name: string } }) => i,
  preAuthorize:    () => true,
  finalAuthorize:  () => true,
  execute:         (ctx) => ThingModel.create(ctx.inputs.body),
  redactResponse:  (t) => ({ id: t.id, name: t.name }),
  responseMeta:    (ctx) => ({
    status: 201,
    headers: { Location: `/things/${ctx.response.id}` },
  }),
}));
```

(These examples build the handler with `HTPipeWithInfer`, which types
each stage's `ctx` from the stages before it. An adapter takes only a
pipe: an object written by hand is refused, see below.)

An adapter checks the stages against each other, but it takes the
parameter types of `extractAmbient` (the raw request) and `extractInputs`
(the canonical inputs) as written: they assert what the adapter passes,
as `(raw: { req: { user?: User } })` reads what auth middleware attached.
Nothing checks them against the adapter's actual shape, so a mistyped
one fails at run time (`extractInputs` gets no `ambient` key, for one).
Annotate them with the adapter's exported types (for Express,
`ExpressRaw` and `ExpressRawInputs`) to have them checked, or use the
adapter's `define*Handler` helper, which types them.

An adapter takes a pipe: an `HTPipe`, `HTPipeWithInfer` or `finishPipe`
result, or a `define*Handler` / `defineTrpcProcedure` result. An object
written by hand (a literal, a declared config) is a type error, `pass a
pipe to the adapter, not an object: …`: wrap it in the adapter's
`define*Handler({ … })` (or in `HTPipe(config)` if its stages are
annotated). So is a pipe whose stages a spread, `Object.assign` or
destructuring changed (`a pipe whose execute was replaced by a spread or
Object.assign is no longer checked as a pipe: …`). An `HTPipeWithInfer` argument adds its
stages to the pipe's rather than replacing them (`HTPipeWithInfer(pipe,
{ execute })` runs both `execute` stages, and a second authorizer must
pass as well as the first), so to replace a stage, leave it out first:

```ts
import { HipNotFound, HTPipeWithInfer } from 'hipthrusts';
import { toExpressHandler } from 'hipthrusts/express';

const ThingPipe = HTPipeWithInfer({
  sanitizeInputs: (i: { params: { id: string } }) => ({ id: i.params.id }),
  preAuthorize:   () => true,
  loadResources:  async (ctx) => ({
    thing: await ThingModel.findById(ctx.inputs.id).exec(),
  }),
  finalAuthorize: (ctx) => ctx.thing !== null,
  execute:        (ctx) => ctx.thing!,
  redactResponse: (t) => ({ id: t.id, name: t.name }),
});

// the same endpoint, with its execute replaced (not added to)
// (orFail: the thing deleted since loadResources is a 404, and the
// result isn't null, so the kept redactResponse still applies)
const { execute: _old, ...rest } = ThingPipe;
export const renameThing = toExpressHandler(
  HTPipeWithInfer(rest, {
    execute: (ctx) =>
      ThingModel.findByIdAndUpdate(
        ctx.thing!.id,
        { name: 'renamed' },
        { returnDocument: 'after' }
      )
        .orFail(() => new HipNotFound())
        .exec(),
  })
);
```

The rest is checked again from its stages' types against the new stage.
Leaving a stage kind out removes every stage of that kind the pipe
composed, a shared base fragment's included: leaving out
`finalAuthorize` drops the base's ownership check too. A replacement
that drops or retypes a key the old one returned also needs the stages
typed from the old one, an inferred `redactResponse` or functional
`responseMeta` or a stage that read its keys, left out and added again
with it, `const { execute: _e, redactResponse: _r, ...rest } =
ThingPipe; HTPipeWithInfer(rest, { execute: …, redactResponse: (t) =>
… })`, or annotated with what they read. A kept redactor takes a new
result with more keys, and one that removes keys and sends the rest
sends them too: write redactors as allowlists (see
[lifecycle.md](./lifecycle.md#write-redactors-as-allowlists)).
To replace the first `extractAmbient`, `extractInputs` or
`sanitizeInputs`, give it to the adapter's define function, which types
its parameter (the raw request, the canonical inputs) and checks the
rest against it: `const { sanitizeInputs: _s, ...rest } = ThingPipe;
defineExpressHandler({ ...rest, sanitizeInputs: (i) => … })`
(`HTPipeWithInfer` doesn't know the adapter's types, and leaves the
parameter `unknown`; `defineTrpcProcedure` types tRPC's input `unknown`
too, so annotate it there, and leave out a `responseMeta` the pipe has).
(A spread that keeps the pipe's stages, `{ ...pipe }` or `{ ...pipe,
responseMeta }`, over a pipe that has a `responseMeta` too, is still the
pipe, with the new `responseMeta` checked; a functional `responseMeta` written
in the adapter call needs its context annotated, as the adapter doesn't
type it: write `HTPipeWithInfer(pipe, { responseMeta: (ctx) => … })` to
have it typed.)

`responseMeta` can be a static object (`{ status: 201 }`) or a function
of the final context, returning one; either is checked: `status` must be
a number, `headers` an object of string values, and no other key is
allowed (`responseMeta has a key header, which the adapters don't read:
they read only status and headers; did you mean headers?`), as the
adapters would drop it. tRPC has no `responseMeta` — procedures return values,
not HTTP responses: `defineTrpcProcedure` refuses one, and
`toTrpcProcedure` ignores the one a pipe shared with the HTTP adapters
carries.

A functional `responseMeta`'s context is the one `execute` got, with
`execute`'s result spread over it, then `response`, the redacted
response. A spread copies only an object's own enumerable keys, so for a
class instance (the Mongoose document `ThingModel.create` resolves to,
above) it copies its own fields (a Mongoose document's internals, such
as `_doc` and `$isNew`), not its class's getters and methods: `ctx.name`
is `undefined` there, although the types give it the document's type.
Read the response through `ctx.response`, or return a plain object from
`execute` (`.toObject()`, a lean query). (`execute`'s result isn't
required to be a plain object, as a stage's contribution is: it is the
response.)

`responseMeta` passes through `HTPipe` composition with right-wins
semantics, so it can live on any fragment. It is the one key a fragment
may have besides its stages: any other key throws when the pipe is built
(and is a type error).

`responseMeta` applies to **successful** responses (and 304s) only. An
error response never gets it: a functional `responseMeta` isn't called,
and a static one's status and headers aren't used.

## Error responses

On a `HipError`, every HTTP adapter answers with the error's status
(`hipErrorToStatus`: a built-in kind's fixed status, or the `status` a
`HipCustomError` carries from `defineErrorKinds`), its JSON body
(`hipErrorToBody`),
and its own response headers (`hipErrorToHeaders`) — for example the
`Retry-After` of a `HipTooManyRequests` with `retryAfterSeconds`:

```ts
throw new HipTooManyRequests(undefined, undefined, { retryAfterSeconds: 120 });
// Express / Hono / Fastify / Next.js:
// 429  Retry-After: 120  Content-Type: application/json
// { "error": "Too many requests" }
```

The adapter keeps `Content-Type` (always JSON); an error can't be built
with `Content-Type` or `Set-Cookie` headers (a `TypeError`), and the
adapter sends no custom headers on a 500. Unknown (non-`HipError`) failures
are a 500 with no extra headers, and so is a `HipError` whose kind has no
status (reported to `onError` as a `HipInternal`). Under Express's `delegateErrors`, the
adapter sets nothing: your error middleware calls `hipErrorToHeaders`
itself. See [Error response headers](./errors.md#error-response-headers).

A failure while writing a response is the generic 500 too
(`{ "error": "Internal server error" }`), on every HTTP adapter:

- **A body that can't be serialized** (a `toJSON` that throws, a
  `BigInt`). The failure is reported to `onError`, but its message never
  reaches the client: on Fastify, which serializes after the handler
  returns, the adapter guards the reply's serializer. It serializes as
  the running Fastify 5 version would (a per-reply or instance
  serializer, else the route's response schema for the status, including
  one keyed by content type, else `JSON.stringify`), after any
  `preSerialization` hooks, and sets the `Content-Type` that version
  would. A body Fastify refuses (an object whose content type it doesn't
  take for JSON) is left to Fastify. Where Fastify 5 versions read the
  `Content-Type` differently (from 5.10, parameters outside the plain
  `name=value` and `name="value"` form), or Fastify would throw picking a
  schema keyed by content type, the request is the generic 500. So is a
  JSON body whose `Content-Type` a hook before the handler set to
  something other than a string (an array or a number), on every 5.x,
  unless a serializer is set on the reply: one set with
  `reply.serializer()` before the handler makes the response what plain
  Fastify sends (on 5.10+ with a number, Fastify's own 500 with its
  error's message), and one a later hook sets runs instead of the
  adapter's, so the response goes out without a `Content-Type`.
  The version is read from `fastify.version`. If it can't be read as 5.x
  (missing, unparseable, another major), then unless the reply has a
  serializer of its own, a JSON body is the generic 500 when the reply
  already has a `Content-Type` as it's sent, or when the route's schema
  for the status is keyed by content type and no instance reply
  serializer is set; Fastify serializes the rest as usual. A 5.x newer than 5.12 gets the 5.10+
  rules; CI's matrix of Fastify versions is what checks them.
- **A header that can't be sent**: a name that isn't a token, or a value
  with CR, LF, another C0 control character but HTAB, DEL, or a character
  above U+00FF, in `responseMeta` or an error's headers. The adapter
  checks before setting any.
- **A `HipRedirect` that can't be sent** (see [Redirects](#redirects)).

The 500 carries none of the headers the handler set for the failed
response: a success `responseMeta`'s `Set-Cookie` or `Cache-Control`
is removed, and one an earlier middleware or hook set keeps its value.
`finally` still runs, with outcome `'error'` and
status `500`.

## Redirects

Throw `new HipRedirect(url, code?)` from any stage to redirect. The code
is `302` by default, or one of `301`, `303`, `307` and `308` (the type
`HipRedirectCode`); any other value is a compile error, and at runtime the
constructor throws a `RangeError`, so the request is the generic 500.
Next.js needs an absolute URL (a relative one is the generic 500); the
other adapters take a relative one too.

Before sending, every HTTP adapter (Express under `delegateErrors` too)
checks the URL and builds the `Location` value itself:

- A URL with a control character (U+0000–U+001F, HTAB included, or
  U+007F) is the generic 500, with no `Location`. `onError` gets a
  `HipInternal` whose `cause` is the `HipRedirect` (under `delegateErrors`,
  that `HipInternal` goes to your error middleware). So is an object that
  passes `instanceof HipRedirect` with a code other than the five, which
  only happens past the constructor.
- Every character above U+007E is percent-encoded as UTF-8; an existing
  `%XX` escape and the rest of the URL are left as they are, and a lone
  surrogate is encoded as U+FFFD. So `new HipRedirect('/search?q=日本')`
  sends `Location: /search?q=%E6%97%A5%E6%9C%AC` on every adapter
  (Next.js: the absolute URL); every adapter encodes non-ASCII
  characters in the path, query and fragment the same way. A non-ASCII
  host differs: Next.js IDNA-encodes it (`https://日本.jp/x` sends
  `https://xn--wgv71a.jp/x`), while Express, Fastify and Hono send
  `https://%E6%97%A5%E6%9C%AC.jp/x`. An ASCII character that is unsafe in a URL,
  such as a space, is not encoded by the adapter: the framework handles it
  (Express and Next.js encode a space as `%20`; Fastify and Hono send it
  as it is).

A redirect is not reported to `onError`, and `finally` gets outcome
`'redirect'` with the code. The exception is Express when a stage
already sent the response through `res`: the adapter writes nothing
more, and a `HipRedirect` thrown after it is reported like any other
error (`onError` once, `finally` with outcome `'error'` and the status
that went out, and under `delegateErrors` your error middleware gets
it). Under `delegateErrors`, if the error reaches Express's final
handler (you have no error middleware, or yours calls `next(err)`),
Express destroys the socket because the headers were sent, which cuts
off a body that is still being written. To keep that response, have
your error middleware check `res.headersSent` and return without
calling `next(err)`:

```ts
app.use((err, req, res, next) => {
  if (res.headersSent) {
    return; // the response is already out: log err, don't forward it
  }
  // ... translate err into a response
});
```

## Adapter options

Every HTTP adapter (`toExpressHandler`, `toHonoHandler`,
`toFastifyHandler`, `toNextHandler`) takes an options object as its
second argument:

```ts
toNextHandler(handler, {
  // Called with every error the adapter converts to an error response
  // (redirects excluded). For unexpected failures, error.cause carries
  // the original underlying error. A throwing hook never affects the
  // response, and an async one that rejects never leaves an unhandled
  // rejection behind. Errors thrown from afterResponse also land here, tagged
  // with info.phase === 'afterResponse' — a failed audit write is
  // observable even though the response was already sent.
  onError: (error, { raw, phase }) => logger.error({ err: error, phase }),

  // Post-response side effects with the FINAL lifecycle context —
  // inputs, ambient, loaded resources, and the response. Fires only
  // after a successful lifecycle (a 304 counts); never blocks or breaks
  // the response (failures are routed to onError, above).
  afterResponse: async (ctx) => auditLog.write({ input: ctx.inputs, out: ctx.response }),

  // Runs once per request, after the response, after every ctx.defer task
  // and afterResponse have settled — for EVERY outcome: success, 304,
  // redirect, HipError, unexpected 500. info: { outcome, status, error, raw }.
  // Failures are routed to onError with phase 'finally'.
  finally: () => flushLogs(),

  // Overrides how the post-response work is scheduled (see below). The
  // test seam: collect the runner and await it.
  scheduleAfterResponse: (run) => pending.push(run),
});
```

`onError`'s `info.phase` tells request errors (no phase) from the ones
that happened after the response was sent: `'defer'` (a `ctx.defer`
task), `'afterResponse'`, `'finally'`.

Repeating the same options on every route? Each adapter exports a preset
factory — `makeExpressHandlerFactory`, `makeHonoHandlerFactory`,
`makeFastifyHandlerFactory`, `makeNextHandlerFactory` — that bakes
defaults into a reusable converter (per-call options merge over them):

```ts
export const toAppHandler = makeNextHandlerFactory({ gatherContext, onError });
// ...
export const GET = toAppHandler(handler); // no repeated { gatherContext }
```

App-declared error kinds need no adapter configuration: a
`HipCustomError` from `defineErrorKinds` carries its own status, so every
adapter, factory or plain call, maps it the same way. See
[Your own error kinds](./errors.md#your-own-error-kinds).

## Post-response work

Three things can run after the response, always in this order: the
[`ctx.defer`](./lifecycle.md#post-response-work-ctxdefer) tasks the
stages registered (one at a time, in registration order), then
`afterResponse`, then `finally`. The first two run only after a
successful response (including a `304`); `finally` runs for every
outcome. A response whose write fails (a body that can't be serialized)
counts as failed. Nothing in this chain can affect the response, and a failure in
one step never skips the next — each is routed to `onError` with its
phase. When there is nothing to run, nothing is scheduled.

Each adapter schedules the chain with its framework's own
after-the-response mechanism:

| Adapter | Default scheduling |
|---------|--------------------|
| Next.js | `after()` from `next/server` (keeps the serverless function alive until it settles); fire-and-forget outside a request scope |
| Hono    | `c.executionCtx.waitUntil()` on edge runtimes; a `setTimeout` task on Node |
| Express | the Node response's `finish` (or `close`, for an aborted response) event |
| Fastify | the raw Node response's `finish` / `close` event |
| tRPC    | no response lifecycle: a `setTimeout` task after the procedure resolves (fire-and-forget) |

`scheduleAfterResponse: (run) => void` replaces the default. `run`
returns a promise that never rejects, so tests (and apps that call
handlers directly) can collect it and await it deterministically:

```ts
const pending: Array<() => Promise<void>> = [];
const GET = makeRollupHandler({ scheduleAfterResponse: (run) => pending.push(run) });

const res = await GET(request, routeCtx);
await Promise.all(pending.map((run) => run()));   // deferred work done
```

With `finally` in the preset factory, per-route boilerplate such as
Next's `after(flushLogs)` disappears:

```ts
export const toAppHandler = makeNextHandlerFactory({ gatherContext, onError, finally: flushLogs });
```

## Conditional GET (304)

When a handler declares an [`etag` stage](./lifecycle.md#conditional-get-the-etag-stage),
every HTTP adapter handles revalidation the same way, for `GET` and
`HEAD` only:

- **Match** (`If-None-Match` lists the tag, weakly compared, or is `*`):
  `304` with **no body**, carrying the `ETag` header and `responseMeta`'s
  headers (`Cache-Control`, …). `execute` and `redactResponse` don't run,
  so the context `afterResponse` and a functional `responseMeta` receive
  has **no `response`** (nor execute output keys). `HTPipeWithInfer`,
  `stagesAfter` and the `define*Handler` helpers type that; in an
  annotated `responseMeta`, declare it optional
  (`(ctx: { response?: R }) => …`), which the checks require, and guard
  it.
- **Miss / no `If-None-Match`:** the usual response, plus the `ETag`
  header.
- **The stage returned `null`:** the usual response, no `ETag`.

The comparison and formatting live in one place,
[`src/http-adapter.ts`](../src/http-adapter.ts) (`ifNoneMatchMatches`,
`formatETag`), and are exported for custom adapters. tRPC has no HTTP
caching and never runs the stage.

The Next.js and Hono adapters (which parse JSON bodies themselves)
additionally reject non-empty bodies that fail to parse with a
`422 { "error": "Malformed JSON body" }` — pass
`allowMalformedBody: true` to coerce them to `{}` instead. Empty bodies
always coerce to `{}`. (Express and Fastify body parsing is configured
in the framework.)

The Next.js adapter also keeps its `gatherContext` option for merging
async request context (e.g. the auth principal) into the raw envelope.


## tRPC adapter

The same handler config works with tRPC; only the adapter changes:

```ts
import { HipNotFound, HTPipeWithInfer } from 'hipthrusts';
import { toTrpcProcedure } from 'hipthrusts/trpc';

export const updateThing = t.procedure
  .input(z.object({ id: z.string(), name: z.string() }))
  .mutation(toTrpcProcedure(HTPipeWithInfer({
    extractAmbient:  (raw: { ctx: { user?: User } }) => ({ user: raw.ctx.user }),
    sanitizeInputs:  (i: { id: string; name: string }) => i,
    preAuthorize:    (ctx) => !!ctx.ambient.user,
    finalAuthorize:  ()    => true,
    execute:         async (ctx) =>
      ThingModel.findByIdAndUpdate(
        ctx.inputs.id,
        { name: ctx.inputs.name },
        { returnDocument: 'after' }
      ).orFail(() => new HipNotFound()).exec(),
    redactResponse:  (t)   => ({ id: t.id, name: t.name }),
  })));
```

The lifecycle, the type-checking, the failure routing — all identical
to the Express path. Anything reusable you build (auth fragments,
ownership checks, response shapers) works across both.

The procedure resolves to the redacted response, typed as the pipe's
[`HipResponseBody`](#the-response-type-hipresponsebody): what
`redactResponse` is declared to return, here the type of `{ id: t.id,
name: t.name }` (with the document's types for `id` and `name`), not
`unknown`. A tRPC client infers it through `inferRouterOutputs<typeof
appRouter>['updateThing']`, which also applies JSON serialization (a
`Date` as a string; without a transformer). A thrown `HipError` is the
procedure's error, as before; it has no place in the output type. A
tRPC output parser (`.output(schema)`) is checked against it, so a
schema that expects a key the redactor doesn't declare is a compile
error (before, typed `Promise<unknown>`, the procedure didn't compile
with one), and so is a schema with a typed output, such as
`z.object(...)`, for a pipe whose `HipResponseBody` is `unknown` (see
[below](#the-response-type-hipresponsebody); `z.unknown()` and `z.any()`
still compile). For a pipe whose redactor was typed in an earlier pipe,
that error reads:

```text
Argument of type '<TCtx, TInput>(opts: { ctx: TCtx; input: TInput; }) => Promise<unknown>' is not assignable to parameter of type 'ProcedureResolver<…>'.
  Type 'Promise<unknown>' is not assignable to type 'MaybePromise<{ id: string; }>'.
```

and the fix is in
[A redactor typed in an earlier pipe](#a-redactor-typed-in-an-earlier-pipe).

`toTrpcProcedure` takes an optional second argument with the
post-response options that make sense without an HTTP response:
`finally`, `scheduleAfterResponse`, and `onError` — which here sees only
post-response failures (`phase: 'defer' | 'finally'`); lifecycle errors
propagate to tRPC as before. `ctx.defer` tasks run after the procedure
resolves successfully. There is no `etag` stage and no `responseMeta`
(a shared pipe's is ignored). These options go in the adapter's second
argument, not in the pipe: a fragment key named `onError`, `finally`,
`afterResponse` or another adapter option is an error (`finally is an
adapter option, not a stage: pass it as the adapter's second argument,
as toExpressHandler(pipe, { finally })`).

Note the input shape: tRPC procedures have a single `input` value rather
than the HTTP `{ params, body, query, headers }` shape, so
`sanitizeInputs` just parses that single value. Other transports work
the same way — the adapter decides what `sanitizeInputs` receives.

## Hono adapter

```ts
import { Hono } from 'hono';
import { HTPipeWithInfer } from 'hipthrusts';
import { toHonoHandler, type HonoRaw } from 'hipthrusts/hono';

const app = new Hono();

app.get('/things/:id', toHonoHandler(HTPipeWithInfer({
  extractAmbient:  (raw: HonoRaw) => ({
    user: raw.c.get('user') as User | undefined,
  }),
  sanitizeInputs:  (inputs: { params: { id?: unknown } }) => ({
    id: String(inputs.params.id),
  }),
  // (contributing the user: the stages after it get a User, not
  // User | undefined)
  preAuthorize:    (ctx) => ctx.ambient.user && { user: ctx.ambient.user },
  loadResources:   async (ctx) => ({
    thing: await ThingModel.findById(ctx.inputs.id).exec(),
  }),
  finalAuthorize:  (ctx) =>
    ctx.thing?.ownerId === ctx.user.id && { thing: ctx.thing },
  execute:         (ctx) => ctx.thing,
  redactResponse:  (t)   => ({ id: t.id, name: t.name }),
})));
```

The adapter parses the JSON body for non-`GET`/`HEAD`/`DELETE` methods
before the synchronous lifecycle runs; the handler always sees the
parsed value in `raw.body`. The hono `Context` is available as `raw.c`
if you need it (e.g. cookies, session middleware values).

## Fastify adapter

```ts
import Fastify from 'fastify';
import { HipNotFound, HTPipeWithInfer } from 'hipthrusts';
import { toFastifyHandler, type FastifyRaw } from 'hipthrusts/fastify';

const app = Fastify();

app.put('/things/:id', toFastifyHandler(HTPipeWithInfer({
  extractAmbient:  (raw: FastifyRaw) => ({
    user: (raw.req as { user?: User }).user,
  }),
  sanitizeInputs:  (inputs: {
    params: { id?: unknown };
    body: { name?: unknown };
  }) => ({
    id:   String(inputs.params.id),
    name: String(inputs.body.name),
  }),
  preAuthorize:    (ctx) => !!ctx.ambient.user,
  finalAuthorize:  () => true,
  execute:         async (ctx) =>
    ThingModel.findByIdAndUpdate(
      ctx.inputs.id,
      { name: ctx.inputs.name },
      { returnDocument: 'after' }
    ).orFail(() => new HipNotFound()).exec(),
  redactResponse:  (t) => ({ id: t.id, name: t.name }),
})));
```

Fastify already parses `params`, `query`, and `body` for you, so the
adapter just hands them through.

## Next.js (App Router) adapter

```ts
// app/things/[id]/route.ts
import { HTPipeWithInfer } from 'hipthrusts';
import { toNextHandler } from 'hipthrusts/next';
import { readSession } from '@/lib/session';

export const GET = toNextHandler(
  HTPipeWithInfer({
    extractAmbient:  (raw: { user?: User }) => ({ user: raw.user }),
    sanitizeInputs:  (inputs: { params: { id?: unknown } }) => ({
      id: String(inputs.params.id),
    }),
    preAuthorize:    (ctx) => ctx.ambient.user && { user: ctx.ambient.user },
    loadResources:   async (ctx) => ({
      thing: await ThingModel.findById(ctx.inputs.id).exec(),
    }),
    finalAuthorize:  (ctx) =>
      ctx.thing?.ownerId === ctx.user.id && { thing: ctx.thing },
    execute:         (ctx) => ctx.thing,
    redactResponse:  (t)   => ({ id: t.id, name: t.name }),
  }),
  {
    // Async setup that runs before the lifecycle; its result is merged
    // into `raw` so extractAmbient (and any other stage) can read it.
    gatherContext: async (req) => ({ user: await readSession(req) }),
  },
);
```

`toNextHandler` returns a function with the App Router signature
`(req, { params }) => Promise<NextResponse>`. The `NextResponse` isn't
typed with the body: for the body's type, use
[`HipResponseBody<typeof handler>`](#the-response-type-hipresponsebody)
where you share it with the client. Use `gatherContext` for async work
that needs to happen *before* the synchronous lifecycle (most often:
read the session). All [post-response work](#post-response-work) —
`ctx.defer` tasks, `options.afterResponse`, `options.finally` — is
scheduled via Next's `after()`.

## The response type: `HipResponseBody`

`HipResponseBody<typeof handler>`, from `hipthrusts` (and
`hipthrusts/types`), is what a handler sends on success: the type its
`redactResponse` is declared to return. It takes any pipe (`HTPipe`,
`HTPipeWithInfer`, `finishPipe`, `HTPipe(pipe, stagesAfter(pipe, { …
}))`) or `define*Handler` / `defineTrpcProcedure` result:

```ts
import { HTPipeWithInfer, type HipResponseBody } from 'hipthrusts';

const GetThing = HTPipeWithInfer({
  sanitizeInputs: (i: { params: { id: string } }) => ({ id: i.params.id }),
  preAuthorize:   () => true,
  finalAuthorize: () => true,
  execute:        (ctx) => ThingModel.findById(ctx.inputs.id).orFail().exec(),
  redactResponse: (t) => ({ id: t.id, name: t.name }),
});

export type ThingBody = HipResponseBody<typeof GetThing>; // { id: string; name: string }
```

Share it with the client instead of writing the type by hand: the type
follows the redactor, so a key the redactor stops sending leaves the
client's type too. `toTrpcProcedure`'s output is typed with it (see the
[tRPC](#trpc-adapter) section); `toNextHandler`'s `NextResponse` isn't.

**It is the redactor's declared return type, not proof of redaction.**
Write allowlist redactors, which build a new object from the fields
they pick (`(u) => ({ id: u.id })`), or use `RedactResponseWithZod` (see
[lifecycle.md](./lifecycle.md#write-redactors-as-allowlists)). (A
redactor taken out of a pipe and reused elsewhere, by reference or by a
spread, gives `unknown`: see [the rule](#a-redactor-typed-in-an-earlier-pipe).)

<a id="when-it-is-narrower-than-what-is-sent"></a>

**It is narrower than what is sent when the redactor spreads or passes
on a value instead of picking fields.** Such a redactor sends whatever
that value holds at run time, and TypeScript lets a value typed `Safe`
hold more keys than `Safe` names; neither `HipResponseBody` nor a tRPC
`.output()` schema typed from it can tell. An allowlist redactor builds
a new object whose every value is a primitive it picked
(`(_r, c) => ({ id: c.user.id })`), or an object or array built the same
way (`{ owner: { id: c.user.id } }`, `c.docs.map((d) => ({ id: d.id }))`),
and sends only what its type says. A key whose value is an object or
array it was given (`{ user: c.user }`, `{ profile: c.user.profile }`)
passes that value on, as a spread does. The ways it shows up:

- **an annotated pass-through**, `(u: { id: string }) => u`: it reports
  `{ id: string }` and sends the whole object it was given;
- **a wrapper or an annotated variable around a pipe's redactor**,
  `(u: Safe) => pipe.redactResponse(u)` or
  `const r: (u: Safe) => Safe = pipe.redactResponse`: it carries no
  brand, so it is typed by its declared types, whatever the pipe's
  redactor passes on;
- **a pass-through after a kept inferred stage whose upstream changed**
  (any stage, not only `execute`): with `preAuthorize: (c) => ({ user:
  c.ambient.user })` kept while `extractAmbient` is replaced by one
  whose `user` has a `passwordHash`, a redactor `(_r, c) => ({ ...c.user
  })` written in that same call is typed from the kept stage's old
  return (`Safe`) and sends `passwordHash`; the same goes for a kept
  `loadResources: (c) => ({ doc: c.user })`, or `execute: (c) => c.user`;
- **a conditional or optional spread of a stage**,
  `{ ...Me, ...(flag ? { preAuthorize: () => ({ user: fullUser }) } : {}) }`
  (or `...(flag && { … })`, or `...opt` where `opt`'s stage keys are
  optional): TypeScript reduces that union to `Me`'s own stage type, so
  no library can see the replacement. (A conditional spread of a whole
  pipe, `...(flag ? Pre : {})` or `...(flag && Pre)`, gives `unknown`,
  and `HTPipe` given a conditional fragment doesn't compile.)

Write the redactor as an allowlist, and none of these can happen.

**It is the value before JSON serialization.** The adapters send
`JSON.stringify` of it: a `Date` arrives as a string, a key whose value
is `undefined` (or a function) is dropped, an object's `toJSON` applies,
and a `bigint` makes `JSON.stringify` throw (a `500`). `HipResponseBody`
doesn't apply any of that. tRPC's `inferRouterOutputs` does, itself
(without a transformer), so a tRPC client's type is the serialized
form of it.

**It is the 200 body only:**

- **304** (a matching [`etag`](#conditional-get-304)): no body is sent,
  and `redactResponse` doesn't run; the type is still the 200 body's.
- **`responseMeta`**: its status and headers aren't part of the type.
- **Errors and redirects** send `hipErrorToBody`'s body, or none; see
  [Error responses](#error-responses).

A union result, or a redactor that returns a union (as a
`RedactResponseSwitch` does), gives a union; `RedactResponseWithZod`'s
is the schema's output type. An object with no `redactResponse` gives
`never`. When the pipe chains redactors, the composed one sends `{}` for
a falsy output (`out || {}`), so a falsy member of the last one's
return type is `{}` there (and a `string`, `number` or `bigint`, which
may be `''`, `0` or `0n`, may be `{}` too; the composed redactor's own
type says so, so it holds when it is spread with its own stages).
`redactResponse` is a synchronous stage: an `async` redactor, or one
that may return a Promise, is a compile error (see
[lifecycle.md](./lifecycle.md#sync-stages-must-stay-synchronous)).

It is never narrower than the redactor's declared types allow, so it is
**`unknown`** for a redactor typed as returning `any` (for example,
`(u) => u` after an `execute` that returns `any`), so a tRPC client gets
`unknown`, not `any`, and for a redactor typed in an earlier pipe, by
the rule below. It can still be narrower than what is sent in [the
cases above](#when-it-is-narrower-than-what-is-sent).

<a id="a-redactor-typed-in-an-earlier-pipe"></a>

**A redactor typed in an earlier pipe gives `unknown` once any earlier
stage is replaced, added or left out; write an allowlist redactor in
the same call to get a precise type back.** Its return type was worked
out from the earlier pipe's context, and it says nothing about what it
passes on once that changes: an inferred `execute: (c) => c.user`
returns the new `user`, a rest-spread redactor sends every key the new
value has, a pass-through one (`(r) => r.user`) sends a nested
`user.token`, and the types can't tell those from an allowlist. So a
tRPC `.output(z.object(...))` for such a pipe doesn't compile. Only
tRPC reports it: the other adapters (Express, Fastify, Hono, Next) give
no error when the body becomes `unknown`, since their response isn't
typed with it (it is just untyped there). What counts:

- **The earlier stages**: any stage that runs before `redactResponse`
  and can feed it, `extractAmbient`, `extractInputs`, `sanitizeInputs`,
  `preAuthorize`, `loadResources`, `finalAuthorize` and `execute` (not
  `etag` or `responseMeta`), on any path: `HTPipe`, `HTPipeWithInfer`,
  `stagesAfter`, `finishPipe`, a define function given
  `{ ...pipe, preAuthorize }`, `Object.assign`, or a stage put in
  front of the pipe (`HTPipe({ loadResources }, pipe)`).
- **A redactor put in front of the pipe** counts too, even one that
  reads no context, as `RedactResponseWithZod(schema)` doesn't: the
  pipe's redactor then gets its output
  (`HTPipe({ redactResponse }, pipe)`).
- **Replacing only `finalAuthorize`** counts too.
- **A redactor with annotated parameters** counts too: it was typed in
  the earlier pipe.
- **Spreads of pipes**:
  - one pipe's stages spread over another's redactor,
    `{ ...pipe, ...preAuthPipe }`, or
    `{ ...pipe, ...otherWithoutItsRedactor }` (a rest that left the
    other pipe's redactor out), in a define function, `HTPipe` or
    `Object.assign`, is `unknown`;
  - spreading the pipe last, so its own stages win, keeps the precise
    type, but only if the other pipe adds no earlier stage:
    `{ ...HTPipe({ loadResources }), ...pipe }` is `unknown`;
  - any pipe spread over it counts, even one with only `etag` or
    `responseMeta`: `{ ...pipe, ...HTPipe({ etag }) }` is `unknown` (its
    phantom state replaces the pipe's), while `{ ...pipe, etag }` and
    `HTPipe(pipe, { etag })` keep the precise type;
  - two pipes whose redactors have the same type count too: each
    pipe's brand records what its redactor was typed against, so one
    pipe's redactor over the other's stages is `unknown` unless both
    give it the same context: the same types, and the same `ambient`
    and `inputs` keys (a pipe with no `extractAmbient` gives its
    redactor no `ambient` in its context type, where one declared to
    return `{}` does; at run time `ambient` is `{}`. One with no
    `sanitizeInputs` gives no `inputs` in the context type, where
    `(u: unknown) => u` gives the raw input; at run time a handler always
    has a `sanitizeInputs`, and `inputs` is what it returns).
- **Reuse by reference**: `redactResponse: pipe.redactResponse` in a
  later call, in a plain object, or chained after another redactor.
  Put back next to the pipe's own stages
  (`{ ...pipeWithoutRedactor, redactResponse: pipe.redactResponse }`),
  it keeps the precise type. A `.bind(…)` copy has the same type, so it
  counts too. A wrapper (`(u: Safe) => pipe.redactResponse(u)`) or a
  variable annotated with a plain function type
  (`const r: (u: Safe) => Safe = pipe.redactResponse`) carries no
  brand: it is read as a redactor written in the call that uses it,
  typed by its declared types, whatever the function passes on (one of
  [the cases where it is narrower than what is
  sent](#when-it-is-narrower-than-what-is-sent)).
- **Later compositions**: the type stays `unknown` through them, and
  with a redactor chained after the stale one.
- **Exempt**: `RedactResponseWithZod`'s (a redactor whose input is
  `unknown` or `any` and that reads no context) keeps its schema's
  output type, kept or reused: the schema strips unknown keys. Except
  when the pipe's `execute` returned `any` (or one returned `unknown`
  for a redactor whose input is `unknown`) and a later call replaces
  that `execute`: the redactor's input can't be told from one inferred
  from that result, so the type is `unknown`.

The fix restores a precise type: leave the old redactor out (and the
replaced stage), and write an allowlist redactor in the call that adds
the new stage:

```ts
import { HTPipeWithInfer, type HipResponseBody } from 'hipthrusts';

type Row = { id: string; name: string; passwordHash: string };
declare const loadRow: () => Row;
declare const startReset: () => Row & { resetToken: string };

const GetUser = HTPipeWithInfer({
  sanitizeInputs: (i: { params: { id: string } }) => ({ id: i.params.id }),
  preAuthorize:   () => true,
  finalAuthorize: () => true,
  execute:        () => loadRow(),
  redactResponse: (u) => ({ id: u.id, name: u.name }),
});

// Kept: the redactor was typed for loadRow's result, so the body is
// unknown, even for an allowlist redactor: the types can't tell.
const { execute: _e, ...rest } = GetUser;
const Kept = HTPipeWithInfer(rest, { execute: () => startReset() });
type KeptBody = HipResponseBody<typeof Kept>; // unknown

// Fixed: the old redactor left out, an allowlist after the new execute.
const { execute: _e2, redactResponse: _r, ...base } = GetUser;
const ResetPassword = HTPipeWithInfer(base, {
  execute:        () => startReset(),
  redactResponse: (u) => ({ id: u.id, resetToken: u.resetToken }),
});
type Sent = HipResponseBody<typeof ResetPassword>; // { id: string; resetToken: string }
```

(Keys outside the types, such as a database column the row type doesn't
declare, are outside `HipResponseBody` too: that is the other reason to
write redactors as allowlists.)

## Defining handlers away from the route

Each adapter also exports a define function — `defineExpressHandler`,
`defineHonoHandler`, `defineFastifyHandler`, `defineNextHandler`, and
`defineTrpcProcedure` — for writing a handler as one object, here or
separately from where it's mounted. It types and checks the object as
`HTPipeWithInfer(config)` does, with an unannotated `extractAmbient`
given the adapter's raw request and an unannotated `extractInputs` (or
`sanitizeInputs`) its canonical inputs, and reports a problem at the
call; its result is a pipe (at run time, the object itself):

```ts
import { defineExpressHandler, toExpressHandler } from 'hipthrusts/express';

export const getThing = defineExpressHandler({
  // (raw.req: express's Request; req.user as your auth middleware's
  // types declare it)
  extractAmbient:  (raw)    => ({ user: (raw.req as { user?: User }).user }),
  sanitizeInputs:  (inputs) => ({ id: String(inputs.params.id) }),
  preAuthorize:    (ctx)    => !!ctx.ambient.user,
  finalAuthorize:  ()       => true,
  execute:         (ctx)    => ({ id: ctx.inputs.id }),
  redactResponse:  (t)      => ({ id: t.id }),
});

// elsewhere:
app.get('/things/:id', toExpressHandler(getThing));
```

All four HTTP-style adapters share a single baseline in
[`src/http-adapter.ts`](../src/http-adapter.ts) — `responseMeta`, the
HipError-to-status and HipError-to-headers mapping, and the canonical
`{ params, query, body, headers }` input shape are identical across them.

