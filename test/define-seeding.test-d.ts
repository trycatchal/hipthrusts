// A define function types its handler's first stages from its adapter
// (DefineFn<Raw, Canon>): an unannotated extractAmbient gets the raw
// request (Raw), an unannotated extractInputs the canonical inputs
// (Canon), and an unannotated sanitizeInputs what extractInputs returns
// (X), or the canonical inputs when there is no extractInputs. One block
// per adapter, so that seeding one slot with another's type is caught.
import { describe, expectTypeOf, it } from 'vitest';
import {
  defineExpressHandler,
  toExpressHandler,
  type ExpressRaw,
  type ExpressRawInputs,
} from '../src/express.js';
import {
  defineFastifyHandler,
  toFastifyHandler,
  type FastifyRaw,
} from '../src/fastify.js';
import { defineHonoHandler, toHonoHandler, type HonoRaw } from '../src/hono.js';
import { defineNextHandler, toNextHandler, type NextRaw } from '../src/next.js';
import {
  defineTrpcProcedure,
  toTrpcProcedure,
  type TrpcRaw,
} from '../src/trpc.js';
import type { HttpRawInputs } from '../src/http-adapter.js';

const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u: number) => u,
};

describe('defineExpressHandler', () => {
  it('seeds extractAmbient with Raw, extractInputs with Canon, sanitizeInputs with X', () => {
    toExpressHandler(
      defineExpressHandler({
        extractAmbient: (raw) => {
          expectTypeOf(raw).toEqualTypeOf<ExpressRaw>();
          return { ua: raw.req.headers['user-agent'] };
        },
        extractInputs: (c) => {
          expectTypeOf(c).toEqualTypeOf<ExpressRawInputs>();
          return { q: c.query };
        },
        sanitizeInputs: (i) => {
          // @ts-expect-error - extractInputs' output, not the canonical inputs
          void i.query;
          return { id: String(i.q) };
        },
        ...Rest,
      })
    );
    toExpressHandler(
      defineExpressHandler({
        sanitizeInputs: (i) => {
          expectTypeOf(i).toEqualTypeOf<ExpressRawInputs>();
          return { id: String(i.params) };
        },
        ...Rest,
      })
    );
  });
});

describe('defineFastifyHandler', () => {
  it('seeds extractAmbient with Raw, extractInputs with Canon, sanitizeInputs with X', () => {
    toFastifyHandler(
      defineFastifyHandler({
        extractAmbient: (raw) => {
          expectTypeOf(raw).toEqualTypeOf<FastifyRaw>();
          return {};
        },
        extractInputs: (c) => {
          expectTypeOf(c).toEqualTypeOf<HttpRawInputs>();
          return { q: c.query };
        },
        sanitizeInputs: (i) => {
          // @ts-expect-error - extractInputs' output, not the canonical inputs
          void i.query;
          return { id: String(i.q) };
        },
        ...Rest,
      })
    );
    toFastifyHandler(
      defineFastifyHandler({
        sanitizeInputs: (i) => {
          expectTypeOf(i).toEqualTypeOf<HttpRawInputs>();
          return { id: String(i.params) };
        },
        ...Rest,
      })
    );
  });
});

describe('defineHonoHandler', () => {
  it('seeds extractAmbient with Raw, extractInputs with Canon, sanitizeInputs with X', () => {
    toHonoHandler(
      defineHonoHandler({
        extractAmbient: (raw) => {
          expectTypeOf(raw).toEqualTypeOf<HonoRaw>();
          return {};
        },
        extractInputs: (c) => {
          expectTypeOf(c).toEqualTypeOf<HttpRawInputs>();
          return { q: c.query };
        },
        sanitizeInputs: (i) => {
          // @ts-expect-error - extractInputs' output, not the canonical inputs
          void i.query;
          return { id: String(i.q) };
        },
        ...Rest,
      })
    );
    toHonoHandler(
      defineHonoHandler({
        sanitizeInputs: (i) => {
          expectTypeOf(i).toEqualTypeOf<HttpRawInputs>();
          return { id: String(i.params) };
        },
        ...Rest,
      })
    );
  });
});

describe('defineNextHandler', () => {
  it('seeds extractAmbient with Raw, extractInputs with Canon, sanitizeInputs with X', () => {
    toNextHandler(
      defineNextHandler({
        extractAmbient: (raw) => {
          expectTypeOf(raw).toEqualTypeOf<NextRaw>();
          return {};
        },
        extractInputs: (c) => {
          expectTypeOf(c).toEqualTypeOf<HttpRawInputs>();
          return { q: c.query };
        },
        sanitizeInputs: (i) => {
          // @ts-expect-error - extractInputs' output, not the canonical inputs
          void i.query;
          return { id: String(i.q) };
        },
        ...Rest,
      })
    );
    toNextHandler(
      defineNextHandler({
        sanitizeInputs: (i) => {
          expectTypeOf(i).toEqualTypeOf<HttpRawInputs>();
          return { id: String(i.params) };
        },
        ...Rest,
      })
    );
  });
});

describe('defineTrpcProcedure', () => {
  it('seeds extractAmbient with Raw, extractInputs with Canon, sanitizeInputs with X', () => {
    toTrpcProcedure(
      defineTrpcProcedure({
        extractAmbient: (raw) => {
          expectTypeOf(raw).toEqualTypeOf<TrpcRaw>();
          return {};
        },
        extractInputs: (c) => {
          // (tRPC's canonical inputs are the procedure's input, unknown)
          expectTypeOf(c).toEqualTypeOf<unknown>();
          return { q: c };
        },
        sanitizeInputs: (i) => {
          expectTypeOf(i.q).toEqualTypeOf<unknown>();
          return { id: String(i.q) };
        },
        ...Rest,
      })
    );
    toTrpcProcedure(
      defineTrpcProcedure({
        sanitizeInputs: (i) => {
          expectTypeOf(i).toEqualTypeOf<unknown>();
          return { id: String(i) };
        },
        ...Rest,
      })
    );
  });
});
