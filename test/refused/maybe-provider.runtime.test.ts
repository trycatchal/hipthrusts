// Runtime behaviour of valid code the maybe-provider refusal rejects (see
// maybe-provider.test-d.ts): an optional reader of a key that only a
// conditionally included extractor provides allows when the extractor ran
// and gave an admin, and denies otherwise, so it is deny-safe.
// The lines the refusal rejects end with `// refused: maybe-provider`;
// reviving support should make them compile, and these tests keep passing.
import { describe, expect, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
import { HipForbidden } from '../../src/errors.js';

type User = { id: string; role: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Fin = { finalAuthorize: () => true };
const Rest = {
  execute: () => ({ secret: 'staff only' }),
  redactResponse: (u: { secret: string }) => u,
};
const ReqId = { extractAmbient: () => ({ reqId: 'r1' }) };
const UserExt = {
  extractAmbient: (raw: { user?: User }) => ({ user: raw.user }),
};
const AdminOpt = {
  preAuthorize: (c: { ambient: { reqId: string; user?: User } }) =>
    c.ambient.user?.role === 'admin',
};

describe('refused: maybe-provider (runtime)', () => {
  it('a conditionally included extractor, read optional', async () => {
    // prettier-ignore
    const handler = (flag: boolean) => withDefaultImplementations(HTPipe(ReqId, flag ? UserExt : {}, San, AdminOpt, Fin, Rest)); // refused: maybe-provider
    const run = (flag: boolean, user?: User) =>
      executeHipthrustable(handler(flag), { user });
    const admin = { id: 'u1', role: 'admin' };
    expect((await run(true, admin)).response).toEqual({ secret: 'staff only' });
    await expect(
      run(true, { id: 'u2', role: 'member' })
    ).rejects.toBeInstanceOf(HipForbidden);
    // with the extractor left out, nothing provides user: denied
    await expect(run(false, admin)).rejects.toBeInstanceOf(HipForbidden);
  });
});
