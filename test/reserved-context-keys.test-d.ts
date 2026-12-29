// `inputs` and `ambient` are reserved by the lifecycle, as `defer` is: a
// preAuthorize, loadResources or finalAuthorize result with one of them is
// a compile error at every entry point (the lifecycle answers a 500 for one
// that slips past the types, see reserved-context-keys.test.ts). Stages
// that read ctx.inputs / ctx.ambient, the stages that produce them
// (extractAmbient, sanitizeInputs), and execute's result, which is response
// data, are unaffected.
import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  LoadResources,
  LoadResourcesTo,
  stagesAfter,
} from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineFastifyHandler } from '../src/fastify.js';
import { defineTrpcProcedure } from '../src/trpc.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
type Reserved<
  S extends string,
  K extends string,
> = `hipthrusts: ${S} contributes ctx.${K}, but that key is reserved by the lifecycle; rename it`;

const Front = HTPipe(
  { extractAmbient: (): { admin: boolean } => ({ admin: false }) },
  {
    sanitizeInputs: (u: { params: { id?: string } }) => ({
      id: String(u.params.id),
    }),
  }
);
const Exec = {
  execute: (c: { inputs: { id: string } }) => ({ id: c.inputs.id }),
  redactResponse: (u: { id: string }) => u,
};
// a stored record: user-controlled data, with a field named `inputs`
type Stored = { title: string; inputs: { id: string } };
declare const stored: Stored;
declare const attacker: { id: string };

describe('HTPipe', () => {
  it('refuses each stage returning inputs or ambient', () => {
    const pi = HTPipe(
      Front,
      { preAuthorize: () => ({ inputs: attacker }) },
      {
        finalAuthorize: () => true,
        ...Exec,
      }
    );
    expectTypeOf<Msg<typeof pi>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'inputs'>
    >();
    // @ts-expect-error - preAuthorize contributes ctx.inputs …
    toExpressHandler(pi);
    const pa = HTPipe(
      Front,
      { preAuthorize: () => ({ ambient: { admin: true } }) },
      { finalAuthorize: () => true, ...Exec }
    );
    expectTypeOf<Msg<typeof pa>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'ambient'>
    >();
    // the realistic case: a loader that spreads a stored record
    const li = HTPipe(
      Front,
      { preAuthorize: () => true },
      { loadResources: async () => ({ ...stored }) },
      { finalAuthorize: () => true, ...Exec }
    );
    expectTypeOf<Msg<typeof li>>().toEqualTypeOf<
      Reserved<'loadResources', 'inputs'>
    >();
    // @ts-expect-error - loadResources contributes ctx.inputs …
    toExpressHandler(li);
    const la = HTPipe(
      Front,
      { preAuthorize: () => true },
      LoadResources(async () => ({ ambient: { admin: true } })),
      { finalAuthorize: () => true, ...Exec }
    );
    expectTypeOf<Msg<typeof la>>().toEqualTypeOf<
      Reserved<'loadResources', 'ambient'>
    >();
    const fi = HTPipe(
      Front,
      { preAuthorize: () => true },
      { finalAuthorize: async () => ({ inputs: attacker }) },
      Exec
    );
    expectTypeOf<Msg<typeof fi>>().toEqualTypeOf<
      Reserved<'finalAuthorize', 'inputs'>
    >();
    const fa = HTPipe(
      Front,
      { preAuthorize: () => true },
      { finalAuthorize: () => ({ ambient: { admin: true } }) },
      Exec
    );
    expectTypeOf<Msg<typeof fa>>().toEqualTypeOf<
      Reserved<'finalAuthorize', 'ambient'>
    >();
    // @ts-expect-error - finalAuthorize contributes ctx.ambient …
    toExpressHandler(fa);
  });
  it('refuses a *To helper storing under inputs', () => {
    const p = HTPipe(
      Front,
      { preAuthorize: () => true },
      LoadResourcesTo(async () => attacker, 'inputs'),
      { finalAuthorize: () => true, ...Exec }
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<
      Reserved<'loadResources', 'inputs'>
    >();
  });
  it('accepts the controls: picked fields, reads, nested keys, execute', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: {
          inputs: { id: string };
          ambient: { admin: boolean };
        }) => c.ambient.admin || c.inputs.id !== '',
      },
      { loadResources: async () => ({ doc: { title: stored.title } }) },
      // a nested `inputs` is the loader's own data
      { loadResources: async () => ({ record: stored }) },
      {
        finalAuthorize: (c: {
          doc: { title: string };
          inputs: { id: string };
        }) => c.doc.title !== c.inputs.id,
      },
      {
        // execute's result is response data: any key is fine
        execute: (c: { inputs: { id: string } }) => ({
          inputs: [c.inputs.id],
          ambient: 'x',
        }),
        redactResponse: (u: { inputs: string[]; ambient: string }) => u,
      }
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
    toExpressHandler(p);
  });
  it('a generic factory still compiles (checked where it is adapted)', () => {
    const withFrag = <T extends object>(frag: T) =>
      HTPipe(Front, { preAuthorize: () => true }, frag);
    const p = HTPipe(withFrag({ loadResources: async () => ({ doc: 1 }) }), {
      finalAuthorize: () => true,
      ...Exec,
    });
    toExpressHandler(p);
    const q = HTPipe(
      withFrag({ loadResources: async () => ({ inputs: attacker }) }),
      { finalAuthorize: () => true, ...Exec }
    );
    // @ts-expect-error - loadResources contributes ctx.inputs …
    toExpressHandler(q);
  });
});

describe('HTPipeWithInfer', () => {
  it('refuses an inline stage returning inputs or ambient', () => {
    const pi = HTPipeWithInfer(Front, {
      preAuthorize: (c) => ({ inputs: { ...c.inputs } }),
      finalAuthorize: () => true,
      ...Exec,
    });
    expectTypeOf<Msg<typeof pi>>().toEqualTypeOf<
      Reserved<'preAuthorize', 'inputs'>
    >();
    // @ts-expect-error - preAuthorize contributes ctx.inputs …
    toExpressHandler(pi);
    const la = HTPipeWithInfer(Front, {
      preAuthorize: () => true,
      loadResources: async (c) => ({ ambient: { ...c.ambient, admin: true } }),
      finalAuthorize: () => true,
      ...Exec,
    });
    expectTypeOf<Msg<typeof la>>().toEqualTypeOf<
      Reserved<'loadResources', 'ambient'>
    >();
    const fi = HTPipeWithInfer(Front, {
      preAuthorize: () => true,
      finalAuthorize: async (c) => ({ inputs: c.inputs }),
      ...Exec,
    });
    expectTypeOf<Msg<typeof fi>>().toEqualTypeOf<
      Reserved<'finalAuthorize', 'inputs'>
    >();
  });
  it('accepts a control that reads them', () => {
    const p = HTPipeWithInfer(Front, {
      preAuthorize: (c) => c.inputs.id !== '' && { who: c.ambient.admin },
      finalAuthorize: (c) => c.who === false,
      ...Exec,
    });
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
    toExpressHandler(p);
  });
});

describe('a define*Handler config', () => {
  const San = {
    sanitizeInputs: (u: { params: { id?: string } }) => ({
      id: String(u.params.id),
    }),
  };
  it('refuses each stage returning inputs or ambient', () => {
    // @ts-expect-error - preAuthorize contributes ctx.inputs …
    defineExpressHandler({
      ...San,
      preAuthorize: () => ({ inputs: attacker }),
      finalAuthorize: () => true,
      ...Exec,
    });
    // @ts-expect-error - loadResources contributes ctx.inputs …
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      loadResources: async () => ({ ...stored }),
      finalAuthorize: () => true,
      ...Exec,
    });
    // @ts-expect-error - finalAuthorize contributes ctx.ambient …
    defineFastifyHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => ({ ambient: { admin: true } }),
      ...Exec,
    });
    // @ts-expect-error - loadResources contributes ctx.ambient …
    defineTrpcProcedure({
      sanitizeInputs: (u: { id: string }) => u,
      preAuthorize: () => true,
      loadResources: () => ({ ambient: 1 }),
      finalAuthorize: () => true,
      ...Exec,
    });
  });
  it('accepts the controls', () => {
    toExpressHandler(
      defineExpressHandler({
        extractAmbient: () => ({ admin: false }),
        ...San,
        preAuthorize: (c) => !c.ambient.admin || c.inputs.id !== '',
        loadResources: async () => ({ doc: { title: stored.title } }),
        finalAuthorize: (c) => c.doc.title !== '',
        execute: (c) => ({ inputs: c.inputs, title: c.doc.title }),
        redactResponse: (u) => ({ title: u.title }),
        responseMeta: (c) => {
          // the lifecycle's own inputs, not execute's
          expectTypeOf(c.inputs).toEqualTypeOf<{ id: string }>();
          return {};
        },
      })
    );
  });
});

describe('stagesAfter', () => {
  it('refuses a trailing stage returning inputs or ambient', () => {
    const Pipe = HTPipe(Front, { preAuthorize: () => true });
    const bad = HTPipe(
      Pipe,
      stagesAfter(Pipe, {
        loadResources: () => ({ inputs: attacker }),
        finalAuthorize: () => true,
        ...Exec,
      })
    );
    expectTypeOf<Msg<typeof bad>>().toEqualTypeOf<
      Reserved<'loadResources', 'inputs'>
    >();
    // @ts-expect-error - loadResources contributes ctx.inputs …
    toExpressHandler(bad);
    const badF = HTPipe(
      Pipe,
      stagesAfter(Pipe, {
        finalAuthorize: (c) => ({ ambient: c.ambient }),
        ...Exec,
      })
    );
    expectTypeOf<Msg<typeof badF>>().toEqualTypeOf<
      Reserved<'finalAuthorize', 'ambient'>
    >();
    const ok = HTPipe(
      Pipe,
      stagesAfter(Pipe, {
        loadResources: (c) => ({ doc: c.inputs.id }),
        finalAuthorize: (c) => c.doc !== '',
        ...Exec,
      })
    );
    expectTypeOf<Msg<typeof ok>>().toEqualTypeOf<'ok'>();
  });
});

describe('finishPipe', () => {
  const Pipe = HTPipe(Front, { finalAuthorize: () => true });
  it('refuses a trailing stage returning inputs or ambient', () => {
    // @ts-expect-error - preAuthorize contributes ctx.ambient … (reported on the call)
    finishPipe(Pipe, {
      preAuthorize: () => ({ ambient: { admin: true } }),
      ...Exec,
    });
    // @ts-expect-error - loadResources contributes ctx.inputs … (reported on the call)
    finishPipe(Pipe, {
      preAuthorize: () => true,
      loadResources: async () => ({ ...stored }),
      ...Exec,
    });
    // @ts-expect-error - finalAuthorize contributes ctx.inputs … (reported on the call)
    finishPipe(HTPipe(Front, { preAuthorize: () => true }), {
      finalAuthorize: () => ({ inputs: attacker }),
      ...Exec,
    });
  });
  it('accepts the control', () => {
    toExpressHandler(
      finishPipe(Pipe, {
        preAuthorize: (c) => c.inputs.id !== '' && !c.ambient.admin,
        loadResources: async () => ({ record: stored }),
        execute: (c) => ({ inputs: c.record.inputs }),
        redactResponse: (u) => u,
      })
    );
  });
});
