// ExecuteFrom / ExecuteTo / ExecuteFromTo and RedactResponseFrom (and the
// edges of RedactResponseTo / FromTo): the response they produce, that only
// what the redactor returns is sent, and that a failure is a bare 500 with
// nothing of the error's message in the body.
import { describe, expect, it } from 'vitest';
import {
  ExecuteFrom,
  ExecuteFromTo,
  ExecuteTo,
  HipConflict,
  HTPipe,
  LoadResourcesTo,
  RedactResponseFrom,
  RedactResponseFromTo,
  RedactResponseTo,
} from '../src/index.js';
import { runCore, runExpress, stages } from './fixtures/helper-harness.js';

const INTERNAL = { status: 500, body: { error: 'Internal server error' } };
const withPost = LoadResourcesTo(
  async () => ({ id: 'p1', title: 'T', secret: 's' }),
  'post'
);

describe('ExecuteFrom', () => {
  it('makes the projection of one context key the unsafe response', async () => {
    const fragment = ExecuteFrom('post', (post: any) => ({
      id: post.id,
      title: post.title,
    }));
    expect(await runExpress(stages(withPost, fragment))).toEqual({
      status: 200,
      body: { id: 'p1', title: 'T' },
    });
  });

  it('awaits an async projector', async () => {
    const fragment = ExecuteFrom('post', async (post: any) => ({
      id: post.id,
    }));
    expect((await runCore(stages(withPost, fragment))).body).toEqual({
      id: 'p1',
    });
  });

  it('a missing key: the projector gets undefined (a throw on it is a bare 500)', async () => {
    const seen: unknown[] = [];
    await runCore(
      stages(
        ExecuteFrom('post', (post: unknown) => {
          seen.push(post);
          return {};
        })
      )
    );
    expect(seen).toEqual([undefined]);
    const crash = ExecuteFrom('post', (post: any) => ({ id: post.id }));
    expect(await runExpress(stages(crash))).toEqual(INTERNAL);
  });

  it('a HipError keeps its status and message; another error’s message stays out of the body', async () => {
    const conflict = ExecuteFrom('post', async () => {
      throw new HipConflict('already published');
    });
    expect(await runExpress(stages(withPost, conflict))).toEqual({
      status: 409,
      body: { error: 'already published' },
    });
    const leak = ExecuteFrom('post', async () => {
      throw new Error('duplicate key users.email: a@b.c');
    });
    const out = await runExpress(stages(withPost, leak));
    expect(out).toEqual(INTERNAL);
    expect(JSON.stringify(out.body)).not.toContain('a@b.c');
  });
});

describe('ExecuteTo / ExecuteFromTo', () => {
  it('ExecuteTo wraps the awaited result under the key', async () => {
    const fragment = ExecuteTo(async (ctx: any) => ctx.post.title, 'title');
    const out = await runCore(stages(withPost, fragment));
    expect(out.body).toEqual({ title: 'T' });
    expect(out.context!.title).toBe('T');
  });

  it('ExecuteFromTo wraps the projection of one key under another', async () => {
    const fragment = ExecuteFromTo('post', (post: any) => post.id, 'postId');
    expect(await runExpress(stages(withPost, fragment))).toEqual({
      status: 200,
      body: { postId: 'p1' },
    });
  });

  it('a rejected projection is a bare 500', async () => {
    const fragment = ExecuteFromTo(
      'post',
      () => Promise.reject(new Error('timeout talking to 10.0.0.5')),
      'x'
    );
    expect(await runExpress(stages(withPost, fragment))).toEqual(INTERNAL);
    const to = ExecuteTo(() => Promise.reject(new Error('x')), 'x');
    expect(await runExpress(stages(to))).toEqual(INTERNAL);
  });

  it('the redactor still decides what is sent', async () => {
    const fragment = ExecuteFromTo('post', (post: any) => post, 'post');
    const out = await runExpress(
      stages(withPost, fragment, {
        redactResponse: (unsafe: any) => ({ post: { id: unsafe.post.id } }),
      })
    );
    expect(out).toEqual({ status: 200, body: { post: { id: 'p1' } } });
  });
});

describe('RedactResponseFrom', () => {
  const execPost = { execute: (ctx: any) => ({ post: ctx.post, extra: 1 }) };

  it('reads the key off the UNSAFE RESPONSE (not the context) and sends only its projection', async () => {
    const seen: unknown[] = [];
    const fragment = RedactResponseFrom('post', (post: any) => {
      seen.push(post);
      return { id: post.id, title: post.title };
    });
    const out = await runExpress(stages(withPost, execPost, fragment));
    expect(out).toEqual({ status: 200, body: { id: 'p1', title: 'T' } });
    expect(seen).toEqual([{ id: 'p1', title: 'T', secret: 's' }]);
  });

  it('a key missing from the response hands the projector undefined, even when the context has it', async () => {
    const seen: unknown[] = [];
    const fragment = RedactResponseFrom('post', (post: unknown) => {
      seen.push(post);
      return { ok: true };
    });
    await runCore(stages(withPost, fragment));
    expect(seen).toEqual([undefined]);
  });

  it('a projector that throws is a bare 500, with no field of the response in the body', async () => {
    const fragment = RedactResponseFrom('post', (post: any) => {
      throw new Error(`cannot redact ${post.secret}`);
    });
    const out = await runExpress(stages(withPost, execPost, fragment));
    expect(out).toEqual(INTERNAL);
    expect(JSON.stringify(out.body)).not.toContain('"s"');
  });

  it('a projector returning a Promise is a 500 (never sent as `{}`)', async () => {
    const fragment = RedactResponseFrom(
      'post',
      (async (post: any) => post) as any
    );
    expect(await runExpress(stages(withPost, execPost, fragment))).toEqual(
      INTERNAL
    );
  });

  it('composes: a later redactor gets the earlier one’s output', async () => {
    const pipe = HTPipe(
      RedactResponseFrom('post', (post: any) => ({
        id: post.id,
        t: post.title,
      })),
      RedactResponseFrom('id' as any, (id: any) => ({ id }))
    );
    expect(await runExpress(stages(withPost, execPost, pipe))).toEqual({
      status: 200,
      body: { id: 'p1' },
    });
  });
});

describe('RedactResponseTo / RedactResponseFromTo edges', () => {
  it('wraps only the projection; the rest of the response is not sent', async () => {
    const execPost = { execute: (ctx: any) => ({ post: ctx.post, extra: 1 }) };
    const fromTo = RedactResponseFromTo(
      'post',
      (post: any) => ({ id: post.id }),
      'data'
    );
    expect(await runExpress(stages(withPost, execPost, fromTo))).toEqual({
      status: 200,
      body: { data: { id: 'p1' } },
    });
    const to = RedactResponseTo((unsafe: any) => unsafe.post.title, 'title');
    expect(await runExpress(stages(withPost, execPost, to))).toEqual({
      status: 200,
      body: { title: 'T' },
    });
  });

  it('a stored Promise is a 500', async () => {
    const to = RedactResponseTo((async () => ({})) as any, 'data');
    expect(await runExpress(stages(to))).toEqual(INTERNAL);
  });
});
