// HTPipe arguments that aren't fragments: the types refuse each one (the
// line marked with a ts-expect-error comment). The check each was meant to
// add never ran, so a member passed an admin-only check; HTPipe now throws
// when it is called with one (for plain-JS callers and casts), with the
// types' sentence. The core entry points don't check their handler: a
// spread pipe result with a misspelt key still runs there without it.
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
    expect(() =>
      // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
      HTPipe(Signed, Rest, {
        finalAuthorise: (c: { principal: User }) =>
          c.principal.role === 'admin',
      })
    ).toThrow(
      new TypeError(
        'hipthrusts: HTPipe\'s argument 3 has the key "finalAuthorise", which is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse), or keep other data outside the stages: { note, handler }'
      )
    );
  });

  it('a bare stage function: its check never runs', async () => {
    expect(() =>
      // @ts-expect-error - argument 2 is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }
      HTPipe(HTPipe(Signed, Rest), AdminOnly.finalAuthorize)
    ).toThrow(
      "hipthrusts: HTPipe's argument 2 is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }"
    );
  });

  it('an array of fragments: its checks never run', async () => {
    expect(() =>
      // @ts-expect-error - argument 2 is an array, not a fragment (an object of stages); pass each fragment as its own argument
      HTPipe(HTPipe(Signed, Rest), [AdminOnly])
    ).toThrow(
      "hipthrusts: HTPipe's argument 2 is an array, not a fragment (an object of stages); pass each fragment as its own argument"
    );
  });

  it('a string: nothing runs from it', async () => {
    expect(() =>
      // @ts-expect-error - argument 2 is 'admin', not a fragment (an object of stages)
      HTPipe(HTPipe(Signed, Rest), 'admin')
    ).toThrow(
      "hipthrusts: HTPipe's argument 2 is a string, not a fragment (an object of stages)"
    );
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
