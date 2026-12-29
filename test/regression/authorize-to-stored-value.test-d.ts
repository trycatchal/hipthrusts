// PreAuthorizeTo / FinalAuthorizeTo (and their FromTo forms) store the
// projector's value only when it passes (true or an object); a false
// projection denies the request, so nothing is stored. Their results are
// typed without false in the stored value: the usual deny projector
// `ctx.ambient.user ?? false` (the projector can't return undefined) is
// read by a later stage as a User, and `!!x` as true.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  FinalAuthorizeFromTo,
  FinalAuthorizeTo,
  HTPipe,
  LoadResources,
  PreAuthorizeFromTo,
  PreAuthorizeTo,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string; roles: string[] };
type Post = { author: string; draft: boolean };
const Amb = {
  extractAmbient: (raw: { req: { user?: User } }) => ({ user: raw.req.user }),
};
const San = {
  sanitizeInputs: (u: { params: { id?: string } }) => ({
    id: String(u.params.id),
  }),
};
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const WhoOrDeny = PreAuthorizeTo(
  (c: { ambient: { user?: User } }) => c.ambient.user ?? false,
  'principal'
);

// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, WhoOrDeny, FinalAuthorize((c: { principal: User }) => c.principal.roles.includes('admin')), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo((c: { ambient: { user?: User } }) => !!c.ambient.user, 'signedIn'), FinalAuthorize((c: { signedIn: true }) => c.signedIn), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeFromTo<'ambient', 'principal', { ambient: { user?: User } }, User | false>('ambient', (a) => a.user ?? false, 'principal'), FinalAuthorize((c: { principal: User }) => c.principal.roles.length > 0), Ok));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo(() => true, 'x'), LoadResources(async () => ({ post: { author: 'u', draft: false } as Post })), FinalAuthorizeTo(async (c: { post: Post }) => (c.post.draft ? false : c.post), 'published'), { execute: (c: { published: Post }) => ({ ok: c.published.author !== '' }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo(() => true, 'x'), LoadResources(async () => ({ post: { author: 'u', draft: false } as Post })), FinalAuthorizeFromTo<'post', 'published', { post: Post }, Promise<Post | false>>('post', async (p) => (p.draft ? false : p), 'published'), { execute: (c: { published: Post }) => ({ ok: c.published.author !== '' }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(Amb, San, WhoOrDeny), { finalAuthorize: (c: { principal: User }) => c.principal.roles.length > 0, ...Ok }));
// a reader that still takes false compiles too
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Amb, San, WhoOrDeny, FinalAuthorize((c: { principal: User | false }) => c.principal !== false), Ok));

// still checked: the stored value read as another type
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.principal as string, but the stages before finalAuthorize provide it as an object
toExpressHandler(HTPipe(Amb, San, WhoOrDeny, FinalAuthorize((c: { principal: string }) => c.principal !== ''), Ok));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - finalAuthorize reads ctx.signedIn as false, but the stages before finalAuthorize provide it as true
toExpressHandler(HTPipe(Amb, San, PreAuthorizeTo((c: { ambient: { user?: User } }) => !!c.ambient.user, 'signedIn'), FinalAuthorize((c: { signedIn: false }) => !c.signedIn), Ok));

describe('authorize-to-stored-value', () => {
  it('leaves false out of the stored value', () => {
    expectTypeOf(WhoOrDeny.preAuthorize).returns.toEqualTypeOf<
      false | { principal: User }
    >();
    expectTypeOf(
      PreAuthorizeTo((c: { a: boolean }) => c.a, 'ok').preAuthorize
    ).returns.toEqualTypeOf<false | { ok: true }>();
    expectTypeOf(
      FinalAuthorizeTo(
        async (c: { post: Post }) => (c.post.draft ? false : c.post),
        'published'
      ).finalAuthorize
    ).returns.resolves.toEqualTypeOf<false | { published: Post }>();
  });
});
