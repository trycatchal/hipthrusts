# Composition

*Part of the [HipThrusTS docs](./README.md) · [← back to the overview](../README.md)*

## Compose, don't repeat yourself

The real payoff shows up the second time you need "load a Thing by ID,
require the caller to own it." Write it once:

```ts
import { HTPipe, LoadResources, FinalAuthorize, ExtractAmbient } from 'hipthrusts';

// Lift the authenticated user out of the raw request once.
export const WithUserFromReq = ExtractAmbient((raw: { req: { user?: any } }) => ({
  user: raw.req.user,
}));

// Load the addressed Thing and require that the caller owns it.
export const RequireThingOwner = HTPipe(
  LoadResources(async (ctx: { inputs: { params: { id: string } } }) => ({
    thing: await ThingModel.findById(ctx.inputs.params.id).exec(),
  })),
  // (contributing the found thing again: the stages after it get a Thing,
  // not the loader's Thing | null)
  FinalAuthorize((ctx: { thing: Thing | null; ambient: { user: { id: string } } }) =>
    ctx.thing !== null && ctx.thing.ownerId === ctx.ambient.user.id
      ? { thing: ctx.thing, isOwner: true as const }
      : false,
  ),
);
```

Then use it in every handler that needs it:

```ts
import { HTPipeWithInfer, SanitizeInputsSlices } from 'hipthrusts';
import { toExpressHandler } from 'hipthrusts/express';

app.put('/things/:id', toExpressHandler(HTPipeWithInfer(
  WithUserFromReq,                                       // ambient.user
  SanitizeInputsSlices({
    params: (p: any) => ({ id: String(p.id) }),
    body:   (b: any) => ({ name: String(b.name) }),
  }),
  RequireThingOwner,                                     // shared fragment
  {
    preAuthorize:   (ctx) => ctx.ambient.user?.role === 'editor',
    execute:        async (ctx) => {
      ctx.thing.name = ctx.inputs.body.name;
      return ctx.thing.save();
    },
    redactResponse: (t) => ({ id: t.id, name: t.name }),
  },
)));
```

`HTPipe` walks each stage left-to-right, threading the context through
and accumulating types so an `execute` written here knows it can reach
`ctx.thing`, `ctx.ambient.user`, `ctx.inputs.params.id`, and `ctx.isOwner`.
The inline stages need no annotations: `HTPipeWithInfer` gives an
unannotated stage its `ctx` type from the arguments before it (and from
its own fragment's earlier stages).

### Three entry points: HTPipe, HTPipeWithInfer, stagesAfter

All three compose the same way at runtime (`HTPipeWithInfer` *is*
`HTPipe`, and `stagesAfter` returns its stages as they are) and check the
same things with the same sentences. They differ in what they type:

- **`HTPipe(a, b, …)`** assembles fragments whose stages have declared
  types: the pre-built helpers (`LoadResources(…)`, `FinalAuthorize(…)`,
  the zod and mongoose fragments), stages with annotated parameters,
  other `HTPipe` results, `stagesAfter` results. It infers nothing, so it
  is the cheapest to check and takes any number of arguments. An
  unannotated stage parameter in an `HTPipe` argument is an error that
  says what to do instead:

  ```
  hipthrusts: a stage in this HTPipe call has an unannotated parameter, and HTPipe doesn't infer stage types: annotate it, (c: { … }) => …, write those stages with stagesAfter(pipe, { … }), which types them from the pipe before them, or call HTPipeWithInfer, which infers them
  ```

  (and reading from that parameter is an error on the type
  `HTPipe_does_not_type_inline_ctx__annotate_it_or_use_stagesAfter_or_HTPipeWithInfer`).
- **`HTPipeWithInfer(a, b, { … })`** is `HTPipe` that also infers each
  unannotated inline stage's `ctx` from the arguments before it, up to
  16 arguments. Use it for an endpoint written in one call, as above.
- **`stagesAfter(pipe, { … })`** types the stages written after `pipe`
  from it, and returns them: a fragment with declared types, for
  `HTPipe`. `HTPipe(pipe, stagesAfter(pipe, { … }))` types and checks
  exactly as `HTPipeWithInfer(pipe, { … })` does; use it to name the
  stages (`const OwnerOnly = stagesAfter(Base, { finalAuthorize: (c) =>
  … })`), to type stages in the middle of a long `HTPipe` call, or past
  `HTPipeWithInfer`'s 16 arguments. It checks nothing `HTPipe` wouldn't:
  a problem with its stages is reported at its call and again at the
  `HTPipe` argument. `ContextAt<typeof pipe, 'finalAuthorize'>` and
  `UnsafeAt<typeof pipe>` name the same contexts, for annotating a stage
  (or a redactor's `unsafe` input) by hand.

  A `stagesAfter` result holds **only** the stages written after `pipe`,
  not `pipe`'s own: compose it after the pipe. On its own at an adapter
  (`toExpressHandler(OwnerOnly)`), or as `HTPipe`'s first argument, the
  pipe's stages wouldn't run (a gate in it would be skipped), so it is an
  error there, and so is a spread of it, even next to the pipe's stages
  (`{ ...pipe, ...stages }`: compose with `HTPipe`, which checks them):

  ```
  hipthrusts: this handler is a stagesAfter result, or spreads one, which holds only the stages written after its pipe; compose it after its pipe with HTPipe, not by spreading it into an object: HTPipe(pipe, stagesAfter(pipe, { … }))
  ```

`finishPipe(pipe, handler)` is deprecated: it is
`HTPipeWithInfer(pipe, handler)` with a trailing handler (see below).

`HTPipeWithInfer(a, b, c)` is typed as `HTPipe(a, stagesAfter(a, b),
stagesAfter(HTPipe(a, b), c))` would be, so the three agree (the
stage-shape matrix generator's `--trailing` option checks every case
through each of them).

The merge is **stage by stage, not end to end**: at runtime, each
lifecycle stage sweeps left-to-right across every fragment that declares
it, threading the accumulating context through; only then does the
request wrap back to the start of the pipe for the next stage.

![A single request sweeps the whole pipe once per lifecycle stage, wrapping back to the start of the pipe between stages; each merged stage's typed context output is exposed on the right](./img/htpipe-composition.svg)

Note the arrows coming *out* on the right: the merge produces a real
stage per row, whose output — in types and at runtime — is the previous
stage's context plus this stage's combined contributions. That makes the
composed handler a fragment like any other: an `HTPipe` result can be an
input to another `HTPipe`.

Per-stage chaining rules, for the curious: `sanitizeInputs` and
`redactResponse` chain output→input (so redactors stack, and each one's
input must accept the previous one's output); loaders and authorizers
merge their object contributions (right wins on a key clash), and each one
sees what the earlier ones of its kind returned; `execute` runs both, with
the same context, and keeps the right result. Across kinds the later stage
wins too: a `loadResources` that returns a key a `preAuthorize` provided
replaces it for every stage after it, so those stages must take the
loader's type. That includes the lifecycle's own keys: a `preAuthorize`
that returns `inputs` or `ambient` replaces `ctx.inputs` / `ctx.ambient`
(the merge is key by key, not deep), so return
`{ inputs: { ...ctx.inputs, requestedBy } }`, or put what it adds under a
key of its own.

### How many arguments

`HTPipe` takes any number of arguments, and the types check every one of
them. (Not an array spread, `HTPipe(a, ...rest)`, whose element count the
types can't know: that's a compile error, `HTPipe is given an array
spread (...fragments), whose fragments the types can't check; pass each
fragment as its own argument, or spread a tuple`, and the result is
marked, so a spread of it, `{ ...withExtras, ...HTPipe(Pre, Tail) }`, is
rejected where it is used too. `HTPipeWithInfer(a, ...rest)` is tsc's
TS2556. Pass the fragments as separate arguments, or spread a tuple,
`...([x, y] as const)`.) `HTPipeWithInfer`'s inline context inference
covers the first 16 arguments. Past the 16th, an unannotated inline
stage's `ctx` is a named empty type, so reading from it is a compile error
that says what to do:

```
Property 'principal' does not exist on type 'HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter'.
```

Annotate that stage, or type it with `stagesAfter`, or nest:
`HTPipeWithInfer(Authed, HTPipe(a, b, c), { … })` counts the nested pipe
as one argument, and an `HTPipe` result carries its types along. Past the
16th argument the fragments are still checked the same way; what a
shorter call reports on an argument is reported on the call itself
(TS2684, see "Type troubleshooting"), and again where the pipe is used.

### A small routes file

The same shared fragments power every endpoint in a router:

```ts
import { HTPipeWithInfer, SanitizeInputsSlices } from 'hipthrusts';
import { defineExpressHandler, toExpressHandler } from 'hipthrusts/express';
import { WithUserFromReq, RequireThingOwner } from './shared';

// GET /things — public list, no resource load
thingRouter.get('/', toExpressHandler(defineExpressHandler({
  sanitizeInputs:  () => ({}),
  preAuthorize:    () => true,
  finalAuthorize:  () => true,
  execute:         () => ThingModel.find({}, { _id: 1, name: 1 }).lean(),
  redactResponse:  (rows) =>
    rows.map((r) => ({ id: String(r._id), name: r.name })),
})));

// GET /things/:id — owner-only read
thingRouter.get('/:id', toExpressHandler(HTPipeWithInfer(
  WithUserFromReq,
  SanitizeInputsSlices({ params: (p: any) => ({ id: String(p.id) }) }),
  RequireThingOwner,
  {
    preAuthorize:   () => true,
    execute:        (ctx) => ctx.thing,
    redactResponse: (t) => ({ id: t.id, name: t.name, ownerId: t.ownerId }),
  },
)));

// PUT /things/:id — owner-only update
thingRouter.put('/:id', toExpressHandler(HTPipeWithInfer(
  WithUserFromReq,
  SanitizeInputsSlices({
    params: (p: any) => ({ id: String(p.id) }),
    body:   (b: any) => ({ name: String(b.name) }),
  }),
  RequireThingOwner,
  {
    preAuthorize:   (ctx) => ctx.ambient.user?.role === 'editor',
    execute:        async (ctx) => {
      ctx.thing.name = ctx.inputs.body.name;
      return ctx.thing.save();
    },
    redactResponse: (t) => ({ id: t.id, name: t.name }),
  },
)));
```

`RequireThingOwner` was authored once and is dropped into every endpoint
that needs ownership. Adding a `/things/:id/archive` endpoint takes
roughly four lines.

### Partial pipelines are the reuse unit

The currying story: export a **partial pipeline** — auth, sanitization,
loaders, anything shared — and compose it first in every endpoint. A
typical auth pipeline lifts the (maybe-absent) principal in
`extractAmbient` (lift-only, no denial there), then denies *and*
contributes in `preAuthorize`. Contribute the whole principal — including
per-request authorization data like access rows — so later stages never
re-fetch it:

```ts
// Lift only — extraction never denies.
const WithMaybePrincipal = ExtractAmbient((raw: NextRaw) => ({
  principal: raw.principal as Principal | null, // from gatherContext
}));

// Deny AND contribute: after this, ctx.principal is non-null downstream.
const RequireAuthenticated = PreAuthorize(
  (ctx: { ambient: { principal: Principal | null } }) =>
    ctx.ambient.principal
      ? { principal: ctx.ambient.principal } // carries its access rows
      : false,
);

export const Authed = HTPipe(WithMaybePrincipal, RequireAuthenticated);
```

### Trailing stages: an endpoint after a shared pipe

The dominant authoring shape is a shared partial pipeline plus ONE
endpoint-specific set of trailing stages, and those need **zero
annotations**: write them inline in `HTPipeWithInfer`, or with
`stagesAfter` for `HTPipe`.

```ts
import { HTPipe, HTPipeWithInfer, stagesAfter } from 'hipthrusts';

const Pipe = HTPipe(Authed, SanitizeInputsSlicesWithZod({ params: Params }));

export const GET = toNextHandler(HTPipeWithInfer(Pipe, {
  loadResources:  async (ctx) => ({            // ctx fully inferred:
    thing: await ThingModel.findById(ctx.inputs.params.id).lean().exec(),
  }),                                          //   principal, inputs, ambient…
  finalAuthorize: (ctx) => ctx.thing?.ownerId === ctx.principal.id,
  execute:        (ctx) => ctx.thing,
  redactResponse: (unsafe) => unsafe,
}), { gatherContext });

// the same stages, named, for HTPipe
const OwnerRead = stagesAfter(Pipe, { /* … the same stages … */ });
export const GET2 = toNextHandler(HTPipe(Pipe, OwnerRead), { gatherContext });
```

The stages are checked as `HTPipe` checks a fragment, with the same
sentences (a key nothing provides, a key a later stage replaces with
another type, the shapes `HTPipe` refuses). A key that is neither a stage
nor `responseMeta` is named: `finalAuthorise is not a stage or
responseMeta, so it would be ignored; did you mean finalAuthorize?`.
Pipe-internal requirements (like the scoped finders' `queryScope`) still
surface at the adapter boundary. The exported `PipeContext<typeof
SomePipe>` (or `ContextAt`) computes a pipe's accumulated context type if
you need it by hand.

Every stage is contextually typed, `responseMeta` included: a functional
`responseMeta` receives the **final context** — everything `execute` saw,
`execute`'s output keys, and `response` (the redacted response). With an
[`etag` stage](./lifecycle.md#conditional-get-the-etag-stage) in play a
`304` is possible, and that branch has no `response`, so the type makes
it optional — narrow with `if (ctx.response)`. That holds for an `etag`
in the same stages or in the pipe. A `responseMeta` with its own context
type, in any fragment, is checked against that final context like any
other stage (`responseMeta reads ctx.nothing, but no stage that runs
before responseMeta provides it`; a context typed with an index
signature, or not as an object, is an error too), and with an `etag` it
must declare `response` (and `execute`'s output keys) optional. (A
conditional expression `HTPipeWithInfer(flag ? withETag : Pipe, …)` is
typed by TypeScript as `Pipe`'s type alone, since `withETag`'s type is a
subtype of it, so its etag isn't seen: choose between two whole handlers,
or narrow `ctx.response` anyway. A pipe or stages object declared with a
union type is refused: see "Refused shapes".)

```ts
HTPipeWithInfer(Pipe, {
  loadResources: (ctx) => loadRollupHeader(ctx.inputs.params.id),
  etag:          (ctx) => ctx.header.computedAt ? `rollup-${ctx.header.computedAt.getTime()}` : null,
  execute:       (ctx) => assembleRollup(ctx),          // skipped on a 304
  ...RedactResponseWithZod(RollupResponse),
  responseMeta:  { headers: { 'Cache-Control': 'private, no-cache' } },
});
```

Declare the stages **in lifecycle order, `responseMeta` last**: each
stage's context is computed from the returns of the stages before it.

**Pre-built stages spread into the stages are fine.** A redactor or
authorizer built elsewhere — `...RedactResponseWithZod(Out)`, a
`RedactResponseSwitch`, a shared `FinalAuthorize((ctx: { doc: Doc }) =>
…)` — neither erases the other stages' contexts nor escapes checking:
the context it *declares* is checked against the context it will really
get, as in `HTPipe`. When nothing provides a key it needs (an optional or
`any`-typed key included), the adapter reports it (`finalAuthorize reads
ctx.doc, but no stage that runs before finalAuthorize provides it`).
(Before 1.3.0, a spread redactor whose context parameter was `any` —
every `RedactResponseWithZod` — silently turned every trailing stage's
`ctx` into `any`.)

**A stage that may be undefined** (`loadResources: flag ? loadDoc :
undefined`, a spread `{ finalAuthorize?: … }`) is refused (see "Refused
shapes"): `loadResources may be undefined (an optional key, Partial or |
undefined); hipthrusts doesn't compose a stage that may be missing:
branch inside it, (c) => (flag ? load(c) : undefined), or choose between
two whole pipes`. Write `loadResources: (c) => (flag ? loadDoc(c) :
undefined)` (a loader's `undefined` adds nothing to the context), and
declare what it may leave out optional where it is read (`(c: { doc?: Doc
}) => …`). Not `flag ? loadDoc(c) : {}`: TypeScript types that `{}`
(subtype reduction keeps the wider type), and the `doc` it may return is
lost to the stages after it.

After a stage that may leave a key out (a loader returning `{ doc }` or
`undefined`), the next inline stage's context is a union, and each member
without the key has it as optional `undefined`, as TypeScript types the
object literals of `flag ? { doc } : {}`: read it with `c.doc?.owner` or
`c.doc !== undefined && …`, or narrow on a discriminant. (`'doc' in c`
narrows nothing on such a union, as on TypeScript's own. That holds for a
union a stage *declares* too: after `{ kind: 'a'; a: A } | { kind: 'b'; b:
B }`, the next inline stage's members have the other's key as optional
`undefined`, so narrow with `c.kind === 'a'`, not `'a' in c`.)

The first unannotated extractor or sanitizer gets `unknown`, not `any`:
the raw request's and the canonical inputs' shapes are the adapter's, so
annotate it, or use the per-adapter `defineXHandler` helpers, which give
contextual typing to a single *whole* config object (and are the only way
to get a typed adapter-raw parameter in `extractAmbient`). One after
another of its kind gets what that one returns, as the lifecycle passes
it on: a sanitizer the previous sanitizer's output (`{}` if it is falsy),
an extractor the previous extractor's output, which the lifecycle spreads
over the raw request (to read a raw key too, annotate the parameter).

### finishPipe (deprecated)

`finishPipe(pipe, handler)` is `HTPipeWithInfer(pipe, handler)` for a
trailing handler, and code written for it compiles as it did. Its
handler may only declare `preAuthorize` / `loadResources` /
`finalAuthorize` / `etag` / `execute` / `redactResponse` / `responseMeta`
(an extraction or sanitization stage in it is tsc's excess-property
error, TS2353), and after an error in the call the adapter says `this
finishPipe call has a type error (reported at the call), so its handler
can't be checked here`. New code: use `HTPipeWithInfer(pipe, handler)`.


## Type troubleshooting

The accumulation and composition above aren't just runtime behavior —
they're carried in the types. Every stage's context parameter declares
what it needs, and a handler (or pipe) whose upstream stages can't
supply a declared key is rejected at compile time:

![Side by side: a pipe whose loadResources provides ctx.thing compiles; the same finalAuthorize without any loadResources is a type error](./img/stage-dep-typing.svg)

For an `HTPipe` result (`HTPipeWithInfer`'s and `finishPipe`'s are
`HTPipe` results), the problem is reported as one sentence starting with
`hipthrusts:`, in one of two places.

**Where the pipe is used** (the adapter, `executeHipthrustable`,
`withDefaultImplementations`): problems a fragment piped on later, or in
front, could still fix, such as a missing stage or a key nothing before
the stage provides yet, and the few in the table below that stay visible
in the stage types. A partial pipe (`HTPipe(San, LoadThing)`) is
fine on its own; the handler as a whole has to be complete. The adapter
reports the handler's **first** problem:

```
Argument of type '…' is not assignable to parameter of type
'{ hipthrusts_error: "hipthrusts: finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it"; }'.
```

That means: `finalAuthorize` declares `ctx.doc`, and no stage that runs
before it (`preAuthorize` / `loadResources`, or an earlier
`finalAuthorize`) returns an object with a `doc`. Fix the provider (or the
declared type), don't `as any` the handler.

**At the `HTPipe` call**: the other problems no other fragment can fix
(the table below), on the argument that brings them:

```
Argument of type '{ sanitizeInputs: (u: { slug: string; }) => { slug: string; }; }' is not assignable to parameter of type
'{ sanitizeInputs: …; } & { hipthrusts_error: "hipthrusts: sanitizeInputs reads unsafeInputs.slug, but the sanitizeInputs before it returns no such key"; } & Tpl<…>'.
```

A never-typed argument, a union-typed argument (also on the argument)
and, in an `HTPipeWithInfer` call with more than 16 arguments, the
problems above are reported on the call itself (TS2684,
"The 'this' context of type 'void' is not assignable to method's 'this'
of type '{ hipthrusts_error: "hipthrusts: …" }'", at the `HTPipe` name),
because no parameter type can report them. The failed call still returns
a typed result, which keeps the problem: wherever it is used (an
adapter, a spread, another `HTPipe` call) the same sentence is reported
again, so `toExpressHandler(HTPipe(…))` shows it twice. Fix the first one.
As with any call TypeScript rejects, the inline stages in a failed
`HTPipeWithInfer` call lose their inferred `ctx`, so each may also show
"Parameter 'c' implicitly has an 'any' type"; those go away with the
first error, and where its result is used it is reported as `this
HTPipeWithInfer call has a type error (reported at the call), so its result
can't be checked here`. (A plain `HTPipe` call with an unannotated stage reports the
sentence for it, and its result is reported where it is used as `argument
2's type is unknown: …` or `this HTPipe call has a type error (reported
at the call), so its result can't be checked here`.)
An argument whose type is a type parameter, as in a
generic helper `<T extends object>(frag: T) => HTPipe(San, frag)`, isn't
checked at the call (its type isn't known there). See "Generic helpers"
below for where it is checked.

| Problem | Reported |
| --- | --- |
| a chained `sanitizeInputs` or `redactResponse` can't take the previous one's output | at the call |
| an earlier stage of the same kind provides a key with an incompatible type, or lacks a nested key the stage reads | at the call |
| a `responseMeta` that isn't response metadata, static or as a function's result (`responseMeta has a key header, which the adapters don't read: they read only status and headers; did you mean headers?`, `responseMeta's status must be a number (the HTTP status code)`, `responseMeta's headers must be a plain object of header names to string values`, `responseMeta must be an object ({ status, headers }) or a function of the context that returns one` for a string, an array or `null`; `responseMeta has an index signature, so it may hold keys the adapters don't read: …` for a `Record<string, string>`; `responseMeta returns a Promise, which the adapters don't await; …` and `responseMeta returns undefined, but it must be an object …` for a function; each member of a union is checked as what it is); an adapter option written as a fragment's key (`finally is an adapter option, not a stage: pass it as the adapter's second argument, as toExpressHandler(pipe, { finally })`) | at the call (spread over a pipe at an adapter: where the pipe is used) |
| a stage typed `never`, or as a non-function (`{ preAuthorize: 5 }`); a stage that requires more arguments than the lifecycle passes it; a context parameter typed as a non-object (`(n: number) => …`) or with an index signature (unless its values are `any`); an `etag` that returns something other than an entity-tag; a fragment typed with an index signature | at the call |
| an argument that isn't a fragment (a function, an array, a primitive, one that may be `undefined` / `null`, one typed `{}`, a key that is neither a stage nor `responseMeta`); a shape `HTPipe` refuses (see "Refused shapes") | at the call |
| an argument typed `never`; a union-typed argument | at the call (on the `HTPipe` name; a union-typed argument also on the argument) |
| an unannotated stage parameter (`HTPipe` only) | at the call |
| an object given to an adapter that isn't a pipe: a hand-written config (`pass a pipe to the adapter, not an object: wrap it in defineExpressHandler({ … }), …`, naming the adapter's define function), a pipe whose stages a spread, `Object.assign` or destructuring changed (`a pipe whose execute was replaced by a spread or Object.assign is no longer checked as a pipe: …`, `a pipe given etag by a spread …`, `a pipe with its execute stage left out …`), an object written in the adapter call with an unannotated parameter (`a stage or responseMeta in this adapter call has an unannotated parameter, which an adapter doesn't type: …`) | where the pipe is used (the adapter's argument) |
| a `define*Handler` config's problems, the ones `HTPipeWithInfer` reports where the pipe is used included; type arguments given to it (`defineExpressHandler takes no type arguments: remove them (the define function types the stages)`, the call's only error, `<any>` included; `defineTrpcProcedure`'s says to annotate the stage that reads the input, which it types `unknown`); a `responseMeta` given to `defineTrpcProcedure` (`tRPC has no responseMeta: …`); in a generic function, an unannotated stage reading a value typed by the type parameter (`a stage of this defineTrpcProcedure call reads a value typed by a type parameter, …`) | at the call |
| an array spread | at the call (`HTPipeWithInfer`: TS2556) |
| a missing stage; a key nothing before the stage provides (including a key only a *later* stage of the same kind provides) | where the pipe is used |
| a key provided with an incompatible type by an earlier stage of another kind (a later fragment's stage may provide it again); the first `redactResponse` vs `execute`'s output (a later `execute` replaces it) | where the pipe is used |
| an `async` `preAuthorize`; a contribution that shadows `defer`, or is typed with an index signature; stages of one kind whose context types contradict each other | where the pipe is used (they stay in the stage types, so a spread keeps them) |
| a fragment typed `any`; a check that depends on a type parameter (a pipe adapted inside a generic function) | where the pipe is run: the adapters, the factories, `executeHipthrustable`, `withDefaultImplementations` (see "Generic helpers") |

The sentences:

| Sentence | Means |
| --- | --- |
| `the handler has no execute stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)` | a required stage is missing |
| `preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize` | an `async` `preAuthorize` (in `finishPipe`'s trailing handler, reported on the `finishPipe` call) |
| `loadResources reads ctx.principal, but no stage that runs before loadResources provides it` | nothing earlier provides the key (nested paths are named too: `ctx.inputs.slug`) |
| `finalAuthorize reads ctx.count as number, but the stages before finalAuthorize provide it as string` | provided, with an incompatible type |
| `finalAuthorize reads ctx.docs, but the stages before finalAuthorize provide it with a type that isn't assignable to the one read there` | the same, when the two types would print the same (two arrays, two object types), so the sentence can't name them; every `… as X, but … as Y` sentence takes this form then |
| `finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it with a compatible type` / `… but the stages before finalAuthorize don't provide it with a compatible type` | the fallbacks of the row above, when the types can't say more: compare the type the stage declares with what the stages before it return |
| `finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing` | only some results of the named earlier stage(s) have the key: a conditional load (`{ blocked } \| {}`, or `return {}` on one path), a loader typed `R \| undefined` / `R \| null` or written `id && { blocked }` (the lifecycle reads a result that isn't an object as `{}`), an authorizer's `{ scope } \| true` (`true` passes but provides nothing) (see "Conditional loads" below). A stage other than `preAuthorize` / `finalAuthorize` gets `… and handle the missing case`; when no single stage can be named, `… but not every result of the stages before finalAuthorize has it (one may return a value without it, or a falsy one); …` |
| `loadResources reads ctx.count as number, but the loadResources before it provides it as string` | an earlier stage of the same kind provides it, with an incompatible type (its value is what this stage sees) |
| `preAuthorize reads ctx.principal, but the preAuthorize before it may return a result without it; declare it optional in preAuthorize's context (principal?: …) and make preAuthorize deny when it is missing` | an earlier stage of the same kind provides the key in only some of its results (an optional-auth `token ? { principal } : true`, a loader's `id && { blocked }`); a reader that declares it optional (`(c: { principal?: User }) => !!c.principal && …`) compiles |
| `preAuthorize reads ctx.user.org, but the preAuthorize before it provides no such key` | an earlier stage of the same kind returns `user` without `org` (reported at the call) |
| `the preAuthorize stages declare context types that contradict each other, so no context satisfies them all` | e.g. `{ kind: 'a' }` and `{ kind: 'b' }` |
| `redactResponse reads unsafe.body, but the execute result has no such key` / `redactResponse reads unsafe.title as string, but execute returns it as number` / `redactResponse takes unsafe as string, but execute returns number` | the first redactor can't take `execute`'s output (`… reads unsafe.body, but not every execute result has it`: only some members of a union-typed result have the key) |
| `redactResponse takes unsafe, but execute returns a value whose type isn't assignable to the one it takes` | the first redactor's parameter doesn't fit `execute`'s output, and the two types would print the same, e.g. `lean()` rows (whose `_id` is an `ObjectId`) and a redactor annotated `(rows: { _id: string; name: string }[]) => …`. Drop the annotation and let the redactor be inferred, or make the types agree |
| `redactResponse takes unsafe as number, but the redactResponse before it returns string` (and the `reads …` forms) | a chained redactor can't take the previous one's output |
| `sanitizeInputs reads unsafeInputs.slug, but the sanitizeInputs before it returns no such key` (and the `… as …` / `takes …` forms) | a chained sanitizer can't take the previous one's output |
| `extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string` (and `… returns no such key`; `extractInputs reads canonical.…`) | a later extractor gets the raw input with the earlier one's output spread over it, so a key the earlier one returns must have the type the later one reads it as (`extractAmbient reads raw.readOnly, but the extractAmbient before it may return a result without it; …`: the earlier one's result may be falsy, which is read as `{}`) |
| `preAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { readOnly?: … }) and make preAuthorize deny when it is missing` | two `extractAmbient` stages compose into one that reads each result as `result \|\| {}` and merges them, so one written `session && { readOnly }` or typed `{ readOnly } \| undefined` contributes nothing when it is falsy, and a stage that reads the key as always set may get `undefined`. Declare it optional and decide (`c.ambient.readOnly === false`). A single `extractAmbient`'s result is `ctx.ambient` itself, which then may be `undefined` (`… provide it as undefined`) |
| `preAuthorize reads ctx.inputs.last4, but sanitizeInputs may return a result without it; declare it optional in preAuthorize's context (inputs: { last4?: … }) and make preAuthorize deny when it is missing` | the sanitizer's output is a union (a zod `discriminatedUnion`, `z.union`, `.or()`, `SanitizeInputsSwitch`, a hand-typed union), and only some members have the key. Read the union itself (`(c: { inputs: Pay }) => c.inputs.kind === 'card' ? … : …`, or an inline stage, which narrows by the discriminant), or the key as optional |
| `sanitizeInputs reads unsafeInputs.dryRun, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (dryRun?: …) and handle the missing case` | the first sanitizer gets the request's inputs with the `extractInputs` result spread over them (a falsy result as `{}`, for one `extractInputs` or several), so a key that only some of its results have may be missing |
| `sanitizeInputs reads unsafeInputs.force as boolean, but extractInputs returns it as string` | the first sanitizer reads a key that `extractInputs` returns with another type (`?force=false` is the truthy `'false'`); a key only some results have is compared where it is set, as is one a later extractor reads through an index signature |
| `sanitizeInputs reads unsafeInputs.query.q, but extractInputs returns no such key` (`… but extractInputs returns a type with an index signature, which may not have it; declare q in its result`) | the first sanitizer reads a nested key that a custom `extractInputs` doesn't return: return it from `extractInputs`, or read what it returns |
| `preAuthorize's type is a function type intersected with one that isn't (Object.assign over a stage types it as both the old stage and the new value), so the value may not be a function` | `Object.assign` (or an intersection type) put a value that isn't a function over a pipe's stage |
| `loadResources contributes ctx.defer, but that key is reserved by the lifecycle; rename it` | a contribution shadows a reserved key (in `finishPipe`'s trailing handler, reported on the `finishPipe` call) |
| `loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved defer included; declare the keys it returns (Record<string, never> or {} for none)` | a `preAuthorize`, `loadResources` or `finalAuthorize` result (or a member of it) typed `Record<string, …>`, or with a template-literal pattern key (`` Record<`flag_${string}`, boolean> ``; also what a `*To` / `*FromTo` helper returns when its key is typed `` `flag_${string}` ``, as a non-generic factory's parameter types every call: `` (key: `flag_${string}`) => LoadResourcesTo(load, key) ``). Such a result may hold any key, so the types can't say which one it holds. Declare the keys; make a factory generic in its key (`` <K extends `flag_${string}`>(key: K) => LoadResourcesTo(load, key) ``), so each call's result has its own key. A `Record<string, never>` member is read as `{}` |
| `finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)` | `(ctx: Record<string, boolean>) => !ctx.blocked`, and also `Record<string, unknown>`, `Partial<Record<string, boolean>>`, `Record<string, string \| undefined>`, a template-literal key (`` Record<`is${string}`, boolean> ``) or a number index: whatever the values, the types can't tell which keys the stage reads, so `!ctx.blocked` passes a request no stage gave `blocked` (also for `preAuthorize`, `loadResources`, `etag`, `execute`, and `redactResponse`'s second parameter). Declare the keys (`(ctx: { blocked?: boolean }) => ctx.blocked === false`); a stage that reads none takes `object`. Only an index signature whose values are `any` (`Record<string, any>`), or a context typed `any`, opts out. With declared keys next to the index signature (a zod `.passthrough()` schema's type) the sentence ends `declare the keys it reads, with no index signature (for zod, drop .passthrough()); a context typed any opts out`. An index signature nested inside the context (`inputs: Record<string, string>`) is fine |
| `finalAuthorize reads ctx.inputs.tags.kind, but the stages before finalAuthorize provide ctx.inputs.tags as a type with an index signature, which may not have it; declare kind in the type that provides ctx.inputs.tags` | a stage reads a key of a value that the stages before it type with an index signature (`tags: Record<string, string>`), which says nothing about whether the key is there. A chained sanitizer or redactor gets `sanitizeInputs reads unsafeInputs.page, but the sanitizeInputs before it returns a type with an index signature, which may not have it; declare page in its result`, and the first redactor `redactResponse reads unsafe.out, but execute returns a type with an index signature, which may not have it; declare out in execute's result`. Declare the key (`{ out: string } & Record<string, string>`), or read the value as the index signature it is (`(u: Record<string, string>) => u.out ?? ''`) |
| `finalAuthorize reads ctx.ambient.user as an object, but the stages before finalAuthorize provide ctx.ambient with an index signature, so user may be there as boolean; declare user in extractAmbient's result type` | a stage reads a key as optional (`ambient: { user?: { role } }`) that the stages before it provide only through an index signature whose values it doesn't take (`extractAmbient: (): Record<string, boolean>`). tsc doesn't compare an index signature with an optional key, but at run time the key may be there, a `boolean`. Declare the key in the result's type, or read it with the index signature's type. When a stage's result replaced `ctx.ambient` (or `ctx.inputs`), the sentence names it: `declare user in preAuthorize's ambient` |
| `two extractAmbient stages' results are merged into one object, but one returns a type with an index signature and the other returns reqId with a type that index signature doesn't allow; return the index-signature type under a key (flags: Record<string, …>)` | two extractors of a kind, one returning `Record<string, boolean>` and one `{ reqId: string }`: the merged object is typed as both, which no value is (a stage reading it as `Record<string, boolean>` would get `reqId`, a string), and either may replace the other's keys. Return the index-signature type under a key (`{ flags: Record<string, boolean> }`) |
| `finalAuthorize's context parameter is typed as an array, but the lifecycle passes finalAuthorize one context object: type it as an object type with the keys finalAuthorize reads` | a stage's context parameter typed `string[]` or a tuple. The lifecycle passes one context object |
| `finalAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)` | an authorizer typed to return a string or a number (other than `''` and `0`, which deny as `false` does): only `true` and an object pass, and such a result is a `500` at run time. Return `{ role }` to pass with what it found |
| `finalAuthorize may return an array, which the lifecycle refuses from an authorizer (the request fails with a 500); return true, false or a plain object (to pass with what it found, return it in an object: { found })` (`… a Map`, `a Set`, `an Error`, `a thenable`, `an iterable`) | an authorizer typed as returning an iterable or thenable object, or an `Error`: the lifecycle fails every request such a result passes |
| `finalAuthorize reads ctx.user.admin, but loadResources, which runs after preAuthorize, returns user without admin, and its user replaces preAuthorize's; return admin in loadResources's user too, or return it under another key` | a stage reads a nested key an earlier stage provides, but a stage that runs between them returns the outer key without it: the context is merged key by key, not deeply, so its `user` replaces the earlier one |
| `loadResources reads ctx.inputs.org, but preAuthorize returns inputs without org, and its inputs replaces sanitizeInputs's; return org in preAuthorize's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key` (also for `ambient` and `extractAmbient`, and for `execute`'s result read by `responseMeta`) | a stage before the reader returns `inputs` (or `ambient`), which replaces the lifecycle's `ctx.inputs` at runtime |
| `preAuthorize reads ctx.inputs.org, but the preAuthorize before it returns inputs without org, and its inputs replaces sanitizeInputs's; return org in that preAuthorize's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key` | the same, from a stage of the reader's own kind (reported at the call) |
| `finalAuthorize reads ctx.user.owner, but the last preAuthorize that returns user returns it without owner; return owner in that user (a stage's user replaces the user of any stage before it, one of its own kind too)` | more than one stage returns `user`, and the last of them, whose `user` is the one the reader sees, lacks `owner`: return it there |
| `loadResources reads ctx.inputs as an object, but preAuthorize may return inputs as undefined, and its inputs replaces sanitizeInputs's; return an object in every case` (`… but sanitizeInputs may return undefined, which the lifecycle passes on as ctx.inputs; …` when no stage replaced it) | a result such as `{ inputs: admin ? { … } : undefined }`, or a sanitizer that may return `undefined`, leaves `ctx.inputs` undefined (also for `ambient`) |
| `responseMeta reads ctx.inputs, but execute may return inputs as undefined, and its inputs replaces sanitizeInputs's; return inputs in every result` | a union of object literals, one of which has `inputs`, types the others `inputs?: undefined` (at run time such a result leaves `ctx.inputs` as it was) |
| `loadResources reads ctx.inputs, but a stage before loadResources may leave it undefined; return an object in every case` | as the two rows above, when the types can't name the stage whose result leaves `ctx.inputs` (or `ctx.ambient`) undefined |
| `responseMeta reads ctx.inputs, but execute returns any, which the lifecycle spreads over the context, so the types can't tell what it holds; give execute a return type` | an annotated `responseMeta` after an `execute` typed `any` (`JSON.parse`, an untyped `.json()`): its result is spread over the final context, so it may replace any key. Type the result: `execute: () => JSON.parse(s) as Out` |
| `this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead` | an `HTPipe` argument or `finishPipe` handler typed `Record<string, F>` (also with stages declared next to the index signature) |
| `preAuthorize is typed never, so it is not a stage function` | a stage key whose value is typed `never` |
| `preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage` | a stage key whose value's type isn't a function type: a non-function, a union with one, `unknown`, `Function` or a class (`undefined` means no stage) |
| `preAuthorize requires more than one argument, but the lifecycle calls it with one` (`redactResponse … more than two arguments …`) | a stage with a required parameter the lifecycle never passes |
| `loadResources's context parameter is not typed as an object, but the lifecycle always calls loadResources with the context object` | e.g. `(n: number) => …` (also for `preAuthorize`, `finalAuthorize`, `etag`, `execute`, and `redactResponse`'s second parameter) |
| `loadResources's context parameter is typed never, but the lifecycle always calls loadResources with the context object` | e.g. `(n: never) => …` (also for the same stages) |
| `etag returns number, but an etag stage must return a string, a { value, weak } object, null or undefined` | an `etag` stage whose result can't be an entity-tag (`etag reads ctx.principal, but no stage that runs before etag provides it` and the other stage checks apply to `etag` too; it gets `execute`'s context) |
| `the handler's preAuthorize stage may be undefined (a handler needs …)` | a pipe result whose required stage a spread or `Object.assign` replaced with one that may be undefined, piped again (`HTPipe({ ...pipe, preAuthorize: flag ? f : undefined })`; an adapter refuses such a pipe as it is: `a pipe whose preAuthorize was replaced by a spread or Object.assign is no longer checked as a pipe: …`) |
| `argument 3 is typed never, so it is not a fragment` | an `HTPipe` argument typed `never` (e.g. an intersection of contradictory types) |
| `argument 3 is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }` | a stage function passed as an argument, which the lifecycle would never call |
| `argument 3 is an array, not a fragment (an object of stages); pass each fragment as its own argument` | an array of fragments as one argument |
| `argument 3 is string, not a fragment (an object of stages)` | a primitive argument |
| `finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?` (`… check its spelling (the stages: …), or keep other data outside the stages: { note, handler }` when no stage key is close) | a fragment, a hand-written config given to a core entry point, or a pipe result spread at an adapter, with a key the lifecycle never reads: a misspelt stage, or data such as a note or a route table's `path` (keep it next to the handler, `{ path, handler }`, and pass `handler`) |
| `argument 3 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes` | an argument that may be `undefined` or `null` (`flag ? Fin : undefined`) |
| `argument 2 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? fragment : {} as {}, which hides the fragment's stages; …` | an argument typed `{}` or `object`, as `flag ? Frag : {}` often is: see "Refused shapes" below |
| `finalAuthorize may be undefined (an optional key, Partial or \| undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes` | see "Refused shapes" below |
| `finalAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))` | see "Refused shapes" below |
| `argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)` | see "Refused shapes" below |
| `finalAuthorize's context parameter is optional or a union type; the lifecycle always passes finalAuthorize one context object: type it as one object type, with the keys that may be missing optional` | see "Refused shapes" below |
| `finalAuthorize is typed any, so hipthrusts can't check it; give it a function type` | see "Refused shapes" below |
| `HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple` | an array spread (`HTPipeWithInfer`: TS2556 says the same, with fewer than 17 separate arguments) |
| `a stage in this HTPipe call has an unannotated parameter, and HTPipe doesn't infer stage types: annotate it, (c: { … }) => …, write those stages with stagesAfter(pipe, { … }), which types them from the pipe before them, or call HTPipeWithInfer, which infers them` | an `HTPipe` argument with an inline stage whose parameter has no type (see "Three entry points") |
| `argument 2's type is unknown: it is typed unknown, or (in an HTPipe call with an error) it has a stage with an unannotated parameter, which HTPipe doesn't type; pass a fragment whose stages have declared types` | where the result of such a call is used |
| `this HTPipe call has a type error (reported at the call), so its result can't be checked here` / `this HTPipeWithInfer call has a type error (reported at the call), so its result can't be checked here` / `this defineExpressHandler call has a type error (reported at the call), so its result can't be checked here` / `this stagesAfter call has a type error (reported at the call), so its stages can't be checked here` | where the result of a call TypeScript couldn't type is used |
| `this defineExpressHandler call was given type arguments (reported at the call), so its result can't be checked here` | where the result of a define call given type arguments (`defineExpressHandler<In>({ … })`) is used; the call reports `defineExpressHandler takes no type arguments: …` |
| `a stage of this defineTrpcProcedure call reads a value typed by a type parameter, which defineTrpcProcedure can't infer through: annotate the stages that read it, as execute: (c: { inputs: T }) => …` | a define call inside a generic function, whose stages read a value typed by its type parameter (with a TS2339 on the stage) |
| `this config's type makes extractAmbient, extractInputs, loadResources and etag optional, as HttpHandlerConfig does, and hipthrusts doesn't compose a stage that may be missing: drop the HttpHandlerConfig annotation, and let defineExpressHandler type the stages` (`… and annotate the stages` at `HTPipe`) | a config annotated `HttpHandlerConfig<…>` given to a define function or `HTPipe`. Given to the adapter as it is (`toExpressHandler(cfg)`), the first error is `pass a pipe to the adapter, not an object: …`. Drop the annotation: `const cfg = defineExpressHandler({ … })` |
| `the handler may be undefined` | the adapter's argument may be `undefined` (or `null`) |
| `this handler is a stagesAfter result, or spreads one, which holds only the stages written after its pipe; compose it after its pipe with HTPipe, not by spreading it into an object: HTPipe(pipe, stagesAfter(pipe, { … }))` | a `stagesAfter` result (or a spread of one, also next to its pipe's stages: `{ ...pipe, ...stages }`) given to an adapter (`argument 1 is a stagesAfter result, …` as `HTPipe`'s first argument) |
| `stagesAfter's first argument is 5, not a pipe or fragment (an object of stages); pass the pipe the stages run after` | `stagesAfter` given something other than a pipe or fragment first (a function, an array, a primitive, `undefined`; another `stagesAfter` result is named as such) |
| `stagesAfter's first argument may be undefined; hipthrusts doesn't type stages after a pipe that may be missing: pass the pipe the stages run after` / `stagesAfter's first argument is a stagesAfter result, which holds only the stages written after its own pipe; pass the whole pipe they make: stagesAfter(HTPipe(pipe, stages), { … })` | the forms of the row above for a pipe that may be `undefined` or `null`, and for another `stagesAfter` result |
| `this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)` | see "Generic helpers" below |
| `this handler is typed never, so there are no stages to check; combining values whose types conflict (Object.assign, an intersection type) can make a type never` | an adapter or a core entry point given a handler typed `never` (TS2684, on the call) |
| `this finishPipe call has a type error (reported at the call), so its handler can't be checked here` | at the adapter, after an error in the `finishPipe` call (a misspelt stage, an extraction stage in the handler, a `responseMeta` that isn't a `ResponseMeta` or a function returning one) |
| `finalAuthorize was composed with ctx.tenant in its context, but after the pipe's stages were changed (a spread override, Object.assign, a stage left out), no stage that runs before finalAuthorize provides it` | a stage of an `HTPipe` / `finishPipe` result lost a key its context had when it was composed (see below) |
| `redactResponse was composed with the old execute's result, and the new execute returns more (token); leave it out too and add it again with the new execute` (`… returns a different type; …`, `… returns an object with an index signature; …`); `redactResponse was composed with the old execute's result, which is typed any, so it can't be checked against the new execute; leave it out too and add it again with the new execute` | a redactor inferred from a pipe's `execute`, kept when that `execute` was left out and replaced, and the new one returns anything but the old one's type or that type with its top-level `null`, `undefined` or both removed; or, with the `… which is typed any, …` sentence, the old `execute` returned `any` (`JSON.parse`, an untyped `.json()`), so no new result can be checked against it (see "Spreads and overrides" below) |
| `redactResponse was composed with an earlier execute's result, and the execute added after it returns more (token); leave redactResponse out and add it again after the new execute` (and the same `a different type` / `an object with an index signature` forms); `redactResponse was composed with an earlier execute's result, which is typed any, so it can't be checked against the execute added after it; …` | the same for an `execute` added after such a redactor (`HTPipeWithInfer(pipe, { execute })`), whose result is the one redacted, or after a redactor typed from an `execute` that returns `any` |
| `Property 'id' does not exist on type 'never'` (TS2339, in an inferred `redactResponse`) / `redactResponse takes unsafe as never, but execute returns an object` | an `execute` given as an inline call to a generic function (`HTPipeWithInfer(pipe, { execute: makeExec(load), redactResponse: (u) => ({ id: u.id }) })`): TypeScript infers the call's type parameter from the contextual type, before it knows the result, so the redactor's parameter becomes `never`. Hoist the call: `const exec = makeExec(load); HTPipeWithInfer(pipe, { execute: exec, redactResponse: (u) => ({ id: u.id }) })` |
| `redactResponse was composed with unsafe.n, as the old execute returned it, but …` / `… as an earlier execute returned it, but …` | the kept (or earlier-composed) redactor reads a key the new result has with another type, or lacks, or takes a top-level shape the new result doesn't have (`redactResponse was composed with unsafe as an array, as the old execute returned it, but execute returns an object; …`): leave it out and add it again with (or after) the new `execute` |
| `responseMeta was composed with ctx.secret, as the old execute returned it, but the new execute doesn't return it; leave responseMeta out too and add it again with the new execute, or annotate its parameter with only what it reads` | an inferred `responseMeta` kept when its pipe's `execute` was left out and replaced by one that doesn't return the key it read |
| `HipReservedContextKey<"loadResources", "defer", "hipthrusts: loadResources contributes ctx.defer, but that key is reserved by the lifecycle; rename it">` | a `define*Handler` stage returns the reserved `defer` |
| `Property 'doc' does not exist on type '{ inputs: …; defer: Defer; }'` (TS2339, on an inline stage's `ctx`) | in one object of an `HTPipeWithInfer` or define call, the stage that reads `doc` is written before the stage that returns it, and TypeScript types the stages in the order they are written. Write them in lifecycle order: `extractAmbient`, `extractInputs`, `sanitizeInputs`, `preAuthorize`, `loadResources`, `finalAuthorize`, `etag`, `execute`, `redactResponse`, `responseMeta` last |

What counts as provided matches the runtime: a stage sees only what the
stages *before* it returned, so reading a key only a later stage of the
same kind contributes is an error, and a key nothing provides is an error
whatever its declared type — optional, `any` or `unknown` included (it's
always `undefined` at runtime). That holds for a top-level context key,
and one level down under `ctx.ambient` and `ctx.inputs`, which the
lifecycle builds from the extractors' and sanitizers' results: `(c: {
ambient: { reqId: string; blocked?: boolean } }) => !c.ambient.blocked`
with no extractor that returns `blocked` gets `preAuthorize reads
ctx.ambient.blocked, but no stage that runs before preAuthorize provides
it`. Deeper keys, and the keys of any other context value (a loaded
`doc: { archived?: boolean }`), are compared by tsc's own rules, under
which an optional key the provided type leaves out is fine. Two ways to
reach the nested rule with code 1.4.0 accepted:

- **A conditional fragment.** `HTPipe(ReqId, flag ? UserExt : {}, …)`
  with `(c: { ambient: { reqId: string; user?: User } }) =>
  c.ambient.user?.role === 'admin'`: TypeScript types `flag ? UserExt :
  {}` as `{}` (the extractor's type is a subtype of `{}`), so the types
  don't see the extractor at all, and the argument typed `{}` is refused
  (see "Refused shapes"). Spread (`{ ...(flag ?
  UserExt : {}) }`) or typed `{ extractAmbient?: … }`, the extractor may be
  undefined, and a union that keeps both members (`flag ? UserExt :
  GuestExt`) is a union-typed argument: both are refused (see "Refused
  shapes"). Make the extractor definite and its result conditional:
  `{ extractAmbient: (raw) => ({ user: flag ? raw.req.user : undefined })
  }`. (The rule stays because the same form fails open with a deny
  check: `flag ? BlockExt : {}` with `!c.ambient.blocked` passes everyone
  when the flag is off.)
- **A shared context type.** A stage typed with an app-wide
  `AppAmbient` (`{ reqId: string; user?: User; locale?: string }`) in a
  pipe whose extractor returns only `{ reqId, user }` gets `preAuthorize
  reads ctx.ambient.locale, but no stage that runs before preAuthorize
  provides it`, though the stage never reads `locale`: the types can't
  see which keys a function body reads, only what its parameter
  declares. Declare what the stage reads: `(c: { ambient: Pick<AppAmbient,
  'reqId' | 'user'> })`. A context typed `any`, or with an
index signature whose values are `any` (`Record<string, any>`), opts out
and requires nothing; any other index-signature context
(`Record<string, boolean>`, `Record<string, unknown>`, a zod
`.passthrough()` type) is refused, since the types can't tell which keys
it reads (a deny check `!ctx.blocked` would pass a request no stage gave
`blocked`): declare the keys it reads. (A sanitizer whose *output* is such a type,
`SanitizeInputsWithZod(z.looseObject({ body }))`, is fine: its declared
keys are provided in `ctx.inputs`, and a key only its index signature
covers is provided to a reader that declares it optional with a type the
index signature's values fit (`(c: { inputs: { page?: string } })` after
`Record<string, string>`), as for `ctx.ambient`; a reader that declares
it required gets `… provide ctx.inputs as a type with an index signature,
which may not have it; declare page in sanitizeInputs's result type`.
So is one whose output is a union of objects, such as a
zod `discriminatedUnion`: each member's keys are provided, a reader typed
with the union or narrowing by the discriminant compiles, and a key only
some members have is provided to a reader that declares it optional.
An inline stage that `HTPipeWithInfer` or `stagesAfter` types sees only
the sanitizer output's declared keys in `ctx.inputs` (a key only its
index signature covers is a TS2339 there: annotate the stage, reading the
key optional). A chained sanitizer, or a stage reading `ctx.ambient`
typed with an index signature, reads any key through it as present, as
TypeScript types `record[key]` unless `noUncheckedIndexedAccess` is on:
turn that option on, or annotate the stage with the keys it reads.) An
authorization stage's result provides its keys only when it is an
object: `true` passes and provides nothing, and any other value
(`false`, `''`, `0`, `null`, `undefined`) denies, so no later stage
runs: `ctx.ambient.token && { principal }` provides `principal`. A
loader's result that isn't an object provides nothing (the lifecycle
reads a falsy one as `{}`). Piped
`execute`s all get the same context, so a second `execute` can't read the
first one's result. A key that a union-typed return provides in only
some members isn't provided to a stage that declares
it non-optional, since a member without it may be the one it gets (see
"Conditional loads" below); nor is it if some member provides it with a
type the reading stage doesn't take;
likewise, every member of an `execute` result typed as a union must fit
`redactResponse`. A possibly-`undefined` `HTPipe` argument is an error at
the `HTPipe` call (it throws at runtime).

**Refused shapes.** A few stage and fragment shapes are refused, each
with a sentence that names the rewrite. Their checks took a lot of type
machinery and kept letting a stage run without what it reads in some
arrangement, and each has a plain way to write it:

- **A stage that may be undefined**: an optional key (`{ finalAuthorize?:
  F }`), `F | undefined`, a `Partial<…>`, `{ finalAuthorize: flag ? check
  : undefined }`. `finalAuthorize may be undefined (an optional key,
  Partial or | undefined); hipthrusts doesn't compose a stage that may be
  missing: branch inside it, (c) => (flag ? check(c) : true), or choose
  between two whole pipes`. Make the stage definite and branch inside it,
  doing nothing when the flag is off: `true` for an authorizer,
  `undefined` for `loadResources` and `etag`, `{}` for `extractAmbient`,
  `raw` for `extractInputs`, the input for `redactResponse` (and for a
  `sanitizeInputs` after another one). TypeScript types `flag ? x : {}`
  as `{}`, and `flag ? x : y` as `y` when `x` is a subtype of `y`, which
  drops the keys only `x` has; so for an extractor, and a sanitizer,
  declare the result type: `(raw): { user?: User } => (flag ? extract(raw)
  : {})`, `(u: In): Out | In => (flag ? sanitize(u) : u)`. The sentence
  gives each kind's rewrite. A first `sanitizeInputs` has nothing to pass
  on, so choose between two whole pipes. An argument that may be
  `undefined` or `null` (`flag ? Fin : undefined`) gets `argument 3 may be
  undefined; hipthrusts doesn't compose a fragment that may be missing:
  …`. A functional `responseMeta` is a stage here too (the adapters call
  it with the final context): `branch inside it, (c) => (flag ? meta(c) :
  {})`; an object `responseMeta`, optional or not, isn't.
- **An argument typed `{}`** (or `object`). TypeScript types `flag ?
  fragment : {}` as `{}` when the fragment isn't an object literal (its
  type is a subtype of `{}`), which hides the fragment's stages. `argument
  2 is typed {}: a fragment typed {} provides nothing, and TypeScript types
  flag ? fragment : {} as {}, which hides the fragment's stages; hipthrusts
  doesn't compose a fragment that may be missing: make its stages
  conditional instead, or choose between two whole pipes`. An empty
  fragment does nothing: leave it out.
- **A stage typed as a union of functions** (`{ finalAuthorize: flag ? f
  : g }`). `finalAuthorize's type is a union of functions (as from flag ?
  f : g); write one function that branches: (c) => (flag ? f(c) : g(c))`
  (`(u, c) => …` for `redactResponse`, `(raw) => …` for an extractor,
  `(u) => …` for `sanitizeInputs`). Type the branching function's context
  with what either branch reads.
- **A union-typed fragment** (`HTPipe(San, flag ? asAdmin : asMember,
  …)`, also a union of two `HTPipe` results, and a `finishPipe` pipe or
  handler typed as a union). `argument 2's type is a union of fragments
  (as from flag ? a : b); hipthrusts doesn't compose union-typed
  fragments: make the stages conditional instead (one fragment whose
  stages branch inside), or choose between two whole pipes, flag ?
  HTPipe(…, a) : HTPipe(…, b)`, on the argument and on the `HTPipe`
  name. Choosing between whole handlers at the adapter
  (`toExpressHandler(flag ? pipeA : pipeB)`) compiles: each member is
  checked as a handler, and passes only if every member does.
- **A context parameter that is optional or a union type** (`(c?: Ctx)
  => …`, `(c: Ctx | undefined) => …`, `(c: A | B) => …`, `(c: A | true)
  => …`).
  `finalAuthorize's context parameter is optional or a union type; the
  lifecycle always passes finalAuthorize one context object: type it as
  one object type, with the keys that may be missing optional`. The
  lifecycle passes one context object, and the checks can't tell which
  member a stage that narrows expects. Write `(c: { principal?: User;
  doc?: Doc }) => …`. An inline stage is fine: its parameter is typed with
  the context the pipe before it gives (a union after a loader typed `{
  doc } | {}`, which the stage reads with `c.doc?.…`).
- **A stage typed `any`**. `finalAuthorize is typed any, so hipthrusts
  can't check it; give it a function type`. (A whole fragment typed `any`
  is accepted by `HTPipe`, and rejected where the pipe is run: see
  "Generic helpers".)

Union-typed *data* is fine: a stage that returns a union, a sanitizer
whose output is a union, an `execute` result typed as a union. The valid
code each refusal rejects is kept in the repository's `test/refused/`.

**Generic helpers.** A helper generic over a fragment can build a pipe
and return it; its result is checked where it's used with a concrete
type:

```ts
const withAuth = <T extends object>(frag: T) => HTPipe(San, Pre, frag);
toExpressHandler(withAuth({ finalAuthorize, execute, redactResponse })); // checked here
```

The same helper adapting the pipe inside the generic function is
rejected, and so is running it there (`executeHipthrustable`,
`withDefaultImplementations`, a `make*HandlerFactory` converter):

```ts
function route<T extends object>(frag: T) {
  return toExpressHandler(HTPipe(San, Pre, frag, Tail)); // error
}
```

Inside the function, nothing is known about `T`: TypeScript checks such
a call against a stand-in that every check accepts, and once the pipe is
an Express handler, nothing checks it again where `route` is called. So
`route({ finalAuthorize: (c: { principal?: User }) => … })`, whose
`principal` nothing provides, would otherwise compile and run. The
sentence (`this handler can't be checked: a fragment's type is any, or a
check depends on a type parameter; …`) is in the parameter type tsc
prints, `HipGate<{ hipthrusts_error: "hipthrusts: …" }, …>`, on the
error's first line for the adapters, the factories and `finishPipe`
results. For `withDefaultImplementations` and `executeHipthrustable`
inside a generic body, the first line ends in `HipConfigGate<...>`, and
the sentence is on the last line of the error's elaboration. The same
goes for a stage whose context parameter is typed by the function's type
parameter (`(c: C) => …`), and for `finishPipe` of a type-parameter pipe.
A type parameter that only sits inside a contribution no stage reads
(`{ doc: D }`), or in a sanitizer's generic output that no stage reads,
doesn't stop the check. A fragment typed `any` is rejected the same way, wherever it was
piped in (its result carries a type-only `hipthrusts_unchecked` key,
which a spread or a re-pipe keeps). Give it its real type, or, knowing
the check is skipped, cast the finished handler (`pipe as any`).

**Type-check cost.** Each `HTPipe` call is checked on its own, so the
whole check grows linearly with the number of handlers; what each call
costs depends on what it holds. Measured with TypeScript 6.0, in
instantiations per call (on top of a fixed cost of about 0.25M for the
library's types), against the previous types:

| one call | instantiations | previous types |
| --- | --- | --- |
| a shared front pipe and 2 to 4 inline stages | about 16,600 | about 2,400 |
| 6 inline stages, each reading `ctx` | about 28,600 | about 3,700 |
| inline arguments reading `ctx`: 4 / 8 / 12 / 16 | 12,300 / 39,300 / 81,200 / 140,400 | 2,600 / 5,800 / – / – |

(– : the previous types rejected that call. The other rows were measured
before the checks for the refused shapes, which add about 12% to the
first row.) So an `HTPipeWithInfer` call's cost grows roughly
quadratically in inline arguments that read `ctx`, since each one's
context is computed from the arguments before it. A nested `HTPipe` counts as one argument of the outer call,
and a pre-built fragment (a `const` with its own types) has no context
to infer, so moving stages into either keeps a long call cheap. On a
large application, the whole check took about 3.4M instantiations
against 2.4M with the previous types, and about 15% longer (33s against
29s, measured at 3.3M), in about the same memory.

By entry point (`pnpm bench:types`, per endpoint of the common shape: a
shared pipe, then `loadResources`, `finalAuthorize`, `execute`, a
spread-in redactor and a `responseMeta`): `HTPipeWithInfer(pipe, { … })`
about 14,800 instantiations, `HTPipe(pipe, stagesAfter(pipe, { … }))`
about 15,400, `finishPipe` about 14,300, and the same stages annotated,
in `HTPipe(pipe, { … })`, about 8,800. Each is linear in the number of
endpoints, and a declared fragment adds about 2,800 to an `HTPipe` call
whatever its position.

**Spreads and overrides.** An `HTPipe` result keeps its checks through a
spread (`{ ...pipe }`), including the problems reported at its `HTPipe`
call, and so does a spread or `Object.assign` that only adds or changes
a key that isn't a stage (`{ ...pipe, responseMeta }`, over a pipe that
has a `responseMeta` too): an adapter takes it, and checks the new
`responseMeta`. (A functional `responseMeta` there needs its context
annotated: an adapter doesn't type an unannotated one written in its
call, and says so;
`HTPipeWithInfer(pipe, { responseMeta: (ctx) => … })` types it.) A
spread of two pipes (`{ ...a, ...b }`) is not a pipe: an adapter
refuses it; compose them with `HTPipe(a, b)`. Once its stages are
changed afterwards (`{ ...pipe, execute }`, `Object.assign`, an
intersection type, a stage left out by destructuring, over any stage or
the `etag`), an adapter refuses it (`a pipe whose execute was replaced
by a spread or Object.assign is no longer checked as a pipe: …`). An `HTPipeWithInfer`
argument **adds** its stages to the pipe's, it doesn't replace them:
`HTPipeWithInfer(pipe, { execute })` runs both `execute` stages (the
response is the last one's: unless it returns the first one's type, or
that type with its top-level `null`, `undefined` or both removed, a redactor
inferred from the first one's result is an error, `redactResponse was
composed with an earlier execute's result, and the execute added after
it returns more (token); leave redactResponse out and add it again after
the new execute`), and a second authorizer must pass as well
as the pipe's. A `responseMeta` isn't a stage, and is replaced:
`HTPipeWithInfer(pipe, { responseMeta })` answers with the new one alone
(the pipe's `status` and `headers` aren't merged into it). To replace a
stage, as the spread meant, leave it out first: `const { execute: _old,
...rest } = pipe`, then
`HTPipeWithInfer(rest, { execute: (c) => … })`, which types the new
stage from the rest and checks the rest against it (see
[adapters.md](./adapters.md#http-response-metadata)). Leaving a stage
kind out removes every stage of that kind the pipe composed, including
ones from a shared base fragment: `const { finalAuthorize: _, ...rest }`
drops the base's ownership check too, so add it back in the new
`finalAuthorize`. A replacement that returns something other than the
old one (an `execute` with fewer keys, or more) also needs the stages typed from
the old one, an inferred `redactResponse` or functional `responseMeta` or
a stage that read its keys, left out and added again with it (`const {
execute: _e, redactResponse: _r, ...rest } = pipe; HTPipeWithInfer(rest,
{ execute, redactResponse: (u) => … })`), or, all but the redactor,
annotated with what they read. A kept inferred redactor accepts only a
new result of the old one's type, or that type with its top-level
`null`, `undefined` or both removed (`findById()` →
`findById().orFail()`, `T | null` → `T`, `T | null | undefined` →
`T | null`); after such a step, a later replaced or added `execute` is
still compared with the type the redactor was written for. "The same
type" is as TypeScript sees it, with no exception: an intersection and
the object it makes (`{ a: string } & { b: string }` and
`{ a: string; b: string }`), a class with `private` or `protected`
members and a plain object with its public keys, a `readonly` modifier,
and `{ b?: string }` for `{ b: string | undefined }` all count as
different.
Any other change, wider, narrower (also deep down: a nested
`string | null` → `string`, a literal for a `string`, fewer keys) or a
different array, tuple or union shape, is an error, and the fix is
always to leave it out and add it again with the new `execute`:
`redactResponse was composed with unsafe.n, as the old execute returned
it, but …`, `… and the new execute returns more (token); leave it out
too and add it again with the new execute` (a new key, which an
omit-style redactor would pass on), `… returns an object with an index
signature; …` or `… returns a different type; …`. A redactor inferred
from an `execute` that returns `any` (`JSON.parse`, an untyped
`.json()`) is checked too: such a pipe can't keep it across a replaced
or added `execute`, even one that returns `any` again, so leave it out
and add it again. A redactor whose
parameter is annotated, `(u: any)` over a typed result included, or has
a default (`(u = fallback) => …`, whose parameter type gains
`| undefined`) isn't checked (`(u: any)` over an `any` result can't be
told apart from an inferred one, and is checked like one): see
[lifecycle.md](./lifecycle.md). Over an `any` result, a new `execute`
that carries the pipe's own `execute` type (another such pipe's
`execute`, a function annotated `typeof pipe.execute` or typed from a
`Pick` of the pipe, an identity wrapper around one) can't be told apart
from the kept one when it is spread into the pipe, merged in with
`Object.assign` or given to a define function
(`{ ...rest, execute: other.execute }`), so it isn't checked there;
given in a separate argument (`HTPipeWithInfer(rest, { execute })`) it
is. A wrapper around the pipe's own `execute` that doesn't keep its type
counts as a new one. A kept `responseMeta` gets
`responseMeta was composed with ctx.secret, as the old execute returned
it, …`. A new first `extractAmbient`, `extractInputs` or
`sanitizeInputs` reads the adapter's raw request or canonical inputs,
which `HTPipeWithInfer` doesn't know (an unannotated parameter is
`unknown` there): give it to the adapter's define function, which types
it and checks the rest against it, `const { sanitizeInputs: _, ...rest }
= pipe; defineExpressHandler({ ...rest, sanitizeInputs: (i) => … })`, or
annotate its parameter with the adapter's exported type
(`ExpressRawInputs`). (`defineTrpcProcedure` types tRPC's input
`unknown`, so annotate it there, and leave out a `responseMeta` the pipe
has, which it refuses: `const { sanitizeInputs: _s, responseMeta: _m,
...rest } = pipe; defineTrpcProcedure({ ...rest, sanitizeInputs: (i:
Input) => … })`.) Piped again
(`HTPipe({ ...pipe, execute })`), it's checked from the stage types it
then has, so a stage written there must have a declared type.
(`Object.assign` types a replaced stage as the pipe's stage *and* the new
value, which tsc reads as an overload set; the checks read the new
value, its last signature, so a new stage that needs more arguments than
the lifecycle passes is still an error, and so is a value that isn't a
function. A declared overload set's last signature is read only if the
others don't take what the pipe's stage takes.) An inline stage's type
(in `HTPipeWithInfer` or `stagesAfter`, or a `finishPipe` trailing
stage's) reads every key contributed before it when it was composed, so
an override that drops one of those keys is an error, with the
`… was composed with ctx.… in its context …` sentence; build the pipe
again from its fragments instead. A stage that reads a key, an optional
one included, keeps a required context parameter in the result's type,
so the checks read it as before. A stage that a spread or
`Object.assign` replaces is checked for the shapes `HTPipe` refuses (a
required stage replaced by one that may be undefined gets `the handler's
finalAuthorize stage may be undefined (…)`).

For a security-relevant redactor, prefer the pick style
(`(u) => ({ id: u.id, name: u.name })`) to the omit style: see
[lifecycle.md](./lifecycle.md) on `redactResponse`.

An **adapter takes only a pipe**: an `HTPipe`, `HTPipeWithInfer` or
`finishPipe` result, or a `define*Handler` / `defineTrpcProcedure`
result. A **hand-written** config (an object written as a literal or
declared) given to an adapter is refused, with `pass a pipe to the
adapter, not an object: …` at the argument (TS2345, `Property
'hipthrusts_error' is missing …`): wrap it in the adapter's
`define*Handler({ … })`, or in `HTPipe(config)` if its stages are
annotated. (1.4.0 checked it per stage, with errors naming a branded
marker such as `HipDepNotMet<"finalAuthorize", "doc">`; those checks
missed some problems, and typed an unannotated stage parameter `any`, so
`{ ...pipe, finalAuthorize: (c) => !c.doc?.locked }` compiled and passed
everyone.) A hand-written config given to a core entry point
(`withDefaultImplementations`, `executeHipthrustable`) gets the checks
`HTPipe(config)` makes, with the same sentences; one typed with an index
signature keeps the per-stage checks.

A stage returning an object with a key the lifecycle reserves (`defer`)
is rejected with a sentence too: `loadResources contributes ctx.defer, but
that key is reserved by the lifecycle; rename it`, in an `HTPipe` result,
a `define*Handler` call and a hand-written config alike. (Only a config
the per-stage checks cover, one typed with an index signature given to a
core entry point, still gets the marker
`HipReservedContextKey<"loadResources", "defer">`.)

A few patterns to know:

- **Keep ORM documents narrow.** Don't let a full
  `mongoose.Document<...>` generic flow into a declared stage context —
  declare the small structural interface you actually use
  (`{ ownerId: string; save(): Promise<unknown> }`). It compiles faster
  and produces readable errors.
- **Conditional loads: a stage that reads the key must declare it
  optional, and handle the missing case safely.** `if (!doc) return {};
  return { doc }` (a union return), a loader typed `{ doc } | undefined`
  or `| null`, or written `ctx.inputs.id && { doc }` (the lifecycle reads
  a result that isn't an object as `{}`) may all leave `ctx.doc`
  undefined. So may an
  authorizer typed `{ scope } | true` (`true` passes but provides
  nothing). A later stage that declares `(ctx: { doc: Doc }) => …` is an
  error (`… reads ctx.doc, but loadResources may return a result without
  it …`): its `!ctx.doc.locked`-style check would read `undefined`.
  Declare it optional (`(ctx: { doc?: Doc }) => …`, or `doc: Doc |
  undefined`) and decide what a missing value means. In an authorizer
  that is a denial: write `(ctx: { doc?: Doc }) => !!ctx.doc &&
  !ctx.doc.locked`, or for a flag `(ctx: { blocked?: boolean }) =>
  ctx.blocked === false`, not `!ctx.doc?.locked` or `!ctx.blocked`, which
  compile but pass every request a result without the key reaches. An
  inline stage gets the union context and narrows it (`ctx.doc !==
  undefined && …`). An authorization stage's falsy result denies, so `(): { scope } |
  undefined` (or `token && { scope }`) from `preAuthorize` or
  `finalAuthorize` still provides `scope`; its `{}` or `true` (both pass)
  does not. A member that returns `doc` with another type is an error
  too. The same holds for a stage of the reader's own kind
  (`HTPipe(OptionalAuth, RequireAdmin)`, where `OptionalAuth`'s
  `preAuthorize` returns `{ principal }` or `true`: `RequireAdmin` must
  take `principal?: User`), and for an extractor composed with another
  (`session && { readOnly }` from one of two `extractAmbient`s leaves
  `ctx.ambient.readOnly` undefined).
- **`any`-typed context keys** still have to be provided by an earlier
  stage. You lose the type of the value — prefer real types.

A hand-written config given to a core entry point gets the same stage
refusals, `responseMeta` included. A `define*Handler` (or
`defineTrpcProcedure`) config is typed and checked as
`HTPipeWithInfer(config)` is, with the same sentences and refusals,
reported at the call, as the config is the whole handler (a missing
stage, a key no stage before its reader provides, a `responseMeta` that
reads what the final context lacks); its result is a pipe. The one
difference: an unannotated `extractAmbient` gets the adapter's raw
request, an unannotated `extractInputs` (or, without one,
`sanitizeInputs`) the adapter's canonical inputs, and an unannotated
`sanitizeInputs` after an `extractInputs` what that returns.

**Known gaps.** A few compositions compile although a stage may run
without what it declares; avoid them in security-relevant stages:

- **The raw request's shape is trusted.** An adapter takes the parameter
  types of `extractAmbient` (the raw request) and `extractInputs` (the
  canonical inputs) as written, so a mistyped one fails at run time; see
  [Adapters](./adapters.md#http-response-metadata). The `define*Handler`
  helpers type them.
- **An `execute` typed `any`.** After an `execute` that returns `any` (a
  `res.json()`), an unannotated `responseMeta`'s context is `any`, in
  `HTPipeWithInfer` and a `define*Handler` config, so its reads aren't
  checked (an annotated one that reads a key is refused: `… but execute
  returns any, …`). Give `execute` a return type.
- **A class instance's getters and methods.** The types give a context
  the keys of a stage's result type, a class's getters and methods
  included, but the lifecycle spreads the result, which copies only its
  own enumerable keys. A stage that contributes a class instance whose
  prototype has getters, methods or other members is a `500` (the spread
  would lose them; an instance whose data is all own, enumerable fields
  passes), but `execute`'s result is the response and isn't checked: a
  functional `responseMeta` that reads a getter of an `execute` result
  that is a class instance (an ORM document) reads `undefined`. Read it
  through `ctx.response`, or return a plain object from `execute`.
- **Unions read as one type.** TypeScript types `flag ? a : b` as `a`'s
  type when `b`'s is a subtype of it, so the other member isn't seen
  (`flag ? withETag : Pipe` is `Pipe`). And the checks read a union whose
  members are assignable to each other (two functions, one of which reads
  an optional key the other doesn't declare) as one type, so it isn't
  refused, and a context parameter typed as such a union (`(c: { doc:
  Doc } | { doc: Doc; extra?: X }) => …`) is read as needing only what
  every member needs. (1.x accepts these too.) Type the stage, and its
  context parameter, as one type.
