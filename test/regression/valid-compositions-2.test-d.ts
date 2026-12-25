// More valid code that should compile, with its inferred types.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
type User = { id: string; role: 'admin' | 'member' };
type Eq<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
const assert = <T extends true>() => {};
const Amb = {
  extractAmbient: (_raw: unknown) => ({
    user: { id: 'u', role: 'admin' } as User,
  }),
};
const San = { sanitizeInputs: (u: any) => ({ slug: String(u.slug) }) };
// method shorthand, async loader, inline contextual typing
const h1 = HTPipe(Amb, San, {
  preAuthorize(c) {
    return { principal: c.ambient.user };
  },
  async loadResources(c) {
    return { doc: { owner: c.principal.id, slug: c.inputs.slug } };
  },
  finalAuthorize: (c) => c.doc.owner === c.principal.id,
  execute: async (c) => ({ title: c.doc.slug, n: 1 }),
  redactResponse: (r) => ({ title: r.title }),
});
toExpressHandler(h1);
// as const / readonly fragments
const RO = { preAuthorize: () => ({ tag: 'x' }) } as const;
const RO2: Readonly<{ finalAuthorize: (c: { tag: string }) => boolean }> = {
  finalAuthorize: (c) => c.tag === 'x',
};
toExpressHandler(
  HTPipe(San, RO, RO2, { execute: () => 1, redactResponse: (x) => x })
);
// generic factory
function ownerCheck<K extends string>(k: K) {
  return HTPipe({
    finalAuthorize: (
      c: { [P in K]: { owner: string } } & { principal: User }
    ) => c[k].owner === c.principal.id,
  });
}
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ extractAmbient: (_raw: unknown) => { user: User; }; } & { sanit…)
  HTPipe(
    Amb,
    San,
    { preAuthorize: (c) => ({ principal: c.ambient.user }) },
    { loadResources: () => ({ doc: { owner: 'u' } }) },
    // compiles (main: TS2345 Argument of type 'Pick<{ finalAuthorize: (c: { doc: { owner: string; }; } & { princ…)
    ownerCheck('doc'),
    // compiles (main: TS7006 Parameter 'x' implicitly has an 'any' type.)
    { execute: () => 1, redactResponse: (x) => x }
  )
);
// explicit undefined stage in a fragment, and an optional-typed fragment var
const MaybeLoad: { loadResources?: () => { extra: number } } = {};
toExpressHandler(
  HTPipe(
    San,
    { preAuthorize: () => true, loadResources: undefined },
    MaybeLoad,
    { finalAuthorize: () => true, execute: () => 1, redactResponse: (x) => x }
  )
);
// hover checks of inline ctx
HTPipe(Amb, San, {
  preAuthorize: (c) => {
    // compiles (main: TS2344 Type 'false' does not satisfy the constraint 'true'.)
    assert<Eq<typeof c.inputs, { slug: string }>>();
    return true;
  },
});
// union of fragments with differing returns, then inline stage reading common key
const a = { preAuthorize: () => ({ role: 'admin' as const, x: 1 }) };
const b = { preAuthorize: () => ({ role: 'member' as const, y: 'z' }) };
HTPipe(San, flag ? a : b, {
  finalAuthorize: (c) => {
    // compiles (main: TS2344 Type 'false' does not satisfy the constraint 'true'.)
    assert<Eq<typeof c.role, 'admin' | 'member'>>();
    return true;
  },
});
// finishPipe still infers
toExpressHandler(
  finishPipe(
    HTPipe(Amb, San, { preAuthorize: (c) => ({ principal: c.ambient.user }) }),
    {
      finalAuthorize: (c) => c.principal.role === 'admin',
      execute: (c) => ({ s: c.inputs.slug }),
      redactResponse: (r) => r,
    }
  )
);
// zero-arg / context-ignoring stages after union of results
const r1 = HTPipe(San, { preAuthorize: () => true });
const r2 = HTPipe(San, { preAuthorize: () => ({ k: 1 }) });
toExpressHandler(
  HTPipe(flag ? r1 : r2, {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// 16 inline args
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ extractAmbient: (_raw: unknown) => { user: User; }; } & { sanit…)
  HTPipe(
    Amb,
    San,
    { preAuthorize: (c) => ({ p: c.ambient.user }) },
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
    // compiles (main: TS7006 Parameter 'c' implicitly has an 'any' type.)
    { finalAuthorize: (c) => !!c.p },
    // compiles (main: TS7006 Parameter 'c' implicitly has an 'any' type.)
    { execute: (c) => c.inputs.slug },
    // compiles (main: TS7006 Parameter 'r' implicitly has an 'any' type.)
    { redactResponse: (r) => r }
  )
);
// redactResponse with explicit context
toExpressHandler(
  HTPipe(
    Amb,
    San,
    { preAuthorize: (c) => ({ principal: c.ambient.user }) },
    {
      finalAuthorize: () => true,
      execute: () => ({ a: 1 }),
      redactResponse: (r, c) => ({ a: r.a, who: c.principal.id }),
    }
  )
);
// etag in an HTPipe fragment, inline
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ extractAmbient: (_raw: unknown) => { user: User; }; } & { sanit…)
  HTPipe(
    Amb,
    San,
    { preAuthorize: () => true },
    { finalAuthorize: () => true, execute: () => 1, redactResponse: (x) => x },
    // compiles (main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…; TS7006 Parameter 'c' implicitly has an 'any' type.)
    { etag: (c) => c.inputs.slug }
  )
);

describe('valid-compositions-2', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
