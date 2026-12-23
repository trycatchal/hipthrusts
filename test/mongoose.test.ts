import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { HipBadInputs, HipInternal, HipNotFound } from '../src/errors';
import {
  ctxRef,
  FindScoped,
  htMongooseFactory,
  LoadByIdRequiredTo,
  LoadDocByIdRequiredTo,
  LoadManyTo,
  LoadOneTo,
  LoadScopedTo,
} from '../src/mongoose';

// Everything here runs against real mongoose but WITHOUT a database
// connection: schema construction, document instantiation, and validateSync
// are all connection-free, and the finder helpers accept anything shaped
// like a model.
const ht = htMongooseFactory(mongoose);

describe('findByIdRequired', () => {
  const doc = { name: 'found' };
  const model = {
    findById: (_id: string) => ({ exec: async () => doc }),
  };

  it('returns the document when found', async () => {
    await expect(ht.findByIdRequired(model)('someid')).resolves.toBe(doc);
  });

  it('throws HipBadInputs when the id is missing', async () => {
    await expect(ht.findByIdRequired(model)('')).rejects.toThrow(HipBadInputs);
  });

  it('throws HipNotFound when the lookup returns null', async () => {
    const empty = { findById: () => ({ exec: async () => null }) };
    await expect(ht.findByIdRequired(empty)('someid')).rejects.toThrow(
      HipNotFound
    );
  });
});

describe('findOneByRequired', () => {
  it('wraps the value in $eq to block query-object injection', async () => {
    let seenQuery: any;
    const model = {
      findOne: (query: any) => {
        seenQuery = query;
        return { exec: async () => ({ ok: true }) };
      },
    };
    await ht.findOneByRequired(model, 'email')('a@b.c');
    expect(seenQuery).toEqual({ email: { $eq: 'a@b.c' } });
  });

  it('throws HipBadInputs when the value is missing', async () => {
    const model = { findOne: () => ({ exec: async () => null }) };
    await expect(ht.findOneByRequired(model, 'email')('')).rejects.toThrow(
      HipBadInputs
    );
  });

  it('throws HipNotFound when nothing matches', async () => {
    const model = { findOne: () => ({ exec: async () => null }) };
    await expect(ht.findOneByRequired(model, 'email')('a@b.c')).rejects.toThrow(
      HipNotFound
    );
  });
});

describe('SanitizeInputsWithMongoose', () => {
  const factory = ht.documentFactoryFromForRequest({
    name: { type: String, required: true },
  });

  it('returns a plain object for valid inputs', () => {
    const { sanitizeInputs } = ht.SanitizeInputsWithMongoose(factory);
    expect(sanitizeInputs({ name: 'hip' })).toEqual({ name: 'hip' });
  });

  it('throws HipBadInputs when required fields are missing', () => {
    const { sanitizeInputs } = ht.SanitizeInputsWithMongoose(factory);
    expect(() => sanitizeInputs({})).toThrow(HipBadInputs);
  });

  it('strips fields not in the schema', () => {
    const { sanitizeInputs } = ht.SanitizeInputsWithMongoose(factory);
    expect(sanitizeInputs({ name: 'hip', evil: 'x' } as any)).toEqual({
      name: 'hip',
    });
  });
});

describe('SanitizeInputsSlicesWithMongoose', () => {
  const factory = ht.documentFactoryFromForRequest({
    id: { type: String, required: true },
  });

  it('sanitizes the named slice; unnamed slices are not named keys', () => {
    const { sanitizeInputs } = ht.SanitizeInputsSlicesWithMongoose({
      params: factory,
    });
    const result = sanitizeInputs({
      params: { id: '7' },
      body: { untouched: true },
    });
    expect(result.params).toEqual({ id: '7' });
    expect(Object.keys(result)).toEqual(['params']);
  });

  it('throws HipBadInputs naming the slice when invalid', () => {
    const { sanitizeInputs } = ht.SanitizeInputsSlicesWithMongoose({
      params: factory,
    });
    expect(() => sanitizeInputs({ params: {} })).toThrow('params not valid');
  });
});

describe('toObject shape pinning under ambient mongoose config (#110)', () => {
  // Global toObject config is baked into schemas at construction time, so the
  // override must be in place BEFORE the factory creates its schema — the
  // realistic ordering for app-level config set at boot.
  function withGlobalToObject<T>(options: object, fn: () => T): T {
    const prior = mongoose.get('toObject');
    mongoose.set('toObject', options as any);
    try {
      return fn();
    } finally {
      mongoose.set('toObject', prior as any);
    }
  }

  it('SanitizeInputsWithMongoose ignores a global getters/virtuals override', () => {
    withGlobalToObject({ getters: true, virtuals: true }, () => {
      const factory = ht.documentFactoryFromForRequest({
        name: {
          type: String,
          required: true,
          get: (v: string) => `GETTER:${v}`,
        },
      });
      const { sanitizeInputs } = ht.SanitizeInputsWithMongoose(factory);
      expect(sanitizeInputs({ name: 'hip' })).toEqual({ name: 'hip' });
    });
  });

  it('SanitizeInputsSlicesWithMongoose ignores a global getters/virtuals override', () => {
    withGlobalToObject({ getters: true, virtuals: true }, () => {
      const sliceFactory = ht.documentFactoryFromForRequest({
        id: { type: String, required: true, get: (v: string) => `GETTER:${v}` },
      });
      const { sanitizeInputs } = ht.SanitizeInputsSlicesWithMongoose({
        params: sliceFactory,
      });
      expect(sanitizeInputs({ params: { id: '7' } }).params).toEqual({
        id: '7',
      });
    });
  });

  it('RedactResponseWithMongoose ignores a global getters/virtuals override', () => {
    withGlobalToObject({ getters: true, virtuals: true }, () => {
      const factory = ht.documentFactoryFromForResponse({
        name: { type: String, get: (v: string) => `GETTER:${v}` },
      });
      const { redactResponse } = ht.RedactResponseWithMongoose(factory);
      const result = redactResponse({ name: 'x' }) as any;
      expect(result.name).toBe('x');
    });
  });
});

describe('SaveOnDocumentFrom', () => {
  it('saves the document found on the context key', async () => {
    const { execute } = ht.SaveOnDocumentFrom('doc');
    const saved = { fresh: true };
    await expect(execute({ doc: { save: async () => saved } })).resolves.toBe(
      saved
    );
  });

  it('throws HipBadInputs when save rejects', async () => {
    const { execute } = ht.SaveOnDocumentFrom('doc');
    const failing = {
      save: async () => {
        throw new Error('validation failed');
      },
    };
    await expect(execute({ doc: failing })).rejects.toThrow(HipBadInputs);
  });

  it('throws HipBadInputs when the document is missing', async () => {
    const { execute } = ht.SaveOnDocumentFrom('doc');
    await expect(execute({})).rejects.toThrow(HipBadInputs);
  });
});

describe('UpdateDocumentFromTo', () => {
  it('reads new data from inputs.body by default', async () => {
    let seen: any;
    const doc = { set: async (data: any) => (seen = data) };
    const { execute } = ht.UpdateDocumentFromTo('doc');
    await execute({ doc, inputs: { body: { name: 'updated' } } });
    expect(seen).toEqual({ name: 'updated' });
  });

  it('supports a custom dot-path data key', async () => {
    let seen: any;
    const doc = { set: async (data: any) => (seen = data) };
    const { execute } = ht.UpdateDocumentFromTo('doc', 'patch');
    await execute({ doc, patch: { name: 'patched' } });
    expect(seen).toEqual({ name: 'patched' });
  });

  it('throws HipBadInputs when the document is missing', async () => {
    const { execute } = ht.UpdateDocumentFromTo('doc');
    await expect(execute({ inputs: { body: {} } } as any)).rejects.toThrow(
      HipBadInputs
    );
  });
});

describe('PojoToDocument', () => {
  it('constructs the model from the pojo and stores it under the new key', () => {
    class FakeModel {
      constructor(public readonly pojo: any) {}
    }
    const { loadResources } = ht.PojoToDocument('raw', FakeModel, 'doc');
    const out = loadResources({ raw: { a: 1 } }) as { doc: FakeModel };
    expect(out.doc).toBeInstanceOf(FakeModel);
    expect(out.doc.pojo).toEqual({ a: 1 });
  });
});

describe('RedactResponseWithMongoose', () => {
  it('projects the unsafe response through the response schema', () => {
    const factory = ht.documentFactoryFromForResponse({
      name: { type: String },
    });
    const { redactResponse } = ht.RedactResponseWithMongoose(factory);
    const result = redactResponse({ name: 'hip', secret: 'x' }) as any;
    expect(result.name).toBe('hip');
    expect(result.secret).toBeUndefined();
  });
});

describe('dtoSchemaObj', () => {
  it('masks the schema config and wipes defaults', () => {
    const source = {
      name: { type: String, default: 'anon' },
      secret: { type: String },
    };
    expect(ht.dtoSchemaObj(source, 'name')).toEqual({
      name: { type: String },
    });
  });
});

describe('findScoped / loadScopedTo (Finding P2-10)', () => {
  const rows = [
    { _id: '1', tenant: 'a', name: 'a-one' },
    { _id: '2', tenant: 'a', name: 'a-two' },
    { _id: '3', tenant: 'b', name: 'b-one' },
  ];
  const FakeModel = {
    find(filter: Record<string, any>) {
      return {
        exec: async () => rows.filter((row) => matches(row, filter)),
      };
    },
  };

  it('findScoped loads scoped rows on the LOAD stage and its execute returns them', async () => {
    const frag = ht.findScoped(FakeModel);
    const loaded = await frag.loadResources({
      queryScope: { tenant: { $in: ['a'] } },
    });
    expect(loaded.scopedDocs.map((r: any) => r.name)).toEqual([
      'a-one',
      'a-two',
    ]);
    expect(frag.execute({ ...loaded })).toBe(loaded.scopedDocs);
  });

  it('findScoped merges an extra filter and honors a custom docs key', async () => {
    const frag = ht.findScoped(FakeModel, { name: 'a-two' }, 'items');
    const loaded = await frag.loadResources({
      queryScope: { tenant: { $in: ['a'] } },
    });
    expect(frag.execute({ ...loaded }).map((r: any) => r.name)).toEqual([
      'a-two',
    ]);
  });

  it('loadScopedTo stores the scoped rows under the given key', async () => {
    const { loadResources } = ht.loadScopedTo(FakeModel, 'items');
    const out: any = await loadResources({
      queryScope: { tenant: { $in: ['b'] } },
    });
    expect(out.items.map((r: any) => r.name)).toEqual(['b-one']);
  });
});

// A chainable fake query capturing every call, for loader/options assertions.
function fakeQuery(result: any) {
  const calls: Record<string, any[]> = {};
  const query: any = { calls };
  for (const method of ['sort', 'skip', 'limit', 'lean']) {
    query[method] = (...args: any[]) => {
      calls[method] = args;
      return query;
    };
  }
  query.exec = async () => result;
  return query;
}

describe('everyday loaders: ctxRef filter specs', () => {
  it('LoadOneTo $eq-wraps ctxRef values and passes literals verbatim', async () => {
    let seenFilter: any;
    let lastQuery: any;
    const model: any = {
      findOne(filter: any) {
        seenFilter = filter;
        lastQuery = fakeQuery({ email: 'a@b.c' });
        return lastQuery;
      },
    };
    const { loadResources } = LoadOneTo(model, 'user', {
      _id: ctxRef('inputs.body.user'),
      status: { $in: ['active', 'invited'] },
    });
    const out: any = await loadResources({
      inputs: { body: { user: 'u1' } },
    } as any);
    expect(seenFilter).toEqual({
      _id: { $eq: 'u1' },
      status: { $in: ['active', 'invited'] },
    });
    expect(lastQuery.calls.lean).toEqual([]);
    expect(out.user).toEqual({ email: 'a@b.c' });
  });

  it('LoadManyTo resolves the spec and stores the lean rows', async () => {
    let seenFilter: any;
    const rows = [{ name: 'one' }, { name: 'two' }];
    const model: any = {
      find(filter: any) {
        seenFilter = filter;
        return fakeQuery(rows);
      },
    };
    const { loadResources } = LoadManyTo(model, 'things', {
      businessGroup: ctxRef('inputs.params.businessGroupId'),
    });
    const out: any = await loadResources({
      inputs: { params: { businessGroupId: 'bg1' } },
    } as any);
    expect(seenFilter).toEqual({ businessGroup: { $eq: 'bg1' } });
    expect(out.things).toBe(rows);
  });

  it('the selector-function overload passes its computed filter verbatim', async () => {
    let seenFilter: any;
    const model: any = {
      find(filter: any) {
        seenFilter = filter;
        return fakeQuery([]);
      },
    };
    const { loadResources } = LoadManyTo(
      model,
      'rows',
      (ctx: { tenantIds: string[] }) => ({ tenant: { $in: ctx.tenantIds } })
    );
    await loadResources({ tenantIds: ['a', 'b'] });
    expect(seenFilter).toEqual({ tenant: { $in: ['a', 'b'] } });
  });
});

describe('everyday loaders: required-by-id variants', () => {
  const found = { name: 'thing' };
  function modelWithFindById(result: any) {
    let leanCalled = false;
    return {
      leanCalled: () => leanCalled,
      findById(_id: any) {
        const query = fakeQuery(result);
        const origLean = query.lean;
        query.lean = (...args: any[]) => {
          leanCalled = true;
          return origLean(...args);
        };
        return query;
      },
    } as any;
  }

  it('LoadByIdRequiredTo loads lean and stores under the key', async () => {
    const model = modelWithFindById(found);
    const { loadResources } = LoadByIdRequiredTo(
      model,
      'thing',
      ctxRef('inputs.params.id')
    );
    const out: any = await loadResources({
      inputs: { params: { id: 'x1' } },
    } as any);
    expect(out.thing).toBe(found);
    expect(model.leanCalled()).toBe(true);
  });

  it('LoadByIdRequiredTo throws HipNotFound (custom message) when missing', async () => {
    const { loadResources } = LoadByIdRequiredTo(
      modelWithFindById(null),
      'thing',
      ctxRef('inputs.params.id'),
      'No such thing'
    );
    await expect(
      loadResources({ inputs: { params: { id: 'x1' } } } as any)
    ).rejects.toThrow(new HipNotFound('No such thing'));
  });

  it('LoadByIdRequiredTo rejects missing and object-smuggled ids as HipBadInputs', async () => {
    const { loadResources } = LoadByIdRequiredTo(
      modelWithFindById(found),
      'thing',
      ctxRef('inputs.params.id')
    );
    await expect(
      loadResources({ inputs: { params: {} } } as any)
    ).rejects.toThrow(HipBadInputs);
    await expect(
      loadResources({ inputs: { params: { id: { $ne: null } } } } as any)
    ).rejects.toThrow(HipBadInputs);
  });

  it('LoadDocByIdRequiredTo loads HYDRATED (no lean) and 404s when missing', async () => {
    const model = modelWithFindById(found);
    const { loadResources } = LoadDocByIdRequiredTo(
      model,
      'thingDoc',
      ctxRef('inputs.params.id')
    );
    const out: any = await loadResources({
      inputs: { params: { id: 'x1' } },
    } as any);
    expect(out.thingDoc).toBe(found);
    expect(model.leanCalled()).toBe(false);

    const emptyModel = modelWithFindById(null);
    const { loadResources: loadMissing } = LoadDocByIdRequiredTo(
      emptyModel,
      'thingDoc',
      (ctx: any) => ctx.inputs.params.id
    );
    await expect(
      loadMissing({ inputs: { params: { id: 'x1' } } } as any)
    ).rejects.toThrow(HipNotFound);
  });
});

describe('scoped finder query options', () => {
  it('applies sort/skip/limit/lean and a projection to the scoped query', async () => {
    let seenFilter: any;
    let seenProjection: any;
    let lastQuery: any;
    const model: any = {
      find(filter: any, projection?: any) {
        seenFilter = filter;
        seenProjection = projection;
        lastQuery = fakeQuery([{ name: 'row' }]);
        return lastQuery;
      },
    };
    const frag = FindScoped(
      model,
      { archived: false },
      {
        docsKey: 'items',
        sort: { createdAt: -1 },
        skip: 5,
        limit: 100,
        lean: true,
        projection: { name: 1 },
      }
    );
    const loaded: any = await frag.loadResources({
      queryScope: { tenant: { $eq: 't1' } },
    });
    expect(seenFilter).toEqual({
      $and: [{ tenant: { $eq: 't1' } }, { archived: false }],
    });
    expect(seenProjection).toEqual({ name: 1 });
    expect(lastQuery.calls).toEqual({
      sort: [{ createdAt: -1 }],
      skip: [5],
      limit: [100],
      lean: [],
    });
    expect(frag.execute(loaded)).toEqual([{ name: 'row' }]);
  });

  it('keeps the bare-string docsKey back-compat form', async () => {
    const model: any = { find: () => fakeQuery([{ name: 'r' }]) };
    const frag = FindScoped(model, undefined, 'items');
    const loaded: any = await frag.loadResources({ queryScope: {} });
    expect(loaded.items).toEqual([{ name: 'r' }]);
  });
});

// ---------------------------------------------------------------------------
// Security regressions (mongoose helpers audit). Each block reproduces a bug
// that failed open before the fix.
// ---------------------------------------------------------------------------

// A tiny mongo-semantics matcher (equality, $eq, $in, $and, $or) so the
// scoped-finder tests check WHICH rows a filter selects, not just its shape.
function matches(
  row: Record<string, any>,
  filter: Record<string, any>
): boolean {
  return Object.entries(filter).every(([key, cond]) => {
    if (key === '$and') {
      return (cond as any[]).every((f) => matches(row, f));
    }
    if (key === '$or') {
      return (cond as any[]).some((f) => matches(row, f));
    }
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$eq' in cond) {
        return row[key] === cond.$eq;
      }
      if ('$in' in cond) {
        return cond.$in.includes(row[key]);
      }
    }
    return row[key] === cond;
  });
}

describe('security: findByIdRequired rejects non-scalar ids', () => {
  function spyModel() {
    const seen: unknown[] = [];
    return {
      seen,
      findById(id: any) {
        seen.push(id);
        return { exec: async () => ({ found: true }) };
      },
    };
  }

  it.each([
    ['an operator object', { $ne: null }],
    [
      'a null-prototype operator object',
      Object.assign(Object.create(null), { $ne: null }),
    ],
    ['an array', ['a', 'b']],
    [
      'a forged ObjectId-shaped plain object',
      { _bsontype: 'ObjectId', $ne: null },
    ],
    ['a boolean', true],
    ['NaN', Number.NaN],
  ])('rejects %s with HipBadInputs and never queries', async (_label, id) => {
    const model = spyModel();
    await expect(ht.findByIdRequired(model)(id as any)).rejects.toThrow(
      HipBadInputs
    );
    expect(model.seen).toEqual([]);
  });

  it('accepts a string, a number and a real ObjectId', async () => {
    const model = spyModel();
    const oid = new mongoose.Types.ObjectId();
    await ht.findByIdRequired(model)('abc');
    await ht.findByIdRequired(model)(7 as any);
    await ht.findByIdRequired(model)(oid as any);
    expect(model.seen).toEqual(['abc', 7, oid]);
  });

  it('LoadByIdRequiredTo rejects a null-prototype operator object', async () => {
    let called = false;
    const model: any = {
      findById() {
        called = true;
        return fakeQuery({ found: true });
      },
    };
    const { loadResources } = LoadByIdRequiredTo(
      model,
      'thing',
      ctxRef('inputs.params.id')
    );
    const id = Object.assign(Object.create(null), { $ne: null });
    await expect(
      loadResources({ inputs: { params: { id } } } as any)
    ).rejects.toThrow(HipBadInputs);
    expect(called).toBe(false);
  });

  it('LoadDocByIdRequiredTo accepts a real ObjectId', async () => {
    const oid = new mongoose.Types.ObjectId();
    let seen: unknown;
    const model: any = {
      findById(id: unknown) {
        seen = id;
        return fakeQuery({ found: true });
      },
    };
    const { loadResources } = LoadDocByIdRequiredTo(
      model,
      'thing',
      ctxRef('inputs.params.id')
    );
    await loadResources({ inputs: { params: { id: oid } } } as any);
    expect(seen).toBe(oid);
  });
});

describe('security: the query scope always wins over the extra filter', () => {
  const rows = [
    { tenant: 'a', name: 'a-private', public: false },
    { tenant: 'a', name: 'a-public', public: true },
    { tenant: 'b', name: 'b-private', public: false },
  ];
  function matchingModel() {
    const filters: any[] = [];
    return {
      filters,
      find(filter: Record<string, any>) {
        filters.push(filter);
        return fakeQuery(rows.filter((row) => matches(row, filter)));
      },
    };
  }

  it('an extra filter on the same key cannot widen the scope', async () => {
    const model = matchingModel();
    const { loadResources } = LoadScopedTo(model, 'items', { tenant: 'b' });
    const out: any = await loadResources({
      queryScope: { tenant: { $eq: 'a' } },
    });
    expect(out.items).toEqual([]);
    expect(model.filters[0]).toEqual({
      $and: [{ tenant: { $eq: 'a' } }, { tenant: 'b' }],
    });
  });

  it('an extra $or cannot replace a scope $or', async () => {
    const model = matchingModel();
    const frag = FindScoped(model, { $or: [{ tenant: 'b' }] });
    const loaded: any = await frag.loadResources({
      queryScope: { $or: [{ tenant: 'a' }, { public: true }] },
    });
    expect(loaded.scopedDocs).toEqual([]);
  });

  it('an extra filter still narrows within the scope', async () => {
    const model = matchingModel();
    const frag = FindScoped(model, { public: true });
    const loaded: any = await frag.loadResources({
      queryScope: { tenant: { $eq: 'a' } },
    });
    expect(loaded.scopedDocs.map((r: any) => r.name)).toEqual(['a-public']);
  });

  it('without an extra filter the scope is used as-is', async () => {
    const model = matchingModel();
    await FindScoped(model).loadResources({ queryScope: { tenant: 'a' } });
    expect(model.filters[0]).toEqual({ tenant: 'a' });
  });

  it.each([
    ['missing', undefined],
    ['null', null],
    ['an array', [{ tenant: 'a' }]],
    ['holding an undefined value', { tenant: undefined }],
    ['holding a nested undefined value', { $or: [{ tenant: undefined }] }],
  ])(
    'a queryScope that is %s fails closed with HipInternal',
    async (_label, queryScope) => {
      const model = matchingModel();
      await expect(
        FindScoped(model).loadResources({ queryScope } as any)
      ).rejects.toThrow(HipInternal);
      expect(model.filters).toEqual([]);
    }
  );
});

describe('security: an undefined filter-spec value fails closed', () => {
  function spyModel() {
    const filters: any[] = [];
    return {
      filters,
      find(filter: any) {
        filters.push(filter);
        return fakeQuery([{ leaked: true }]);
      },
      findOne(filter: any) {
        filters.push(filter);
        return fakeQuery({ leaked: true });
      },
    } as any;
  }

  it('LoadManyTo throws HipInternal when every ctxRef is undefined', async () => {
    const model = spyModel();
    const { loadResources } = LoadManyTo(model, 'things', {
      tenant: ctxRef('ambient.user.tenantId'),
    });
    await expect(
      loadResources({ ambient: { user: {} } } as any)
    ).rejects.toThrow(HipInternal);
    expect(model.filters).toEqual([]);
  });

  it('LoadOneTo throws HipInternal when one ctxRef of several is undefined', async () => {
    const model = spyModel();
    const { loadResources } = LoadOneTo(model, 'thing', {
      _id: ctxRef('inputs.params.id'),
      tenant: ctxRef('ambient.user.tenantId'),
    });
    await expect(
      loadResources({
        inputs: { params: { id: 'x1' } },
        ambient: {},
      } as any)
    ).rejects.toThrow(HipInternal);
    expect(model.filters).toEqual([]);
  });

  it('a literal undefined value also fails closed', async () => {
    const model = spyModel();
    const { loadResources } = LoadManyTo(model, 'things', {
      tenant: undefined,
    });
    await expect(loadResources({} as any)).rejects.toThrow(HipInternal);
    expect(model.filters).toEqual([]);
  });

  it('a ctxRef resolving to null is still $eq-wrapped (a defined value)', async () => {
    const model = spyModel();
    const { loadResources } = LoadManyTo(model, 'things', {
      archivedAt: ctxRef('inputs.query.archivedAt'),
    });
    await loadResources({ inputs: { query: { archivedAt: null } } } as any);
    expect(model.filters).toEqual([{ archivedAt: { $eq: null } }]);
  });
});

describe('security: helper schemas ignore a global strict: false', () => {
  // Global schema options are read when a schema is constructed, so the
  // override has to be in place before the factory builds its schema.
  function withGlobalStrictFalse<T>(fn: () => T): T {
    const prior = mongoose.get('strict');
    mongoose.set('strict', false);
    try {
      return fn();
    } finally {
      // `set('strict', undefined)` would leave the key present and
      // undefined, which mongoose reads as NON-strict: delete it instead.
      if (prior === undefined) {
        delete (mongoose as any).options.strict;
      } else {
        mongoose.set('strict', prior as any);
      }
    }
  }

  it('SanitizeInputsWithMongoose still strips unknown fields (no mass assignment)', () => {
    withGlobalStrictFalse(() => {
      const factory = ht.documentFactoryFromForRequest({
        name: { type: String, required: true },
        profile: { bio: String },
        tags: [{ label: String }],
      });
      const { sanitizeInputs } = ht.SanitizeInputsWithMongoose(factory);
      expect(
        sanitizeInputs({
          name: 'hip',
          isAdmin: true,
          profile: { bio: 'b', role: 'owner' },
          tags: [{ label: 'l', owner: 'x' }],
        } as any)
      ).toEqual({ name: 'hip', profile: { bio: 'b' }, tags: [{ label: 'l' }] });
    });
  });

  it('SanitizeInputsSlicesWithMongoose still strips unknown fields', () => {
    withGlobalStrictFalse(() => {
      const factory = ht.documentFactoryFromForRequest({
        name: { type: String, required: true },
      });
      const { sanitizeInputs } = ht.SanitizeInputsSlicesWithMongoose({
        body: factory,
      });
      expect(
        sanitizeInputs({ body: { name: 'hip', isAdmin: true } }).body
      ).toEqual({ name: 'hip' });
    });
  });

  it('RedactResponseWithMongoose does not leak fields outside the schema', () => {
    withGlobalStrictFalse(() => {
      const factory = ht.documentFactoryFromForResponse({
        name: { type: String },
        author: { handle: String },
      });
      const { redactResponse } = ht.RedactResponseWithMongoose(factory);
      const result = redactResponse({
        name: 'hip',
        passwordHash: 'h',
        author: { handle: 'cc', email: 'secret' },
      }) as any;
      expect(result.name).toBe('hip');
      expect(result.passwordHash).toBeUndefined();
      expect(result.author).toEqual({ handle: 'cc' });
    });
  });

  it('refuses an embedded sub-schema that is not strict, at definition time', () => {
    withGlobalStrictFalse(() => {
      const AuthorSchema = new mongoose.Schema({ handle: String });
      expect(() =>
        ht.documentFactoryFromForResponse({
          name: String,
          author: AuthorSchema,
        })
      ).toThrow(/author.*strict/);
      expect(() =>
        ht.documentFactoryFromForRequest({ authors: [AuthorSchema] })
      ).toThrow(/authors.*strict/);
    });
  });

  it('accepts an embedded sub-schema built under the default settings', () => {
    const AuthorSchema = new mongoose.Schema(
      { handle: String },
      { _id: false }
    );
    const factory = ht.documentFactoryFromForRequest({
      authors: [AuthorSchema],
    });
    const { sanitizeInputs } = ht.SanitizeInputsWithMongoose(factory);
    expect(
      sanitizeInputs({ authors: [{ handle: 'cc', isAdmin: true }] } as any)
    ).toEqual({ authors: [{ handle: 'cc' }] });
  });

  it('accepts an embedded sub-schema that pins strict: true itself', () => {
    withGlobalStrictFalse(() => {
      const AuthorSchema = new mongoose.Schema(
        { handle: String },
        { _id: false, strict: true }
      );
      const factory = ht.documentFactoryFromForResponse({
        name: String,
        author: AuthorSchema,
      });
      const { redactResponse } = ht.RedactResponseWithMongoose(factory);
      const result = redactResponse({
        name: 'hip',
        author: { handle: 'cc', passwordHash: 'h' },
      }) as any;
      expect(result.author).toEqual({ handle: 'cc' });
    });
  });
});
