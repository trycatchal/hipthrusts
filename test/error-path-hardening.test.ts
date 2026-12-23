// The error path through each real framework, where a failure inside it used
// to escape the adapter:
// - an async onError that rejects must not become an unhandled rejection
//   (which terminates a Node process by default);
// - a response body that fails to serialize answers the generic 500, with no
//   trace of the serializer's error message and none of the success
//   responseMeta headers;
// - a header value with CR/LF (or an invalid header name) never reaches the
//   framework: the request answers the generic 500 and `finally` still runs.
import express from 'express';
import fastify, { FastifyInstance } from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import {
  HipForbidden,
  HipInternal,
  HipRedirect,
  HipUnauthorized,
  INTERNAL_ERROR_MESSAGE,
} from '../src/errors';
import { toExpressHandler } from '../src/express';
import { toFastifyHandler } from '../src/fastify';
import { toHonoHandler } from '../src/hono';
import { FinallyInfo, HttpAdapterOptions } from '../src/http-adapter';
import { toNextHandler } from '../src/next';
import { toTrpcProcedure } from '../src/trpc';

interface WireResponse {
  status: number;
  header: (name: string) => string | null;
  text: string;
}

interface Adapter {
  to: (handler: any, options?: HttpAdapterOptions) => any;
  run: (mounted: any) => Promise<WireResponse>;
}

const PATH = '/thing';

const adapters: Record<string, Adapter> = {
  express: {
    to: toExpressHandler,
    run: async (mounted) => {
      const app = express();
      app.get(PATH, mounted);
      const server = app.listen(0);
      await new Promise<void>((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      try {
        const res = await fetch(`http://127.0.0.1:${port}${PATH}`);
        return {
          status: res.status,
          header: (name) => res.headers.get(name),
          text: await res.text(),
        };
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  },
  fastify: {
    to: toFastifyHandler,
    run: async (mounted) => {
      const app = fastify();
      app.get(PATH, mounted);
      const res = await app.inject({ method: 'GET', url: PATH });
      return {
        status: res.statusCode,
        header: (name) => {
          const value = res.headers[name.toLowerCase()];
          return value === undefined ? null : String(value);
        },
        text: res.body,
      };
    },
  },
  hono: {
    to: toHonoHandler,
    run: async (mounted) => {
      const app = new Hono();
      app.get(PATH, mounted);
      const res = await app.request(PATH);
      return {
        status: res.status,
        header: (name) => res.headers.get(name),
        text: await res.text(),
      };
    },
  },
  next: {
    to: toNextHandler,
    run: async (mounted) => {
      const res: Response = await mounted(
        new NextRequest(`http://localhost${PATH}`)
      );
      return {
        status: res.status,
        header: (name) => res.headers.get(name),
        text: await res.text(),
      };
    },
  },
};

const GENERIC_500_BODY = { error: INTERNAL_ERROR_MESSAGE };

const okStages = {
  sanitizeInputs: (i: unknown) => i,
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: unknown) => u,
};

const throwingStages = (error: unknown) => ({
  ...okStages,
  loadResources: () => {
    throw error;
  },
});

// Runs `fn` with this test as the only unhandledRejection listener, and
// returns the reasons it saw. Restores the runner's own listeners after.
async function collectUnhandledRejections(
  fn: () => Promise<void>
): Promise<unknown[]> {
  const seen: unknown[] = [];
  const prior = process.listeners('unhandledRejection');
  process.removeAllListeners('unhandledRejection');
  const collect = (reason: unknown) => {
    seen.push(reason);
  };
  process.on('unhandledRejection', collect);
  try {
    await fn();
    // unhandledRejection is emitted after the microtask queue drains.
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off('unhandledRejection', collect);
    for (const listener of prior) {
      process.on('unhandledRejection', listener);
    }
  }
  return seen;
}

// Collects the post-response runner and the finally info, so a test can
// assert that finally ran (and with what) once the response is out.
function observed(extra: HttpAdapterOptions = {}) {
  const runs: Array<() => Promise<void>> = [];
  const onError = vi.fn();
  const finallyHook = vi.fn((_info: FinallyInfo) => undefined);
  const options: HttpAdapterOptions = {
    onError,
    finally: finallyHook,
    scheduleAfterResponse: (run) => {
      runs.push(run);
    },
    ...extra,
  };
  return {
    options,
    onError,
    finallyHook,
    settle: async () => {
      await Promise.all(runs.map((run) => run()));
    },
  };
}

// A body whose serialization fails with a message that must stay server-side.
const SECRET = 'SECRET db://user:pw@host';
const unserializable = () => ({
  toJSON() {
    throw new Error(SECRET);
  },
});

describe.each(Object.entries(adapters))(
  '%s adapter error-path hardening',
  (_name, adapter) => {
    describe('an async onError that rejects', () => {
      it('is not an unhandled rejection, and the response is unaffected', async () => {
        let response: WireResponse | undefined;
        const loggerDown = new Error('logger down');
        const unhandled = await collectUnhandledRejections(async () => {
          response = await adapter.run(
            adapter.to(throwingStages(new HipForbidden()), {
              onError: async () => {
                throw loggerDown;
              },
            })
          );
        });
        expect(unhandled).toEqual([]);
        expect(response!.status).toBe(403);
        expect(JSON.parse(response!.text)).toEqual({ error: 'Forbidden' });
      });

      it('is not an unhandled rejection for a post-response phase either', async () => {
        const unhandled = await collectUnhandledRejections(async () => {
          const { options, settle } = observed({
            onError: () => Promise.reject(new Error('logger down')),
            finally: () => {
              throw new Error('flush failed');
            },
          });
          await adapter.run(adapter.to(okStages, options));
          await settle();
        });
        expect(unhandled).toEqual([]);
      });

      it('a lazy thenable it returns is not started', async () => {
        // Calling `then` would run it (a query builder, say): only a real
        // Promise gets the rejection handler, as for a sync stage's result.
        const then = vi.fn();
        const response = await adapter.run(
          adapter.to(throwingStages(new HipForbidden()), {
            onError: () => ({ then }) as unknown as void,
          })
        );
        expect(response.status).toBe(403);
        expect(then).not.toHaveBeenCalled();
      });
    });

    describe('a response body that fails to serialize', () => {
      const handler = {
        ...okStages,
        execute: () => unserializable(),
        responseMeta: {
          status: 201,
          headers: {
            'Set-Cookie': 'session=abc; HttpOnly',
            'Cache-Control': 'public, max-age=600',
            'X-Meta': 'success',
          },
        },
      };

      it('answers the generic 500 without the error message', async () => {
        const response = await adapter.run(adapter.to(handler));
        expect(response.status).toBe(500);
        expect(response.text).not.toContain('SECRET');
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(response.header('content-type')).toMatch(/application\/json/);
      });

      it("drops the success responseMeta's headers", async () => {
        const response = await adapter.run(adapter.to(handler));
        expect(response.status).toBe(500);
        expect(response.header('set-cookie')).toBeNull();
        expect(response.header('cache-control')).not.toBe(
          'public, max-age=600'
        );
        expect(response.header('x-meta')).toBeNull();
      });

      it('reports the failure and closes out as an error', async () => {
        const { options, onError, finallyHook, settle } = observed();
        const response = await adapter.run(adapter.to(handler, options));
        await settle();
        expect(response.status).toBe(500);
        expect(onError).toHaveBeenCalledTimes(1);
        const reported = onError.mock.calls[0][0] as Error;
        expect(reported.message + String(reported.cause)).toContain(SECRET);
        expect(finallyHook).toHaveBeenCalledTimes(1);
        expect(finallyHook.mock.calls[0][0]).toMatchObject({
          outcome: 'error',
          status: 500,
        });
      });
    });

    describe('a header value with CR/LF', () => {
      const injected = 'Bearer\r\nSet-Cookie: evil=1';

      it("on an error's headers: generic 500, nothing injected, finally runs", async () => {
        const { options, onError, finallyHook, settle } = observed();
        const original = new HipUnauthorized(undefined, undefined, {
          headers: { 'WWW-Authenticate': injected },
        });
        const response = await adapter.run(
          adapter.to(throwingStages(original), options)
        );
        await settle();
        expect(response.status).toBe(500);
        expect(response.header('content-type')).toMatch(/application\/json/);
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(response.header('www-authenticate')).toBeNull();
        expect(response.header('set-cookie')).toBeNull();
        expect(onError).toHaveBeenCalledTimes(1);
        const reported = onError.mock.calls[0][0];
        expect(reported).toBeInstanceOf(HipInternal);
        expect((reported as HipInternal).cause).toBe(original);
        expect(finallyHook).toHaveBeenCalledTimes(1);
        expect(finallyHook.mock.calls[0][0]).toMatchObject({
          outcome: 'error',
          status: 500,
          error: reported,
        });
      });

      it('in an error header name: generic 500', async () => {
        const response = await adapter.run(
          adapter.to(
            throwingStages(
              new HipForbidden(undefined, undefined, {
                headers: { 'X-Bad\r\nSet-Cookie': 'evil=1' },
              })
            )
          )
        );
        expect(response.status).toBe(500);
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(response.header('set-cookie')).toBeNull();
      });

      it('in a success responseMeta header: generic 500, no meta headers', async () => {
        const { options, finallyHook, settle } = observed();
        const response = await adapter.run(
          adapter.to(
            {
              ...okStages,
              responseMeta: {
                headers: {
                  'Cache-Control': 'public, max-age=600',
                  'X-Trace': injected,
                },
              },
            },
            options
          )
        );
        await settle();
        expect(response.status).toBe(500);
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(response.header('cache-control')).not.toBe(
          'public, max-age=600'
        );
        expect(response.header('set-cookie')).toBeNull();
        expect(finallyHook).toHaveBeenCalledTimes(1);
        expect(finallyHook.mock.calls[0][0]).toMatchObject({
          outcome: 'error',
          status: 500,
        });
      });

      it('an error whose headers throw when read still answers the generic 500', async () => {
        const { options, finallyHook, settle } = observed();
        const broken = new HipForbidden();
        Object.defineProperty(broken, 'headers', {
          get() {
            throw new Error('headers unavailable');
          },
        });
        const response = await adapter.run(
          adapter.to(throwingStages(broken), options)
        );
        await settle();
        expect(response.status).toBe(500);
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(finallyHook).toHaveBeenCalledTimes(1);
      });

      it('an exposed detail that fails to serialize answers the generic 500', async () => {
        const { options, finallyHook, settle } = observed();
        const response = await adapter.run(
          adapter.to(
            throwingStages(
              new HipForbidden(undefined, unserializable(), { expose: true })
            ),
            options
          )
        );
        await settle();
        expect(response.status).toBe(500);
        expect(response.text).not.toContain('SECRET');
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(finallyHook).toHaveBeenCalledTimes(1);
        expect(finallyHook.mock.calls[0][0]).toMatchObject({
          outcome: 'error',
          status: 500,
        });
      });
    });
  }
);

describe('tRPC adapter error-path hardening', () => {
  it('an async onError that rejects for a failed finally is not an unhandled rejection', async () => {
    const runs: Array<() => Promise<void>> = [];
    // A plain function, not vi.fn: a mock attaches its own handlers to the
    // Promise it returns, which would hide the unhandled rejection.
    const phases: unknown[] = [];
    const onError = async (_error: unknown, info: { phase?: string }) => {
      phases.push(info.phase);
      throw new Error('logger down');
    };
    const procedure = toTrpcProcedure(
      {
        ...okStages,
        execute: (ctx: { defer: (task: () => void) => void }) => {
          ctx.defer(() => {
            throw new Error('deferred task failed');
          });
          return { ok: true };
        },
      },
      {
        onError,
        finally: () => {
          throw new Error('flush failed');
        },
        scheduleAfterResponse: (run) => {
          runs.push(run);
        },
      }
    );
    const unhandled = await collectUnhandledRejections(async () => {
      await expect(procedure({ ctx: {}, input: {} })).resolves.toEqual({
        ok: true,
      });
      await Promise.all(runs.map((run) => run()));
    });
    expect(unhandled).toEqual([]);
    expect(phases).toEqual(['defer', 'finally']);
  });
});

describe.each(Object.entries(adapters))(
  '%s adapter redirect URL hardening',
  (_name, adapter) => {
    it('a HipRedirect URL with CR/LF answers the generic 500', async () => {
      const { options, onError, settle, finallyHook } = observed();
      const response = await adapter.run(
        adapter.to(
          throwingStages(
            new HipRedirect('https://example.com/\r\nSet-Cookie: evil=1')
          ),
          options
        )
      );
      await settle();
      expect(response.status).toBe(500);
      expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
      expect(response.header('location')).toBeNull();
      expect(response.header('set-cookie')).toBeNull();
      expect(onError.mock.calls[0][0]).toBeInstanceOf(HipInternal);
      expect(finallyHook.mock.calls[0][0]).toMatchObject({
        outcome: 'error',
        status: 500,
      });
    });
  }
);

describe('restoring headers set before the adapter', () => {
  const handler = {
    ...okStages,
    execute: () => unserializable(),
    responseMeta: { headers: { 'Cache-Control': 'public, max-age=600' } },
  };

  it('express puts back the value an earlier middleware set', async () => {
    const app = express();
    app.use((_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    });
    app.get(PATH, toExpressHandler(handler));
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}${PATH}`);
      expect(res.status).toBe(500);
      expect(res.headers.get('cache-control')).toBe('no-store');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('fastify puts back the value an earlier hook set', async () => {
    const app = fastify();
    app.addHook('onRequest', async (_req, reply) => {
      reply.header('Cache-Control', 'no-store');
    });
    app.get(PATH, toFastifyHandler(handler));
    const res = await app.inject({ method: 'GET', url: PATH });
    expect(res.statusCode).toBe(500);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('fastify serialization guard keeps fastify serializing', () => {
  const serve = async (
    setup: (app: FastifyInstance) => void,
    handler: Record<string, unknown>,
    routeOptions: Record<string, unknown> = {}
  ) => {
    const app = fastify();
    setup(app);
    app.get(PATH, routeOptions, toFastifyHandler(handler as any));
    return app.inject({ method: 'GET', url: PATH });
  };
  const returning = (body: unknown, extra: Record<string, unknown> = {}) => ({
    ...okStages,
    execute: () => body,
    ...extra,
  });

  it('sends JSON with the content type fastify would set', async () => {
    const res = await serve(() => {}, returning({ ok: true }));
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(res.json()).toEqual({ ok: true });
  });

  it('adds the charset to a JSON content type from responseMeta', async () => {
    const res = await serve(
      () => {},
      returning(
        { ok: true },
        {
          responseMeta: {
            headers: { 'Content-Type': 'application/vnd.api+json' },
          },
        }
      )
    );
    expect(res.headers['content-type']).toBe(
      'application/vnd.api+json; charset=utf-8'
    );
    expect(res.json()).toEqual({ ok: true });
  });

  it('leaves a string body to fastify (text/plain, unserialized)', async () => {
    const res = await serve(() => {}, returning('plain'));
    expect(res.headers['content-type']).toMatch(/^text\/plain/);
    expect(res.body).toBe('plain');
  });

  it('runs preSerialization hooks, and guards what they return', async () => {
    const ok = await serve(
      (app) =>
        app.addHook('preSerialization', async (_req, _reply, payload) => ({
          data: payload,
        })),
      returning({ ok: true })
    );
    expect(ok.json()).toEqual({ data: { ok: true } });

    const broken = await serve(
      (app) => app.addHook('preSerialization', async () => unserializable()),
      returning({ ok: true })
    );
    expect(broken.statusCode).toBe(500);
    expect(broken.body).not.toContain('SECRET');
    expect(broken.json()).toEqual(GENERIC_500_BODY);
  });

  it("applies the route's response schema", async () => {
    const res = await serve(() => {}, returning({ ok: true, secret: 'x' }), {
      schema: {
        response: {
          200: {
            type: 'object',
            properties: { ok: { type: 'boolean' } },
          },
        },
      },
    });
    expect(res.json()).toEqual({ ok: true });
  });

  it("uses the instance's reply serializer", async () => {
    const res = await serve(
      (app) => app.setReplySerializer(() => '{"custom":true}'),
      returning({ ok: true })
    );
    expect(res.json()).toEqual({ custom: true });
  });

  it('uses a serializer set on the reply by an earlier hook, guarded', async () => {
    const ok = await serve(
      (app) =>
        app.addHook('preHandler', async (_req, reply) => {
          reply.serializer(() => '{"perReply":true}');
        }),
      returning({ ok: true })
    );
    expect(ok.json()).toEqual({ perReply: true });

    const broken = await serve(
      (app) =>
        app.addHook('preHandler', async (_req, reply) => {
          reply.serializer(() => {
            throw new Error(SECRET);
          });
        }),
      returning({ ok: true })
    );
    expect(broken.statusCode).toBe(500);
    expect(broken.body).not.toContain('SECRET');
  });
});
