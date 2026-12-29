// PreAuthorizeFrom / FinalAuthorizeFrom, and the edges of the authorize
// To / FromTo forms: every falsy result denies with a 403, a thrown
// HipError keeps its status, an unknown throw (or rejection) is a 500, and
// a result that is neither a pass nor a deny fails closed.
import { describe, expect, it } from 'vitest';
import {
  FinalAuthorizeFrom,
  FinalAuthorizeFromTo,
  FinalAuthorizeTo,
  HipForbidden,
  HipNotFound,
  HTPipe,
  LoadResourcesTo,
  PreAuthorizeFrom,
  PreAuthorizeFromTo,
  PreAuthorizeTo,
} from '../src/index.js';
import { runCore, runExpress, stages } from './fixtures/helper-harness.js';

const PRE_DENIED = {
  status: 403,
  body: { error: 'General pre-authorization lacking for this resource' },
};
const FINAL_DENIED = {
  status: 403,
  body: { error: 'General authorization lacking for this resource' },
};
const INTERNAL = { status: 500, body: { error: 'Internal server error' } };

const userAmbient = {
  extractAmbient: (raw: any) => ({ user: raw.req?.user }),
};
const FALSY = [false, null, undefined, 0, '', 0n] as const;

describe('PreAuthorizeFrom', () => {
  it('passes the projector the value under the key', async () => {
    const seen: unknown[] = [];
    const fragment = PreAuthorizeFrom('ambient', (ambient: any) => {
      seen.push(ambient);
      return ambient.user === 'ann';
    });
    const out = await runExpress(stages(userAmbient, fragment), {
      user: 'ann',
    });
    expect(out).toEqual({ status: 200, body: { ran: true } });
    expect(seen).toEqual([{ user: 'ann' }]);
  });

  it('true adds nothing to the context; an object adds its keys', async () => {
    const passTrue = await runCore(
      stages(PreAuthorizeFrom('inputs', () => true)),
      { id: 'x' }
    );
    expect(Object.keys(passTrue.context!).sort()).toEqual([
      'ambient',
      'defer',
      'inputs',
      'ran',
      'response',
    ]);
    const passObject = await runCore(
      stages(
        PreAuthorizeFrom('inputs', (inputs: any) => ({ owner: inputs.id })),
        { execute: (ctx: any) => ({ owner: ctx.owner }) }
      ),
      { id: 'x' }
    );
    expect(passObject.body).toEqual({ owner: 'x' });
  });

  it.each(FALSY)('%s denies with a 403', async (value) => {
    const fragment = PreAuthorizeFrom('ambient', () => value as any);
    expect(await runExpress(stages(fragment))).toEqual(PRE_DENIED);
    expect((await runCore(stages(fragment))).status).toBe(403);
  });

  it('a missing key: the projector gets undefined, and returning it denies', async () => {
    const fragment = PreAuthorizeFrom('principal' as any, (p: any) => p);
    expect(await runExpress(stages(fragment))).toEqual(PRE_DENIED);
  });

  it('a thrown HipForbidden keeps its message; an unknown throw is a bare 500', async () => {
    const forbid = PreAuthorizeFrom('ambient', () => {
      throw new HipForbidden('not yours');
    });
    expect(await runExpress(stages(forbid))).toEqual({
      status: 403,
      body: { error: 'not yours' },
    });
    const crash = PreAuthorizeFrom('ambient', (a: any) => a.user.roles);
    expect(await runExpress(stages(crash))).toEqual(INTERNAL);
  });

  it.each([
    ['a Promise', () => Promise.resolve(true)],
    ['an array', () => []],
    ['a returned Error', () => new HipForbidden('returned')],
    ['a truthy non-boolean (1)', () => 1],
    ['a string', () => 'yes'],
  ])('%s fails closed with a 500', async (_label, projector) => {
    const fragment = PreAuthorizeFrom('ambient', projector as any);
    expect(await runExpress(stages(fragment))).toEqual(INTERNAL);
  });

  it('a denying later preAuthorize still denies', async () => {
    const pipe = HTPipe(
      PreAuthorizeFrom('ambient', () => ({ ok: true })),
      PreAuthorizeFrom('ok' as any, () => false)
    );
    expect(await runExpress(stages(pipe))).toEqual(PRE_DENIED);
  });
});

describe('PreAuthorizeTo / PreAuthorizeFromTo edges', () => {
  it.each(FALSY)('%s denies with a 403 and stores nothing', async (value) => {
    const fragment = PreAuthorizeFromTo(
      'ambient',
      () => value as any,
      'principal'
    );
    expect(await runExpress(stages(fragment))).toEqual(PRE_DENIED);
  });

  it('stores a passing value under the key', async () => {
    const fragment = PreAuthorizeFromTo(
      'ambient',
      (ambient: any) => ambient.user ?? false,
      'principal'
    );
    const out = await runCore(stages(userAmbient, fragment), {
      req: { user: { id: 'u1' } },
    });
    expect(out.context!.principal).toEqual({ id: 'u1' });
  });

  it('a truthy non-object (1, a string) denies with a 403 (the bare stage answers 500)', async () => {
    for (const value of [1, 'yes']) {
      const fragment = PreAuthorizeTo(() => value as any, 'x');
      expect(await runExpress(stages(fragment))).toEqual(PRE_DENIED);
    }
  });

  // Documented on projectedAuthorizationPassed: the value is stored under a
  // key, so an object of any kind passes, an empty array included (unlike a
  // bare preAuthorize, where an array is a 500).
  it('an empty array passes and is stored', async () => {
    const fragment = PreAuthorizeTo(() => [] as string[], 'roles');
    const out = await runCore(stages(fragment));
    expect(out.status).toBe(200);
    expect(out.context!.roles).toEqual([]);
  });

  it('a returned Error or a Promise is a 500', async () => {
    expect(
      await runExpress(stages(PreAuthorizeTo(() => new Error('x') as any, 'e')))
    ).toEqual(INTERNAL);
    expect(
      await runExpress(stages(PreAuthorizeTo((async () => true) as any, 'p')))
    ).toEqual(INTERNAL);
  });
});

describe('FinalAuthorizeFrom', () => {
  const withPost = (post: unknown) =>
    LoadResourcesTo(async () => post as any, 'post');

  it('passes the projector a loaded resource and adds an object result to the context', async () => {
    const fragment = FinalAuthorizeFrom('post', (post: any) =>
      post.author === 'ann' ? { canEdit: true } : false
    );
    const out = await runCore(
      stages(withPost({ author: 'ann' }), fragment, {
        execute: (ctx: any) => ({ canEdit: ctx.canEdit }),
      })
    );
    expect(out).toMatchObject({ status: 200, body: { canEdit: true } });
    expect(
      await runExpress(stages(withPost({ author: 'bob' }), fragment))
    ).toEqual(FINAL_DENIED);
  });

  it.each(FALSY)('%s (sync or resolved) denies with a 403', async (value) => {
    const sync = FinalAuthorizeFrom('post', () => value as any);
    const resolved = FinalAuthorizeFrom('post', async () => value as any);
    expect(await runExpress(stages(withPost({}), sync))).toEqual(FINAL_DENIED);
    expect(await runExpress(stages(withPost({}), resolved))).toEqual(
      FINAL_DENIED
    );
  });

  it('a missing resource: the projector gets undefined, and returning it denies', async () => {
    const fragment = FinalAuthorizeFrom('post', (post: any) => post);
    expect(await runExpress(stages(fragment))).toEqual(FINAL_DENIED);
  });

  it('a rejection with a HipError keeps its status; an unknown rejection is a 500', async () => {
    const notFound = FinalAuthorizeFrom('post', async () => {
      throw new HipNotFound('gone');
    });
    expect(await runExpress(stages(withPost({}), notFound))).toEqual({
      status: 404,
      body: { error: 'gone' },
    });
    const crash = FinalAuthorizeFrom('post', async (post: any) =>
      post.author.name.startsWith('a')
    );
    expect(await runExpress(stages(withPost({}), crash))).toEqual(INTERNAL);
  });

  it.each([
    ['an array', () => []],
    ['a returned Error', () => new Error('x')],
    ['a string', () => 'yes'],
  ])('%s fails closed with a 500', async (_label, projector) => {
    const fragment = FinalAuthorizeFrom('post', projector as any);
    expect(await runExpress(stages(withPost({}), fragment))).toEqual(INTERNAL);
  });

  it('no execute runs after a deny', async () => {
    let executed = false;
    const fragment = FinalAuthorizeFrom('post', () => false);
    await runCore(
      stages(withPost({}), fragment, {
        execute: () => {
          executed = true;
          return {};
        },
      })
    );
    expect(executed).toBe(false);
  });
});

describe('FinalAuthorizeTo / FinalAuthorizeFromTo edges', () => {
  it.each(FALSY)('%s (resolved) denies with a 403', async (value) => {
    const fragment = FinalAuthorizeFromTo(
      'inputs',
      async () => value as any,
      'grant'
    );
    expect(await runExpress(stages(fragment))).toEqual(FINAL_DENIED);
  });

  it('stores the resolved passing value', async () => {
    const fragment = FinalAuthorizeTo(async () => ({ level: 2 }), 'grant');
    const out = await runCore(stages(fragment));
    expect(out.context!.grant).toEqual({ level: 2 });
  });

  it('an unknown rejection is a 500', async () => {
    const fragment = FinalAuthorizeTo(async () => {
      throw new Error('db down');
    }, 'grant');
    expect(await runExpress(stages(fragment))).toEqual(INTERNAL);
  });
});
