# Mongoose helpers & data loading

*Part of the [HipThrusTS docs](./README.md) · [← back to the overview](../README.md)*

**Supported mongoose versions: 8 and 9** (peer range `>=8 <10`). The
fail-closed checks below rely on mongoose internals (how it nests
sub-schemas behind arrays and Maps, and how it resolves `strictQuery`)
that are verified on those two majors only; mongoose 5–7 are not
supported.

```ts
import mongoose from 'mongoose';
import { htMongooseFactory } from 'hipthrusts/mongoose';

const {
  findByIdRequired,           // throws 404 if missing
  PojoToDocument,             // builds a mongoose doc from a context key
  UpdateDocumentFromTo,       // patches a doc with ctx.inputs.body
  SaveOnDocumentFrom,         // .save() with friendly errors
} = htMongooseFactory(mongoose);
```

These compose with `HTPipe` like everything else.

The schemas that `documentFactoryFromForRequest` and
`documentFactoryFromForResponse` build (for `SanitizeInputsWithMongoose`,
`SanitizeInputsSlicesWithMongoose` and `RedactResponseWithMongoose`) pin
`strict: true`, so fields outside the schema are stripped even under a
global `mongoose.set('strict', false)` or `'throw'`. The same
goes for every sub-schema mongoose builds from a plain object in your
config: nested paths, arrays of objects, and a Map's `of: { … }`, at any
depth. A `Schema` instance you embed in the config, and everything inside
it, keeps its own options (it may back your own models, so the factory
doesn't change it). The factory throws a `TypeError` at definition time
if one isn't strict (`true` or `'throw'`): build it with
`{ strict: true }`. That check reaches a sub-schema at any depth: behind
arrays of arrays (`[[S]]`), arrays of Maps, Maps, union members and
embedded discriminators. A container it can't see into (an array, Map,
union, subdocument or document array showing none of the inner types
mongoose 8 and 9 expose, as a future mongoose version could) is a
`TypeError` at definition time too, naming the path, rather than being
skipped. A type that mongoose makes `Mixed` by its fallback, rather
than because you asked for `Mixed`, is refused the same way, in your
config or inside your own `Schema`, because `Mixed` takes any fields
whatever `strict` says:

- a union member that is a plain object (`{ type: Union, of: [Number,
  { h: String }] }`, also `{}` or `{ type: { h: String } }`);
- a union member, a Map's `of` or an array's element type that is
  `undefined` or another falsy value, alone or as its `type`
  (`{ type: undefined }`). That is what an import cycle or a name that
  doesn't exist leaves where you wrote a schema or type, as in
  `of: [Number, { type: AddressSchema }]`, `{ type: Map, of: { type:
  AddressSchema } }` or `{ type: [AddressSchema] }`; on a plain path
  mongoose throws for it itself, but not there;
- a Map's `of: {}` or `of: { type: { h: String } }`;
- an element type that mongoose ignores: an `of` beside
  `type: Schema.Types.Array` or `type: []`. Write it inside the array
  instead (`type: [String]`);
- an array or Map whose definition hipthrusts can't read. One is
  `type: 'Array'`, capitalized: mongoose only recognizes `'array'`, and
  reads `'Array'` (also `['Array']`, or a Map's `of: 'Array'`) as an
  array of arrays of `Mixed`, ignoring `of`. Write `[X]`,
  `{ type: [X] }` or `{ type: Array, of: X }`.

Declare such a member, value or element as
`new Schema({ … }, { strict: true })`, and fix the import if it was
`undefined`. When it sits in a union, the error names the member. An explicit `Mixed` is your choice of "any value" and is
accepted, like a `Mixed` path anywhere else: `Schema.Types.Mixed` (or
`mongoose.Mixed`), `Object`, `'Mixed'`, `'mixed'`, `'Object'`,
`'object'`, a `Mixed` SchemaType instance, or one of those as the
`type` (`{ type: Mixed, default: null }`). So are a Map with no `of`
(`{ type: Map }`, also `Schema.Types.Map`, `'Map'` or `'map'`, and
`[Map]`) and an array with no element type (`[]`, `Array`, `'array'`
or `Schema.Types.Array`, and `[Array]`) or with `[{}]`, the ways
mongoose documents a Map or array of `Mixed`.

Inside your own `Schema`, a Map's `of: { … }`
took the global `strict` when mongoose built your schema, so if that was
`false` the factory refuses it too: declare that object as
`new Schema({ … }, { strict: true })`.

Use `strict: true`, not `'throw'`, for a sub-schema in a response
schema. With `'throw'`, `RedactResponseWithMongoose` leaves out a
subdocument that holds a field outside its schema, and a document array
with one such element comes back empty, without an error. (In a request schema, `'throw'`
makes such inputs a `422`.)

## Everyday loaders & ctxRef

The everyday findById/findOne/find `loadResources` blocks are one-liners
(module-level exports — no factory needed). Filter values and ids are
declared as **context paths** with `ctxRef`, and the fragment's context
*requirement* is derived from the path string — deps-met still enforces
that an earlier stage provides `inputs.body.user`, with zero
hand-written context annotations:

```ts
import {
  ctxRef, LoadManyTo, LoadOneTo, LoadByIdRequiredTo, LoadDocByIdRequiredTo,
} from 'hipthrusts/mongoose';

/** find -> ctx.things: Lean<Thing>[] */
LoadManyTo(ThingModel, 'things', {
  businessGroup: ctxRef('inputs.params.businessGroupId'),
  archived: false,                     // literal: passed through verbatim
})
/** findOne -> ctx.user: Lean<User> | null */
LoadOneTo(UserModel, 'user', { _id: ctxRef('inputs.body.user') })
/** findById + .lean(), throws HipNotFound -> ctx.thing: Lean<Thing> */
LoadByIdRequiredTo(ThingModel, 'thing', ctxRef('inputs.params.id'), 'No such thing')
/** findById HYDRATED (for .set()/.save() update flows), throws HipNotFound */
LoadDocByIdRequiredTo(ThingModel, 'thingDoc', ctxRef('inputs.params.id'))
```

Semantics worth knowing:

- **`$eq`-wrapping by default.** ctxRef-resolved values are wrapped in
  `{ $eq: value }`, so user-influenced context values can't smuggle
  query operators. Literal values in the spec are developer-authored and
  pass through verbatim — that's the escape hatch for operator filters
  like `{ status: { $in: [...] } }`. Every loader also accepts a selector
  function (`(ctx) => ({ tenant: { $in: ctx.tenantIds } })`) for
  computed filters, passed through as-is.
- **An `undefined` value fails closed.** A ctxRef that resolves to
  `undefined`, or whose path runs through a `null` or `undefined` parent
  (`ambient.user.tenantId` with `ambient.user = null`), makes the loader
  throw `HipInternal` (a `500`) before any query runs. Dropping the key
  would widen the filter, and with every key dropped it would be `{}`,
  which matches every document; `{ $eq: null }` would match every
  document missing the field. A `null` leaf is a value and is
  `$eq`-wrapped. A literal that is or holds `undefined` (inside plain
  objects and arrays, such as `{ tenant: process.env.TENANT }` with the
  variable unset) is a `TypeError` when `LoadManyTo` / `LoadOneTo` is
  called, so a misconfigured deploy fails at boot. For a genuinely
  optional filter, use a selector function that leaves the key out:
  `(ctx) => (ctx.inputs.query.status ? { status: { $eq:
  ctx.inputs.query.status } } : {})`.
- **Ids must be scalars.** The `RequiredTo` loaders and
  `findByIdRequired` accept a non-empty string, a finite number, or a
  real BSON value of type `ObjectId`, `Binary` (a `UUID` is one), `Long`,
  `Decimal128`, `Int32` or `Double`, such as a ref read back from a lean
  query. They reject anything else (an operator object such as
  `{ $ne: null }`, an array, a boolean, a `Date`, a `Buffer`, a
  `BSONRegExp`, or a plain object claiming a `_bsontype`) with
  `HipBadInputs` before querying.
- **Under `strictQuery: true`, an undeclared filter key is an error.**
  With `strictQuery: true` on the schema or set globally, mongoose deletes
  filter keys the schema doesn't declare, so a typo'd key would vanish
  and widen the query. On such a model `LoadManyTo`, `LoadOneTo`,
  `LoadScopedTo`, `FindScoped` and `findOneByRequired` set
  `strictQuery: 'throw'` on their query, so the key fails with
  `HipInternal` (a `500`) instead; that covers the scope, spec, extra
  filter and selector-function filter alike. A model whose `strictQuery`
  is `false` (mongoose's default) is left alone: an undeclared key
  goes to MongoDB as written, where a typo matches nothing.
- **Lean by default.** `LoadManyTo`/`LoadOneTo`/`LoadByIdRequiredTo`
  read `.lean()` and type rows as `TRaw & { _id: Types.ObjectId }`, so a
  downstream stage declaring `_id` passes deps-met. Use
  `LoadDocByIdRequiredTo` when you need a hydrated document to mutate
  and save.
- **404 is the short pattern.** The `RequiredTo` variants throw
  `HipNotFound` (with your optional message) when the row is missing —
  reserving `finalAuthorize`/403 for actual permission denials.
- These are typed against mongoose's own `Model<TRaw>` via type-only
  imports (they erase at runtime; mongoose stays an optional peer), so
  the raw doc type is inferred from the model you pass.

> **Building loaders for another backend?** The `ctxRef` marker primitives
> are backend-neutral and also live at their own subpath,
> `hipthrusts/ctx-ref` — `ctxRef`, `isCtxRef` (the runtime guard),
> `CtxRef` / `CtxRefReq`, and `SpecReq` (derives a spec's deps-met
> requirement). Import from there to emit and recognize the *same* markers
> the mongoose loaders use — the marker is keyed by a shared
> `Symbol.for` registry — without depending on the mongoose entrypoint.
> `hipthrusts/mongoose` re-exports `ctxRef` / `CtxRef` / `CtxRefReq` for
> backward compatibility.


## List endpoints & tenant scoping

A list endpoint has no single resource to authorize, so `finalAuthorize:
() => true` is correct — but then the tenant filter must live in the
query itself, and forgetting it is a cross-tenant data leak. Make the
scope a *typed context dependency* instead of a convention: one fragment
contributes `queryScope`, and the scoped finders require it.

```ts
import { FindScoped } from 'hipthrusts/mongoose';

const WithTenantScope = LoadResources((ctx: { ambient: { user: User } }) => ({
  queryScope: { businessGroup: { $in: ctx.ambient.user.accessibleGroupIds } },
}));

app.get('/things', toExpressHandler(HTPipeWithInfer(
  WithUserFromReq,
  WithTenantScope,
  {
    sanitizeInputs: (i) => i,
    preAuthorize:   (ctx) => !!ctx.ambient.user,
    finalAuthorize: () => true,
    ...FindScoped(ThingModel, undefined, {   // Model.find(ctx.queryScope)
      sort: { createdAt: -1 },
      limit: 100,
    }),
    redactResponse: (rows) => rows.map(({ id, name }) => ({ id, name })),
  },
)));
```

The scope always wins. With an `extraFilter`, the query is
`{ $and: [ctx.queryScope, extraFilter] }`, so the extra filter can only
narrow the scope, never overwrite one of its keys (the same field, or
`$or`). A `queryScope` that is missing, isn't an object, or holds an
`undefined` anywhere fails closed with `HipInternal` before any query
runs.

`FindScoped(Model, extraFilter?, options?)` is a two-stage fragment: the
scoped `Model.find` runs on the **load** stage (so the rows sit in
context — under `scopedDocs` by default — where `finalAuthorize`, a
two-param `redactResponse`, and any downstream `execute` you pipe can
see them) plus a trivial `execute` that returns them. Its load stage
**requires** `queryScope` in its context type — drop `WithTenantScope`
from the pipe and the handler no longer compiles. The options bag takes
`{ sort, limit, skip, projection, lean, docsKey }`, so real list
endpoints keep their pagination and ordering. `LoadScopedTo(Model, key,
extraFilter?, options?)` is the load stage alone, for handlers that
post-process the scoped rows in their own `execute`. (The camelCase
`findScoped`/`loadScopedTo` names on `htMongooseFactory` remain as
aliases; a bare string third argument to `FindScoped` is still accepted
as the docs key.)

