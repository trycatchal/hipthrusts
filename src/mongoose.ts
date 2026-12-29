// Everyday loader fragments (LoadManyTo & friends) are typed against
// mongoose's OWN Model/HydratedDocument generics: structural inference from
// mongoose's overloaded Query/lean machinery resolves to `unknown`, so
// type-only imports are the deliberate trade-off. They erase at runtime —
// mongoose stays an optional peer — but consumers of 'hipthrusts/mongoose'
// need mongoose installed to typecheck (they always did in practice).
import type { HydratedDocument, Model, SortOrder, Types } from 'mongoose';
import {
  ctxRef as ctxRefBase,
  isCtxRef,
  type CtxRef as CtxRefBase,
  type CtxRefReq as CtxRefReqBase,
  type SpecReq,
} from './ctx-ref.js';
import {
  HipBadInputs,
  HipInternal,
  HipNotFound,
  INTERNAL_ERROR_MESSAGE,
} from './errors.js';
import { SanitizeInputsSlices } from './index.js';
import {
  Execute,
  LoadResources,
  RedactResponse,
  SanitizeInputs,
} from './lifecycle-functions.js';
import { JsonMaskFn, loadJsonMask } from './load-json-mask.js';
import { Constructor } from './types.js';

// Backward-compatible, DEPRECATED re-exports. These three names shipped from
// 'hipthrusts/mongoose' in 1.0.0, so they keep resolving here — but their
// canonical home is now the backend-neutral 'hipthrusts/ctx-ref' subpath.
// The `@deprecated` tags make editors flag imports of these from
// 'hipthrusts/mongoose' (strikethrough + "import from hipthrusts/ctx-ref"),
// while the identical, non-deprecated names on 'hipthrusts/ctx-ref' stay
// clean. (`isCtxRef` and `SpecReq` are new in this release and were never
// exported from 'hipthrusts/mongoose', so they live ONLY on the new subpath.)

/**
 * @deprecated Import `ctxRef` from `hipthrusts/ctx-ref` instead. Re-exported
 * from `hipthrusts/mongoose` for backward compatibility; will be removed in a
 * future major.
 */
export const ctxRef = ctxRefBase;

/**
 * @deprecated Import `CtxRef` from `hipthrusts/ctx-ref` instead. Re-exported
 * from `hipthrusts/mongoose` for backward compatibility; will be removed in a
 * future major.
 */
export type CtxRef<TPath extends string = string> = CtxRefBase<TPath>;

/**
 * @deprecated Import `CtxRefReq` from `hipthrusts/ctx-ref` instead.
 * Re-exported from `hipthrusts/mongoose` for backward compatibility; will be
 * removed in a future major.
 */
export type CtxRefReq<TPath extends string> = CtxRefReqBase<TPath>;

let jsonMaskFn: JsonMaskFn | undefined;

interface ModelWithFindById<TInstance = any> {
  findById(id: string): { exec(): Promise<TInstance> };
}

interface ModelWithFindOne<TInstance = any> {
  findOne(options: any): { exec(): Promise<TInstance> };
}

interface ModelWithFind<TInstance = any> {
  find(filter: any, projection?: any): { exec(): Promise<TInstance[]> };
}

// The context contribution/requirement for tenant-scoped list endpoints: some
// fragment contributes `queryScope` (a mongo filter restricting what the
// caller may see) and the scoped finders below type-REQUIRE it, so forgetting
// the scope is a compile error instead of a cross-tenant data leak.
export interface HasQueryScope {
  queryScope: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// ctxRef resolution: the marker primitives (ctxRef/isCtxRef/CtxRef/CtxRefReq/
// SpecReq) live in the backend-neutral './ctx-ref.js' module and are imported
// above; the mongoose loaders below resolve those markers against the runtime
// context via `readCtxPath`.
// ---------------------------------------------------------------------------

function readCtxPath(context: any, path: string) {
  return path
    .split('.')
    .reduce((acc, segment) => (acc == null ? acc : acc[segment]), context);
}

// A loader filter spec: field -> ctxRef (resolved per request, $eq-wrapped) or
// a literal value (developer-authored, passed through verbatim — literals are
// the escape hatch for operator filters like `{ status: { $in: [...] } }`).
type FilterSpec = Record<string, unknown>;

// True if `value` is `undefined` or holds one inside a plain (or
// null-prototype) object or an array. Other objects (ObjectIds, Dates,
// RegExps) are values and aren't walked.
function containsUndefined(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some(containsUndefined);
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto === Object.prototype || proto === null) {
      return Object.values(value).some(containsUndefined);
    }
  }
  return false;
}

// Spec literals are fixed when the fragment is built, so one holding
// `undefined` (`{ tenant: process.env.TENANT }` with the variable unset) is
// refused right there, at boot, rather than failing every request.
function assertDefinedLiterals(spec: unknown, factoryName: string) {
  if (spec === null || typeof spec !== 'object') {
    return;
  }
  for (const [field, value] of Object.entries(spec)) {
    if (!isCtxRef(value) && containsUndefined(value)) {
      throw new TypeError(
        `hipthrusts/mongoose: ${factoryName} filter field "${field}" is ` +
          'or holds undefined. An undefined filter value would drop its ' +
          'key and widen the query; pass a defined value or use a selector ' +
          'function that leaves the key out.'
      );
    }
  }
}

// Resolves a filter ctxRef, failing closed when the path is broken. A
// `null` or `undefined` segment BEFORE the leaf
// (`ambient.user.tenantId` with `ambient.user = null`) is a missing
// context value, not a `null` to match on: `{ $eq: null }` would also
// match every document missing the field. An `undefined` leaf likewise.
// A `null` leaf is a value and is returned.
function resolveFilterCtxRef(context: any, field: string, path: string) {
  const segments = path.split('.');
  let acc = context;
  for (let i = 0; i < segments.length; i++) {
    if (acc === null || acc === undefined) {
      throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
        reason: `Filter field "${field}" references "${path}", but "${segments.slice(0, i).join('.')}" is ${acc === null ? 'null' : 'undefined'} in the context`,
      });
    }
    acc = acc[segments[i]];
  }
  if (acc === undefined) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: `Filter field "${field}" references "${path}", which is undefined in the context`,
    });
  }
  return acc;
}

// ctxRef-resolved values get $eq-wrapped so user-influenced context values
// can't smuggle query operators (NoSQL injection hygiene by default).
// Literals pass through verbatim. An `undefined` value, whether a ctxRef
// that resolved to nothing or a literal, fails closed: dropping its key
// would WIDEN the filter (all keys dropped -> `{}` -> every document).
// Literals were already checked when the fragment was built; the check
// here also covers a spec object mutated after that.
function resolveFilterSpec(
  spec: FilterSpec | undefined,
  context: any
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};
  if (!spec) {
    return filter;
  }
  for (const field of Object.keys(spec)) {
    const value = spec[field];
    if (isCtxRef(value)) {
      filter[field] = {
        $eq: resolveFilterCtxRef(context, field, value.path),
      };
    } else if (containsUndefined(value)) {
      throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
        reason: `Filter field "${field}" is or holds undefined`,
      });
    } else {
      filter[field] = value;
    }
  }
  return filter;
}

// The BSON types a document `_id` (or a ref to one) can hold and that
// match by plain equality. Left out on purpose: BSONRegExp (an `_id` regex
// is a pattern match), Code, BSONSymbol, MinKey/MaxKey, DBRef and
// Timestamp. 'ObjectID' is the name before bson 5; a UUID reports
// 'Binary' from bson 5 on.
const BSON_ID_TYPES = new Set([
  'ObjectId',
  'ObjectID',
  'Binary',
  'UUID',
  'Long',
  'Decimal128',
  'Int32',
  'Double',
]);

// A real BSON value of an allowed type: the driver hands these back from a
// lean read (a UUID or Buffer ref), so they reach the loaders through
// `(ctx) => ctx.child.parentId`. The prototype check matters: parsed
// request data (JSON, qs) only ever yields plain or null-prototype
// objects, so a forged `{ "_bsontype": "UUID", "$ne": null }` is rejected.
function isBsonIdInstance(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  const bsonType = (value as { _bsontype?: unknown })._bsontype;
  if (
    proto === null ||
    proto === Object.prototype ||
    typeof bsonType !== 'string' ||
    !BSON_ID_TYPES.has(bsonType)
  ) {
    return false;
  }
  return bsonType === 'ObjectId' || bsonType === 'ObjectID'
    ? typeof (value as { toHexString?: unknown }).toHexString === 'function'
    : true;
}

// Only a scalar id may reach findById: a non-empty string, a finite number,
// or a BSON value of an allowed type. Anything else (`{ $ne: null }`, an
// array, a null-prototype object, a boolean) is either a bug or operator
// smuggling — findById builds `{ _id: id }`, so an operator object there
// matches any document.
function checkResourceId(id: unknown): string | number | object {
  if (id === null || id === undefined || id === '') {
    throw new HipBadInputs('Missing dependent resource ID');
  }
  if (
    typeof id === 'string' ||
    (typeof id === 'number' && Number.isFinite(id)) ||
    (typeof id === 'object' && isBsonIdInstance(id))
  ) {
    return id;
  }
  throw new HipBadInputs('Invalid dependent resource ID');
}

// With `strictQuery: true` (on the schema, or globally), mongoose DELETES
// filter keys the schema doesn't declare, so a typo'd or undeclared scope
// or filter key silently widens the query (all keys gone -> `{}` -> every
// document). The helpers pin `strictQuery: 'throw'` on their queries in
// exactly that case. They leave a model whose effective `strictQuery` is
// `false` (mongoose's default) alone: such a model sends unknown keys
// to MongoDB as they are, where a typo matches nothing (it fails closed),
// and pinning 'throw' there would reject legitimate filters on fields the
// schema doesn't declare (a `strict: false` model). The lookup mirrors the
// order mongoose 8 and 9 use: the schema's own option, then the global,
// then the schema's default.
// An unknown top-level `$` operator (`$jsonSchema`, `$alwaysTrue`) under
// the pin depends on the mongoose release: 8.24.1 rejects it (so a 500
// here), while 8.24.15 and 9 send it to MongoDB as written. Neither drops
// it, so it can't widen the query the way a dropped key does.
function silentlyDropsUnknownFilterKeys(Model: any): boolean {
  const schema = Model?.schema;
  if (schema === null || typeof schema !== 'object') {
    return false;
  }
  let strictQuery: unknown;
  const own = schema._userProvidedOptions;
  const globalOptions =
    Model.collection?.conn?.base?.options ?? Model.base?.options;
  if (own && typeof own === 'object' && 'strictQuery' in own) {
    strictQuery = own.strictQuery;
  } else if (
    globalOptions &&
    typeof globalOptions === 'object' &&
    'strictQuery' in globalOptions
  ) {
    strictQuery = globalOptions.strictQuery;
  } else {
    strictQuery = schema.options?.strictQuery;
  }
  return Boolean(strictQuery) && strictQuery !== 'throw';
}

function pinStrictQuery(Model: any, query: any) {
  return silentlyDropsUnknownFilterKeys(Model)
    ? query.setOptions({ strictQuery: 'throw' })
    : query;
}

// A StrictModeError from a helper's query names a filter key the schema
// doesn't declare: a developer error, so a 500, not the client's 422.
async function execQuery(query: any) {
  try {
    return await query.exec();
  } catch (error) {
    if ((error as { name?: unknown } | null)?.name === 'StrictModeError') {
      throw new HipInternal(
        INTERNAL_ERROR_MESSAGE,
        {
          reason: `A filter key isn't in the model's schema: ${(error as Error).message}`,
        },
        { cause: error }
      );
    }
    throw error;
  }
}

function resolveIdSpec(
  idSpec: CtxRefBase | ((context: any) => unknown),
  context: any
) {
  return checkResourceId(
    isCtxRef(idSpec) ? readCtxPath(context, idSpec.path) : idSpec(context)
  );
}

// Lean reads type as TRaw & { _id } so a downstream stage declaring `_id`
// passes deps-met.
export type LeanDocOf<TRaw> = TRaw & { _id: Types.ObjectId };

// The type of the object a keyed loader below returns: its value under the
// key it stores under. A loader stores under the one key it is given, so a
// key typed as a union ('a' | 'b') gives a union of one-key objects, not one
// object with every key; a later stage that reads a key must then handle its
// absence. (StoredAt in index.ts, for these helpers.)
type StoredAt<TKey extends string, TValue> = TKey extends string
  ? Record<TKey, TValue>
  : never;

// ---------------------------------------------------------------------------
// Everyday loader fragments. All PascalCase + stage-prefixed, matching the
// core fragment-factory convention.
// ---------------------------------------------------------------------------

/** LoadResources fragment: `Model.find(spec).lean()` -> ctx[key]: Lean<TRaw>[] */
export function LoadManyTo<
  TRaw,
  TKey extends string,
  TSpec extends FilterSpec = {},
>(
  Model: Model<TRaw>,
  key: TKey,
  filterSpec?: TSpec
): {
  loadResources: (
    context: SpecReq<TSpec>
  ) => Promise<StoredAt<TKey, LeanDocOf<TRaw>[]>>;
};
export function LoadManyTo<TRaw, TKey extends string, TCtx extends object>(
  Model: Model<TRaw>,
  key: TKey,
  filterSelector: (context: TCtx) => Record<string, unknown>
): {
  loadResources: (context: TCtx) => Promise<StoredAt<TKey, LeanDocOf<TRaw>[]>>;
};
export function LoadManyTo(
  Model: any,
  key: string,
  filterSpec?: FilterSpec | ((context: any) => Record<string, unknown>)
) {
  if (typeof filterSpec !== 'function') {
    assertDefinedLiterals(filterSpec, 'LoadManyTo');
  }
  return LoadResources(async (context: object) => {
    const filter =
      typeof filterSpec === 'function'
        ? filterSpec(context)
        : resolveFilterSpec(filterSpec, context);
    return {
      [key]: await execQuery(pinStrictQuery(Model, Model.find(filter).lean())),
    };
  });
}

/** LoadResources fragment: `Model.findOne(spec).lean()` -> ctx[key]: Lean<TRaw> | null */
export function LoadOneTo<
  TRaw,
  TKey extends string,
  TSpec extends FilterSpec = {},
>(
  Model: Model<TRaw>,
  key: TKey,
  filterSpec?: TSpec
): {
  loadResources: (
    context: SpecReq<TSpec>
  ) => Promise<StoredAt<TKey, LeanDocOf<TRaw> | null>>;
};
export function LoadOneTo<TRaw, TKey extends string, TCtx extends object>(
  Model: Model<TRaw>,
  key: TKey,
  filterSelector: (context: TCtx) => Record<string, unknown>
): {
  loadResources: (
    context: TCtx
  ) => Promise<StoredAt<TKey, LeanDocOf<TRaw> | null>>;
};
export function LoadOneTo(
  Model: any,
  key: string,
  filterSpec?: FilterSpec | ((context: any) => Record<string, unknown>)
) {
  if (typeof filterSpec !== 'function') {
    assertDefinedLiterals(filterSpec, 'LoadOneTo');
  }
  return LoadResources(async (context: object) => {
    const filter =
      typeof filterSpec === 'function'
        ? filterSpec(context)
        : resolveFilterSpec(filterSpec, context);
    return {
      [key]: await execQuery(
        pinStrictQuery(Model, Model.findOne(filter).lean())
      ),
    };
  });
}

/**
 * LoadResources fragment: `Model.findById(id).lean()`, throwing HipNotFound
 * when missing -> ctx[key]: Lean<TRaw>. 404-on-missing is the SHORT pattern.
 */
export function LoadByIdRequiredTo<
  TRaw,
  TKey extends string,
  TPath extends string,
>(
  Model: Model<TRaw>,
  key: TKey,
  idRef: CtxRefBase<TPath>,
  notFoundMessage?: string
): {
  loadResources: (
    context: CtxRefReqBase<TPath>
  ) => Promise<StoredAt<TKey, LeanDocOf<TRaw>>>;
};
export function LoadByIdRequiredTo<
  TRaw,
  TKey extends string,
  TCtx extends object,
>(
  Model: Model<TRaw>,
  key: TKey,
  idSelector: (context: TCtx) => unknown,
  notFoundMessage?: string
): {
  loadResources: (context: TCtx) => Promise<StoredAt<TKey, LeanDocOf<TRaw>>>;
};
export function LoadByIdRequiredTo(
  Model: any,
  key: string,
  idSpec: CtxRefBase | ((context: any) => unknown),
  notFoundMessage?: string
) {
  return LoadResources(async (context: object) => {
    const id = resolveIdSpec(idSpec, context);
    const doc = await Model.findById(id).lean().exec();
    if (!doc) {
      throw new HipNotFound(notFoundMessage ?? 'Resource not found');
    }
    return { [key]: doc };
  });
}

/**
 * LoadResources fragment: `Model.findById(id)` HYDRATED (for update flows that
 * `.set()`/`.save()`), throwing HipNotFound when missing
 * -> ctx[key]: HydratedDocument<TRaw>.
 */
export function LoadDocByIdRequiredTo<
  TRaw,
  TKey extends string,
  TPath extends string,
>(
  Model: Model<TRaw>,
  key: TKey,
  idRef: CtxRefBase<TPath>,
  notFoundMessage?: string
): {
  loadResources: (
    context: CtxRefReqBase<TPath>
  ) => Promise<StoredAt<TKey, HydratedDocument<TRaw>>>;
};
export function LoadDocByIdRequiredTo<
  TRaw,
  TKey extends string,
  TCtx extends object,
>(
  Model: Model<TRaw>,
  key: TKey,
  idSelector: (context: TCtx) => unknown,
  notFoundMessage?: string
): {
  loadResources: (
    context: TCtx
  ) => Promise<StoredAt<TKey, HydratedDocument<TRaw>>>;
};
export function LoadDocByIdRequiredTo(
  Model: any,
  key: string,
  idSpec: CtxRefBase | ((context: any) => unknown),
  notFoundMessage?: string
) {
  return LoadResources(async (context: object) => {
    const id = resolveIdSpec(idSpec, context);
    const doc = await Model.findById(id).exec();
    if (!doc) {
      throw new HipNotFound(notFoundMessage ?? 'Resource not found');
    }
    return { [key]: doc };
  });
}

// ---------------------------------------------------------------------------
// Scoped finders (tenant-scoped list endpoints). PascalCase is the canonical
// naming (matching every other fragment factory); the camelCase names on
// htMongooseFactory remain as aliases.
// ---------------------------------------------------------------------------

// Query options for scoped finders. `queryScope` stays a type-REQUIRED
// context key exactly as before — these only shape the query itself.
export interface ScopedQueryOptions {
  sort?: string | Record<string, SortOrder>;
  limit?: number;
  skip?: number;
  projection?: string | Record<string, unknown>;
  lean?: boolean;
}

export interface FindScopedOptions<
  TKey extends string = 'scopedDocs',
> extends ScopedQueryOptions {
  docsKey?: TKey;
}

function execScopedQuery(
  Model: ModelWithFind,
  filter: Record<string, unknown>,
  options: ScopedQueryOptions
) {
  let query: any =
    options.projection !== undefined
      ? Model.find(filter, options.projection)
      : Model.find(filter);
  if (options.sort !== undefined) {
    query = query.sort(options.sort);
  }
  if (options.skip !== undefined) {
    query = query.skip(options.skip);
  }
  if (options.limit !== undefined) {
    query = query.limit(options.limit);
  }
  if (options.lean) {
    query = query.lean();
  }
  return execQuery(pinStrictQuery(Model, query));
}

// The scope must always win: `{ ...scope, ...extra }` let an extra filter
// overwrite a scope key (the same field, or `$or`), so the two are ANDed
// instead and the extra filter can only narrow. A scope that is missing,
// not an object, or holds an `undefined` anywhere fails closed rather than
// silently widening the query.
function composeScopedFilter(
  queryScope: unknown,
  extraFilter: object | undefined
): Record<string, unknown> {
  if (
    queryScope === null ||
    typeof queryScope !== 'object' ||
    Array.isArray(queryScope)
  ) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: 'queryScope is missing or not a filter object',
    });
  }
  if (containsUndefined(queryScope)) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: 'queryScope holds an undefined value',
    });
  }
  const scope = queryScope as Record<string, unknown>;
  if (extraFilter === undefined || Object.keys(extraFilter).length === 0) {
    return { ...scope };
  }
  return { $and: [scope, extraFilter] };
}

// LoadResources fragment: fetches Model.find with the composed filter
// `{ $and: [ctx.queryScope, extraFilter] }` (just the scope when there is no
// extra filter) and stores the rows under `docsKey`. `queryScope` is
// REQUIRED in the context type, so the deps-met machinery forces some
// earlier fragment (e.g. a LoadResources contributing the caller's tenant
// filter) to provide it — authorization-as-query-scope by construction.
export function LoadScopedTo<TKey extends string>(
  Model: ModelWithFind,
  docsKey: TKey,
  extraFilter?: object,
  options: ScopedQueryOptions = {}
) {
  return LoadResources(async (context: HasQueryScope) => {
    return {
      [docsKey]: await execScopedQuery(
        Model,
        composeScopedFilter(context.queryScope, extraFilter),
        options
      ),
    } as StoredAt<TKey, any[]>;
  });
}

// The plain list endpoint in one fragment: LoadScopedTo on the load stage
// (so the rows sit in context for finalAuthorize / redactResponse /
// downstream execute stages) plus a trivial execute that returns them.
// Fetching lives on the LOAD stage — piping your own execute after this one
// overrides the response without re-running or wasting the query.
// The third parameter takes an options bag ({ sort, limit, skip, projection,
// lean, docsKey }); a bare string is accepted as the docs key for
// backward compatibility.
// (Overloads, so that each form types the rows by their key: an options
// bag without a docsKey would otherwise infer TKey as string, and the
// pipe refuses an execute whose context has an index signature. The first
// takes options with no docsKey or docsKey 'scopedDocs', which includes a
// value typed with the plain `FindScopedOptions`; any other docsKey must
// be set in the options' type, since a `FindScopedOptions<'things'>`
// whose docsKey may be missing may store under either key.)
export function FindScoped(
  Model: ModelWithFind,
  extraFilter?: object,
  options?: FindScopedOptions<'scopedDocs'>
): FindScopedFragment<'scopedDocs'>;
export function FindScoped<TKey extends string>(
  Model: ModelWithFind,
  extraFilter: object | undefined,
  docsKeyOrOptions: TKey | (FindScopedOptions<TKey> & { docsKey: TKey })
): FindScopedFragment<TKey>;
export function FindScoped<TKey extends string>(
  Model: ModelWithFind,
  extraFilter?: object,
  docsKeyOrOptions?: TKey | FindScopedOptions<TKey>
): FindScopedFragment<TKey> {
  const options: FindScopedOptions<TKey> =
    typeof docsKeyOrOptions === 'string'
      ? { docsKey: docsKeyOrOptions }
      : (docsKeyOrOptions ?? {});
  const key = (options.docsKey ?? 'scopedDocs') as TKey;
  return {
    ...LoadScopedTo(Model, key, extraFilter, options),
    ...Execute((context: Record<TKey, any[]>) => context[key]),
  };
}

// (loadResources stores the rows under the one key it is given, so a key
// typed as a union gives a union of one-key results. execute's context
// stays one object type, as the pipe requires, and reads every member of
// the union as set: no result provides them all, so the pipe refuses a
// FindScoped called with a union-typed key. LoadScopedTo, with an execute
// that reads each key optional, serves that case.)
type FindScopedFragment<TKey extends string> = {
  loadResources: (context: HasQueryScope) => Promise<StoredAt<TKey, any[]>>;
  execute: (context: Record<TKey, any[]>) => any[];
};

interface HasValidateSync {
  validateSync(paths?: any, options?: any): { errors: any[] };
}
interface HasToObject<T> {
  toObject(options?: any): T;
}

export function htMongooseFactory(mongoose: any) {
  function findByIdRequired(Model: ModelWithFindById) {
    return async function (id: string) {
      const result = await Model.findById(checkResourceId(id) as string).exec();
      if (!result) {
        throw new HipNotFound('Resource not found');
      }
      return result;
    };
  }

  function findOneByRequired(Model: ModelWithFindOne, fieldName: string) {
    return async function (fieldValue: any) {
      if (!fieldValue || !fieldValue.toString()) {
        throw new HipBadInputs('Missing dependent resource value');
      }
      const result = await execQuery(
        pinStrictQuery(
          Model,
          Model.findOne({
            [fieldName]: {
              $eq: fieldValue,
            },
          })
        )
      );
      if (!result) {
        throw new HipNotFound('Resource not found');
      }
      return result;
    };
  }

  function stripIdTransform(doc: any, ret: { _id: any }, _options: any) {
    delete ret._id;
    return ret;
  }

  // Every shape-affecting toObject option pinned to mongoose's defaults, so
  // ambient config (mongoose.set('toObject', ...) or schema-level toObject
  // options) can never alter the shape the sanitizers and redactor produce.
  const pinnedToObjectOptions = {
    getters: false,
    virtuals: false,
    aliases: false,
    versionKey: true,
    depopulate: false,
    flattenMaps: false,
    minimize: true,
  };

  // dtoSchemaObj wipes the `default` OPTION of every path, so a DTO built
  // from a model's config applies no defaults. A key named `default` is an
  // option only in a path options object; anywhere else it is a field.
  // Mongoose's rule (Schema#add, Schema#interpretAsType, and SchemaMap for
  // `of`): a plain object (or SchemaTypeOptions) is a path options object
  // when its `type` is truthy, unless `type` is itself a plain object with a
  // truthy `type` (`{ type: { type: String } }` is a nested field named
  // `type`); any other plain object is a nested definition, `{}` is Mixed.
  // The helpers build every schema with mongoose's default typeKey, so this
  // reads `type` too: a config written for a custom `typeKey` is not
  // supported. Only definitions and an options object's `type`, `of` and
  // `cast` (which hold definitions) are walked; other values (Schema
  // instances, functions, Dates, RegExps, ObjectIds, `enum` arrays, …) are
  // kept as they are, except a SchemaType instance with a default, which is
  // refused: its default can't be wiped without rebuilding it.
  function isOptionsLike(value: unknown): value is Record<string, unknown> {
    return isConfigPojo(value) || value instanceof mongoose.SchemaTypeOptions;
  }

  // Whether mongoose reads a value as a plain object (helpers/isPOJO: its
  // prototype is null or its constructor is named `Object`, which accepts
  // an object made in another realm, a vm context or an iframe). The walk
  // rebuilds such an object from its own keys, so one that inherits keys
  // from anything but some realm's Object.prototype is refused: mongoose
  // reads an inherited `type` (`Object.create({ type: String })`), which a
  // copy of the own keys would lose, leaving an untyped `{}`.
  function isConfigPojo(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object') {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    if (!proto) {
      return true;
    }
    if (proto.constructor?.name !== 'Object') {
      return false;
    }
    // Some realm's Object.prototype: the end of the chain, and its
    // constructor's own prototype (an object that only has a `constructor`
    // named `Object` is not one).
    const isObjectPrototype =
      Object.getPrototypeOf(proto) === null &&
      typeof proto.constructor === 'function' &&
      proto.constructor.prototype === proto;
    if (!isObjectPrototype) {
      throw new TypeError(
        "hipthrusts: dtoSchemaObj can't read a config object that " +
          'inherits keys from a prototype other than Object.prototype. ' +
          'Write it as a plain object literal.'
      );
    }
    return true;
  }

  // The `type` spellings mongoose reads as a Map (see mapValueRefusal).
  function isMapType(type: unknown): boolean {
    return (
      type === Map ||
      type === mongoose.Schema.Types.Map ||
      type === 'Map' ||
      type === 'map'
    );
  }

  function ambiguousDefault(why: string): never {
    throw new TypeError(
      `hipthrusts: dtoSchemaObj can't tell whether ${why}, so it can't ` +
        'tell a `default` option from a field named `default`. Write the ' +
        'path as `{ type: <type>, … }` with a plain type.'
    );
  }

  // Whether a plain object is a path options object (true) or a nested
  // definition (false), where mongoose's call sites agree; throws where
  // they don't (a non-plain `type` that has a truthy `type` of its own).
  function isPathOptions(obj: Record<string, unknown>): boolean {
    const type: any = obj.type;
    if (!type) {
      return false;
    }
    if (type.type) {
      if (isConfigPojo(type)) {
        return false;
      }
      ambiguousDefault(
        'an object whose `type` has a `type` property of its own is a ' +
          'path or a nested definition'
      );
    }
    return true;
  }

  // Whether a SchemaType instance has a default its author set. An array's
  // constructor always sets one, for `[]`, as the same path written in the
  // config gets: that one is kept, unless the options name a default.
  // Mongoose marks it (`$runBeforeSetters` on the function), so a default
  // set later with `.default(…)` is refused. A document array wraps its
  // built-in default in a function of its own, with no mark, so there a
  // later `.default(…)` can't be told from mongoose's own and is kept.
  function hasOwnDefault(schemaType: any): boolean {
    if (Object.hasOwn(schemaType.options ?? {}, 'default')) {
      return true;
    }
    const value = schemaType.defaultValue;
    if (value === undefined) {
      return false;
    }
    if (schemaType instanceof mongoose.Schema.Types.DocumentArray) {
      return false;
    }
    if (schemaType instanceof mongoose.Schema.Types.Array) {
      return !(typeof value === 'function' && value.$runBeforeSetters === true);
    }
    return true;
  }

  function fromEntries(
    obj: Record<string, unknown>,
    map: (key: string, value: unknown) => [unknown] | []
  ): Record<string, unknown> {
    // Object.fromEntries defines own properties, so a `__proto__` key stays
    // a key and never sets the prototype.
    return Object.fromEntries(
      Object.keys(obj).flatMap((key) => {
        const mapped = map(key, obj[key]);
        return mapped.length ? [[key, mapped[0]]] : [];
      })
    );
  }

  function wipeDefinition(def: Record<string, unknown>): any {
    return fromEntries(def, (_key, value) => [wipePathValue(value)]);
  }

  // A path's value as Schema#add reads it, or an array's element as
  // Schema#interpretAsType reads it (the two agree, see isPathOptions).
  function wipePathValue(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((element) => wipePathValue(element));
    }
    if (value instanceof mongoose.SchemaType && hasOwnDefault(value)) {
      throw new TypeError(
        "hipthrusts: dtoSchemaObj can't wipe the `default` of a SchemaType " +
          'instance. Write the path as `{ type: <type>, … }` with a plain type.'
      );
    }
    if (!isOptionsLike(value)) {
      return value;
    }
    if (!isPathOptions(value)) {
      return wipeDefinition(value);
    }
    return fromEntries(value, (key, option) => {
      if (key === 'default') {
        return [];
      }
      if (key === 'type' || key === 'cast') {
        return [wipePathValue(option)];
      }
      if (key === 'of') {
        return [
          isMapType(value.type) ? wipeMapOf(option) : wipePathValue(option),
        ];
      }
      return [option];
    });
  }

  // A Map's `of` is read as options when it has an own `type` key at all
  // (SchemaMap), unlike an array's `of`, which follows the element rules:
  // refuse where the two differ, and otherwise walk it as an element.
  function wipeMapOf(of: unknown): unknown {
    if (isOptionsLike(of) && Object.hasOwn(of, 'type') && !isPathOptions(of)) {
      ambiguousDefault('`of` with a `type` key is a type or a definition');
    }
    return wipePathValue(of);
  }

  function dtoSchemaObj(schemaConfigObject: any, maskConfig: string) {
    // json-mask is loaded lazily so consumers using only the finders/loaders
    // don't need the optional peer installed.
    if (!jsonMaskFn) {
      jsonMaskFn = loadJsonMask();
    }
    const masked = jsonMaskFn(schemaConfigObject, maskConfig);
    return isOptionsLike(masked) ? wipeDefinition(masked) : masked;
  }

  type DocumentFactory<T> = (
    obj: any,
    ...rest: any
  ) => HasValidateSync & HasToObject<T>;

  // `strict: true` is pinned so a global `mongoose.set('strict', false)`
  // can't turn the sanitizer into mass assignment or the redactor into a
  // leak: schema options are read from the global when a schema is built.
  // (`strictQuery` is irrelevant: these schemas never back a query.)
  // Mongoose also builds sub-schemas of its own while building this one:
  // nested paths and arrays of objects inherit the pinned value, but a
  // Map's `of: { … }` takes the global, so every sub-schema mongoose built
  // here gets `strict: true` pinned too. A Schema INSTANCE from the config
  // (or a copy mongoose made of one), and everything inside it, is the
  // caller's: it may back their own models, so it is checked, not changed.
  function helperSchema(schemaConfigObject: any, idOptions: object) {
    const schema = new mongoose.Schema(schemaConfigObject, {
      ...idOptions,
      strict: true,
    });
    pinOrCheckSubschemas(schema, collectCallerSchemas(schemaConfigObject));
    return schema;
  }

  function isSchema(value: any): boolean {
    return value != null && value.instanceOfSchema === true;
  }

  // Where mongoose 8 and 9 keep a container's inner schema type: an
  // array's element type (`caster` / `$embeddedSchemaType` on 8,
  // `embeddedSchemaType` on 9, which is how `[[S]]` nests) and a Map's
  // value type (`$__schemaType`, for `of`).
  const INNER_TYPE_KEYS = [
    'caster',
    '$embeddedSchemaType',
    'embeddedSchemaType',
    '$__schemaType',
  ];

  // What kind of container a schema type is, or undefined for a leaf
  // (String, ObjectId, Mixed, a custom type…). Checked by every marker
  // mongoose 8 and 9 set, so one renamed marker still leaves the others.
  function containerKind(schemaType: any): string | undefined {
    if (
      schemaType.$isMongooseDocumentArray ||
      schemaType.$isMongooseDocumentArrayElement ||
      schemaType.instance === 'DocumentArrayElement'
    ) {
      return 'document array';
    }
    if (schemaType.$isMongooseArray || schemaType.instance === 'Array') {
      return 'array';
    }
    if (schemaType.$isSchemaMap || schemaType.instance === 'Map') {
      return 'Map';
    }
    if (schemaType.$isSchemaUnion || schemaType.instance === 'Union') {
      return 'union';
    }
    if (schemaType.$isSingleNested || schemaType.instance === 'Embedded') {
      return 'subdocument';
    }
    return undefined;
  }

  // Shapes the walker can't vouch for, reported so the factory's own walk
  // can fail closed. `opaque`: a container in which no inner type turns up
  // (the shape of a mongoose version this code doesn't know).
  // `implicitMixed`: an inner type (a union member, a Map's values, an
  // array's elements) that mongoose made `Mixed`, which takes any fields
  // whatever `strict` says, from a definition that isn't positively an
  // explicit `Mixed` (see checkImplicitMixed). `where` names the member
  // of the union it sits in, if any, and the part of the container.
  interface Refusals {
    opaque(schemaType: any, kind: string): void;
    implicitMixed(
      schemaType: any,
      where: MixedWhere,
      refusal: MixedRefusal
    ): void;
  }
  interface MixedWhere {
    member?: number;
    part?: string;
  }
  // `advice` replaces the default (declare a strict Schema, or Mixed).
  interface MixedRefusal {
    problem: string;
    advice?: string;
  }

  function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object') {
      return false;
    }
    const proto = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
  }

  // The ways to write `Schema.Types.Mixed` that mongoose 8 and 9 accept:
  // the type itself (also `mongoose.Mixed`) or its alias `Object`, its
  // name (mongoose capitalizes the first letter, so `'mixed'`, `'Object'`
  // and `'object'` too), and a `Mixed` SchemaType instance.
  function isMixedSpelling(value: unknown): boolean {
    if (typeof value === 'function') {
      return value === Object || (value as any).schemaName === 'Mixed';
    }
    if (typeof value === 'string') {
      return /^[mM]ixed$|^[oO]bject$/.test(value);
    }
    return (
      value instanceof mongoose.SchemaType &&
      (value as any).instance === 'Mixed'
    );
  }

  // Whether a definition mongoose turned into `Mixed` asked for `Mixed`:
  // an explicit spelling, alone or as its `typeKey` (`{ type: Mixed,
  // default: null }`). Anything else became `Mixed` by mongoose's fallback,
  // which takes a plain object (`{ h: String }`, `{}`, `{ type: { h:
  // String } }`) and a falsy type (`undefined`, which is what an import
  // cycle or a misspelled name leaves, `null`, `false`, `0`, `''`) alike.
  // `emptyObject` is for array elements, where mongoose documents `[{}]`
  // as an array of `Mixed` and makes `[{ h: String }]` a strict document
  // array. Returns undefined when the definition is explicit, else the
  // reason for the refusal.
  function mixedProblem(
    definition: unknown,
    typeKey: string,
    emptyObject = false
  ): string | undefined {
    if (isMixedSpelling(definition)) {
      return undefined;
    }
    const isObject = definition !== null && typeof definition === 'object';
    if (
      isObject &&
      Object.hasOwn(definition, typeKey) &&
      isMixedSpelling((definition as any)[typeKey])
    ) {
      return undefined;
    }
    if (
      emptyObject &&
      isPlainObject(definition) &&
      Reflect.ownKeys(definition).length === 0
    ) {
      return undefined;
    }
    const undefinedHint =
      ', which is what an import cycle or a name that does not exist ' +
      'leaves where a schema or type was meant';
    const literal = (value: unknown) =>
      typeof value === 'string' ? JSON.stringify(value) : String(value);
    if (definition === undefined) {
      return `is \`undefined\`${undefinedHint}`;
    }
    if (!isObject && typeof definition !== 'function') {
      return `is \`${literal(definition)}\``;
    }
    if (isPlainObject(definition) && Object.hasOwn(definition, typeKey)) {
      const type = definition[typeKey];
      if (type === undefined) {
        return `is \`{ ${typeKey}: undefined }\`${undefinedHint}`;
      }
      if (type === null || typeof type !== 'object') {
        return typeof type === 'function'
          ? `is \`{ ${typeKey}: ${type.name || 'a function'} }\``
          : `is \`{ ${typeKey}: ${literal(type)} }\``;
      }
    }
    if (isPlainObject(definition)) {
      return 'is a plain object';
    }
    if (isSchema(definition)) {
      return 'is a Schema that mongoose does not use here';
    }
    if (typeof definition === 'function') {
      return `is \`${definition.name || 'a function'}\``;
    }
    return `is a ${definition?.constructor?.name || 'non-plain object'}`;
  }

  function typeKeyOf(schemaType: any, fallback: string): string {
    return schemaType.parentSchema?.options?.typeKey ?? fallback;
  }

  function innerTypeOf(schemaType: any): any {
    return INNER_TYPE_KEYS.map((key) => schemaType[key]).find(
      (type) => type instanceof mongoose.SchemaType
    );
  }

  function asRefusal(problem: string | undefined): MixedRefusal | undefined {
    return problem === undefined ? undefined : { problem };
  }

  // How to write a definition back inside `[…]`, for advice.
  function sketch(definition: unknown): string {
    if (typeof definition === 'function' && definition.name) {
      return definition.name;
    }
    if (typeof definition === 'string') {
      return JSON.stringify(definition);
    }
    if (isSchema(definition)) {
      return 'yourSchema';
    }
    return '…';
  }

  // The definition of an array's element type, as options: what
  // arrayElementRefusal reads, written as `{ [typeKey]: X }` when it is a
  // bare type. Mongoose builds the element type of `[Map]` or `[Array]`
  // with empty options, so its own options can't be read for it.
  function elementDefinition(options: any, typeKey: string): unknown {
    if (options === null || typeof options !== 'object') {
      return undefined;
    }
    const type = options[typeKey];
    const element = Array.isArray(type)
      ? type[0]
      : type === Array || type === 'array'
        ? options.cast || options.of
        : undefined;
    if (element === undefined) {
      return undefined;
    }
    return isPlainObject(element) ||
      element instanceof mongoose.SchemaTypeOptions
      ? element
      : { [typeKey]: element };
  }

  const unreadableArray: MixedRefusal = {
    problem:
      'has no definition hipthrusts can read (mongoose builds one like ' +
      "this for `type: 'Array'`, which it reads as an array of arrays, " +
      'ignoring `of`)',
    advice:
      'Write the array as `[X]`, `{ type: [X] }` or `{ type: Array, of: X }`, ' +
      'with X its element type.',
  };

  // An array's element type comes from `[X]` (or `{ type: [X] }`), or
  // from `cast` / `of` beside `type: Array` or `type: 'array'`, the way
  // mongoose's `interpretAsType` reads it. Beside `type:
  // Schema.Types.Array` or `type: []`, mongoose ignores `cast` and `of`.
  // `[]`, `Array`, `'array'` and `Schema.Types.Array` with no element type
  // are an explicit array of `Mixed`. Any other options (mongoose builds
  // an array of arrays whose inner options are a Schema for `type:
  // 'Array'`, for one) can't be read, so they are refused too.
  function arrayElementRefusal(
    options: any,
    typeKey: string
  ): MixedRefusal | undefined {
    if (options === null || typeof options !== 'object') {
      return unreadableArray;
    }
    const type = options[typeKey];
    const elementKey = options.cast
      ? 'cast'
      : Object.hasOwn(options, 'of')
        ? 'of'
        : Object.hasOwn(options, 'cast')
          ? 'cast'
          : undefined;
    const element = elementKey === undefined ? undefined : options[elementKey];
    const ignored = (label: string): MixedRefusal => ({
      problem:
        `comes from \`${elementKey}\`, which mongoose ignores beside ` +
        `\`${typeKey}: ${label}\``,
      advice:
        'Write the element type inside the array instead: ' +
        `\`${typeKey}: [${sketch(element)}]\`.`,
    });
    if (Array.isArray(type)) {
      if (type.length > 0) {
        return asRefusal(mixedProblem(type[0], typeKey, true));
      }
      return elementKey === undefined ? undefined : ignored('[]');
    }
    if (type === Array || type === 'array') {
      return elementKey === undefined
        ? undefined
        : asRefusal(mixedProblem(element, typeKey, true));
    }
    if (type === mongoose.Schema.Types.Array) {
      return elementKey === undefined
        ? undefined
        : ignored('Schema.Types.Array');
    }
    return unreadableArray;
  }

  // A Map's value type comes from its `of`. With no `of`, `{ type: Map }`
  // (also `Schema.Types.Map`, `'Map'` or `'map'`) is an explicit Map of
  // `Mixed`; any other options can't be read, so they are refused.
  function mapValueRefusal(
    options: any,
    typeKey: string
  ): MixedRefusal | undefined {
    if (options !== null && typeof options === 'object') {
      if (Object.hasOwn(options, 'of')) {
        return asRefusal(mixedProblem(options.of, typeKey));
      }
      if (isMapType(options[typeKey])) {
        return undefined;
      }
    }
    return {
      problem: 'has no definition hipthrusts can read',
      advice:
        'Write the Map as `{ type: Map, of: X }`, with X its value type, ' +
        'or as `{ type: Map }` if any value is meant.',
    };
  }

  // Each inner type mongoose made `Mixed`, accepted only when the
  // definition the caller gave for it is positively an explicit `Mixed`:
  // a union's members against the union's `of`, a Map's values against
  // its `of` and an array's elements against its element type (see
  // mapValueRefusal and arrayElementRefusal). A union whose `of` can't be
  // matched to its members counts as opaque: a `Mixed` member can't be
  // checked without its definition.
  function checkImplicitMixed(
    schemaType: any,
    definition: any,
    refuse: Refusals,
    fallbackTypeKey: string
  ) {
    const typeKey = typeKeyOf(schemaType, fallbackTypeKey);
    if (Array.isArray(schemaType.schemaTypes)) {
      const members: any[] = schemaType.schemaTypes;
      const definitions = schemaType.options?.of;
      members.forEach((member, index) => {
        if (member?.instance !== 'Mixed') {
          return;
        }
        if (
          !Array.isArray(definitions) ||
          definitions.length !== members.length
        ) {
          refuse.opaque(schemaType, 'union');
          return;
        }
        const refusal = asRefusal(mixedProblem(definitions[index], typeKey));
        if (refusal !== undefined) {
          refuse.implicitMixed(schemaType, { member: index + 1 }, refusal);
        }
      });
      return;
    }
    const kind = containerKind(schemaType);
    if (
      (kind !== 'Map' && kind !== 'array') ||
      innerTypeOf(schemaType)?.instance !== 'Mixed'
    ) {
      return;
    }
    const refusal =
      kind === 'Map'
        ? mapValueRefusal(definition, typeKey)
        : arrayElementRefusal(definition, typeKey);
    if (refusal !== undefined) {
      refuse.implicitMixed(
        schemaType,
        {
          part:
            kind === 'Map'
              ? 'the value type of the Map'
              : 'the element type of the array',
        },
        refusal
      );
    }
  }

  // `refuse` for the types inside member `member` of a union, so a
  // refusal there names the member (the innermost union's, if nested).
  function inUnionMember(refuse: Refusals, member: number): Refusals {
    return {
      opaque: (schemaType, kind) => refuse.opaque(schemaType, kind),
      implicitMixed: (schemaType, where, refusal) =>
        refuse.implicitMixed(
          schemaType,
          where.member === undefined ? { ...where, member } : where,
          refusal
        ),
    };
  }

  // Calls `visit` with each sub-schema a schema type holds, through every
  // container mongoose nests, at any depth: a subdocument or document array
  // (`schema`), an array's element type, a Map's value type and a union's
  // members (`schemaTypes`). Shapes it can't vouch for go to `refuse` (see
  // Refusals), so the caller can fail closed rather than skip them.
  // `typeKey` is the owning schema's, for a type mongoose built without
  // a `parentSchema`. `definition` is what the caller wrote for this type:
  // its options, unless it is an array's element type, whose definition
  // comes from the array's.
  function forEachSchemaIn(
    schemaType: any,
    visit: (schema: any, path: string) => void,
    seenTypes: Set<any>,
    refuse?: Refusals,
    typeKey = 'type',
    definition: unknown = schemaType.options
  ) {
    if (seenTypes.has(schemaType)) {
      return;
    }
    seenTypes.add(schemaType);
    let foundInner = false;
    if (isSchema(schemaType.schema)) {
      foundInner = true;
      visit(schemaType.schema, schemaType.path);
    }
    const kind = containerKind(schemaType);
    for (const type of INNER_TYPE_KEYS.map((key) => schemaType[key])) {
      if (type instanceof mongoose.SchemaType) {
        foundInner = true;
        const element =
          kind === 'array'
            ? elementDefinition(definition, typeKeyOf(schemaType, typeKey))
            : undefined;
        forEachSchemaIn(
          type,
          visit,
          seenTypes,
          refuse,
          typeKey,
          element ?? type.options
        );
      }
    }
    const members = Array.isArray(schemaType.schemaTypes)
      ? schemaType.schemaTypes
      : [];
    members.forEach((type: any, index: number) => {
      if (type instanceof mongoose.SchemaType) {
        foundInner = true;
        const memberRefuse = refuse && inUnionMember(refuse, index + 1);
        forEachSchemaIn(type, visit, seenTypes, memberRefuse, typeKey);
      }
    });
    if (!refuse) {
      return;
    }
    if (!foundInner && kind !== undefined) {
      refuse.opaque(schemaType, kind);
    }
    checkImplicitMixed(schemaType, definition, refuse, typeKey);
  }

  // Each schema one level below `schema`: through each of its paths, and
  // its embedded discriminators (which sit at the schema's own position,
  // hence the empty path).
  function forEachSubschema(
    schema: any,
    visit: (schema: any, path: string) => void,
    refuse?: Refusals
  ) {
    const seenTypes = new Set<any>();
    const typeKey = schema.options?.typeKey ?? 'type';
    schema.eachPath((_path: string, schemaType: any) =>
      forEachSchemaIn(schemaType, visit, seenTypes, refuse, typeKey)
    );
    for (const discriminator of Object.values(schema.discriminators ?? {})) {
      if (isSchema(discriminator)) {
        visit(discriminator, '');
      }
    }
  }

  // The caller's schemas: every Schema instance in the config (and the
  // sub-schemas of a SchemaType instance in it), with all their
  // descendants. Mongoose copies one when the path sets `_id` (or an
  // embedded discriminator is added); a copy shares the original's `obj`,
  // so those are collected too.
  function collectCallerSchemas(config: unknown) {
    const schemas = new Set<any>();
    const objs = new Set<any>();
    const seenConfig = new Set<any>();
    function addTree(schema: any) {
      if (schemas.has(schema)) {
        return;
      }
      schemas.add(schema);
      if (schema.obj !== null && typeof schema.obj === 'object') {
        objs.add(schema.obj);
      }
      forEachSubschema(schema, addTree);
    }
    function scan(value: any) {
      if (value === null || typeof value !== 'object') {
        return;
      }
      if (seenConfig.has(value)) {
        return;
      }
      seenConfig.add(value);
      if (isSchema(value)) {
        addTree(value);
      } else if (value instanceof mongoose.SchemaType) {
        forEachSchemaIn(value, addTree, new Set());
      } else {
        Object.values(value).forEach(scan);
      }
    }
    scan(config);
    return {
      has: (schema: any) =>
        schemas.has(schema) ||
        (schema.obj !== null &&
          typeof schema.obj === 'object' &&
          objs.has(schema.obj)),
    };
  }

  // 'throw' is allowed in a caller's schema: it rejects unknown fields
  // instead of keeping them.
  function pinOrCheckSubschemas(
    root: any,
    callerSchemas: { has(schema: any): boolean }
  ) {
    const seen = new Set<any>([root]);
    const join = (label: string, path: string) =>
      label && path ? `${label}.${path}` : label || path;
    function walk(schema: any, label: string, ours: boolean) {
      const refuse: Refusals = {
        opaque(schemaType, kind) {
          throw new TypeError(
            `hipthrusts/mongoose: can't see inside the ${kind} at ` +
              `"${join(label, schemaType.path)}" on mongoose ` +
              `${mongoose.version ?? '(unknown version)'}, so hipthrusts ` +
              "can't verify that the sub-schemas behind it are strict. " +
              'hipthrusts/mongoose supports mongoose 8 and 9.'
          );
        },
        implicitMixed(schemaType, where, refusal) {
          const at = `at "${join(label, schemaType.path)}"`;
          const subject =
            where.member === undefined
              ? `${where.part} ${at}`
              : `member ${where.member} of the union ${at}` +
                (where.part ? `: ${where.part}` : '');
          throw new TypeError(
            `hipthrusts/mongoose: ${subject} ${refusal.problem}. Mongoose ` +
              'makes it Mixed, so unknown fields would pass through it. ' +
              (refusal.advice ??
                'Declare it as new Schema({ … }, { strict: true }), or as ' +
                  'Schema.Types.Mixed if any value is meant.')
          );
        },
      };
      forEachSubschema(
        schema,
        (child, path) => {
          if (seen.has(child)) {
            return;
          }
          seen.add(child);
          const childLabel = join(label, path);
          const childIsOurs = ours && !callerSchemas.has(child);
          if (childIsOurs) {
            child.options.strict = true;
          } else {
            const strict = child.options?.strict;
            if (strict !== true && strict !== 'throw') {
              throw new TypeError(
                `hipthrusts/mongoose: the sub-schema at "${childLabel}" is ` +
                  'not strict, so unknown fields would pass through it. Build ' +
                  'it with { strict: true }. If mongoose built it from a ' +
                  "plain object inside one of your schemas (a Map's `of`, " +
                  'say), declare that object as new Schema({ … }, ' +
                  '{ strict: true }).'
              );
            }
          }
          walk(child, childLabel, childIsOurs);
        },
        refuse
      );
    }
    walk(root, '', true);
  }

  function documentFactoryFromForRequest(schemaConfigObject: any) {
    const schema = helperSchema(schemaConfigObject, { _id: false, id: false });

    return (initializerPojo: any) =>
      new mongoose.Document(initializerPojo, schema);
  }

  function documentFactoryFromForResponse(schemaConfigObject: any) {
    const schema = helperSchema(schemaConfigObject, { _id: true, id: true });

    return (initializerPojo: any) =>
      new mongoose.Document(initializerPojo, schema);
  }

  // Validates the whole inputs object against a single mongoose schema.
  // For per-slice validation (one schema per params/body/etc.), use SanitizeInputsSliceWithMongoose.
  // @note for docs: NEVER use _id - mongoose gives it special treatment
  // also, ALWAYS remember to make required fields required cause mongoose will STRIP invalid fields first!
  function SanitizeInputsWithMongoose<
    TSafe extends ReturnType<TInstance['toObject']>,
    TDocFactory extends DocumentFactory<any>,
    TInstance extends ReturnType<TDocFactory>,
    TUnsafe extends object,
  >(DocFactory: TDocFactory, options?: { validateModifiedOnly?: boolean }) {
    return SanitizeInputs((unsafeInputs: TUnsafe) => {
      const doc = DocFactory(unsafeInputs);
      const validateErrors = doc.validateSync(
        undefined,
        options?.validateModifiedOnly
          ? { validateModifiedOnly: true }
          : undefined
      );
      if (validateErrors !== undefined) {
        throw new HipBadInputs('Inputs not valid');
      }
      return doc.toObject({
        ...pinnedToObjectOptions,
        transform: stripIdTransform,
      }) as TSafe;
    });
  }

  // Per-slice mongoose validation for one or more named slices; composes via
  // SanitizeInputsSlices, so only explicitly-sanitized slices survive the
  // sanitize stage. Example:
  //   SanitizeInputsSlicesWithMongoose({ params: ThingByIdParamFactory })
  function SanitizeInputsSlicesWithMongoose<
    TFactories extends Record<string, DocumentFactory<any>>,
  >(factories: TFactories, options?: { validateModifiedOnly?: boolean }) {
    const sanitizers = Object.fromEntries(
      Object.keys(factories).map((sliceName) => [
        sliceName,
        (unsafeSlice: unknown) => {
          const doc = factories[sliceName](unsafeSlice);
          const validateErrors = doc.validateSync(
            undefined,
            options?.validateModifiedOnly
              ? { validateModifiedOnly: true }
              : undefined
          );
          if (validateErrors !== undefined) {
            throw new HipBadInputs(`${sliceName} not valid`);
          }
          return doc.toObject({
            ...pinnedToObjectOptions,
            transform: stripIdTransform,
          });
        },
      ])
    ) as {
      [K in keyof TFactories & string]: (
        unsafeSlice: unknown
      ) => ReturnType<ReturnType<TFactories[K]>['toObject']>;
    };
    return SanitizeInputsSlices(sanitizers);
  }

  function SaveOnDocumentFrom(propertyKeyOfDocument: string) {
    return Execute(async (context: any) => {
      if (context[propertyKeyOfDocument]) {
        try {
          return await context[propertyKeyOfDocument].save();
        } catch {
          throw new HipBadInputs(
            'Unable to save. Please check if data sent was valid.'
          );
        }
      } else {
        throw new HipBadInputs('Resource not found');
      }
    });
  }

  // Updates a document with data from a key on context. By default reads from
  // `context.inputs.body` (the canonical body slice). Pass `propertyKeyWithNewData`
  // as a dot path or top-level key for custom layouts.
  function UpdateDocumentFromTo(
    propertyKeyOfDocument: string,
    propertyKeyWithNewData: string = 'inputs.body'
  ) {
    const pathSegments = propertyKeyWithNewData.split('.');
    function readPath(ctx: any) {
      return pathSegments.reduce(
        (acc, seg) => (acc == null ? acc : acc[seg]),
        ctx
      );
    }
    return Execute(async (context: any) => {
      if (context[propertyKeyOfDocument]) {
        return await context[propertyKeyOfDocument].set(readPath(context));
      } else {
        throw new HipBadInputs('Resource not found');
      }
    });
  }

  function RedactResponseWithMongoose<
    TSafeResponse extends ReturnType<TInstance['toObject']>,
    TDocFactory extends DocumentFactory<any>,
    TInstance extends ReturnType<TDocFactory>,
  >(DocFactory: TDocFactory) {
    return RedactResponse((unsafeResponse: any) => {
      const doc = DocFactory(unsafeResponse);
      return doc.toObject(pinnedToObjectOptions) as TSafeResponse;
    });
  }

  function PojoToDocument<
    TPojoKey extends string,
    TMongooseModel extends Constructor<any>,
    TContextIn extends { [key in TPojoKey]: unknown },
    // (the key it stores the document under, so that the result is typed
    // with it and a later stage can read it; a key typed as a union gives
    // one result type per member, since only one key is stored)
    TNewKey extends string = string,
  >(pojoKey: TPojoKey, modelClass: TMongooseModel, newDocKey: TNewKey) {
    return LoadResources((context: TContextIn) => {
      return {
        [newDocKey]: new modelClass(context[pojoKey]),
      } as TNewKey extends string
        ? Record<TNewKey, InstanceType<TMongooseModel>>
        : never;
    });
  }

  return {
    SanitizeInputsWithMongoose,
    SanitizeInputsSlicesWithMongoose,
    PojoToDocument,
    RedactResponseWithMongoose,
    UpdateDocumentFromTo,
    SaveOnDocumentFrom,
    documentFactoryFromForRequest,
    documentFactoryFromForResponse,
    dtoSchemaObj,
    findByIdRequired,
    findOneByRequired,
    // Everyday loader fragments (also exported at module level — none of them
    // need the mongoose instance; they're on the factory for discoverability).
    // `ctxRef` here is the canonical (non-deprecated) marker constructor from
    // 'hipthrusts/ctx-ref'; the module-level `ctxRef` re-export is deprecated.
    ctxRef: ctxRefBase,
    LoadManyTo,
    LoadOneTo,
    LoadByIdRequiredTo,
    LoadDocByIdRequiredTo,
    // Scoped finders. PascalCase is canonical; the camelCase names are
    // backward-compatible aliases.
    FindScoped,
    LoadScopedTo,
    findScoped: FindScoped,
    loadScopedTo: LoadScopedTo,
    stripIdTransform,
  };
}
