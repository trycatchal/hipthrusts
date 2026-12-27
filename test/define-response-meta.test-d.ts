// A define*Handler's functional responseMeta is typed with the final
// context, as a pipe's is: the stages' results spread over the lifecycle's
// inputs and ambient (a returned `inputs` replaces it), execute's result,
// and the redacted `response`; with an etag stage a 304 is possible, whose
// context has no `response`. (It was typed `any`, so reading a replaced
// key compiled and failed with a 500.)
import { describe, expectTypeOf, it } from 'vitest';
import { defineExpressHandler } from '../src/express.js';
import { defineFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler } from '../src/hono.js';
import { defineNextHandler } from '../src/next.js';

const San = {
  sanitizeInputs: (u: { query: { org?: string } }) => ({
    org: String(u.query.org),
  }),
};

describe("a define*Handler's functional responseMeta", () => {
  it('gets the final context', () => {
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      loadResources: async () => ({ doc: { id: 'd' } }),
      finalAuthorize: () => true,
      execute: async (c) => ({ ok: c.inputs.org, id: c.doc.id }),
      redactResponse: (u) => ({ id: u.id }),
      responseMeta: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{ org: string }>();
        expectTypeOf(c.doc).toEqualTypeOf<{ id: string }>();
        expectTypeOf(c.ok).toEqualTypeOf<string>();
        expectTypeOf(c.response).toEqualTypeOf<{ id: string }>();
        return { headers: { 'x-id': c.response.id } };
      },
    });
  });

  it("refuses a read of a key a stage's result replaced", () => {
    // (runtime: ctx.inputs is { ownerId }, so .org.toUpperCase() threw)
    defineExpressHandler({
      ...San,
      preAuthorize: () => ({ inputs: { ownerId: 'u' } }),
      finalAuthorize: () => true,
      execute: (c) => ({ ok: c.inputs.ownerId }),
      redactResponse: (u) => u,
      responseMeta: (c) => ({
        // @ts-expect-error - Property 'org' does not exist on type '{ ownerId: string; }'
        headers: { 'x-org': c.inputs.org.toUpperCase() },
      }),
    });
    defineFastifyHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      // execute's result replaces the lifecycle's inputs too
      execute: () => ({ inputs: 7 }),
      redactResponse: (u) => u,
      responseMeta: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<number>();
        return {};
      },
    });
  });

  it('with an etag, has no response on a 304: narrow it', () => {
    defineNextHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      etag: () => 'v1',
      execute: () => ({ id: 'x' }),
      redactResponse: (u) => ({ id: u.id }),
      responseMeta: (c) => ({
        // @ts-expect-error - 'c.response' is possibly 'undefined'
        headers: { 'x-id': c.response.id },
      }),
    });
    defineHonoHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      // (an etag that may give no validator can still give one)
      etag: () => null,
      execute: () => ({ id: 'x' }),
      redactResponse: (u) => ({ id: u.id }),
      responseMeta: (c) => ({
        headers: { 'x-id': c.response ? c.response.id : c.inputs.org },
      }),
    });
  });

  it('checks an annotated one against the final context', () => {
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => ({ id: 'x' }),
      redactResponse: (u) => ({ id: u.id }),
      // @ts-expect-error - Property 'user' is missing in type …
      responseMeta: (c: { user: { id: string } }) => ({
        headers: { 'x-id': c.user.id },
      }),
    });
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => ({ id: 'x' }),
      redactResponse: (u) => ({ id: u.id }),
      responseMeta: (c: {
        inputs: { org: string };
        response: { id: string };
      }) => ({
        headers: { 'x-id': c.response.id + c.inputs.org },
      }),
    });
  });

  it('checks an annotated one once the stages are inferred', () => {
    // (tsc checks an annotated function before the unannotated stages are
    // typed: a pre-built redactor, an unannotated loader and execute, and
    // an annotated responseMeta that reads the loader's key)
    const Red = { redactResponse: (u: { out: string }) => ({ id: u.out }) };
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      loadResources: (c) => ({ doc: { id: c.inputs.org } }),
      finalAuthorize: () => true,
      execute: (c) => ({ out: c.doc.id }),
      ...Red,
      responseMeta: (c: { doc: { id: string } }) => ({
        headers: { 'x-id': c.doc.id },
      }),
    });
    defineExpressHandler({
      ...San,
      preAuthorize: (c) => ({ user: c.inputs.org }),
      loadResources: (c) => ({ doc: { id: c.user } }),
      finalAuthorize: (c) => ({ fin: c.doc.id }),
      execute: (c) => ({ out: c.fin }),
      redactResponse: (u) => ({ id: u.out }),
      responseMeta: (c: {
        user: string;
        doc: { id: string };
        out: string;
        response: { id: string };
      }) => ({ headers: { 'x-id': c.response.id + c.user + c.doc.id } }),
    });
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: (c) => ({ out: c.inputs.org }),
      redactResponse: (u) => ({ id: u.out }),
      // @ts-expect-error - Type 'string' is not assignable to type 'number'
      responseMeta: (c: { out: number }) => ({
        headers: { 'x-id': String(c.out) },
      }),
    });
    defineNextHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      etag: () => 'v',
      execute: () => ({ out: 'x' }),
      redactResponse: (u) => ({ id: u.out }),
      // @ts-expect-error - Type 'undefined' is not assignable to type '{ id: string; }'
      responseMeta: (c: { response: { id: string } }) => ({
        headers: { 'x-id': c.response.id },
      }),
    });
    defineNextHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      etag: () => 'v',
      execute: () => ({ out: 'x' }),
      redactResponse: (u) => ({ id: u.out }),
      responseMeta: (c: { response?: { id: string } }) => ({
        headers: { 'x-id': c.response ? c.response.id : '' },
      }),
    });
  });

  it('checks an annotated one after a stage typed any or unknown', () => {
    // (execute returns a res.json(): an annotated responseMeta is checked
    // against the context before execute, with `response`)
    const fetchJson = async (_url: string): Promise<any> => ({});
    defineExpressHandler({
      ...San,
      preAuthorize: () => ({ inputs: { ownerId: 'u' } }),
      finalAuthorize: () => true,
      execute: () => fetchJson('u'),
      redactResponse: (u) => u,
      // @ts-expect-error - Property 'org' is missing in type '{ ownerId: string; }'
      responseMeta: (c: { inputs: { org: string } }) => ({
        headers: { 'x-org': c.inputs.org },
      }),
    });
    defineFastifyHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => fetchJson('u'),
      redactResponse: (u) => u,
      // @ts-expect-error - Property 'user' is missing in type …
      responseMeta: (c: { user: { id: string } }) => ({
        headers: { 'x-id': c.user.id },
      }),
    });
    defineFastifyHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => fetchJson('u'),
      redactResponse: (u) => u,
      responseMeta: (c: { inputs: { org: string } }) => ({
        headers: { 'x-org': c.inputs.org },
      }),
    });
    // (a stage typed to return unknown is inferred, not pending)
    const db = { get: async (_id: string): Promise<unknown> => ({}) };
    defineHonoHandler({
      ...San,
      preAuthorize: () => true,
      loadResources: (c) => db.get(c.inputs.org),
      finalAuthorize: () => true,
      execute: () => ({ id: 'x' }),
      redactResponse: (u) => u,
      // @ts-expect-error - Property 'user' is missing in type …
      responseMeta: (c: { user: { id: string } }) => ({
        headers: { 'x-id': c.user.id },
      }),
    });
    defineNextHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: async (): Promise<unknown> => ({ x: 1 }),
      redactResponse: (u) => u,
      // @ts-expect-error - Property 'user' is missing in type …
      responseMeta: (c: { user: { id: string } }) => ({
        headers: { 'x-id': c.user.id },
      }),
    });
    defineExpressHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => ({ id: 'x' }),
      redactResponse: (u): unknown => u,
      // @ts-expect-error - Property 'user' is missing in type …
      responseMeta: (c: { user: { id: string } }) => ({
        headers: { 'x-id': c.user.id },
      }),
    });
  });

  it('leaves an object responseMeta alone', () => {
    defineNextHandler({
      ...San,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      etag: () => 'v1',
      execute: () => ({}),
      redactResponse: (u) => u,
      responseMeta: { status: 201, headers: { 'Cache-Control': 'no-cache' } },
    });
  });
});
