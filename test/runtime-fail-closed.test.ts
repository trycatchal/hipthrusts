// Run-time checks for what the types already refuse (or can't see), for
// plain-JS callers, casts and values whose type hides what they are:
// - HTPipe, HTPipeWithInfer, finishPipe and every adapter throw a
//   TypeError for an argument that isn't a fragment: null or undefined, a
//   key that is neither a stage nor responseMeta, a stage that isn't a
//   function (undefined is no stage, as the types take it), a
//   responseMeta that is neither an object nor a function;
// - an authorization stage passes only with true or a plain object, and
//   denies with a falsy value; anything else is a 500: a truthy string or
//   number (which denied), a function, a class instance or a Date (which
//   passed, with their keys spread into the context);
// - a stage result the lifecycle spreads (a loader's, a chained
//   extractor's, the handler extractInputs an adapter composes with its
//   baseline) must be a plain object or falsy, else a 500 naming the stage:
//   spreading a class instance keeps only its own keys, not its getters.
// execute's result is the response, and isn't checked.
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  executeHipthrustable,
  finishPipe,
  HipInternal,
  HTPipe,
  HTPipeWithInfer,
  withDefaultImplementations,
} from '../src/index.js';
import { toExpressHandler } from '../src/express.js';
import { toFastifyHandler } from '../src/fastify.js';
import { toHonoHandler } from '../src/hono.js';
import { toNextHandler } from '../src/next.js';
import { toTrpcProcedure } from '../src/trpc.js';

const Full = {
  sanitizeInputs: () => ({ id: 'x' }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: unknown) => u,
};
const loose = (x: unknown): any => x;
// (each call below is refused by the types; the casts run it as written)
const pipeOf = loose(HTPipe);
const inferOf = loose(HTPipeWithInfer);

// GET path on a real express server.
async function get(app: express.Express, path: string) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runCore(handler: unknown, raw: unknown = {}) {
  try {
    return {
      ok: await executeHipthrustable(
        withDefaultImplementations(handler as any),
        raw
      ),
    };
  } catch (error) {
    return { error };
  }
}
async function internalReason(handler: unknown) {
  const { error } = await runCore(handler);
  expect(error).toBeInstanceOf(HipInternal);
  return ((error as HipInternal).detail as { reason: string }).reason;
}

class Session {
  constructor(public userId: string) {}
  get role() {
    return 'admin';
  }
}

describe('HTPipe and HTPipeWithInfer check each argument at run time', () => {
  it('throw for a null or undefined argument, naming it', () => {
    expect(() => pipeOf(Full, undefined)).toThrow(
      new TypeError(
        "hipthrusts: HTPipe's argument 2 is undefined, not a fragment (an object of stages); hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes"
      )
    );
    expect(() => inferOf(null, Full)).toThrow(
      "hipthrusts: HTPipeWithInfer's argument 1 is null, not a fragment"
    );
    // (it used to drop a falsy fragment's absence silently in some
    // positions, and throw a bare TypeError in others)
    expect(() => pipeOf(Full, Full, undefined)).toThrow(
      "HTPipe's argument 3 is undefined"
    );
  });

  it('throw for a key that is neither a stage nor responseMeta', () => {
    expect(() =>
      pipeOf(Full, { finalAuthorise: () => false, responseMeta: {} })
    ).toThrow(
      'hipthrusts: HTPipe\'s argument 2 has the key "finalAuthorise", which is not a stage or responseMeta, so it would be ignored; check its spelling'
    );
    expect(() => inferOf(Full, { note: 'x' })).toThrow(
      'HTPipeWithInfer\'s argument 2 has the key "note"'
    );
  });

  it('throw for a stage that is not a function', () => {
    expect(() => pipeOf(Full, { preAuthorize: null })).toThrow(
      new TypeError(
        "hipthrusts: HTPipe's argument 2's preAuthorize is null, not a function; a stage is a function (leave the key out, or set it to undefined, for no preAuthorize stage)"
      )
    );
    expect(() => pipeOf({ ...Full, finalAuthorize: true })).toThrow(
      "HTPipe's argument 1's finalAuthorize is a boolean, not a function"
    );
    expect(() => pipeOf(Full, { etag: 'v1' })).toThrow(
      "HTPipe's argument 2's etag is a string, not a function"
    );
    expect(() => pipeOf(Full, { execute: { run: () => 1 } })).toThrow(
      "HTPipe's argument 2's execute is a plain object, not a function"
    );
  });

  it('throw for a responseMeta that is neither an object nor a function', () => {
    expect(() => pipeOf(Full, { responseMeta: 201 })).toThrow(
      "hipthrusts: HTPipe's argument 2's responseMeta is a number; responseMeta is an object ({ status, headers }) or a function of the final context that returns one"
    );
    expect(() => pipeOf(Full, { responseMeta: null })).toThrow(
      'responseMeta is null; responseMeta is an object'
    );
  });

  it('accept fragments, stages set to undefined, and both responseMeta forms', async () => {
    const pipe = HTPipe(
      Full,
      // (undefined is no stage, as the types take it: Full's stays)
      { preAuthorize: undefined },
      { responseMeta: { status: 201 } },
      { responseMeta: () => ({ status: 202 }), etag: () => 'v' }
    );
    expect(typeof pipe.preAuthorize).toBe('function');
    expect((await runCore(pipe)).ok?.response).toEqual({ ok: true });
    // (a class instance's prototype stages are not its own keys)
    class Frag {
      preAuthorize() {
        return true;
      }
    }
    expect(() => pipeOf(Full, new Frag())).not.toThrow();
  });

  it('finishPipe checks its pipe and its handler under their own names', () => {
    expect(() => loose(finishPipe)(Full, { execute: 'x' })).toThrow(
      "hipthrusts: finishPipe's handler's execute is a string, not a function"
    );
    expect(() => loose(finishPipe)(undefined, Full)).toThrow(
      "hipthrusts: finishPipe's pipe is undefined"
    );
  });
});

describe('the adapters check the handler they get', () => {
  const bad: Array<[string, unknown, string]> = [
    ['undefined', undefined, 'handler is undefined, not a fragment'],
    [
      'a misspelt stage key',
      { ...Full, finalAuthorise: () => false },
      'handler has the key "finalAuthorise", which is not a stage or responseMeta',
    ],
    [
      'a stage that is not a function',
      { ...Full, loadResources: 'doc' },
      "handler's loadResources is a string, not a function",
    ],
  ];
  const adapters: Array<[string, (h: any) => unknown]> = [
    ['toExpressHandler', (h) => toExpressHandler(h)],
    ['toHonoHandler', (h) => toHonoHandler(h)],
    ['toFastifyHandler', (h) => toFastifyHandler(h)],
    ['toNextHandler', (h) => toNextHandler(h)],
    ['toTrpcProcedure', (h) => toTrpcProcedure(h)],
  ];
  for (const [adapter, adapt] of adapters)
    for (const [what, handler, text] of bad)
      it(`${adapter} throws for ${what}`, () => {
        expect(() => adapt(handler)).toThrow(
          new RegExp(
            `^hipthrusts: ${adapter}'s ${text.replace(/[()]/g, '\\$&')}`
          )
        );
      });
  for (const [adapter, adapt] of adapters)
    it(`${adapter} accepts a pipe`, () => {
      expect(() => adapt(HTPipe(Full))).not.toThrow();
    });
});

describe('an authorization result that is neither true, falsy nor a plain object is a 500', () => {
  const notAPass: Array<[string, () => unknown, string]> = [
    ['a truthy string', () => 'yes', 'a string'],
    ['a number', () => 1, 'a number'],
    ['a function', () => () => true, 'a function'],
    ['a class instance', () => new Session('u1'), 'an instance of Session'],
    ['a Date', () => new Date(0), 'a Date'],
    ['a RegExp', () => /x/, 'a RegExp'],
  ];
  for (const [name, result, described] of notAPass) {
    it(`preAuthorize returning ${name}`, async () => {
      const reason = await internalReason({
        ...Full,
        preAuthorize: result,
      });
      expect(reason).toMatch(`hipthrusts: preAuthorize returned ${described}`);
    });
    it(`finalAuthorize returning ${name}, and in a composed one`, async () => {
      expect(
        await internalReason({ ...Full, finalAuthorize: async () => result() })
      ).toMatch(`hipthrusts: finalAuthorize returned ${described}`);
      expect(
        await internalReason(
          HTPipe(Full, { finalAuthorize: () => true }, {
            finalAuthorize: result,
          } as any)
        )
      ).toMatch(`hipthrusts: finalAuthorize returned ${described}`);
    });
  }

  it('says how to fix it', async () => {
    expect(await internalReason({ ...Full, preAuthorize: () => 'ok' })).toBe(
      'hipthrusts: preAuthorize returned a string; an authorization stage returns true or a plain object of context keys to allow, and false (or another falsy value) to deny'
    );
    expect(
      await internalReason({
        ...Full,
        finalAuthorize: () => new Session('u'),
      })
    ).toBe(
      "hipthrusts: finalAuthorize returned an instance of Session, not a plain object; the lifecycle spreads an authorization stage's object into the context, which keeps only an object's own keys (not a class's getters and methods), so return true, false, or a plain object of context keys, such as { key: value }"
    );
  });

  it('falsy values deny, and true and plain objects pass', async () => {
    for (const denial of [false, null, undefined, '', 0, 0n, NaN]) {
      const { error } = await runCore({ ...Full, preAuthorize: () => denial });
      expect((error as { kind?: string }).kind).toBe('forbidden');
    }
    let seen: any;
    const { ok } = await runCore({
      ...Full,
      preAuthorize: () => ({ user: 'u' }),
      finalAuthorize: () => Object.assign(Object.create(null), { t: 1 }),
      execute: (c: any) => {
        seen = c;
        return 1;
      },
    });
    expect(ok?.response).toBe(1);
    expect([seen.user, seen.t]).toEqual(['u', 1]);
  });
});

describe('a stage result the lifecycle spreads must be a plain object or falsy', () => {
  const notPlain: Array<[string, () => unknown, string]> = [
    ['a class instance', () => new Session('u1'), 'an instance of Session'],
    ['a Date', () => new Date(0), 'a Date'],
    ['a Map', () => new Map([['doc', 1]]), 'a Map'],
    ['an array', () => [{ doc: 1 }], 'an array'],
    ['a string', () => 'doc', 'a string'],
  ];
  for (const [name, result, described] of notPlain) {
    it(`loadResources returning ${name} is a 500 naming it`, async () => {
      expect(
        await internalReason({ ...Full, loadResources: async () => result() })
      ).toBe(
        `hipthrusts: loadResources returned ${described}, not a plain object; the lifecycle spreads loadResources's result into the context, which keeps only an object's own keys (not a class's getters and methods), so return a plain object, such as { key: value }, or a falsy value for nothing`
      );
    });
    it(`a composed loadResources, extractAmbient or extractInputs returning ${name}`, async () => {
      for (const side of ['left', 'right'] as const) {
        const two = (stage: string, value: () => unknown) =>
          side === 'left'
            ? pipeOf(Full, { [stage]: value }, { [stage]: () => ({}) })
            : pipeOf(Full, { [stage]: () => ({}) }, { [stage]: value });
        expect(await internalReason(two('loadResources', result))).toMatch(
          `hipthrusts: loadResources returned ${described}, not a plain object`
        );
        expect(await internalReason(two('extractAmbient', result))).toMatch(
          `hipthrusts: extractAmbient returned ${described}, not a plain object`
        );
        // (an input stage's throw is a 422, but this is no input problem)
        expect(await internalReason(two('extractInputs', result))).toMatch(
          `hipthrusts: extractInputs returned ${described}, not a plain object`
        );
      }
    });
  }

  it('a plain, null-prototype or falsy result is still spread or skipped', async () => {
    for (const none of [undefined, null, false, 0, '']) {
      const { ok } = await runCore({ ...Full, loadResources: () => none });
      expect(ok?.response).toEqual({ ok: true });
    }
    let seen: any;
    const { ok } = await runCore(
      HTPipe(
        Full,
        { loadResources: () => ({ a: 1 }) },
        { loadResources: () => Object.assign(Object.create(null), { b: 2 }) },
        {
          execute: (c: any) => {
            seen = c;
            return 1;
          },
        }
      )
    );
    expect(ok?.response).toBe(1);
    expect([seen.a, seen.b]).toEqual([1, 2]);
  });

  it("a class instance's getter used to be lost: the 500 is instead of that", async () => {
    // (spread, the instance kept userId and lost role, so a role check
    // read undefined; on main this ran with ctx.role undefined)
    const reason = await internalReason(
      HTPipe(Full, {
        loadResources: () => new Session('u1'),
        finalAuthorize: (c: { role: string }) => c.role === 'admin',
      } as any)
    );
    expect(reason).toMatch('loadResources returned an instance of Session');
  });
});

describe("an adapter's composed extractInputs result must be a plain object or falsy", () => {
  const Ext = {
    ...Full,
    extractInputs: () => new Session('u1'),
  };
  const reason =
    "hipthrusts: extractInputs returned an instance of Session, not a plain object; the lifecycle spreads extractInputs's result into the canonical inputs (or the next extractInputs's input)";
  const errors: unknown[] = [];
  const onError = (error: unknown) => {
    errors.push(error);
  };
  const lastReason = () =>
    ((errors.at(-1) as HipInternal).detail as { reason: string }).reason;

  it('express', async () => {
    const app = express();
    app.get('/x', toExpressHandler(loose(Ext), { onError }));
    const res = await get(app, '/x');
    expect(res.status).toBe(500);
    expect(lastReason()).toMatch(reason);
  });

  it('hono', async () => {
    const app = new Hono();
    app.get('/x', toHonoHandler(loose(Ext), { onError }));
    const res = await app.request('/x');
    expect(res.status).toBe(500);
    expect(lastReason()).toMatch(reason);
  });

  it('fastify', async () => {
    const app = fastify();
    app.get('/x', toFastifyHandler(loose(Ext), { onError }));
    const res = await app.inject({ method: 'GET', url: '/x' });
    expect(res.statusCode).toBe(500);
    expect(lastReason()).toMatch(reason);
    await app.close();
  });

  it('next', async () => {
    const handler = toNextHandler(loose(Ext), { onError });
    const res = await handler(new NextRequest('http://localhost/x'), {
      params: Promise.resolve({}),
    } as any);
    expect(res.status).toBe(500);
    expect(lastReason()).toMatch(reason);
  });

  it('trpc, when it spreads (an object input), and not otherwise', async () => {
    const proc = toTrpcProcedure(loose(Ext));
    await expect(proc({ ctx: {}, input: { a: 1 } })).rejects.toMatchObject({
      detail: { reason: expect.stringContaining(reason) },
    });
    // (a primitive input: the handler's extractInputs owns the result,
    // which isn't spread)
    const own = toTrpcProcedure(
      loose({
        ...Full,
        extractInputs: () => 'kept',
        sanitizeInputs: (u: unknown) => u,
      })
    );
    await expect(own({ ctx: {}, input: 'raw' })).resolves.toEqual({ ok: true });
  });

  it('a plain or falsy result is still merged over the canonical inputs', async () => {
    const app = express();
    let seen: any;
    app.get(
      '/x',
      toExpressHandler(
        loose({
          ...Full,
          extractInputs: () => ({ extra: 1 }),
          sanitizeInputs: (u: any) => {
            seen = u;
            return {};
          },
        })
      )
    );
    expect((await get(app, '/x?q=1')).status).toBe(200);
    expect([seen.extra, seen.query.q]).toEqual([1, '1']);
    const none = express();
    none.get(
      '/x',
      toExpressHandler(loose({ ...Full, extractInputs: () => undefined }))
    );
    expect((await get(none, '/x')).status).toBe(200);
  });
});

describe("execute's result is the response, and isn't checked", () => {
  it('a class instance is returned as is; spread into the final context it keeps its own fields only', async () => {
    let meta: any;
    const app = express();
    app.get(
      '/x',
      toExpressHandler(
        HTPipe(
          {
            sanitizeInputs: () => ({}),
            preAuthorize: () => true,
            finalAuthorize: () => true,
          },
          {
            execute: () => new Session('u1'),
            redactResponse: (u: Session) => ({ id: u.userId, role: u.role }),
            responseMeta: (c: any) => {
              meta = { userId: c.userId, role: c.role, response: c.response };
              return {};
            },
          }
        )
      )
    );
    const res = await get(app, '/x');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'u1', role: 'admin' });
    // (the getter is on the class, which the spread doesn't copy)
    expect(meta).toEqual({
      userId: 'u1',
      role: undefined,
      response: { id: 'u1', role: 'admin' },
    });
  });
});
