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
    // (keeping the omit-style redactor compiles, and passes the token on:
    // see 'a redactor kept across a new execute' below)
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
    // (adding the execute alone compiles, and the omit-style redactor
    // passes the token on: see below)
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

// What a redactor does with keys a new execute adds. The types check that
// the new result is one the redactor can take, not which keys it sends:
// an allowlist redactor and an omit-style one take the same parameter
// type. So an omit-style redactor sends whatever else the new execute
// returns, and an allowlist one sends only what it names. The docs say to write redactors
// as allowlists for this reason.
describe('a redactor kept across a new execute sends what it is written to send', () => {
  const San = {
    sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  };
  const getUser = () => ({ id: 'u1', name: 'Ann', passwordHash: 'h' });
  const resetUser = () => ({
    id: 'u1',
    name: 'Ann',
    passwordHash: 'h',
    resetToken: 't',
  });
  const omitPipe = () =>
    HTPipeWithInfer(San, {
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: getUser,
      redactResponse: (u) => {
        const { passwordHash: _p, ...safe } = u;
        return safe;
      },
    });
  const pickPipe = () =>
    HTPipeWithInfer(San, {
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: getUser,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
  it('an omit-style redactor sends a key the replaced execute adds', async () => {
    const { execute: _e, ...rest } = omitPipe();
    const handler = toExpressHandler(
      HTPipeWithInfer(rest, { execute: resetUser })
    );
    expect((await run(handler)).body).toEqual({
      id: 'u1',
      name: 'Ann',
      resetToken: 't',
    });
  });
  it('an allowlist redactor sends only the keys it names', async () => {
    const { execute: _e, ...rest } = pickPipe();
    const handler = toExpressHandler(
      HTPipeWithInfer(rest, { execute: resetUser })
    );
    expect((await run(handler)).body).toEqual({ id: 'u1', name: 'Ann' });
  });
  it('the same holds for an execute added after the redactor', async () => {
    const omit = toExpressHandler(
      HTPipeWithInfer(omitPipe(), { execute: resetUser })
    );
    expect((await run(omit)).body).toEqual({
      id: 'u1',
      name: 'Ann',
      resetToken: 't',
    });
    const pick = toExpressHandler(
      HTPipeWithInfer(pickPipe(), { execute: resetUser })
    );
    expect((await run(pick)).body).toEqual({ id: 'u1', name: 'Ann' });
  });
  it('and for a redactor written in a pipe before any execute', async () => {
    type Row = { id: string; name: string; passwordHash: string };
    const Base = HTPipeWithInfer(San, {
      preAuthorize: () => true,
      finalAuthorize: () => true,
    });
    const omitRed = HTPipeWithInfer(Base, {
      redactResponse: (u: Row) => {
        const { passwordHash: _p, ...safe } = u;
        return safe;
      },
    });
    const pickRed = HTPipeWithInfer(Base, {
      redactResponse: (u: Row) => ({ id: u.id, name: u.name }),
    });
    const omit = toExpressHandler(
      HTPipeWithInfer(omitRed, { execute: resetUser })
    );
    expect((await run(omit)).body).toEqual({
      id: 'u1',
      name: 'Ann',
      resetToken: 't',
    });
    const pick = toExpressHandler(
      HTPipeWithInfer(pickRed, { execute: resetUser })
    );
    expect((await run(pick)).body).toEqual({ id: 'u1', name: 'Ann' });
  });
});
