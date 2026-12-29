// Type-level tests: inline, unannotated stages in HTPipe arguments get their
// context inferred from the arguments before them (up to 16 arguments).
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer, SanitizeInputs } from '../src/index.js';
import type { HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type User = { id: string; role: string };
const Sanitize = SanitizeInputs((unsafe: any) => ({ id: String(unsafe.id) }));
const Authed = HTPipe(Sanitize, {
  preAuthorize: () => ({ principal: { id: 'u', role: 'admin' } as User }),
});
const Z = { preAuthorize: () => true };

describe('inline stages', () => {
  it('see what the earlier arguments provide', () => {
    HTPipeWithInfer(
      Authed,
      {
        loadResources: (ctx) => {
          expectTypeOf(ctx.principal).toEqualTypeOf<User>();
          expectTypeOf(ctx.inputs).toEqualTypeOf<{ id: string }>();
          return { thing: { ownerId: ctx.principal.id } };
        },
      },
      {
        finalAuthorize: (ctx) => ctx.thing.ownerId === ctx.principal.id,
        execute: (ctx) => ({ ownerId: ctx.thing.ownerId }),
        redactResponse: (unsafe) => {
          expectTypeOf(unsafe).toEqualTypeOf<{ ownerId: string }>();
          return unsafe;
        },
      }
    );
  });

  it("see their own fragment's earlier stages", () => {
    HTPipeWithInfer(Sanitize, {
      preAuthorize: () => ({ principal: { id: 'u' } }),
      loadResources: (ctx) => ({ mine: ctx.principal.id }),
      finalAuthorize: (ctx) => {
        expectTypeOf(ctx.mine).toEqualTypeOf<string>();
        return true;
      },
    });
  });

  it('reading a key nothing provides is a compile error at the stage', () => {
    HTPipeWithInfer(Authed, {
      loadResources: (ctx) => {
        // @ts-expect-error - nothing provides `thing`
        return { owner: ctx.thing };
      },
    });
  });

  it('compose into an adapter-ready handler with zero annotations', () => {
    expectTypeOf(
      toExpressHandler(
        HTPipeWithInfer(
          Authed,
          {
            loadResources: (ctx) => ({
              mine: ctx.principal.id === ctx.inputs.id,
            }),
          },
          {
            finalAuthorize: (ctx) => ctx.mine,
            execute: (ctx) => ({ id: ctx.inputs.id }),
            redactResponse: (unsafe) => unsafe,
          }
        )
      )
    ).toBeFunction();
  });
});

describe('the 16-argument limit for inline inference', () => {
  it('the 16th argument is still inferred', () => {
    HTPipeWithInfer(Authed, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, {
      loadResources: (ctx) => {
        expectTypeOf(ctx.principal).toEqualTypeOf<User>();
        return {};
      },
    });
  });

  it('past 16 arguments, an inline ctx is a named empty type that says what to do', () => {
    HTPipeWithInfer(Authed, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, {
      loadResources: (ctx) => {
        expectTypeOf(
          ctx
        ).toEqualTypeOf<HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter>();
        // @ts-expect-error - the ctx type's name says to use stagesAfter
        return { id: ctx.principal.id };
      },
    });
  });

  it('past 16 arguments, typed fragments still fold and check exactly', () => {
    const pipe = HTPipe(Authed, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, {
      loadResources: (ctx: { principal: User }) => ({ mine: ctx.principal.id }),
      finalAuthorize: (ctx: { mine: string }) => !!ctx.mine,
      execute: () => 1,
      redactResponse: (x: number) => x,
    });
    expectTypeOf(toExpressHandler(pipe)).toBeFunction();
    toExpressHandler(
      // @ts-expect-error - nothing provides `missing`
      HTPipe(Authed, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, {
        finalAuthorize: (ctx: { missing: string }) => !!ctx.missing,
        execute: () => 1,
        redactResponse: (x: number) => x,
      })
    );
  });

  it('nesting keeps inline inference', () => {
    const Many = HTPipe(Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z);
    HTPipeWithInfer(Authed, Many, {
      loadResources: (ctx) => {
        expectTypeOf(ctx.principal).toEqualTypeOf<User>();
        return {};
      },
    });
  });
});
