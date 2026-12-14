// Error status + headers on the wire, through each real HTTP framework:
// a HipError's own headers reach the error response, reserved headers and
// HipInternal's never do, the handler's success responseMeta headers are
// never applied to an error, and app-declared error kinds (the factories'
// errorKinds / HipCustomError) map to their statuses.
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import {
  HipConflict,
  HipCustomError,
  HipCustomError as SharedHipCustomError,
  HipForbidden,
  HipInternal,
  HipTooManyRequests,
  HipUnauthorized,
} from '../src/errors';
import { makeExpressHandlerFactory, toExpressHandler } from '../src/express';
import { makeFastifyHandlerFactory, toFastifyHandler } from '../src/fastify';
import { makeHonoHandlerFactory, toHonoHandler } from '../src/hono';
import { makeNextHandlerFactory, toNextHandler } from '../src/next';
import { toTrpcProcedure } from '../src/trpc';

interface WireResponse {
  status: number;
  header: (name: string) => string | null;
  body: unknown;
}

interface Adapter {
  to: (handler: any, options?: any) => any;
  factory: (defaults: any) => any;
  run: (mounted: any) => Promise<WireResponse>;
}

const PATH = '/limited';

const adapters: Record<string, Adapter> = {
  express: {
    to: toExpressHandler,
    factory: makeExpressHandlerFactory,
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
          body: await res.json(),
        };
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  },
  hono: {
    to: toHonoHandler,
    factory: makeHonoHandlerFactory,
    run: async (mounted) => {
      const app = new Hono();
      app.get(PATH, mounted);
      const res = await app.request(PATH);
      return {
        status: res.status,
        header: (name) => res.headers.get(name),
        body: await res.json(),
      };
    },
  },
  fastify: {
    to: toFastifyHandler,
    factory: makeFastifyHandlerFactory,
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
        body: res.json(),
      };
    },
  },
  next: {
    to: toNextHandler,
    factory: makeNextHandlerFactory,
    run: async (mounted) => {
      const res = await mounted(new NextRequest(`http://localhost${PATH}`));
      return {
        status: res.status,
        header: (name: string) => res.headers.get(name),
        body: await res.json(),
      };
    },
  },
};

// A handler whose loadResources gate throws `error`, with a success
// responseMeta that must never reach the error response.
function gatedHandler(error: unknown) {
  const responseMeta = vi.fn(() => ({
    status: 201,
    headers: { 'Cache-Control': 'public, max-age=60', 'X-Meta': 'success' },
  }));
  return {
    responseMeta,
    handler: {
      sanitizeInputs: (i: unknown) => i,
      preAuthorize: () => true,
      loadResources: () => {
        throw error;
      },
      finalAuthorize: () => true,
      execute: () => ({ ok: true }),
      redactResponse: (u: unknown) => u,
      responseMeta,
    },
  };
}

describe.each(Object.entries(adapters))(
  '%s adapter error responses',
  (_name, adapter) => {
    const serve = (handler: Record<string, unknown>) =>
      adapter.run(adapter.to(handler));

    it('answers HipTooManyRequests with 429 and Retry-After', async () => {
      const { handler } = gatedHandler(
        new HipTooManyRequests('Try again later', undefined, {
          retryAfterSeconds: 119.4,
        })
      );
      const res = await serve(handler);
      expect(res.status).toBe(429);
      expect(res.header('retry-after')).toBe('120');
      expect(res.header('content-type')).toMatch(/^application\/json/);
      expect(res.body).toEqual({ error: 'Try again later' });
    });

    it('answers HipTooManyRequests without retryAfterSeconds with no Retry-After', async () => {
      const { handler } = gatedHandler(new HipTooManyRequests());
      const res = await serve(handler);
      expect(res.status).toBe(429);
      expect(res.header('retry-after')).toBeNull();
      expect(res.body).toEqual({ error: 'Too many requests' });
    });

    it("sets any HipError's own headers on the error response", async () => {
      const { handler } = gatedHandler(
        new HipUnauthorized(undefined, undefined, {
          headers: { 'WWW-Authenticate': 'Bearer realm="api"' },
        })
      );
      const res = await serve(handler);
      expect(res.status).toBe(401);
      expect(res.header('www-authenticate')).toBe('Bearer realm="api"');
    });

    it('keeps Content-Type JSON alongside custom headers', async () => {
      const { handler } = gatedHandler(
        new HipConflict('nope', undefined, { headers: { 'X-Ok': 'yes' } })
      );
      const res = await serve(handler);
      expect(res.status).toBe(409);
      expect(res.header('content-type')).toMatch(/^application\/json/);
      expect(res.header('x-ok')).toBe('yes');
      expect(res.body).toEqual({ error: 'nope' });
    });

    it('a stage building an error with Set-Cookie answers a reported 500', async () => {
      const onError = vi.fn();
      const handler = {
        ...gatedHandler(undefined).handler,
        loadResources: () => {
          throw new HipConflict('nope', undefined, {
            headers: { 'Set-Cookie': 'session=x' },
          });
        },
      };
      const res = await adapter.run(adapter.to(handler, { onError }));
      expect(res.status).toBe(500);
      expect(res.header('set-cookie')).toBeNull();
      expect(res.body).toEqual({ error: 'Internal server error' });
      expect(onError.mock.calls[0][0].cause).toBeInstanceOf(TypeError);
    });

    it('HipInternal sends no custom headers', async () => {
      const { handler } = gatedHandler(
        new HipInternal('Internal server error', undefined, {
          headers: { 'Retry-After': '5', 'X-Debug': 'stack' },
        })
      );
      const res = await serve(handler);
      expect(res.status).toBe(500);
      expect(res.header('retry-after')).toBeNull();
      expect(res.header('x-debug')).toBeNull();
    });

    it('does not apply the success responseMeta to an error response', async () => {
      const { handler, responseMeta } = gatedHandler(
        new HipTooManyRequests(undefined, undefined, { retryAfterSeconds: 3 })
      );
      const res = await serve(handler);
      expect(res.status).toBe(429);
      expect(res.header('x-meta')).toBeNull();
      expect(res.header('cache-control')).not.toBe('public, max-age=60');
      expect(responseMeta).not.toHaveBeenCalled();
    });

    it('does not apply a static success responseMeta either', async () => {
      const { handler } = gatedHandler(new HipTooManyRequests());
      const res = await serve({
        ...handler,
        responseMeta: { status: 201, headers: { 'X-Meta': 'success' } },
      });
      expect(res.status).toBe(429);
      expect(res.header('x-meta')).toBeNull();
    });
  }
);

describe.each(Object.entries(adapters))(
  '%s adapter custom error kinds',
  (_name, adapter) => {
    const errorKinds = { paymentRequired: 402, locked: 423 } as const;

    it('the factory returns a HipCustomError whose kinds map to their statuses', async () => {
      const toAppHandler = adapter.factory({ errorKinds });
      const { HipCustomError } = toAppHandler;
      class HipPaymentRequired extends HipCustomError<'paymentRequired'> {
        static readonly defaultMessage = 'Payment required';
        constructor(message?: string) {
          super('paymentRequired', message);
        }
      }
      const paid = await adapter.run(
        toAppHandler(gatedHandler(new HipPaymentRequired()).handler)
      );
      expect(paid.status).toBe(402);
      expect(paid.body).toEqual({ error: 'Payment required' });
      const locked = await adapter.run(
        toAppHandler(
          gatedHandler(new HipCustomError('locked', 'Locked')).handler
        )
      );
      expect(locked.status).toBe(423);
      expect(locked.body).toEqual({ error: 'Locked' });
      // The shared class, only typed to this factory's kinds.
      expect(toAppHandler.HipCustomError).toBe(SharedHipCustomError);
    });

    it('built-in errors still map as before through a factory with errorKinds', async () => {
      const toAppHandler = adapter.factory({ errorKinds });
      const res = await adapter.run(
        toAppHandler(
          gatedHandler(
            new HipTooManyRequests(undefined, undefined, {
              retryAfterSeconds: 9,
            })
          ).handler
        )
      );
      expect(res.status).toBe(429);
      expect(res.header('retry-after')).toBe('9');
    });

    it("sends a custom error's headers, with the same rules as built-ins", async () => {
      const toAppHandler = adapter.factory({ errorKinds });
      const { HipCustomError } = toAppHandler;
      const error = new HipCustomError(
        'paymentRequired',
        'Pay first',
        undefined,
        {
          headers: { 'X-Upgrade-Url': '/billing' },
        }
      );
      const res = await adapter.run(toAppHandler(gatedHandler(error).handler));
      expect(res.status).toBe(402);
      expect(res.header('x-upgrade-url')).toBe('/billing');
      expect(res.header('content-type')).toMatch(/^application\/json/);
    });

    it('a custom error from another factory, with a kind this adapter lacks, is a reported 500', async () => {
      const other = adapter.factory({ errorKinds: { orphan: 418 } });
      const orphan = new other.HipCustomError(
        'orphan',
        'Short and stout',
        undefined,
        {
          headers: { 'X-Teapot': 'yes' },
        }
      );
      const seen: unknown[] = [];
      const toAppHandler = adapter.factory({
        errorKinds,
        onError: (error: unknown) => seen.push(error),
      });
      const res = await adapter.run(toAppHandler(gatedHandler(orphan).handler));
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Internal server error' });
      expect(res.header('x-teapot')).toBeNull();
      expect(seen).toHaveLength(1);
      const reported = seen[0] as HipInternal;
      expect(reported).toBeInstanceOf(HipInternal);
      expect(reported.cause).toBe(orphan);
      expect((reported.detail as { reason: string }).reason).toMatch(
        /kind "orphan" has no status in this adapter's errorKinds/
      );
    });

    it('a plain adapter call takes errorKinds too', async () => {
      const res = await adapter.run(
        adapter.to(gatedHandler(new HipCustomError('locked')).handler, {
          errorKinds,
        })
      );
      expect(res.status).toBe(423);
    });

    it('a plain adapter call without errorKinds answers a HipCustomError with a reported 500', async () => {
      const seen: unknown[] = [];
      const res = await adapter.run(
        adapter.to(gatedHandler(new HipCustomError('locked')).handler, {
          onError: (error: unknown) => seen.push(error),
        })
      );
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ error: 'Internal server error' });
      expect(seen[0]).toBeInstanceOf(HipInternal);
    });

    it('a bad status (RangeError) or a built-in kind (TypeError) throws when the handler is created', () => {
      const valid = gatedHandler(new HipForbidden()).handler;
      const create = (errorKinds: Record<string, number>) => () =>
        adapter.factory({ errorKinds })(valid);
      expect(create({ locked: 302 })).toThrow(RangeError);
      expect(create({ locked: 600 })).toThrow(RangeError);
      expect(create({ locked: 1.5 })).toThrow(RangeError);
      expect(create({ notFound: 410 })).toThrow(TypeError);
      expect(() => adapter.to(valid, { errorKinds: { locked: 302 } })).toThrow(
        RangeError
      );
    });

    it('a factory without errorKinds keeps working as a bare converter', async () => {
      const toAppHandler = adapter.factory({});
      const res = await adapter.run(
        toAppHandler(gatedHandler(new HipForbidden()).handler)
      );
      expect(res.status).toBe(403);
      expect(typeof toAppHandler).toBe('function');
      expect(typeof toAppHandler.HipCustomError).toBe('function');
    });
  }
);

describe('express delegateErrors', () => {
  it('leaves error headers to your middleware (hipErrorToHeaders)', async () => {
    const app = express();
    const error = new HipTooManyRequests(undefined, undefined, {
      retryAfterSeconds: 7,
    });
    app.get(
      PATH,
      toExpressHandler(gatedHandler(error).handler as any, {
        delegateErrors: true,
      })
    );
    const seen: unknown[] = [];
    app.use(
      (err: unknown, _req: unknown, res: express.Response, _next: unknown) => {
        seen.push(err);
        res.status(418).json({ handled: true });
      }
    );
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}${PATH}`);
      expect(res.status).toBe(418);
      expect(res.headers.get('retry-after')).toBeNull();
      expect(seen[0]).toBe(error);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('custom error kinds outside the HTTP translation', () => {
  it('express delegateErrors forwards a HipCustomError unchanged, even with an unknown kind', async () => {
    const toAppHandler = makeExpressHandlerFactory({
      errorKinds: { locked: 423 },
      delegateErrors: true,
    });
    const error = new HipCustomError('orphan');
    const app = express();
    app.get(PATH, toAppHandler(gatedHandler(error).handler as any));
    const seen: unknown[] = [];
    app.use(
      (err: unknown, _req: unknown, res: express.Response, _next: unknown) => {
        seen.push(err);
        res.status(418).json({ handled: true });
      }
    );
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const { port } = server.address() as AddressInfo;
    try {
      const res = await fetch(`http://127.0.0.1:${port}${PATH}`);
      expect(res.status).toBe(418);
      expect(seen[0]).toBe(error);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('tRPC lets a HipCustomError propagate with its custom kind', async () => {
    const error = new HipCustomError('paymentRequired', 'Pay first');
    const procedure = toTrpcProcedure(gatedHandler(error).handler as any);
    const rejection = await procedure({ ctx: {}, input: {} }).catch(
      (e: unknown) => e
    );
    expect(rejection).toBe(error);
    expect((rejection as typeof error).kind).toBe('paymentRequired');
  });
});
