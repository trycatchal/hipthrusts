// Type-level tests: every key a preAuthorize context type declares must be
// provided by an earlier stage. The lifecycle hands preAuthorize
// `{ ambient, inputs, defer }` (plus, inside an HTPipe, what an earlier
// preAuthorize fragment returned); any other key is always `undefined` at
// run time, so a check like `!ctx.tokenRevoked` would always pass. Such a
// key must not compile, whichever entry point the handler goes through.
import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  PreAuthorize,
  PreAuthorizeFrom,
  SanitizeInputs,
} from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { defineFastifyHandler, toFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler, toHonoHandler } from '../src/hono.js';
import { defineNextHandler, toNextHandler } from '../src/next.js';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc.js';
import type { Defer } from '../src/types.js';

type Inputs = { id: string };
type Revocable = { inputs: Inputs; tokenRevoked: boolean };

const rest = {
  sanitizeInputs: (unsafe: any): Inputs => ({ id: String(unsafe.params?.id) }),
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (unsafe: { ok: boolean }) => unsafe,
};

describe('an unprovided preAuthorize context key is a compile error', () => {
  it('in a define* helper, on every adapter', () => {
    toExpressHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      defineExpressHandler({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toHonoHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      defineHonoHandler({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      defineNextHandler({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toFastifyHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      defineFastifyHandler({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toTrpcProcedure(
      // @ts-expect-error - nothing provides `tokenRevoked`
      defineTrpcProcedure({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
  });

  // A plain config handed straight to an adapter is no case here: adapters
  // take only pipes, so it fails whatever its preAuthorize reads. The
  // define* cases above and the HTPipe cases below are the ones that wrap
  // such a config.

  it('in HTPipe and HTPipeWithInfer, on every adapter', () => {
    toExpressHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toHonoHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toFastifyHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toTrpcProcedure(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipeWithInfer(rest, {
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    toExpressHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipeWithInfer(rest, {
        preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
      })
    );
    // Positive controls: the same shapes, with a provided key, compile.
    expectTypeOf(
      toNextHandler(
        HTPipeWithInfer(rest, {
          preAuthorize: (ctx: { inputs: Inputs }) => !!ctx.inputs.id,
        })
      )
    ).toBeFunction();
    expectTypeOf(
      toExpressHandler(
        HTPipeWithInfer(rest, {
          preAuthorize: (ctx: { inputs: Inputs }) => !!ctx.inputs.id,
        })
      )
    ).toBeFunction();
  });

  it('in the core entry points', () => {
    const conf = {
      ...rest,
      extractAmbient: () => ({}),
      extractInputs: (raw: any) => raw,
      loadResources: () => ({}),
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    };
    // @ts-expect-error - nothing provides `tokenRevoked`
    withDefaultImplementations(conf);
    // @ts-expect-error - nothing provides `tokenRevoked`
    void executeHipthrustable(conf, {});
    const optional = {
      ...conf,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked?: boolean }) =>
        !ctx.tokenRevoked,
    };
    const anyKey = {
      ...conf,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: any }) =>
        !ctx.tokenRevoked,
    };
    const unknownKey = {
      ...conf,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: unknown }) =>
        !ctx.tokenRevoked,
    };
    // @ts-expect-error - nothing provides `tokenRevoked`
    withDefaultImplementations(optional);
    // @ts-expect-error - nothing provides `tokenRevoked`
    withDefaultImplementations(anyKey);
    // @ts-expect-error - nothing provides `tokenRevoked`
    withDefaultImplementations(unknownKey);
    // @ts-expect-error - nothing provides `tokenRevoked`
    void executeHipthrustable(optional, {});
    // @ts-expect-error - nothing provides `tokenRevoked`
    void executeHipthrustable(anyKey, {});
    // @ts-expect-error - nothing provides `tokenRevoked`
    void executeHipthrustable(unknownKey, {});
    // Positive control: the same conf, with a provided key, compiles.
    const provided = {
      ...conf,
      preAuthorize: (ctx: { inputs: Inputs }) => !!ctx.inputs.id,
    };
    withDefaultImplementations(provided);
    void executeHipthrustable(provided, {});
  });

  it('whatever the key is typed as: optional, any, unknown', () => {
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: { inputs: Inputs; tokenRevoked?: boolean }) =>
          !ctx.tokenRevoked,
      })
    );
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: any }) =>
          !ctx.tokenRevoked,
      })
    );
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: unknown }) =>
          !ctx.tokenRevoked,
      })
    );
    // @ts-expect-error - nothing provides `tokenRevoked`
    defineNextHandler({
      ...rest,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked?: boolean }) =>
        !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    defineNextHandler({
      ...rest,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: any }) =>
        !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    defineNextHandler({
      ...rest,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: unknown }) =>
        !ctx.tokenRevoked,
    });
  });

  it('through PreAuthorize(…) in an HTPipe', () => {
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      HTPipe(
        rest,
        PreAuthorize((ctx: Revocable) => !ctx.tokenRevoked)
      )
    );
  });

  it('in a later HTPipe fragment, for a key no earlier fragment returns', () => {
    toNextHandler(
      // @ts-expect-error - the first fragment provides `user`, not `tokenRevoked`
      HTPipe(
        rest,
        PreAuthorize((ctx: { inputs: Inputs }) => ({ user: ctx.inputs.id })),
        PreAuthorize(
          (ctx: { user: string; tokenRevoked: boolean }) =>
            !!ctx.user && !ctx.tokenRevoked
        )
      )
    );
  });

  it('in finishPipe', () => {
    const pipe = HTPipe(
      SanitizeInputs((unsafe: any) => unsafe as Inputs),
      {
        preAuthorize: () => ({ me: 'x' }),
      }
    );
    toNextHandler(
      // @ts-expect-error - nothing provides `tokenRevoked`
      finishPipe(pipe, {
        preAuthorize: (ctx: { me: string; tokenRevoked: boolean }) =>
          ctx.me === 'x' && !ctx.tokenRevoked,
        finalAuthorize: () => true,
        execute: () => ({ ok: true }),
        redactResponse: (unsafe) => unsafe,
      })
    );
  });

  it('for ambient without an extractAmbient', () => {
    toNextHandler(
      // @ts-expect-error - nothing provides `ambient`
      HTPipe({
        ...rest,
        preAuthorize: (ctx: { ambient: { userId: string } }) =>
          !!ctx.ambient.userId,
      })
    );
    // @ts-expect-error - nothing provides `ambient`
    defineNextHandler({
      ...rest,
      preAuthorize: (ctx: { ambient: { userId: string } }) =>
        !!ctx.ambient.userId,
    });
  });
});

describe('provided preAuthorize context keys still compile', () => {
  it('inputs, ambient and defer', () => {
    expectTypeOf(
      toNextHandler(
        HTPipe({
          ...rest,
          extractAmbient: () => ({ userId: 'u' }),
          preAuthorize: (ctx: {
            inputs: Inputs;
            ambient: { userId: string };
            defer: Defer;
          }) => ctx.ambient.userId === ctx.inputs.id,
        })
      )
    ).toBeFunction();
    expectTypeOf(
      toNextHandler(
        defineNextHandler({
          ...rest,
          extractAmbient: () => ({ userId: 'u' }),
          preAuthorize: (ctx: {
            inputs: Inputs;
            ambient: { userId: string };
            defer: Defer;
          }) => ctx.ambient.userId === ctx.inputs.id,
        })
      )
    ).toBeFunction();
  });

  it('an any or contextually typed context', () => {
    expectTypeOf(
      toNextHandler(HTPipe({ ...rest, preAuthorize: (ctx: any) => !!ctx }))
    ).toBeFunction();
    expectTypeOf(
      toExpressHandler(
        defineExpressHandler({
          ...rest,
          preAuthorize: (ctx) => ({ me: ctx.inputs.id }),
        })
      )
    ).toBeFunction();
  });

  it('a key an earlier HTPipe fragment returns', () => {
    expectTypeOf(
      toNextHandler(
        HTPipe(
          rest,
          PreAuthorize((ctx: { inputs: Inputs }) => ({ user: ctx.inputs.id })),
          PreAuthorize((ctx: { user: string }) => !!ctx.user)
        )
      )
    ).toBeFunction();
    expectTypeOf(
      toNextHandler(
        HTPipe(
          rest,
          PreAuthorize(() => ({ a: 1 })),
          PreAuthorize((ctx: { a: number }) => ({ b: ctx.a })),
          PreAuthorize((ctx: { a: number; b: number }) => ctx.a === ctx.b)
        )
      )
    ).toBeFunction();
  });

  it('a key an earlier fragment returns on its passing branch only', () => {
    // `false | { user }`: the right fragment runs only when the left passed,
    // so it always sees `user`.
    expectTypeOf(
      toNextHandler(
        HTPipe(
          rest,
          PreAuthorize((ctx: { inputs: Inputs }) =>
            ctx.inputs.id ? { user: ctx.inputs.id } : false
          ),
          PreAuthorize((ctx: { user: string }) => !!ctx.user)
        )
      )
    ).toBeFunction();
  });

  it('the PreAuthorizeFrom helper', () => {
    expectTypeOf(
      toNextHandler(
        HTPipe(
          rest,
          PreAuthorizeFrom<'inputs', { inputs: Inputs }, boolean>(
            'inputs',
            (inputs) => !!inputs.id
          )
        )
      )
    ).toBeFunction();
  });

  it('a key the pipe provides to a finishPipe handler', () => {
    const pipe = HTPipe(
      SanitizeInputs((unsafe: any) => unsafe as Inputs),
      {
        preAuthorize: () => ({ me: 'x' }),
      }
    );
    expectTypeOf(
      toNextHandler(
        finishPipe(pipe, {
          preAuthorize: (ctx) => ctx.me === 'x',
          finalAuthorize: () => true,
          execute: () => ({ ok: true }),
          redactResponse: (unsafe) => unsafe,
        })
      )
    ).toBeFunction();
  });
});
