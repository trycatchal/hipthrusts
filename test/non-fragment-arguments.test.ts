// HTPipe arguments that aren't fragments: the types now refuse each one
// (the line marked with a ts-expect-error comment); these tests pin down
// what happens at runtime, and so why they must. The check each was meant
// to add never runs, so a member passes an admin-only check.
import { describe, expect, it } from 'vitest';
import { FinalAuthorize, HTPipe } from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';
import { HipForbidden } from '../src/errors.js';

type User = { id: string; role: 'admin' | 'member' };
const member: User = { id: 'u1', role: 'member' };
const Signed = {
  sanitizeInputs: () => ({}),
  preAuthorize: () => ({ principal: member }),
};
const Rest = {
  finalAuthorize: () => true,
  execute: () => ({ secret: 'admins only' }),
  redactResponse: (u: { secret: string }) => u,
};
const AdminOnly = FinalAuthorize(
  (c: { principal: User }) => c.principal.role === 'admin'
);
// (the pipes below are refused by the types; this runs them as built)
const Ok = HTPipe(Signed, Rest);
const run = async (pipe: unknown) =>
  executeHipthrustable(withDefaultImplementations(pipe as typeof Ok), {});

describe('non-fragment HTPipe arguments', () => {
  it('a misspelt stage key: its check never runs', async () => {
    // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
    const pipe = HTPipe(Signed, Rest, {
      finalAuthorise: (c: { principal: User }) => c.principal.role === 'admin',
    });
    const result = await run(pipe);
    expect(result.response).toEqual({ secret: 'admins only' });
  });

  it('a bare stage function: its check never runs', async () => {
    // @ts-expect-error - argument 2 is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }
    const pipe = HTPipe(HTPipe(Signed, Rest), AdminOnly.finalAuthorize);
    const result = await run(pipe);
    expect(result.response).toEqual({ secret: 'admins only' });
  });

  it('an array of fragments: its checks never run', async () => {
    // @ts-expect-error - argument 2 is an array, not a fragment (an object of stages); pass each fragment as its own argument
    const pipe = HTPipe(HTPipe(Signed, Rest), [AdminOnly]);
    const result = await run(pipe);
    expect(result.response).toEqual({ secret: 'admins only' });
  });

  it('a string: nothing runs from it', async () => {
    // @ts-expect-error - argument 2 is 'admin', not a fragment (an object of stages)
    const pipe = HTPipe(HTPipe(Signed, Rest), 'admin');
    const result = await run(pipe);
    expect(result.response).toEqual({ secret: 'admins only' });
  });

  it('a spread pipe result with a misspelt key, at the core entry point', async () => {
    const spread = {
      ...HTPipe(Signed, Rest),
      finalAuthorise: AdminOnly.finalAuthorize,
    };
    // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
    const handler = withDefaultImplementations(spread);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'admins only' });
  });

  it('the fragment the sentences point to denies', async () => {
    const pipe = HTPipe(Signed, Rest, AdminOnly);
    await expect(run(pipe)).rejects.toBeInstanceOf(HipForbidden);
  });
});
