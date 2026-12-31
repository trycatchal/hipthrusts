# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
(before 1.0, minor releases could contain breaking changes).

## [Unreleased]

A minor release (1.5.0): a security fix for applications that misuse
`preAuthorize` by making it `async`. `preAuthorize` must be synchronous,
but nothing enforced that, and an async one failed open. Applications whose
`preAuthorize` functions are all synchronous are not affected by the
vulnerability. The release also hardens nearby runtime checks, narrows the
`mongoose` peer range to `>=8 <10`, hardens the HTTP adapters' error
path, and re-types `HTPipe`, `finishPipe`, the adapters and the
`define*Handler` helpers with checks that match what the lifecycle does
at runtime, and adds run-time checks beside them (a `TypeError` or a
`500` for what the types refuse but a cast or plain JS lets through).

1.5.0 deliberately breaks only code that fails open or misbehaves at
runtime (passes a request it should deny, reads `undefined`, answers a
`500`), or that the types now reject for that reason. That is why it is
a minor release rather than a major one, although many items below are
marked **BREAKING**: each turns such code into an error, at compile time
or at run time. Where a check can't tell the unsafe form from a safe
one, it refuses both, and correct code written that way breaks too. The
main cases:

- an adapter now takes only a pipe, because a config written by hand was
  typed loosely enough to compile a stage that read a key nothing
  provides, so a correct hand-written config needs wrapping in its
  adapter's `define*Handler`;
- for the same reason, an adapter refuses a pipe whose stage was replaced,
  added or left out by a spread (`{ ...pipe, execute }`) or
  `Object.assign`: leave the stage out by destructuring and add the new
  one with `HTPipeWithInfer`;
- a synchronous stage now rejects a Promise, which breaks an `async`
  `extractAmbient` or `sanitizeInputs` whose result later stages awaited,
  and an `async` `redactResponse` on tRPC;
- an authorizer or loader result whose spread would lose something (a
  class instance with methods or getters) is a `500`, even when later
  stages read only its own fields;
- some shapes the types can't check are refused although they may run
  correctly: a stage that may be `undefined`, a union-typed stage or
  fragment, an optional or union context parameter, a stage typed `any`,
  a context typed `Record<string, …>`, and adapting a pipe inside a
  generic function;
- a fragment with a key that isn't a stage or `responseMeta` (a
  `description` kept next to the stages) is a compile error and a
  run-time `TypeError`, because the same check catches a misspelt stage,
  which 1.4.0 silently ignored;
- the `define*Handler` helpers take no type arguments, and a stage of a
  `define*Handler` call inside a generic function that reads a value typed
  by the type parameter needs an annotation;
- a config annotated with the (now deprecated) `HttpHandlerConfig` type
  needs the annotation dropped;
- Hono now sends a `Content-Type` set in `responseMeta` (as Express and
  Next.js do), where 1.4.0 sent `application/json`;
- and the `mongoose` peer range drops 5–7, whose internals the
  `hipthrusts/mongoose` fail-closed checks can't rely on.

Each such item has a mechanical rewrite. The checklist below lists
every one, with its rewrite; the sections after it give the details. If you
are on mongoose 5, 6 or 7 and can't upgrade to 8 yet, pin
`hipthrusts@~1.4` (1.4.x keeps the old peer range). Fixes land on the
latest release only (see [SECURITY.md](./SECURITY.md)), so 1.4.x keeps the
holes this release closes: the async-`preAuthorize` fail-open and the
`hipthrusts/mongoose` query-widening fixes;
see the **Workaround for older versions** notes under
[Security](#security), where an entry has one.

### Upgrading from 1.4.0

What you see, the rewrite, and where the detail is. Every error sentence
is in [docs/composition.md](./docs/composition.md#type-troubleshooting).

Runtime (no compile error unless noted):

- [ ] **An `async` `preAuthorize`**: a compile error, and a `500`. Make it
  synchronous; move async checks to `finalAuthorize`. ([Security](#security))
- [ ] **An `async` `extractAmbient`, `extractInputs`, `sanitizeInputs` or
  `redactResponse`**, an `async` projector of a sync `*To` / `*FromTo`
  helper or an `async` `SanitizeInputsSlices` slice (a zod `parseAsync`;
  an `async` `redactResponse` on tRPC): a `500` (and, for
  `redactResponse`, a compile error). Make it synchronous; move
  the async work to `loadResources`, `finalAuthorize` or `execute`.
  ([Changed](#changed))
- [ ] **An authorizer that returns anything but `true`, a falsy value or a
  plain object** (an array, `Map`, `Set`, `Error`, a class instance with
  methods or getters, a `Date`, a truthy string or number, a function): a
  `500`; the types refuse some of these. Return `rows.length > 0` or
  `{ rows }`, `{ session }` rather than the session; throw an error rather
  than return it. ([Changed](#changed))
- [ ] **A `loadResources`, chained extractor or handler `extractInputs`
  result that isn't a plain object or falsy** (an ORM document, a `Date`,
  a `Map`): a `500` naming the stage. Return `{ doc }` rather than `doc`.
  A handler `extractInputs` that returns an array or a primitive fails as
  bad inputs (`422`), as in 1.4.0. ([Changed](#changed))
- [ ] **A `null` / `undefined` argument, a non-stage key, a stage that
  isn't a function, or an unreadable `responseMeta`** (plain JS, casts):
  a `TypeError` when `HTPipe`, `HTPipeWithInfer`, `finishPipe` or an
  adapter is called. Keep a `description` beside the handler,
  `{ path, handler }`. ([Changed](#changed))
- [ ] **`authorizationPassed`** throws for a thenable, an iterable, an
  `Error`, an object whose spread would lose something, and a truthy
  non-object. ([Changed](#changed))
- [ ] **`PreAuthorize(…)` and its `From` / `To` / `FromTo` variants** don't
  compile with a projector whose return type has a `then` member that
  isn't `undefined`.
- [ ] **mongoose 5, 6 and 7** are no longer supported: upgrade to 8 or 9
  first. ([Changed](#changed))
- [ ] **`hipthrusts/mongoose` fails closed**: a `500` for an `undefined`
  `ctxRef` (an optional filter: use a selector that leaves the key out),
  a `ctxRef` through `null`, or an undeclared filter key under
  `strictQuery`; a `422` for an id that isn't a non-empty string, finite
  number or scalar BSON value; a `TypeError` for a spec literal holding
  `undefined`, and at definition for a non-strict sub-schema, an opaque
  container or a fallback `Mixed` (declare a strict `Schema` or an
  explicit `Mixed`). ([Security](#security))
- [ ] **A control character in a header value** (Hono, Next.js) or **in a
  `HipRedirect` URL** (every adapter): a `500`. **A `HipRedirect` code**
  other than `301`, `302`, `303`, `307`, `308`: a compile error and a
  `RangeError`. ([Changed](#changed))
- [ ] **Hono sends `responseMeta`'s `Content-Type`**, not
  `application/json`: drop it where the body should go out as JSON.
- [ ] **`hipthrusts/user` checkers** return `false` (a denial) where
  1.4.0 matched: a role string where `oneOfRolesIsOneOf` reads an array
  (wrap it, `[role]`); allowed roles passed as a string to `roleIsOneOf`
  (a substring match) or `oneOfRolesIsOneOf` (which matched a
  one-character role); `true` against `'true'` and `Infinity` against
  `'Infinity'`; ids that are arrays, or objects other than a BSON
  `ObjectId` or `UUID` (two plain objects or two class instances matched
  as `'[object Object]'`, an object with its own `toString`, a `Date`,
  `Error` or typed array by its string); an id or role key found only on
  `Object.prototype`, `Array.prototype` or `Function.prototype`, or more
  than 64 prototypes down; a hole in a role array; allowed roles that
  `oneOfRolesIsOneOf`'s `for…in` found as inherited or extra keys of the
  array (it now reads them by index); an empty-string role;
  symbol and function ids (compared by their string); and a principal or
  `this` that is a function. Hydrated mongoose documents and class getters
  still work. Ids `0` and `0n` now match, as `'0'` did. They return
  `false`, not the falsy value they stopped at. Their parameter types now
  accept a principal or `this` typed `{}`, `object` or
  `Record<string, unknown>`, which 1.4.0 rejected; a missing key gives
  `false`. ([Security](#security))

Types (each closes a hole; see [Changed](#changed)):

- [ ] **An unannotated inline stage in an `HTPipe` argument**: rename the
  call to `HTPipeWithInfer`, or write those stages with
  `stagesAfter(pipe, { … })`.
- [ ] **`pass a pipe to the adapter, not an object: …`** (a config written
  by hand): `toExpressHandler(defineExpressHandler({ … }))`, or
  `HTPipe({ … })` if its stages are annotated; the sentence names the
  adapter's define function.
- [ ] **`a pipe whose execute was replaced by a spread or Object.assign is
  no longer checked as a pipe: …`** (or `… given etag by a spread …`,
  `… with its execute stage left out …`). An `HTPipeWithInfer` argument
  adds stages, it doesn't replace them, so leave the old one out first:
  `const { execute: _, ...rest } = pipe; HTPipeWithInfer(rest, { execute })`.
  On `responseMeta was composed with …`, leave a functional
  `responseMeta` out too and add it again with the new `execute`, or
  annotate it. A redactor kept across a replaced or added `execute` is
  checked as in 1.4.0: the new result may have more keys, which an
  omit-style redactor sends, so write redactors as allowlists
  ([lifecycle.md](./docs/lifecycle.md#write-redactors-as-allowlists)); on
  `redactResponse is typed for an earlier execute's result …; leave that
  redactResponse out and add an allowlist one after the new execute`, do
  so per path: after a replaced `execute`, `const { execute: _e,
  redactResponse: _r, ...rest } = pipe` (keep `execute: _e`, or the old
  `execute` comes back and runs first); after an added one, `const {
  redactResponse: _r, ...rest } = pipe`; in one call with two `execute`s,
  move the redactor after the last. A new first extractor or
  `sanitizeInputs`: `defineExpressHandler({ ...rest, sanitizeInputs: (i) =>
  … })`. A stage the pipe lacks:
  `HTPipeWithInfer(pipe, { etag })`; an unannotated functional
  `responseMeta`: `HTPipeWithInfer(pipe, { responseMeta: (ctx) => … })`.
  ("Spreads and overrides" in
  [composition.md](./docs/composition.md#type-troubleshooting).)
- [ ] **A define call inside a generic function**: adapt its result where
  it's called, not inside; annotate stages that read a value typed by the
  type parameter, `execute: (c: { inputs: T }) => …`.
- [ ] **A `preAuthorize`, `loadResources` or `finalAuthorize` that returns
  `inputs` or `ambient`** (also a loaded record with such a field, spread
  into its result): a compile error and a `500`, as for `defer`. Return
  what the stage adds under a key of its own, `{ requestedBy }`; pick the
  fields you need from a record rather than spreading it.
  ([Security](#security))
- [ ] **A key only some results provide** (`{ doc } | {}`, `id && { doc
  }`), read as always set: declare it optional and handle the missing
  case; an authorizer denies when it's missing (`c.blocked === false`,
  not `!c.blocked`).
- [ ] **`loadResources reads ctx.count as number, but the loadResources
  before it provides it as string`** (a same-kind type clash): read it as
  the earlier stage provides it, `(c: { count: string }) => ({ n:
  Number(c.count) })`, or store it under a key of its own.
  ([Changed](#changed))
- [ ] **`sanitizeInputs reads unsafeInputs.slug, but the sanitizeInputs
  before it returns no such key`** or **`redactResponse reads unsafe.id
  as number, but the redactResponse before it returns it as string`** (a
  chained sanitizer or redactor that doesn't fit the one before it): take
  what the previous one returns, `redactResponse: (u: { id: string }) =>
  u`, or return the key from it, `(i: any) => ({ id: String(i.id), slug:
  String(i.slug) })`. ([Changed](#changed))
- [ ] **A key nothing provides** (read as optional, `any`, `unknown`, or
  under `ctx.ambient` / `ctx.inputs`): provide it or don't read it; type
  shared context as `ambient: Pick<AppAmbient, 'reqId' | 'user'>`.
- [ ] **Refused shapes** (`responseMeta` included): a stage that may be
  undefined → branch inside it, `(c: Ctx) => (flag ? check(c) : true)`;
  an argument that may be undefined or is typed `{}` → conditional
  stages, or two whole pipes; a union of functions → one function that
  branches; a union-typed fragment → `flag ? HTPipe(…, a) : HTPipe(…,
  b)`; an optional or union context parameter → one object type with
  optional keys; a stage typed `any` → a function type.
- [ ] **Index signatures**: a context typed `Record<string, …>` (or a zod
  `.passthrough()` type) → declare the keys it reads, or `(c: object) =>
  …`; a fragment typed `Record<string, F>` → `{ preAuthorize: G }`; a
  result typed with one → declare its keys (`Record<string, never>` or
  `{}` for none).
- [ ] **A pipe adapted inside a generic function, or with a fragment typed
  `any`**: return the pipe and adapt it where it's called, type the
  fragment, or cast (`toExpressHandler(pipe as any)`).
- [ ] **A generic wrapper with the old `PreAuthorizeDepsMet<T> & … &
  HasResponseMeta` constraint**: `HipAdapterGate<T, OptionalStagesShape &
  HasResponseMeta>`.
- [ ] **A key that is neither a stage nor `responseMeta`** (a misspelt
  stage, a `description`): fix it, or `{ path, handler }`.
- [ ] **`responseMeta has a key note, which the adapters don't read …`** or
  **`responseMeta has an index signature, …`**: drop the key, or return
  `{ status, headers }` picked from it; put header names under `headers`.
- [ ] **An array spread into `HTPipe`** (`HTPipe(a, ...rest)`): pass each
  fragment as its own argument, or spread a tuple.
- [ ] **A `*To` / `*FromTo` key typed as a union or a pattern**: make the
  factory generic, `<K extends …>(key: K) => …`.
- [ ] **A `SanitizeInputsSlices` after a whole-object sanitizer** loses the
  earlier output's other keys: chain slices after slices, or put the
  whole-object one last.
- [ ] **A config typed `HttpHandlerConfig<…>`** (deprecated):
  `toExpressHandler(cfg)` reports `pass a pipe to the adapter, not an
  object: …` first; wrapped in `defineExpressHandler(cfg)`, `this config's
  type makes extractAmbient, extractInputs, loadResources and etag
  optional, as HttpHandlerConfig does, …`. Drop the annotation:
  `const cfg = defineExpressHandler({ … })`.
- [ ] **A `define*Handler` / `defineTrpcProcedure` config** is checked as
  `HTPipeWithInfer(config)` is, so the items above apply to it: rename a
  `defer` key, return a key from a stage before its reader, or fix the
  read. Remove type arguments (`<any>` and `<never>` too; `…
  takes no type arguments: …`); for `defineTrpcProcedure`, annotate the
  stage that reads tRPC's input, and remove a `responseMeta` (`tRPC has no
  responseMeta: …`; `toTrpcProcedure` ignores a shared pipe's).
- [ ] **`finally is an adapter option, not a stage: …`** (`onError`, …):
  `toExpressHandler(pipe, { finally })`.
- [ ] **`finishPipe(pipe, handler)`** is checked as `HTPipe(pipe, handler)`
  is (a union-typed handler is refused) and deprecated: use
  `HTPipeWithInfer(pipe, handler)`.
- [ ] **`redactResponse returns a Promise, but it runs synchronously …`**
  (or `may return a Promise`, `returns a Promise or thenable`): make the
  redactor synchronous; do the async work in `execute`. (It answers `500`
  at run time.)
- [ ] **`toTrpcProcedure`'s output type** is the pipe's `HipResponseBody`,
  no longer `unknown`: a cast of the procedure's result (`x as Foo`) that
  disagrees with it may now be an error, and so is a `.output(schema)`
  that doesn't fit the redactor's declared return type (intended), or a
  schema with a typed output, such as `z.object(...)`, when that type is
  `unknown` (a redactor typed in an earlier pipe: leave it out and write
  an allowlist redactor in the call that replaces, adds or leaves out the
  earlier stage; see
  [what counts](./docs/adapters.md#a-redactor-typed-in-an-earlier-pipe);
  `z.unknown()` and `z.any()` still compile).

### Security

- **An `async` (Promise-returning) `preAuthorize` no longer passes
  authorization.** Writing one is a misuse of the API: the docs list
  `preAuthorize` as synchronous, and async checks belong in
  `finalAuthorize`. But in 1.4.0 and earlier the misuse compiled cleanly
  and failed open. The lifecycle never awaited `preAuthorize`, and an
  authorization stage passes with any object, so the Promise counted as
  a pass. `preAuthorize: async () => false` answered `200` with the
  response body, through every adapter, `define*Handler`,
  `PreAuthorize(…)` in an `HTPipe`, and an `HTPipe` of two preAuthorize
  fragments. `preAuthorize: async () => { throw new HipForbidden() }`
  left an unhandled rejection, which terminates a Node process by
  default. Now such a handler is a compile error, and at runtime the
  request fails with a `500` (`HipInternal`) after the Promise's
  rejection is marked handled. **Workaround for older versions:** make
  `preAuthorize` synchronous and move async checks to `finalAuthorize`.
- **An async `onError` that rejects no longer crashes the process.** The
  adapters swallowed a synchronous throw from `onError`, but an `async`
  `onError` whose Promise rejected (a logger that can't reach its sink)
  left an unhandled rejection, which terminates a Node process by
  default. This affected every adapter (Express, Fastify, Hono, Next.js,
  and tRPC's post-response `onError`), for request errors and for the
  `defer` / `afterResponse` / `finally` phases. Now the rejection is
  swallowed like a throw. As for a value a sync stage helper stores (see
  **Changed**), only a Promise gets the handler, and through the built-in
  `Promise.prototype.then`, so one whose own `then` is overridden is
  marked too, and a lazy thenable that `onError` returns is not started.
  The same limit applies as there: without `process.getBuiltinModule`,
  in a build that compiles `async` functions to generators, only an
  instance of the global `Promise` is marked, so catch inside an
  `onError` that may return another realm's or a library's native
  Promise. **Workaround for older versions:** catch inside
  `onError` (`async (e) => { try { … } catch {} }`).
- **Fastify no longer sends a serialization error's message to the
  client.** When a response body failed to serialize (a `toJSON` that
  throws, a `BigInt`), Fastify answered with its own error handler, whose
  body carries the error's message, e.g. a `toJSON` failing with
  `SECRET db://user:pw@host`. Now the adapter guards the reply's
  serializer and answers the generic `500`
  `{ "error": "Internal server error" }`. The error goes to `onError`,
  and `finally` gets outcome `'error'` with that error. The adapter
  serializes as the running Fastify 5 version would: the reply's or the
  instance's serializer, else the route's response schema for the status
  (one keyed by content type included, picked by the reply's media type
  as that version reads it), else `JSON.stringify`, after any
  `preSerialization` hooks (a body those hooks make unserializable is
  caught too), and with the `Content-Type` that version sets (from 5.10,
  `application/json;x=y` goes out as
  `application/json; x="y"; charset=utf-8`). Bodies Fastify doesn't
  serialize are left to Fastify: a string, a `Buffer`, a stream, and an
  object whose content type Fastify doesn't take for JSON, which Fastify
  refuses, so the request is a `500` (from 5.10, that is a content type
  whose media type doesn't contain `json`, such as
  `text/plain; profile=json`). The adapter answers the generic `500` for
  a JSON body whose `Content-Type` a hook before the handler set to
  something other than a string (an array, which Fastify 5 versions read
  differently, or a number, which makes Fastify 5.10+ answer with its
  error's message), unless a serializer is set on the reply (with
  `reply.serializer()` before the handler, the response is what plain
  Fastify sends; set by a later hook, it runs instead of the adapter's
  and the response goes out without a `Content-Type`); from 5.10, for one with parameters outside the plain
  `name=value` and `name="value"` form, which Fastify 5 versions read
  differently (a parameter without `=`, a space around `=` or before a
  `;`, a `\` or `;` inside a quoted value); and for one that gives no
  media type to pick a schema keyed by content type by, where Fastify
  throws. The version is read from `fastify.version`. If it can't be
  read as 5.x (missing, unparseable, or another major), the adapter
  doesn't guess the rules. Unless the reply has a serializer of its own,
  a JSON body is the generic `500` when the reply already has a
  `Content-Type` as it's sent, or when the route's response schema for
  the status is keyed by content type and no instance reply serializer
  is set. Otherwise Fastify serializes it as usual. A 5.x newer than
  5.12 gets the 5.10+ rules above; CI runs the Fastify tests on 5.0.0,
  5.8.5, 5.9.0, 5.10.0, 5.11.3, 5.12.8, 5.12.10 and the dev dependency's
  version, and a version that changes the rules again has to be added
  there. The same guard covers an error body (an `expose`d `detail`
  that can't be serialized).
- **A 500 after a failed body write no longer carries the success
  headers.** On Express, Hono and Fastify, the `responseMeta` headers
  (`Set-Cookie`, `Cache-Control`, …) were already set when the body
  failed to serialize, so the `500` went out with them: a session cookie
  on an error, or a `Cache-Control: public` that let a shared cache store
  the `500`. Now they are removed, and a header that an earlier middleware
  or hook had set gets its value back (on Fastify, an earlier hook's
  `Set-Cookie` goes out once, as it was set). (Next.js was not affected.)
- **A header with CR / LF can no longer escape the adapter's error
  handling.** An error header value with a CR or LF (e.g. a
  `WWW-Authenticate` built from request data) made the framework throw
  while the adapter wrote the error response. The throw escaped the
  adapter: Express answered with its own HTML error page (a stack trace
  outside production), Hono with its plain-text 500 and Next.js with a
  rejected route handler. Fastify dropped every header and answered the
  error's own status (e.g. `409`). None of them ran `finally`. Now
  the adapters check each header name and value before setting any, and
  an invalid one answers the generic `500` with none of the error's
  headers. `onError` gets a `HipInternal` whose `cause` is the original
  error, and `finally` runs. The same check covers `responseMeta` headers
  (an invalid one no longer leaves the headers before it set on the
  `500`), and a `HipRedirect` URL with a control character is the
  generic `500` too (see **Changed**). Any other failure while writing the
  error response, such as an exposed `detail` that can't be serialized,
  also answers the generic `500` now, instead of escaping.
- **`findByIdRequired` no longer accepts an operator object as the id.**
  `findByIdRequired(Model)({ $ne: null })` queried `{ _id: { $ne: null } }`
  and returned the first document. It, `LoadByIdRequiredTo` and
  `LoadDocByIdRequiredTo` now accept only a non-empty string, a finite
  number or a real BSON value of type `ObjectId`, `Binary` (a `UUID` is
  one), `Long`, `Decimal128`, `Int32` or `Double`, and answer anything
  else with a `422` (`HipBadInputs`) before querying. The loaders already
  rejected plain objects and arrays with a `422`. A null-prototype object
  (`Object.create(null)`) never reached a query either: it failed with a
  `TypeError` (a `500`), in the loaders and in `findByIdRequired`, and is
  now a `422` too.
- **`LoadScopedTo` / `FindScoped` can no longer widen the query scope.**
  The filter was `{ ...ctx.queryScope, ...extraFilter }`, so an extra
  filter on the same key, or its own `$or`, replaced the scope's. It is
  now `{ $and: [ctx.queryScope, extraFilter] }` (the scope alone when there
  is no extra filter), so the extra filter can only narrow. A
  `queryScope` that is missing, isn't an object, or holds an `undefined`
  anywhere now fails with a `500` (`HipInternal`) before any query runs.
- **A filter-spec value that is `undefined` no longer drops its key.**
  In `LoadManyTo` / `LoadOneTo` specs, a `ctxRef` that resolved to
  `undefined` (or a literal `undefined`) was pruned, which widened the
  filter, and with every key pruned it became `{}` and matched every
  document. Such a `ctxRef` now fails with a `500` (`HipInternal`) before
  any query runs. A literal that is or holds `undefined` (inside plain
  objects and arrays) is a `TypeError` when `LoadManyTo` / `LoadOneTo` is
  called. Selector-function filters aren't checked for `undefined`.
- **A `ctxRef` through a `null` parent no longer matches missing
  fields.** A spec `ctxRef` whose path ran through a `null` parent
  (`ambient.user.tenantId` with `ambient.user = null`) resolved to `null`
  and became `{ $eq: null }`, which matches every document whose field is
  `null` or missing. A `null` or `undefined` parent now fails with a
  `500` (`HipInternal`) before any query runs. A `null` leaf is still a
  value and is still `$eq`-wrapped.
- **A model with `strictQuery: true` can no longer drop a scope or filter
  key.** With `strictQuery: true` on the schema or set globally, mongoose
  deletes filter keys the schema doesn't declare, so a typo'd scope key
  (`tenantId` for `tenant`) vanished, and a scope made only of such keys
  became `{}`, which matches every document. On a model whose effective
  `strictQuery` is truthy (and not already `'throw'`), `LoadManyTo`,
  `LoadOneTo`, `LoadScopedTo`, `FindScoped` and `findOneByRequired` now
  set `strictQuery: 'throw'` on their query, and the `StrictModeError`
  becomes a `500` (`HipInternal`). A model whose `strictQuery` is `false`
  (mongoose's default) is left alone: it sends an undeclared key
  to MongoDB as written, where a typo matches nothing.
- **A global `mongoose.set('strict', false)` no longer defeats the
  sanitizer and the redactor.** The schemas that
  `documentFactoryFromForRequest` / `documentFactoryFromForResponse`
  build inherited the global, so `SanitizeInputsWithMongoose` /
  `SanitizeInputsSlicesWithMongoose` let unknown fields through (mass
  assignment) and `RedactResponseWithMongoose` returned fields outside
  its schema (a `passwordHash`, say). Those schemas now pin
  `strict: true`, and so does every sub-schema mongoose builds for them
  from a plain object, at any depth: nested paths, arrays of objects, and
  a Map's `of: { … }`. A `Schema` instance in the config, and every
  sub-schema inside one, keeps its own options, so the factories now
  throw a `TypeError` at definition time for one that isn't strict
  (`true` or `'throw'`). The check reaches a sub-schema at any depth,
  behind arrays of arrays (`[[S]]`), arrays of Maps, Maps, union members
  and embedded discriminators, on mongoose 8 and 9. A container it can't
  see into (an array, Map, union, subdocument or document array that
  shows none of the inner types mongoose 8 and 9 expose, as a future
  mongoose could) is a `TypeError` at definition time too, rather than
  skipped.
  **Workaround for older versions:** don't set `strict: false`
  globally, don't use `strictQuery: true` (globally or on the models the
  helpers query), check `queryScope` and context ids yourself, and pass
  a selector function in place of a ctxRef spec.
- **A type mongoose makes `Mixed` by its fallback no longer lets unknown
  fields through the sanitizer and the redactor.** `Mixed` takes any
  fields whatever `strict` says, and mongoose falls back to it, with no
  error, for a plain object in a union's `of` (`{ h: String }`, `{}`,
  `{ type: { h: String } }`), and for a union member, a Map's `of` or
  an array's element type that is `undefined` or another falsy value,
  alone or as its `type`. `undefined` is what an import cycle or a name
  that doesn't exist leaves in `of: [Number, { type: AddressSchema }]`,
  `{ type: Map, of: { type: AddressSchema } }` or
  `{ type: [AddressSchema] }`; on a plain path mongoose throws for it,
  but not there. The same goes for a Map's `of: {}` or
  `of: { type: { h: String } }`, for an element type mongoose ignores
  (`of` beside `type: Schema.Types.Array` or `type: []`), and for
  `type: 'Array'`, capitalized (also `['Array']` or a Map's
  `of: 'Array'`), which mongoose reads as an array of arrays of `Mixed`,
  ignoring `of`: only `'array'` is recognized. The factories now throw a
  `TypeError` at definition time for each of these, and for any array
  or Map of `Mixed` whose definition they can't read, in the config or
  inside a caller's `Schema`, naming the path, the union member if it
  sits in one, and what was given. An explicit `Mixed` is still
  accepted: `Schema.Types.Mixed`, `Object`, `'Mixed'`, `'mixed'`,
  `'Object'`, `'object'`, a `Mixed` SchemaType instance, one of those
  as the `type`, a Map with no `of` (`Map`, `Schema.Types.Map`, `'Map'`
  or `'map'`), and an array with no element type (`[]`, `Array`,
  `'array'` or `Schema.Types.Array`) or with `[{}]`. This predates the
  release. **Workaround for older versions:** declare each union member,
  Map value and array element as a strict `Schema`
  (`new Schema({ … }, { strict: true })`) or as an explicit `Mixed`;
  don't put a plain object in a union's `of`, write an array's element
  type inside the array (`type: [X]`) rather than beside
  `type: 'Array'` or `Schema.Types.Array`, and check that every schema
  or type you import there is defined where you use it.
- **A stage can no longer replace `ctx.inputs` or `ctx.ambient`.** The
  lifecycle spreads a `preAuthorize`, `loadResources` or `finalAuthorize`
  result over the context, so one with an own `inputs` or `ambient` key
  replaced the sanitized inputs or the trusted ambient for every later
  stage, unvalidated: a loader that spread a stored record with a field
  of that name handed it on as validated input. The types caught a
  replacement of another type, not one of the same type. Now such a
  result is a compile error, `loadResources contributes ctx.inputs, but
  that key is reserved by the lifecycle; rename it`, and at run time a
  `500` (`HipInternal`) before any later stage runs (each part of an
  `HTPipe`-composed stage is checked before the next part runs), as for
  `defer`. `execute`'s result may still have those keys (it is the
  response), but they no longer replace the lifecycle's on the final
  context `responseMeta` and the adapters read. **BREAKING** for a stage
  that returned `{ inputs: { ...ctx.inputs, … } }`, which 1.4.0 accepted:
  return what it adds under a key of its own. The types also model the
  rest of the merge key by key now: a later stage's key replaces an
  earlier one's in a `define*Handler` config, and `execute`'s other
  result keys and `response` do in a functional `responseMeta`'s context,
  also when an `etag` may answer 304 (a `define*Handler`'s included,
  which was typed `any`); **BREAKING** (types only) for code that reads a
  replaced key. **Workaround for older versions:** never return `inputs`
  or `ambient` keys from those stages; pick the fields you need from
  loaded records instead of spreading them.

- **`oneOfRolesIsOneOf` and `roleIsOneOf` no longer substring-match a
  string.** The `hipthrusts/user` role checkers trust their parameter
  types, but principals are often typed `any` (a decoded token, a session
  blob). When the principal's role key held a string instead of an
  array, `oneOfRolesIsOneOf(['admin'])` ran
  `'readonly-admin'.includes('admin')`, a substring match, so a role of `'readonly-admin'`, `'superadmin'` or
  `'not-admin'` passed a check for `'admin'`; `roleIsOneOf` did the same
  when its allowed roles were a string (`roleIsOneOf('readonly-admin')`
  passed a role of `'admin'`). Now `oneOfRolesIsOneOf` returns `false`
  unless the role key holds an array, `roleIsOneOf` returns `false`
  unless the allowed roles are an array and the role is a non-empty
  string, and both compare whole roles with `===`. **Workaround for
  older versions:** upgrade. Until then, don't pass a principal you
  haven't validated to these checkers: validate it where it is decoded,
  and check the role yourself. Read the role key only as an own property
  of the principal (`Object.hasOwn`); for `roleIsOneOf` it must hold a
  non-empty string, and for `oneOfRolesIsOneOf` an array you compare
  with an indexed loop (`Array.isArray`, every index `0…length-1` an own
  property holding a string). Compare against an allowed-roles array the
  same way, never with `includes` on a value you haven't checked. In 1.4.x `oneOfRolesIsOneOf` also walks the allowed
  roles with `for…in` (see the prototype-pollution entry below), so no check on the
  principal makes it safe while prototype pollution is possible.
- **`idOnKeyIs` no longer treats any two objects as the same id.** It
  compared `toString()` results, so two plain objects, or a plain object
  and the string `'[object Object]'`, both gave `'[object Object]'` and
  matched: a principal whose id was an object (a malformed token claim)
  was the assignee of every document whose id was one too. An array also
  matched the id it stringified to (`['abc']` and `'abc'`). Now an id is
  a non-empty string, a finite number, a bigint, or a BSON `ObjectId` or
  `UUID`, compared by string form, and anything else gives `false`.
  **Workaround for older versions:** before calling the checker, check
  that both ids, the record's and the principal's, are own properties
  (`Object.hasOwn`) holding non-empty strings (call `.toHexString()` on
  an `ObjectId` yourself).
- **A polluted prototype no longer supplies a role or id to the
  `hipthrusts/user` checkers.** They read the role and id keys as an own
  property or from a class or model prototype (so hydrated mongoose
  documents and class getters still work), each once, but never from
  `Object.prototype`, `Array.prototype` or `Function.prototype`: with
  `Object.prototype.role = ['admin']` set by a prototype-pollution bug,
  `oneOfRolesIsOneOf(['admin'])({})` passed. They also skip holes in role
  arrays (`Object.prototype[0] = 'admin'` filled `new Array(1)`), no
  longer call the role array's own `includes`, and read an id's
  `_bsontype` and `toHexString` the same way. The checkers' parameter
  types now accept any value at the key (an optional `ObjectId` field,
  say), since it is checked at run time; a key missing from a type that
  declares properties is still an error, while a type that declares none
  (`{}`, `object`, `Record<string, unknown>`), which 1.4.0 rejected, is
  accepted and fails closed at run time (a missing key gives `false`).
  1.4.x's `oneOfRolesIsOneOf` also walked the allowed roles with
  `for…in`, which visits inherited enumerable keys and extra keys on the
  array, so `Object.prototype.x = 'admin'` added `'admin'` to every
  allowed list; it now reads them by index. **Workaround for older
  versions:** as in the two entries above, check roles and ids yourself
  (own properties on both the principal and the record, indexed loops
  over checked arrays) rather than through the 1.4.x checkers.

- **`dtoSchemaObj` no longer drops a schema field named `default`.** It
  removed every key named `default`, not only the `default` option of a
  path: a field of that name was lost from the DTO, and where it was the
  only key of a nested object, the object became `{}`, which mongoose
  reads as `Mixed`, so a sanitizer built from the DTO accepted any value
  there. It now removes `default` only from a path options object (one
  with a `type`, read as mongoose reads it) and refuses, at DTO-build
  time, a config where it can't tell the two apart. **Workaround for
  older versions:** don't name a schema field `default`, or validate that
  path yourself.

### Added

- `authorizationPassed` takes an optional second argument naming the
  stage (`'preAuthorize' | 'finalAuthorize'`), used in the `HipInternal`
  reason.
- `OptionalStagesShape` is also exported from `hipthrusts` (it was only in
  `hipthrusts/types`).
- `HTPipeWithInfer` and `stagesAfter`, and the types `ContextAt` and
  `UnsafeAt`, from `hipthrusts` (see **Changed**: three entry points).
  At run time `HTPipeWithInfer` does what `HTPipe` does, naming itself in
  the argument checks' errors. Its type is the exported
  `HTPipeWithInferFn` interface.
- Type **`HipResponseBody<typeof handler>`**, from `hipthrusts` and
  `hipthrusts/types`: what a handler sends on success, the type its
  `redactResponse` is declared to return (the value before JSON
  serialization: a `Date` is still a `Date`, an `undefined` key is still
  there), for any pipe or `define*Handler` / `defineTrpcProcedure`
  result. It is the 200 body only: not a 304's (none), `responseMeta`'s
  status and headers, or an error's body. It is the redactor's declared
  type, not proof of redaction: a redactor that spreads or passes on a
  value instead of picking fields sends whatever that value holds at run
  time, which can be more than its type names (an annotated pass-through,
  `(u: { id: string }) => u`; a wrapper or annotated variable around a
  pipe's redactor; a pass-through after a kept inferred stage whose
  upstream changed; a conditional spread of a stage: [the
  list](./docs/adapters.md#when-it-is-narrower-than-what-is-sent)), so
  write redactors as allowlists that pick each field, or use
  `RedactResponseWithZod`. It is never narrower than the redactor's
  declared types allow, so a redactor typed in an earlier pipe gives
  `unknown` once any earlier stage is replaced, added or left out
  ([what counts](./docs/adapters.md#a-redactor-typed-in-an-earlier-pipe):
  spreads of pipes, including two whose redactors have the same type
  but whose contexts differ, even only in having an `ambient` or
  `inputs` key, and reuse by reference too); write an allowlist
  redactor in the same call to get a precise type back. It is `unknown` for
  a redactor typed as returning `any` too. With chained redactors, a
  falsy output of the last one is `{}`, and a `string`, `number` or
  `bigint` may be `{}`, as the composed redactor sends it (its own type
  says so). See
  [adapters.md](./docs/adapters.md#the-response-type-hipresponsebody).
- **Typed tRPC output.** `toTrpcProcedure`'s procedure resolves to the
  pipe's `HipResponseBody` (it was `Promise<unknown>`), so a tRPC client
  (`inferRouterOutputs`, which applies JSON serialization itself) infers
  the redacted response, and a procedure with an output parser
  (`.output(schema)`), which didn't compile before, is checked against
  it. No runtime change. (`toNextHandler`'s route still returns
  `Promise<NextResponse>`; apply `HipResponseBody<typeof handler>` where
  you share the body's type.)
- `pnpm bench:types` in the repository: the type-check cost of each
  entry point, for comparing two source trees.
- Types `HipAdapterGate`, `ConfigDepsMet`, `HipPipeState`,
  `HipRedactor`, `HTPipeState`, `PipeResult`, `UncheckedPipe`,
  `HipStagesAfter`, `HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter`
  and `HTPipe_does_not_type_inline_ctx__annotate_it_or_use_stagesAfter_or_HTPipeWithInfer`,
  from `hipthrusts`: the types behind `HTPipe` results and the adapters'
  checks, exported so declaration emit can name them. Their names may
  still change.
- Types `HipPreAuthorizeMustBeSync` (also exported from `hipthrusts`),
  `PreAuthorizeIsSync`, `PreAuthorizeOutIsSync`, `ReturnsPromiseLike` and
  `SyncAuthorizeResult` (the new output constraint of `PreAuthorize`),
  from `hipthrusts/types`.
- Type `HipRedirectCode` (`301 | 302 | 303 | 307 | 308`), from
  `hipthrusts` and `hipthrusts/errors`.
- For custom adapters, from `hipthrusts/http-adapter`:
  - `assertSendableHeaders(headers, source)` throws a `HipInternal` (the
    generic message, with `detail.reason` naming `source` and the problem)
    unless every header name is an RFC 9110 token and every value passes
    the header check described under **Changed**. A value may be a
    string, a number or an array of them.
  - `withSendableHeaders(error)` returns the error to answer with: a
    `HipError` whose headers fail that check (or throw when read), or a
    `HipRedirect` whose URL has a control character or whose code isn't
    a `HipRedirectCode`, becomes a `HipInternal` with it as `cause`; a
    valid `HipRedirect` comes back as a new one whose URL is the encoded
    `Location` value. Apply it after `withKnownErrorKind`.
  - `INTERNAL_ERROR_BODY`, the frozen generic `500` body
    `{ error: 'Internal server error' }`.
  - `makeSentStatusAwareRunner` takes an optional `sentError` function
    next to `sentStatus`: the error behind an error status the adapter
    sent itself after handing the response over, which `finally` then
    gets as `error`.
- `HipReservedContextKey` takes a third
  type argument, the sentence (defaulted, so `HipReservedContextKey<S,
  K>` still names it).

### Changed

Runtime:

- **BREAKING: `inputs` and `ambient` are reserved context keys, as `defer`
  is.** A `preAuthorize`, `loadResources` or `finalAuthorize` result
  with either is a `HipInternal` (`reason: '<stage> returned the reserved
  context key "inputs"'`) and a compile error; `ReservedContextKey` is
  now `'inputs' | 'ambient' | 'defer'`. After `execute`, the lifecycle
  re-applies its own `inputs` and `ambient` (as it did `defer`), so a
  functional `responseMeta` reads them whatever `execute` returns; the
  response is unchanged. The sentences that named a stage whose
  `inputs` / `ambient` replaced the lifecycle's are gone with it.
  ([Security](#security))
- **BREAKING: the `mongoose` peer range is now `>=8 <10`; mongoose 5, 6
  and 7 are no longer supported.** It was `>=5 <10`. The
  `hipthrusts/mongoose` fail-closed checks rely on mongoose internals:
  how it nests sub-schemas behind arrays and Maps, and how it resolves
  `strictQuery`. Those are verified on mongoose 8 and 9 only, and they
  differ on the older majors. On mongoose 5–7 an array of Maps (and on
  5, a Map of Maps) has no typed values, so unknown fields pass even
  through a strict sub-schema, and mongoose 5 and 6 resolve
  `strictQuery` differently. The helpers have no version-specific code
  for them. Upgrade mongoose to 8 or 9 before upgrading hipthrusts.
- **BREAKING: the `hipthrusts/mongoose` hardening can turn working code
  into an error.** A `LoadManyTo` / `LoadOneTo` spec that relied on pruning for
  an optional filter (`status: ctxRef('inputs.query.status')` with no
  `status` in the query) now fails with a `500`: use a selector function
  that leaves the key out. A spec literal that is or holds `undefined`
  (`{ tenant: process.env.TENANT }` with the variable unset) is a
  `TypeError` when `LoadManyTo` / `LoadOneTo` is called. A `ctxRef`
  through a `null` parent is a `500`. A `findByIdRequired` or
  `RequiredTo` id that is a boolean, `NaN`, a `Buffer`, a `Date`, a BSON
  value of another type (`BSONRegExp`, `Code`, `BSONSymbol`, `MinKey`,
  `MaxKey`, `DBRef`, `Timestamp`) or another class instance is now a
  `422`. On a model whose effective `strictQuery` is truthy, a filter key
  the schema doesn't declare is now a `500` where it used to be dropped.
  `LoadScopedTo` / `FindScoped` pass `Model.find` an `$and` filter
  whenever there is a non-empty extra filter.
  `documentFactoryFromForRequest` / `documentFactoryFromForResponse`
  throw a `TypeError` for a sub-schema, at any depth, whose `strict`
  isn't `true` or `'throw'` (including one built while `strict: false`
  was set globally), for a container they can't see into, and for a
  union member, Map value or array element that mongoose made `Mixed`
  without being asked to. Unknown
  fields in the factory's own config,
  including its Maps of plain objects, are now stripped even when the
  global `strict` is `'throw'`; a `Schema` instance built under that
  global keeps `'throw'`.
- **BREAKING: a Promise-returning `preAuthorize` is a compile error.** A
  pipe with one (an `HTPipe`, `HTPipeWithInfer` or `finishPipe` result) is
  refused where it is used, an adapter's argument included, with the
  sentence `preAuthorize must be synchronous (the lifecycle does not await
  it), but a preAuthorize stage returns a Promise; move async checks to
  finalAuthorize`. `defineExpressHandler`, `defineHonoHandler`,
  `defineFastifyHandler`, `defineNextHandler` and `defineTrpcProcedure`
  report the same sentence at the call. A hand-written config given to an
  adapter is refused as every hand-written config is (`pass a pipe to the
  adapter, not an object: …`); given to a core entry point it gets the
  sentence, and one typed with an index signature the exported marker
  type `HipPreAuthorizeMustBeSync`. `PreAuthorize(…)` and
  `PreAuthorizeFrom` / `PreAuthorizeTo` / `PreAuthorizeFromTo` reject it
  too, as does `finishPipe` for the trailing handler's preAuthorize or
  the pipe's own; through `PreAuthorize(…)` and its variants the error
  says the Promise is not assignable to `SyncAuthorizeResult`. (That constraint also rejects an
  object type whose `then` member isn't `undefined`.) A projector whose
  return type is a generic type parameter, or is widened to `object` /
  `boolean | object` (e.g. a `const check: (ctx) => boolean | object =
  async …`), isn't checked at compile time: the Promise is erased from
  the type. The runtime `500` still catches it.
- **BREAKING: every sync stage that returns a Promise fails the request
  with a `500` at runtime**: `extractAmbient`, `extractInputs`,
  `sanitizeInputs`, `preAuthorize` and `redactResponse`. Only
  `preAuthorize` is also a compile error; for the other four the check
  is runtime-only, because a compile-time one rejected correct generic
  code (a handler factory generic over a zod schema). **This can break
  code that worked, with no compile error:** an `async` `extractAmbient`
  or `sanitizeInputs` (e.g. a zod `parseAsync`) whose later stages
  `await ctx.ambient` / `ctx.inputs` answered correctly in 1.4.0 and now
  fails with a `500`. It was fragile: `preAuthorize` saw a Promise
  instead of the inputs, a validation failure became a `500` instead of
  a `422`, and a rejection after an early deny went unhandled. Before
  upgrading, search for `async` on these four stages; migrate by making
  the stage synchronous and moving the async work to `loadResources`,
  `finalAuthorize` or `execute`. **On tRPC, an `async` `redactResponse`
  also worked fully** (the procedure's return awaited it; the HTTP
  adapters sent `{}`), and it is now a `500` too: move the async work
  into `execute`. The same goes for code that calls
  `executeHipthrustable` directly and awaits `response`. Note that
  `redactResponse` runs after `execute`, so by the time this `500` is
  sent, `execute`'s writes have already happened. The check covers any
  thenable, the merged stages of `HTPipe`, a handler `extractInputs`
  chained after an
  adapter's own, and the `PreAuthorizeTo` / `PreAuthorizeFromTo` / `FinalAuthorizeTo`
  / `FinalAuthorizeFromTo` helpers. The `HipInternal` names the stage in
  `detail.reason` (for `onError`; the response body stays generic). A
  native Promise has its rejection marked handled; a lazy thenable (a
  Mongoose `Query`, a Knex builder) is not started, so a query a stage
  returned by mistake never runs.
- **BREAKING: a sync stage helper's projector or slice sanitizer that
  returns a Promise is a `500` too.** `ExtractAmbientTo`, `ExtractInputsTo`,
  `SanitizeInputsTo`, `RedactResponseTo` and their `FromTo` variants
  store the projector's result under a key, and `SanitizeInputsSlices`
  stores each slice's, so the check on the stage's own result missed a
  Promise there. It was stored as the value, and a rejecting one went
  unhandled:
  `SanitizeInputsSlices({ body: async () => { throw new Error() } })`
  answered `200` and left an unhandled rejection. Now a stored value that
  is a native Promise (what an `async` function returns, including a
  Promise subclass or one from another realm) has its rejection marked
  handled and fails the request with a `500`. The `HipInternal`'s
  `detail.reason` names the stage and where the Promise came from:
  `extractAmbient projector returned a Promise (ExtractAmbientTo);
  projectors must be synchronous` (likewise for each helper), or
  `sanitizeInputs slice "body" returned a Promise; slices must be
  synchronous`. How a stored value is told to be a Promise:
  - **A native Promise is recognized by the engine's own check,
    `util.types.isPromise`**, where the runtime has
    `process.getBuiltinModule` to load it (Node 20.16+ and 22.3+, Bun,
    Deno; `node:util` isn't imported, so edge runtimes still load the
    library). The check runs none of the value's code and holds whatever
    the value's realm or prototype, when an app has replaced the global
    `Promise` (zone.js, `global.Promise = require('bluebird')`) before or
    after the library loads, and when a bundler compiles `async`
    functions to generators that call the global `new Promise` (esbuild's
    `supported: { 'async-await': false }`, Babel's
    `transform-async-to-generator`, TypeScript below ES2017; Angular's
    build does this for zone.js apps). The rejection is marked handled
    through the built-in `Promise.prototype.then`, not the value's own
    `then`, so a lazy Promise subclass such as p-lazy isn't started. That
    `then` is taken from a Promise the runtime's own `node:util` made (a
    promisified no-op), or from an `async` function only where that
    function is the engine's own, never from the global `Promise`.
    A Promise whose prototype has a broken `constructor` or
    `Symbol.species` still fails with a `500`, but its rejection can't be
    marked handled.
  - An object that presents itself as a Promise (it is an `instanceof`
    the global `Promise`, or its `Symbol.toStringTag` is `'Promise'`) is
    rejected too, failing closed. Telling that reads its prototype chain
    and its `Symbol.toStringTag`, so a tag getter or a `Proxy` trap it
    defines runs, but none of its methods is called, its `then` and its
    `constructor` included, so a rejection it carries isn't marked
    handled. The exception is an instance of a Promise library installed
    as the global (zone.js's `ZoneAwarePromise`, Bluebird as
    `global.Promise`), which is what `() => new Promise(…)` returns there:
    it is marked handled through that library's own
    `Promise.prototype.then`, since the library reports an unhandled
    rejection to `process.on('unhandledRejection')` listeners itself.
    That library's own `then` is called on nothing else.
  - Without `process.getBuiltinModule` (Node 20.0–20.15, Node 21, Node
    22.0–22.2, a runtime without Node APIs) only that second check runs.
    A native Promise still fails with a `500` and has its rejection
    marked handled, but one whose prototype was replaced (`null`,
    `Object.prototype`) doesn't present as a Promise and is stored
    unchanged. There, in a build that compiles `async` functions to
    generators, the built-in `Promise.prototype.then` can't be told from
    a replacement's, so it isn't used: every stored Promise still fails
    with a `500`, but only an instance of the global `Promise`, as it is
    or as it was when the library loaded, has its rejection marked
    handled. A native Promise from another realm, and one from
    `fs.promises` where the app replaced the global before the library
    loaded, stays unhandled and crashes the process under the default
    `--unhandled-rejections=throw`.
  - A global `Promise` whose getter throws doesn't change this: a value
    that presents as a Promise still fails with a `500`.

  Only those are rejected here: any other thenable stored under a key,
  such as Fastify's `reply` or a Mongoose `Query`, is stored unchanged as
  in 1.4.0, and its `then` is never called. A value whose type can't be
  read without a throw (a revoked `Proxy`, a `Proxy` that throws on
  unknown keys) isn't a Promise either, and is stored unchanged too.
  **This can break code that worked, with no compile error:** an `async`
  projector whose stored Promise later stages awaited now fails with a
  `500`; migrate it the same way as an `async` stage. Two gaps remain,
  because the check reads only the stored value itself:
  - a Promise nested deeper, such as
    `ExtractAmbientTo(() => ({ p: fetchUser() }), 'user')` or a key of an
    object a stage built itself, isn't caught. It's stored as is, and if
    it rejects the rejection is unhandled, which crashes a Node process
    under the default `--unhandled-rejections=throw`;
  - a non-native eager thenable, such as a Bluebird promise, isn't
    rejected unless it presents itself as a Promise, and its rejection
    isn't marked handled: telling an eager thenable from a lazy one
    would mean calling its `then`.
- **BREAKING: values that are never a pass now fail an authorization
  stage.** If
  `preAuthorize` or `finalAuthorize` returns an iterable (an array, even
  an empty one; a `Map` or `Set`; a generator object; an effect-library
  `Effect` value) or an `Error` (returned instead of thrown), the request
  fails with a `500`. Before, each of these passed, whatever it held, so
  the stage could never deny. (A `finalAuthorize` that returns query rows
  passed for zero rows too: return `rows.length > 0`, or `{ rows }`.)
  Any other object that isn't plain is a `500` too (see the next entry).
  `PreAuthorizeTo`,
  `PreAuthorizeFromTo`, `FinalAuthorizeTo` and `FinalAuthorizeFromTo`
  store the projector's value under a key instead of spreading it, so
  there an array, `Map` or `Set` still passes; only a returned `Error`
  is a `500`. (`PreAuthorizeFrom` / `FinalAuthorizeFrom` return the
  projector's value as the stage result, so the rule applies to them.)
- **BREAKING: an authorization stage passes only with `true` or a plain
  object, and denies only with a falsy value.** Any other result is a
  `500`: an object whose spread would lose something (a class instance
  with methods, getters or other members on its prototype, a `Date`, a
  `RegExp`; arrays, `Map`s and `Error`s as above), which passed with only
  its own enumerable keys spread into the context, so a getter or method
  of its class was `undefined` to the stages after it; and a truthy value
  that isn't an object (a string, a number, a function), which denied.
  The types refuse a truthy string or number; they can't tell a class
  instance (or a `Date`) from a plain object, and they accept a function,
  so those compile and are a `500`. A class instance whose data is all
  own, enumerable fields (its prototypes hold nothing but `constructor`)
  still passes, as does a plain object from another realm (a `vm`
  context, or the host realm under Jest's `node` environment), a frozen
  or a null-prototype one: their spread loses nothing. The `*To` /
  `*FromTo` helpers store the projector's value under a key, so they keep
  their rules.
- **BREAKING: a stage result the lifecycle spreads must be a plain object
  or falsy.** `loadResources`'s result, a chained `extractAmbient`'s or
  `extractInputs`'s (in `HTPipe`, each one's result is spread into the
  next one's input and the merged output), the handler `extractInputs`
  that an HTTP adapter merges over its canonical `{ params, query, body,
  headers }` (and tRPC over an object input), and a sanitizer output
  carrying the `UNSAFE_SLICES` remainder are spread into an object. A
  class instance with methods or getters (an ORM document a loader
  returned as the whole result), a `Date`, a `Map`, an array or a truthy
  string lost what it held there: a class's getters, a `Map`'s entries,
  an array's shape, a string turned into `"0"`, `"1"`, … keys. Each is
  now a `500` whose reason names the stage, with one exception: a handler
  `extractInputs` that returns a JSON-shaped non-object, an array or a
  primitive (as `extractInputs: ({ body }) => body` passes a client's `[1]`
  or `"x"` through), fails as bad inputs (`422`, `onError` kind
  `badInputs`), as in 1.4.0; a class instance, a `Map` or a `Date` there
  is a `500`. A falsy result is still "nothing", and a class instance
  whose data is all own, enumerable fields, or a plain object from
  another realm, is spread as before. The
  types accept each of these (they give the context the result's keys,
  which the spread doesn't), so they compile and are a `500`. `execute`'s
  result isn't checked: it is the response, and a class instance is
  normal there (see `responseMeta` in
  [docs/adapters.md](./docs/adapters.md)).
- **BREAKING: `HTPipe`, `HTPipeWithInfer`, `finishPipe` and the adapters
  check their arguments at run time.** Each throws a `TypeError`, when it
  is called, for an argument (an adapter: its handler) that is `null`,
  `undefined`, an array, a function or a primitive; for a key that is
  neither a stage (`extractAmbient`, …, `etag`, …) nor `responseMeta`;
  for a stage that isn't a function (`null`, a string, an object;
  `undefined` is no stage, as the types take it); and for a
  `responseMeta` that is neither an object nor a function (a number, an
  array, and an object the adapters can't read a `status` and `headers`
  from: a Promise or other thenable, a `Map`, a `Set`, a `Date`, a boxed
  primitive such as `new Number(5)`, a typed array; a class instance, or
  an object with a prototype of defaults, is fine: the adapters read its
  `status` and `headers`). The message names the entry point, the
  argument and the key, with the types' sentence (for a misspelt key, the
  closest stage: `did you mean finalAuthorize?`; for an adapter option
  such as `finally`, to pass it as the adapter's second argument). An
  adapter's handler or `finishPipe`'s pipe that is `undefined` says to
  check that the pipe is exported and imported (an import cycle can leave
  it undefined). The types already refuse each of these, so this only
  affects plain-JS callers and casts. Most failed open before: a misspelt stage
  (`finalAuthorise`) or a bare stage function was ignored, so its check
  never ran, and `null` was a stage's absence. An extra key that isn't a
  misspelt stage (a `description`) was harmless at run time; the types
  already reject it, and it now throws too. `HTPipeWithInfer` is now its
  own function (it calls `HTPipe`'s), so its errors name it.
- **BREAKING: `authorizationPassed` can throw.** The exported helper now
  throws `HipInternal` for a thenable, an iterable, an `Error`, any other
  object whose spread would lose something (a class instance with
  methods or getters, a `Date`; one whose data is all own, enumerable
  fields passes), and a truthy value that isn't an object, where
  it used to return `true` for the objects among them and `false` for the
  rest.
- **BREAKING: header names and values are checked before they're sent**, so a few
  responses that went out in 1.4.0 are now a `500`. Every HTTP adapter
  now requires a header name to be an RFC 9110 token, and a value to
  hold only HTAB, U+0020–U+007E and U+0080–U+00FF (no CR, LF, other C0
  control character or DEL). That applies to `responseMeta` and error
  headers alike. Express and Fastify enforced this already (through
  Node). What's new: on Hono and Next.js, a value with a control
  character other than CR, LF or NUL (e.g. U+0001) now fails, where the
  `Headers` class let it through.
- **BREAKING: the adapters check a `HipRedirect` URL and encode it
  themselves.**
  Every HTTP adapter (Express under `delegateErrors` too) now builds the
  `Location` value:
  - A URL with a control character (U+0000–U+001F, HTAB included, or
    U+007F) is the generic `500` with no `Location`, and `onError` gets a
    `HipInternal` whose `cause` is the `HipRedirect` (under
    `delegateErrors`, your error middleware gets it). In 1.4.0 Express
    percent-encoded such a character, Next.js encoded it or (CR, LF,
    HTAB) stripped it, Hono sent HTAB, U+0001 or DEL as it was and
    answered CR, LF or NUL with its plain-text `500`, and Fastify sent HTAB
    and answered the others with a `500` carrying Node's
    `ERR_INVALID_CHAR` message.
  - Every character above U+007E is percent-encoded as UTF-8 (a lone
    surrogate as U+FFFD), and the rest of the URL, an existing `%XX`
    escape included, is left as it is. So every adapter sends the same
    `Location` for those characters in the path, query and fragment:
    `new HipRedirect('/search?q=日本')` sends
    `/search?q=%E6%97%A5%E6%9C%AC`, as Express, Hono and Next.js did in
    1.4.0. A non-ASCII host differs: Next.js IDNA-encodes it
    (`https://日本.jp/x` sends `https://xn--wgv71a.jp/x`), while Express,
    Fastify and Hono send `https://%E6%97%A5%E6%9C%AC.jp/x`. What
    changes: Fastify and Hono sent a Latin-1
    character such as the `é` of `/café` as a raw byte, and now send
    `/caf%C3%A9`, and Hono no longer encodes an existing escape again
    (`/a%20b/日本` was sent as `/a%2520b/%E6%97%A5%E6%9C%AC`). Fastify's
    `500` for a character above U+00FF is under **Fixed**.
- **BREAKING: `HipRedirect` takes only `301`, `302`, `303`, `307` and
  `308`.** Its
  `redirectCode` parameter and property are typed with the new
  `HipRedirectCode` (`301 | 302 | 303 | 307 | 308`), so passing another
  number literal, or a value typed `number`, is a compile error. At
  runtime the constructor throws a `RangeError` for any other value, so
  a stage that builds one fails with the generic `500` and no `Location`,
  on every adapter. So does an object that passes `instanceof
  HipRedirect` with another code, which only happens past the
  constructor (`onError` gets a `HipInternal`). In 1.4.0 the code wasn't
  checked: Express sent the code as given (`300`, `304`, even `999`),
  Fastify and Hono sent `300` or `304` as given and answered `999` with a
  `500` that still carried the `Location`, and Next.js redirected with
  `302` instead of any code other than the five.
- **BREAKING (Hono): a `Content-Type` in `responseMeta` now wins over
  `application/json`**, as on Express and Next.js. In 1.4.0 Hono's JSON
  body went out as `application/json` whatever `responseMeta` set.

Types:

- **`HTPipe` and `finishPipe` are re-typed on a flat "pipe state".**
  Types only; runtime is unchanged. Each `HTPipe` argument is converted on
  its own into a record of what each stage contributes and what each
  stage's context annotation requires, and a pipe's type is the left fold
  of those records. A result carries it as a phantom type
  (`HipPipeState`), so piping a result again reuses it. This replaces the
  pairwise merge types and the fixed overloads, which typed at most 8
  arguments: `HTPipe` now takes any number of arguments and checks all of
  them. A spread of an array (`HTPipe(a, b, ...rest)`, whose element count
  the types don't know) is an error, where 1.4.0 gave TS2556, and the
  result of such a call is marked, so spreading it into a handler is an
  error too (it compiled in 1.4.0); a spread tuple, `...([x, y] as const)`,
  is folded like separate arguments.
- **BREAKING: three entry points.** Each checks the same things with the
  same sentences, and runs as `HTPipe`:
  - `HTPipe(a, b, …)` assembles fragments whose stages have declared types
    (the helpers, annotated stages, `HTPipe` and `stagesAfter` results),
    and infers nothing. An unannotated inline stage in an `HTPipe`
    argument is an error (1.4.0 typed it `any`); rename the call to
    `HTPipeWithInfer`.
  - `HTPipeWithInfer(a, b, { … })` (new) also gives an unannotated stage
    its `ctx` from the arguments before it (and its own fragment's
    earlier stages), up to 16 arguments; it is typed as `HTPipe(a,
    stagesAfter(a, b), stagesAfter(HTPipe(a, b), c), …)` would be. Past
    the 16th argument, an inline `ctx` is the empty type
    `HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter`,
    so reading from it is an error that says what to do. After an error at
    the call, its result says so where it is used, rather than what its
    inline stages lack once tsc types it without them. As in `HTPipe`, a
    later argument's stages are added to the earlier ones', and its
    `responseMeta` replaces theirs: `HTPipeWithInfer(pipe, { responseMeta
    })` answers with the new one alone (the pipe's `status` and `headers`
    aren't merged into it).
  - `stagesAfter(pipe, { … })` (new) types the stages written after `pipe`
    from it and returns them unchanged, a fragment with declared types:
    `HTPipe(pipe, stagesAfter(pipe, { … }))`. It checks nothing `HTPipe`
    doesn't (its stages' problems are reported at its call and at the
    `HTPipe` argument), and after an error in it the result says so where
    it is used. Its result holds only those stages, so on its own at an
    adapter, or as `HTPipe`'s first argument, it is an error, and its
    first argument must be a pipe or fragment. `ContextAt<typeof pipe,
    'finalAuthorize'>` and `UnsafeAt<typeof pipe>` (new) name the contexts
    it gives a stage, for annotating one by hand.

  How an inline stage is typed (in `HTPipeWithInfer`, `stagesAfter` and
  `finishPipe`'s pipe argument): the first unannotated extractor's or
  sanitizer's parameter is `unknown` where 1.4.0's `HTPipe` made it `any`
  (reading it unannotated is an error); one after another of its kind
  gets what that one returns, as the lifecycle passes it on (a sanitizer
  the output, `{}` if it is falsy; an extractor the output, typed alone,
  though the lifecycle spreads it over the raw request), and a redactor
  after another one gets that one's output with a falsy one as `{}` (it
  was typed with the falsy value). A functional `responseMeta` gets the
  final context, as in `finishPipe`'s handler (1.4.0's `HTPipe` left it
  implicitly `any`, and rejected an argument with only a `responseMeta`).
  After a stage that may leave a key out (a loader returning `{ doc }` or
  `undefined`), an inline stage's context is a union whose members without
  the key have it as optional `undefined`, as TypeScript types a
  conditional's object literals: `c.doc?.owner` compiles (it was TS2339 in
  1.4.0's `finishPipe`, which keeps the plain union, where `'doc' in c`
  narrows). An inline stage sees a sanitizer output's declared keys only,
  not its index signature (annotate the stage to read another key). A
  misspelt stage key, or a stage that isn't a function, in an inline
  stages object gets the sentence `HTPipe` gives, where tsc's TS2561 or
  TS2322 named the internal template type.
- **One-sentence errors.** For an `HTPipe` / `finishPipe` result, the
  adapters (and `executeHipthrustable` / `withDefaultImplementations`)
  report the handler's first problem as a sentence: `Argument of type '…'
  is not assignable to parameter of type '{ hipthrusts_error: "hipthrusts:
  finalAuthorize reads ctx.doc, but no stage that runs before
  finalAuthorize provides it"; }'`, where they reported
  `HipDepNotMet<'finalAuthorize', 'doc'>` (or an unreadable `never`).
  Problems no other fragment can fix, piped later or in front, are
  reported at the `HTPipe` call instead, on the argument that brings them
  (TS2345, with the sentence in the parameter type), or on the `HTPipe`
  name (TS2684) for an argument typed `never`, a union-typed argument and,
  past 16 arguments, the problems above; the rest where the pipe is used.
  An argument typed by a type parameter (a generic helper forwarding its
  fragment) isn't checked at the call. A failed call's result keeps the
  problem (as a type-only `hipthrusts_broken_pipe` key, which a spread
  keeps), so wherever it is used the sentence is reported again:
  `toExpressHandler(HTPipe(…))` shows it twice. Every sentence, and where
  it is reported, is in the tables in
  [docs/composition.md](./docs/composition.md#type-troubleshooting).
- **BREAKING: an adapter takes only a pipe.** `toExpressHandler`,
  `toHonoHandler`, `toFastifyHandler`, `toNextHandler`, `toTrpcProcedure`
  and the adapter factories take an `HTPipe`, `HTPipeWithInfer` or
  `finishPipe` result, or a `define*Handler` / `defineTrpcProcedure`
  result. A config written by hand (a literal, a declared object) and a
  pipe whose stages were changed afterwards (a spread override,
  `Object.assign`, a stage left out by destructuring) are a compile error
  at the argument: `pass a pipe to the adapter, not an object: wrap it in
  defineExpressHandler({ … }), or in HTPipe({ … }) if its stages are
  annotated` (each adapter names its own define function), and for a
  changed pipe a sentence that names the stage: `a pipe whose execute was
  replaced by a spread or Object.assign is no longer checked as a pipe:
  HTPipeWithInfer(pipe, { execute }) would add a second one; leave it
  out: const { execute: _, ...rest } = pipe; HTPipeWithInfer(rest, {
  execute })` (an `HTPipeWithInfer` argument adds a stage, it doesn't
  replace the pipe's).
  A spread that keeps the pipe's stages (`{ ...pipe }`, `{ ...pipe,
  responseMeta }`, over a pipe with a `responseMeta` or without) is still
  the pipe.
  1.4.0 checked such a config per stage with the `HipDepNotMet` /
  `HipReservedContextKey` markers and typed an unannotated stage's
  parameter `any`, so nothing it read was checked: `toExpressHandler({
  ...config, finalAuthorize: (c) => c.doc?.ownerId !== 'mallory' })`, of
  a hand-written config or a `define*Handler` result (not of an `HTPipe`
  result, whose spread 1.4.0 already refused), compiled with no stage
  loading a `doc`, and passed everyone; and the
  per-stage checks accepted an index-signature context, a key read as
  present that a result may lack (`{ principal } | {}`), and a functional
  `responseMeta` reading a key nothing provides. Each of those forms
  needed its own copy of the checks; a pipe has them once. At run time
  nothing changed: the adapters run a plain object as before.
- **BREAKING: a hand-written config given to a core entry point**
  (`withDefaultImplementations`, `executeHipthrustable`) **gets `HTPipe`'s
  checks**, as `HTPipe(config)` would, with the same sentences (reported
  at the argument), where 1.4.0 checked it per stage with the markers. A
  key that is neither a stage nor `responseMeta` (a route table's
  `description` or `path` kept next to the stages, which the lifecycle
  ignores as it would a misspelt stage) is an error: keep such data
  beside the handler (`{ path, handler }`). A config typed with an index
  signature keeps the per-stage checks.
- **BREAKING: stricter checks, each matching runtime.** Each can stop code
  that compiled in 1.4.0 from compiling; each sentence is in
  docs/composition.md. The checks now refuse:
  - a stage reading a key that only a *later* stage of its kind
    contributes, or that a stage of a later kind replaces (a
    `loadResources` returning `principal: 'anon'` after a `preAuthorize`
    providing a `User`: the stages after it see the string; 1.4.0
    intersected the two), also after a stage typed `X | undefined` or
    `X | null`, whose object members contribute their keys, and in a
    `finishPipe` pipe after a trailing stage of a later kind;
  - a key nothing provides that a stage declares as `any`, or that
    `preAuthorize` declares as `unknown` (always `undefined` at runtime),
    also in a pre-built `finishPipe` trailing stage; a stage that reads a
    key as `any` (a helper's context, such as `PojoToValidated`'s, now
    `unknown` there) no longer erases another stage's requirement of that
    key's type;
  - a key that only some results of an earlier stage have, read by a stage
    that declares it non-optional (or without `| undefined`): a
    conditional load (`{ doc } | {}`), a loader typed `{ doc } |
    undefined`, `| null` or `| true`, or written `id && { doc }` (the
    lifecycle reads a result that isn't an object as `{}`), an authorizer
    typed `{ scope } | true` (`true` passes but provides nothing), a
    sanitizer whose output is a union (a zod `discriminatedUnion`,
    `z.union`, `.or()`, `SanitizeInputsSwitch`), and a key some of two
    composed extractors' results have (`session && { readOnly }`; the
    composed extractor reads each result as `result || {}`; 1.4.0 accepted
    this with the falsy extractor second), including the first sanitizer
    reading a key only some `extractInputs` results have (`dryRun && {
    dryRun }`; the adapters spread a falsy result as `{}`). 1.4.0's
    `HTPipe` accepted all of these (its `finishPipe` rejected the loader
    forms). Declaring the key optional isn't enough for a deny check:
    `(c: { blocked?: boolean }) => !c.blocked` compiles and still passes a
    request without it; write `c.blocked === false`. An authorization
    stage's falsy result denies, so its `R | undefined`, or `token && {
    principal }`, still provides `R`'s keys. A reader typed with a
    sanitizer's union output, one narrowing by the discriminant, and an
    optional reader of a member's key compile;
  - a key an earlier stage of the same kind provides with an incompatible
    type (that stage's value is what the later one sees), and a later
    `extractAmbient` / `extractInputs` reading a key an earlier one
    returns with another type (`isAdmin: header ?? 'false'` before `(raw:
    { isAdmin: boolean })`: the later one gets the earlier one's output
    spread over its input);
  - the first `sanitizeInputs` reading a key that `extractInputs` returns
    with another type (`{ force: raw.query.force }` before `(u: { force:
    boolean })`, where `?force=false` passed the truthy `'false'` on),
    also a key only some results have (compared where it is set) and one
    only the sanitizer input's index signature covers;
  - a second `execute`'s needs (piped `execute`s all get the same context,
    so the second can't read the first's result);
  - a chained `redactResponse` whose input doesn't accept the previous
    one's output, in any arrangement (the old types missed it across 5
    fragments), and an `execute` result typed as a union one member of
    which `redactResponse` doesn't take (`() => Doc | null` before `(u:
    Doc) => …`; the lifecycle passes whichever one `execute` returned);
    after a pipe with its own `execute`, a `finishPipe` trailing redactor
    reading a key that `execute` doesn't return (its input was read as the
    trailing handler's `execute` result);
  - an `async` `preAuthorize` piped after stages whose context types
    contradict each other;
  - an authorizer that may return a string or a number other than `''`
    and `0` (at run time such a result is a `500`), or that is typed as
    returning an array, `Map`, `Set`, `Error` or another iterable or
    thenable object (`c.user.roles.length > 0 && c.user.roles`; the
    lifecycle fails every request such a result passes with a `500`);
  - a union-typed handler given to an adapter, unless every member passes
    (the merged view could let one member's stage cover for another's
    missing one: `toExpressHandler(flag ? withChecks : withoutChecks)`);
  - an argument typed `never` (including an intersection that reduces to
    `never`), wherever it is: it made the whole result `never`, which every
    adapter accepts; and a handler typed `never` given to an adapter, a
    `make*HandlerFactory` converter, `executeHipthrustable` or
    `withDefaultImplementations`;
  - a `preAuthorize` whose context parameter is typed as a non-object
    (`(n: number) => …`; the other stages' were already rejected);
  - a pipe result spread at an adapter with a key that is neither a stage
    nor `responseMeta` (`toExpressHandler({ ...pipe, finalAuthorise })`, a
    misspelt stage, which the lifecycle never calls; 1.4.0 accepted it);
  - a key read from a value typed with an index signature: a redactor
    reading `execute`'s `Record<string, string>` result, a chained
    sanitizer or redactor reading the previous one's, a stage reading a
    key of an index-signature value in its context (`ctx.inputs.tags.kind`
    with `tags: Record<string, string>`), and a stage reading as required
    a key of `ctx.inputs` only the sanitizer output's index signature
    covers. Declare the key (`{ out: string } & Record<string, string>`),
    or read the value as an index signature (`(u: Record<string, string>)
    => u.out ?? ''`);
  - an optional key under `ctx.ambient` or `ctx.inputs` that no extractor
    or sanitizer provides (`(c: { ambient: { reqId: string; blocked?:
    boolean } }) => !c.ambient.blocked`: the lifecycle builds those objects
    from the stages' results, so the key is always `undefined`). Two forms
    1.4.0 accepted reach it with deny-safe code, and are refused for
    consistency: a conditionally included extractor (`HTPipe(ReqId, flag ?
    UserExt : {}, …)`, typed `{}` by TypeScript; make the extractor
    definite and its result conditional, `{ extractAmbient: (raw) => ({
    user: flag ? raw.req.user : undefined }) }`), and a stage typed with a
    shared context type that declares keys this pipe's extractors don't
    return (declare what the stage reads, `ambient: Pick<AppAmbient,
    'reqId' | 'user'>`). A key some result of an extractor has, or that an
    index signature covers, is provided. Only these two lifecycle-built
    keys are checked a level down: a loaded `doc: { archived?: boolean }`
    that the loader's type leaves out is compared by tsc as before;
  - a `*To` / `*FromTo` helper, or zod's `PojoToValidated`, called with a
    key typed as a union (`(key: 'suspended' | 'archived') =>
    LoadResourcesTo(load, key)`): it stores under the one key it is given,
    but was typed with both, so `(c: { suspended: boolean }) =>
    !c.suspended` read `undefined` and passed a request flagged under
    `archived`. Its result is now one object per key (`{ suspended } | {
    archived }`); a single-key call is typed as before. (1.4.0 accepted
    the `ExtractInputsTo` / `ExtractInputsFromTo` and `RedactResponseTo` /
    `RedactResponseFromTo` forms.);
  - the same for hipthrusts/mongoose's `LoadManyTo`, `LoadOneTo`,
    `LoadByIdRequiredTo`, `LoadDocByIdRequiredTo`, `LoadScopedTo` and
    `FindScoped` (`(k: 'blockedByOrg' | 'blockedByUser') => LoadOneTo(Block,
    k, spec)` let `(c: { blockedByOrg: Block | null }) => !c.blockedByOrg`
    pass a request whose block was stored under `blockedByUser`): a
    union-typed key no longer types the result as holding every key. A
    `FindScoped` called with one is refused, since its own `execute` reads
    every key; use `LoadScopedTo` and an `execute` that reads each key
    optional. (1.4.0 has the same hole.);
  - a `preAuthorize`, `loadResources` or `finalAuthorize` result typed with
    a template-literal pattern key (`` Record<`flag_${string}`, boolean>
    ``, or a `*To` helper's result for a key typed `` `flag_${string}` ``),
    which counted as providing every key that fits the pattern: make the
    factory generic in its key (`` <K extends `flag_${string}`>(key: K) =>
    LoadResourcesTo(load, key) ``);
  - a `SanitizeInputsSlices` (or `SanitizeInputsSlicesWithZod`) chained
    after a whole-object sanitizer: at runtime it returns only its own
    slices, but the types (1.4.0's too) kept the earlier output's other
    keys, which are now dropped from `ctx.inputs`;
  - an `etag` stage added to a pipe (`{ ...pipe, etag }`, `Object.assign`,
    a generic helper; 1.4.0 rejected `etag` in an `HTPipe` fragment but
    accepted these whatever they returned or read): a result that can't
    be an entity-tag, a key nothing before it provides, a required
    parameter the lifecycle never passes, and a value that isn't a
    function, also when it replaces the pipe's own etag;
  - a stage replaced by `Object.assign({}, pipe, { preAuthorize: f })`
    with an `f` that requires two arguments or isn't a function (the stage
    is typed as the pipe's stage and `f` at once).
- **BREAKING: index-signature types the checks can't read are refused.**
  Each lets a stage run without what it reads (1.4.0 rejected some of
  these with raw text, and accepted the rest):
  - a stage's context parameter typed with an index signature, whatever
    its values (`(c: Record<string, boolean>) => !c.blocked` reads any key
    as set; `Record<string, unknown>`, `Partial<Record<string, boolean>>`,
    a template-literal or number index require nothing), also a zod
    `.passthrough()` schema's type. Write `(c: { blocked?: boolean }) =>
    c.blocked === false`, `(c: object) => …` for a stage that reads no
    key, and drop `.passthrough()` from a zod context schema. A context
    typed `any`, or `Record<string, any>`, still opts out; an index
    signature nested inside the context (`inputs: Record<string, string>`)
    is unaffected. A context parameter typed as an array gets its own
    sentence;
  - a fragment typed with an index signature (`Record<string, F>`, also
    with stages declared next to it): it may hold a function under any
    stage key, which the lifecycle calls although the types can't see it.
    Type it `{ preAuthorize?: G }`;
  - a `preAuthorize`, `loadResources` or `finalAuthorize` result typed
    with an index signature (it was already rejected, as shadowing the
    reserved `defer`) gets its own sentence. A `Record<string, never>`
    member (typescript-eslint's empty object type) is now read as `{}`:
    `Promise<{ doc } | Record<string, never>>` compiles with a reader that
    declares `doc` optional;
  - a key of `ctx.ambient` or `ctx.inputs` a stage reads as optional that
    the stages before it have only through an index signature whose values
    it doesn't take (`extractAmbient: (): Record<string, boolean>` read as
    `ambient: { user?: { role } }`): tsc doesn't compare an index signature
    with an optional key, but at run time the key may be there, a
    `boolean` (1.4.0 accepted it);
  - two extractors of a kind of which one returns an index-signature type
    and the other a key that type doesn't allow (`Record<string, boolean>`
    beside `{ reqId: string }`): their merged result has a type no value
    has. Return the index-signature type under a key. (The merge also
    keeps the other result's declared keys now, which it dropped.)
- **BREAKING: a handler whose fragments can't be checked can no longer be
  run.** Every adapter, `make*HandlerFactory` converter,
  `executeHipthrustable` and `withDefaultImplementations` rejects an
  `HTPipe` or `finishPipe` result that has a fragment typed `any` (1.4.0
  accepted it), or whose checks depend on a type parameter. `HTPipe`
  itself still accepts both, so a generic helper that *returns* the pipe
  compiles, and its result is checked where it's used:
  ```ts
  // compiles; toExpressHandler(withAuth(frag)) checks frag's concrete type
  const withAuth = <T extends object>(frag: T) => HTPipe(San, Pre, frag);
  // rejected: inside the function, the pipe's checks can't see what T
  // brings, and nothing checks the handler afterwards (a finalAuthorize
  // reading ctx.principal?, which nothing provides, answered 200)
  function route<T extends object>(frag: T) {
    return toExpressHandler(HTPipe(San, Pre, frag, Tail));
  }
  ```
  This also rejects a stage whose context parameter is typed by the
  function's type parameter (`(c: C) => …`). A type parameter inside a
  contribution that no stage reads (`{ doc: D }`), or a sanitizer's
  generic output that no stage reads, doesn't stop the check. To migrate:
  give an `any` fragment its real type; make a generic helper return the
  pipe (or the `finishPipe` result) and adapt it where it's called; or,
  knowing the check is skipped, cast the finished handler
  (`toExpressHandler(pipe as any)`). The result of an `any` fragment
  carries a type-only `hipthrusts_unchecked` key, which a spread, a
  re-pipe and `Object.assign` keep.
- **BREAKING: stage and fragment shapes whose checks kept failing open are
  refused.** Each compiled in 1.4.0, and each took a lot of type machinery
  to check that kept letting a stage run without what it reads in some
  arrangement. Each is now an error at the `HTPipe` or `finishPipe` call,
  on the argument, with a sentence that names the rewrite (the valid code
  each one rejects is kept in `test/refused/`):
  - **a stage that may be undefined**: an optional key (`{
    finalAuthorize?: F }`), `F | undefined`, a `Partial<…>`, or `{
    finalAuthorize: flag ? check : undefined }`. Branch inside it, `(c) =>
    (flag ? check(c) : true)`: per stage, in a form whose type keeps what
    the stage may contribute (TypeScript types `flag ? x : {}` as `{}`
    when `x`'s type is a subtype of it), `true` for an authorizer,
    `undefined` for `loadResources` and `etag`, `{}` for `extractAmbient`
    with its result declared with the keys optional, `raw` for
    `extractInputs` and the input for a `sanitizeInputs` after another
    one, each with its result type declared, the input for
    `redactResponse`; a first `sanitizeInputs`, which has nothing to pass
    on, chooses between two whole pipes. A required stage of a pipe result
    replaced by a spread with one that may be undefined (`toExpressHandler({
    ...pipe, finalAuthorize: flag ? f : undefined })`) is reported at the
    adapter;
  - **an argument that may be `undefined` or `null`** (`HTPipe(San, Pre,
    flag ? Fin : undefined, Tail)`; 1.4.0 rejected it with raw text);
  - **an argument typed `{}`** (or `object`): TypeScript types `flag ?
    fragment : {}` as `{}` when the fragment isn't an object literal,
    which hides its stages. An empty fragment does nothing: leave it out.
    (This replaces the note that a "no stage provides it" sentence ended
    with after such an argument.);
  - **a stage typed as a union of functions** (`{ finalAuthorize: flag ? f
    : g }`): write one function that branches (`(u, c) => …` for
    `redactResponse`, `(raw) => …` for an extractor, `(u) => …` for
    `sanitizeInputs`);
  - **a union-typed fragment** (`HTPipe(San, flag ? asAdmin : asMember,
    …)`, also a union of two pipe results, and a `finishPipe` pipe or
    handler typed as a union), at the argument and on the `HTPipe` name.
    A union of whole handlers given to an adapter (`toExpressHandler(flag
    ? pipeA : pipeB)`) still compiles, and each member is checked;
  - **a context parameter that is optional or a union type** (`(c?: Ctx)
    => …`, `(c: Ctx | undefined) => …`, `(c: A | B) => …`, also with a
    non-object member): type it as one object type, with the keys that may
    be missing optional. Still compiles: an inline stage, whose parameter
    is typed with the context `HTPipe` gives it (a union after a loader
    typed `{ doc } | {}`, which the stage narrows), and an optional
    parameter with no keys (the stage of an `HTPipe` result that reads
    nothing). A union of non-objects (`(c: boolean) => …`) is reported as
    a context not typed as an object;
  - **a stage typed `any`** (`{ finalAuthorize: anyValue }`). (A whole
    fragment typed `any` is still accepted by `HTPipe` and rejected where
    the pipe is run, as above.)

  A functional `responseMeta` is refused in these shapes too (may be
  undefined: `branch inside it, (c) => (flag ? meta(c) : {})`; a union of
  functions; typed `any`; an optional or union context parameter, except a
  union whose members all declare `response`, which is how a reader
  narrows the `etag` 304 case). An object `responseMeta`, optional or not,
  isn't a stage. Union-typed *data* is unaffected: a stage that returns a
  union, a sanitizer whose output is a union, an `execute` result typed as
  a union. Two kinds of union are read as one type and not refused:
  TypeScript types `flag ? withETag : Pipe` as `Pipe`'s type when one is a
  subtype of the other, and the checks read a union whose members are
  assignable to each other (two functions, one of which reads an optional
  key the other doesn't declare) as one type. A hand-written config given
  to a core entry point gets the same stage refusals, `responseMeta`
  included (1.4.0 accepted them there too), and so does a
  `define*Handler` config, at its call.
- **BREAKING: a functional `responseMeta`'s context is checked** in an
  `HTPipe` or `finishPipe` result against the final context it gets (what
  `execute` got, `execute`'s result's keys and `response`, optional when an
  `etag` may answer 304), and, as for the other stages, a context typed
  with an index signature or not as an object is an error. 1.4.0 checked
  none of these.
- **BREAKING: a `define*Handler` config is checked as `HTPipeWithInfer`
  checks it.** The helpers (`defineExpressHandler`, `defineHonoHandler`,
  `defineFastifyHandler`, `defineNextHandler`, `defineTrpcProcedure`)
  erased the config's type, so the adapter couldn't check it later, and
  typed its stages with contexts of their own. Each is now
  `HTPipeWithInfer` with one argument, the whole handler: its stages are
  typed and checked as there, with the same sentences and refusals, and
  what `HTPipeWithInfer` leaves to the adapter (a missing stage, a key no
  stage before its reader provides, a `responseMeta` that reads what the
  final context lacks) is reported at the call. The one difference is
  what an unannotated first stage gets: `extractAmbient` the adapter's
  raw request, `extractInputs` (or, without one, `sanitizeInputs`) its
  canonical inputs, and a `sanitizeInputs` after an `extractInputs` what
  that returns. The result is a pipe, which every adapter takes (at run
  time, the object itself, as before). 1.4.0 accepted, and each failed at
  runtime:
  - a stage that returns the reserved key `defer` (the lifecycle fails
    every request to such a handler with a `500`);
  - a stage that reads a key no stage before it returns: with no
    `loadResources`, tsc inferred the loader's result from a later
    stage's annotation, so `finalAuthorize: (c: { doc: Doc }) =>
    c.doc.ownerId === …` compiled with no loader (and `(c: { inputs: {
    org: number } })` re-typed the sanitizer's `org`); the same held for
    `ctx.ambient` with no `extractAmbient`;
  - a functional `responseMeta` reading a key the final context lacks: it
    was typed `any`, so `responseMeta: (c) => ({ headers: { 'x-org':
    c.inputs.org } })` after a `preAuthorize` that returned `{ inputs: {
    ownerId } }` compiled and failed with a `500`.

  As in a pipe, a stage may read a key a stage before it returns
  (`execute`, `etag`, `redactResponse` and `responseMeta` may read what
  `finalAuthorize` returns), and these are refused too: an optional key
  that no stage provides, `ctx.ambient` (even an optional key of it) with
  no `extractAmbient`, and an annotated `responseMeta` that reads any key
  after an `execute` typed `any`. The helpers no longer take type
  arguments (given any, `<any>` included, the call says
  `defineExpressHandler takes no type arguments: remove them (the define
  function types the stages)`, its only error), and a
  result adapted inside a generic function whose type parameter its
  checks depend on is refused, as such an `HTPipe` result is: return it,
  and adapt it where it's called. Inside a generic function, a define
  call can't infer through a value its type parameter types (a
  sanitizer returning `parse(i)`, `parse: (u: unknown) => T`): a stage
  that reads it unannotated is an error, `a stage of this
  defineTrpcProcedure call reads a value typed by a type parameter, …`;
  annotate the stages that read it (`execute: (c: { inputs: T }) =>
  c.inputs`). A define call that fails makes its result say so where it
  is adapted (`this defineExpressHandler call has a type error (reported
  at the call), …`).
- **Other type differences.** A stage function on an `HTPipe` result that
  requires nothing takes an optional argument (`(context?: {}) => …`)
  where a zero-parameter stage used to stay `() => …`. A result's
  `preAuthorize` is typed as returning a Promise when one of its stages
  does, and its `redactResponse` takes the context its redactors declare.
  Results print as their stage functions plus `HipPipeState<HTPipeState<…>>`
  (a result's `redactResponse` also carries the type-only
  `HipRedactor<[…]>` brand, an optional key naming the execute result
  and context it was typed against).
  The phantom is a type-only property, so a spread (`{ ...pipe }`) keeps
  it; a result whose stages were changed afterwards (a spread override,
  `Object.assign`, an intersection type) is checked from the stage types it
  now has, plus any problem its `HTPipe` call reported (an inline stage,
  or a `finishPipe` trailing stage, counts as reading every key
  contributed before it, so an override that drops one is an error).
  `finishPipe`'s own stage-local errors (an `async` trailing
  `preAuthorize`, a trailing contribution shadowing `defer`) are reported
  on the `finishPipe` call rather than on the stage. The adapters' type
  parameter is now constrained by `HipAdapterGate<TConf, Shape>`, and the
  core entry points' by `ConfigDepsMet<TConf>`: a generic wrapper that
  forwarded its config to an adapter with the old `PreAuthorizeDepsMet<T>
  & … & HasResponseMeta` constraint no longer compiles (**BREAKING**);
  constrain it with `HipAdapterGate<T, OptionalStagesShape &
  HasResponseMeta>` (all three exported from `hipthrusts`), which checks
  the handler where the wrapper is called. No exported type was removed or
  renamed; `HipTrailingDepNotMet` is still exported from the same places.
- **`finishPipe(pipe, handler)` is typed as `HTPipe(pipe, handler)`**,
  with its trailing stages' contexts typed from the pipe (its runtime
  already was `HTPipe(pipe, handler)`). The handler is checked as `HTPipe`
  checks a fragment, with the same sentences, so a trailing handler typed
  as a union is refused (**BREAKING**: it compiled, and a member without
  the loader its `finalAuthorize` reads ran the stage without the key); a
  trailing stage that replaces a key the pipe provides is what the stages
  after it see, also when it returns `X | undefined`, and an inline one
  gets the new type; a key only some results of a trailing stage have
  isn't provided to a later stage that declares it non-optional, as in
  1.4.0; for a pre-built trailing stage whose declared context the pipe
  doesn't provide, `finishPipe` returns the pipe, as `HTPipe` does, and
  the adapter reports the sentence, where it returned
  `HipTrailingDepNotMet`; after an error in a `finishPipe` call whose
  handler has inline stages, or whose `responseMeta` isn't a
  `ResponseMeta` or a function returning one, the adapter says the call
  failed (where a bad `responseMeta` also got tsc's raw "Types of property
  'responseMeta' are incompatible" there); a handler typed `any` is
  reported at the adapter as `HTPipe(pipe, anyHandler)` is (1.4.0 rejected
  it with raw text); and a key of the handler that is neither a stage nor
  `responseMeta` gets the sentence, where 1.4.0 gave tsc's TS2561 or
  TS2353 naming the whole handler type. Kept: the handler's
  excess-property check for an extraction or sanitization stage (TS2353
  for `extractAmbient`, `extractInputs`, `sanitizeInputs`), a functional
  `responseMeta` typed with the finished context (its `response` optional
  when there is an `etag`, in the handler or the pipe) and its return
  checked as `ResponseMeta`, and a stage typed `(ctx: any) => …` not making
  later stages' contexts `any`. `PipeContext` and `FinishedContext` are
  unchanged.
- **BREAKING: a `responseMeta` is checked as response metadata**
  wherever it is written (`HTPipe`, `HTPipeWithInfer`, `stagesAfter`,
  `finishPipe`, a `define*Handler` call, a spread over a pipe at an
  adapter), static or as what a function returns, with a sentence naming
  the key: `status` must be a number, `headers` an object of string
  values, and any other key is refused (`responseMeta has a key header,
  which the adapters don't read: they read only status and headers; did
  you mean headers?`), as is a value that isn't an object (a Promise, an
  array, `null`). 1.4.0's adapters checked the value against
  `ResponseMeta`, which refused a wrong `status` or header type but not
  another key (outside a fresh literal); the adapters drop such a key,
  and the `Cache-Control` a misspelt `header` held with it. A declared
  object, or a function's result, with another key compiled in 1.4.0 and
  is now an error: drop the key, or return `{ status, headers }` picked
  from it.
- **An `async` `redactResponse` is a compile error.** A `redactResponse`
  that returns a Promise (or any thenable), or may (`value |
  Promise<value>`), alone or in a chain of redactors, is refused at
  `HTPipe`, `HTPipeWithInfer`, `stagesAfter`, `finishPipe`, every
  `define*Handler` helper and every adapter: `hipthrusts: redactResponse
  returns a Promise, but it runs synchronously (the lifecycle answers it
  with a 500); return the redacted value itself; do the async
  work in execute` (`may return` for the second form, `returns a Promise
  or thenable` for a thenable that isn't a Promise). It was always
  documented as synchronous, and it answers `500` at run time (see the
  sync-stage entry under Runtime), so the compile error only reports
  that failure earlier; a minor change. A return typed `any` or
  `unknown`, or a generic type parameter's (a schema's output in a
  generic factory), isn't checked: the run-time `500` covers those.
- **Type-check cost.** Each `HTPipe` call is checked on its own, so the
  cost is linear in the number of handlers, and grows with what each call
  holds: in `HTPipeWithInfer`, roughly quadratically in inline arguments
  that read `ctx` (each one's context is computed from the arguments before
  it); `HTPipe`, which infers nothing, linearly in its arguments. A typical
  handler costs about 6 to 8 times the instantiations it did with the
  previous types (about 16,600 against 2,400 for a shared front pipe and a
  few inline stages). On a large application, the whole check took about
  3.4M instantiations against 2.4M, and about 15% longer (33s against 29s,
  measured at 3.3M), in about the same memory. The per-call numbers are in
  [docs/composition.md](./docs/composition.md#type-troubleshooting).

### Deprecated

- `finishPipe`: it is `HTPipeWithInfer(pipe, handler)` for a trailing
  handler. It stays for now, but its handler is checked as
  `HTPipe(pipe, handler)` is, so code the new checks refuse (a union-typed
  handler, say) no longer compiles through it (see the checklist).
- `FinishPipeHandler` and `FinishedPipe` (they keep their meaning and
  1.4.0's type parameters), and `HipTrailingDepNotMet` (`finishPipe` no
  longer returns it).
- `HttpHandlerConfig` (from `hipthrusts/http-adapter`): a config typed
  with it doesn't compile (see the checklist); write the config in the
  adapter's define function instead.

### Fixed

Runtime:

- **`dtoSchemaObj` accepts a `null` in the config** (`enum: ['a', null]`),
  where it threw a `TypeError`, and keeps a `Date`, `RegExp` or other
  non-plain object (a `match` pattern, a `min` date) as it is, where it
  replaced one with `{}`. It reads a config object made in another realm
  (a `vm` context) as mongoose does, and refuses a `SchemaType` instance
  that has a default (other than an array's built-in `[]`), whose default
  it can't wipe, and a config object that inherits keys from a prototype.
  (A `.default(…)` set after construction on a document-array instance
  can't be told from mongoose's own and is kept.)
- **A `304`'s context no longer holds an earlier stage's `response` key.**
  On a `304` the lifecycle passed `responseMeta` (and the adapters' hooks)
  the context `finalAuthorize` left, so a `loadResources` that returned
  `{ response: upstream }` reached a `responseMeta` that narrowed with
  `if (ctx.response)` as if it were the redacted response (a `500` on
  `.id`). The `304` context now sets `response: undefined`, as the types
  and docs already said.
- **Fastify: a `HipRedirect` URL with a character above U+00FF** (e.g.
  `/search?q=日本`, or an emoji) answered a `500` whose body carried Node's
  `ERR_INVALID_CHAR` message instead of redirecting. It now redirects,
  with the URL percent-encoded as on the other adapters.
- **A `responseMeta` header whose value is `undefined`** (a member of
  the headers type set to `undefined`) is no longer sent. In 1.4.0 Next
  sent `etag: undefined`, Fastify an empty `etag:`, and Express answered
  a `500` (Hono sent no header). An empty string is still sent.
- **Express: a stage that already sent the response through `res`.** The
  adapter wrote its own response anyway: the success response when no
  later stage threw (`onError` got `ERR_HTTP_HEADERS_SENT`), the error
  response or the redirect when one did. The resulting
  `ERR_HTTP_HEADERS_SENT` escaped to Express's error handling, so
  `finally` never ran. Now the response that went out stands and nothing
  more is written. `onError` is called once: with the thrown error (a
  `HipRedirect` included), or, when no stage threw, with a `HipInternal`
  whose `reason` says a stage sent the response itself. `finally` gets
  outcome `'error'` with that error and the status that was sent. Under
  `delegateErrors`, the error, a `HipRedirect` and that `HipInternal`
  included, goes to your error middleware as any error after the headers
  were sent does. If it reaches Express's final handler (no error
  middleware, or one that calls `next(err)`), Express destroys the socket,
  which cuts off a body still being written; an error middleware that
  returns when `res.headersSent` keeps it.

Types (valid code that was refused):

- **A stage that reads a key as `q: string | undefined` after one that may
  leave it out (`q?: string`)** compiles: it handles the missing case, but
  tsc refuses an optional key where a required one is read. A required key
  typed without `undefined` is still refused.
- **An optional reader of a key that a stage of its own kind provides only
  sometimes** (`HTPipe(OptionalAuth, { preAuthorize: (c: { principal?:
  User }) => … })`, where `OptionalAuth` returns `{ principal }` or `true`)
  compiles, also for `loadResources` and `finalAuthorize` and through
  `finishPipe`; so does an optional reader whose only declared key is the
  one an extractor may leave out (`ambient: { readOnly?: boolean }`), where
  tsc's weak-type check rejected it.
- **A stage typed `X | undefined` or `X | null`**, or with another result
  that isn't an object, contributes its object members' keys: an
  authorizer's `''`, `0` or `0n` denies, so `c.ambient.token && {
  principal }` provides `principal` (1.4.0 rejected it in a `finishPipe`
  trailing handler), and a loader's reads as `{}`, so `c.inputs.id && {
  doc }` provides `doc` to a reader that declares it optional (1.4.0
  rejected that).
- **The authorizer helpers take the falsy denials an inline authorizer
  does.** `PreAuthorize`, `FinalAuthorize` and their `From` / `To` /
  `FromTo` variants take `null`, `undefined`, `''`, `0` and `0n` (the new
  `AuthorizeDenial`, from `hipthrusts/types`), which deny as `false` does;
  `FinalAuthorize((c: { doc: Doc | null }) => c.doc && { doc: c.doc })`
  was a raw TS2345. A `*To` helper stores only a passing result.
  `SyncAuthorizeResult` includes them too (still no Promise).
- **The `*To` / `*FromTo` helpers and zod's `PojoToValidated` type their
  result with the key they store under.** `PreAuthorizeTo((c) =>
  c.ambient.user.roles, 'roles')` was typed `{ [x: string]: string[] }`,
  which is refused as an index-signature result, so no handler could use
  these helpers; it now returns `{ roles: string[] }` (type-only), and so
  do `ExtractAmbientTo`, `ExtractInputsTo`, `SanitizeInputsTo`,
  `LoadResourcesTo`, `FinalAuthorizeTo`, `ExecuteTo`, `RedactResponseTo`
  and their `*FromTo` forms. `PojoToValidated(key, schema, 'validated')`
  gains a `TNewKey` type parameter, inferred from its third argument. (A
  `*From` / `*FromTo` helper is called before `HTPipe` sees it, so its
  projector isn't typed by the stages before it: pass the type arguments,
  `PreAuthorizeFromTo<'ambient', 'principal', { ambient: { user: User } },
  User>('ambient', (a) => a.user, 'principal')`.)
- **`PreAuthorizeTo` / `FinalAuthorizeTo` (and their `FromTo` forms): the
  stored value leaves out `false`**, which denies and is never stored:
  `PreAuthorizeTo((c) => c.ambient.user ?? false, 'principal')` is typed
  `{ principal: User }`, and `!!c.ambient.user` stores `true`.
- **A sanitizer whose output type has an index signature next to its
  keys** (zod's `z.looseObject(…)` / `.passthrough()`, `{ body: Body; [k:
  string]: unknown }`) provides its declared keys in `ctx.inputs` (an
  earlier draft of these types dropped them). A key only the index
  signature covers is provided to a reader that declares it optional with
  a type the values fit (`inputs: { page?: string }`), as in `ctx.ambient`.
- **A chained `extractInputs` (or `extractAmbient`) that takes its input
  through an index signature** compiles after one that returns a key in
  only some results, as a sanitizer does: the missing key is the request's
  own value.
- **A `finishPipe` trailing redactor after the pipe's own redactor** that
  takes what that redactor returns compiles (its input was read as the
  trailing handler's `execute` result).
- **Fixed along the way:** a stage with no context parameter (`{
  preAuthorize: () => true }`) piped before another of its kind no longer
  collapses the merged context to `never`; a one-argument `HTPipe(x)`
  composes exactly like `HTPipe(x, {})`; piping `{ execute: () => 1 }`
  before `{ execute: (c: { inputs: {} }) => 2 }` compiles (the old types
  compared the first's output to the second's context); a `finishPipe`
  trailing stage that always throws (returns `never`) still counts as
  present; an `HTPipe` result built from a type parameter and piped again
  in a generic function (`HTPipe(HTPipe(San, Pre, frag), Tail)`) no
  longer makes tsc give up where it is adapted (TS2590).

Sentences:

- A replaced `inputs` / `ambient` is named with the stage that replaced
  it: a `{ inputs: admin ? { … } : undefined }` result blamed
  `sanitizeInputs`; a stage of the same kind said "the preAuthorize before
  it provides no such key"; a `responseMeta` reading a key `execute`'s
  result replaced said no stage provides it (with a false note on union
  fragments), or to declare it optional; an index signature a stage's
  `inputs` brought was to be declared in `sanitizeInputs`'s result type.
- A key that may be missing from a TS-normalized union (`return {}` beside
  `return { blocked }`, typed `{ blocked?: undefined } | { blocked }`) gets
  "… may return a result without it; declare it optional …", where it got
  "… provide it as undefined"; a value typed `string | undefined` is named
  so, not as `undefined`.
- A branded type is named `a string intersected with an object type (such
  as a branded string)` (or number), where it was printed as `'${string &
  { __brand: "Id"; }}'`.
- An authorizer returning `URLSearchParams` or `FormData` is named "an
  iterable", not "a Map".

### Documentation

- **Write redactors as allowlists**
  ([lifecycle.md](./docs/lifecycle.md#write-redactors-as-allowlists)): a
  redactor that removes keys and sends the rest also sends any key a new
  `execute` or a new column adds, and the types can't catch it.

## [1.4.0] - 2026-12-14

An error can now be a `429` and carry response
headers, so a rate-limit gate can live inside the lifecycle as an ordinary
stage, and an app can declare its own error kinds and statuses once, with
`defineErrorKinds`. Existing errors keep their statuses and bodies. Read
**Changed** for the compile-time edges (a new `kind`, and `isHipError`'s
narrowing).

### Added

- **`HipTooManyRequests`** — `kind: 'tooManyRequests'`, status `429`,
  default message `Too many requests`. Same constructor as the others,
  `(message?, detail?, options?)`, plus a typed `retryAfterSeconds` option:
  when set, the error responds with `Retry-After` in whole seconds (rounded
  up, never below 1; a value that isn't a finite number sends no
  `Retry-After`), and exposes the rounded value as
  `error.retryAfterSeconds`. Exported from
  `hipthrusts` and `hipthrusts/errors` with its options type
  `HipTooManyRequestsOptions`.
- **App-declared error kinds.** `defineErrorKinds({ paymentRequired: 402,
  locked: 423 })` declares an app's own kinds and statuses once, and
  returns a `HipCustomError` class whose `kind` is typed to exactly those
  kinds (`new HipCustomError('locked', 'Locked')`, or `class
  HipPaymentRequired extends HipCustomError<'paymentRequired'>`), plus an
  `isAppHipError` guard that narrows to the built-in kinds and the declared
  ones. Each error carries its status (`error.status`), so every HTTP
  adapter, factory or plain call, maps it with no configuration, and tRPC
  propagates it unchanged. A misspelled kind, a subclass of an undeclared
  kind, and a built-in kind in `defineErrorKinds` are compile errors; at
  runtime `defineErrorKinds` throws a `RangeError` for a status outside
  400–599 and a `TypeError` for a built-in kind, and building a
  `HipCustomError` with an undeclared kind (past the types) throws a
  `TypeError`. Supporting additions: `HipError` takes an optional kind type
  parameter (`HipError<TKind extends string = HipErrorKind>`, so a plain
  `HipError` still means the built-in kinds), `isBuiltInHipError`, and new
  exports from `hipthrusts/errors`: `HIP_ERROR_STATUS` (the built-in kinds'
  statuses), `defineErrorKinds`, the abstract `HipCustomError` base (for
  `instanceof` across registries), and the `HipErrorKinds`,
  `HipCustomErrorClass` and `HipErrorKindRegistry` types;
  `withKnownErrorKind` from `hipthrusts/http-adapter`.
- **Error response headers.** `HipErrorOptions.headers` attaches HTTP
  response headers to an error (frozen on `error.headers`), and every HTTP
  adapter (Express, Hono, Fastify, Next.js) sets them on the error
  response, the same way they set `responseMeta` headers on a success (so
  the framework rejects an invalid name or value). `Content-Type` and
  `Set-Cookie` (in any case) throw a `TypeError` when the error is built:
  the body is always JSON, and a cached error response must not carry a
  cookie. An error that maps to 500 —
  `HipInternal` included — never sends its headers. The
  handler's success `responseMeta` headers are still never applied to an
  error response. The new `hipErrorToHeaders(error)` returns
  exactly what the adapters send, for express `delegateErrors` middleware
  and custom adapters.

### Changed

- **`HipErrorKind` gains `'tooManyRequests'`.** Code that switches
  exhaustively on `error.kind` with a `never` check (`const x: never =
  error.kind`) no longer compiles until it handles the new case. Runtime
  behaviour of existing code is unchanged.
- **`isHipError` narrows `kind` to `string`.** It matches every
  `HipError`, app-declared kinds included, so claiming the built-in kinds
  was unsound: an exhaustive `never` switch after it compiled and then
  threw on an app error. A `switch (error.kind)` after `isHipError` that
  ends in a `never` check now needs a `default`, or the new
  `isBuiltInHipError`, which checks the kind at runtime and narrows to
  `HipErrorKind`.
- **A `HipError` with a kind outside `HipErrorKind`** (only possible past
  the types, e.g. from JavaScript or a cast) still answers 500, but its
  body is now the scrubbed `{ "error": "Internal server error" }` instead
  of its own message, and `onError` receives a `HipInternal` naming the
  kind, with the original error as `cause`. Declare such a kind with
  `defineErrorKinds` to give it a status.

## [1.3.0] - 2026-10-20

Four changes requested by the largest dogfooding app. The
required-lifecycle-stage guarantee is unchanged. Nearly everything is
additive; read **Changed** for the three edges (a newly reserved context key,
a TypeScript minimum, and `afterResponse` timing).

### Fixed

- **`finishPipe`: a spread-in redactor no longer erases the trailing
  handler's context to `any`.** `finishPipe(pipe, { execute: (ctx) => …,
  ...RedactResponseWithZod(Out) })` typed `ctx` as `any` in every trailing
  stage, silently, with `tsc` green. The cause was not `RedactResponseWithZod`'s
  generic order: any pre-built redactor whose `context` parameter is `any`
  (which every `RedactResponse` built outside a contextual position has)
  inferred `any` back into `finishPipe`'s `TPre` / `TLoad` / `TFinal`. The
  trailing handler's context parameters are now `NoInfer`, so stage types come
  from stage *returns* only. A pre-built stage's declared context requirement
  (a spread `RedactResponseSwitch`, a shared `FinalAuthorize((ctx: { doc }) =>
  …)`) is inferred into its own type parameter and checked against the real
  context once inference is complete: when nothing provides a key it needs,
  `finishPipe` returns the new branded `HipTrailingDepNotMet<stage, keys>`,
  and handing that to an adapter is the compile error. `RedactResponseWithZod`'s
  signature is unchanged.

### Added

- **Typed `responseMeta` context in `finishPipe`.** A functional
  `responseMeta` in the trailing handler is contextually typed as the final
  context the adapters pass it: the accumulated context, `execute`'s output
  keys, and `response` (the redacted response). No more `(ctx: any)` or
  hand-annotated `(ctx: { response: … })`. A static `responseMeta` keeps its
  exact type on the result. Declare `responseMeta` last (lifecycle order).
- **`ctx.defer(task)` — post-response work from inside the lifecycle.**
  Available on every stage context from `preAuthorize` on (including
  `loadResources`, so it works when an `etag` match skips `execute`), on the
  `define*Handler` contexts, and in the `finishPipe` types. Tasks run after
  the response is sent, in registration order, one at a time, and only after
  a successful response (2xx or 304); a failed request drops them. A throwing
  or rejecting task is routed to `onError` with the new
  `phase: 'defer'` and never affects the response. `defer` is a reserved
  context key: a stage contribution named `defer` is a compile error
  (`HipReservedContextKey`, via the new `ReservedKeysUnshadowed` constraint on
  every adapter) and a runtime `HipInternal`.
- **`finally` adapter option.** Runs exactly once per request, after every
  deferred task and `afterResponse` have settled, for every outcome — success,
  304, redirect, `HipError`, unexpected 500 — with
  `{ outcome, status, error, raw }`. Failures go to `onError` with
  `phase: 'finally'`. Put `finally: flushLogs` in a preset factory and per-route
  `after(flushLogs)` calls go away.
- **`scheduleAfterResponse` adapter option** — the test seam. Overrides how
  the post-response chain (deferred tasks → `afterResponse` → `finally`) is
  scheduled; the runner never rejects, so tests collect and await it. Defaults:
  Next `after()`, Hono `executionCtx.waitUntil` (a task on Node), Express and
  Fastify the Node response's `finish` / `close` event.
- **Conditional GET: an optional `etag` stage.** Runs after `finalAuthorize`
  (so never for a denied or not-found caller) and before `execute`, for `GET`
  and `HEAD` on the HTTP adapters only. Return the bare tag value, or
  `{ value, weak }`, or `null` for "no validator"; the library formats the
  header. When the request's `If-None-Match` matches (RFC 9110 §13.1.2: lists,
  `*`, weak comparison), `execute` and `redactResponse` are skipped and every
  HTTP adapter sends a bodiless `304` with the `ETag` and `responseMeta`
  headers; deferred tasks, `afterResponse` and `finally` run as for a success.
  On a miss the adapter adds the `ETag` header to the response. Allowed in
  `finishPipe`'s trailing handler, where it is contextually typed and makes
  `responseMeta`'s `response` optional (a 304 has none). tRPC never runs it.
  The shared helpers `ifNoneMatchMatches`, `formatETag`,
  `httpLifecycleOptions`, `responseHeaders` and `makeAfterResponseRunner` are
  exported from `hipthrusts/http-adapter` for custom adapters.
- `toTrpcProcedure(handler, options?)` accepts `finally`,
  `scheduleAfterResponse`, and `onError` (post-response failures only).
  Deferred tasks run after the procedure resolves (fire-and-forget by
  default).
- `executeHipthrustable` takes optional `LifecycleOptions` (`resolveETag`) and
  its result now also carries `notModified`, `etag`, and the `deferred` queue
  (`DeferQueue`). New exported types: `Defer`, `DeferredTask`, `HasDefer`,
  `ETagValue`, `ETagResult`, `OptionallyHasETag`, `FinallyInfo`,
  `LifecycleOptions`, `LifecycleResult`, `FinishedContext`,
  `FinishPipeResponseMeta`.

### Changed

- **TypeScript >= 5.4 is now required** to consume the type declarations
  (the `finishPipe` fix uses the built-in `NoInfer`). The zod helpers already
  needed TypeScript >= 5.5 through zod 4.
- **`defer` is now a reserved context key.** A `preAuthorize` /
  `loadResources` / `finalAuthorize` that already returns an object with a
  `defer` key no longer compiles (`HipReservedContextKey`) and, if it slips
  past the types (an `any`-typed stage), fails at runtime with a
  `HipInternal` (500). Rename the key. `execute`'s output may still contain
  `defer` (it is response data); it just doesn't replace `ctx.defer` on the
  final context.
- **On a `304`, the final context has no `response`** (and no execute output
  keys): `execute` and `redactResponse` never ran. This only happens for
  handlers that declare the new `etag` stage, but it reaches `afterResponse`
  and a functional `responseMeta` alike. `finishPipe` types it (`response`
  becomes optional); hand-written `toXHandler` configs, whose `responseMeta`
  ctx is untyped, should guard `ctx.response` themselves.
- `afterResponse` now also fires after a `304`, and is awaited as part of the
  post-response chain (after the deferred tasks, before `finally`) rather
  than started fire-and-forget on its own. On Express and Fastify it is
  scheduled on the response's `finish` **or** `close` event (whichever comes
  first), so it also runs when the client aborts a successful response.
- `OnErrorInfo['phase']` widens from `'afterResponse'` to
  `'defer' | 'afterResponse' | 'finally'`.
- Express and Fastify schedule post-response work only after the response is
  handed to the framework, and pick the chain from the status actually sent:
  when a write fails (an unserializable body — Fastify answers it with its own
  500), deferred tasks and `afterResponse` don't run and `finally` runs once,
  with outcome `'error'`. `makeSentStatusAwareRunner` is exported from
  `hipthrusts/http-adapter` for custom adapters.

## [1.2.0] - 2026-08-25

### Added

- Every concrete `HipError` subclass now carries a default message, used when
  it is constructed without one: `HipBadInputs` → `Inputs not valid`,
  `HipUnauthorized` → `Unauthorized`, `HipForbidden` → `Forbidden`,
  `HipNotFound` → `Resource not found`, `HipConflict` → `Conflict`,
  `HipInternal` → `Internal server error`. Each string is one the library
  already put on the wire (the mongoose loaders' 404, the zod helpers' 422,
  the lifecycle's scrub message), so responses are unchanged. What this buys
  callers: the HTTP status and the client-visible message are now bound to a
  single symbol, so an authorization gate can accept an error **class** and do
  `new DenialError()` per denial — a fresh error with its own stack at every
  throw site — instead of sharing one prebuilt instance or wrapping the
  constructor in a factory thunk. An explicitly-passed message still wins,
  including an empty one, and a subclass that declares no default behaves
  exactly as before.
- `INTERNAL_ERROR_MESSAGE` is now defined in `hipthrusts/errors` (it is
  `HipInternal`'s default message) and re-exported from its previous home, so
  existing imports are unaffected.

### Documentation

- README rewritten as a visual-first overview (~230 lines, down from
  ~1100): the new lifecycle diagram (`docs/img/lifecycle.svg`, hand-drawn
  SVG so it renders on npm too), context accumulation, and `HTPipe`
  composition now appear inline instead of behind a link. The deep
  reference material moved to six topic pages under `docs/` — lifecycle,
  composition, errors, adapters, validation (zod), mongoose — indexed from
  `docs/README.md`. The diagrams from `docs/architecture.md` were
  redistributed to sit next to the prose they illustrate (that file is now
  a pointer stub), and the failure-routing diagram was corrected for
  1.1.0's `extractAmbient` unknown-throw fix (422 row → 500 row).
- typedoc: the `hipthrusts/ctx-ref` subpath added in 1.1.0 is now an
  entry point, so its exports appear in the generated API reference.

## [1.1.0] - 2026-07-19

### Added

- New backend-neutral subpath `hipthrusts/ctx-ref`: the canonical home for
  the `ctxRef` marker primitives — `ctxRef`, `isCtxRef` (runtime guard),
  `CtxRef` / `CtxRefReq`, and `SpecReq` (derives a filter spec's combined
  deps-met context requirement). Alternative-backend loader flavors (a
  non-mongoose ODM, a hand-rolled loader) can now emit and recognize the
  *same* markers the built-in mongoose loaders use — the marker is keyed by
  the shared `Symbol.for('hipthrusts.ctxRef')` registry — without importing
  the mongoose entrypoint or restating any private machinery. `isCtxRef` and
  `SpecReq` are newly exported here; `ctxRef` / `CtxRef` / `CtxRefReq`
  (previously reachable only via `hipthrusts/mongoose`) now live here too.

### Changed

- `hipthrusts/mongoose` re-exports `ctxRef` / `CtxRef` / `CtxRefReq` from the
  new `hipthrusts/ctx-ref` subpath, so imports of those names from
  `hipthrusts/mongoose` continue to work unchanged (backward compatible).

### Deprecated

- Importing `ctxRef` / `CtxRef` / `CtxRefReq` from `hipthrusts/mongoose` is
  deprecated (the re-exports carry `@deprecated` JSDoc, so editors flag them
  with a "import from `hipthrusts/ctx-ref`" hint). Import them from the
  backend-neutral `hipthrusts/ctx-ref` subpath instead. The re-exports remain
  functional and will be removed only in a future major.

### Fixed

- `extractAmbient` now routes an unknown (non-`HipError`) throw to `500`
  (`HipInternal`) instead of `422` (`HipBadInputs`). As the first lifecycle
  stage, `extractAmbient` never sees validated input and only lifts trusted
  ambient off the raw request, so a crash there is an app/infra bug, not a
  client-attributable input problem — this aligns it with `preAuthorize` /
  `loadResources` (the same misclassification family as the 0.12.0 "unknown
  load errors → 404" correction). Deliberate statuses are unaffected: a
  `HipError` (e.g. `HipUnauthorized`) thrown from `extractAmbient` still
  passes through unwrapped, which is what powers the auth-before-validation
  gate now documented in the README.
- mongoose sanitizers and redactor: every shape-affecting `toObject` option
  is now explicitly pinned to mongoose's defaults, so ambient config
  (`mongoose.set('toObject', ...)` or schema-level options) can no longer
  alter the shape of sanitized inputs or redacted responses ([#110](https://github.com/trycatchal/hipthrusts/issues/110)).

### Documentation

- New README section, "Rejecting a caller before validating their inputs
  (the auth gate)": documents that composing an `extractAmbient` fragment
  which throws `HipUnauthorized` yields per-endpoint auth-before-validation
  (401 precedes 422) with no lifecycle reorder or framework flag — the
  default validate-first order plus this opt-in gate cover both sides of the
  422-vs-401 debate. Also states what the gate does not preempt (the
  adapters' body parse and `gatherContext` run before any stage).

### Tests

- Runtime regression suite locking the composed-authorizer context merge
  (left-returned context preserved through `HTPipe`'d `preAuthorize`/
  `finalAuthorize`, short-circuiting, arity edges, and an end-to-end adapter
  pass) ([#111](https://github.com/trycatchal/hipthrusts/issues/111), originally #37).
- Lifecycle unknown-error routing: `extractAmbient` unknown throw → 500
  (chaining the original as `cause`), `HipUnauthorized` from `extractAmbient`
  passes through as-is, and `extractInputs`/`sanitizeInputs` unknown throws
  stay 422.

## [1.0.0] - 2026-07-17

First stable release. No API changes since 0.13.0 — this release is the
semver commitment: the public API surface shipped in 0.13.0 is frozen, and
breaking changes from here on land only in major releases.

### Changed

- Default branch renamed from `master` to `main`; CI/docs workflows,
  contribution docs, and changelog compare links updated to match.
- SECURITY.md supported-versions policy updated for 1.x.

### Security

- Dev-dependency refresh clearing all open Dependabot advisories (dev/CI
  only — the published package ships no runtime dependencies, so none of
  these ever reached consumers). Refreshed `hono`, `fastify`, `mongoose`,
  `next`, `tsx`, `vitest`, `@hono/node-server`, and `@types/node` within
  range, and added `pnpm.overrides` pinning the transitive `vite` (≥8.0.16)
  and `postcss` (≥8.5.10) up out of their advisories. `prettier` is pinned
  to an exact version to keep formatting stable across environments.

## [0.13.0] - 2026-07-17

_Dogfooding feedback round 2: composability/DX gaps surfaced by three more
rounds of real-world use on 0.12.0. No correctness fixes needed — 0.12.0 held
up._

### Added

- `finishPipe(pipe, handler)` (core): compose a shared partial pipeline with
  ONE endpoint-specific trailing handler whose stage callbacks get their
  context parameter types **inferred from the pipe** — zero hand-written
  annotations, phantom context keys are compile errors, and pipe-internal
  deps-met requirements (e.g. the scoped finders' `queryScope`) still surface
  as `HipDepNotMet` at the adapter boundary. Runtime is literally
  `HTPipe(pipe, handler)`. The trailing handler is limited to
  `preAuthorize`/`loadResources`/`finalAuthorize`/`execute`/`redactResponse`/
  `responseMeta` (author extraction/sanitization in the pipe). Also exports
  the `PipeContext<TPipe>` utility behind it.
- Everyday mongoose loader fragments (module-level in `hipthrusts/mongoose`):
  `LoadManyTo` (find), `LoadOneTo` (findOne), `LoadByIdRequiredTo` (findById +
  `.lean()`, throws `HipNotFound` when missing), `LoadDocByIdRequiredTo`
  (findById hydrated, for `.set()`/`.save()` update flows). Lean reads type as
  `TRaw & { _id: Types.ObjectId }`; doc types are inferred from mongoose's own
  `Model<TRaw>` via type-only imports.
- `ctxRef('dot.path')` filter/id specs for the loaders: the fragment's context
  REQUIREMENT is derived from the path string via template-literal types, so
  deps-met still enforces that an earlier stage provides e.g.
  `inputs.body.user` — with no hand-written context annotations. ctxRef-
  resolved values are `$eq`-wrapped (and `undefined` entries pruned) so
  user-influenced values can't smuggle query operators; literal spec values
  pass through verbatim (the operator-filter escape hatch); a selector-
  function overload remains for computed filters.
- Scoped finder query options: `FindScoped(Model, extraFilter?, { sort,
  limit, skip, projection, lean, docsKey })` and `LoadScopedTo(Model, key,
  extraFilter?, options?)`, so real list endpoints keep pagination and
  ordering. `queryScope` stays type-required. PascalCase names are now
  canonical (matching every other fragment factory); the camelCase
  `findScoped`/`loadScopedTo` factory entries remain as aliases, and a bare
  string third argument to `FindScoped` is still accepted as the docs key.
- Switch composers (core): `RedactResponseSwitch(ctxKeyPath, cases)` picks
  ONE simple redact fragment by the value at a context dot path ("a key of a
  key": `'principal.role'`) — the composed fragment type-REQUIRES that
  context key via deps-met, and cases are ordinary fragments
  (`RedactResponse`, `RedactResponseWithZod`, ...), so contextual redaction
  is a layer over the basic redactors, not a separate mechanism.
  `SanitizeInputsSwitch(inputsKeyPath, cases)` is the sanitize-stage twin;
  its discriminator lives in the unsafe inputs (sanitization runs before any
  context exists) and an unmatched key rejects with `HipBadInputs`.
- Adapter preset factories: `makeExpressHandlerFactory`,
  `makeHonoHandlerFactory`, `makeFastifyHandlerFactory`,
  `makeNextHandlerFactory` — bake shared adapter options (e.g.
  `gatherContext`, `onError`) into a reusable converter; per-call options
  merge over the defaults.

### Changed

- Errors thrown from `afterResponse` are no longer silently swallowed: they
  are routed to `onError` with `info.phase === 'afterResponse'` (all HTTP
  adapters), so a failed audit write is observable. They still can never
  affect the already-sent response.
- `json-mask` is now loaded lazily (only `dtoSchemaObj` uses it), so
  consumers using only the finders/loaders no longer need it installed.

### Docs

- README: partial pipelines as the reuse unit; `finishPipe`; everyday
  loaders + `ctxRef`; codec-style zod wire schemas; switch-style
  redaction/sanitization; deriving update schemas from doc schemas (the
  `.default()`-under-`.partial()` trap); adapter preset factories;
  `defineXHandler` vs `finishPipe` division of labor.

## [0.12.0]

_The entries below fold the previously-unreleased modernization work and the
dogfooding-feedback fixes into the 0.12.0 release._

### Added (dogfooding feedback round)

- Structured error bodies: HTTP adapters now respond with
  `{ error, issues?, detail? }`. A `ZodError` detail is projected to
  `issues: [{ path, message }]` (paths + messages only — never received input
  values); other `detail` is serialized only when the error was constructed
  with the new `{ expose: true }` opt-in (`HipErrorOptions`); `HipInternal`
  exposes nothing beyond its message. (`hipErrorToBody` in
  `hipthrusts/errors`.)
- `onError(error, { raw })` adapter option (all HTTP adapters): observability
  hook called with every error the adapter converts to an error response.
  Unknown failures carry the original error as `Error.cause`.
- `afterResponse(context)` adapter option (all HTTP adapters): post-response
  side effects now receive the final lifecycle context (inputs, ambient,
  loaded resources, response).
- `redactResponse(unsafe, context?)`: redactors may take the final context as
  a second argument (e.g. role-dependent field redaction); a two-parameter
  redactor's context keys participate in the deps-met type checking.
- `HTPipe` typed overloads extended from 4 to 8 fragments.
- `HTPipe` passes non-stage keys (e.g. `responseMeta`) through composition
  with right-wins semantics instead of silently dropping them.
- `SanitizeInputsSlices({ params: fn, ... })` core helper plus
  `SanitizeInputsSlicesWithZod` / `SanitizeInputsSlicesWithMongoose`:
  per-slice sanitization with every slice key named in the return type.
- Tenant-scoping helpers in `htMongooseFactory`: `findScoped(Model,
  extraFilter?)` and `loadScopedTo(Model, key, extraFilter?)` compose
  `ctx.queryScope` into the query and type-REQUIRE it, making a missing
  tenant filter a compile error.
- Readable deps-met diagnostics: an unmet context dependency now surfaces as
  `HipDepNotMet<'stage', 'key'>` in the compiler error instead of collapsing
  to `never`; `any`-typed context keys and union stage returns are tolerated.
- Type-level test suite (`vitest --typecheck`, `test/*.test-d.ts`).

### Removed (dogfooding feedback round)

- **BREAKING:** `WithInputSlice`, `SanitizeInputsSliceWithZod`, and
  `SanitizeInputsSliceWithMongoose` are gone — replaced by the map-based
  plural forms (`SanitizeInputsSlices({ params: fn })`,
  `SanitizeInputsSlicesWithZod({ params: Schema })`,
  `SanitizeInputsSlicesWithMongoose({ params: Factory })`), which handle the
  single-slice case with the same call shape and remove the
  one-letter-apart Slice/Slices API trap. `SanitizeInputsSlicesWithZod` no
  longer takes a `partial` option — pass `Schema.partial()` yourself.

- **BREAKING:** the express adapter no longer depends on `@hapi/boom`. It now
  responds to errors directly (status + `{ error, issues?, detail? }`) like
  the other HTTP adapters. Apps with their own express error middleware can
  pass `{ delegateErrors: true }` to `toExpressHandler` to receive the raw
  `HipError` via `next()` and translate it with `hipErrorToStatus` /
  `hipErrorToBody`.

### Changed (dogfooding feedback round)

- **BREAKING:** unknown (non-`HipError`) exceptions from `preAuthorize`,
  `loadResources`, and `finalAuthorize` now become `HipInternal` (500) with
  the original error chained as `Error.cause` — previously they surfaced as
  403/404/403 respectively, so infra failures masqueraded as authorization
  or not-found results. 404 remains the deliberate signal: throw
  `HipNotFound` (e.g. via `findByIdRequired`). Input stages keep mapping
  unknown throws to `HipBadInputs` (422), now also with `cause`.
- **BREAKING:** the unexpected-failure scrub message is now uniformly
  `"Internal server error"` (exported as `INTERNAL_ERROR_MESSAGE`); core
  previously used `"Uncaught exception"`.
- **BREAKING:** `afterResponse` (Next adapter) now fires only after a
  successful lifecycle (previously it was scheduled before the lifecycle and
  fired even for failed requests) and receives the final context.
- **BREAKING:** the Next.js and Hono adapters respond
  `422 { "error": "Malformed JSON body" }` to non-empty bodies that fail to
  parse as JSON instead of silently coercing them to `{}`; opt out with
  `allowMalformedBody: true`. Empty bodies still coerce to `{}`.
- **BREAKING (strictness guarantee):** only explicitly-sanitized input
  slices survive the sanitize stage. Chained slice sanitizers pass the raw
  remainder to each other under the exported `UNSAFE_SLICES` symbol, and
  core deletes that channel after the stage — an unsanitized slice never
  reaches later stages, at runtime or in the types (consuming one downstream
  is now a compile error). Pass a raw slice through explicitly with a no-op:
  `SanitizeInputsSlices({ query: (q) => q })`. Whole-object sanitizers
  (tRPC-style) are unaffected.
- **BREAKING:** `findScoped` is now a two-stage fragment: the scoped
  `Model.find` runs on the LOAD stage (rows in context for finalAuthorize /
  redactResponse / downstream execute stages, under `scopedDocs` or a custom
  third-argument key) with a trivial execute returning them.
- `PipedSanitizeInputs` merges the left fragment's named keys through
  slice-style right fragments, so piping two `SanitizeInputsSlices`
  fragments keeps both slices visible to later stages (the README's own
  multi-slice example now typechecks).

### Added

- Hono, Fastify, and Next.js (App Router) adapters alongside the existing
  Express and tRPC adapters ([#101](https://github.com/trycatchal/hipthrusts/pull/101)).
- `HipError` hierarchy (`HipBadInputs`, `HipUnauthorized`, `HipForbidden`,
  `HipNotFound`, `HipConflict`, `HipInternal`, plus `HipRedirect`) with
  per-adapter translation, decoupling the core from `@hapi/boom`
  ([0baa442](https://github.com/trycatchal/hipthrusts/commit/0baa442)).
- Inference-friendly `define*Handler` helpers for every adapter, including
  `defineTrpcProcedure` ([f395eb9](https://github.com/trycatchal/hipthrusts/commit/f395eb9)).
- `responseMeta` on HTTP-style adapters for declarative status codes and
  headers.
- Dual ESM + CommonJS build via tshy — `import` and `require` both work for
  the root and all subpath exports.
- Test suites for the `user`, `zod`, `mongoose`, and `trpc` modules; coverage
  reporting via `vitest --coverage`.
- GitHub Actions CI (tests on Node 20/22, lint, format, typecheck, build,
  package-exports verification, dual-format smoke tests) and a tag-triggered
  npm publish workflow with provenance.
- OSS meta docs: `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`,
  `ROADMAP.md`, issue and PR templates.

### Changed

- Lifecycle refactored to be transport-agnostic; stages renamed for clarity
  (`sanitizeInputs`, `preAuthorize`, `loadResources`, `finalAuthorize`,
  `execute`, `redactResponse`, plus optional `extractAmbient`/`extractInputs`)
  ([43b819d](https://github.com/trycatchal/hipthrusts/commit/43b819d),
  [649da56](https://github.com/trycatchal/hipthrusts/commit/649da56)).
- Framework/ODM integrations are optional peer dependencies — install only
  what you use ([#104](https://github.com/trycatchal/hipthrusts/pull/104)).
- Test runner migrated from Mocha to Vitest ([#101](https://github.com/trycatchal/hipthrusts/pull/101)).
- Linting migrated from TSLint (deprecated) to ESLint + typescript-eslint.
- Compile target modernized to ES2022; Node.js >= 20 required.

### Fixed

- Synchronous throws from async-capable stages are now transformed to the
  stage's semantic `HipError` instead of leaking the raw error
  ([#101](https://github.com/trycatchal/hipthrusts/pull/101)).

## [0.11.0] - 2026-04-30

### Added

- `HTPipe` composition for chaining lifecycle fragments with full type
  inference ([#92](https://github.com/trycatchal/hipthrusts/pull/92)).
- Zod validation helpers (`htZodFactory`) ([#91](https://github.com/trycatchal/hipthrusts/pull/91)).
- Inferred lifecycle typing improvements ([#89](https://github.com/trycatchal/hipthrusts/pull/89)).

## [0.10.0] - 2020-05-05

### Changed

- Groundwork for the functional (non-class-based) handler model.

## [0.9.9 – 0.9.15] - 2019-10-31 – 2020-03-16

- Initial public releases: Express + Mongoose oriented handler classes with
  the mandatory-stage lifecycle.

[Unreleased]: https://github.com/trycatchal/hipthrusts/compare/v1.4.0...HEAD
[1.4.0]: https://github.com/trycatchal/hipthrusts/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/trycatchal/hipthrusts/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/trycatchal/hipthrusts/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/trycatchal/hipthrusts/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/trycatchal/hipthrusts/compare/e7205a2...v1.0.0
[0.13.0]: https://github.com/trycatchal/hipthrusts/compare/28fd759...e7205a2
[0.11.0]: https://github.com/trycatchal/hipthrusts/commit/c0fee82
[0.10.0]: https://github.com/trycatchal/hipthrusts/commit/beb8b0d
