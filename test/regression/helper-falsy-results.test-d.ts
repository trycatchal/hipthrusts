// The authorizer helpers took only boolean | object, so the idioms an
// inline stage accepts, `c.doc && { doc: c.doc }` (null | { doc }) and
// `c.ambient.token && { token }` ('' | undefined | { token }), were raw
// TS2345 errors against `boolean | object` / SyncAuthorizeResult. Any
// falsy result denies at run time, as false does; the helpers now take
// null, undefined, '' and 0 too (preAuthorize still not a Promise).

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  FinalAuthorizeTo,
  HTPipe,
  PreAuthorize,
  PreAuthorizeTo,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type Doc = { id: string };

describe('an authorizer helper', () => {
  it('takes a falsy denial next to its object', () => {
    const Owner = FinalAuthorize(
      (c: { doc: Doc | null }) => c.doc && { doc: c.doc }
    );
    const Token = PreAuthorize(
      (c: { ambient: { token?: string } }) =>
        c.ambient.token && { token: c.ambient.token }
    );
    expectTypeOf(Owner.finalAuthorize).returns.toEqualTypeOf<{
      doc: Doc;
    } | null>();
    expectTypeOf(Token.preAuthorize).returns.toEqualTypeOf<
      '' | { token: string } | undefined
    >();
  });
  it("stores only the passing result under a *To helper's key", () => {
    const P = PreAuthorizeTo(
      (c: { ambient: { n: number } }) => c.ambient.n && { n: c.ambient.n },
      'counted'
    );
    expectTypeOf(P.preAuthorize).returns.toEqualTypeOf<
      false | { counted: { n: number } }
    >();
    const F = FinalAuthorizeTo((c: { doc: Doc | null }) => c.doc, 'owned');
    expectTypeOf(F.finalAuthorize).returns.resolves.toEqualTypeOf<
      false | { owned: Doc }
    >();
  });
  it('provides its object to the stages after it', () => {
    toExpressHandler(
      HTPipe(
        { extractAmbient: (r: { token?: string }) => ({ token: r.token }) },
        { sanitizeInputs: () => ({}) },
        PreAuthorize(
          (c: { ambient: { token?: string } }) =>
            c.ambient.token && { token: c.ambient.token }
        ),
        {
          loadResources: (c: { token: string }) => ({
            doc: c.token ? { id: c.token } : null,
          }),
        },
        FinalAuthorize((c: { doc: Doc | null }) => c.doc && { doc: c.doc }),
        {
          execute: (c: { doc: Doc }) => c.doc,
          redactResponse: (d: Doc) => d,
        }
      )
    );
  });
  it('still refuses a Promise from preAuthorize', () => {
    // @ts-expect-error - not assignable to SyncAuthorizeResult
    PreAuthorize(async (c: { ambient: { token?: string } }) => c.ambient.token);
  });
});
