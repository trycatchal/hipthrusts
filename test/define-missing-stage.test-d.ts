// A define*Handler (or defineTrpcProcedure) stage's context holds what the
// stages before it return, and only the stages the config has. tsc also
// infers loadResources's and extractAmbient's returns from a later stage's
// annotation, so with no loader `finalAuthorize: (c: { doc: Doc }) => …`
// compiled and threw at runtime (ctx.doc is undefined). Without the stage,
// its contribution is nothing (and ambient is {}), and tsc checks each
// annotated stage against the context that stage gets: a key that
// finalAuthorize (or preAuthorize's `ambient`) returns may be read after
// it, but not by finalAuthorize itself.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipeWithInfer } from '../src/index.js';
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
    defineExpressHandler({
      ...Rest,
      // @ts-expect-error - Property 'doc' is missing in type '{ inputs: { org: string; }; } & HasDefer & { ambient: {}; }' but required in type '{ doc: { ownerId: string; }; }'
      finalAuthorize: (c: { doc: { ownerId: string } }) =>
        c.doc.ownerId === 'u',
    });
    defineFastifyHandler({
      ...Rest,
      // @ts-expect-error - Property 'doc' is missing in type …
      execute: (c: { doc: string }) => ({ out: c.doc }),
    });
  });

  it("is refused for a key's type that only a loadResources could change", () => {
    // (runtime: ctx.inputs.org is the sanitizer's string)
    defineExpressHandler({
      ...Rest,
      // @ts-expect-error - The types of 'inputs.org' are incompatible between these types
      execute: (c: { inputs: { org: number } }) => ({
        out: c.inputs.org.toFixed(),
      }),
    });
    defineExpressHandler({
      ...Rest,
      preAuthorize: (c) => ({ user: c.inputs.org }),
      // @ts-expect-error - Types of property 'user' are incompatible
      finalAuthorize: (c: { user: number }) => c.user > 1,
    });
  });

  it('is refused in a defineTrpcProcedure config too', () => {
    defineTrpcProcedure({
      ...Rest,
      sanitizeInputs: (u: { org: string }) => u,
      // @ts-expect-error - Property 'doc' is missing in type …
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
    defineHonoHandler({
      ...Rest,
      // @ts-expect-error - Property 'user' is missing in type '{}' but required in type '{ user: string; }'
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

describe('a define*Handler config without loadResources', () => {
  it('accepts a later stage reading a key finalAuthorize returns', () => {
    // (each runs: finalAuthorize's result is spread into the context
    // execute, etag and redactResponse get)
    toExpressHandler(
      defineExpressHandler({
        ...San,
        preAuthorize: () => true,
        finalAuthorize: async (c) => ({ doc: { id: c.inputs.org, o: 'u' } }),
        execute: (c: { doc: { id: string } }) => ({ out: c.doc.id }),
        redactResponse: (u) => u,
      })
    );
    defineTrpcProcedure({
      sanitizeInputs: (u: { org: string }) => ({ org: u.org }),
      preAuthorize: () => true,
      finalAuthorize: () => ({ flag: true }),
      execute: (c: { flag: boolean }) => ({ f: c.flag }),
      redactResponse: (u) => u,
    });
    defineExpressHandler({
      ...Rest,
      finalAuthorize: () => ({ ver: 3 }),
      etag: (c: { ver: number }) => `v${c.ver}`,
    });
    defineFastifyHandler({
      ...Rest,
      finalAuthorize: (c) => ({ canSee: c.inputs.org === 'a' }),
      redactResponse: (u: { out: string }, c: { canSee: boolean }) => ({
        id: c.canSee ? u.out : '',
      }),
    });
    defineNextHandler({
      ...Rest,
      finalAuthorize: () => ({ ver: 1 }),
      responseMeta: (c: { ver: number }) => ({
        headers: { 'x-ver': String(c.ver) },
      }),
    });
    // (as a hand-written config and HTPipeWithInfer accept it)
    toExpressHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: async (c: { inputs: { org: string } }) => ({
        doc: { id: c.inputs.org, o: 'u' },
      }),
      execute: (c: { doc: { id: string } }) => ({ out: c.doc.id }),
      redactResponse: (u: { out: string }) => u,
    });
    toExpressHandler(
      HTPipeWithInfer({
        ...San,
        preAuthorize: () => true,
        finalAuthorize: async (c) => ({ doc: { id: c.inputs.org, o: 'u' } }),
        execute: (c: { doc: { id: string } }) => ({ out: c.doc.id }),
        redactResponse: (u) => u,
      })
    );
  });

  it("accepts a stage reading the ambient preAuthorize's result replaces", () => {
    defineExpressHandler({
      ...Rest,
      preAuthorize: () => ({ ambient: { user: { id: 'u' } } }),
      finalAuthorize: (c: { ambient: { user: { id: string } } }) =>
        c.ambient.user.id !== '',
    });
  });

  it('refuses a stage reading a key only a later stage returns', () => {
    // (finalAuthorize's own contribution is not in its context)
    defineExpressHandler({
      ...Rest,
      // @ts-expect-error - Property 'doc' is missing in type …
      finalAuthorize: (c: { doc: { id: string } }) => ({ doc: c.doc }),
      execute: (c: { doc: { id: string } }) => ({ out: c.doc.id }),
    });
    // (an unannotated stage isn't given a key a later annotation reads)
    defineExpressHandler({
      ...Rest,
      // @ts-expect-error - Property 'doc' does not exist on type …
      finalAuthorize: async (c) => ({ doc: c.doc }),
      execute: (c: { doc: { id: string } }) => ({ out: c.doc.id }),
    });
    defineExpressHandler({
      ...Rest,
      // @ts-expect-error - Property 'doc' is missing in type …
      etag: (c: { doc: { v: number } }) => String(c.doc.v),
      // @ts-expect-error - Property 'doc' does not exist on type …
      execute: (c) => ({ out: String(c.doc.v) }),
    });
    defineExpressHandler({
      ...Rest,
      preAuthorize: (c) => {
        // @ts-expect-error - Property 'user' does not exist on type '{}'
        return !!c.ambient.user;
      },
      // @ts-expect-error - Property 'user' is missing in type '{}' …
      finalAuthorize: (c: { ambient: { user: string } }) => !!c.ambient.user,
    });
    // (finalAuthorize returns it only in some results: true contributes
    // nothing)
    defineExpressHandler({
      ...Rest,
      finalAuthorize: (): true | { doc: { id: string } } => true,
      // @ts-expect-error - Property 'doc' is missing in type …
      execute: (c: { doc: { id: string } }) => ({ out: c.doc.id }),
    });
    defineExpressHandler({
      ...Rest,
      // @ts-expect-error - Property 'doc' is missing in type …
      redactResponse: (u: { out: string }, c: { doc: { id: string } }) => ({
        id: u.out + c.doc.id,
      }),
    });
  });
});
