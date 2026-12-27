// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HTPipe,
  SanitizeInputs,
  HTPipeWithInfer,
  type HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string; role: string };
const Sanitize = SanitizeInputs((unsafe: any) => ({ id: String(unsafe.id) }));
const Authed = HTPipe(Sanitize, {
  preAuthorize: () => ({ principal: { id: 'u', role: 'admin' } as User }),
});
const Z = { preAuthorize: () => true };

describe('inline stages', () => {
  it('see what the earlier arguments provide', () => {
    // htpipe-rejects: inline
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
    // htpipe-rejects: inline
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
    // htpipe-rejects: inline
    HTPipeWithInfer(Authed, {
      loadResources: (ctx) => {
        // @ts-expect-error - TS2339 Property 'thing' does not exist on type '{ inputs: { id: string; }; defer: Defer; principa…
        return { owner: ctx.thing };
      },
    });
  });

  it('compose into an adapter-ready handler with zero annotations', () => {
    // htpipe-rejects: inline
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
    // htpipe-rejects: inline
    HTPipeWithInfer(Authed, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, {
      loadResources: (ctx) => {
        expectTypeOf(ctx.principal).toEqualTypeOf<User>();
        return {};
      },
    });
  });

  it('past 16 arguments, an inline ctx is a named empty type that says what to do', () => {
    // htpipe-rejects: inline
    HTPipeWithInfer(Authed, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, {
      loadResources: (ctx) => {
        expectTypeOf(
          ctx
        ).toEqualTypeOf<HTPipeWithInfer_has_over_16_args_so_inline_ctx_is_untyped_use_stagesAfter>();
        // @ts-expect-error - TS2339 Property 'principal' does not exist on type 'HTPipe_has_over_16_args_so_inline_ctx_is_unty…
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
  });

  it('nesting keeps inline inference', () => {
    const Many = HTPipe(Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z, Z);
    // htpipe-rejects: inline
    HTPipeWithInfer(Authed, Many, {
      loadResources: (ctx) => {
        expectTypeOf(ctx.principal).toEqualTypeOf<User>();
        return {};
      },
    });
  });
});
