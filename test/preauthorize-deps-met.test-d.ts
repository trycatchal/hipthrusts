// Type-level tests: every key a preAuthorize context type declares must be
// provided by an earlier stage. The lifecycle hands preAuthorize
// `{ ambient, inputs, defer }` (plus, inside an HTPipe, what an earlier
// preAuthorize fragment returned); any other key is always `undefined` at
// runtime, so a check like `!ctx.tokenRevoked` would always pass. Such a key
// is a compile error naming HipDepNotMet<'preAuthorize', key>.
import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  PreAuthorize,
  PreAuthorizeFrom,
  SanitizeInputs,
} from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { toFastifyHandler } from '../src/fastify.js';
import { toHonoHandler } from '../src/hono.js';
import { defineNextHandler, toNextHandler } from '../src/next.js';
import { toTrpcProcedure } from '../src/trpc.js';
import type { Defer, HipDepNotMet, PreAuthorizeDepsMet } from '../src/types.js';

type Inputs = { id: string };
type Revocable = { inputs: Inputs; tokenRevoked: boolean };

const rest = {
  sanitizeInputs: (unsafe: any): Inputs => ({ id: String(unsafe.params?.id) }),
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (unsafe: { ok: boolean }) => unsafe,
};

describe('PreAuthorizeDepsMet', () => {
  it('names the stage and the unprovided key', () => {
    type Conf = { preAuthorize: (ctx: { tokenRevoked: boolean }) => boolean };
    expectTypeOf<PreAuthorizeDepsMet<Conf>>().toEqualTypeOf<
      HipDepNotMet<'preAuthorize', 'tokenRevoked'>
    >();
  });

  it('requires nothing beyond inputs / ambient for the lifecycle keys', () => {
    type Conf = {
      preAuthorize: (ctx: { inputs: Inputs; defer: Defer }) => boolean;
    };
    expectTypeOf<PreAuthorizeDepsMet<Conf>>().toEqualTypeOf<{
      sanitizeInputs: (unsafeInputs: any) => Inputs;
    }>();
  });

  it('requires nothing for an any, unknown, index-signature or empty context', () => {
    expectTypeOf<
      PreAuthorizeDepsMet<{ preAuthorize: (ctx: any) => boolean }>
    >().toEqualTypeOf<{}>();
    expectTypeOf<
      PreAuthorizeDepsMet<{ preAuthorize: (ctx: unknown) => boolean }>
    >().toEqualTypeOf<{}>();
    expectTypeOf<
      PreAuthorizeDepsMet<{
        preAuthorize: (ctx: Record<string, unknown>) => boolean;
      }>
    >().toEqualTypeOf<{}>();
    expectTypeOf<
      PreAuthorizeDepsMet<{ preAuthorize: () => boolean }>
    >().toEqualTypeOf<{}>();
  });
});

describe('an unprovided preAuthorize context key is a compile error', () => {
  it('in a plain config, on every adapter', () => {
    // @ts-expect-error - nothing provides `tokenRevoked`
    toExpressHandler({
      ...rest,
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    toHonoHandler({
      ...rest,
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    toNextHandler({
      ...rest,
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    toFastifyHandler({
      ...rest,
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    toTrpcProcedure({
      ...rest,
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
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
  });

  it('whatever the key is typed as: optional, any, unknown', () => {
    // @ts-expect-error - nothing provides `tokenRevoked`
    toNextHandler({
      ...rest,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked?: boolean }) =>
        !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    toNextHandler({
      ...rest,
      preAuthorize: (ctx: { inputs: Inputs; tokenRevoked: any }) =>
        !ctx.tokenRevoked,
    });
    // @ts-expect-error - nothing provides `tokenRevoked`
    toNextHandler({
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

  it('in the define* helpers and finishPipe (via the contextual type)', () => {
    defineExpressHandler({
      ...rest,
      // @ts-expect-error - nothing provides `tokenRevoked`
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
    defineNextHandler({
      ...rest,
      // @ts-expect-error - nothing provides `tokenRevoked`
      preAuthorize: (ctx: Revocable) => !ctx.tokenRevoked,
    });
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

  it('for ambient without an extractAmbient (unchanged)', () => {
    // @ts-expect-error - nothing provides `ambient`
    toNextHandler({
      ...rest,
      preAuthorize: (ctx: { ambient: { userId: string } }) =>
        !!ctx.ambient.userId,
    });
  });
});

describe('provided preAuthorize context keys still compile', () => {
  it('inputs, ambient and defer', () => {
    expectTypeOf(
      toNextHandler({
        ...rest,
        extractAmbient: () => ({ userId: 'u' }),
        preAuthorize: (ctx: {
          inputs: Inputs;
          ambient: { userId: string };
          defer: Defer;
        }) => ctx.ambient.userId === ctx.inputs.id,
      })
    ).toBeFunction();
  });

  it('an any, index-signature or contextually typed context', () => {
    expectTypeOf(
      toNextHandler({ ...rest, preAuthorize: (ctx: any) => !!ctx })
    ).toBeFunction();
    expectTypeOf(
      toNextHandler({
        ...rest,
        preAuthorize: (ctx: Record<string, unknown>) => !!ctx,
      })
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

  it('in a handler factory generic over the inputs type', () => {
    function make<TIn extends { id: string }>(sanitize: (u: any) => TIn) {
      return toNextHandler({
        ...rest,
        sanitizeInputs: sanitize,
        preAuthorize: (ctx: { inputs: TIn }) => !!ctx.inputs.id,
      });
    }
    expectTypeOf(make).toBeFunction();
  });
});
