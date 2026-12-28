// A responseMeta header whose value is undefined (an optional member of the
// headers type left out) is not sent by any HTTP adapter; the status and the
// other headers (an empty string included) still are.
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import { AddressInfo } from 'node:net';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { toExpressHandler } from '../src/express';
import { toFastifyHandler } from '../src/fastify';
import { toHonoHandler } from '../src/hono';
import { responseHeaders } from '../src/http-adapter';
import { toNextHandler } from '../src/next';

type Headers = { 'Cache-Control': string; 'X-Empty': string; ETag?: string };
const headers: Headers = {
  'Cache-Control': 'no-store',
  'X-Empty': '',
  ETag: undefined,
};

function handler(functional: boolean): any {
  return {
    sanitizeInputs: () => ({}),
    preAuthorize: () => true,
    loadResources: () => ({}),
    finalAuthorize: () => true,
    execute: () => ({ id: 'a' }),
    redactResponse: (u: { id: string }) => ({ id: u.id }),
    responseMeta: functional
      ? () => ({ status: 201, headers })
      : { status: 201, headers },
  };
}

type Sent = { status: number; header: (name: string) => unknown; body: any };

async function viaNext(h: unknown): Promise<Sent> {
  const res = await toNextHandler(h as any)(
    new NextRequest('http://localhost/x')
  );
  return {
    status: res.status,
    header: (n) => res.headers.get(n),
    body: await res.json(),
  };
}

async function viaHono(h: unknown): Promise<Sent> {
  const app = new Hono();
  app.get('/x', toHonoHandler(h as any));
  const res = await app.request('/x');
  return {
    status: res.status,
    header: (n) => res.headers.get(n),
    body: await res.json(),
  };
}

async function viaExpress(h: unknown): Promise<Sent> {
  const app = express();
  // Express's own weak ETag would hide whether responseMeta's was sent.
  app.set('etag', false);
  app.get('/x', toExpressHandler(h as any));
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}/x`);
    return {
      status: res.status,
      header: (n) => res.headers.get(n),
      body: await res.json(),
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function viaFastify(h: unknown): Promise<Sent> {
  const app = fastify();
  app.get('/x', toFastifyHandler(h as any));
  const res = await app.inject({ method: 'GET', url: '/x' });
  return {
    status: res.statusCode,
    header: (n) => res.headers[n.toLowerCase()] ?? null,
    body: res.json(),
  };
}

describe('responseHeaders skips an undefined value', () => {
  it('leaves it out and keeps an empty string', () => {
    expect(responseHeaders(headers as any, undefined)).toEqual({
      'Cache-Control': 'no-store',
      'X-Empty': '',
    });
    expect(Object.keys(responseHeaders(headers as any, undefined))).toEqual([
      'Cache-Control',
      'X-Empty',
    ]);
  });

  it('the etag stage tag is still added', () => {
    expect(responseHeaders(headers as any, '"v1"')).toEqual({
      'Cache-Control': 'no-store',
      'X-Empty': '',
      ETag: '"v1"',
    });
  });
});

describe.each([
  ['Next', viaNext],
  ['Hono', viaHono],
  ['Express', viaExpress],
  ['Fastify', viaFastify],
] as const)('%s adapter: an undefined responseMeta header', (_, send) => {
  it.each([
    ['static', false],
    ['functional', true],
  ] as const)('%s responseMeta: not sent', async (__, functional) => {
    const res = await send(handler(functional));
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: 'a' });
    expect(res.header('etag')).toBeNull();
    expect(res.header('cache-control')).toBe('no-store');
    expect(res.header('x-empty')).toBe('');
  });
});
