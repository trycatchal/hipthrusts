// preAuthorize (and the other sync stages) must be synchronous. A Promise is
// an object, so before this check an `async` preAuthorize PASSED even when
// it resolved to false, and one that rejected left an unhandled rejection
// that terminates a Node process by default. These tests build handlers the
// types now reject (hence the `any` casts) and check each authoring path
// answers 500 and leaves no unhandled rejection behind.
import express from 'express';
import fastify from 'fastify';
import type { AddressInfo } from 'node:net';
import vm from 'node:vm';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authorizationPassed,
  executeHipthrustable,
  ExtractAmbientFromTo,
  ExtractAmbientTo,
  ExtractInputsFromTo,
  ExtractInputsTo,
  finishPipe,
  FinalAuthorizeFromTo,
  FinalAuthorizeTo,
  HipForbidden,
  HipInternal,
  HTPipe,
  PreAuthorize,
  PreAuthorizeFromTo,
  PreAuthorizeTo,
  RedactResponseFromTo,
  RedactResponseTo,
  SanitizeInputs,
  SanitizeInputsFromTo,
  SanitizeInputsSlices,
  SanitizeInputsTo,
  withDefaultImplementations,
} from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { toFastifyHandler } from '../src/fastify.js';
import { toHonoHandler } from '../src/hono.js';
import { toNextHandler } from '../src/next.js';
import { toTrpcProcedure } from '../src/trpc.js';
import { storedPromiseCheck } from '../src/stage-results.js';

const asyncFalse = async () => false;
const asyncThrow = async () => {
  throw new HipForbidden('denied');
};

// The executed body; a 200 carrying it means authorization was bypassed.
const SECRET = { secret: 'payload' };

function config(overrides: Record<string, unknown>): any {
  return {
    sanitizeInputs: (unsafe: any) => unsafe,
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: () => SECRET,
    redactResponse: (unsafe: any) => unsafe,
    ...overrides,
  };
}

// Lets any pending rejection reach Node's unhandled-rejection tracking.
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

let unhandled: ReturnType<typeof vi.fn<(reason: unknown) => void>>;
beforeEach(() => {
  unhandled = vi.fn<(reason: unknown) => void>();
  process.on('unhandledRejection', unhandled);
});
afterEach(async () => {
  await settle();
  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

async function runCore(handler: any) {
  try {
    await executeHipthrustable(withDefaultImplementations(handler), {});
  } catch (error) {
    return error;
  }
  throw new Error('the lifecycle succeeded');
}

function expectInternal(error: unknown, reason: string | RegExp) {
  expect(error).toBeInstanceOf(HipInternal);
  expect((error as HipInternal).detail).toEqual({
    reason: expect.stringMatching(reason),
  });
}

describe('an async preAuthorize fails with a 500 on every authoring path', () => {
  const authoringPaths: Array<[string, (stage: any) => any]> = [
    ['a plain config', (stage) => config({ preAuthorize: stage })],
    [
      'defineExpressHandler',
      (stage) => defineExpressHandler(config({ preAuthorize: stage })),
    ],
    [
      'HTPipe(PreAuthorize(async ...), rest)',
      (stage) =>
        HTPipe(PreAuthorize(stage), config({ preAuthorize: undefined })),
    ],
    [
      'HTPipe of two preAuthorize fragments (async left)',
      (stage) =>
        HTPipe(
          // (typed as a sync stage: HTPipe refuses a stage typed any)
          { preAuthorize: stage as () => boolean },
          config({ preAuthorize: () => true })
        ),
    ],
    [
      'HTPipe of two preAuthorize fragments (async right)',
      (stage) =>
        HTPipe(config({ preAuthorize: () => ({ a: 1 }) }), {
          preAuthorize: stage as () => boolean,
        }),
    ],
    [
      'PreAuthorizeTo',
      (stage) =>
        HTPipe(
          PreAuthorizeTo(stage, 'auth'),
          config({ preAuthorize: undefined })
        ),
    ],
    [
      'PreAuthorizeFromTo',
      (stage) =>
        HTPipe(
          PreAuthorizeFromTo('inputs', stage, 'auth'),
          config({ preAuthorize: undefined })
        ),
    ],
    [
      'finishPipe with an async trailing preAuthorize',
      (stage) =>
        finishPipe(
          HTPipe(
            SanitizeInputs((unsafe: any) => unsafe),
            PreAuthorize(() => true)
          ),
          {
            preAuthorize: stage,
            finalAuthorize: () => true,
            execute: () => SECRET,
            redactResponse: (unsafe: any) => unsafe,
          } as any
        ),
    ],
  ];

  for (const [name, build] of authoringPaths) {
    it(`${name}: resolving to false`, async () => {
      const error = await runCore(build(asyncFalse));
      expectInternal(
        error,
        /returned a Promise; preAuthorize must be synchronous/
      );
    });

    it(`${name}: rejecting with a HipForbidden`, async () => {
      const error = await runCore(build(asyncThrow));
      expectInternal(
        error,
        /returned a Promise; preAuthorize must be synchronous/
      );
    });
  }
});

describe('an async preAuthorize answers 500 through every adapter', () => {
  it('express, over real HTTP', async () => {
    for (const stage of [asyncFalse, asyncThrow]) {
      const onError = vi.fn();
      const app = express();
      app.get(
        '/x',
        toExpressHandler(config({ preAuthorize: stage }), { onError })
      );
      const server = app.listen(0);
      await new Promise((resolve) => server.once('listening', resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}/x`);
        expect(response.status).toBe(500);
        const body = await response.json();
        expect(body).not.toEqual(SECRET);
        expect(JSON.stringify(body)).not.toContain('must be synchronous');
        expect(onError).toHaveBeenCalledTimes(1);
        expectInternal(onError.mock.calls[0][0], /must be synchronous/);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    }
  });

  it('express, defined with defineExpressHandler', async () => {
    const handler = toExpressHandler(
      // (config is typed any, which the types can't check: the run-time
      // check is under test)
      defineExpressHandler(config({ preAuthorize: asyncFalse })) as any
    );
    const res: any = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
      setHeader() {},
    };
    await handler(
      { params: {}, query: {}, body: {}, headers: {} } as any,
      res,
      () => {}
    );
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toEqual(SECRET);
  });

  it('hono', async () => {
    for (const stage of [asyncFalse, asyncThrow]) {
      const handler = toHonoHandler(config({ preAuthorize: stage }));
      const calls: any = {};
      await handler({
        req: {
          method: 'GET',
          param: () => ({}),
          query: () => ({}),
          header: () => ({}),
          text: async () => '',
        },
        header() {},
        json(body: unknown, status?: number) {
          calls.json = { body, status };
          return calls.json;
        },
      } as any);
      expect(calls.json.status).toBe(500);
      expect(calls.json.body).not.toEqual(SECRET);
    }
  });

  it('fastify', async () => {
    for (const stage of [asyncFalse, asyncThrow]) {
      const handler = toFastifyHandler(config({ preAuthorize: stage }));
      const reply: any = {
        statusCode: 200,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        send(payload: unknown) {
          this.sent = payload;
          return this;
        },
        header() {
          return this;
        },
      };
      await handler(
        { params: {}, query: {}, body: {}, headers: {} } as any,
        reply
      );
      expect(reply.statusCode).toBe(500);
      expect(reply.sent).not.toEqual(SECRET);
    }
  });

  it('next', async () => {
    for (const stage of [asyncFalse, asyncThrow]) {
      const handler = toNextHandler(config({ preAuthorize: stage }));
      const response = await handler(new NextRequest('http://localhost/x'), {
        params: Promise.resolve({}),
      } as any);
      expect(response.status).toBe(500);
      expect(await response.json()).not.toEqual(SECRET);
    }
  });

  it('trpc', async () => {
    for (const stage of [asyncFalse, asyncThrow]) {
      const procedure = toTrpcProcedure(config({ preAuthorize: stage }));
      const error = await procedure({ ctx: {}, input: {} }).then(
        () => undefined,
        (e: unknown) => e
      );
      expectInternal(error, /must be synchronous/);
    }
  });
});

describe('the other sync stages reject a Promise too', () => {
  const syncStages = [
    'extractAmbient',
    'extractInputs',
    'sanitizeInputs',
    'redactResponse',
  ] as const;

  for (const stage of syncStages) {
    it(`${stage} returning a Promise is a 500`, async () => {
      const error = await runCore(
        config({ [stage]: async () => ({ resolved: true }) })
      );
      expectInternal(error, `${stage} returned a Promise`);
    });

    it(`${stage} returning a rejecting Promise leaves no unhandled rejection`, async () => {
      const error = await runCore(
        config({
          [stage]: async () => {
            throw new Error('boom');
          },
        })
      );
      expectInternal(error, `${stage} returned a Promise`);
    });
  }

  it('a Promise from the left fragment of a piped sync stage is caught before the right one runs', async () => {
    const right = vi.fn((unsafe: any) => unsafe);
    const error = await runCore(
      HTPipe(
        { sanitizeInputs: async (unsafe: any) => unsafe },
        config({ sanitizeInputs: right })
      )
    );
    expectInternal(error, 'sanitizeInputs returned a Promise');
    expect(right).not.toHaveBeenCalled();
  });

  it('a Promise from a piped extractAmbient is caught before it is spread away', async () => {
    const error = await runCore(
      HTPipe(
        { extractAmbient: () => ({ a: 1 }) },
        config({ extractAmbient: async () => ({ b: 2 }) })
      )
    );
    expectInternal(error, 'extractAmbient returned a Promise');
  });

  it('a Promise from a piped redactResponse is a 500, not an empty body', async () => {
    const error = await runCore(
      // (a compile error too: the run-time check is for code that compiled
      // without one, such as JavaScript)
      // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
      HTPipe(config({ redactResponse: (unsafe: any) => unsafe }), {
        redactResponse: async (unsafe: any) => unsafe,
      })
    );
    expectInternal(error, 'redactResponse returned a Promise');
  });
});

describe("a Promise nested in a sync stage helper's result is caught", () => {
  // These helpers store the projector's (or slice sanitizer's) result under a
  // key, so the check on the stage's own result can't see a Promise there:
  // it would be stored as the value, and a rejecting one would go unhandled.
  // Only a native Promise is rejected: another thenable stored under a key
  // (Fastify's reply, a Mongoose Query) is stored unchanged, `then` unread.
  type Helper = [
    string,
    'extractAmbient' | 'extractInputs' | 'sanitizeInputs' | 'redactResponse',
    (projector: (value: any) => any) => any,
    // How the 500's reason names where the value came from.
    string,
  ];
  const projector = (stage: string, helper: string) =>
    `${stage} projector returned %s (${helper})`;
  const bodySlice = 'sanitizeInputs slice "body" returned %s';
  const helpers: Helper[] = [
    [
      'ExtractAmbientTo',
      'extractAmbient',
      (p) => ExtractAmbientTo(p, 'out'),
      projector('extractAmbient', 'ExtractAmbientTo'),
    ],
    [
      'ExtractAmbientFromTo',
      'extractAmbient',
      (p) => ExtractAmbientFromTo('x', p, 'out'),
      projector('extractAmbient', 'ExtractAmbientFromTo'),
    ],
    [
      'ExtractInputsTo',
      'extractInputs',
      (p) => ExtractInputsTo(p, 'out'),
      projector('extractInputs', 'ExtractInputsTo'),
    ],
    [
      'ExtractInputsFromTo',
      'extractInputs',
      (p) => ExtractInputsFromTo('x', p, 'out'),
      projector('extractInputs', 'ExtractInputsFromTo'),
    ],
    [
      'SanitizeInputsTo',
      'sanitizeInputs',
      (p) => SanitizeInputsTo(p, 'out'),
      projector('sanitizeInputs', 'SanitizeInputsTo'),
    ],
    [
      'SanitizeInputsFromTo',
      'sanitizeInputs',
      (p) => SanitizeInputsFromTo('x', p, 'out'),
      projector('sanitizeInputs', 'SanitizeInputsFromTo'),
    ],
    [
      'SanitizeInputsSlices (only slice)',
      'sanitizeInputs',
      (p) => SanitizeInputsSlices({ body: p }),
      bodySlice,
    ],
    [
      'SanitizeInputsSlices (one of two slices)',
      'sanitizeInputs',
      (p) => SanitizeInputsSlices({ query: (q: any) => q, body: p }),
      bodySlice,
    ],
    [
      'RedactResponseTo',
      'redactResponse',
      (p) => RedactResponseTo(p, 'out'),
      projector('redactResponse', 'RedactResponseTo'),
    ],
    [
      'RedactResponseFromTo',
      'redactResponse',
      (p) => RedactResponseFromTo('x', p, 'out'),
      projector('redactResponse', 'RedactResponseFromTo'),
    ],
  ];

  // The helper's fragment replaces the config's own stage.
  // `config` and the fragments are `any` on purpose (each case swaps one
  // stage), and an `any` fragment is refused where a pipe is run, so the
  // built pipe is cast.
  const handlerWith = (stage: string, fragment: any): any =>
    HTPipe(fragment, config({ [stage]: undefined }));

  // Runs the handler and returns the value the helper stored, wrapped: an
  // async function resolving to a thenable would call its `then`.
  async function storedBy(name: string, stage: string, fragment: any) {
    let seen: any;
    const result = await executeHipthrustable(
      withDefaultImplementations(
        HTPipe(
          fragment,
          config({
            [stage]: undefined,
            execute: (ctx: any) => {
              seen = ctx;
              return SECRET;
            },
          })
        ) as any
      ),
      {}
    );
    const key = name.startsWith('SanitizeInputsSlices') ? 'body' : 'out';
    // execute sees ambient under `ambient` and sanitized inputs (the
    // config's sanitizeInputs passes extracted inputs through) under
    // `inputs`; a redactor's output is the response.
    const holder =
      stage === 'redactResponse'
        ? result.response
        : stage === 'extractAmbient'
          ? seen.ambient
          : seen.inputs;
    return { stored: (holder as any)[key] };
  }

  class SubPromise<T> extends Promise<T> {}
  // A subclass that doesn't report itself as a Promise by its tag.
  class RetaggedPromise<T> extends Promise<T> {
    get [Symbol.toStringTag]() {
      return 'Retagged';
    }
  }

  // Each returns a Promise that is native by its brand, all rejecting except
  // the first.
  const promises: Array<[string, () => unknown]> = [
    ['a resolving Promise', async () => ({ resolved: true })],
    [
      'a rejecting Promise',
      async () => {
        throw new Error('boom');
      },
    ],
    ['a rejecting Promise subclass', () => SubPromise.reject(new Error('sub'))],
    [
      'a rejecting Promise from another realm',
      () => vm.runInNewContext('Promise.reject(new Error("other realm"))'),
    ],
    [
      'a rejecting Promise subclass with its own tag',
      () => RetaggedPromise.reject(new Error('retagged')),
    ],
    [
      'a rejecting Promise with a null prototype',
      () =>
        Object.setPrototypeOf(Promise.reject(new Error('null proto')), null),
    ],
    [
      'a rejecting Promise from another realm with a plain prototype',
      () =>
        Object.setPrototypeOf(
          vm.runInNewContext('Promise.reject(new Error("bare"))'),
          Object.prototype
        ),
    ],
  ];

  // Not Promises, but presenting as one: rejected too (fail closed).
  const fakes: Array<[string, () => unknown]> = [
    [
      'an object with Promise.prototype and its own tag',
      () =>
        Object.setPrototypeOf(
          { [Symbol.toStringTag]: 'Fake' },
          RetaggedPromise.prototype
        ),
    ],
    [
      'an object created from Promise.prototype',
      () => Object.create(Promise.prototype),
    ],
  ];

  // Values whose type can't be read without a throw: not a Promise, so
  // stored unchanged.
  const uninspectable: Array<[string, () => unknown]> = [
    [
      'a revoked Proxy',
      () => {
        const { proxy, revoke } = Proxy.revocable({}, {});
        revoke();
        return proxy;
      },
    ],
    [
      'a Proxy whose get throws',
      () =>
        new Proxy(
          {},
          {
            get() {
              throw new Error('no such key');
            },
          }
        ),
    ],
    [
      'an object whose Symbol.toStringTag getter throws',
      () => ({
        get [Symbol.toStringTag](): string {
          throw new Error('tag');
        },
      }),
    ],
  ];

  // Real Promises whose prototype has a broken `constructor` or species.
  // The built-in `then` throws on them, so their rejection can't be marked
  // handled; each is handled here before its prototype is swapped, which
  // keeps the unhandled-rejection check above quiet.
  const handledWithPrototype = (message: string, prototype: object) => {
    const promise = Promise.reject(new Error(message));
    promise.catch(() => {});
    return Object.setPrototypeOf(promise, prototype);
  };
  const brokenSpecies: Array<[string, () => unknown]> = [
    [
      'a Promise whose prototype has a non-object constructor',
      () => handledWithPrototype('constructor', { constructor: 1 }),
    ],
    [
      'a Promise whose species getter throws',
      () =>
        handledWithPrototype('species getter', {
          constructor: {
            get [Symbol.species]() {
              throw new Error('species');
            },
          },
        }),
    ],
    [
      'a Promise whose species is not a constructor',
      () =>
        handledWithPrototype('species', {
          constructor: { [Symbol.species]: 5 },
        }),
    ],
  ];

  // Node 20.16+ and 22.3+ have process.getBuiltinModule, so the check is
  // node:util's types.isPromise; older ones use the fallback (see
  // stored-promise-fallback.test.ts), which can't see through a replaced
  // prototype.
  const hasBrandCheck = typeof process.getBuiltinModule === 'function';
  const needsBrandCheck = new Set([
    'a rejecting Promise with a null prototype',
    'a rejecting Promise from another realm with a plain prototype',
  ]);

  it('uses the engine brand check (util.types.isPromise) where Node has it', () => {
    expect(storedPromiseCheck).toBe(hasBrandCheck ? 'brand' : 'fallback');
  });

  for (const [name, stage, build, reason] of helpers) {
    const promiseReason = `${reason.replace('%s', 'a Promise')}; ${
      name.startsWith('SanitizeInputsSlices') ? 'slices' : 'projectors'
    } must be synchronous`;
    const expectReason = (error: unknown, expected: string) => {
      expect(error).toBeInstanceOf(HipInternal);
      expect((error as HipInternal).detail).toEqual({ reason: expected });
    };

    for (const [label, make] of promises) {
      it.skipIf(needsBrandCheck.has(label) && !hasBrandCheck)(
        `${name}: ${label} is a 500 and leaves no unhandled rejection`,
        async () => {
          const execute = vi.fn(() => SECRET);
          const error = await runCore(
            HTPipe(build(make), config({ [stage]: undefined, execute }))
          );
          expectReason(error, promiseReason);
          if (stage !== 'redactResponse') {
            expect(execute).not.toHaveBeenCalled();
          }
        }
      );
    }

    for (const [label, make] of fakes) {
      it(`${name}: ${label} is a 500`, async () => {
        const error = await runCore(handlerWith(stage, build(make)));
        expectReason(error, promiseReason);
      });
    }

    it(`${name}: the reason names where the Promise came from`, async () => {
      const error = await runCore(
        handlerWith(
          stage,
          build(async () => ({}))
        )
      );
      expectReason(
        error,
        name.startsWith('SanitizeInputsSlices')
          ? 'sanitizeInputs slice "body" returned a Promise; slices must be synchronous'
          : `${stage} projector returned a Promise (${name}); projectors must be synchronous`
      );
    });

    it(`${name}: a lazy thenable is stored unchanged and not started`, async () => {
      const run = vi.fn();
      const lazy = { then: run, exec: run };
      expect(
        (
          await storedBy(
            name,
            stage,
            build(() => lazy)
          )
        ).stored
      ).toBe(lazy);
      expect(run).not.toHaveBeenCalled();
    });

    it(`${name}: a value with a throwing then getter is stored; then is never read`, async () => {
      const read = vi.fn(() => {
        throw new Error('then read');
      });
      const value = {
        get then() {
          return read();
        },
      };
      expect(
        (
          await storedBy(
            name,
            stage,
            build(() => value)
          )
        ).stored
      ).toBe(value);
      expect(read).not.toHaveBeenCalled();
    });

    it(`${name}: an object tagged as a Promise is a 500; its then is not called`, async () => {
      const run = vi.fn();
      const error = await runCore(
        handlerWith(
          stage,
          build(() => ({ [Symbol.toStringTag]: 'Promise', then: run }))
        )
      );
      expectReason(error, promiseReason);
      expect(run).not.toHaveBeenCalled();
    });

    for (const [label, make] of uninspectable) {
      it(`${name}: ${label} is stored unchanged, with no error`, async () => {
        const value = make();
        expect(
          (
            await storedBy(
              name,
              stage,
              build(() => value)
            )
          ).stored
        ).toBe(value);
      });
    }

    for (const [label, make] of brokenSpecies) {
      it.skipIf(!hasBrandCheck)(`${name}: ${label} is a 500`, async () => {
        const error = await runCore(handlerWith(stage, build(make)));
        expectReason(error, promiseReason);
      });
    }

    it(`${name}: Promise.prototype.then never runs on a stored non-Promise`, async () => {
      // An older check called Promise.prototype.then on every stored object
      // as a brand check: a thrown and caught TypeError per call, and, with
      // zone.js or Bluebird as the global, the replacement's own code.
      class Principal {}
      const values: unknown[] = [
        { a: 1 },
        new Principal(),
        () => 1,
        { then: vi.fn() },
      ];
      const calledOn: unknown[] = [];
      const then = Promise.prototype.then;
      Promise.prototype.then = function (this: unknown, ...args: any[]) {
        if (values.includes(this)) {
          calledOn.push(this);
        }
        return then.apply(this as Promise<unknown>, args as any);
      } as typeof then;
      try {
        for (const value of values) {
          expect(
            (
              await storedBy(
                name,
                stage,
                build(() => value)
              )
            ).stored
          ).toBe(value);
        }
      } finally {
        Promise.prototype.then = then;
      }
      expect(calledOn).toEqual([]);
    });

    it(`${name}: a synchronous projector's value is stored as before`, async () => {
      expect(
        (
          await storedBy(
            name,
            stage,
            build(() => ({ ok: true }))
          )
        ).stored
      ).toEqual({ ok: true });
    });
  }

  for (const [name, fragment] of [
    ['ExtractAmbientTo', ExtractAmbientTo((raw: any) => raw.reply, 'reply')],
    [
      'ExtractAmbientFromTo',
      ExtractAmbientFromTo('reply', (reply: any) => reply, 'reply'),
    ],
  ] as const) {
    it(`${name}: a real Fastify reply stored in ambient reaches execute (200)`, async () => {
      const onError = vi.fn();
      const app = fastify();
      app.get(
        '/x',
        toFastifyHandler(
          HTPipe(
            fragment,
            config({
              extractAmbient: undefined,
              execute: (ctx: any) => {
                ctx.ambient.reply.header('x-set', 'yes');
                return { ok: true };
              },
            })
          ) as any,
          { onError }
        )
      );
      try {
        const response = await app.inject({ method: 'GET', url: '/x' });
        expect(onError).not.toHaveBeenCalled();
        expect(response.statusCode).toBe(200);
        expect(response.headers['x-set']).toBe('yes');
        expect(response.json()).toEqual({ ok: true });
      } finally {
        await app.close();
      }
    });
  }

  it('SanitizeInputsSlices stops at the first Promise-returning slice', async () => {
    const later = vi.fn((q: any) => q);
    const error = await runCore(
      handlerWith(
        'sanitizeInputs',
        SanitizeInputsSlices({
          body: async () => {
            throw new Error('boom');
          },
          query: later,
        })
      )
    );
    expectInternal(error, 'sanitizeInputs slice "body" returned a Promise');
    expect(later).not.toHaveBeenCalled();
  });

  it('a chained SanitizeInputsSlices fragment is checked too', async () => {
    const error = await runCore(
      HTPipe(
        SanitizeInputsSlices({ query: (q: any) => q }),
        SanitizeInputsSlices({
          body: async () => {
            throw new Error('boom');
          },
        }),
        config({ sanitizeInputs: undefined })
      )
    );
    expectInternal(error, 'sanitizeInputs slice "body" returned a Promise');
  });

  it('SanitizeInputsSlices with an async slice answers 500 over real HTTP (express)', async () => {
    const onError = vi.fn();
    const app = express();
    app.use(express.json());
    app.post(
      '/x',
      toExpressHandler(
        handlerWith(
          'sanitizeInputs',
          SanitizeInputsSlices({
            body: async () => {
              throw new Error('boom');
            },
          })
        ),
        { onError }
      )
    );
    const server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${port}/x`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ a: 1 }),
      });
      expect(response.status).toBe(500);
      expect(await response.json()).not.toEqual(SECRET);
      expect(onError).toHaveBeenCalledTimes(1);
      expectInternal(
        onError.mock.calls[0][0],
        'sanitizeInputs slice "body" returned a Promise'
      );
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

describe('authorization results that are never a pass', () => {
  function* generatorStage() {
    yield false;
  }
  const notAContribution: Array<[string, () => unknown, RegExp]> = [
    ['an empty array', () => [], /iterable/],
    ['a Map', () => new Map(), /iterable/],
    ['a Set', () => new Set(), /iterable/],
    ['a generator object', generatorStage, /iterable/],
    [
      'an effect-like value (iterable, non-plain)',
      () =>
        Object.create({
          [Symbol.iterator]() {
            return [][Symbol.iterator]();
          },
        }),
      /iterable/,
    ],
    [
      'an async iterable',
      () => ({
        async *[Symbol.asyncIterator]() {
          yield false;
        },
      }),
      /iterable/,
    ],
    ['a returned (not thrown) HipForbidden', () => new HipForbidden(), /Error/],
    ['a returned Error', () => new Error('nope'), /Error/],
  ];

  for (const [name, stage, reason] of notAContribution) {
    it(`preAuthorize returning ${name} is a 500`, async () => {
      const error = await runCore(config({ preAuthorize: stage }));
      expectInternal(error, reason);
    });

    it(`finalAuthorize returning ${name} is a 500`, async () => {
      const error = await runCore(
        config({ finalAuthorize: async () => stage() })
      );
      expectInternal(error, reason);
    });
  }

  it('an object of context keys and a null-prototype object still pass', async () => {
    const nullProto = Object.assign(Object.create(null), { tenant: 't1' });
    let seen: any;
    const result = await executeHipthrustable(
      withDefaultImplementations(
        config({
          preAuthorize: () => ({ userId: 'u1' }),
          finalAuthorize: async () => nullProto,
          execute: (ctx: any) => {
            seen = ctx;
            return { ok: true };
          },
        })
      ),
      {}
    );
    expect(result.response).toEqual({ ok: true });
    expect(seen.userId).toBe('u1');
    expect(seen.tenant).toBe('t1');
  });
});

describe('authorizationPassed', () => {
  it('keeps its pass/deny results for ordinary values', () => {
    expect(authorizationPassed(true)).toBe(true);
    expect(authorizationPassed({})).toBe(true);
    expect(authorizationPassed({ user: 'u' })).toBe(true);
    expect(authorizationPassed(false)).toBe(false);
    expect(authorizationPassed(null as any)).toBe(false);
    expect(authorizationPassed(undefined as any)).toBe(false);
    expect(authorizationPassed(0 as any)).toBe(false);
    expect(authorizationPassed('' as any)).toBe(false);
    expect(authorizationPassed(0n as any)).toBe(false);
  });

  it('throws HipInternal for a Promise and marks its rejection handled', () => {
    expect(() => authorizationPassed(Promise.resolve(false))).toThrow(
      HipInternal
    );
    expect(() =>
      authorizationPassed(Promise.reject(new HipForbidden()))
    ).toThrow(HipInternal);
  });

  it('throws HipInternal for a lazy (non-Promise) thenable without starting it', () => {
    const then = vi.fn();
    expect(() => authorizationPassed({ then } as any)).toThrow(HipInternal);
    expect(then).not.toHaveBeenCalled();
  });

  it('names finalAuthorize as an authorization stage, not as a sync one', () => {
    let error: unknown;
    try {
      authorizationPassed(Promise.resolve(true) as any, 'finalAuthorize');
    } catch (e) {
      error = e;
    }
    expectInternal(
      error,
      /^an authorization stage returned a Promise; preAuthorize must be synchronous$/
    );
  });
});

describe('a lazy thenable from a sync stage is not started', () => {
  // A Mongoose Query or Knex builder runs when its `then` is called. A sync
  // stage that returns one by mistake gets a 500 without the query running.
  for (const stage of [
    'sanitizeInputs',
    'preAuthorize',
    'redactResponse',
  ] as const) {
    it(`${stage}`, async () => {
      const run = vi.fn();
      const lazyQuery = { then: run, exec: run };
      const error = await runCore(config({ [stage]: () => lazyQuery }));
      expectInternal(error, `returned a Promise`);
      expect(run).not.toHaveBeenCalled();
    });
  }

  it('in a PreAuthorizeTo projector', async () => {
    const run = vi.fn();
    const error = await runCore(
      HTPipe(
        PreAuthorizeTo(() => ({ then: run }) as any, 'auth'),
        config({ preAuthorize: undefined })
      )
    );
    expectInternal(error, 'preAuthorize returned a Promise');
    expect(run).not.toHaveBeenCalled();
  });
});

describe('the *To helpers store a projected value, so collections still pass', () => {
  const values: Array<[string, () => unknown]> = [
    ['a non-empty array', () => ['admin']],
    ['an empty array', () => []],
    ['a Set', () => new Set(['org1'])],
    ['a Map', () => new Map([['org1', 'owner']])],
  ];

  for (const [name, value] of values) {
    it(`PreAuthorizeTo / PreAuthorizeFromTo with ${name}`, async () => {
      for (const fragment of [
        PreAuthorizeTo(() => value() as any, 'auth'),
        PreAuthorizeFromTo('inputs', () => value() as any, 'auth'),
      ]) {
        let seen: unknown;
        await executeHipthrustable(
          withDefaultImplementations(
            HTPipe(
              fragment,
              config({
                preAuthorize: undefined,
                execute: (ctx: any) => {
                  seen = ctx.auth;
                  return SECRET;
                },
              })
            ) as any
          ),
          {}
        );
        expect(seen).toEqual(value());
      }
    });

    it(`FinalAuthorizeTo / FinalAuthorizeFromTo with ${name}`, async () => {
      for (const fragment of [
        FinalAuthorizeTo(async () => value() as any, 'auth'),
        FinalAuthorizeFromTo('inputs', async () => value() as any, 'auth'),
      ]) {
        let seen: unknown;
        await executeHipthrustable(
          withDefaultImplementations(
            HTPipe(
              fragment,
              config({
                finalAuthorize: undefined,
                execute: (ctx: any) => {
                  seen = ctx.auth;
                  return SECRET;
                },
              })
            ) as any
          ),
          {}
        );
        expect(seen).toEqual(value());
      }
    });
  }

  it('a false projector still denies with 403, and a returned Error is a 500', async () => {
    const fragments = [
      ['preAuthorize', PreAuthorizeTo(() => false, 'auth')],
      ['preAuthorize', PreAuthorizeFromTo('inputs', () => false, 'auth')],
      ['finalAuthorize', FinalAuthorizeTo(async () => false, 'auth')],
      [
        'finalAuthorize',
        FinalAuthorizeFromTo('inputs', async () => false, 'auth'),
      ],
    ] as const;
    for (const [stage, fragment] of fragments) {
      const error = await runCore(
        // (each fragment on its own, cast as handlerWith's are: HTPipe
        // refuses a union-typed one, and one typed object, as {})
        HTPipe(fragment as any, config({ [stage]: undefined }))
      );
      expect(error).toBeInstanceOf(HipForbidden);
    }
    const returnedError = await runCore(
      HTPipe(
        FinalAuthorizeTo(async () => new HipForbidden() as any, 'auth'),
        config({ finalAuthorize: undefined })
      )
    );
    expectInternal(returnedError, 'finalAuthorize returned an Error');
  });
});

describe('an async handler extractInputs answers 500 through every adapter', () => {
  // Each adapter chains the handler's extractInputs after its own baseline
  // and spreads the result, which would hide a Promise from core.
  const stages = {
    resolving: async () => ({ extra: true }),
    rejecting: async () => {
      throw new Error('boom');
    },
  };

  for (const [name, extractInputs] of Object.entries(stages)) {
    it(`express (${name}), over real HTTP`, async () => {
      const app = express();
      app.get('/x', toExpressHandler(config({ extractInputs })));
      const server = app.listen(0);
      await new Promise((resolve) => server.once('listening', resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const response = await fetch(`http://127.0.0.1:${port}/x`);
        expect(response.status).toBe(500);
        expect(await response.json()).not.toEqual(SECRET);
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });

    it(`hono (${name})`, async () => {
      const handler = toHonoHandler(config({ extractInputs }));
      const calls: any = {};
      await handler({
        req: {
          method: 'GET',
          param: () => ({}),
          query: () => ({}),
          header: () => ({}),
          text: async () => '',
        },
        header() {},
        json(body: unknown, status?: number) {
          calls.json = { body, status };
          return calls.json;
        },
      } as any);
      expect(calls.json.status).toBe(500);
    });

    it(`fastify (${name})`, async () => {
      const handler = toFastifyHandler(config({ extractInputs }));
      const reply: any = {
        statusCode: 200,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        send(payload: unknown) {
          this.sent = payload;
          return this;
        },
        header() {
          return this;
        },
      };
      await handler(
        { params: {}, query: {}, body: {}, headers: {} } as any,
        reply
      );
      expect(reply.statusCode).toBe(500);
    });

    it(`next (${name})`, async () => {
      const handler = toNextHandler(config({ extractInputs }));
      const response = await handler(new NextRequest('http://localhost/x'), {
        params: Promise.resolve({}),
      } as any);
      expect(response.status).toBe(500);
    });

    it(`trpc (${name})`, async () => {
      const procedure = toTrpcProcedure(config({ extractInputs }));
      const error = await procedure({ ctx: {}, input: {} }).then(
        () => undefined,
        (e: unknown) => e
      );
      expectInternal(error, 'extractInputs returned a Promise');
    });
  }
});
