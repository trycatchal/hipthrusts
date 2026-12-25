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
vulnerability. Read **Changed** before upgrading. The release also
hardens nearby checks, and each of these can turn code that ran in 1.4.0
into a `500` (or, for the `PreAuthorize` helpers, a compile error):

- every synchronous stage now rejects a Promise at runtime, which breaks
  an `async` `extractAmbient` / `sanitizeInputs` whose result later stages
  awaited, and an `async` `redactResponse` on tRPC;
- an authorization stage that returns an array, `Map`, `Set`, generator,
  effect value or `Error` now fails. Such a stage passed whatever it held
  (an empty array passed), so it could never deny: this makes a check
  that never worked fail closed;
- `PreAuthorize(…)` and its `From` / `To` / `FromTo` variants no longer
  compile with a projector whose return type has a `then` member that
  isn't `undefined`;
- the exported `authorizationPassed` can throw.

It also re-types `HTPipe` and `finishPipe` (types only; runtime is
unchanged): no argument limit, inline stages inferred without
annotations, and a one-sentence error at the adapter. The new checks
match what the lifecycle does at runtime, but each can stop code that
compiled in 1.4.0 from compiling; see **Changed**.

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

### Changed

- **A Promise-returning `preAuthorize` is a compile error.** Adapters
  reject it through `PreAuthorizeDepsMet`. So do `defineExpressHandler`,
  `defineHonoHandler`, `defineFastifyHandler`, `defineNextHandler` and
  `defineTrpcProcedure` (which erase the config's type, so the adapter
  can't check it later). `PreAuthorize(…)` and
  `PreAuthorizeFrom` / `PreAuthorizeTo` / `PreAuthorizeFromTo` reject
  it too, as does `finishPipe` for the trailing handler's preAuthorize
  or the pipe's own. The error names the new exported marker type
  `HipPreAuthorizeMustBeSync` (for an `HTPipe` or `finishPipe` result,
  the adapter reports it as a sentence; see below), except through
  `PreAuthorize(…)` and its
  `From` / `To` / `FromTo` variants, where it says the Promise is not
  assignable to `SyncAuthorizeResult`. (That constraint also rejects an
  object type whose `then` member isn't `undefined`.) A projector whose
  return type is a generic type parameter, or is widened to `object` /
  `boolean | object` (e.g. a `const check: (ctx) => boolean | object =
  async …`), isn't checked at compile time: the Promise is erased from
  the type. The runtime `500` still catches it.
- **Every sync stage that returns a Promise fails the request with a
  `500` at runtime**: `extractAmbient`, `extractInputs`,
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
  returned by mistake never runs. The check is on a stage's result: a
  Promise *nested* inside it (a sync `*To` helper's stored value, a
  `SanitizeInputsSlices` slice) is not caught.
- **Values that are never a pass now fail an authorization stage.** If
  `preAuthorize` or `finalAuthorize` returns an iterable (an array, even
  an empty one; a `Map` or `Set`; a generator object; an effect-library
  `Effect` value) or an `Error` (returned instead of thrown), the request
  fails with a `500`. Before, each of these passed, whatever it held, so
  the stage could never deny. (A `finalAuthorize` that returns query rows
  passed for zero rows too: return `rows.length > 0`, or `{ rows }`.)
  Other objects, including class instances, still pass as before.
  `PreAuthorizeTo`,
  `PreAuthorizeFromTo`, `FinalAuthorizeTo` and `FinalAuthorizeFromTo`
  store the projector's value under a key instead of spreading it, so
  there an array, `Map` or `Set` still passes; only a returned `Error`
  is a `500`. (`PreAuthorizeFrom` / `FinalAuthorizeFrom` return the
  projector's value as the stage result, so the rule applies to them.)
- **`authorizationPassed` can throw.** The exported helper now throws
  `HipInternal` for a thenable, an iterable or an `Error`, where it used
  to return `true` for the objects among them.
- **`HTPipe` and `finishPipe` are re-typed on a flat "pipe state".**
  Types only; runtime is unchanged. Each `HTPipe` argument is converted
  on its own into a record of what each stage contributes and what each
  stage's context annotation requires, and a pipe's type is the left fold
  of those records. An `HTPipe` / `finishPipe` result carries it as a
  phantom type (`HipPipeState`), so piping a result again reuses it. This
  replaces the pairwise merge types and the fixed overloads, which typed
  at most 8 arguments:
  - **No argument limit.** `HTPipe` takes any number of arguments and
    checks all of them. A spread of an array (`HTPipe(a, b, ...rest)`,
    whose element count the types don't know) is an error: TS2556 "A
    spread argument must either have a tuple type or be passed to a rest
    parameter", as before, or, after 17 or more separate arguments, a
    sentence that says to pass the fragments as separate arguments or
    spread a tuple (`...([x, y] as const)`, which is folded like
    separate arguments).
  - **Inline stages are inferred.** An unannotated stage in an `HTPipe`
    argument gets its `ctx` from the arguments before it (and its own
    fragment's earlier stages), up to 16 arguments; `finishPipe` is no
    longer the only way to get zero-annotation stages. Past the 16th
    argument, an inline `ctx` is the empty type
    `HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with_HTPipe`,
    so reading from it is an error that says to nest `HTPipe` calls.
  - **One-sentence errors.** For an `HTPipe` / `finishPipe` result, the
    adapters (and `executeHipthrustable` / `withDefaultImplementations`)
    report the handler's first problem as a sentence, e.g.
    `Argument of type '…' is not assignable to parameter of type
    '{ hipthrusts_error: "hipthrusts: finalAuthorize reads ctx.doc, but
    no stage that runs before finalAuthorize provides it"; }'`, where they
    reported `HipDepNotMet<'finalAuthorize', 'doc'>` (or an unreadable
    `never`). The other sentences: `the handler has no execute stage (…)`;
    `preAuthorize must be synchronous (…)`; `finalAuthorize reads ctx.count
    as number, but the stages before finalAuthorize provide it as string`;
    `loadResources reads ctx.count as number, but the loadResources before
    it provides it as string`; `the preAuthorize stages declare context
    types that contradict each other, so no context satisfies them all`;
    `redactResponse reads unsafe.body, but the execute result has no such
    key` (and `… as string, but execute returns it as number`,
    `redactResponse takes unsafe as string, but execute returns number`);
    the same forms for a chained `redactResponse` or `sanitizeInputs`
    (`… but the sanitizeInputs before it returns no such key`);
    `loadResources contributes ctx.defer, but that key is reserved by the
    lifecycle; rename it`; `preAuthorize is typed never, so it is not a
    stage function`; `argument 3 is typed never, so it is not a
    fragment`; `HTPipe is given an array spread (...fragments), …`; `the
    handler may be undefined`; and, for a pre-built `finishPipe` trailing
    stage, `finalAuthorize reads ctx.principal, but no stage that runs
    before finalAuthorize provides it with a compatible type`. The full list is
    in [docs/composition.md](./docs/composition.md#type-troubleshooting).
    A hand-written config (not an `HTPipe` result) is checked as before,
    with the `HipDepNotMet` / `HipReservedContextKey` markers.
  - **Some problems are reported at the `HTPipe` call**: those no other
    fragment can fix, piped later or in front. On the argument that
    brings it (TS2345, with the sentence in the parameter type): a chained
    `sanitizeInputs` or `redactResponse` that can't take the previous
    one's output; a key an earlier stage of the same kind provides with
    an incompatible type, or without a nested key the stage reads; a
    stage typed `never`, or whose type isn't a function type
    (`preAuthorize's type is not a function type (…)`; for a value that is
    no function at all, such as `5`, tsc's own message, with the sentence
    where the pipe is used; `undefined` still means no stage); a stage
    with a required parameter the lifecycle never passes (`preAuthorize
    requires more than one argument, but the lifecycle calls it with
    one`; for a stage typed as a union of functions, `a member of
    preAuthorize's union type requires more than one argument, but the
    lifecycle calls preAuthorize with one`); a context parameter typed as
    a non-object or `never`
    (`loadResources's context parameter is not typed as an object, but the
    lifecycle always calls loadResources with the context object`). On
    the `HTPipe` name (TS2684, `The 'this' context of type 'void' is not
    assignable to method's 'this' of type '{ hipthrusts_error: … }'`): an
    argument typed `never`, the union cap (below), and, past 16
    arguments, the problems above. A union-typed argument's problem is
    reported only where the pipe is used, and an argument typed by a type
    parameter (a generic helper forwarding its fragment, `<T extends
    object>(frag: T) => HTPipe(San, frag)`) isn't checked at the call. A
    helper that *returns* the pipe is checked where its result is used with
    a concrete type; one that adapts the pipe inside the generic function
    is rejected (see **BREAKING** below). The rest
    (a missing stage, a key nothing provides yet, an `async`
    `preAuthorize`, …) are reported where the pipe is used, as above. The
    failed call's result keeps the problem (as a type-only
    `hipthrusts_broken_pipe` key, which a spread keeps), so wherever it
    is used the sentence is reported again: `toExpressHandler(HTPipe(…))`
    shows it twice. (A non-function stage was already an error at the
    call, without a sentence.) See the table in
    [docs/composition.md](./docs/composition.md#type-troubleshooting).
  - **Union-typed fragments whose members return different types
    compose.** `HTPipe(San, flag ? asAdmin : asMember, { finalAuthorize:
    (c) => c.role === 'admin' })`, where `asAdmin` returns
    `{ role: 'admin' }` and `asMember` `{ role: 'member' }`, or members
    with unrelated keys, used to fail with "No overload matches this
    call". An inline stage after such a fragment sees what every member
    provides.
  - **The union cap.** Each union-typed argument multiplies the
    combinations the types check (11 two-member unions in one call took
    about 7 s); a call with more than 8 is an error: `this HTPipe call
    has more than 8 combinations of union-typed fragments (each
    union-typed argument multiplies them); give some of those fragments a
    single type`.
  - **Stricter checks, each matching runtime** (each can stop code that
    compiled from compiling):
    - a stage reading a key only a *later* stage of its kind contributes:
      `HTPipe({ preAuthorize: (c: { user: User }) => !!c.user }, { preAuthorize: () => ({ user }) }, …)`;
    - a key nothing provides that a stage declares as `any`, or that
      `preAuthorize` declares as `unknown` (it is always `undefined` at
      runtime; optional keys nothing provides, and `unknown` ones in the
      other stages, were already rejected):
      `HTPipe({ preAuthorize: (c: { revoked: any }) => !c.revoked }, …)`;
      in a pre-built `finishPipe` trailing stage too;
    - a key an earlier stage of the same kind provides with an
      incompatible type (that stage's value is what the later one sees):
      `HTPipe(…, { loadResources: () => ({ n: 'one' }) }, { loadResources: (c: { n: number }) => … }, …)`;
    - a second `execute`'s needs (piped `execute`s all get the same
      context, so the second can't read the first's result):
      `HTPipe(…, { execute: () => ({ id: 1 }) }, { execute: (c: { id: number }) => c.id, … })`;
    - a chained `redactResponse` whose input doesn't accept the previous
      one's output, in any arrangement (the old types missed it across
      5 fragments):
      `HTPipe(s, p, f, { execute: () => 1 }, { redactResponse: (x: number) => String(x) }, { redactResponse: (y: number) => y })`
      (`redactResponse`'s input vs `execute`'s output is checked as
      before);
    - a stage typed as a union of functions needs what every member needs
      (a zero-parameter member used to hide the others' requirements):
      `{ loadResources: load as (() => R) | ((c: { id: string }) => R) }`;
    - an `async` `preAuthorize` piped after stages whose context types
      contradict each other is still rejected:
      `HTPipe(…, { preAuthorize: (c: { kind: 'a' }) => … }, { preAuthorize: async (c: { kind: 'b' }) => … }, …)`;
    - a union-typed handler or fragment is checked member by member, and
      passes only if every member does (the merged view could let one
      member's stage cover for another's missing one):
      `toExpressHandler(flag ? withChecks : withoutChecks)`,
      `HTPipe(s, flag ? { preAuthorize } : {}, …)`, `finishPipe(flag ? a : b, …)`;
      an inline stage after a union fragment sees only what every member
      provides;
    - an argument typed `never` (including an intersection that reduces
      to `never`) is an error, wherever it is; it used to make the whole
      result `never`, which every adapter accepts:
      `HTPipe(s, p, neverTyped, tail)`;
    - a handler typed `never` given to an adapter, a `make*HandlerFactory`
      converter, `executeHipthrustable` or `withDefaultImplementations`
      (it was accepted): `this handler is typed never, so there are no
      stages to check; …`, on the call (TS2684);
    - a `preAuthorize` whose context parameter is typed as a non-object
      (`(n: number) => …`; the other stages' were already rejected);
    - a stage typed as a union of functions, one member of which requires
      an argument the lifecycle never passes (as before, rest and optional
      parameters are fine).
  - **BREAKING: a handler whose fragments can't be checked can no longer
    be run.** Every adapter, `make*HandlerFactory` converter,
    `executeHipthrustable` and `withDefaultImplementations` now rejects an
    `HTPipe` or `finishPipe` result that has a fragment typed `any` (1.4.0
    accepted it), or whose checks depend on a type parameter, with
    `this handler can't be checked: a fragment's type is any, or a check
    depends on a type parameter; give the fragment a type, or adapt the
    pipe where its types are concrete (a generic function can return the
    pipe instead)`. `HTPipe` itself still accepts both, so a generic
    helper that *returns* the pipe compiles, and its result is checked
    where it's used:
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
    generic output, doesn't stop the check. To migrate: give an `any`
    fragment its real type; make a generic helper return the pipe (or the
    `finishPipe` result) and adapt it where it's called; or, knowing the
    check is skipped, cast the finished handler
    (`toExpressHandler(pipe as any)`). The result of an `any` fragment
    carries a type-only `hipthrusts_unchecked` key, which a spread, a
    re-pipe and `Object.assign` keep.
  - **Fixed along the way** (they rejected valid compositions): a stage
    with no context parameter (`{ preAuthorize: () => true }`) piped
    before another of its kind no longer collapses the merged context to
    `never`; a one-argument `HTPipe(x)` composes exactly like
    `HTPipe(x, {})`; piping `{ execute: () => 1 }` before
    `{ execute: (c: { inputs: {} }) => 2 }` compiles (the old types
    compared the first's output to the second's context); a `finishPipe`
    trailing stage that always throws (returns `never`) still counts as
    present.
  - **Other type differences.** A stage function on an `HTPipe` result
    that requires nothing takes an optional argument
    (`(context?: {}) => …`) where a zero-parameter stage used to stay
    `() => …`. A result's `preAuthorize` is typed as returning a Promise
    when one of its stages does, and its `redactResponse` takes the
    context its redactors declare. Results print as their stage functions
    plus `HipPipeState<HTPipeState<…>>`. The phantom is a type-only
    property, so a spread (`{ ...pipe }`) keeps it; a result whose stages
    were changed afterwards (a spread override, `Object.assign`, an
    intersection type) is checked from the stage types it now has, plus
    any problem its `HTPipe` call reported (an inline stage, or a
    `finishPipe` trailing stage, counts as reading every key contributed
    before it, so an override that drops one is an error:
    `finalAuthorize was composed with ctx.tenant in its context, but after
    the pipe's stages were changed (a spread override, Object.assign), no
    stage that runs before finalAuthorize provides it`). A possibly-`undefined` or `null`
    argument is an error at the `HTPipe` call (each argument count has
    its own overload, with required parameters). `finishPipe`'s own stage-local errors (an `async`
    trailing `preAuthorize`, a trailing contribution shadowing `defer`)
    are now reported on the `finishPipe` call rather than on the stage.
    The adapters' type parameter is now constrained by
    `HipAdapterGate<TConf, Shape>`, and the core entry points' by
    `ConfigDepsMet<TConf>`: a generic wrapper that forwarded its config to
    an adapter with the old `PreAuthorizeDepsMet<T> & … & HasResponseMeta`
    constraint no longer compiles; constrain it with
    `HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>` (all three
    exported from `hipthrusts`), which checks the handler where the
    wrapper is called. No exported type was removed or renamed;
    `HipTrailingDepNotMet` is still exported from the same places.
  - **Type-check cost.** Each `HTPipe` call is checked on its own, so the
    cost is linear in the number of handlers, and grows with what each
    call holds: faster than linearly in union combinations (the cap bounds
    it), and roughly quadratically in inline arguments that read `ctx`
    (each one's context is computed from the arguments before it). A
    typical handler costs about 4 to 5.5 times the instantiations it did
    with the previous types (about 10,700 against 2,400 for a shared front
    pipe and a few inline stages). On a large application, the whole
    check took about 2.7M instantiations against 2.4M, in about the same
    check time and memory. The per-call numbers are in
    [docs/composition.md](./docs/composition.md#type-troubleshooting).

### Added

- `authorizationPassed` takes an optional second argument naming the
  stage (`'preAuthorize' | 'finalAuthorize'`), used in the `HipInternal`
  reason.
- `OptionalStagesShape` is also exported from `hipthrusts` (it was only in
  `hipthrusts/types`).
- Types `HipAdapterGate`, `ConfigDepsMet`, `HipPipeState`,
  `HTPipeState`, `PipeResult`, `UncheckedPipe` and
  `HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with_HTPipe`,
  from `hipthrusts`: the types behind `HTPipe` results and the adapters'
  checks, exported so declaration emit can name them. Their names may
  still change.
- Types `HipPreAuthorizeMustBeSync` (also exported from `hipthrusts`),
  `PreAuthorizeIsSync`, `PreAuthorizeOutIsSync`, `ReturnsPromiseLike` and
  `SyncAuthorizeResult` (the new output constraint of `PreAuthorize`),
  from `hipthrusts/types`.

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
