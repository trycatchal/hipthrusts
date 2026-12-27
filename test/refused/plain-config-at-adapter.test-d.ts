// Refused: an object given to an adapter (toExpressHandler, toHonoHandler,
// toFastifyHandler, toNextHandler, toTrpcProcedure, their factories) that
// is not a pipe: a config written as a literal or declared, a pipe with a
// stage replaced, added or left out by a spread or Object.assign. Refused
// since 1.5.0: each of those needed its own type checks (an unannotated
// stage of a literal was typed any, so a read of a key no stage provides
// compiled, and an authorizer reading it passed everyone). The adapters
// take only HTPipe, HTPipeWithInfer and finishPipe results, and
// define*Handler / defineTrpcProcedure results, which are pipes.
//
// The cases below are valid code (1.4.0 compiles them). The refusal
// rejects each with its sentence, "hipthrusts: pass a pipe to the adapter,
// not an object: …". The rewrite: wrap the config in the adapter's define
// function, defineExpressHandler({ … }) (or in HTPipe(config) if its
// stages are annotated); override a stage with HTPipeWithInfer(pipe,
// { stage: … }), which types it from the pipe before it.
//
// Also here: a define*Handler result adapted inside a generic function
// whose type parameter its checks depend on, which 1.4.0 compiled, as its
// define*Handler result was typed as any config; it is refused as such an
// HTPipe result is (unchecked-handler). The rewrite: return the pipe, and
// adapt it where its types are concrete.
//
// Each line a refusal rejects ends with `// refused: <id>`.

import { describe, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
import { toFastifyHandler } from '../../src/fastify.js';
import { toHonoHandler } from '../../src/hono.js';
import { makeNextHandlerFactory, toNextHandler } from '../../src/next.js';
import { toTrpcProcedure } from '../../src/trpc.js';

const Pipe = HTPipe(
  {
    sanitizeInputs: (u: { params: { id?: string } }) => ({
      id: String(u.params.id),
    }),
  },
  { preAuthorize: () => ({ user: { id: 'u' } }), finalAuthorize: () => true },
  { execute: () => ({ ok: 1 }), redactResponse: (u: { ok: number }) => u }
);
const Rest = {
  sanitizeInputs: (u: { query: { o?: string } }) => ({ o: u.query.o }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => ({ ok2: u.ok }),
};

describe('a config given to an adapter', () => {
  it('declared', () => {
    // prettier-ignore
    toExpressHandler(Rest); // refused: plain-config-at-adapter
    // prettier-ignore
    toHonoHandler(Rest); // refused: plain-config-at-adapter
    // prettier-ignore
    toFastifyHandler(Rest); // refused: plain-config-at-adapter
    // prettier-ignore
    toNextHandler(Rest); // refused: plain-config-at-adapter
    // prettier-ignore
    toTrpcProcedure(Rest); // refused: plain-config-at-adapter
    // prettier-ignore
    makeNextHandlerFactory({})(Rest); // refused: plain-config-at-adapter
    const route = { description: 'get thing', handler: Rest };
    // prettier-ignore
    toExpressHandler(route.handler); // refused: plain-config-at-adapter
  });
  it('as a literal, annotated or not', () => {
    // prettier-ignore
    toExpressHandler({ // refused: plain-config-at-adapter
      ...Rest,
      loadResources: (): { principal: boolean } | {} => ({}),
      finalAuthorize: (c: { principal?: boolean }) => c.principal === true,
    });
    // prettier-ignore
    toExpressHandler({ // refused: plain-config-at-adapter
      ...Rest,
      responseMeta: (c: { response: { ok2: boolean }; ok: boolean }) => ({
        headers: { 'x-u': String(c.response.ok2 && c.ok) },
      }),
    });
    // prettier-ignore
    toExpressHandler({ // refused: plain-config-at-adapter
      sanitizeInputs: (u: { query: { o?: string } }) => ({ o: u.query.o }),
      preAuthorize: (c) => c.inputs.o !== 'x',
      finalAuthorize: () => true,
      execute: () => ({ ok: 1 }),
      redactResponse: (u) => ({ ok: u?.ok }),
    });
    // prettier-ignore
    toExpressHandler({ ...Rest, execute: (c) => ({ ok: c !== undefined }) }); // refused: plain-config-at-adapter +follow-on
  });
  it('a pipe with a stage replaced, by a spread or Object.assign', () => {
    // prettier-ignore
    toExpressHandler({ // refused: plain-config-at-adapter
      ...Pipe,
      execute: (c) => ({ id: c.inputs.id }),
      redactResponse: (u: { id: string }) => u,
    });
    // prettier-ignore
    toExpressHandler({ // refused: plain-config-at-adapter
      ...Pipe,
      finalAuthorize: (c) => c.user.id !== '',
    });
    // prettier-ignore
    toExpressHandler({ // refused: plain-config-at-adapter
      ...Pipe,
      finalAuthorize: (c: { user: { id: string } }) => c.user.id !== '',
    });
    // prettier-ignore
    toExpressHandler(Object.assign({}, Pipe, { execute: () => ({ ok: 2 }) })); // refused: plain-config-at-adapter
  });
  it('a config typed with an index signature', () => {
    type Cfg<Pre> = { [k: string]: unknown } & {
      sanitizeInputs: (u: unknown) => { org: string };
      preAuthorize: () => Pre;
      loadResources: (c: { inputs: { org: string } }) => { list: string[] };
      finalAuthorize: () => boolean;
      execute: (c: { list: string[] }) => string[];
      redactResponse: (u: string[]) => string[];
    };
    // prettier-ignore
    toExpressHandler(null! as Cfg<{ inputs: { org: string; by: string } }>); // refused: plain-config-at-adapter
    // prettier-ignore
    toExpressHandler(null! as Cfg<boolean>); // refused: plain-config-at-adapter
  });
});

describe('a define*Handler result adapted in a generic function', () => {
  it('whose checks depend on its type parameter', () => {
    function crud<TDoc extends object>(load: () => Promise<TDoc>) {
      // prettier-ignore
      return toExpressHandler(
        defineExpressHandler({ // refused: unchecked-handler
          sanitizeInputs: (unsafe: any) => unsafe,
          preAuthorize: () => true,
          loadResources: async () => ({ doc: await load() }),
          finalAuthorize: () => true,
          execute: (ctx) => ctx.doc,
          redactResponse: (doc) => doc,
        })
      );
    }
    function loader<T extends object>(load: () => T) {
      // prettier-ignore
      return toExpressHandler(
        defineExpressHandler({ ...Rest, loadResources: () => load() }) // refused: unchecked-handler
      );
    }
    void crud;
    void loader;
  });
});
