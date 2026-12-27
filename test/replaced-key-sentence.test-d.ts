// A stage reads ctx.user.admin, which an earlier stage's user has, but a
// stage that runs after that one (and before the reader) returns user
// without admin: the context is merged key by key, so its user replaces
// the earlier one. The sentence names both stages, not "no stage that
// runs before finalAuthorize provides it".
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

const Base = HTPipe(
  { sanitizeInputs: (u: unknown) => ({}) },
  { preAuthorize: () => ({ user: { id: 'u', admin: false } }) }
);
const Tail = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('a key replaced without the subkey a stage reads', () => {
  it('names the stage that replaces it', () => {
    const p = HTPipe(
      Base,
      { finalAuthorize: (c: { user: { admin: boolean } }) => !c.user.admin },
      { loadResources: () => ({ user: { id: 'u' } }) },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.user.admin, but loadResources, which runs after preAuthorize, returns user without admin, and its user replaces preAuthorize's; return admin in loadResources's user too, or return it under another key">();
  });
  it('still says no stage provides a subkey none has', () => {
    const p = HTPipe(
      Base,
      { finalAuthorize: (c: { user: { owner: boolean } }) => c.user.owner },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.user.owner, but no stage that runs before finalAuthorize provides it'>();
  });
});
