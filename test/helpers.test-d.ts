// Types of the lifecycle-stage helpers that test/helpers-*.test.ts run:
// NoopPreAuth / NoopFinalAuth, fromWrappedInstanceMethod and the *From /
// *To / *FromTo forms. A *From helper is called before HTPipe sees it, so
// its projector isn't typed by the stages before it: its type arguments are
// passed (CHANGELOG, Unreleased). Each @ts-expect-error marks code that must not
// compile.
import { describe, expectTypeOf, it } from 'vitest';
import {
  ExecuteFrom,
  ExecuteFromTo,
  ExecuteTo,
  ExtractAmbientFrom,
  ExtractInputsFrom,
  FinalAuthorize,
  FinalAuthorizeFrom,
  fromWrappedInstanceMethod,
  HTPipe,
  LoadResources,
  LoadResourcesFrom,
  LoadResourcesFromTo,
  LoadResourcesTo,
  NoopFinalAuth,
  NoopPreAuth,
  PreAuthorize,
  PreAuthorizeFrom,
  RedactResponseFrom,
  SanitizeInputsFrom,
} from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type User = { id: string; roles: string[] };
type Post = { id: string; author: string; secret: string };

const San = {
  sanitizeInputs: (u: { params: { id?: unknown } }) => ({
    id: String(u.params.id),
  }),
};
const LoadPost = LoadResources(async (c: { inputs: { id: string } }) => ({
  post: { id: c.inputs.id, author: 'u', secret: 's' } as Post,
}));
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('NoopPreAuth / NoopFinalAuth', () => {
  it('are one-stage fragments that pass', () => {
    expectTypeOf(NoopPreAuth()).toEqualTypeOf<{
      preAuthorize: (htCtx: object) => true;
    }>();
    expectTypeOf(NoopFinalAuth()).toEqualTypeOf<{
      finalAuthorize: (htCtx: object) => true;
    }>();
  });

  it('complete a handler together', () => {
    toExpressHandler(HTPipe(San, NoopPreAuth(), NoopFinalAuth(), Ok));
  });

  it('do not stand in for each other', () => {
    // @ts-expect-error no finalAuthorize
    toExpressHandler(HTPipe(San, NoopPreAuth(), Ok));
    // @ts-expect-error no preAuthorize
    toExpressHandler(HTPipe(San, NoopFinalAuth(), Ok));
  });
});

describe('fromWrappedInstanceMethod', () => {
  class Counter {
    add(n: number) {
      return n + 1;
    }
  }
  it('resolves to a function from the method argument to a Promise of its result', () => {
    const wrap = fromWrappedInstanceMethod<number, number, Counter, 'add'>(
      'add'
    );
    expectTypeOf(wrap).parameter(0).toEqualTypeOf<Counter>();
    expectTypeOf(wrap).returns.toEqualTypeOf<
      Promise<(arg: number) => Promise<number>>
    >();
  });

  it('refuses a method the instance does not have, or a wrong argument type', () => {
    // @ts-expect-error Counter has no `sub`
    fromWrappedInstanceMethod<number, number, Counter, 'sub'>('sub');
    // @ts-expect-error add takes a number
    fromWrappedInstanceMethod<string, number, Counter, 'add'>('add');
  });
});

describe('ExtractAmbientFrom / ExtractInputsFrom', () => {
  it('type the projector from the given context and return its result', () => {
    const amb = ExtractAmbientFrom<
      'req',
      { req: { user?: User } },
      { user: User | undefined }
    >('req', (req) => {
      expectTypeOf(req).toEqualTypeOf<{ user?: User }>();
      return { user: req.user };
    });
    expectTypeOf(amb.extractAmbient)
      .parameter(0)
      .toEqualTypeOf<{ req: { user?: User } }>();
    expectTypeOf(amb.extractAmbient).returns.toEqualTypeOf<{
      user: User | undefined;
    }>();
    const ins = ExtractInputsFrom<
      'body',
      { body: { title?: unknown } },
      { title: unknown }
    >('body', (body) => ({ title: body.title }));
    expectTypeOf(ins.extractInputs).returns.toEqualTypeOf<{
      title: unknown;
    }>();
  });

  it('without type arguments, an annotated projector does not compile (documented)', () => {
    // @ts-expect-error the projector's parameter is inferred as unknown
    ExtractAmbientFrom('req', (req: { user?: User }) => ({ user: req.user }));
  });

  it('refuse a key the given context does not have, and a wrongly typed projector', () => {
    // @ts-expect-error 'request' is not a key of the context
    ExtractAmbientFrom<'request', { req: { user?: User } }, {}>(
      'request',
      () => ({})
    );
    ExtractInputsFrom<'body', { body: { n: number } }, { n: string }>(
      'body',
      // @ts-expect-error body.n is a number
      (body) => ({ n: body.n })
    );
  });

  it('refuse a non-object projection', () => {
    // @ts-expect-error extractAmbient's result must be an object
    ExtractAmbientFrom<'req', { req: string }, string>('req', (req) => req);
  });
});

describe('SanitizeInputsFrom', () => {
  it('its projection is ctx.inputs for later stages', () => {
    const san = SanitizeInputsFrom<
      'params',
      { params: { id?: unknown } },
      { id: string }
    >('params', (params) => ({ id: String(params.id) }));
    expectTypeOf(san.sanitizeInputs).returns.toEqualTypeOf<{ id: string }>();
    toExpressHandler(
      HTPipe(
        san,
        PreAuthorize((c: { inputs: { id: string } }) => c.inputs.id !== ''),
        NoopFinalAuth(),
        Ok
      )
    );
  });

  it('a later stage reading an input it does not provide does not compile', () => {
    const san = SanitizeInputsFrom<
      'params',
      { params: { id?: unknown } },
      { id: string }
    >('params', (params) => ({ id: String(params.id) }));
    toExpressHandler(
      // @ts-expect-error nothing provides ctx.inputs.slug
      HTPipe(
        san,
        PreAuthorize((c: { inputs: { slug: string } }) => !!c.inputs.slug),
        NoopFinalAuth(),
        Ok
      )
    );
    toExpressHandler(
      // @ts-expect-error ctx.inputs.id is a string, not a number
      HTPipe(
        san,
        PreAuthorize((c: { inputs: { id: number } }) => c.inputs.id > 0),
        NoopFinalAuth(),
        Ok
      )
    );
  });
});

describe('PreAuthorizeFrom / FinalAuthorizeFrom', () => {
  it('type the projector from the given context', () => {
    const pre = PreAuthorizeFrom<
      'ambient',
      { ambient: { user?: User } },
      boolean
    >('ambient', (ambient) => !!ambient.user);
    expectTypeOf(pre.preAuthorize).returns.toEqualTypeOf<boolean>();
    const fin = FinalAuthorizeFrom<
      'post',
      { post: Post },
      Promise<{ owner: string } | false>
    >('post', async (post) => (post.author ? { owner: post.author } : false));
    expectTypeOf(fin.finalAuthorize).returns.toEqualTypeOf<
      Promise<{ owner: string } | false>
    >();
  });

  it('PreAuthorizeFrom refuses an async projector', () => {
    // @ts-expect-error preAuthorize is synchronous
    PreAuthorizeFrom<'ambient', { ambient: {} }, Promise<boolean>>(
      'ambient',
      async () => true
    );
  });

  it('FinalAuthorizeFrom refuses a string result', () => {
    // @ts-expect-error an authorizer returns a boolean, an object or a falsy denial
    FinalAuthorizeFrom<'post', { post: Post }, string>('post', (p) => p.id);
  });

  it('a FinalAuthorizeFrom reading a key nothing provides does not compile in a pipe', () => {
    const fin = FinalAuthorizeFrom<'post', { post: Post }, boolean>(
      'post',
      (post) => post.author === 'u'
    );
    toExpressHandler(HTPipe(San, NoopPreAuth(), LoadPost, fin, Ok));
    // @ts-expect-error nothing provides ctx.post
    toExpressHandler(HTPipe(San, NoopPreAuth(), fin, Ok));
  });
});

describe('LoadResourcesFrom / LoadResourcesFromTo / LoadResourcesTo', () => {
  it('LoadResourcesFrom returns the projection; LoadResourcesFromTo stores it awaited under the key', () => {
    const from = LoadResourcesFrom<
      'inputs',
      { inputs: { id: string } },
      Promise<{ post: Post }>
    >('inputs', async (inputs) => ({
      post: { id: inputs.id, author: 'u', secret: 's' },
    }));
    expectTypeOf(from.loadResources).returns.toEqualTypeOf<
      Promise<{ post: Post }>
    >();
    const fromTo = LoadResourcesFromTo<
      'inputs',
      'post',
      { inputs: { id: string } },
      Promise<Post>
    >(
      'inputs',
      async (inputs) => ({ id: inputs.id, author: 'u', secret: 's' }),
      'post'
    );
    expectTypeOf(fromTo.loadResources).returns.toEqualTypeOf<
      Promise<{ post: Post }>
    >();
    toExpressHandler(
      HTPipe(
        San,
        NoopPreAuth(),
        fromTo,
        FinalAuthorize((c: { post: Post }) => c.post.author === 'u'),
        Ok
      )
    );
  });

  it('a reader of a key other than the one stored does not compile', () => {
    const fromTo = LoadResourcesFromTo<
      'inputs',
      'post',
      { inputs: { id: string } },
      Post
    >(
      'inputs',
      (inputs) => ({ id: inputs.id, author: 'u', secret: 's' }),
      'post'
    );
    toExpressHandler(
      // @ts-expect-error the loader stores `post`, not `article`
      HTPipe(
        San,
        NoopPreAuth(),
        fromTo,
        FinalAuthorize((c: { article: Post }) => !!c.article),
        Ok
      )
    );
  });

  it('storing under the reserved `defer` does not compile', () => {
    const toDefer = LoadResourcesTo(() => ({}), 'defer');
    // @ts-expect-error `defer` is reserved by the lifecycle
    toExpressHandler(HTPipe(San, NoopPreAuth(), toDefer, NoopFinalAuth(), Ok));
  });

  it('storing under the reserved `inputs` or `ambient` does not compile', () => {
    // Each replacement keeps what later stages read, so the reservation is
    // the only reason these are rejected.
    const toInputs = LoadResourcesTo(() => ({ id: 'x' }), 'inputs');
    // @ts-expect-error `inputs` is reserved by the lifecycle
    toExpressHandler(HTPipe(San, NoopPreAuth(), toInputs, NoopFinalAuth(), Ok));
    const toAmbient = LoadResourcesTo(() => ({}), 'ambient');
    toExpressHandler(
      // @ts-expect-error `ambient` is reserved by the lifecycle
      HTPipe(San, NoopPreAuth(), toAmbient, NoopFinalAuth(), Ok)
    );
  });
});

describe('ExecuteFrom / ExecuteTo / ExecuteFromTo', () => {
  it('type the unsafe response the redactor receives', () => {
    const from = ExecuteFrom<'post', { post: Post }, Post>(
      'post',
      (post) => post
    );
    expectTypeOf(from.execute).returns.toEqualTypeOf<Post>();
    const to = ExecuteTo(async (c: { post: Post }) => c.post.id, 'postId');
    expectTypeOf(to.execute).returns.toEqualTypeOf<
      Promise<{ postId: string }>
    >();
    const fromTo = ExecuteFromTo<'post', 'data', { post: Post }, Promise<Post>>(
      'post',
      async (post) => post,
      'data'
    );
    expectTypeOf(fromTo.execute).returns.toEqualTypeOf<
      Promise<{ data: Post }>
    >();
    toExpressHandler(
      HTPipe(San, NoopPreAuth(), LoadPost, NoopFinalAuth(), to, {
        redactResponse: (u: { postId: string }) => u,
      })
    );
  });

  it('a redactor reading a response key execute does not produce does not compile', () => {
    const to = ExecuteTo(async (c: { post: Post }) => c.post.id, 'postId');
    toExpressHandler(
      // @ts-expect-error execute's response has `postId`, not `id`
      HTPipe(San, NoopPreAuth(), LoadPost, NoopFinalAuth(), to, {
        redactResponse: (u: { id: string }) => u,
      })
    );
  });
});

describe('RedactResponseFrom', () => {
  it('types the projector from the unsafe response', () => {
    const red = RedactResponseFrom<'post', { post: Post }, { id: string }>(
      'post',
      (post) => ({ id: post.id })
    );
    expectTypeOf(red.redactResponse)
      .parameter(0)
      .toEqualTypeOf<{ post: Post }>();
    expectTypeOf(red.redactResponse).returns.toEqualTypeOf<{ id: string }>();
    toExpressHandler(
      HTPipe(
        San,
        NoopPreAuth(),
        LoadPost,
        NoopFinalAuth(),
        {
          execute: (c: { post: Post }) => ({ post: c.post }),
        },
        red
      )
    );
  });

  it('a redactor for a response execute does not produce does not compile', () => {
    const red = RedactResponseFrom<'post', { post: Post }, { id: string }>(
      'post',
      (post) => ({ id: post.id })
    );
    toExpressHandler(
      // @ts-expect-error execute returns { ok: boolean }, not { post: Post }
      HTPipe(
        San,
        NoopPreAuth(),
        NoopFinalAuth(),
        { execute: () => ({ ok: true }) },
        red
      )
    );
  });
});
