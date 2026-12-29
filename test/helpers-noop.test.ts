// NoopPreAuth / NoopFinalAuth (the documented escape hatches: an authorizer
// that always passes) and fromWrappedInstanceMethod.
import { describe, expect, it } from 'vitest';
import {
  fromWrappedInstanceMethod,
  HTPipe,
  NoopFinalAuth,
  NoopPreAuth,
  PreAuthorize,
  FinalAuthorize,
} from '../src/index.js';
import { runCore, runExpress, stages } from './fixtures/helper-harness.js';

describe('NoopPreAuth', () => {
  it('is a fragment with only a preAuthorize stage, which returns true', () => {
    const fragment = NoopPreAuth();
    expect(Object.keys(fragment)).toEqual(['preAuthorize']);
    expect(fragment.preAuthorize({})).toBe(true);
  });

  it('adds nothing to the context and lets the request through', async () => {
    const out = await runCore(
      stages(NoopPreAuth(), {
        execute: (ctx: any) => ({ keys: Object.keys(ctx).sort() }),
      }),
      { id: 'x' }
    );
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ keys: ['ambient', 'defer', 'inputs'] });
  });

  it('does not stop a later preAuthorize that denies', async () => {
    const pipe = HTPipe(
      NoopPreAuth(),
      PreAuthorize(() => false)
    );
    expect(await runCore(stages(pipe))).toMatchObject({ status: 403 });
    expect(await runExpress(stages(pipe))).toEqual({
      status: 403,
      body: { error: 'General pre-authorization lacking for this resource' },
    });
  });

  it('does not override an earlier preAuthorize that denies', async () => {
    const pipe = HTPipe(
      PreAuthorize(() => false),
      NoopPreAuth()
    );
    expect((await runCore(stages(pipe))).status).toBe(403);
  });
});

describe('NoopFinalAuth', () => {
  it('is a fragment with only a finalAuthorize stage, which returns true', () => {
    const fragment = NoopFinalAuth();
    expect(Object.keys(fragment)).toEqual(['finalAuthorize']);
    expect(fragment.finalAuthorize({})).toBe(true);
  });

  it('lets the request through via express', async () => {
    expect(await runExpress(stages(NoopPreAuth(), NoopFinalAuth()))).toEqual({
      status: 200,
      body: { ran: true },
    });
  });

  it('does not stop a later finalAuthorize that denies', async () => {
    const pipe = HTPipe(
      NoopFinalAuth(),
      FinalAuthorize(async () => false)
    );
    expect(await runExpress(stages(pipe))).toEqual({
      status: 403,
      body: { error: 'General authorization lacking for this resource' },
    });
  });
});

describe('fromWrappedInstanceMethod', () => {
  class Counter {
    constructor(private readonly step: number) {}
    add(n: number) {
      return n + this.step;
    }
    async addLater(n: number) {
      return n + this.step;
    }
    fail(_n: number): number {
      throw new Error('boom');
    }
  }

  it('resolves to a function that calls the method with its instance as `this`', async () => {
    const wrap = fromWrappedInstanceMethod<number, number, Counter, 'add'>(
      'add'
    );
    const add = await wrap(new Counter(2));
    await expect(add(3)).resolves.toBe(5);
  });

  it('flattens a method that returns a Promise', async () => {
    const wrap = fromWrappedInstanceMethod<
      number,
      Promise<number>,
      Counter,
      'addLater'
    >('addLater');
    const add = await wrap(new Counter(10));
    await expect(add(1)).resolves.toBe(11);
  });

  // BUG: a method that throws synchronously makes the wrapped function throw instead of returning a rejected Promise.
  it.fails('turns a synchronous throw into a rejected Promise', async () => {
    const wrap = fromWrappedInstanceMethod<number, number, Counter, 'fail'>(
      'fail'
    );
    const fail = await wrap(new Counter(0));
    let returned: unknown;
    expect(() => {
      returned = fail(1);
    }).not.toThrow();
    await expect(returned).rejects.toThrow('boom');
  });
});
