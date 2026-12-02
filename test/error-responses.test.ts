// Error status + headers on the wire, through each real HTTP framework:
// a HipError's own headers reach the error response, reserved headers and
// HipInternal's never do, and the handler's success responseMeta headers are
// never applied to an error.
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import { AddressInfo } from 'node:net';
import { describe, expect, it, vi } from 'vitest';
import {
  HipConflict,
  HipError,
  HipInternal,
  HipTooManyRequests,
  HipUnauthorized,
} from '../src/errors';
import { toExpressHandler } from '../src/express';
import { toFastifyHandler } from '../src/fastify';
import { toHonoHandler } from '../src/hono';
import { toNextHandler } from '../src/next';

interface WireResponse {
  status: number;
  header: (name: string) => string | null;
  body: unknown;
}

type Adapter = (handler: Record<string, unknown>) => Promise<WireResponse>;

const PATH = '/limited';

const adapters: Record<string, Adapter> = {
  express: async (handler) => {
    const app = express();
    app.get(PATH, toExpressHandler(handler as any));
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
  hono: async (handler) => {
    const app = new Hono();
    app.get(PATH, toHonoHandler(handler as any));
    const res = await app.request(PATH);
    return {
      status: res.status,
      header: (name) => res.headers.get(name),
      body: await res.json(),
    };
  },
  fastify: async (handler) => {
    const app = fastify();
    app.get(PATH, toFastifyHandler(handler as any));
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
  next: async (handler) => {
    const res = await toNextHandler(handler as any)(
      new NextRequest(`http://localhost${PATH}`)
    );
    return {
      status: res.status,
      header: (name) => res.headers.get(name),
      body: await res.json(),
    };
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
  (_name, serve) => {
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

    it('uses a subclass-declared status', async () => {
      class HipLocked extends HipError {
        public readonly kind = 'conflict';
        public static readonly status = 423;
      }
      const { handler } = gatedHandler(new HipLocked('Locked'));
      const res = await serve(handler);
      expect(res.status).toBe(423);
      expect(res.body).toEqual({ error: 'Locked' });
    });

    it('never sends Set-Cookie and keeps Content-Type JSON, even if a subclass smuggles them in', async () => {
      const error = new HipConflict('nope');
      Object.defineProperty(error, 'headers', {
        value: {
          'Set-Cookie': 'session=stolen',
          'Content-Type': 'text/html',
          'X-Ok': 'yes',
        },
      });
      const { handler } = gatedHandler(error);
      const res = await serve(handler);
      expect(res.status).toBe(409);
      expect(res.header('set-cookie')).toBeNull();
      expect(res.header('content-type')).toMatch(/^application\/json/);
      expect(res.header('x-ok')).toBe('yes');
      expect(res.body).toEqual({ error: 'nope' });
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
