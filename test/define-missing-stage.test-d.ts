// A define*Handler config with no loadResources (or extractAmbient) whose
// annotated stage reads a key only that stage could provide is refused.
// tsc inferred the missing stage's return from the annotation, so
// `finalAuthorize: (c: { doc: Doc }) => c.doc.ownerId === …` compiled with
// no loader, and threw at runtime (ctx.doc is undefined).
import { describe, expectTypeOf, it } from 'vitest';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler } from '../src/hono.js';
import { defineNextHandler } from '../src/next.js';
import { defineTrpcProcedure } from '../src/trpc.js';

const San = {
  sanitizeInputs: (u: { query: { org?: string } }) => ({
    org: String(u.query.org),
  }),
};
const Rest = {
  ...San,
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ out: 'x' }),
  redactResponse: (u: { out: string }) => ({ id: u.out }),
};

describe('a define*Handler config missing the stage a key needs', () => {
  it('is refused with no loadResources', () => {
    // @ts-expect-error - … HipMissingStage<"hipthrusts: a stage reads ctx.doc, but no stage provides it (the config has no loadResources)">
    defineExpressHandler({
      ...Rest,
      finalAuthorize: (c: { doc: { ownerId: string } }) =>
        c.doc.ownerId === 'u',
    });
    // @ts-expect-error - … (the config has no loadResources)
    defineFastifyHandler({
      ...Rest,
      execute: (c: { doc: string }) => ({ out: c.doc }),
    });
  });

  it("is refused for a key's type that only a loadResources could change", () => {
    // (runtime: ctx.inputs.org is the sanitizer's string)
    // @ts-expect-error - … HipMissingStage<"hipthrusts: a stage reads ctx.inputs, but no stage provides it with that type (the config has no loadResources)">
    defineExpressHandler({
      ...Rest,
      execute: (c: { inputs: { org: number } }) => ({
        out: c.inputs.org.toFixed(),
      }),
    });
    // @ts-expect-error - … "hipthrusts: a stage reads ctx.user, but no stage provides it with that type (the config has no loadResources)"
    defineExpressHandler({
      ...Rest,
      preAuthorize: (c) => ({ user: c.inputs.org }),
      finalAuthorize: (c: { user: number }) => c.user > 1,
    });
  });

  it('is refused in a defineTrpcProcedure config too', () => {
    // @ts-expect-error - … (the config has no loadResources)
    defineTrpcProcedure({
      ...Rest,
      sanitizeInputs: (u: { org: string }) => u,
      finalAuthorize: (c: { doc: string }) => c.doc !== '',
    });
    defineTrpcProcedure({
      ...Rest,
      sanitizeInputs: (u: { org: string }) => u,
      loadResources: () => ({ doc: 'd' }),
      finalAuthorize: (c: { doc: string }) => c.doc !== '',
    });
  });

  it('is refused with no extractAmbient', () => {
    // @ts-expect-error - … HipMissingStage<"hipthrusts: a stage reads ctx.ambient, but the config has no extractAmbient, so it is undefined">
    defineHonoHandler({
      ...Rest,
      preAuthorize: (c: { ambient: { user: string } }) => !!c.ambient.user,
    });
  });

  it('is accepted with the stage', () => {
    const cfg = defineNextHandler({
      ...Rest,
      loadResources: (c) => ({ doc: { ownerId: c.inputs.org } }),
      finalAuthorize: (c: { doc: { ownerId: string } }) =>
        c.doc.ownerId === 'u',
    });
    expectTypeOf(cfg).not.toBeNever();
    toExpressHandler(
      defineExpressHandler({
        ...Rest,
        extractAmbient: () => ({ user: 'u' }),
        preAuthorize: (c: { ambient: { user: string } }) => !!c.ambient.user,
      })
    );
    // (a stage reading only what the stages before it provide, or an
    // optional key, needs no loader; nor an optional ambient key)
    defineExpressHandler({
      ...Rest,
      preAuthorize: (c) => ({ user: c.inputs.org }),
      finalAuthorize: (c: { user: string; doc?: string }) => c.user === 'u',
    });
    defineExpressHandler({
      ...Rest,
      preAuthorize: (c: { ambient: { user?: string } }) => !c.ambient.user,
    });
    defineExpressHandler({
      ...Rest,
      finalAuthorize: (c: { inputs: { org: string } }) => c.inputs.org !== '',
    });
  });
});
