// The lifecycle spreads each stage's result over the context, so a key a
// stage returns REPLACES the context's key of that name (core.ts:
// `{ ...inputsContext, ...preAuthorizeContextOut }`). `inputs`, `ambient`
// and `defer` are the lifecycle's own: a preAuthorize, loadResources or
// finalAuthorize result with one of them is refused, with a sentence that
// names the stage and the key (and fails with a 500 at run time); execute's
// result may hold them, since it is response data, but they don't replace
// the lifecycle's on the final context responseMeta reads. Before, a
// returned inputs / ambient replaced the lifecycle's; the valid cases of
// that are kept in test/refused/reserved-key.test-d.ts.
// (stage-result-replaces.test.ts checks the runtime side.)
import { describe, expectTypeOf, it } from 'vitest';
import {
  HTPipe,
  HTPipeWithInfer,
  withDefaultImplementations,
} from '../src/index.js';
import type { ContextAt, HipAdapterGate } from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineTrpcProcedure } from '../src/trpc.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

type User = { id: string; org: string; banned: boolean };
type Doc = { org: string; title: string };
declare const find: (f: { org?: string }) => Promise<Doc[]>;

const Front = HTPipe(
  { extractAmbient: (): { user: User } => ({ user: null! }) },
  {
    sanitizeInputs: (u: { query: { org?: string } }) => ({
      org: String(u.query.org),
    }),
  }
);
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

type Reserved<
  S extends string,
  K extends string,
> = `hipthrusts: ${S} contributes ctx.${K}, but that key is reserved by the lifecycle; rename it`;

describe('a preAuthorize that returns inputs', () => {
  it('is refused, naming the stage (it replaced ctx.inputs: the cross-org read)', () => {
    // "must be a member of the org asked for; records who asked": the
    // loader's c.inputs.org was undefined at run time, and a Mongo-style
    // filter { org: undefined } matches every org's documents
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: {
          ambient: { user: User };
          inputs: { org: string };
        }) =>
          c.ambient.user.org === c.inputs.org && {
            inputs: { requestedBy: c.ambient.user.id },
          },
      },
      {
        loadResources: async (c: { inputs: { org: string } }) => ({
          list: await find({ org: c.inputs.org }),
        }),
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'inputs'>
    >();
    // @ts-expect-error the sentence above
    toExpressHandler(p);
  });
  it('is refused when it keeps every key read, too', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: { inputs: { org: string } }) => ({
          inputs: { ...c.inputs, requestedBy: 'u' },
        }),
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'inputs'>
    >();
  });
  it('compiles with the rewrite: the addition under a key of its own', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: {
          ambient: { user: User };
          inputs: { org: string };
        }) =>
          c.ambient.user.org === c.inputs.org && {
            requestedBy: c.ambient.user.id,
          },
      },
      {
        loadResources: async (c: {
          inputs: { org: string };
          requestedBy: string;
        }) => ({ list: await find({ org: c.inputs.org }), by: c.requestedBy }),
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
    toExpressHandler(p);
  });
  it('gives an inline stage the sanitized inputs', () => {
    const p = HTPipe(Front, { preAuthorize: () => ({ ownerId: 'u' }) });
    expectTypeOf<
      ContextAt<typeof p, 'loadResources'>['inputs']
    >().toEqualTypeOf<{ org: string }>();
  });
  it('is refused when only some members return it', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: { inputs: { org: string } }) =>
          c.inputs.org === 'a' ? { inputs: { ownerId: 'u' } } : true,
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'inputs'>
    >();
  });
});

describe('a preAuthorize that returns ambient', () => {
  it('is refused, naming the stage', () => {
    const p = HTPipe(
      Front,
      { preAuthorize: () => ({ ambient: { reqId: 'r1' } }) },
      {
        finalAuthorize: (c: { ambient: { user: User } }) =>
          !c.ambient.user.banned,
        execute: () => ({ ok: true }),
        redactResponse: (u: { ok: boolean }) => u,
      }
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'ambient'>
    >();
    // @ts-expect-error the sentence above
    toExpressHandler(p);
  });
});

describe('a loadResources that returns inputs', () => {
  it('is refused too', () => {
    const p = HTPipe(
      Front,
      { preAuthorize: () => true },
      { loadResources: () => ({ inputs: { reqId: 'r1' } }) },
      {
        finalAuthorize: (c: { inputs: { org: string } }) => c.inputs.org !== '',
        execute: () => ({ ok: true }),
        redactResponse: (u: { ok: boolean }) => u,
      }
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<
      Reserved<'loadResources', 'inputs'>
    >();
  });
});

describe("execute's result keys in responseMeta's context", () => {
  it('replace the stages before it, also when an etag may answer 304', () => {
    const base = {
      sanitizeInputs: () => ({}),
      preAuthorize: () => true,
      loadResources: () => ({ doc: { org: 'a', title: 't' } as Doc }),
      finalAuthorize: () => true,
      execute: () => ({ doc: 'a string now' }),
      redactResponse: (u: { doc: string }) => u,
    };
    const meta = (c: { doc: Doc }) => ({ headers: { 'x-title': c.doc.title } });
    const p = HTPipe(base, { responseMeta: meta });
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<'hipthrusts: responseMeta reads ctx.doc as an object, but the stages before responseMeta provide it as string'>();
    const q = HTPipe(base, { etag: () => 'v1', responseMeta: meta });
    expectTypeOf<
      Msg<typeof q>
    >().toEqualTypeOf<'hipthrusts: responseMeta reads ctx.doc as an object, but the stages before responseMeta provide it as string'>();
    // (either one: the 304 context has the loader's doc)
    const ok = HTPipe(base, {
      etag: () => 'v1',
      responseMeta: (c: { doc: Doc | string }) => ({
        headers: { 'x-t': typeof c.doc === 'string' ? c.doc : c.doc.title },
      }),
    });
    expectTypeOf<Msg<typeof ok>>().toEqualTypeOf<'ok'>();
  });
  it('replace the stages before it in an inline responseMeta', () => {
    HTPipeWithInfer(
      {
        sanitizeInputs: () => ({}),
        preAuthorize: () => true,
        loadResources: () => ({ doc: { org: 'a', title: 't' } as Doc }),
        finalAuthorize: () => true,
      },
      {
        execute: () => ({ doc: 'a string now', response: 5 }),
        redactResponse: (u: { doc: string }) => ({ n: u.doc.length }),
        responseMeta: (c) => {
          expectTypeOf(c.doc).toEqualTypeOf<string>();
          expectTypeOf(c.response).toEqualTypeOf<{ n: number }>();
          return {};
        },
      }
    );
  });
});

describe("execute's inputs / ambient in responseMeta's context", () => {
  it("don't replace the lifecycle's (responseMeta reads the sanitized inputs)", () => {
    HTPipeWithInfer(Front, {
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => ({ inputs: ['a', 'b'], ambient: 7, ok: true }),
      redactResponse: (u: { inputs: string[]; ok: boolean }) => u,
      responseMeta: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ org: string }>();
        expectTypeOf(c.ambient).toEqualTypeOf<{ user: User }>();
        expectTypeOf(c.response.inputs).toEqualTypeOf<string[]>();
        return { headers: { 'x-org': c.inputs.org } };
      },
    });
    const p = HTPipe(
      Front,
      {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => ({ inputs: 1, ok: true }),
        redactResponse: (u: { ok: boolean }) => u,
      },
      {
        responseMeta: (c: { inputs: { org: string } }) => ({
          headers: { 'x-org': c.inputs.org },
        }),
      }
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
    toExpressHandler(p);
  });
});

describe('a define*Handler stage', () => {
  it('may not return inputs / ambient', () => {
    defineExpressHandler({
      sanitizeInputs: (u: { query: { org?: string } }) => ({
        org: String(u.query.org),
      }),
      // a later stage's key replaces an earlier one's
      preAuthorize: () => ({ doc: 'early' }),
      loadResources: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ org: string }>();
        expectTypeOf(c.doc).toEqualTypeOf<string>();
        return { doc: { title: 't' } };
      },
      finalAuthorize: (c) => {
        expectTypeOf(c.doc).toEqualTypeOf<{ title: string }>();
        return { doc: { id: 1 } };
      },
      execute: (c) => {
        expectTypeOf(c.doc).toEqualTypeOf<{ id: number }>();
        return { ok: true };
      },
      redactResponse: (u) => u,
    });
    // @ts-expect-error - hipthrusts: preAuthorize contributes ctx.inputs, but that key is reserved by the lifecycle …
    defineExpressHandler({
      sanitizeInputs: (u: { query: { org?: string } }) => ({
        org: String(u.query.org),
      }),
      preAuthorize: () => ({ inputs: { requestedBy: 'u' } }),
      finalAuthorize: () => true,
      execute: () => ({ ok: true }),
      redactResponse: (u: { ok: boolean }) => u,
    });
    // @ts-expect-error - hipthrusts: preAuthorize contributes ctx.inputs, but that key is reserved by the lifecycle …
    defineTrpcProcedure({
      sanitizeInputs: (u: { org: string }) => u,
      preAuthorize: () => ({ inputs: { requestedBy: 'u' } }),
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (u: number) => u,
    });
  });
});

describe('a config whose state the types cannot read (an index signature)', () => {
  type Cfg<Pre> = { [k: string]: unknown } & {
    sanitizeInputs: (u: unknown) => { org: string };
    preAuthorize: () => Pre;
    loadResources: (c: { inputs: { org: string } }) => { list: string[] };
    finalAuthorize: () => boolean;
    execute: (c: { list: string[] }) => string[];
    redactResponse: (u: string[]) => string[];
  };
  // (at a core entry point: an adapter takes only a pipe, and HTPipe
  // refuses an index-signature fragment; the adapter cases are in
  // test/refused/plain-config-at-adapter.test-d.ts)
  it('refuses a preAuthorize that returns inputs', () => {
    withDefaultImplementations(
      // @ts-expect-error HipReservedContextKey<'preAuthorize', 'inputs'>
      null! as Cfg<{ inputs: { requestedBy: string } }>
    );
    withDefaultImplementations(
      // @ts-expect-error HipReservedContextKey<'preAuthorize', 'inputs'>
      null! as Cfg<{ inputs: { org: string; by: string } }>
    );
    withDefaultImplementations(null! as Cfg<boolean>);
  });
});
