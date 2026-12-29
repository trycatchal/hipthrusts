// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe, HTPipeWithInfer } from '../../src/index.js';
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
// htpipe-rejects: inline
const h1 = HTPipeWithInfer(Amb, San, {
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
// htpipe-rejects: inline
toExpressHandler(
  HTPipeWithInfer(San, RO, RO2, { execute: () => 1, redactResponse: (x) => x })
);
// generic factory
function ownerCheck<K extends string>(k: K) {
  return HTPipe({
    finalAuthorize: (
      c: { [P in K]: { owner: string } } & { principal: User }
    ) => c[k].owner === c.principal.id,
  });
}
// htpipe-rejects: inline
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ extractAmbient: (_raw: unknown) => { user: User; }; } & { sanit…)
  HTPipeWithInfer(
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
// (left out: refused here, loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn…)
// hover checks of inline ctx
// htpipe-rejects: inline
HTPipeWithInfer(Amb, San, {
  preAuthorize: (c) => {
    // compiles (main: TS2344 Type 'false' does not satisfy the constraint 'true'.)
    assert<Eq<typeof c.inputs, { slug: string }>>();
    return true;
  },
});
// union of fragments with differing returns, then inline stage reading common key
const a = { preAuthorize: () => ({ role: 'admin' as const, x: 1 }) };
const b = { preAuthorize: () => ({ role: 'member' as const, y: 'z' }) };
// (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// finishPipe still infers
// htpipe-rejects: inline
toExpressHandler(
  finishPipe(
    HTPipeWithInfer(Amb, San, {
      preAuthorize: (c) => ({ principal: c.ambient.user }),
    }),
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
// (left out: refused here, argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
// 16 inline args
// (left out: refused here, argument 4 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? …)
// redactResponse with explicit context
// htpipe-rejects: inline
toExpressHandler(
  HTPipeWithInfer(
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
// htpipe-rejects: inline
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ extractAmbient: (_raw: unknown) => { user: User; }; } & { sanit…)
  HTPipeWithInfer(
    Amb,
    San,
    { preAuthorize: () => true },
    { finalAuthorize: () => true, execute: () => 1, redactResponse: (x) => x },
    // compiles (main: TS2353 Object literal may only specify known properties, and 'etag' does not exist in type…; TS7006 Parameter 'c' implicitly has an 'any' type.)
    { etag: (c) => c.inputs.slug }
  )
);
describe('valid-compositions-2', () => {
  it('type-checks as recorded', () => {});
});
