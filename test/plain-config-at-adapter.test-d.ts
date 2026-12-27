// An adapter takes a pipe: an HTPipe, HTPipeWithInfer or finishPipe
// result, or a define*Handler / defineTrpcProcedure result. An object
// written or put together by hand (a literal, a variable, a pipe with a
// stage replaced by a spread or Object.assign, or left out) is refused
// with one sentence that names the rewrite: each of those needed its own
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
type Plain =
  "hipthrusts: pass a pipe to the adapter, not an object: wrap it in the adapter's define function, as defineExpressHandler({ … }), or in HTPipe({ … }) if its stages are annotated; override a stage with HTPipeWithInfer(pipe, { stage: … })";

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
    expectTypeOf<Msg<typeof over>>().toEqualTypeOf<Plain>();
    const added = { ...Pipe, etag: () => 'v1' };
    expectTypeOf<Msg<typeof added>>().toEqualTypeOf<Plain>();
    const assigned = Object.assign({}, Pipe, { execute: () => ({ ok: 2 }) });
    expectTypeOf<Msg<typeof assigned>>().toEqualTypeOf<Plain>();
    const { execute: _execute, ...withoutExecute } = Pipe;
    expectTypeOf<Msg<typeof withoutExecute>>().toEqualTypeOf<Plain>();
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
    // (the sentence's rewrites: an override through HTPipeWithInfer, which
    // types its stage from the pipe before it)
    toExpressHandler(
      HTPipeWithInfer(Pipe, {
        loadResources: (): { doc: Doc | null } => ({ doc: null }),
        finalAuthorize: (c) => c.doc?.ownerId !== 'mallory',
      })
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
