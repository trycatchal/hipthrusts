// Type-level tests: redactResponse is synchronous, so a redactor that
// returns a Promise (or may: `value | Promise<value>`) is a compile error on
// every authoring path, with one sentence. (At run time the lifecycle
// answers its Promise with a 500: test/sync-stages.test.ts and
// test/trpc.test.ts.) A generic factory whose redactor returns a schema's
// generic output still compiles: see test/sync-preauthorize.test-d.ts.
import { describe, it } from 'vitest';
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
    // @ts-expect-error - redactResponse returns a Promise, but it runs synchronously (the lifecycle answers a Promise with a 500); return the redacted value itself; do the async work in execute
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
    // @ts-expect-error - redactResponse may return a Promise, but it runs synchronously (the lifecycle answers a Promise with a 500); return the redacted value itself; do the async work in execute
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
