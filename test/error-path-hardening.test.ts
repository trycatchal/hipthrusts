// The error path through each real framework, where a failure inside it used
// to escape the adapter:
// - an async onError that rejects must not become an unhandled rejection
//   (which terminates a Node process by default);
// - a response body that fails to serialize answers the generic 500, with no
//   trace of the serializer's error message and none of the success
//   responseMeta headers;
// - a header value with CR/LF or another control character (or an invalid
//   header name) never reaches the framework: the request answers the
//   generic 500 and `finally` still runs;
// - a HipRedirect's Location is the same on every adapter (characters above
//   U+007E percent-encoded), and a URL with a control character or a bad
//   redirect code is the generic 500.
import express from 'express';
import fastify, { FastifyInstance } from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import {
  HipForbidden,
  HipInternal,
  HipNotFound,
  HipRedirect,
  HipUnauthorized,
  INTERNAL_ERROR_MESSAGE,
} from '../src/errors';
import { defineExpressHandler, toExpressHandler } from '../src/express';
import { defineFastifyHandler, toFastifyHandler } from '../src/fastify';
import { toHonoHandler } from '../src/hono';
import { FinallyInfo, HttpAdapterOptions } from '../src/http-adapter';
import { toNextHandler } from '../src/next';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc';

interface WireResponse {
  status: number;
  header: (name: string) => string | null;
  // Each Set-Cookie line as sent.
  cookies: string[];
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
        const res = await fetch(`http://127.0.0.1:${port}${PATH}`, {
          redirect: 'manual',
        });
        return {
          status: res.status,
          header: (name) => res.headers.get(name),
          cookies: res.headers.getSetCookie(),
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
        cookies: [res.headers['set-cookie'] ?? []].flat(),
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
        cookies: res.headers.getSetCookie(),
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
        cookies: res.headers.getSetCookie(),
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
function observed(
  extra: HttpAdapterOptions & { delegateErrors?: boolean } = {}
) {
  const runs: Array<() => Promise<void>> = [];
  const onError = vi.fn();
  const finallyHook = vi.fn((_info: FinallyInfo) => undefined);
  const options: HttpAdapterOptions & { delegateErrors?: boolean } = {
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
        // Calling `then` would run it (a query builder, say): only a
        // Promise gets the rejection handler, as for a value a sync stage
        // helper stores.
        const then = vi.fn();
        const response = await adapter.run(
          adapter.to(throwingStages(new HipForbidden()), {
            onError: () => ({ then }) as unknown as void,
          })
        );
        expect(response.status).toBe(403);
        expect(then).not.toHaveBeenCalled();
      });

      it('nor is one that presents itself as a Promise', async () => {
        const then = vi.fn();
        const response = await adapter.run(
          adapter.to(throwingStages(new HipForbidden()), {
            onError: () =>
              ({ [Symbol.toStringTag]: 'Promise', then }) as unknown as void,
          })
        );
        expect(response.status).toBe(403);
        expect(then).not.toHaveBeenCalled();
      });

      it('marks a rejecting Promise whose own `then` is broken, without calling it', async () => {
        // The handler goes through the built-in Promise.prototype.then.
        const then = vi.fn(() => {
          throw new Error('broken then');
        });
        let response: WireResponse | undefined;
        const unhandled = await collectUnhandledRejections(async () => {
          response = await adapter.run(
            adapter.to(throwingStages(new HipForbidden()), {
              onError: () => {
                const rejected = Promise.reject(new Error('logger down'));
                Object.defineProperty(rejected, 'then', { value: then });
                return rejected as unknown as void;
              },
            })
          );
        });
        expect(unhandled).toEqual([]);
        expect(response!.status).toBe(403);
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

    // U+0001 rather than CR/LF: undici's Headers (Hono, Next.js) rejects
    // CR, LF and NUL by itself, but lets the other control characters
    // through, so only the adapter's own check stops this one.
    describe('a header value with another control character', () => {
      const control = 'a\x01b';

      it('in a success responseMeta header: generic 500, no meta headers', async () => {
        const { options, onError, finallyHook, settle } = observed();
        const response = await adapter.run(
          adapter.to(
            {
              ...okStages,
              responseMeta: {
                headers: {
                  'Cache-Control': 'public, max-age=600',
                  'X-Trace': control,
                },
              },
            },
            options
          )
        );
        await settle();
        expect(response.status).toBe(500);
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(response.header('x-trace')).toBeNull();
        expect(response.header('cache-control')).not.toBe(
          'public, max-age=600'
        );
        expect(onError.mock.calls[0][0]).toBeInstanceOf(HipInternal);
        expect(finallyHook.mock.calls[0][0]).toMatchObject({
          outcome: 'error',
          status: 500,
        });
      });

      it("in an error's headers: generic 500, none of its headers", async () => {
        const { options, onError, settle } = observed();
        const original = new HipUnauthorized(undefined, undefined, {
          headers: { 'WWW-Authenticate': control },
        });
        const response = await adapter.run(
          adapter.to(throwingStages(original), options)
        );
        await settle();
        expect(response.status).toBe(500);
        expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
        expect(response.header('www-authenticate')).toBeNull();
        expect(onError.mock.calls[0][0]).toBeInstanceOf(HipInternal);
        expect((onError.mock.calls[0][0] as HipInternal).cause).toBe(original);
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
      defineTrpcProcedure({
        ...okStages,
        execute: (ctx: { defer: (task: () => void) => void }) => {
          ctx.defer(() => {
            throw new Error('deferred task failed');
          });
          return { ok: true };
        },
      }),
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

describe.each(Object.entries(adapters))(
  '%s adapter redirect Location',
  (name, adapter) => {
    // Next.js takes only an absolute URL.
    const base = name === 'next' ? 'https://example.com' : '';
    const redirectTo = async (redirect: () => unknown) => {
      const { options, onError, settle, finallyHook } = observed();
      const response = await adapter.run(
        adapter.to(
          {
            ...okStages,
            loadResources: () => {
              throw redirect();
            },
          },
          options
        )
      );
      await settle();
      return { response, onError, finallyHook };
    };

    it.each([
      ['/search?q=日本', '/search?q=%E6%97%A5%E6%9C%AC'],
      ['/party/🎉', '/party/%F0%9F%8E%89'],
      ['/café', '/caf%C3%A9'],
      // A lone surrogate becomes U+FFFD.
      ['/a\ud800b', '/a%EF%BF%BDb'],
      // An existing escape is kept, not encoded again.
      ['/a%20b/日本', '/a%20b/%E6%97%A5%E6%9C%AC'],
    ])(
      'percent-encodes the characters above U+007E: %s',
      async (url, location) => {
        const { response, onError, finallyHook } = await redirectTo(
          () => new HipRedirect(base + url)
        );
        expect(response.status).toBe(302);
        expect(response.header('location')).toBe(base + location);
        expect(onError).not.toHaveBeenCalled();
        expect(finallyHook.mock.calls[0][0]).toMatchObject({
          outcome: 'redirect',
          status: 302,
        });
      }
    );

    it('answers with the redirect code', async () => {
      const { response } = await redirectTo(
        () => new HipRedirect(`${base}/moved`, 308)
      );
      expect(response.status).toBe(308);
      expect(response.header('location')).toBe(`${base}/moved`);
    });

    it.each([
      ['\x01', `${base}/a\x01b`],
      ['HTAB', `${base}/a\tb`],
      ['DEL', `${base}/a\x7fb`],
    ])('a URL with %s answers the generic 500', async (_label, url) => {
      const { response, onError, finallyHook } = await redirectTo(
        () => new HipRedirect(url)
      );
      expect(response.status).toBe(500);
      expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
      expect(response.header('location')).toBeNull();
      expect(onError.mock.calls[0][0]).toBeInstanceOf(HipInternal);
      expect(finallyHook.mock.calls[0][0]).toMatchObject({
        outcome: 'error',
        status: 500,
      });
    });

    it('a redirect code outside 301/302/303/307/308 is the generic 500, no Location', async () => {
      // The constructor refuses it, so the stage throws a RangeError.
      const { response, onError } = await redirectTo(
        () => new HipRedirect(`${base}/x`, 999 as any)
      );
      expect(response.status).toBe(500);
      expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
      expect(response.header('location')).toBeNull();
      // The lifecycle chains an unknown failure as a HipInternal's cause.
      expect((onError.mock.calls[0][0] as HipInternal).cause).toBeInstanceOf(
        RangeError
      );
    });

    it('so is one that got past the constructor', async () => {
      const forged = Object.assign(Object.create(HipRedirect.prototype), {
        redirectUrl: `${base}/x`,
        redirectCode: 300,
      });
      const { response, onError, finallyHook } = await redirectTo(() => forged);
      expect(response.status).toBe(500);
      expect(JSON.parse(response.text)).toEqual(GENERIC_500_BODY);
      expect(response.header('location')).toBeNull();
      const reported = onError.mock.calls[0][0] as HipInternal;
      expect(reported).toBeInstanceOf(HipInternal);
      expect(reported.cause).toBe(forged);
      expect(finallyHook.mock.calls[0][0]).toMatchObject({
        outcome: 'error',
        status: 500,
      });
    });
  }
);

// Fastify is left out: it refuses an object body with a non-JSON content
// type (answered with the generic 500).
describe.each(['express', 'hono', 'next'])(
  '%s adapter: a responseMeta Content-Type',
  (name) => {
    it('wins over application/json', async () => {
      const adapter = adapters[name];
      const response = await adapter.run(
        adapter.to({
          ...okStages,
          responseMeta: { headers: { 'Content-Type': 'text/plain' } },
        })
      );
      expect(response.status).toBe(200);
      expect(response.header('content-type')).toMatch(/^text\/plain/);
      expect(JSON.parse(response.text)).toEqual({ ok: true });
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
    app.get(PATH, toExpressHandler(defineExpressHandler(handler)));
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
    app.get(PATH, toFastifyHandler(defineFastifyHandler(handler)));
    const res = await app.inject({ method: 'GET', url: PATH });
    expect(res.statusCode).toBe(500);
    expect(res.headers['cache-control']).toBe('no-store');
  });

  // Fastify's reply.header() appends a Set-Cookie to the one already set,
  // so taking the success cookie back has to replace the header.
  describe("fastify puts back an earlier hook's Set-Cookie exactly once", () => {
    const serve = async (
      hookCookie: string | string[],
      handlerStages: Record<string, unknown>
    ) => {
      const { options, onError, finallyHook, settle } = observed();
      const app = fastify();
      app.addHook('onRequest', async (_req, reply) => {
        reply.header('Set-Cookie', hookCookie);
      });
      app.get(PATH, toFastifyHandler(handlerStages as any, options));
      const res = await app.inject({ method: 'GET', url: PATH });
      await settle();
      return {
        res,
        cookies: [res.headers['set-cookie'] ?? []].flat(),
        onError,
        finallyHook,
      };
    };
    const successCookie = {
      'Set-Cookie': 'session=SUCCESS',
      'Cache-Control': 'public, max-age=600',
    };

    it('when the body fails to serialize (the guard)', async () => {
      const { res, cookies, finallyHook } = await serve('tracking=1', {
        ...okStages,
        execute: () => unserializable(),
        responseMeta: { headers: successCookie },
      });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual(GENERIC_500_BODY);
      expect(cookies).toEqual(['tracking=1']);
      expect(res.headers['cache-control']).toBeUndefined();
      expect(finallyHook.mock.calls[0][0]).toMatchObject({
        outcome: 'error',
        status: 500,
      });
    });

    it('when sending throws (the outer catch)', async () => {
      // An invalid status makes reply.code() throw after the headers are set.
      const { res, cookies, onError } = await serve('tracking=1', {
        ...okStages,
        responseMeta: { status: 999, headers: successCookie },
      });
      expect(res.statusCode).toBe(500);
      expect(res.json()).toEqual(GENERIC_500_BODY);
      expect(cookies).toEqual(['tracking=1']);
      expect(res.headers['cache-control']).toBeUndefined();
      expect(onError).toHaveBeenCalledTimes(1);
    });

    it('an array of cookies comes back as that array', async () => {
      const { res, cookies } = await serve(['tracking=1', 'theme=dark'], {
        ...okStages,
        execute: () => unserializable(),
        responseMeta: { headers: successCookie },
      });
      expect(res.statusCode).toBe(500);
      expect(cookies).toEqual(['tracking=1', 'theme=dark']);
    });

    it('a success still sends both cookies', async () => {
      const { res, cookies } = await serve('tracking=1', {
        ...okStages,
        responseMeta: { headers: successCookie },
      });
      expect(res.statusCode).toBe(200);
      expect(cookies).toEqual(['tracking=1', 'session=SUCCESS']);
    });
  });
});

describe('express when a stage already sent the response', () => {
  // A stage answers through res itself (status 403 here), then the request
  // either completes or a later stage throws. The response that went out
  // stands; onError is told once, and finally reports outcome 'error' with
  // the status that went out.
  const sendEarly = ({ res }: { res: express.Response }) => {
    res.status(403).end('early');
    return {};
  };
  const forbidden = new HipForbidden();
  const redirect = new HipRedirect('/elsewhere');
  const sentBySelf = (error: unknown) =>
    error instanceof HipInternal &&
    /a stage sent the response itself/i.test(
      String((error.detail as { reason?: unknown } | undefined)?.reason)
    );
  const cases: Array<{
    name: string;
    stages: Record<string, unknown>;
    reported: (error: unknown) => boolean;
  }> = [
    {
      name: 'no later stage throws',
      stages: { extractAmbient: sendEarly },
      reported: sentBySelf,
    },
    {
      name: 'no later stage throws, responseMeta sets a status',
      stages: { extractAmbient: sendEarly, responseMeta: { status: 201 } },
      reported: sentBySelf,
    },
    {
      name: 'no later stage throws, responseMeta sets a header',
      stages: {
        extractAmbient: sendEarly,
        responseMeta: { headers: { 'X-Late': '1' } },
      },
      reported: sentBySelf,
    },
    {
      name: 'a later stage throws a HipError',
      stages: {
        extractAmbient: sendEarly,
        loadResources: () => {
          throw forbidden;
        },
      },
      reported: (error) => error === forbidden,
    },
    {
      name: 'a later stage throws a HipRedirect',
      stages: {
        extractAmbient: sendEarly,
        loadResources: () => {
          throw redirect;
        },
      },
      reported: (error) => error === redirect,
    },
  ];

  // Under delegateErrors the error also goes to the error middleware, as
  // any error after the headers were sent does, a HipRedirect included.
  const table = [false, true].flatMap((delegateErrors) =>
    cases.map((c) => ({ ...c, delegateErrors }))
  );

  it.each(table)(
    '$name (delegateErrors: $delegateErrors)',
    async ({ stages, reported, delegateErrors }) => {
      const { options, onError, finallyHook, settle } = observed({
        delegateErrors,
      });
      const delegatedTo: unknown[] = [];
      const app = express();
      app.get(
        PATH,
        toExpressHandler({ ...okStages, ...stages } as any, options)
      );
      app.use(
        (
          error: unknown,
          _req: express.Request,
          _res: express.Response,
          _next: express.NextFunction
        ) => {
          // The response is already out; this only records the error.
          delegatedTo.push(error);
        }
      );
      const server = app.listen(0);
      await new Promise<void>((resolve) => server.once('listening', resolve));
      const { port } = server.address() as AddressInfo;
      try {
        const res = await fetch(`http://127.0.0.1:${port}${PATH}`, {
          redirect: 'manual',
        });
        expect(res.status).toBe(403);
        expect(res.headers.get('x-late')).toBeNull();
        expect(res.headers.get('location')).toBeNull();
        expect(await res.text()).toBe('early');
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      await settle();
      expect(onError).toHaveBeenCalledTimes(1);
      const error = onError.mock.calls[0][0];
      expect(reported(error)).toBe(true);
      expect(finallyHook).toHaveBeenCalledTimes(1);
      expect(finallyHook.mock.calls[0][0]).toMatchObject({
        outcome: 'error',
        status: 403,
      });
      expect(finallyHook.mock.calls[0][0].error).toBe(error);
      expect(delegatedTo).toEqual(delegateErrors ? [error] : []);
    }
  );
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

  it('leaves a Buffer or a Uint8Array to fastify (binary, unserialized)', async () => {
    for (const body of [Buffer.from('bin'), new TextEncoder().encode('bin')]) {
      const res = await serve(() => {}, returning(body));
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('application/octet-stream');
      expect(res.body).toBe('bin');
    }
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

  // Fastify up to 5.9 takes an array for JSON only if an element is
  // exactly "json" (here it refuses the body); 5.10 on reads it as no
  // content type and sends JSON.
  // A number makes fastify 5.10+ throw in send() itself.
  it.each([[['application/json', 'text/plain']], [5]])(
    'answers the generic 500 for a Content-Type a hook set to %j',
    async (contentType) => {
      const res = await serve(
        (app) =>
          app.addHook('preHandler', async (_req, reply) => {
            reply.header('content-type', contentType as any);
          }),
        returning({ ok: true })
      );
      expect(res.statusCode).toBe(500);
      expect(res.headers['content-type']).toBe(
        'application/json; charset=utf-8'
      );
      expect(res.json()).toEqual(GENERIC_500_BODY);
    }
  );

  // The documented exception: with a serializer set on the reply before
  // the handler, the response is what plain Fastify sends (on 5.10+ with a
  // number, Fastify's own 500), not the adapter's generic 500.
  it.each([[['application/json', 'text/plain']], [5]])(
    'sends what fastify does for a Content-Type set to %j with a per-reply serializer',
    async (contentType) => {
      const results = [];
      for (const adapter of [false, true]) {
        const app = fastify();
        app.addHook('preHandler', async (_req, reply) => {
          reply.header('content-type', contentType as any);
          reply.serializer((body) => JSON.stringify({ perReply: body }));
        });
        app.get(
          PATH,
          adapter
            ? toFastifyHandler(returning({ ok: true }) as any)
            : async () => ({ ok: true })
        );
        const res = await app.inject({ method: 'GET', url: PATH });
        results.push({
          status: res.statusCode,
          contentType: res.headers['content-type'],
          body: res.body,
        });
      }
      expect(results[1]).toEqual(results[0]);
      expect(results[1].body).not.toBe(JSON.stringify(GENERIC_500_BODY));
    }
  );

  // The documented other half: a serializer that a later hook
  // (preSerialization) sets on the reply replaces the adapter's, so the
  // adapter can't check the Content-Type the earlier hook set. It removed
  // that header (fastify 5.10+ would throw on it in send()), so the
  // response is the serializer's output with no Content-Type. Plain
  // fastify sends that output with a JSON Content-Type where it takes the
  // header (an array on 5.10+), and its own 500 where it doesn't.
  it.each([[['application/json', 'text/plain']], [5]])(
    'lets a per-reply serializer set by a later hook run for a Content-Type set to %j, without a Content-Type',
    async (contentType) => {
      const results = [];
      for (const adapter of [false, true]) {
        const app = fastify();
        app.addHook('preHandler', async (_req, reply) => {
          reply.header('content-type', contentType as any);
        });
        app.addHook('preSerialization', async (_req, reply, payload) => {
          reply.serializer((body) => JSON.stringify({ perReply: body }));
          return payload;
        });
        app.get(
          PATH,
          adapter
            ? toFastifyHandler(returning({ ok: true }) as any)
            : async () => ({ ok: true })
        );
        const res = await app.inject({ method: 'GET', url: PATH });
        results.push({
          status: res.statusCode,
          contentType: res.headers['content-type'],
          body: res.body,
        });
      }
      const [plain, adapted] = results;
      const serialized = JSON.stringify({ perReply: { ok: true } });
      expect(adapted).toEqual({
        status: 200,
        contentType: undefined,
        body: serialized,
      });
      expect(plain.contentType).toBe('application/json; charset=utf-8');
      expect([200, 500]).toContain(plain.status);
      expect(plain.body === serialized).toBe(plain.status === 200);
    }
  );

  describe('a response schema keyed by content type', () => {
    const okSchema = {
      type: 'object',
      properties: { ok: { type: 'boolean' } },
    };
    const keyed = (schema: object) => ({
      content: { 'application/json': { schema } },
    });

    it('applies the schema for the status', async () => {
      const res = await serve(() => {}, returning({ ok: true, secret: 'x' }), {
        schema: { response: { 200: keyed(okSchema) } },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
    });

    it("applies the status class's schema ('2xx')", async () => {
      const res = await serve(() => {}, returning({ ok: true, secret: 'x' }), {
        schema: { response: { '2xx': keyed(okSchema) } },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
    });

    it('picks the schema by the media type of the reply', async () => {
      const res = await serve(
        () => {},
        returning(
          { ok: true, secret: 'x' },
          {
            responseMeta: {
              headers: { 'Content-Type': 'application/vnd.api+json' },
            },
          }
        ),
        {
          schema: {
            response: {
              200: {
                content: {
                  'application/json': { schema: { type: 'object' } },
                  'application/vnd.api+json': { schema: okSchema },
                },
              },
            },
          },
        }
      );
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
    });

    it("serializes an error with the error status's schema", async () => {
      const res = await serve(
        () => {},
        {
          ...okStages,
          loadResources: () => {
            throw new HipNotFound();
          },
        },
        {
          schema: {
            response: {
              404: keyed({
                type: 'object',
                properties: { error: { type: 'string' } },
              }),
            },
          },
        }
      );
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({ error: 'Resource not found' });
    });

    it('picks the schema by a content type a preSerialization hook set', async () => {
      const res = await serve(
        (app) =>
          app.addHook('preSerialization', async (_req, reply, payload) => {
            reply.header('content-type', 'application/vnd.api+json');
            return payload;
          }),
        returning({ ok: true, secret: 'x' }),
        {
          schema: {
            response: {
              200: {
                content: {
                  'application/json': { schema: { type: 'object' } },
                  'application/vnd.api+json': { schema: okSchema },
                },
              },
            },
          },
        }
      );
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ ok: true });
    });

    // Fastify can't pick a schema by an empty content type: it calls the
    // keyed map itself and throws. The adapter answers the generic 500
    // instead of sending the body unfiltered.
    it('answers the generic 500 when a hook empties the content type', async () => {
      const res = await serve(
        (app) =>
          app.addHook('preSerialization', async (_req, reply, payload) => {
            reply.header('content-type', '');
            return payload;
          }),
        returning({ ok: true, secret: 'x' }),
        { schema: { response: { 200: keyed(okSchema) } } }
      );
      expect(res.statusCode).toBe(500);
      expect(res.body).not.toContain('secret');
      expect(res.json()).toEqual(GENERIC_500_BODY);
    });

    it("lets the instance's reply serializer win, as fastify does", async () => {
      const res = await serve(
        (app) => app.setReplySerializer(() => '{"custom":true}'),
        returning({ ok: true }),
        { schema: { response: { 200: keyed(okSchema) } } }
      );
      expect(res.json()).toEqual({ custom: true });
    });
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
