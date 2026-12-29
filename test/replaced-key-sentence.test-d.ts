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
  it('names the stage whose key lacks a subkey none has', () => {
    // (it said "no stage that runs before finalAuthorize provides it",
    // though preAuthorize provides user)
    const p = HTPipe(
      Base,
      { finalAuthorize: (c: { user: { owner: boolean } }) => c.user.owner },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.user.owner, but the last preAuthorize that returns user returns it without owner; return owner in that user (a stage's user replaces the user of any stage before it, one of its own kind too)">();
  });
  it('names the kind when a later stage of the same kind replaces it', () => {
    // (it said "no stage that runs before finalAuthorize provides it")
    const p = HTPipe(
      Base,
      { preAuthorize: () => ({ user: { id: 'u' } }) },
      { finalAuthorize: (c: { user: { admin: boolean } }) => c.user.admin },
      Tail
    );
    expectTypeOf<
      Msg<typeof p>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.user.admin, but the last preAuthorize that returns user returns it without admin; return admin in that user (a stage's user replaces the user of any stage before it, one of its own kind too)">();
    const q = HTPipe(
      Base,
      { loadResources: () => ({ doc: { owner: 'u', t: 1 } }) },
      { loadResources: () => ({ doc: { t: 2 } }) },
      {
        finalAuthorize: (c: { doc: { owner: string } }) => c.doc.owner === 'u',
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof q>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.doc.owner, but the last loadResources that returns doc returns it without owner; return owner in that doc (a stage's doc replaces the doc of any stage before it, one of its own kind too)">();
  });
});
