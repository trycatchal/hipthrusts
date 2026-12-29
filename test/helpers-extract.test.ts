// ExtractAmbientFrom / ExtractInputsFrom, and the edges of their To / FromTo
// forms: the context each produces, a thrown error's status, and the
// inputs a projector can be handed (a missing key, null, the wrong type,
// prototype keys).
import { describe, expect, it } from 'vitest';
import {
  ExtractAmbientFrom,
  ExtractAmbientFromTo,
  ExtractAmbientTo,
  ExtractInputsFrom,
  ExtractInputsFromTo,
  HipUnauthorized,
  HTPipe,
} from '../src/index.js';
import { runCore, runExpress, stages } from './fixtures/helper-harness.js';

const echoAmbient = { execute: (ctx: any) => ({ ambient: ctx.ambient }) };
const echoInputs = { execute: (ctx: any) => ({ inputs: ctx.inputs }) };

describe('ExtractAmbientFrom', () => {
  it('passes the projector the value under the key, and makes its result the ambient', async () => {
    const seen: unknown[] = [];
    const fragment = ExtractAmbientFrom<
      'req',
      { req: { user?: string } },
      { user: string | undefined }
    >('req', (req) => {
      seen.push(req);
      return { user: req.user };
    });
    const out = await runCore(stages(fragment, echoAmbient), {
      req: { user: 'ann', secret: 's' },
    });
    expect(seen).toEqual([{ user: 'ann', secret: 's' }]);
    expect(out).toMatchObject({
      status: 200,
      body: { ambient: { user: 'ann' } },
    });
    expect(out.context!.ambient).toEqual({ user: 'ann' });
  });

  it('reads `req` off the express raw { req, res }', async () => {
    const fragment = ExtractAmbientFrom('req', (req: any) => ({
      requestId: req.headers['x-request-id'],
    }));
    expect(
      await runExpress(stages(fragment, echoAmbient), {
        headers: { 'x-request-id': 'r-1' },
      })
    ).toEqual({ status: 200, body: { ambient: { requestId: 'r-1' } } });
  });

  it('hands the projector undefined for a missing key (and null for null)', async () => {
    const seen: unknown[] = [];
    const fragment = ExtractAmbientFrom('req', (req: unknown) => {
      seen.push(req);
      return {};
    });
    await runCore(stages(fragment), {});
    await runCore(stages(fragment), { req: null });
    expect(seen).toEqual([undefined, null]);
  });

  it('a projector that throws on a missing key is a 500 with no detail', async () => {
    const fragment = ExtractAmbientFrom('req', (req: any) => ({
      user: req.user,
    }));
    const out = await runCore(stages(fragment), {});
    expect(out.status).toBe(500);
    expect(out.body).toEqual({ error: 'Internal server error' });
    const missing = ExtractAmbientFrom('nope', (v: any) => ({ user: v.user }));
    expect(await runExpress(stages(missing))).toEqual({
      status: 500,
      body: { error: 'Internal server error' },
    });
  });

  it('a thrown HipError keeps its status (401)', async () => {
    const fragment = ExtractAmbientFrom('req', () => {
      throw new HipUnauthorized('sign in');
    });
    expect(await runExpress(stages(fragment))).toEqual({
      status: 401,
      body: { error: 'sign in' },
    });
  });

  it('a projector returning a Promise is a 500', async () => {
    const fragment = ExtractAmbientFrom('req', (async () => ({})) as any);
    expect((await runCore(stages(fragment), { req: {} })).status).toBe(500);
  });

  it('reads an inherited key when given one (`__proto__` gives Object.prototype)', async () => {
    const seen: unknown[] = [];
    const fragment = ExtractAmbientFrom('__proto__' as string, (v: unknown) => {
      seen.push(v);
      return {};
    });
    await runCore(stages(fragment), {});
    expect(seen).toEqual([Object.prototype]);
  });

  it('composes with a later extractAmbient, which sees the raw request plus its keys', async () => {
    const pipe = HTPipe(
      ExtractAmbientFrom('req', (req: any) => ({ user: req.user })),
      ExtractAmbientTo((raw: any) => raw.user.toUpperCase(), 'shout')
    );
    const out = await runCore(stages(pipe, echoAmbient), {
      req: { user: 'ann' },
    });
    expect(out.body).toEqual({ ambient: { user: 'ann', shout: 'ANN' } });
  });
});

describe('ExtractAmbientFromTo / ExtractAmbientTo edges', () => {
  it('stores even a null or undefined projection under the key', async () => {
    const fromTo = ExtractAmbientFromTo(
      'req',
      (req: any) => req ?? null,
      'principal'
    );
    const out = await runCore(stages(fromTo, echoAmbient), {});
    expect(out.context!.ambient).toEqual({ principal: null });
    expect(Object.keys(out.context!.ambient)).toEqual(['principal']);
  });

  it('a `__proto__` key is stored as an own key and does not change the prototype', async () => {
    const fragment = ExtractAmbientTo(() => ({ isAdmin: true }), '__proto__');
    const out = await runCore(stages(fragment), {});
    const ambient = out.context!.ambient;
    expect(Object.getPrototypeOf(ambient)).toBe(Object.prototype);
    expect(Object.keys(ambient)).toEqual(['__proto__']);
    expect(ambient.isAdmin).toBeUndefined();
  });
});

describe('ExtractInputsFrom', () => {
  it('makes the projection of one key the unsafe inputs', async () => {
    const fragment = ExtractInputsFrom('body', (body: any) => ({
      title: body.title,
    }));
    const out = await runCore(stages(fragment, echoInputs), {
      body: { title: 't', extra: 'x' },
      query: { q: 1 },
    });
    expect(out.body).toEqual({ inputs: { title: 't' } });
  });

  it('can read the ambient the lifecycle passes alongside the raw request', async () => {
    const pipe = HTPipe(
      ExtractAmbientFrom('req', (req: any) => ({ tenant: req.tenant })),
      ExtractInputsFrom('ambient', (ambient: any) => ({
        tenant: ambient.tenant,
      }))
    );
    const out = await runCore(stages(pipe, echoInputs), {
      req: { tenant: 't1' },
    });
    expect(out.body).toEqual({ inputs: { tenant: 't1' } });
  });

  it('via express, its keys are added to the canonical { params, query, body, headers }', async () => {
    const fragment = ExtractInputsFrom('body', (body: any) => ({
      title: body.title,
    }));
    const out = await runExpress(stages(fragment, echoInputs), {
      body: { title: 't' },
      params: { id: '1' },
    });
    expect(out.status).toBe(200);
    expect((out.body as any).inputs).toMatchObject({
      title: 't',
      params: { id: '1' },
      body: { title: 't' },
    });
  });

  it('via express, a projection that is not an object (the body itself, a string) is a 422', async () => {
    const fragment = ExtractInputsFrom('body', (body: any) => body);
    expect(await runExpress(stages(fragment), { body: 'raw' })).toEqual({
      status: 422,
      body: { error: 'User input sanitization failure' },
    });
    expect(await runExpress(stages(fragment), { body: ['a'] })).toEqual({
      status: 422,
      body: { error: 'User input sanitization failure' },
    });
  });

  it('a projector that throws (an unknown error) is a 422', async () => {
    const fragment = ExtractInputsFrom('body', (body: any) => ({
      n: body.nested.value,
    }));
    expect(await runExpress(stages(fragment), { body: {} })).toEqual({
      status: 422,
      body: { error: 'User input sanitization failure' },
    });
    expect((await runCore(stages(fragment), { body: null })).status).toBe(422);
  });

  it('passes operator objects through unchanged: sanitizeInputs is what rejects them', async () => {
    const fragment = ExtractInputsFrom('query', (query: any) => ({
      id: query.id,
    }));
    const out = await runCore(stages(fragment, echoInputs), {
      query: { id: { $ne: null } },
    });
    expect(out.body).toEqual({ inputs: { id: { $ne: null } } });
    const strict = stages(fragment, echoInputs, {
      sanitizeInputs: (unsafe: { id: unknown }) => {
        if (typeof unsafe.id !== 'string') {
          throw new Error('id must be a string');
        }
        return { id: unsafe.id };
      },
    });
    expect(
      (await runCore(strict, { query: { id: { $ne: null } } })).status
    ).toBe(422);
  });
});

describe('ExtractInputsFromTo edges', () => {
  it('stores the projection under one key, dropping everything else', async () => {
    const fragment = ExtractInputsFromTo(
      'body',
      (body: any) => ({ title: body.title }),
      'post'
    );
    const out = await runCore(stages(fragment, echoInputs), {
      body: { title: 't', isAdmin: true },
    });
    expect(out.body).toEqual({ inputs: { post: { title: 't' } } });
  });
});
