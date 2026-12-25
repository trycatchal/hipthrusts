// Calls around the inline limit (16 arguments).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
toExpressHandler(
  // compiles (main: TS2345 Argument of type 'Pick<{ sanitizeInputs: () => { q: string; }; preAuthorize: () => …)
  HTPipe({
    sanitizeInputs: () => ({ q: 's' }),
    preAuthorize: () => ({ principal: { id: 'u' } }),
    finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
    execute: (c) => c.principal.id,
    redactResponse: (x) => x,
  })
);
toExpressHandler(
  HTPipe(
    {
      sanitizeInputs: () => ({ q: 's' }),
      preAuthorize: () => ({ principal: { id: 'u' } }),
    },
    {
      finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
      execute: (c) => c.principal.id,
      redactResponse: (x) => x,
    }
  )
);
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { q: string; }; } & { preAuthorize: () =>…)
  HTPipe(
    {
      sanitizeInputs: () => ({ q: 's' }),
      preAuthorize: () => ({ principal: { id: 'u' } }),
    },
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    // compiles (main: TS2554 Expected 0-8 arguments, but got 15.)
    {},
    {},
    {},
    {},
    {},
    {},
    {
      // compiles (main: TS7006 Parameter 'c' implicitly has an 'any' type.)
      finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
      // compiles (main: TS7006 Parameter 'c' implicitly has an 'any' type.)
      execute: (c) => c.principal.id,
      // compiles (main: TS7006 Parameter 'x' implicitly has an 'any' type.)
      redactResponse: (x) => x,
    }
  )
);
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { q: string; }; } & { preAuthorize: () =>…)
  HTPipe(
    {
      sanitizeInputs: () => ({ q: 's' }),
      preAuthorize: () => ({ principal: { id: 'u' } }),
    },
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    // compiles (main: TS2554 Expected 0-8 arguments, but got 16.)
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    {
      // compiles (main: TS7006 Parameter 'c' implicitly has an 'any' type.)
      finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
      // compiles (main: TS7006 Parameter 'c' implicitly has an 'any' type.)
      execute: (c) => c.principal.id,
      // compiles (main: TS7006 Parameter 'x' implicitly has an 'any' type.)
      redactResponse: (x) => x,
    }
  )
);
// 17: expect NestCtx error
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { q: string; }; } & { preAuthorize: () =>…)
  HTPipe(
    {
      sanitizeInputs: () => ({ q: 's' }),
      preAuthorize: () => ({ principal: { id: 'u' } }),
    },
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    // compiles (main: TS2554 Expected 0-8 arguments, but got 17.)
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    {},
    {
      // main: TS7006 Parameter 'c' implicitly has an 'any' type.
      // @ts-expect-error - TS2339 Property 'principal' does not exist on type 'HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with…; TS2339 Property 'inputs' does not exist on type 'HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with_HT…
      finalAuthorize: (c) => !!c.principal.id && c.inputs.q === 's',
      // main: TS7006 Parameter 'c' implicitly has an 'any' type.
      // @ts-expect-error - TS2339 Property 'principal' does not exist on type 'HTPipe_has_over_16_args_so_inline_ctx_is_untyped_nest_with…
      execute: (c) => c.principal.id,
      // compiles (main: TS7006 Parameter 'x' implicitly has an 'any' type.)
      redactResponse: (x) => x,
    }
  )
);

describe('many-arguments', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
