// Runtime behaviour of valid code the index-ctx refusal rejects (see
// index-ctx.test-d.ts): a stage whose context parameter is typed with an
// index signature, reading only keys the stages before it provide (or
// none, or denying when a key is missing), allows and denies as written.
// The lines the refusal rejects end with `// refused: index-ctx`; reviving
// support should make them compile, and these tests keep passing.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HTPipe } from '../../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
import { HipForbidden } from '../../src/errors.js';

type User = { id: string; role: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Rest = {
  execute: () => ({ secret: 'staff only' }),
  redactResponse: (u: { secret: string }) => u,
};

describe('refused: index-ctx (runtime)', () => {
  it('an unknown-valued index context that reads a provided key', async () => {
    const NotBlocked = {
      finalAuthorize: (c: Record<string, unknown>) => c.blocked === false,
    };
    const run = (blocked: boolean) =>
      executeHipthrustable(
        // prettier-ignore
        withDefaultImplementations(HTPipe(San, Pre, { loadResources: () => ({ blocked }) }, NotBlocked, Rest)), // refused: index-ctx
        {}
      );
    expect((await run(false)).response).toEqual({ secret: 'staff only' });
    await expect(run(true)).rejects.toBeInstanceOf(HipForbidden);
    // deny-safe: with nothing that provides it, the key reads undefined
    await expect(
      executeHipthrustable(
        withDefaultImplementations(HTPipe(San, Pre, NotBlocked, Rest)), // refused: index-ctx
        {}
      )
    ).rejects.toBeInstanceOf(HipForbidden);
  });

  it('a zod passthrough context that reads declared keys', async () => {
    const Ctx = z
      .object({ principal: z.object({ id: z.string(), role: z.string() }) })
      .passthrough();
    const NotBanned = {
      finalAuthorize: (c: z.infer<typeof Ctx>) => c.principal.role !== 'banned',
    };
    const run = (principal: User) =>
      executeHipthrustable(
        // prettier-ignore
        withDefaultImplementations(HTPipe(San, { preAuthorize: () => ({ principal }) }, NotBanned, Rest)), // refused: index-ctx
        {}
      );
    expect((await run({ id: 'u1', role: 'staff' })).response).toEqual({
      secret: 'staff only',
    });
    await expect(run({ id: 'u2', role: 'banned' })).rejects.toBeInstanceOf(
      HipForbidden
    );
  });

  it('an index context that reads no key', async () => {
    const result = await executeHipthrustable(
      // prettier-ignore
      withDefaultImplementations(HTPipe(San, { preAuthorize: (c: Record<string, unknown>) => !!c }, { finalAuthorize: () => true }, Rest)), // refused: index-ctx
      {}
    );
    expect(result.response).toEqual({ secret: 'staff only' });
  });
});
