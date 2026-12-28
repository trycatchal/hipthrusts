// Replacing a stage of a pipe (what 1.4.0's `{ ...pipe, execute }` did):
// leave the stage out by destructuring, then add the new one with
// HTPipeWithInfer. Only the new stage runs. (HTPipeWithInfer(pipe, { … })
// ADDS a stage: the pipe's own execute runs too, and a second authorizer
// must pass as well as the pipe's, which this file shows for contrast.)
import { describe, expect, it, vi } from 'vitest';
import { HTPipeWithInfer } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

function fakeRes(): any {
  return {
    statusCode: 200,
    body: undefined as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(b: any) {
      this.body = b;
      return this;
    },
    setHeader() {},
  };
}
const req = (id: string): any => ({
  params: { id },
  query: {},
  body: {},
  headers: {},
});
async function run(handler: ReturnType<typeof toExpressHandler>, id = 'a') {
  const res = fakeRes();
  await handler(req(id), res, () => {});
  return res;
}

function makePipe() {
  const oldExecute = vi.fn(() => ({ who: 'old' }));
  const pipe = HTPipeWithInfer(
    {
      sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
    },
    {
      preAuthorize: () => true,
      finalAuthorize: (c) => c.inputs.id === 'a',
      execute: oldExecute,
      redactResponse: (u) => ({ who: u.who }),
    }
  );
  return { pipe, oldExecute };
}

describe('replacing a stage of a pipe', () => {
  it('runs only the new execute', async () => {
    const { pipe, oldExecute } = makePipe();
    const { execute: _old, ...rest } = pipe;
    const newExecute = vi.fn(() => ({ who: 'new' }));
    const res = await run(
      toExpressHandler(HTPipeWithInfer(rest, { execute: newExecute }))
    );
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ who: 'new' });
    expect(newExecute).toHaveBeenCalledTimes(1);
    expect(oldExecute).not.toHaveBeenCalled();
  });
  it('runs only the new authorizer, so a looser one passes', async () => {
    const { pipe } = makePipe();
    const { finalAuthorize: _old, ...rest } = pipe;
    const handler = toExpressHandler(
      HTPipeWithInfer(rest, { finalAuthorize: (c) => c.inputs.id !== '' })
    );
    expect((await run(handler, 'b')).statusCode).toBe(200);
  });
  it('(for contrast: an HTPipeWithInfer argument adds a stage)', async () => {
    const { pipe, oldExecute } = makePipe();
    const res = await run(
      toExpressHandler(
        HTPipeWithInfer(pipe, { execute: () => ({ who: 'new' }) })
      )
    );
    expect(res.body).toEqual({ who: 'new' });
    expect(oldExecute).toHaveBeenCalledTimes(1);
    const added = toExpressHandler(
      HTPipeWithInfer(pipe, { finalAuthorize: (c) => c.inputs.id !== '' })
    );
    expect((await run(added, 'b')).statusCode).toBe(403);
  });
  it('with an omit-style redactor and a wider execute: replaced together, the new key is not sent', async () => {
    // (keeping the redactor is a compile error now, as it would pass on
    // the token: see call-sentences, keptRedactorWider)
    const pipe = HTPipeWithInfer(
      {
        sanitizeInputs: (u: { params: { id: string } }) => ({
          id: u.params.id,
        }),
      },
      {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => ({ pub: 'a', secret: 's' }),
        redactResponse: (u) => {
          const { secret: _s, ...rest } = u;
          return rest;
        },
      }
    );
    const { execute: _e, redactResponse: _r, ...rest } = pipe;
    const handler = toExpressHandler(
      HTPipeWithInfer(rest, {
        execute: () => ({ pub: 'a', secret: 's', token: 't' }),
        redactResponse: (u) => {
          const { secret: _s, token: _t, ...r } = u;
          return r;
        },
      })
    );
    expect((await run(handler)).body).toEqual({ pub: 'a' });
  });
  it('with an omit-style redactor and an execute added after it: with the redactor added again after it, the new key is not sent', async () => {
    // (adding the execute alone is a compile error now, as the redactor
    // would pass on the token: see call-sentences, addedExec)
    const pipe = HTPipeWithInfer(
      {
        sanitizeInputs: (u: { params: { id: string } }) => ({
          id: u.params.id,
        }),
      },
      {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => ({ pub: 'a', secret: 's' }),
        redactResponse: (u) => {
          const { secret: _s, ...rest } = u;
          return rest;
        },
      }
    );
    const { redactResponse: _r, ...rest } = pipe;
    const handler = toExpressHandler(
      HTPipeWithInfer(rest, {
        execute: () => ({ pub: 'a', secret: 's', token: 't' }),
        redactResponse: (u) => ({ pub: u.pub }),
      })
    );
    expect((await run(handler)).body).toEqual({ pub: 'a' });
  });
});
