// SanitizeInputsFrom, and the edges of SanitizeInputsTo / SanitizeInputsFromTo:
// only what the projector returns reaches ctx.inputs, a throw is a 422 whose
// body says nothing about the input, and the projector sees the raw slice
// as sent (missing, null, the wrong type, operator objects, prototype keys).
import { describe, expect, it } from 'vitest';
import {
  HipBadInputs,
  HTPipe,
  SanitizeInputsFrom,
  SanitizeInputsFromTo,
  SanitizeInputsSlices,
  SanitizeInputsTo,
} from '../src/index.js';
import { runCore, runExpress, stages } from './fixtures/helper-harness.js';

const echoInputs = { execute: (ctx: any) => ({ inputs: ctx.inputs }) };

// A strict id reader, as an app would write one: a string or a 422.
const idFromBody = (body: any) => {
  if (body === null || typeof body !== 'object') {
    throw new HipBadInputs('body must be an object');
  }
  if (typeof body.id !== 'string') {
    throw new HipBadInputs('id must be a string');
  }
  return { id: body.id };
};

describe('SanitizeInputsFrom', () => {
  it('makes the projection of one inputs key the safe inputs', async () => {
    const fragment = SanitizeInputsFrom('body', idFromBody);
    const out = await runCore(stages(fragment, echoInputs), {
      body: { id: 'p1', isAdmin: true },
      query: { debug: '1' },
    });
    expect(out.status).toBe(200);
    expect(out.context!.inputs).toEqual({ id: 'p1' });
    expect(out.body).toEqual({ inputs: { id: 'p1' } });
  });

  it('via express, nothing but its projection reaches ctx.inputs', async () => {
    const fragment = SanitizeInputsFrom('body', idFromBody);
    expect(
      await runExpress(stages(fragment, echoInputs), {
        body: { id: 'p1', role: 'admin' },
        query: { role: 'admin' },
        headers: { authorization: 'Bearer t' },
      })
    ).toEqual({ status: 200, body: { inputs: { id: 'p1' } } });
  });

  it.each([
    ['a missing body', undefined],
    ['a null body', null],
    ['a string body', 'p1'],
    ['an operator object id', { id: { $ne: null } }],
    ['a $where id', { id: { $where: 'sleep(1)' } }],
    ['an array id', { id: ['p1'] }],
    ['a numeric id', { id: 1 }],
  ])('%s is a 422 when the projector checks the type', async (_label, body) => {
    const fragment = SanitizeInputsFrom('body', idFromBody);
    const out = await runExpress(stages(fragment), { body });
    expect(out.status).toBe(422);
  });

  it('an unknown error thrown by the projector is a 422 with a generic message', async () => {
    const fragment = SanitizeInputsFrom('body', (body: any) => ({
      id: body.nested.id,
    }));
    const out = await runExpress(stages(fragment), { body: {} });
    expect(out).toEqual({
      status: 422,
      body: { error: 'User input sanitization failure' },
    });
    expect(JSON.stringify(out.body)).not.toContain('nested');
  });

  it('a prototype key in a JSON body neither reaches ctx.inputs nor pollutes', async () => {
    const body = JSON.parse('{"id":"p1","__proto__":{"isAdmin":true}}');
    const fragment = SanitizeInputsFrom('body', idFromBody);
    const out = await runCore(stages(fragment, echoInputs), { body });
    expect(out.context!.inputs).toEqual({ id: 'p1' });
    expect(Object.keys(out.context!.inputs)).toEqual(['id']);
    expect((out.context!.inputs as any).isAdmin).toBeUndefined();
    expect(({} as any).isAdmin).toBeUndefined();
  });

  it('reading `constructor` hands the projector the inherited Object constructor', async () => {
    const seen: unknown[] = [];
    const fragment = SanitizeInputsFrom('constructor', (v: unknown) => {
      seen.push(v);
      return {};
    });
    await runCore(stages(fragment), {});
    expect(seen).toEqual([Object]);
  });

  it('a projector returning a Promise is a 500, not a pass', async () => {
    const fragment = SanitizeInputsFrom('body', (async () => ({})) as any);
    expect(await runExpress(stages(fragment))).toEqual({
      status: 500,
      body: { error: 'Internal server error' },
    });
  });

  it('chains after a slice sanitizer, reading its safe output (not the raw remainder)', async () => {
    const pipe = HTPipe(
      SanitizeInputsSlices({ body: (b: any) => ({ id: String(b.id) }) }),
      SanitizeInputsFrom('body', (body: any) => ({ id: body.id }))
    );
    const out = await runExpress(stages(pipe, echoInputs), {
      body: { id: 'p1', extra: 'x' },
      query: { leak: 'q' },
    });
    expect(out).toEqual({ status: 200, body: { inputs: { id: 'p1' } } });
  });
});

describe('SanitizeInputsTo / SanitizeInputsFromTo edges', () => {
  it('SanitizeInputsTo stores the whole projection under one key', async () => {
    const fragment = SanitizeInputsTo(
      (inputs: any) => idFromBody(inputs.body),
      'post'
    );
    const out = await runExpress(stages(fragment, echoInputs), {
      body: { id: 'p1', extra: 'x' },
    });
    expect(out).toEqual({
      status: 200,
      body: { inputs: { post: { id: 'p1' } } },
    });
  });

  it('SanitizeInputsFromTo stores the projection of one key under another', async () => {
    const fragment = SanitizeInputsFromTo('body', idFromBody, 'post');
    const out = await runCore(stages(fragment, echoInputs), {
      body: { id: 'p1' },
      query: { x: 1 },
    });
    expect(out.context!.inputs).toEqual({ post: { id: 'p1' } });
  });

  it('SanitizeInputsFromTo rejects an operator object the projector rejects', async () => {
    const fragment = SanitizeInputsFromTo('body', idFromBody, 'post');
    expect(
      (await runExpress(stages(fragment), { body: { id: { $gt: '' } } })).status
    ).toBe(422);
  });

  it('a stored Promise is a 500', async () => {
    const fragment = SanitizeInputsFromTo(
      'body',
      (async () => ({})) as any,
      'post'
    );
    expect((await runCore(stages(fragment), { body: {} })).status).toBe(500);
  });
});
