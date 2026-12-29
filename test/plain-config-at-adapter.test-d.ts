// An adapter takes a pipe: an HTPipe, HTPipeWithInfer or finishPipe
// result, or a define*Handler / defineTrpcProcedure result. An object
// written or put together by hand (a literal, a variable, a pipe with a
// stage replaced by a spread or Object.assign, or left out) is refused
// with a sentence that names the rewrite (the adapter's own define
// function; for a changed pipe, the stage, and that an HTPipeWithInfer
// argument adds a stage rather than replacing the pipe's): each of those needed its own
// type checks, and an unannotated stage of a literal was typed any, so
// `{ ...Pipe, finalAuthorize: (c) => c.doc?.ownerId !== 'mallory' }`
// compiled and passed everyone (no stage loads a doc). (The valid code
// this refuses is kept in test/refused/plain-config-at-adapter.test-d.ts.)
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer, finishPipe } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineFastifyHandler, toFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler, toHonoHandler } from '../src/hono.js';
import {
  defineNextHandler,
  makeNextHandlerFactory,
  toNextHandler,
} from '../src/next.js';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc.js';

type Doc = { ownerId: string };
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Rest = {
  ...San,
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: 1 }),
  redactResponse: (u: { ok: number }) => u,
};
const Pipe = HTPipe(
  San,
  { preAuthorize: () => true, finalAuthorize: () => true },
  {
    execute: () => ({ ok: 1 }),
    redactResponse: (u: { ok: number }) => u,
  }
);
type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
type AdMsg<T, D extends string> =
  HipAdapterGate<T, {}, D> extends { hipthrusts_error: infer M } ? M : 'ok';
type PlainFor<D extends string> =
  `hipthrusts: pass a pipe to the adapter, not an object: wrap it in ${D}({ … }), or in HTPipe({ … }) if its stages are annotated`;
// (a generic wrapper's HipAdapterGate<T, Shape> names no adapter)
type Plain =
  "hipthrusts: pass a pipe to the adapter, not an object: wrap it in the adapter's define function (defineExpressHandler({ … }) for Express), or in HTPipe({ … }) if its stages are annotated";
type Replaced<K extends string> =
  `hipthrusts: a pipe whose ${K} was replaced by a spread or Object.assign is no longer checked as a pipe: HTPipeWithInfer(pipe, { ${K} }) would add a second one; leave it out: const { ${K}: _, ...rest } = pipe; HTPipeWithInfer(rest, { ${K} })`;
type Untyped<D extends string> =
  `hipthrusts: a stage or responseMeta in this adapter call has an unannotated parameter, which an adapter doesn't type: write a config as ${D}({ … }); add a stage or responseMeta to a pipe with HTPipeWithInfer(pipe, { … }) (to replace a stage, leave it out first)`;

describe('an adapter given an object that is not a pipe', () => {
  it('refuses a config, written inline or declared, with the sentence', () => {
    expectTypeOf<Msg<typeof Rest>>().toEqualTypeOf<Plain>();
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    toExpressHandler(Rest);
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    toHonoHandler(Rest);
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    toFastifyHandler(Rest);
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    toNextHandler(Rest);
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    toTrpcProcedure(Rest);
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    makeNextHandlerFactory({})(Rest);
    // @ts-expect-error - hipthrusts: pass a pipe to the adapter, not an object …
    toExpressHandler({
      ...Rest,
      execute: () => ({ ok: 2 }),
    });
  });
  it('refuses a pipe with a stage replaced, added or left out', () => {
    // (the fail-open case: an unannotated override was typed any)
    const over = {
      ...Pipe,
      finalAuthorize: (c: { doc?: Doc }) => c.doc?.ownerId !== 'mallory',
    };
    expectTypeOf<Msg<typeof over>>().toEqualTypeOf<
      Replaced<'finalAuthorize'>
    >();
    const added = { ...Pipe, etag: () => 'v1' };
    expectTypeOf<
      Msg<typeof added>
    >().toEqualTypeOf<'hipthrusts: a pipe given etag by a spread is no longer checked as a pipe: add the stage with HTPipeWithInfer(pipe, { etag: … }); if it came from another pipe spread into this one, compose the two with HTPipe(a, b), not a spread'>();
    const assigned = Object.assign({}, Pipe, { execute: () => ({ ok: 2 }) });
    expectTypeOf<Msg<typeof assigned>>().toEqualTypeOf<Replaced<'execute'>>();
    const { execute: _execute, ...withoutExecute } = Pipe;
    expectTypeOf<
      Msg<typeof withoutExecute>
    >().toEqualTypeOf<'hipthrusts: a pipe with its execute stage left out is no longer checked as a pipe: pipe the rest again, HTPipeWithInfer(rest), or HTPipeWithInfer(rest, { execute: … }) to give it a new execute'>();
    // (a spread written in the adapter call reads the same)
    // @ts-expect-error - hipthrusts: a pipe whose execute was replaced by a spread …
    toExpressHandler({ ...Pipe, execute: () => ({ ok: 2 }) });
  });
  it("names the adapter's own define function", () => {
    expectTypeOf<AdMsg<typeof Rest, 'defineExpressHandler'>>().toEqualTypeOf<
      PlainFor<'defineExpressHandler'>
    >();
    // (each adapter's own: call-sentences.test.ts)
  });
  it('says what an unannotated parameter in the adapter call needs', () => {
    // (tsc infers nothing from such a literal, so the check reads it as
    // unknown: a config written there, or a pipe spread there with a stage
    // or a functional responseMeta)
    expectTypeOf<AdMsg<unknown, 'defineHonoHandler'>>().toEqualTypeOf<
      Untyped<'defineHonoHandler'>
    >();
    toExpressHandler(
      // @ts-expect-error - hipthrusts: a stage or responseMeta in this adapter call has an unannotated parameter …
      { ...Pipe, responseMeta: (ctx) => ({ headers: { x: ctx.inputs.id } }) }
    );
    toExpressHandler(
      // @ts-expect-error - (the same)
      { ...Pipe, execute: (c) => ({ ok: c.inputs.id.length }) }
    );
    // the rewrite the sentence names, which types ctx from the pipe
    toExpressHandler(
      HTPipeWithInfer(Pipe, {
        responseMeta: (ctx) => ({ headers: { x: ctx.inputs.id } }),
      })
    );
    toExpressHandler(
      HTPipeWithInfer(Pipe, {
        // @ts-expect-error - and reads only what the final context has
        responseMeta: (ctx) => ({ headers: { x: ctx.missing } }),
      })
    );
  });
  it('accepts a pipe, a define result, and a pipe spread whole or with responseMeta', () => {
    toExpressHandler(Pipe);
    toExpressHandler({ ...Pipe });
    toExpressHandler({ ...Pipe, responseMeta: { status: 201 } });
    toExpressHandler(
      finishPipe(HTPipe(San, { preAuthorize: () => true }), {
        finalAuthorize: () => true,
        execute: () => ({ ok: 1 }),
        redactResponse: (u) => u,
      })
    );
    toExpressHandler(defineExpressHandler(Rest));
    toHonoHandler(defineHonoHandler(Rest));
    toFastifyHandler(defineFastifyHandler(Rest));
    toNextHandler(defineNextHandler(Rest));
    toTrpcProcedure(defineTrpcProcedure(Rest));
    makeNextHandlerFactory({})(defineNextHandler(Rest));
    // (the sentence's rewrites: a stage added through HTPipeWithInfer,
    // which types it from the pipe before it, and one replaced by leaving
    // it out first)
    toExpressHandler(
      HTPipeWithInfer(Pipe, {
        loadResources: (): { doc: Doc | null } => ({ doc: null }),
        finalAuthorize: (c) => c.doc?.ownerId !== 'mallory',
      })
    );
    const { execute: _old, ...rest } = Pipe;
    toExpressHandler(
      HTPipeWithInfer(rest, { execute: (c) => ({ ok: c.inputs.id.length }) })
    );
    // (and the pipe's checks: no stage provides a doc)
    toExpressHandler(
      // @ts-expect-error - hipthrusts: finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
      HTPipeWithInfer(Pipe, {
        finalAuthorize: (c: { doc?: Doc }) => c.doc?.ownerId !== 'mallory',
      })
    );
  });
});
