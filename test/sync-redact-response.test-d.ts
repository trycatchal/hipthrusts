// Type-level tests: redactResponse is synchronous, so a redactor that
// returns a Promise (or may: `value | Promise<value>`) is a compile error on
// every authoring path, with one sentence. (At run time the lifecycle
// answers its Promise with a 500: test/sync-stages.test.ts and
// test/trpc.test.ts.) A generic factory whose redactor returns a schema's
// generic output still compiles: see test/sync-preauthorize.test-d.ts.
import { describe, it } from 'vitest';
import { z } from 'zod';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  stagesAfter,
} from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineFastifyHandler, toFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler, toHonoHandler } from '../src/hono.js';
import { defineNextHandler, toNextHandler } from '../src/next.js';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc.js';
import { htZodFactory } from '../src/zod.js';

const { RedactResponseWithZod } = htZodFactory();

type Row = { id: string; secret: string };
declare const row: Row;
declare const maybe: (u: Row) => { id: string } | Promise<{ id: string }>;
declare const thenable: (u: Row) => PromiseLike<{ id: string }>;

const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => true },
  { finalAuthorize: () => true }
);
const Ok = HTPipeWithInfer(Base, {
  execute: () => row,
  redactResponse: (u) => ({ id: u.id }),
});
const stages = {
  sanitizeInputs: (i: unknown) => ({ id: String(i) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => row,
};

describe('an async redactResponse', () => {
  it('is refused by HTPipeWithInfer, HTPipe, finishPipe and stagesAfter', () => {
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously (the lifecycle answers it with a 500); return the redacted value itself; do the async work in execute
    HTPipeWithInfer(Base, {
      execute: () => row,
      redactResponse: async (u) => ({ id: u.id }),
    });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipe(Base, {
      execute: () => row,
      redactResponse: async (u: Row) => ({ id: u.id }),
    });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    finishPipe(Base, {
      execute: () => row,
      redactResponse: async (u) => ({ id: u.id }),
    });
    HTPipe(
      Base,
      // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
      stagesAfter(Base, {
        execute: () => row,
        redactResponse: async (u) => ({ id: u.id }),
      })
    );
    // any thenable
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipe(Base, { execute: () => row, redactResponse: thenable });
  });

  it('is refused when it may return one (value | Promise<value>)', () => {
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously (the lifecycle answers it with a 500); return the redacted value itself; do the async work in execute
    HTPipe(Base, { execute: () => row, redactResponse: maybe });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipeWithInfer(Base, {
      execute: () => row,
      redactResponse: (u) =>
        u.id ? { id: u.id } : Promise.resolve({ id: '' }),
    });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    finishPipe(Base, { execute: () => row, redactResponse: maybe });
  });

  it('is refused in a chain of redactors, first or last', () => {
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipeWithInfer(Ok, { redactResponse: async (u) => ({ n: u.id }) });
    HTPipe(
      Base,
      { execute: () => row },
      // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
      { redactResponse: async (u: Row) => ({ id: u.id }) },
      { redactResponse: (u: { id: string }) => ({ n: u.id }) }
    );
  });

  it('is refused by every define function', () => {
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    defineExpressHandler({ ...stages, redactResponse: async (u) => u.id });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    defineFastifyHandler({ ...stages, redactResponse: async (u) => u.id });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    defineHonoHandler({ ...stages, redactResponse: async (u) => u.id });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    defineNextHandler({ ...stages, redactResponse: async (u) => u.id });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    defineTrpcProcedure({ ...stages, redactResponse: maybe });
  });

  it('is refused by every adapter, also from a generic wrapper', () => {
    // (the wrapper's own HTPipe call can't check its type parameter's
    // fragment: the adapter does, once it is concrete)
    const wrap = <T extends object>(tail: T) => HTPipe(Base, tail);
    const Wrapped = wrap({
      execute: () => row,
      redactResponse: async (u: Row) => ({ id: u.id }),
    });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toExpressHandler(Wrapped);
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toFastifyHandler(Wrapped);
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toHonoHandler(Wrapped);
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toNextHandler(Wrapped);
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    toTrpcProcedure(wrap({ execute: () => row, redactResponse: maybe }));
    // and the sync one is accepted
    toExpressHandler(
      wrap({ execute: () => row, redactResponse: (u: Row) => ({ id: u.id }) })
    );
  });

  it('is refused when chained before another one in a generic wrapper', () => {
    // (the composed redactor's type is the last one's: the earlier async
    // one is recorded in the pipe's state)
    const wrapRed = <T extends object>(tail: T) =>
      HTPipe(Base, { execute: () => row }, tail, {
        redactResponse: (_: unknown) => ({ ok: true }),
      });
    const Chained = wrapRed({ redactResponse: async () => ({ id: 'x' }) });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toTrpcProcedure(Chained);
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toExpressHandler(Chained);
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipeWithInfer(Chained, { etag: () => 'v1' });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    toTrpcProcedure(wrapRed({ redactResponse: maybe }));
    // and a sync one is accepted
    toTrpcProcedure(wrapRed({ redactResponse: (u: Row) => ({ id: u.id }) }));
    // (still when a spread or Object.assign adds another stage, which
    // re-reads the pipe's state from its members)
    const load = { loadResources: () => ({ n: 1 }) };
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toExpressHandler({ ...Chained, ...load });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toTrpcProcedure({ ...Chained, ...load });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipe({ ...Chained, ...load });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipeWithInfer({ ...Chained, ...load }, { etag: () => 'v1' });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    defineExpressHandler({ ...Chained, ...load });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toExpressHandler(Object.assign({}, Chained, load));
    // (and when it replaces execute with one of the same type)
    const Free = HTPipe({
      sanitizeInputs: (_u: unknown) => ({}),
      preAuthorize: () => true,
      finalAuthorize: () => true,
    });
    const wrapOne = <T extends object>(tail: T) =>
      HTPipe(Free, { execute: () => row }, tail, {
        redactResponse: (_: unknown) => ({ ok: true }),
      });
    const One = wrapOne({ redactResponse: async () => ({ id: 'x' }) });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toExpressHandler({ ...One, execute: () => row });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    toTrpcProcedure({ ...One, execute: () => row });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipe({ ...One, execute: () => row });
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously
    HTPipeWithInfer({ ...One, execute: () => row }, { etag: () => 'v1' });
    // (and leaving the composed redactor out for a sync one drops it)
    const { redactResponse: _r, ...rest } = Chained;
    toExpressHandler(
      HTPipeWithInfer(rest, { redactResponse: (u) => ({ id: u.id }) })
    );
  });

  it('is refused when a member of its union return type is a thenable', () => {
    const mixed = (): { id: string } | { then(): void; extra: string } => ({
      id: 'x',
    });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipe(Base, { execute: () => row, redactResponse: mixed });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    defineTrpcProcedure({ ...stages, redactResponse: mixed });
    // (a then that isn't a method is no thenable)
    toTrpcProcedure(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (): { id: string } | { then: string } => ({ id: 'x' }),
      })
    );
  });

  it('is refused when a Promise sits beside a member that {} fits', () => {
    // (an empty, weak, object or index-signature member: {} fits the
    // union, but its Promise member is still returned)
    const partial = (u: Row): Partial<Row> | Promise<Partial<Row>> => u;
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipe(Base, { execute: () => row, redactResponse: partial });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipeWithInfer(Base, { execute: () => row, redactResponse: partial });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    defineExpressHandler({ ...stages, redactResponse: partial });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    defineTrpcProcedure({ ...stages, redactResponse: partial });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipe(Base, {
      execute: () => row,
      redactResponse: (u: Row): {} | Promise<Row> => u,
    });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipe(Base, {
      execute: () => row,
      redactResponse: (u: Row): object | Promise<Row> => u,
    });
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipe(Base, {
      execute: () => row,
      redactResponse: (u: Row): Record<string, unknown> | Promise<Row> => u,
    });
    // (and {}, object or an index signature alone is no Promise)
    toTrpcProcedure(
      HTPipe(Base, { execute: () => row, redactResponse: (u: Row): {} => u })
    );
    toTrpcProcedure(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (u: Row): object => u,
      })
    );
    toTrpcProcedure(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (u: Row): Record<string, unknown> => u,
      })
    );
    toExpressHandler(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (u: Row): Partial<Row> => u,
      })
    );
    // (nor is an index signature whose values may be functions, as
    // Record<string, any>, alone or chained before another redactor)
    toTrpcProcedure(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (u: Row): Record<string, any> => u,
      })
    );
    toTrpcProcedure(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (): Record<string, () => void> => ({}),
      })
    );
    toExpressHandler(
      HTPipe(
        Base,
        { execute: () => row },
        { redactResponse: (u: Row): Record<string, any> => u },
        { redactResponse: (_: unknown) => ({ ok: true }) }
      )
    );
    toTrpcProcedure(
      HTPipe(
        Base,
        { execute: () => row },
        RedactResponseWithZod(z.record(z.string(), z.any()))
      )
    );
    toTrpcProcedure(
      HTPipe(
        Base,
        { execute: () => row },
        RedactResponseWithZod(z.object({}).catchall(z.any()))
      )
    );
    // (but a declared then method beside it is)
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously
    HTPipe(Base, {
      execute: () => row,
      redactResponse: (): Record<string, any> & { then(): void } =>
        ({}) as never,
    });
  });

  it('leaves a sync redactor, and one typed unknown, any or never, alone', () => {
    toExpressHandler(Ok);
    toTrpcProcedure(
      HTPipe(Base, { execute: () => row, redactResponse: (): unknown => 1 })
    );
    toTrpcProcedure(
      HTPipe(Base, { execute: () => row, redactResponse: (u: any): any => u })
    );
    toTrpcProcedure(
      HTPipe(Base, {
        execute: () => row,
        redactResponse: (): never => {
          throw new Error('x');
        },
      })
    );
    // (execute may be async)
    toExpressHandler(
      HTPipeWithInfer(Base, {
        execute: async () => row,
        redactResponse: (u) => ({ id: u.id }),
      })
    );
  });
});
