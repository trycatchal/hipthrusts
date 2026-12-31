# The lifecycle, in detail

*Part of the [HipThrusTS docs](./README.md) · [← back to the overview](../README.md)*

Every handler is the same eight stages (five required, three optional),
run in a fixed order by the adapter — plus one optional HTTP-only stage,
[`etag`](#conditional-get-the-etag-stage), between `finalAuthorize` and
`execute`. Authorization stages return `true`
to pass, `false` to deny, or an **object** to pass *and* contribute that
object's keys to the shared context.

```mermaid
flowchart TD
    RAW(["Raw request<br/>(framework-specific)"])

    EA["<b>extractAmbient</b> · optional, sync<br/>lift trusted ambient: auth principal, request ID"]
    EI["<b>extractInputs</b> · optional, sync<br/>adapter-specific input shaping"]
    SI["<b>sanitizeInputs</b> · required, sync<br/>untrusted in → validated, typed out"]
    PA{"<b>preAuthorize</b> · required, sync<br/>cheap check before touching the DB"}
    LR["<b>loadResources</b> · optional, async<br/>fetch the resource the request is about"]
    FA{"<b>finalAuthorize</b> · required, async<br/>ownership check with the resource in hand"}
    EX["<b>execute</b> · required, async<br/>the actual work"]
    RR["<b>redactResponse</b> · required, sync<br/>send only the fields the caller may see"]

    RESP(["Safe response"])
    DENY(["HipForbidden → 403"])

    RAW --> EA
    EA -->|"ctx.ambient = { user, … }"| EI
    EI -->|"unsafe inputs"| SI
    SI -->|"ctx.inputs = validated shape"| PA
    PA -->|"true / object → spread into ctx"| LR
    PA -->|"false"| DENY
    LR -->|"ctx.thing = loaded doc"| FA
    FA -->|"true / object → spread into ctx<br/>e.g. { isOwner: true }"| EX
    FA -->|"false"| DENY
    EX -->|"unsafe response"| RR
    RR --> RESP
```

The five required stages are **mandatory by construction**: an adapter
won't accept a config that's missing one — it's a compile error, not a
code-review catch.

Every handler config is a plain object. Five methods are required; three
are optional. Each method receives a `context` that accumulates as the
request progresses, so a later stage sees everything earlier stages
returned.

| Stage             | Req? | Async? | Receives                       | Use this for…                                              |
|-------------------|------|--------|--------------------------------|------------------------------------------------------------|
| `extractAmbient`  | no   | sync   | raw request                    | lift trusted ambient (auth principal, request ID, locale)  |
| `extractInputs`   | no   | sync   | adapter-canonical raw inputs   | adapter-specific input shaping (rarely needed)             |
| `sanitizeInputs`  | yes  | sync   | unsafe inputs                  | validate untrusted user input against your schema          |
| `preAuthorize`    | yes  | sync   | `{ inputs, ambient }`          | cheap check before touching the database                   |
| `loadResources`   | no   | async  | everything so far              | fetch the resource the request is about                    |
| `finalAuthorize`  | yes  | async  | everything so far              | ownership/permission check with the resource in hand       |
| `etag`            | no   | async  | everything so far              | HTTP GET/HEAD only: a version tag → `304` on a match       |
| `execute`         | yes  | async  | everything so far              | the actual work (mutate, compute, save)                    |
| `redactResponse`  | yes  | sync   | unsafe response, final context | send only the fields the caller may see                    |

`extractAmbient`'s output lives at `ctx.ambient`. `sanitizeInputs`'s output
lives at `ctx.inputs`. Outputs from `preAuthorize` / `loadResources` /
`finalAuthorize` are spread at the top level of `ctx`. From `preAuthorize`
on, `ctx.defer` is there too ([post-response work](#post-response-work-ctxdefer)).
`defer`, `inputs` and `ambient` are reserved: a `preAuthorize`,
`loadResources` or `finalAuthorize` result may not have those keys (a
compile error, and a `500` if one slips past the types), so a later stage
never reads a stage's value as the sanitized inputs or the trusted ambient.
Return what a stage adds under a key of its own, and pick the fields you
need from a loaded record rather than spreading it. `execute`'s result may
have them, since it is response data, but the final context keeps the
lifecycle's own.

Authorization stages return `true` to pass, `false` to deny, or an
**object** to pass *and* contribute that object to the context. So
`finalAuthorize` can do its check and produce the resource role at the
same time:

```ts
finalAuthorize: (ctx) =>
  ctx.thing.ownerId === ctx.ambient.user.id
    ? { isOwner: true as const }
    : false,
```

…and `execute` will see `ctx.isOwner` with full type information.

#### Sync stages must stay synchronous

The lifecycle does not await the stages marked *sync* in the stage table
above:
`extractAmbient`, `extractInputs`, `sanitizeInputs`, `preAuthorize` and
`redactResponse`. Don't make them `async`. Do async work in
`loadResources`, `finalAuthorize` or `execute`.

This matters most for `preAuthorize`. A Promise is an object, so in
1.4.0 and earlier an `async` preAuthorize *passed* even when it resolved
to `false`. If it rejected, the rejection went unhandled, which
terminates a Node process by default. Now:

- A Promise-returning `preAuthorize` is a compile error on every
  authoring path (a hand-written config, every `define*Handler` helper,
  `PreAuthorize(…)` and its `From`/`To` variants, `HTPipe`,
  `HTPipeWithInfer`, `stagesAfter` and `finishPipe`). It reads
  `hipthrusts: preAuthorize must be synchronous (the lifecycle does not
  await it), but a preAuthorize stage returns a Promise; move async checks
  to finalAuthorize` (at a `define*Handler` call, and where a pipe is
  used); through `PreAuthorize(…)` and its variants it names
  `SyncAuthorizeResult`, and a hand-written config given to an adapter is
  refused as every hand-written config is (`pass a pipe to the adapter,
  not an object: …`). The types
  can't see a Promise that was erased first: an `any` return, a generic
  type parameter, or a return type widened to `boolean | object`. The
  runtime check below covers those.
- At runtime, any sync stage that returns a Promise (or any thenable)
  fails the request with a `500` (`HipInternal`, with the stage named in
  `detail.reason` for `onError`). A native Promise's rejection, which is
  what an `async` function returns, is marked handled first, so it can't
  crash the process. A lazy thenable, such as a Mongoose `Query`, is not
  started. For `extractAmbient`, `extractInputs` and `sanitizeInputs`
  this runtime `500` is the only check: the types don't catch an `async`
  one.
- A `redactResponse` that returns a Promise, or may (`value |
  Promise<value>`), is a compile error too, at `HTPipe`,
  `HTPipeWithInfer`, `stagesAfter`, `finishPipe`, every `define*Handler`
  helper and every adapter: `hipthrusts: redactResponse returns a
  Promise, but it runs synchronously (the lifecycle answers it with a
  500); return the redacted value itself; do the async work in
  execute` (`may return`, for the second and for a union with a member
  that has a `then` method; `returns a Promise or thenable` for a
  thenable that isn't a Promise, such as `{ then() {} }`). A redactor
  chained before another one is checked too, also when a generic
  wrapper composed them: the adapter, or a later `HTPipe`, reports it
  once the wrapper is called with a concrete type. As for `preAuthorize`, the types can't see a Promise behind a
  return type that is a generic type parameter, `unknown`, `any`,
  `object` or `{}`: such a redactor isn't checked for one, and if it
  returns a Promise or thenable at run time the request fails closed
  with a `500`.
- The helpers that store a value under a key check that value too: the
  projector of `ExtractAmbientTo`, `ExtractInputsTo`, `SanitizeInputsTo`,
  `RedactResponseTo` and their `FromTo` variants, and each slice
  sanitizer of `SanitizeInputsSlices`. A native Promise there (including
  a Promise subclass or one from another realm) has its rejection marked
  handled and fails the request with a `500`. `detail.reason` names the
  stage and the helper or slice, for example `extractAmbient projector
  returned a Promise (ExtractAmbientTo); projectors must be synchronous`
  or `sanitizeInputs slice "body" returned a Promise; slices must be
  synchronous`. A native Promise is recognized by the engine's own
  check, `util.types.isPromise`, where the runtime has
  `process.getBuiltinModule` to load it (Node 20.16+ and 22.3+, Bun,
  Deno). That check runs none of the value's code and holds whatever the
  value's realm or prototype, even when your app has replaced the global
  `Promise` (zone.js, Bluebird) before or after the library loads, and
  when your bundler compiles `async` functions to generators that call
  the global `new Promise` (esbuild's
  `supported: { 'async-await': false }`, Babel's
  `transform-async-to-generator`, TypeScript below ES2017, Angular's
  build for zone.js apps). The rejection is marked handled
  through the built-in `Promise.prototype.then`, not the value's own
  `then`, so a lazy Promise subclass such as p-lazy isn't started. That
  `then` is taken from a Promise the runtime's own `node:util` made, or
  from an `async` function only where that function is the engine's
  own, never from the global `Promise`. A Promise whose
  prototype has a broken `constructor` or `Symbol.species` still fails
  with a `500`, but its rejection can't be marked handled.
- An object that presents itself as a Promise (it is an `instanceof` the
  global `Promise`, or its `Symbol.toStringTag` is `'Promise'`) is
  rejected too, failing closed. Telling that reads its prototype chain
  and its `Symbol.toStringTag`, so a tag getter or a `Proxy` trap it
  defines runs, but none of its methods is called, its `then` and its
  `constructor` included, so a rejection it carries isn't marked
  handled. The exception is an instance of a Promise library installed
  as the global (zone.js's `ZoneAwarePromise`, Bluebird as
  `global.Promise`), which is what `() => new Promise(…)` returns there:
  it is marked handled through that library's own
  `Promise.prototype.then`, because the library reports an unhandled
  rejection to your `process.on('unhandledRejection')` listeners itself.
  That library's own `then` is called on nothing else.
- Without `process.getBuiltinModule` (Node 20.0–20.15, 21, 22.0–22.2, or
  a runtime without Node APIs) only this second check runs: a native
  Promise is still a `500` with its rejection marked handled, but one
  whose prototype was replaced (`null`, `Object.prototype`) doesn't
  present as a Promise and is stored unchanged. If your build there also
  compiles `async` functions to generators, the built-in
  `Promise.prototype.then` can't be told from a replacement's, so it
  isn't used: every stored Promise is still a `500`, but only an
  instance of the global `Promise`, as it is or as it was when the
  library loaded, has its rejection marked handled. A native Promise
  from another realm, and one from `fs.promises` if your app replaced
  the global before the library loaded, stays unhandled and crashes the
  process under the default `--unhandled-rejections=throw`.
- Only those are rejected here. Any other thenable you store under a
  key, such as Fastify's `reply` or a Mongoose `Query`, is stored
  unchanged, and its `then` is never called, so
  `ExtractAmbientTo((raw) => raw.reply, 'reply')` still lets `execute`
  set a header. A value whose type can't be read without a throw, such
  as a revoked `Proxy` or a `Proxy` that throws on unknown keys, isn't a
  Promise either, and is stored unchanged too.
- Neither check walks a value. A Promise nested deeper, such as
  `ExtractAmbientTo(() => ({ p: fetchUser() }), 'user')` or a key of an
  object your stage built itself, isn't caught: it's stored as is, and
  if it rejects, the rejection is unhandled, which crashes a Node
  process under the default `--unhandled-rejections=throw`.
- A non-native eager thenable stored by a helper, such as a Bluebird
  promise, isn't rejected either unless it presents itself as a Promise,
  and its rejection isn't marked handled: telling an eager thenable from
  a lazy one would mean calling its `then`.

An authorization stage passes only with `true` or a plain object, and
denies only with a falsy value (`false`, `null`, `undefined`, `''`, `0`,
`0n`, `NaN`). Anything else fails the request with a `500`:

- an iterable: an array (even an empty one), a `Map` or `Set`, a
  generator object, or an effect-library `Effect` value that was returned
  instead of run;
- an `Error`, returned instead of thrown. Throw it to deny;
- a truthy string or number, or a function (these used to deny);
- an object whose spread would lose something: a class instance with
  methods, getters or other members on its prototype (an ORM document),
  a `Date`, a `RegExp`. The lifecycle spreads the result into the
  context, as it does a loader's, which keeps only its own enumerable
  properties, so a later `(ctx: { locked: boolean }) => !ctx.locked`
  would read a getter `locked` as `undefined`. Return the instance under
  a key (`{ account }`), not the instance itself.

A stage whose return type includes an array, `Map`, `Set`, `Error`, or
another iterable or thenable object is a compile error where the types
can see it: `finalAuthorize may return an array, which the lifecycle
refuses from an authorizer (the request fails with a 500); return true,
false or a plain object (…)`. The types can't tell a class instance or a
`Date` from a plain object, and they accept a function, so those compile
and are a `500`.

A plain object here is any object whose spread loses nothing: an object
literal, a frozen one, a null-prototype object, one from another realm
(a `vm` context, or the host realm under Jest's `node` environment), and
a class instance whose data is all own, enumerable fields, such as
`class Bag { constructor(public post: Post) {} }`, whose prototype holds
nothing but its `constructor`. Each passes and contributes its keys.
`PreAuthorizeTo`, `PreAuthorizeFromTo`, `FinalAuthorizeTo` and
`FinalAuthorizeFromTo` store the projector's value under a key instead
of spreading it, so a collection is fine there (`PreAuthorizeFrom` and
`FinalAuthorizeFrom` return it as the stage result, so the rule above
applies):
`PreAuthorizeTo((ctx: { ambient: { user: User } }) =>
ctx.ambient.user.roles, 'roles')` passes with the roles array, and a
later stage reads it as `ctx.roles`. A `false` projection denies, so
nothing is stored and the stored value's type leaves `false` out:
`PreAuthorizeTo((ctx: { ambient: { user?: User } }) => ctx.ambient.user
?? false, 'principal')` gives a later stage `ctx.principal` as a `User`.
A returned `Error` is still a `500`.

Every `*To` / `*FromTo` helper stores under the one key it is given. A
key typed as a union (a factory `(key: 'suspended' | 'archived') =>
LoadResourcesTo(load, key)`) gives a result typed as one object per key
(`{ suspended: boolean } | { archived: boolean }`), so a later stage that
reads either key must take it optional and handle its absence
(`ctx.suspended === false`).

`redactResponse` optionally takes the final context as a second
argument, so redaction can depend on the caller — no need to smuggle
authorization flags through the `execute` return value:

```ts
finalAuthorize: (ctx) => ({ canSeeEmails: ctx.ambient.user.role === 'admin' }),
execute:        (ctx) => ({ rows: ctx.rows }),
redactResponse: (unsafe, ctx: { canSeeEmails: boolean }) =>
  unsafe.rows.map((r) =>
    ctx.canSeeEmails ? { id: r.id, name: r.name, email: r.email } : { id: r.id, name: r.name }),
```

### Role and assignee checks: `hipthrusts/user`

`hipthrusts/user` has small checkers for authorizers. Each takes the
principal (a decoded token or session, often typed `any`) and returns a
boolean:

```ts
import { assigneeCheckersOnIdKey, roleCheckersOnRoleKey } from 'hipthrusts/user';

const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');
const { idOnKeyIs } = assigneeCheckersOnIdKey('userId');

preAuthorize: (ctx) => roleIsOneOf(['admin', 'editor'])(ctx.ambient.user),
finalAuthorize: (ctx) => idOnKeyIs('ownerId').call(ctx.doc, ctx.ambient.user),
```

- `roleIsOneOf(roles)` passes when the principal's role key holds a
  non-empty string that is one of `roles`.
- `oneOfRolesIsOneOf(roles)` passes when the principal's role key holds
  an array with at least one of `roles` in it. A string there is not
  read as one role (that would be a substring match), so it fails.
- `idOnKeyIs(idKey)` passes when the principal's id key and `this[idKey]`
  hold the same id, compared by string form. An id is exactly one of: a
  non-empty string; a finite number, `0` included (`7` matches `'7'`,
  and `0`, `0n` and `'0'` match each other); a bigint; or a BSON
  `ObjectId` or `UUID`, compared by `toHexString()`. Nothing else is an
  id: `''`, `NaN`, `Infinity`, booleans, plain objects, class instances
  (whatever their `toString`), arrays, typed arrays, `Date`s, `Error`s
  and boxed primitives match nothing. A number above `2 ** 53` has
  already lost precision, so keep large ids as strings (or bigints). A
  `UUID` compares as its dashed form (`toHexString()` from bson 5 on), so
  it matches that string, not the 32-digit hex.

Each checker reads the role or id key once, as an own property or from a
class or model prototype, getters included, so a hydrated mongoose
document works as `this` or as the principal (for example `ctx.doc`
from `LoadDocByIdRequiredTo`). It does not read a key found on
`Object.prototype`, `Array.prototype` or `Function.prototype`, where
prototype pollution puts keys, nor a hole in a role array, nor a key more
than 64 prototypes down: those read as missing. It calls no method of the principal's values (not a role
array's own `includes`) except getters and a BSON id's `toHexString`.

Each checker returns `false` when the principal, `this` or `roles` is
not of the shape it reads, whatever its declared type, so a malformed
principal is denied rather than let through. A throw inside a read (a
getter, proxy trap or `toHexString`) propagates and fails the request
closed with that error.

### Write redactors as allowlists

A redactor should name the keys it sends, not the keys it hides. A
redactor that removes some keys and sends the rest leaks whatever else
the data holds, now or later.

Pick each value down to a primitive: `(u) => ({ id: u.id, name: u.name })`,
nested `(u) => ({ owner: { id: u.owner.id } })`, or
`(u) => u.items.map((i) => ({ id: i.id }))`. A key whose value is an
object you were given, `(u) => ({ owner: u.owner })`, sends all of that
object, as a spread would.

Say a shared pipe loads a user and hides the password hash with a
denylist (**don't write this**; it is here to show what goes wrong):

```ts
const GetUser = HTPipeWithInfer(WithUser, {
  execute: (ctx) => db.users.get(ctx.inputs.id),
  redactResponse: (u) => {
    const { passwordHash: _, ...safe } = u; // DON'T: sends every other key
    return safe;
  },
});
```

A password-reset route reuses it with its own `execute`, which returns
the full row with a fresh `resetToken`:

```ts
const { execute: _, ...rest } = GetUser;
const ResetPassword = HTPipeWithInfer(rest, {
  execute: (ctx) => db.users.startReset(ctx.inputs.id), // { ...row, resetToken }
});
```

This compiles, and the response carries the `resetToken`. The same
thing happens to `GetUser` itself when someone adds a column to the
users table. The types can't catch it: a redactor that picks keys and
one that removes them take the same parameter type, and a result with
more keys fits it.

Nor can the response type: a kept redactor's declared return type is
the one it had for the old result, so
[`HipResponseBody<typeof ResetPassword>`](./adapters.md#the-response-type-hipresponsebody)
is `unknown`, not that type, and a tRPC `.output(z.object(...))` for it
doesn't compile. The rule is wider than `execute`: see
[what counts](./adapters.md#a-redactor-typed-in-an-earlier-pipe), which
includes a spread such as `{ ...GetUser, ...OtherPreAuth }` (given to a
define function or `HTPipe`; an adapter refuses the spread itself, as a
pipe given a stage by a spread is no longer checked as a pipe). (A replaced
`preAuthorize` that puts a fuller `user` in the context reaches the
response through an inferred `execute: (c) => c.user` the same way.
A redactor that spreads or passes on a value, written in the call that
replaces it while that `execute` (or any other inferred stage after it)
is kept, is typed from the kept stage's old return: one of [the cases
where the type is narrower than what is
sent](./adapters.md#when-it-is-narrower-than-what-is-sent); an
allowlist redactor isn't.) Leave the old redactor out (`const { execute:
_e, redactResponse: _r, ...rest } = GetUser`) and write an allowlist
one after the new `execute`; the response type is then precise again. The
column added to the table isn't in any type until the row type
declares it, and `HipResponseBody` is only the redactor's declared type,
not proof of redaction.

So list what goes out, and new keys stay out. The preferred way is
`RedactResponseWithZod(schema)` from `htZodFactory()` (see
[validation.md](./validation.md)): its output type is the schema's,
whatever `execute` returns, so the response type stays honest, and a
plain `z.object` drops unknown keys at run time:

```ts
const { RedactResponseWithZod } = htZodFactory();
const UserResp = z.object({ id: z.string(), name: z.string() });
HTPipeWithInfer(WithUser, RedactResponseWithZod(UserResp), { execute: … });
```

A schema that keeps unknown keys (`.passthrough()`, `.loose()` or
`z.looseObject`, `.catchall(…)`, `z.record`) is not an allowlist, and
neither is a field typed `z.any()`, `z.unknown()` or `z.json()`: it
passes a whole sub-object through, whatever keys it has. A response that
doesn't match the schema is a `500` at run time, not a compile error,
and so is an extra key under `.strict()` or `z.strictObject`, which a
plain `z.object` would drop.

Or pick the keys by hand:

```ts
redactResponse: (u) => ({ id: u.id, name: u.name }),
```

### Post-response work: `ctx.defer`

Some work belongs *after* the response: an audit-log write, a cache
refresh, a notification. Any stage from `preAuthorize` through `execute`
(and `redactResponse`) can schedule it:

```ts
loadResources: async (ctx) => ({ header: await rollups.header(ctx.inputs.params.id) }),
finalAuthorize: (ctx) => {
  if (!canReadRollup(ctx.principal, ctx.header)) return false;
  ctx.defer(() => audit.write({ who: ctx.principal.id, what: 'read rollup' }));  // after the response
  return true;
},
execute: async (ctx) => {
  const lease = await rollups.lease(ctx.header);
  if (lease.isStale) ctx.defer(() => rollups.refresh(lease));  // after the response
  return assembleRollup(ctx);
},
```

Deferring is safe from any of those stages — a task runs only after a
successful response, so a denied caller's tasks are dropped. The *inline*
work around the `defer` call is a different matter: `loadResources` runs
**before** `finalAuthorize`, so anything it does synchronously (taking a
lease, writing a header) happens for callers who are about to be denied.
Keep the stages before `finalAuthorize` read-only, and put side effects in
`finalAuthorize` after its check or in `execute`, as above.

The contract:

- Tasks run **after the response is sent**, in **registration order**,
  **one at a time** (each task's promise settles before the next starts),
  then the adapter's `afterResponse`, then its `finally` hook.
- They run only after a **successful** response — a 2xx, or a `304` from
  the `etag` stage. A request that fails (any error response, a redirect)
  drops its deferred tasks; use the adapter's `finally` option for work
  that must always happen.
- A task that throws or rejects never affects the response: it is routed
  to the adapter's `onError` with `{ phase: 'defer' }`, and the next task
  still runs.
- `defer` must be called during the lifecycle. Calling it after the
  response was sent (from `afterResponse`, or a floating promise) throws.
- If writing the response itself fails (e.g. a body `JSON.stringify` can't
  serialize), the request counts as failed: deferred tasks are dropped and
  `finally` reports the error response.

How "after the response" is scheduled is the adapter's business (Next's
`after()`, Hono's `waitUntil`, the Node response's `finish` event, …) —
see [Adapters → Post-response work](./adapters.md#post-response-work).
Tests can take over the scheduling with the `scheduleAfterResponse`
option.

### Conditional GET: the `etag` stage

An endpoint whose response is expensive to build but cheap to *version*
can answer a revalidation with a bodiless `304 Not Modified` without
building it. Declare an `etag` stage:

```ts
HTPipeWithInfer(
  HTPipe(RequireAuthenticated, SanitizeInputsSlicesWithZod({ params }), AuthorizeAnalyticsReader),
  {
    loadResources: async (ctx) => ({ header: await rollups.header(ctx.inputs.params.id) }),
    etag:    (ctx) => ctx.header.computedAt
      ? `analytics-${ctx.header.schemaVersion}-${ctx.header.computedAt.getTime()}`
      : null,
    execute: (ctx) => assembleRollup(ctx),   // the expensive part — skipped on a match
    ...RedactResponseWithZod(RollupResponse),
    responseMeta: { headers: { 'Cache-Control': 'private, no-cache' } },
  },
);
```

- **Signature:** `etag?: (ctx) => ETagResult | Promise<ETagResult>`, where
  `ETagResult` is the bare opaque value (`'v1'` — a strong tag), an object
  `{ value: 'v1', weak: true }`, or `null` / `undefined`. Return the value
  **unquoted**: the library formats the header (`"v1"`, `W/"v1"`). A value
  with quotes, whitespace or control characters is a server bug → `500`.
- **`null`** means "no validator for this response": the request runs
  normally and no `ETag` is sent.
- **Placement is the security property.** The stage runs only after
  `preAuthorize` *and* `finalAuthorize` passed, and it sees
  `finalAuthorize`'s contributions. A denied or not-found caller gets
  their `403` / `404` — never a `304` that would confirm "this exists and
  is unchanged".
- **Only `GET` and `HEAD`.** For any other method the stage is not run (a
  tag computed before `execute` would describe the pre-mutation state).
  tRPC never runs it.
- **On a match** with the request's `If-None-Match` (RFC 9110 §13.1.2: a
  comma-separated list or `*`, compared *weakly* — `W/` is ignored on both
  sides), `execute` and `redactResponse` are skipped and the adapter sends
  `304` with no body, the `ETag` header, and `responseMeta`'s headers.
  `responseMeta`'s status is ignored; deferred tasks, `afterResponse` and
  `finally` run as for any success. A functional `responseMeta` receives
  the context *without* `response` — `HTPipeWithInfer` and `stagesAfter`
  (and the adapters' check of a declared one) make `response` optional
  whenever an `etag` stage exists.
- **On a miss** the request proceeds as usual and the adapter adds the
  `ETag` header to the response (the stage's tag wins over a hand-set
  `ETag` in `responseMeta`).

`etag` is single-valued, like `responseMeta`: it is a non-stage key that
rides `HTPipe` composition with right-wins semantics (it doesn't chain),
so declare it in the trailing stages (an `HTPipeWithInfer` or
`stagesAfter` argument) or on a fragment that also declares a stage.

### Input slices & the strictness guarantee

`sanitizeInputs` is single-slot: one function, unsafe in, safe out —
which is exactly right for tRPC's single `input`. HTTP-style adapters
feed it the canonical `{ params, query, body, headers }` object, and
`SanitizeInputsSlices` gives you per-slice ergonomics on top:

```ts
SanitizeInputsSlices({
  params: (p) => ParamsSchema.parse(p),
  body:   (b) => BodySchema.parse(b),
})
```

**Only slices you explicitly sanitize survive the stage.** Chained
sanitize fragments hand the raw remainder to each other under the
`UNSAFE_SLICES` symbol, and core deletes that channel once the stage
completes — so an unsanitized `query` never reaches `preAuthorize` or
anything after it, at runtime *or* in the types (consuming it downstream
is a compile error). Want a raw slice through? Say so explicitly:
`{ query: (q) => q }`. A plain whole-object sanitizer
(`sanitizeInputs: (i) => …`) is likewise an explicit mapping — whatever
it returns is, by definition, sanitized. A `SanitizeInputsSlices` chained
after a whole-object sanitizer reads that one's output as its raw slices
and returns only its own slices, so the earlier sanitizer's other keys
don't reach later stages, in the types either; chain slice sanitizers
after slice sanitizers, or put the whole-object one last.


### From raw request to initial context, visually

A request object carries two very different kinds of data, and the first
stages exist to keep them apart. Things the **caller controls** (params,
body, query, headers) are untrusted and must pass through
`sanitizeInputs`. Things **your own middleware produced** before the
handler ran (`req.user` from your auth layer, a request ID, a locale)
are trusted, and `extractAmbient` lifts them directly.

```mermaid
flowchart TD
    REQ["request object"]

    subgraph UT["untrusted — the caller controls this"]
        P["params"]
        B["body"]
        Q["query · headers · …"]
    end
    MW["trusted — produced by your own<br/>prior middleware: req.user, request ID"]

    SI["<b>sanitizeInputs</b><br/>validate every slice you want to keep"]
    EA["<b>extractAmbient</b><br/>lift what you already trust"]

    DROP(["slices you didn't sanitize are deleted<br/>at the stage boundary — consuming one<br/>downstream is a compile error"])
    CTX["<b>initial context</b><br/>ctx.ambient — trusted<br/>ctx.inputs — validated"]

    REQ --> UT
    REQ --> MW
    P -->|"validated"| SI
    B -->|"validated"| SI
    Q -.->|"not sanitized"| DROP
    MW --> EA
    SI -->|"ctx.inputs"| CTX
    EA -->|"ctx.ambient"| CTX
```

Next: [Composition](./composition.md) — sharing these stages across
endpoints — and [Errors](./errors.md) — how every failure is routed.
