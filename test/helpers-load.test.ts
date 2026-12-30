// LoadResourcesFrom / LoadResourcesFromTo, and the edges of LoadResourcesTo:
// the keys a loader adds, the 404 / 500 split for its failures, results that
// can't be spread into the context, and what reaches a query from the inputs.
import { describe, expect, it } from 'vitest';
import {
  HipNotFound,
  HTPipe,
  LoadResourcesFrom,
  LoadResourcesFromTo,
  LoadResourcesTo,
  SanitizeInputsFrom,
} from '../src/index.js';
import {
  INTERNAL,
  runCore,
  runExpress,
  stages,
} from './fixtures/helper-harness.js';

// A model stand-in that records the filters it was queried with.
function fakeModel(rows: Record<string, { id: string; title: string }>) {
  const queries: unknown[] = [];
  return {
    queries,
    async findById(id: unknown) {
      queries.push(id);
      return typeof id === 'string' ? (rows[id] ?? null) : null;
    },
  };
}

const strictId = SanitizeInputsFrom('params', (params: any) => {
  if (typeof params?.id !== 'string') {
    throw new Error('id must be a string');
  }
  return { id: params.id };
});

describe('LoadResourcesFrom', () => {
  it('adds the keys of the projection to the context (sync or async)', async () => {
    const Post = fakeModel({ p1: { id: 'p1', title: 'T' } });
    const fragment = LoadResourcesFrom('inputs', async (inputs: any) => ({
      post: await Post.findById(inputs.id),
    }));
    const out = await runExpress(
      stages(strictId, fragment, {
        execute: (ctx: any) => ({ title: ctx.post.title }),
      }),
      { params: { id: 'p1' } }
    );
    expect(out).toEqual({ status: 200, body: { title: 'T' } });
    const sync = await runCore(
      stages(LoadResourcesFrom('inputs', () => ({ n: 1 }))),
      {}
    );
    expect(sync.context!.n).toBe(1);
  });

  it('an operator object never reaches the query when sanitizeInputs checks the type', async () => {
    const Post = fakeModel({});
    const fragment = LoadResourcesFrom('inputs', async (inputs: any) => ({
      post: await Post.findById(inputs.id),
    }));
    const out = await runExpress(stages(strictId, fragment), {
      params: { id: { $ne: null } },
    });
    expect(out.status).toBe(422);
    expect(Post.queries).toEqual([]);
  });

  it('a thrown HipNotFound is a 404; an unknown throw or rejection is a bare 500', async () => {
    const missing = LoadResourcesFrom('inputs', async () => {
      throw new HipNotFound('no such post');
    });
    expect(await runExpress(stages(missing))).toEqual({
      status: 404,
      body: { error: 'no such post' },
    });
    const crashSync = LoadResourcesFrom('missing' as any, (v: any) => v.id);
    expect(await runExpress(stages(crashSync))).toEqual(INTERNAL);
    const crashAsync = LoadResourcesFrom('inputs', async () => {
      throw new Error('ECONNRESET 10.0.0.5');
    });
    const out = await runExpress(stages(crashAsync));
    expect(out).toEqual(INTERNAL);
    expect(JSON.stringify(out.body)).not.toContain('10.0.0.5');
  });

  it('null or undefined adds nothing', async () => {
    for (const value of [null, undefined]) {
      const out = await runCore(
        stages(LoadResourcesFrom('inputs', () => value as any))
      );
      expect(out.status).toBe(200);
      expect(Object.keys(out.context!).sort()).toEqual([
        'ambient',
        'defer',
        'inputs',
        'ran',
        'response',
      ]);
    }
  });

  it.each([
    ['a string', 'post'],
    ['an array', [{ id: 'p1' }]],
    ['a number', 1],
    ['a Map', new Map([['post', 1]])],
  ])('%s, which a spread would mangle, is a 500', async (_label, value) => {
    const fragment = LoadResourcesFrom('inputs', async () => value as any);
    expect(await runExpress(stages(fragment))).toEqual(INTERNAL);
  });

  it('a `defer` key (reserved by the lifecycle) is a 500', async () => {
    const fragment = LoadResourcesFrom('inputs', () => ({ defer: 1 }) as any);
    expect(await runExpress(stages(fragment))).toEqual(INTERNAL);
  });

  it('composes: a later loader sees the earlier one’s keys', async () => {
    const pipe = HTPipe(
      LoadResourcesFrom('inputs', () => ({ post: { author: 'u1' } })),
      LoadResourcesFrom('post' as any, (post: any) => ({
        author: { id: post.author },
      }))
    );
    const out = await runCore(stages(pipe));
    expect(out.context!.author).toEqual({ id: 'u1' });
  });
});

describe('LoadResourcesFromTo', () => {
  it('stores the awaited projection of one key under another', async () => {
    const Post = fakeModel({ p1: { id: 'p1', title: 'T' } });
    const fragment = LoadResourcesFromTo(
      'inputs',
      (inputs: any) => Post.findById(inputs.id),
      'post'
    );
    const out = await runCore(stages(strictId, fragment), {
      params: { id: 'p1' },
    });
    expect(out.context!.post).toEqual({ id: 'p1', title: 'T' });
    expect(Post.queries).toEqual(['p1']);
  });

  it('stores null (a lookup that found nothing) rather than failing', async () => {
    const Post = fakeModel({});
    const fragment = LoadResourcesFromTo(
      'inputs',
      (inputs: any) => Post.findById(inputs.id),
      'post'
    );
    const out = await runExpress(
      stages(strictId, fragment, {
        execute: (ctx: any) => ({ found: ctx.post !== null }),
      }),
      { params: { id: 'nope' } }
    );
    expect(out).toEqual({ status: 200, body: { found: false } });
  });

  it('a stored array or string is kept as is (it is a value, not spread)', async () => {
    const out = await runCore(
      stages(LoadResourcesFromTo('inputs', () => ['a'] as any, 'tags'))
    );
    expect(out.context!.tags).toEqual(['a']);
  });

  it('a rejection is a 500, a HipNotFound a 404', async () => {
    const crash = LoadResourcesFromTo(
      'inputs',
      async () => {
        throw new TypeError('x');
      },
      'post'
    );
    expect(await runExpress(stages(crash))).toEqual(INTERNAL);
    const missing = LoadResourcesFromTo(
      'inputs',
      () => Promise.reject(new HipNotFound()),
      'post'
    );
    expect((await runExpress(stages(missing))).status).toBe(404);
  });

  it('storing under `defer` is a 500', async () => {
    const fragment = LoadResourcesFromTo('inputs', () => ({}), 'defer');
    expect(await runExpress(stages(fragment))).toEqual(INTERNAL);
  });

  it('a `__proto__` key is stored as an own key, without changing the prototype', async () => {
    const fragment = LoadResourcesTo(() => ({ isAdmin: true }), '__proto__');
    const out = await runCore(stages(fragment));
    expect(out.status).toBe(200);
    expect(Object.getPrototypeOf(out.context)).toBe(Object.prototype);
    expect(Object.hasOwn(out.context!, '__proto__')).toBe(true);
    expect(
      Object.getOwnPropertyDescriptor(out.context!, '__proto__')!.value
    ).toEqual({
      isAdmin: true,
    });
    expect(out.context!.isAdmin).toBeUndefined();
  });

  // `inputs`, `ambient` and `defer` are reserved: a contribution under one of
  // them is refused with a 500 before any later stage runs, so ctx.inputs
  // stays what sanitizeInputs produced (helpers.test-d.ts: it doesn't compile).
  for (const key of ['inputs', 'ambient'] as const) {
    it(`a contribution named \`${key}\` is a 500 and nothing after it runs`, async () => {
      const fragment = LoadResourcesFromTo(
        'inputs',
        () => ({ id: 'other' }),
        key
      );
      let executed = false;
      const out = await runCore(
        stages(strictId, fragment, {
          execute: () => {
            executed = true;
            return {};
          },
        }),
        { params: { id: 'p1' } }
      );
      expect(out.status).toBe(500);
      expect(executed).toBe(false);
    });
  }
});
