// Type-level tests: preAuthorize is synchronous, so a Promise-returning
// preAuthorize is a compile error on every authoring path, named by the
// HipPreAuthorizeMustBeSync marker. (The runtime half, a 500, is in
// sync-stages.test.ts.)
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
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
import { htZodFactory } from '../src/zod.js';
import type { HttpHandlerConfig } from '../src/http-adapter.js';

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
    // @ts-expect-error - preAuthorize must be synchronous
    defineExpressHandler({
      ...rest,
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
    // @ts-expect-error - preAuthorize must be synchronous (reported on the finishPipe call)
    finishPipe(pipe, {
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

// Regression guard: a compile-time check on the other sync stages (tried and
// reverted) made deferred generic return types unassignable, so generic
// handler factories stopped compiling. These must keep compiling.
describe('generic handler factories still compile', () => {
  const { SanitizeInputsWithZod, RedactResponseWithZod } = htZodFactory();

  it('a sanitizer or redactor generic over a zod schema', () => {
    function viaAdapter<S extends z.ZodType>(schema: S) {
      return toExpressHandler(
        HTPipe({
          ...rest,
          sanitizeInputs: (unsafe: any) => schema.parse(unsafe.body),
          preAuthorize: () => true,
        })
      );
    }
    function viaTrpcRedactor<S extends z.ZodType>(schema: S) {
      return toTrpcProcedure(
        HTPipe({
          ...rest,
          preAuthorize: () => true,
          redactResponse: (unsafe: any) => schema.parse(unsafe),
        })
      );
    }
    function viaZodHelpers<S extends z.ZodObject<any>>(schema: S) {
      return toNextHandler(
        HTPipe(
          SanitizeInputsWithZod(schema),
          PreAuthorize(() => true),
          { finalAuthorize: () => true, execute: () => ({ ok: 1 }) },
          RedactResponseWithZod(z.object({ ok: z.number() }))
        )
      );
    }
    expectTypeOf(viaAdapter).toBeFunction();
    expectTypeOf(viaTrpcRedactor).toBeFunction();
    expectTypeOf(viaZodHelpers).toBeFunction();
  });

  it('a CRUD factory generic over the document type', () => {
    // (a factory returns the pipe, and it is adapted where its types are
    // concrete: adapting a define*Handler result whose types depend on a
    // type parameter is refused, as adapting such an HTPipe result is; the
    // cases are in test/refused/plain-config-at-adapter.test-d.ts)
    function crud<TDoc extends object>(load: () => Promise<TDoc>) {
      return defineExpressHandler({
        sanitizeInputs: (unsafe: any) => unsafe,
        preAuthorize: () => true,
        loadResources: async () => ({ doc: await load() }),
        finalAuthorize: () => true,
        execute: (ctx) => ctx.doc,
        redactResponse: (doc) => doc,
      });
    }
    function authzFactory<T extends object>(check: (ctx: any) => T) {
      return defineExpressHandler({
        ...rest,
        preAuthorize: (ctx) => check(ctx),
      });
    }
    toExpressHandler(crud(async () => ({ id: 'd' })));
    toExpressHandler(authzFactory(() => ({ role: 'r' })));
  });
});

// A custom adapter author can still extend the public HttpHandlerConfig with
// a generic preAuthorize output (the sync check lives on the define* helpers'
// parameter, not inside the config type).
type GenericConfig<T> = HttpHandlerConfig<unknown, any, any, never, T>;
export interface ExtendedGenericConfig<T> extends GenericConfig<T> {
  label?: string;
}
