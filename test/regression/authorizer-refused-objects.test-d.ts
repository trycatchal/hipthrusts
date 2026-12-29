// The lifecycle fails a request with a 500 when an authorizer returns an
// iterable (an array, Map, Set, generator), an Error or a thenable: they
// are objects, but none is a pass with what it found. The types took them
// as objects, so `c.user.roles.length > 0 && c.user.roles` compiled and
// answered every request it passed with a 500. (The sentences, reported
// at the HTPipe argument: test/call-sentences.test.ts.)

import { describe, it } from 'vitest';
import { FinalAuthorize, HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string; roles: string[] };
const Front = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u', roles: ['a'] } as User }) }
);
const Tail = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('an authorizer result the lifecycle refuses', () => {
  it('is refused', () => {
    HTPipe(
      Front,
      // @ts-expect-error - finalAuthorize may return an array, which the lifecycle refuses from an authorizer (…)
      {
        finalAuthorize: (c: { user: User }) =>
          c.user.roles.length > 0 && c.user.roles,
      },
      Tail
    );
    HTPipe(
      Front,
      // @ts-expect-error - finalAuthorize may return a Map, …
      { finalAuthorize: (c: { user: User }) => new Map([[c.user.id, 1]]) },
      Tail
    );
    HTPipe(
      Front,
      // @ts-expect-error - finalAuthorize may return an Error, …
      { finalAuthorize: (c: { user: User }) => new Error(c.user.id) },
      Tail
    );
    // through the helper too (it takes any object)
    const Roles = FinalAuthorize(
      async (c: { user: User }) => new Set(c.user.roles)
    );
    // @ts-expect-error - finalAuthorize may return a Set, …
    HTPipe(Front, Roles, Tail);
  });
  it('compiles in an object', () => {
    toExpressHandler(
      HTPipe(
        Front,
        {
          finalAuthorize: (c: { user: User }) =>
            c.user.roles.length > 0 && { roles: c.user.roles },
        },
        Tail
      )
    );
  });
});
