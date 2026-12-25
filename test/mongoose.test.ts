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

  it('a literal undefined value is a TypeError when the fragment is built', () => {
    const model = spyModel();
    expect(() => LoadManyTo(model, 'things', { tenant: undefined })).toThrow(
      new TypeError(
        'hipthrusts/mongoose: LoadManyTo filter field "tenant" is or holds ' +
          'undefined. An undefined filter value would drop its key and ' +
          'widen the query; pass a defined value or use a selector function ' +
          'that leaves the key out.'
      )
    );
    expect(() =>
      LoadOneTo(model, 'thing', { _id: 'x1', tenant: undefined })
    ).toThrow(/LoadOneTo filter field "tenant"/);
    // Inside a literal operator object or array too: `{ $eq: undefined }`
    // goes to MongoDB as `$eq: null`, which matches a missing field.
    expect(() =>
      LoadManyTo(model, 'things', { tenant: { $eq: undefined } })
    ).toThrow(TypeError);
    expect(() =>
      LoadOneTo(model, 'thing', { tenant: { $in: ['a', undefined] } })
    ).toThrow(TypeError);
    expect(model.filters).toEqual([]);
  });

  it('a literal undefined added to the spec after it was built still fails closed', async () => {
    const model = spyModel();
    const spec: Record<string, unknown> = { tenant: 't1' };
    const { loadResources } = LoadManyTo(model, 'things', spec);
    spec.tenant = undefined;
    await expect(loadResources({} as any)).rejects.toThrow(HipInternal);
    expect(model.filters).toEqual([]);
  });

  it('a ctxRef through a null or undefined parent fails closed with HipInternal', async () => {
    const model = spyModel();
    const many = LoadManyTo(model, 'things', {
      tenant: ctxRef('ambient.user.tenantId'),
    });
    const one = LoadOneTo(model, 'thing', {
      tenant: ctxRef('ambient.user.tenantId'),
    });
    for (const ambient of [{ user: null }, { user: undefined }, null]) {
      await expect(many.loadResources({ ambient } as any)).rejects.toThrow(
        HipInternal
      );
      await expect(one.loadResources({ ambient } as any)).rejects.toThrow(
        HipInternal
      );
    }
    await expect(
      many.loadResources({ ambient: { user: null } } as any)
    ).rejects.toMatchObject({
      detail: {
        reason:
          'Filter field "tenant" references "ambient.user.tenantId", but ' +
          '"ambient.user" is null in the context',
      },
    });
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

// Runs `fn` with a global mongoose option set, then restores it. Global
// schema options are read when a schema is built, so the factory has to run
// inside. `set(key, undefined)` would leave the key present (mongoose reads
// an undefined `strict` as NON-strict), so an unset option is deleted.
function withGlobalOption<T>(key: string, value: unknown, fn: () => T): T {
  const options = (mongoose as any).options;
  const had = Object.hasOwn(options, key);
  const prior = options[key];
  mongoose.set(key as any, value as any);
  const restore = () => {
    if (had) {
      mongoose.set(key as any, prior);
    } else {
      delete options[key];
    }
  };
  let result: T;
  try {
    result = fn();
  } catch (error) {
    restore();
    throw error;
  }
  if (result instanceof Promise) {
    return result.finally(restore) as T;
  }
  restore();
  return result;
}

// A sanitized or redacted Map value as a plain object, without the `_id`
// mongoose gives a Map's subdocuments (they don't take the factory's
// `_id` option).
function plainMapValue(map: any, key: string) {
  const value = map.get(key);
  const { _id, ...rest } = value?.toObject ? value.toObject() : value;
  return rest;
}

describe('security: sub-schemas behind nested containers', () => {
  const loose = () =>
    new mongoose.Schema({ h: String }, { _id: false, strict: false });

  it.each([
    ['[[Schema]] (request)', 'request', () => ({ a: [[loose()]] }), 'a'],
    ['[[Schema]] (response)', 'response', () => ({ a: [[loose()]] }), 'a'],
    [
      '{ type: [[Schema]] }',
      'request',
      () => ({ a: { type: [[loose()]] } }),
      'a',
    ],
    [
      '[{ type: Map, of: Schema }]',
      'request',
      () => ({ m: [{ type: Map, of: loose() }] }),
      'm.$*',
    ],
    [
      '[[[{ m: Map of [[Schema]] }]]] (deeper)',
      'response',
      () => ({ a: [[[{ m: { type: Map, of: [[loose()]] } }]]] }),
      'a.m.$*',
    ],
    [
      '{ type: Schema, _id: false } (mongoose copies the schema)',
      'request',
      () => ({ a: { type: loose(), _id: false } }),
      'a',
    ],
    [
      'a union member',
      'request',
      () => ({
        u: {
          type: (mongoose.Schema.Types as any).Union,
          of: [String, loose()],
        },
      }),
      'u',
    ],
  ])(
    'refuses a non-strict Schema in %s at definition time',
    (_label, side, config, path) => {
      const factory =
        side === 'request'
          ? ht.documentFactoryFromForRequest
          : ht.documentFactoryFromForResponse;
      expect(() => factory(config())).toThrow(
        new TypeError(
          `hipthrusts/mongoose: the sub-schema at "${path}" is not strict, ` +
            'so unknown fields would pass through it. Build it with ' +
            '{ strict: true }. If mongoose built it from a plain object ' +
            "inside one of your schemas (a Map's `of`, say), declare that " +
            'object as new Schema({ … }, { strict: true }).'
        )
      );
    }
  );

  it('refuses a sub-schema inside an embedded discriminator', () => {
    const Base = new mongoose.Schema(
      { kind: String, h: String },
      { _id: false, discriminatorKey: 'kind' }
    );
    const Leaf = new mongoose.Schema(
      { x: String, inner: loose() },
      { _id: false }
    );
    expect(() =>
      ht.documentFactoryFromForRequest({
        a: [{ type: Base, discriminators: { Leaf } }],
      })
    ).toThrow(/sub-schema at "a\.inner" is not strict/);
  });

  it('refuses [[SubSchema]] built while strict: false was set globally', () => {
    withGlobalOption('strict', false, () => {
      const Sub = new mongoose.Schema({ h: String }, { _id: false });
      expect(() => ht.documentFactoryFromForRequest({ a: [[Sub]] })).toThrow(
        /sub-schema at "a" is not strict/
      );
    });
  });

  it.each([
    ['false', false],
    ["'throw'", 'throw'],
  ])(
    'strips unknown fields from Maps of plain objects under a global strict of %s',
    (_label, globalStrict) => {
      withGlobalOption('strict', globalStrict, () => {
        const factory = ht.documentFactoryFromForRequest({
          one: { type: Map, of: { h: String } },
          list: [{ type: Map, of: { h: String } }],
          deep: [[{ m: { type: Map, of: { type: Map, of: { h: String } } } }]],
        });
        const out: any = ht.SanitizeInputsWithMongoose(factory).sanitizeInputs({
          one: { k: { h: 'h', isAdmin: true } },
          list: [{ k: { h: 'h', isAdmin: true } }],
          deep: [[{ m: { k: { j: { h: 'h', isAdmin: true } } } }]],
        } as any);
        expect(plainMapValue(out.one, 'k')).toEqual({ h: 'h' });
        expect(plainMapValue(out.list[0], 'k')).toEqual({ h: 'h' });
        expect(plainMapValue(out.deep[0][0].m.get('k'), 'j')).toEqual({
          h: 'h',
        });
      });
    }
  );

  it('the redactor strips fields outside a Map of plain objects under a global strict: false', () => {
    withGlobalOption('strict', false, () => {
      const factory = ht.documentFactoryFromForResponse({
        authors: [{ type: Map, of: { handle: String } }],
      });
      const out: any = ht.RedactResponseWithMongoose(factory).redactResponse({
        authors: [{ k: { handle: 'cc', passwordHash: 'x' } }],
      });
      expect(plainMapValue(out.authors[0], 'k')).toEqual({ handle: 'cc' });
    });
  });

  it("refuses a Map of a plain object inside the caller's schema, and leaves that schema alone", () => {
    withGlobalOption('strict', false, () => {
      const Outer = new mongoose.Schema(
        { m: { type: Map, of: { h: String } } },
        { _id: false, strict: true }
      );
      expect(() => ht.documentFactoryFromForRequest({ o: Outer })).toThrow(
        /sub-schema at "o\.m\.\$\*" is not strict/
      );
      expect((Outer.path('m') as any).$__schemaType.schema.options.strict).toBe(
        false
      );
    });
  });
});

// A mongoose whose Schema hides some container internals once it is built,
// standing in for a future major that renames them.
function mongooseHiding(keys: string[]) {
  class HidingSchema extends mongoose.Schema {
    constructor(definition?: any, options?: any) {
      super(definition, options);
      this.eachPath((_path: string, schemaType: any) => {
        for (const key of keys) {
          delete schemaType[key];
        }
      });
    }
  }
  return Object.create(mongoose, { Schema: { value: HidingSchema } });
}

describe('security: a type mongoose makes Mixed by fallback is refused', () => {
  const { Mixed } = mongoose.Schema.Types;
  const Union = (mongoose.Schema.Types as any).Union;
  const Sub = new mongoose.Schema({ h: String }, { _id: false, strict: true });
  const undefinedHint =
    ', which is what an import cycle or a name that does not exist leaves ' +
    'where a schema or type was meant';
  const strictAdvice =
    'Declare it as new Schema({ … }, { strict: true }), or as ' +
    'Schema.Types.Mixed if any value is meant.';
  const message = (subject: string, problem: string, advice = strictAdvice) =>
    new TypeError(
      `hipthrusts/mongoose: ${subject} ${problem}. Mongoose makes it ` +
        `Mixed, so unknown fields would pass through it. ${advice}`
    );
  const refusal = (part: string, path: string, problem: string) =>
    message(`${part} at "${path}"`, problem);
  // A container that is itself member `index` of the union at `path`.
  const inMember = (
    index: number,
    path: string,
    part: string,
    problem: string,
    advice?: string
  ) =>
    message(
      `member ${index} of the union at "${path}": ${part}`,
      problem,
      advice
    );
  const ignoredOf = (
    path: string,
    beside: string,
    sketch: string,
    key = 'type'
  ) =>
    message(
      `the element type of the array at "${path}"`,
      `comes from \`of\`, which mongoose ignores beside \`${key}: ${beside}\``,
      `Write the element type inside the array instead: \`${key}: [${sketch}]\`.`
    );
  const unreadableArray = (subject: string) =>
    message(
      subject,
      'has no definition hipthrusts can read (mongoose builds one like ' +
        "this for `type: 'Array'`, which it reads as an array of arrays, " +
        'ignoring `of`)',
      'Write the array as `[X]`, `{ type: [X] }` or ' +
        '`{ type: Array, of: X }`, with X its element type.'
    );
  const member = (index: number) => `member ${index} of the union`;
  const mapValue = 'the value type of the Map';
  const element = 'the element type of the array';
  const factories = [
    ht.documentFactoryFromForRequest,
    ht.documentFactoryFromForResponse,
  ];
  const strictSchema = (definition: object, options: object = {}) =>
    new mongoose.Schema(definition, { _id: false, strict: true, ...options });

  it.each([
    ['{ h: String }', { h: String }, 'is a plain object'],
    ['{}', {}, 'is a plain object'],
    ['{ type: { h: String } }', { type: { h: String } }, 'is a plain object'],
    [
      '{ type: undefined }',
      { type: undefined },
      `is \`{ type: undefined }\`${undefinedHint}`,
    ],
    [
      '{ type: undefined, required: true }',
      { type: undefined, required: true },
      `is \`{ type: undefined }\`${undefinedHint}`,
    ],
    ['{ type: null }', { type: null }, 'is `{ type: null }`'],
    ['{ type: false }', { type: false }, 'is `{ type: false }`'],
    ['{ type: 0 }', { type: 0 }, 'is `{ type: 0 }`'],
    ["{ type: '' }", { type: '' }, 'is `{ type: "" }`'],
    [
      'SchemaTypeOptions { h }',
      new (mongoose as any).SchemaTypeOptions({ h: String }),
      'is a SchemaTypeOptions',
    ],
  ])('refuses a %s union member', (_label, definition, problem) => {
    for (const factory of factories) {
      expect(() =>
        factory({ u: { type: Union, of: [Number, definition] } })
      ).toThrow(refusal(member(2), 'u', problem));
    }
  });

  it.each([
    ['of: undefined', { of: undefined }, `is \`undefined\`${undefinedHint}`],
    [
      'of: { type: undefined }',
      { of: { type: undefined } },
      `is \`{ type: undefined }\`${undefinedHint}`,
    ],
    ['of: { type: null }', { of: { type: null } }, 'is `{ type: null }`'],
    ['of: null', { of: null }, 'is `null`'],
    ['of: {}', { of: {} }, 'is a plain object'],
    [
      'of: { type: { h: String } }',
      { of: { type: { h: String } } },
      'is a plain object',
    ],
  ])('refuses a Map with %s', (_label, options, problem) => {
    for (const factory of factories) {
      expect(() => factory({ m: { type: Map, ...options } })).toThrow(
        refusal(mapValue, 'm', problem)
      );
    }
  });

  it.each([
    ['{ type: [undefined] }', { type: [undefined] }, '`undefined`'],
    ['{ type: [false] }', { type: [false] }, '`false`'],
    ["{ type: [''] }", { type: [''] }, '`""`'],
    ['[[undefined]]', [[undefined]], '`undefined`'],
    [
      '{ type: Array, of: undefined }',
      { type: Array, of: undefined },
      '`undefined`',
    ],
    [
      '{ type: Array, cast: undefined }',
      { type: Array, cast: undefined },
      '`undefined`',
    ],
  ])('refuses an array declared as %s', (_label, definition, value) => {
    const problem =
      value === '`undefined`' ? `is ${value}${undefinedHint}` : `is ${value}`;
    for (const factory of factories) {
      expect(() => factory({ a: definition })).toThrow(
        refusal(element, 'a', problem)
      );
    }
  });

  it('refuses an array whose element type mongoose ignores, and says where to put it', () => {
    // `Schema.Types.Array` and `type: []` read their element type from
    // `[X]` only, so an `of` beside them gives an array of Mixed.
    const T = mongoose.Schema.Types;
    const cases: [object, TypeError][] = [
      [
        { a: { type: T.Array, of: Sub } },
        ignoredOf('a', 'Schema.Types.Array', 'yourSchema'),
      ],
      [
        { a: { type: T.Array, of: String } },
        ignoredOf('a', 'Schema.Types.Array', 'String'),
      ],
      [{ a: { type: [], of: String } }, ignoredOf('a', '[]', 'String')],
      [
        { u: { type: Union, of: [Number, { type: T.Array, of: String }] } },
        inMember(
          2,
          'u',
          element,
          'comes from `of`, which mongoose ignores beside `type: Schema.Types.Array`',
          'Write the element type inside the array instead: `type: [String]`.'
        ),
      ],
      [
        {
          o: strictSchema(
            { a: { $type: T.Array, of: String } },
            { typeKey: '$type' }
          ),
        },
        ignoredOf('o.a', 'Schema.Types.Array', 'String', '$type'),
      ],
    ];
    for (const [config, error] of cases) {
      for (const factory of factories) {
        expect(() => factory(config)).toThrow(error);
      }
    }
  });

  it("refuses `type: 'Array'`, which mongoose reads as an array of arrays", () => {
    // Mongoose matches only lowercase 'array'; 'Array' builds an array of
    // arrays of Mixed, ignoring `of`, whose inner options are a Schema.
    const cases: [object, TypeError][] = [
      [
        { a: { type: 'Array', of: String } },
        unreadableArray(`${element} at "a"`),
      ],
      [
        { a: { type: 'Array', of: 'String' } },
        unreadableArray(`${element} at "a"`),
      ],
      [{ a: { type: 'Array', of: Sub } }, unreadableArray(`${element} at "a"`)],
      [
        { a: { type: 'Array', of: { h: String } } },
        unreadableArray(`${element} at "a"`),
      ],
      [{ a: { type: 'Array' } }, unreadableArray(`${element} at "a"`)],
      [{ a: 'Array' }, unreadableArray(`${element} at "a"`)],
      [{ a: ['Array'] }, unreadableArray(`${element} at "a"`)],
      [
        { m: { type: Map, of: 'Array' } },
        unreadableArray(`${element} at "m.$*"`),
      ],
      [
        { m: { type: Map, of: { type: 'Array', of: String } } },
        unreadableArray(`${element} at "m.$*"`),
      ],
      [
        { u: { type: Union, of: [Number, { type: 'Array', of: String }] } },
        unreadableArray(`member 2 of the union at "u": ${element}`),
      ],
      [
        { o: strictSchema({ a: { type: 'Array', of: Sub } }) },
        unreadableArray(`${element} at "o.a"`),
      ],
      [
        {
          o: strictSchema(
            { a: { $type: 'Array', of: String } },
            { typeKey: '$type' }
          ),
        },
        unreadableArray(`${element} at "o.a"`),
      ],
    ];
    for (const [config, error] of cases) {
      for (const factory of factories) {
        expect(() => factory(config)).toThrow(error);
      }
    }
    // The redactor would have returned the field it is meant to drop.
    expect(() =>
      ht.documentFactoryFromForResponse({
        addrs: {
          type: 'Array',
          of: strictSchema({ city: String }),
        },
      })
    ).toThrow(unreadableArray(`${element} at "addrs"`));
  });

  it('refuses a Map or array that is the element of an array by its definition there', () => {
    // Mongoose builds the element type of `[{ type: Map, … }]` with empty
    // options, so its `of` is read from the array's definition.
    const cases: [object, TypeError][] = [
      [
        { a: [{ type: Map, of: { type: undefined } }] },
        refusal(mapValue, 'a', `is \`{ type: undefined }\`${undefinedHint}`),
      ],
      [
        { a: [{ type: Map, of: {} }] },
        refusal(mapValue, 'a', 'is a plain object'),
      ],
      [
        { a: [[{ type: Map, of: undefined }]] },
        refusal(mapValue, 'a', `is \`undefined\`${undefinedHint}`),
      ],
      [
        { a: [{ type: Array, of: undefined }] },
        refusal(element, 'a', `is \`undefined\`${undefinedHint}`),
      ],
      [
        {
          o: strictSchema(
            { a: [{ $type: Map, of: { $type: undefined } }] },
            { typeKey: '$type' }
          ),
        },
        refusal(mapValue, 'o.a', `is \`{ $type: undefined }\`${undefinedHint}`),
      ],
    ];
    for (const [config, error] of cases) {
      for (const factory of factories) {
        expect(() => factory(config)).toThrow(error);
      }
    }
  });

  it("refuses a Map of Mixed whose options it can't read", () => {
    // A mongoose whose Maps keep no `type` in their options once built.
    class Bare extends mongoose.Schema {
      constructor(definition?: any, options?: any) {
        super(definition, options);
        this.eachPath((_path: string, schemaType: any) => {
          if (schemaType.instance === 'Map') {
            delete schemaType.options.type;
          }
        });
      }
    }
    const bare = htMongooseFactory(
      Object.create(mongoose, { Schema: { value: Bare } })
    );
    for (const factory of [
      bare.documentFactoryFromForRequest,
      bare.documentFactoryFromForResponse,
    ]) {
      expect(() => factory({ m: { type: Map } })).toThrow(
        message(
          `${mapValue} at "m"`,
          'has no definition hipthrusts can read',
          'Write the Map as `{ type: Map, of: X }`, with X its value type, ' +
            'or as `{ type: Map }` if any value is meant.'
        )
      );
      expect(() => factory({ m: { type: Map, of: String } })).not.toThrow();
    }
  });

  it('accepts the other type names and aliases mongoose resolves correctly', () => {
    const T = mongoose.Schema.Types;
    const config = {
      mapName: 'Map',
      mapName2: { type: 'map' },
      mapNameOf: { type: 'Map', of: String },
      mapNameOfSub: { type: 'Map', of: Sub },
      arrName: 'array',
      arrNameOf: { type: 'array', of: Sub },
      arrOfMap: [Map],
      arrOfMapName: ['Map'],
      arrOfMapObj: [{ type: Map }],
      arrOfTMap: [T.Map],
      arrOfArr: [Array],
      arrOfArrName: ['array'],
      arrOfTArr: [T.Array],
      arrOfArrObj: [{ type: Array }],
      mapOfArr: { type: Map, of: Array },
      mapOfArrName: { type: Map, of: 'array' },
      buf: 'Buffer',
      bufs: ['buffer'],
      oid: 'ObjectId',
      oids: ['ObjectID'],
      uOfArr: { type: Union, of: [Number, Array, [Map]] },
    };
    for (const factory of factories) {
      expect(() => factory(config)).not.toThrow();
    }
    const sanitized: any = ht
      .SanitizeInputsWithMongoose(
        ht.documentFactoryFromForRequest({
          m: { type: 'Map', of: Sub },
          a: { type: 'array', of: Sub },
        })
      )
      .sanitizeInputs({
        m: { k: { h: 'h', isAdmin: true } },
        a: [{ h: 'h', isAdmin: true }],
      } as any);
    expect(plainMapValue(sanitized.m, 'k')).toEqual({ h: 'h' });
    expect(sanitized.a.map((item: any) => item.toObject?.() ?? item)).toEqual([
      { h: 'h' },
    ]);
    // Mongoose itself refuses these names.
    for (const name of ['DocumentArray', 'Subdocument', 'Embedded', 'Union']) {
      expect(() => ht.documentFactoryFromForRequest({ a: name })).toThrow();
    }
    expect(() => ht.documentFactoryFromForRequest({ a: ['Embedded'] })).toThrow(
      refusal(element, 'a', 'is `"Embedded"`')
    );
  });

  it('refuses one at any depth, inside a caller Schema and with $type', () => {
    const cases: [object, TypeError][] = [
      [
        { m: { type: Map, of: { type: Union, of: [{ h: String }, Number] } } },
        refusal(member(1), 'm.$*', 'is a plain object'),
      ],
      [
        { m: { type: Map, of: { type: Map, of: { type: undefined } } } },
        refusal(mapValue, 'm.$*', `is \`{ type: undefined }\`${undefinedHint}`),
      ],
      [
        { m: { type: Map, of: [undefined] } },
        refusal(element, 'm.$*', `is \`undefined\`${undefinedHint}`),
      ],
      [
        { u: { type: Union, of: [Number, [undefined]] } },
        inMember(2, 'u', element, `is \`undefined\`${undefinedHint}`),
      ],
      [
        { u: { type: Union, of: [Number, { type: Map, of: undefined }] } },
        inMember(2, 'u', mapValue, `is \`undefined\`${undefinedHint}`),
      ],
      [
        { a: [{ type: Union, of: [Number, { type: undefined }] }] },
        refusal(member(2), 'a', `is \`{ type: undefined }\`${undefinedHint}`),
      ],
      [
        { a: [{ x: { type: Map, of: { type: undefined } } }] },
        refusal(mapValue, 'a.x', `is \`{ type: undefined }\`${undefinedHint}`),
      ],
      [
        {
          o: strictSchema({ u: { type: Union, of: [Number, { h: String }] } }),
        },
        refusal(member(2), 'o.u', 'is a plain object'),
      ],
      [
        { o: strictSchema({ m: { type: Map, of: undefined } }) },
        refusal(mapValue, 'o.m', `is \`undefined\`${undefinedHint}`),
      ],
      [
        { o: strictSchema({ a: { type: [undefined] } }) },
        refusal(element, 'o.a', `is \`undefined\`${undefinedHint}`),
      ],
      [
        {
          o: strictSchema(
            { u: { $type: Union, of: [Number, { h: String }] } },
            { typeKey: '$type' }
          ),
        },
        refusal(member(2), 'o.u', 'is a plain object'),
      ],
      [
        {
          o: strictSchema(
            { u: { $type: Union, of: [Number, { $type: undefined }] } },
            { typeKey: '$type' }
          ),
        },
        refusal(
          member(2),
          'o.u',
          `is \`{ $type: undefined }\`${undefinedHint}`
        ),
      ],
      [
        {
          o: strictSchema(
            { m: { $type: Map, of: { $type: undefined } } },
            { typeKey: '$type' }
          ),
        },
        refusal(mapValue, 'o.m', `is \`{ $type: undefined }\`${undefinedHint}`),
      ],
      [
        {
          o: strictSchema({ a: { $type: [undefined] } }, { typeKey: '$type' }),
        },
        refusal(element, 'o.a', `is \`undefined\`${undefinedHint}`),
      ],
    ];
    for (const [config, error] of cases) {
      for (const factory of factories) {
        expect(() => factory(config)).toThrow(error);
      }
    }
  });

  it('accepts every explicit spelling of Mixed', () => {
    const spellings = [
      Mixed,
      (mongoose as any).Mixed,
      Object,
      'Mixed',
      'mixed',
      'Object',
      'object',
      { type: Mixed },
      { type: Object },
      { type: Mixed, default: null },
      new Mixed('x'),
    ];
    const config: Record<string, unknown> = {
      bareMap: Map,
      bareMap2: { type: Map },
      emptyArr: [],
      anyArr: Array,
      anyArr2: { type: mongoose.Schema.Types.Array },
      mixedArr: [{}],
      mixedArr2: { type: [{}] },
      mixedArr3: { type: Array, of: {} },
      mixedArr4: { type: Array, of: Mixed },
      unionTypeMixedString: { type: Union, of: [Number, { type: 'mixed' }] },
    };
    spellings.forEach((spelling, index) => {
      config[`union${index}`] = { type: Union, of: [Number, spelling] };
      config[`map${index}`] = { type: Map, of: spelling };
      config[`arr${index}`] = [spelling];
    });
    config.dollar = strictSchema(
      {
        u: { $type: Union, of: [Number, { $type: Mixed }] },
        m: { $type: Map, of: { $type: Mixed } },
        a: { $type: [Mixed] },
      },
      { typeKey: '$type' }
    );
    for (const factory of factories) {
      expect(() => factory(config)).not.toThrow();
    }
    const sanitizer = ht.SanitizeInputsWithMongoose(
      ht.documentFactoryFromForRequest({
        u: { type: Union, of: [Number, Sub] },
      })
    );
    expect(
      sanitizer.sanitizeInputs({ u: { h: 'h', isAdmin: true } } as any)
    ).toEqual({ u: { h: 'h' } });
  });

  // A mongoose whose unions lose their `of`, or part of it, once built:
  // a Mixed member then can't be matched to its definition.
  function mongooseWithUnionOf(change: (of: unknown[]) => unknown) {
    class Changed extends mongoose.Schema {
      constructor(definition?: any, options?: any) {
        super(definition, options);
        this.eachPath((_path: string, schemaType: any) => {
          if (Array.isArray(schemaType.schemaTypes)) {
            schemaType.options.of = change(schemaType.options.of);
          }
        });
      }
    }
    return Object.create(mongoose, { Schema: { value: Changed } });
  }

  it.each([
    ['missing', () => undefined],
    ['shorter than its members', (of: unknown[]) => of.slice(1)],
  ])(
    'treats a union with a Mixed member and an `of` %s as opaque',
    (_label, change) => {
      const changed = htMongooseFactory(mongooseWithUnionOf(change));
      for (const factory of [
        changed.documentFactoryFromForRequest,
        changed.documentFactoryFromForResponse,
      ]) {
        expect(() =>
          factory({ u: { type: Union, of: [Number, Mixed] } })
        ).toThrow(
          new TypeError(
            `hipthrusts/mongoose: can't see inside the union at "u" on ` +
              `mongoose ${mongoose.version}, so hipthrusts can't verify ` +
              'that the sub-schemas behind it are strict. ' +
              'hipthrusts/mongoose supports mongoose 8 and 9.'
          )
        );
        expect(() =>
          factory({ u: { type: Union, of: [Number, String] } })
        ).not.toThrow();
      }
    }
  );
});

describe('security: a container the walker cannot see into fails closed', () => {
  const elementKeys = ['caster', '$embeddedSchemaType', 'embeddedSchemaType'];

  it.each([
    ['an array', elementKeys, { tags: [String] }, 'array', 'tags'],
    [
      'a Map',
      ['$__schemaType'],
      { labels: { type: Map, of: String } },
      'Map',
      'labels',
    ],
    [
      'a document array',
      ['schema', ...elementKeys],
      { items: [{ name: String }] },
      'document array',
      'items',
    ],
    [
      'a subdocument',
      ['schema'],
      { one: { type: new mongoose.Schema({ name: String }) } },
      'subdocument',
      'one',
    ],
    [
      'a union',
      ['schemaTypes'],
      {
        u: { type: (mongoose.Schema.Types as any).Union, of: [String, Number] },
      },
      'union',
      'u',
    ],
  ])(
    'refuses %s with no visible inner type at definition time',
    (_label, keys, config, kind, path) => {
      const hidden = htMongooseFactory(mongooseHiding(keys));
      for (const factory of [
        hidden.documentFactoryFromForRequest,
        hidden.documentFactoryFromForResponse,
      ]) {
        expect(() => factory(config)).toThrow(
          new TypeError(
            `hipthrusts/mongoose: can't see inside the ${kind} at "${path}" ` +
              `on mongoose ${mongoose.version}, so hipthrusts can't verify ` +
              'that the sub-schemas behind it are strict. ' +
              'hipthrusts/mongoose supports mongoose 8 and 9.'
          )
        );
      }
    }
  );

  it('does not refuse a leaf type', () => {
    const hidden = htMongooseFactory(mongooseHiding(elementKeys));
    expect(() =>
      hidden.documentFactoryFromForRequest({ name: String, meta: {} })
    ).not.toThrow();
  });

  it('accepts every valid shape of leaves and containers on this mongoose', () => {
    const Sub = new mongoose.Schema({ h: String }, { _id: false });
    const config = {
      s: String,
      ns: [Number],
      oids: [mongoose.Schema.Types.ObjectId],
      emptyArr: [],
      mixedArr: [{}],
      anyArr: Array,
      mix: {},
      mix2: mongoose.Schema.Types.Mixed,
      map: Map,
      mapOf: { type: Map, of: String },
      mapOfMap: { type: Map, of: { type: Map, of: Number } },
      arrOfArr: [[String]],
      arrOfMap: [{ type: Map, of: Number }],
      one: Sub,
      arr: [Sub],
      arrOfArrOfSub: [[Sub]],
      mapOfSub: { type: Map, of: Sub },
      mapOfArr: { type: Map, of: [Sub] },
      union: {
        type: (mongoose.Schema.Types as any).Union,
        of: [String, Number],
      },
      buf: Buffer,
      date: Date,
      dec: mongoose.Schema.Types.Decimal128,
      uuid: mongoose.Schema.Types.UUID,
      big: mongoose.Schema.Types.BigInt,
      nested: { x: String },
      arrOfPlain: [{ x: String }],
    };
    expect(() => ht.documentFactoryFromForRequest(config)).not.toThrow();
    expect(() => ht.documentFactoryFromForResponse(config)).not.toThrow();
  });
});

// Real mongoose models without a database: `exec` casts the query as mongoose
// would before sending it and returns the cast filter, so a test sees the
// exact filter MongoDB would get.
function castingModel(name: string, schema: mongoose.Schema): any {
  const Model: any = mongoose.model(name, schema);
  for (const method of ['find', 'findOne', 'findById']) {
    const original = Model[method].bind(Model);
    Model[method] = (...args: any[]) => {
      const query = original(...args);
      query.exec = async () => {
        query.cast(Model);
        return query.getFilter();
      };
      return query;
    };
  }
  return Model;
}

describe('security: non-ObjectId BSON ids', () => {
  const { BSON } = mongoose.mongo;
  const UuidThing = castingModel(
    'HtBsonIdUuidThing',
    new mongoose.Schema({ _id: mongoose.Schema.Types.UUID, name: String })
  );
  const BufferThing = castingModel(
    'HtBsonIdBufferThing',
    new mongoose.Schema({ _id: Buffer, name: String })
  );

  // All three id helpers, each returning the filter the model received.
  function lookups(Model: any) {
    return [
      (id: unknown) => ht.findByIdRequired(Model)(id as any),
      (id: unknown) =>
        LoadByIdRequiredTo(Model, 'doc', (ctx: any) => ctx.id)
          .loadResources({ id })
          .then((out: any) => out.doc),
      (id: unknown) =>
        LoadDocByIdRequiredTo(Model, 'doc', ctxRef('id'))
          .loadResources({ id } as any)
          .then((out: any) => out.doc),
    ];
  }

  // The bytes a value goes to MongoDB as. Mongoose 8 casts a UUID `_id` to
  // a Buffer and mongoose 9 to a bson UUID, so compare what goes on the
  // wire rather than the representation.
  const wireBytes = (value: unknown) => BSON.serialize({ value });

  it('accepts a UUID from a lean read, and the cast filter holds its bytes', async () => {
    const uuid = new BSON.UUID();
    // What the driver hands back for a UUID field on a lean read.
    const leanId = BSON.deserialize(
      BSON.serialize({ parentId: uuid })
    ).parentId;
    for (const lookup of lookups(UuidThing)) {
      const filter: any = await lookup(leanId);
      expect(wireBytes(filter._id)).toEqual(wireBytes(uuid));
    }
  });

  it('accepts a Binary, and the cast filter holds it', async () => {
    const binary = new BSON.Binary(Buffer.from('abc'));
    for (const lookup of lookups(BufferThing)) {
      const filter: any = await lookup(binary);
      expect(wireBytes(filter._id)).toEqual(wireBytes(binary));
    }
  });

  it.each([
    ['a forged UUID-shaped plain object', { _bsontype: 'UUID', $ne: null }],
    [
      'a forged Binary-shaped null-prototype object',
      Object.assign(Object.create(null), { _bsontype: 'Binary', $ne: null }),
    ],
    ['a real BSONRegExp', new BSON.BSONRegExp('.*')],
    ['a real Code', new BSON.Code('true')],
    ['a real MinKey', new BSON.MinKey()],
    ['a real DBRef', new BSON.DBRef('things', new BSON.ObjectId())],
  ])('rejects %s with HipBadInputs and never queries', async (_label, id) => {
    let queried = false;
    const model: any = {
      findById() {
        queried = true;
        return fakeQuery({ found: true });
      },
    };
    for (const lookup of lookups(model)) {
      await expect(lookup(id)).rejects.toThrow(
        new HipBadInputs('Invalid dependent resource ID')
      );
    }
    expect(queried).toBe(false);
  });
});

describe("security: strictQuery: true can't drop a scope or filter key", () => {
  const schema = () =>
    new mongoose.Schema(
      { tenant: String, name: String, meta: {} },
      { strictQuery: true }
    );
  const Strict = castingModel('HtStrictQueryThing', schema());

  it.each([
    [
      'FindScoped, a typo in the scope',
      () =>
        FindScoped(Strict).loadResources({ queryScope: { tenantId: 't1' } }),
    ],
    [
      'FindScoped, a typo in the extra filter',
      () =>
        FindScoped(Strict, { nam: 'n' }).loadResources({
          queryScope: { tenant: 't1' },
        }),
    ],
    [
      'LoadScopedTo, a typo in the scope',
      () =>
        LoadScopedTo(Strict, 'rows').loadResources({
          queryScope: { $or: [{ tenantId: 't1' }] },
        }),
    ],
    [
      'LoadManyTo, a typo in a spec key',
      () =>
        LoadManyTo(Strict, 'rows', { tenantId: ctxRef('t') }).loadResources({
          t: 't1',
        } as any),
    ],
    [
      'LoadOneTo, a typo in a selector filter',
      () =>
        LoadOneTo(Strict, 'row', (ctx: { t: string }) => ({
          tenantId: ctx.t,
        })).loadResources({ t: 't1' }),
    ],
    [
      'findOneByRequired, a typo in the field name',
      () => ht.findOneByRequired(Strict, 'tenantId')('t1'),
    ],
  ])('%s fails with HipInternal instead of widening', async (_label, run) => {
    await expect(run()).rejects.toThrow(HipInternal);
    await expect(run()).rejects.toMatchObject({
      detail: { reason: expect.stringMatching(/tenantId|nam/) },
    });
  });

  it('declared keys, operators, nested and Mixed paths still pass', async () => {
    const loaded: any = await FindScoped(Strict, {
      $or: [{ name: 'n' }, { 'meta.anything': 1 }],
    }).loadResources({ queryScope: { tenant: { $in: ['t1'] } } });
    expect(loaded.scopedDocs).toEqual({
      $and: [
        { tenant: { $in: ['t1'] } },
        { $or: [{ name: 'n' }, { 'meta.anything': 1 }] },
      ],
    });
    const one: any = await LoadOneTo(Strict, 'row', {
      tenant: ctxRef('t'),
    }).loadResources({ t: 't1' } as any);
    expect(one.row).toEqual({ tenant: { $eq: 't1' } });
  });

  it('a global strictQuery: true is covered the same way', async () => {
    const Model = castingModel(
      'HtGlobalStrictQueryThing',
      new mongoose.Schema({ tenant: String })
    );
    await withGlobalOption('strictQuery', true, async () => {
      await expect(
        FindScoped(Model).loadResources({ queryScope: { tenantId: 't1' } })
      ).rejects.toThrow(HipInternal);
    });
  });

  it('a model with the default strictQuery: false still sends an undeclared key as-is', async () => {
    const Model = castingModel(
      'HtLooseQueryThing',
      new mongoose.Schema({ tenant: String }, { strict: false })
    );
    const loaded: any = await LoadManyTo(Model, 'rows', {
      legacyTenant: 't1',
    }).loadResources({} as any);
    expect(loaded.rows).toEqual({ legacyTenant: 't1' });
  });

  it('a top-level $ operator in a scope under the pin is rejected or sent as written, never dropped', async () => {
    // Mongoose 8.24.1 rejects an unknown top-level operator under
    // strictQuery: 'throw'; 8.24.15 and 9 pass it through. Either is fine;
    // dropping it (and widening the scope) is not.
    for (const operator of ['$jsonSchema', '$alwaysTrue', '$foo']) {
      const queryScope = {
        tenant: 't1',
        [operator]: operator === '$jsonSchema' ? {} : 1,
      };
      const outcome = await FindScoped(Strict)
        .loadResources({ queryScope: { ...queryScope } })
        .then(
          (loaded: any) => loaded.scopedDocs,
          (error: unknown) => error
        );
      if (outcome instanceof Error) {
        expect(outcome).toBeInstanceOf(HipInternal);
      } else {
        expect(outcome).toEqual(queryScope);
      }
    }
  });

  it("the schema's own strictQuery: false wins over a global strictQuery: true", async () => {
    const Model = castingModel(
      'HtOwnStrictQueryFalseThing',
      new mongoose.Schema({ tenant: String }, { strictQuery: false })
    );
    await withGlobalOption('strictQuery', true, async () => {
      // Mongoose keeps the key here, so pinning 'throw' would be a 500 on
      // a valid filter.
      const query = Model.find({ legacyTenant: 't1' });
      query.cast(Model);
      expect(query.getFilter()).toEqual({ legacyTenant: 't1' });
      const loaded: any = await LoadManyTo(Model, 'rows', {
        legacyTenant: 't1',
      }).loadResources({} as any);
      expect(loaded.rows).toEqual({ legacyTenant: 't1' });
    });
  });
});
