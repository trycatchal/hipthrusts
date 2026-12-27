// The lifecycle spreads each stage's result over the context, so a key a
// stage returns REPLACES the context's key of that name (core.ts:
// `{ ...inputsContext, ...preAuthorizeContextOut }`): a preAuthorize that
// returns `inputs` or `ambient` replaces the lifecycle's ctx.inputs /
// ctx.ambient, it doesn't merge into them. The types model that: a later
// stage reads the replacing value only, and a reader of a key the
// replacement lacks gets a sentence that names the replacing stage.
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

describe('a preAuthorize that returns inputs', () => {
  it('replaces ctx.inputs for the stages after it (the cross-org read)', () => {
    // "must be a member of the org asked for; records who asked": the
    // loader's c.inputs.org is undefined at run time, and a Mongo-style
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
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: loadResources reads ctx.inputs.org, but preAuthorize returns inputs without org, and its inputs replaces sanitizeInputs's; return org in preAuthorize's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key">();
    // @ts-expect-error the sentence above
    toExpressHandler(p);
  });
  it('compiles with the rewrite the sentence names', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: {
          ambient: { user: User };
          inputs: { org: string };
        }) =>
          c.ambient.user.org === c.inputs.org && {
            inputs: { ...c.inputs, requestedBy: c.ambient.user.id },
          },
      },
      {
        loadResources: async (c: {
          inputs: { org: string; requestedBy: string };
        }) => ({ list: await find({ org: c.inputs.org }) }),
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
    toExpressHandler(p);
  });
  it('names the stage for execute too', () => {
    const p = HTPipe(
      Front,
      { preAuthorize: () => ({ inputs: { ownerId: 'u' } }) },
      {
        finalAuthorize: () => true,
        execute: (c: { inputs: { org: string; ownerId: string } }) => ({
          ok: c.inputs.org === c.inputs.ownerId,
        }),
        redactResponse: (u: { ok: boolean }) => u,
      }
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: execute reads ctx.inputs.org, but preAuthorize returns inputs without org, and its inputs replaces sanitizeInputs's; return org in preAuthorize's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key">();
  });
  it('gives an inline stage the replacing inputs only', () => {
    const p = HTPipe(Front, {
      preAuthorize: () => ({ inputs: { ownerId: 'u' } }),
    });
    expectTypeOf<
      ContextAt<typeof p, 'loadResources'>['inputs']
    >().toEqualTypeOf<{
      ownerId: string;
    }>();
    HTPipeWithInfer(p, {
      finalAuthorize: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ ownerId: string }>();
        return true;
      },
    });
    HTPipeWithInfer(
      Front,
      { preAuthorize: () => ({ inputs: { ownerId: 'u' } }) },
      {
        loadResources: (c) => {
          expectTypeOf(c.inputs).toEqualTypeOf<{ ownerId: string }>();
          // @ts-expect-error org was replaced
          return { org: c.inputs.org };
        },
      }
    );
  });
  it('replaces only in the members that return it', () => {
    const p = HTPipe(Front, {
      preAuthorize: (c: { inputs: { org: string } }) =>
        c.inputs.org === 'a' ? { inputs: { ownerId: 'u' } } : true,
    });
    expectTypeOf<
      ContextAt<typeof p, 'loadResources'>['inputs']
    >().toEqualTypeOf<{ ownerId: string } | { org: string }>();
  });
});

describe('a preAuthorize that returns ambient', () => {
  it('replaces ctx.ambient for the stages after it', () => {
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
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.ambient.user, but preAuthorize returns ambient without user, and its ambient replaces extractAmbient's; return user in preAuthorize's ambient too (ambient: { ...ctx.ambient, … }), or return it under another key">();
    expectTypeOf<ContextAt<typeof p, 'execute'>['ambient']>().toEqualTypeOf<{
      reqId: string;
    }>();
    HTPipeWithInfer(
      Front,
      { preAuthorize: () => ({ ambient: { reqId: 'r1' } }) },
      {
        finalAuthorize: (c) => {
          expectTypeOf(c.ambient).toEqualTypeOf<{ reqId: string }>();
          // @ts-expect-error user was replaced
          return !c.ambient.user.banned;
        },
      }
    );
  });
});

describe('a loadResources that returns inputs', () => {
  it('replaces ctx.inputs too', () => {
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
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.inputs.org, but loadResources returns inputs without org, and its inputs replaces sanitizeInputs's; return org in loadResources's inputs too (inputs: { ...ctx.inputs, … }), or return it under another key">();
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

describe('a define*Handler stage', () => {
  it("reads the replacing inputs only, as the pipe's stages do", () => {
    defineExpressHandler({
      sanitizeInputs: (u: { query: { org?: string } }) => ({
        org: String(u.query.org),
      }),
      preAuthorize: () => ({ inputs: { requestedBy: 'u' } }),
      loadResources: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ requestedBy: string }>();
        return { doc: { title: 't' } };
      },
      finalAuthorize: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ requestedBy: string }>();
        // a later stage's key replaces an earlier one's
        expectTypeOf(c.doc).toEqualTypeOf<{ title: string }>();
        return { doc: { id: 1 } };
      },
      execute: (c) => {
        expectTypeOf(c.doc).toEqualTypeOf<{ id: number }>();
        return { ok: true };
      },
      redactResponse: (u) => u,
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
  it('checks ctx.inputs against the stage that replaced it', () => {
    withDefaultImplementations(
      // @ts-expect-error HipDepNotMet<'loadResources', 'inputs'>
      null! as Cfg<{ inputs: { requestedBy: string } }>
    );
    withDefaultImplementations(
      null! as Cfg<{ inputs: { org: string; by: string } }>
    );
    withDefaultImplementations(null! as Cfg<boolean>);
  });
});

describe('a defineTrpcProcedure stage', () => {
  it('reads the replacing inputs only', () => {
    defineTrpcProcedure({
      sanitizeInputs: (u: { org: string }) => u,
      preAuthorize: () => ({ inputs: { requestedBy: 'u' } }),
      finalAuthorize: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ requestedBy: string }>();
        return true;
      },
      execute: () => 1,
      redactResponse: (u) => u,
    });
  });
});
