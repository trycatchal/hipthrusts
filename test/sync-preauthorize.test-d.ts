// Type-level tests: preAuthorize is synchronous, so a Promise-returning
// preAuthorize is a compile error on every authoring path, named by the
// HipPreAuthorizeMustBeSync marker. (The runtime half, a 500, is in
// sync-stages.test.ts.)
import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  PreAuthorize,
  PreAuthorizeFrom,
  PreAuthorizeFromTo,
  PreAuthorizeTo,
  SanitizeInputs,
  type HipPreAuthorizeMustBeSync,
} from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineFastifyHandler, toFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler, toHonoHandler } from '../src/hono.js';
import { defineNextHandler, toNextHandler } from '../src/next.js';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc.js';
import type { PreAuthorizeDepsMet } from '../src/types.js';

type Ctx = { inputs: { id: string } };

const rest = {
  sanitizeInputs: (unsafe: any) => ({ id: String(unsafe.params?.id) }),
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (unsafe: { ok: boolean }) => unsafe,
};

describe('a synchronous preAuthorize still compiles', () => {
  it('on every adapter, defined or plain', () => {
    expectTypeOf(
      toExpressHandler(
        defineExpressHandler({
          ...rest,
          preAuthorize: (ctx) => ({ me: ctx.inputs.id }),
          finalAuthorize: (ctx) => ctx.me === 'x',
        })
      )
    ).toBeFunction();
    expectTypeOf(
      toHonoHandler(defineHonoHandler({ ...rest, preAuthorize: () => true }))
    ).toBeFunction();
    expectTypeOf(
      toNextHandler(defineNextHandler({ ...rest, preAuthorize: () => false }))
    ).toBeFunction();
    expectTypeOf(
      toFastifyHandler(
        defineFastifyHandler({ ...rest, preAuthorize: () => ({ a: 1 }) })
      )
    ).toBeFunction();
    expectTypeOf(
      toTrpcProcedure(
        defineTrpcProcedure({ ...rest, preAuthorize: () => true })
      )
    ).toBeFunction();
  });

  it('through PreAuthorize and HTPipe, keeping the inferred contribution', () => {
    const fragment = PreAuthorize((ctx: Ctx) =>
      ctx.inputs.id ? { user: ctx.inputs.id } : false
    );
    expectTypeOf(fragment.preAuthorize).returns.toEqualTypeOf<
      false | { user: string }
    >();
    expectTypeOf(toNextHandler(HTPipe(rest, fragment))).toBeFunction();
    expectTypeOf(
      toNextHandler(
        HTPipe(
          rest,
          { preAuthorize: (ctx: Ctx) => !!ctx.inputs.id },
          { preAuthorize: (ctx: Ctx) => ({ x: ctx.inputs.id }) }
        )
      )
    ).toBeFunction();
  });

  it('with a class instance, an any return, or the From/To helpers', () => {
    class Session {
      userId = 'u';
    }
    expectTypeOf(PreAuthorize(() => new Session())).toBeObject();
    expectTypeOf(PreAuthorize((): any => 1)).toBeObject();
    expectTypeOf(PreAuthorizeTo((ctx: Ctx) => !!ctx, 'auth')).toBeObject();
    expectTypeOf(
      PreAuthorizeFrom<'inputs', Ctx, boolean>(
        'inputs',
        (inputs) => !!inputs.id
      )
    ).toBeObject();
  });

  it('through finishPipe', () => {
    const pipe = HTPipe(
      SanitizeInputs((unsafe: any) => ({ id: String(unsafe.params?.id) })),
      { preAuthorize: () => ({ me: 'x' }) }
    );
    expectTypeOf(
      toNextHandler(
        finishPipe(pipe, {
          preAuthorize: (ctx) => ctx.me === 'x',
          finalAuthorize: (ctx) => ctx.me === 'x',
          execute: () => ({ ok: true }),
          redactResponse: (unsafe) => unsafe,
        })
      )
    ).toBeFunction();
  });
});

describe('an async preAuthorize is a compile error', () => {
  it('names the problem in the deps-met constraint', () => {
    type Async = { preAuthorize: () => Promise<boolean> };
    expectTypeOf<PreAuthorizeDepsMet<Async>>().toEqualTypeOf<{
      preAuthorize: HipPreAuthorizeMustBeSync;
    }>();
    type Sync = { preAuthorize: () => boolean };
    expectTypeOf<PreAuthorizeDepsMet<Sync>>().toEqualTypeOf<{}>();
  });

  it('in a plain config passed to an adapter', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    toHonoHandler({ ...rest, preAuthorize: async () => ({ a: 1 }) });
    // @ts-expect-error - preAuthorize must be synchronous
    toNextHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    toFastifyHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    toTrpcProcedure({ ...rest, preAuthorize: async () => false });
  });

  it('in each define helper (whose result is otherwise erased)', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    defineExpressHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    defineHonoHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    defineNextHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    defineFastifyHandler({ ...rest, preAuthorize: async () => false });
    // @ts-expect-error - preAuthorize must be synchronous
    defineTrpcProcedure({ ...rest, preAuthorize: async () => false });
  });

  it('in a preAuthorize that only sometimes returns a Promise', () => {
    defineExpressHandler({
      ...rest,
      // @ts-expect-error - preAuthorize must be synchronous
      preAuthorize: (ctx) =>
        ctx.inputs ? Promise.resolve(false) : { ok: true },
    });
  });

  it('in PreAuthorize and the From/To helpers', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    PreAuthorize(async () => false);
    // @ts-expect-error - preAuthorize must be synchronous
    PreAuthorize(async (ctx: Ctx) => ({ user: ctx.inputs.id }));
    // @ts-expect-error - preAuthorize must be synchronous
    PreAuthorizeTo(async (ctx: Ctx) => !!ctx, 'auth');
    // The From helpers can't infer their context type from the projector, so
    // these pass it explicitly; the Promise fails the output constraint.
    // @ts-expect-error - preAuthorize must be synchronous
    PreAuthorizeFrom<'inputs', Ctx, Promise<boolean>>(
      'inputs',
      async (inputs) => !!inputs.id
    );
    // @ts-expect-error - preAuthorize must be synchronous
    PreAuthorizeFromTo<'inputs', 'auth', Ctx, Promise<boolean>>(
      'inputs',
      async (inputs) => !!inputs.id,
      'auth'
    );
  });

  it('in an HTPipe fragment, left or right', () => {
    toNextHandler(
      // @ts-expect-error - preAuthorize must be synchronous
      HTPipe(rest, { preAuthorize: async (ctx: Ctx) => !!ctx.inputs.id })
    );
    toNextHandler(
      // @ts-expect-error - preAuthorize must be synchronous
      HTPipe(
        rest,
        { preAuthorize: async (ctx: Ctx) => !!ctx.inputs.id },
        { preAuthorize: (ctx: Ctx) => ({ x: ctx.inputs.id }) }
      )
    );
    toNextHandler(
      // @ts-expect-error - preAuthorize must be synchronous
      HTPipe(
        rest,
        { preAuthorize: (ctx: Ctx) => ({ x: ctx.inputs.id }) },
        { preAuthorize: async (ctx: Ctx) => !!ctx.inputs.id }
      )
    );
  });

  it('in finishPipe, from the trailing handler or from the pipe', () => {
    const pipe = HTPipe(
      SanitizeInputs((unsafe: any) => ({ id: String(unsafe.params?.id) })),
      { preAuthorize: () => ({ me: 'x' }) }
    );
    finishPipe(pipe, {
      // @ts-expect-error - preAuthorize must be synchronous
      preAuthorize: async () => false,
      finalAuthorize: () => true,
      execute: () => ({ ok: true }),
      redactResponse: (unsafe: { ok: boolean }) => unsafe,
    });

    const asyncPipe = HTPipe(
      SanitizeInputs((unsafe: any) => unsafe),
      { preAuthorize: async () => ({ me: 'x' }) }
    );
    toNextHandler(
      // @ts-expect-error - the pipe's preAuthorize must be synchronous
      finishPipe(asyncPipe, {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => ({ ok: true }),
        redactResponse: (unsafe) => unsafe,
      })
    );
  });
});

describe('the other sync stages returning a Promise are compile errors too', () => {
  const sync = { ...rest, preAuthorize: () => true };

  it('in a plain config passed to an adapter', () => {
    toHonoHandler({
      ...sync,
      // @ts-expect-error - extractAmbient must be synchronous
      extractAmbient: async () => ({ user: 'a' }),
    });
    toNextHandler({
      ...sync,
      // @ts-expect-error - extractInputs must be synchronous
      extractInputs: async () => ({ extra: 1 }),
    });
    toExpressHandler({
      ...sync,
      // @ts-expect-error - sanitizeInputs must be synchronous
      sanitizeInputs: async (u: any) => u,
    });
    toFastifyHandler({
      ...sync,
      // @ts-expect-error - redactResponse must be synchronous
      redactResponse: async (u: { ok: boolean }) => u,
    });
    toTrpcProcedure({
      ...sync,
      // @ts-expect-error - sanitizeInputs must be synchronous
      sanitizeInputs: async (u: any) => u,
    });
  });

  it('in each define helper', () => {
    defineExpressHandler({
      ...sync,
      // @ts-expect-error - sanitizeInputs must be synchronous
      sanitizeInputs: async (u: any) => u,
    });
    defineHonoHandler({
      ...sync,
      // @ts-expect-error - extractAmbient must be synchronous
      extractAmbient: async () => ({ user: 'a' }),
    });
    defineNextHandler({
      ...sync,
      // @ts-expect-error - redactResponse must be synchronous
      redactResponse: async (u) => u,
    });
    defineFastifyHandler({
      ...sync,
      // @ts-expect-error - extractInputs must be synchronous
      extractInputs: async () => ({ extra: 1 }),
    });
    defineTrpcProcedure({
      ...sync,
      // @ts-expect-error - sanitizeInputs must be synchronous
      sanitizeInputs: async (u: any) => u,
    });
  });

  it('through HTPipe and finishPipe', () => {
    toNextHandler(
      // @ts-expect-error - sanitizeInputs must be synchronous
      HTPipe(
        SanitizeInputs(async (u: any) => ({ id: String(u.params?.id) })),
        {
          preAuthorize: () => true,
          finalAuthorize: () => true,
          execute: () => ({ ok: true }),
          redactResponse: (u: { ok: boolean }) => u,
        }
      )
    );
    const pipe = HTPipe(
      SanitizeInputs((u: any) => ({ id: String(u.params?.id) })),
      { preAuthorize: () => true }
    );
    finishPipe(pipe, {
      finalAuthorize: () => true,
      execute: () => ({ ok: true }),
      // @ts-expect-error - redactResponse must be synchronous
      redactResponse: async (unsafe: { ok: boolean }) => unsafe,
    });
  });

  it('while synchronous stages still compile', () => {
    expectTypeOf(
      toHonoHandler({
        ...sync,
        extractAmbient: () => ({ user: 'a' }),
        extractInputs: () => ({ extra: 1 }),
      })
    ).toBeFunction();
    expectTypeOf(
      toNextHandler(
        defineNextHandler({ ...sync, sanitizeInputs: (u: any): any => u })
      )
    ).toBeFunction();
  });
});
