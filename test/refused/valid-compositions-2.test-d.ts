// REFUSED CASES from test/regression/valid-compositions-2.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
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
// as const / readonly fragments
const RO = { preAuthorize: () => ({ tag: 'x' }) } as const;
const RO2: Readonly<{ finalAuthorize: (c: { tag: string }) => boolean }> = {
  finalAuthorize: (c) => c.tag === 'x',
};
// generic factory
function ownerCheck<K extends string>(k: K) {
  return HTPipe({
    finalAuthorize: (
      c: { [P in K]: { owner: string } } & { principal: User }
    ) => c[k].owner === c.principal.id,
  });
}
// explicit undefined stage in a fragment, and an optional-typed fragment var
const MaybeLoad: { loadResources?: () => { extra: number } } = {};
// prettier-ignore
toExpressHandler(
  HTPipe( // refused: maybe-stage
    San,
    { preAuthorize: () => true, loadResources: undefined },
    MaybeLoad, // refused: maybe-stage
    { finalAuthorize: () => true, execute: () => 1, redactResponse: (x) => x } // refused: maybe-stage +follow-on
  )
);
// union of fragments with differing returns, then inline stage reading common key
const a = { preAuthorize: () => ({ role: 'admin' as const, x: 1 }) };
const b = { preAuthorize: () => ({ role: 'member' as const, y: 'z' }) };
// prettier-ignore
HTPipe(San, flag ? a : b, { // refused: union-fragment
  finalAuthorize: (c) => { // refused: union-fragment +follow-on
    // compiles (main: TS2344 Type 'false' does not satisfy the constraint 'true'.)
    assert<Eq<typeof c.role, 'admin' | 'member'>>(); // refused: union-fragment +follow-on
    return true;
  },
});
// zero-arg / context-ignoring stages after union of results
const r1 = HTPipe(San, { preAuthorize: () => true });
const r2 = HTPipe(San, { preAuthorize: () => ({ k: 1 }) });
// prettier-ignore
toExpressHandler(
  HTPipe(flag ? r1 : r2, { // refused: union-fragment
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x, // refused: union-fragment +follow-on
  })
);
