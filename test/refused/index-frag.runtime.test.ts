// Runtime behaviour of valid code the index-frag refusal rejects (see
// index-frag.test-d.ts): a fragment typed with an index signature next to
// the stage it declares, holding only that stage, runs it as declared.
// The lines the refusal rejects end with `// refused: index-frag`; reviving
// support should make them compile, and these tests keep passing.
import { describe, expect, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
import { HipForbidden } from '../../src/errors.js';

type AnyFn = (...a: any[]) => any;
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Fin = { finalAuthorize: () => true };
const Rest = {
  execute: () => ({ secret: 'staff only' }),
  redactResponse: (u: { secret: string }) => u,
};

describe('refused: index-frag (runtime)', () => {
  it('a fragment with an index signature and a declared preAuthorize', async () => {
    const gate = (
      allow: boolean
    ): Record<string, AnyFn> & { preAuthorize?: () => boolean } => ({
      preAuthorize: () => allow,
    });
    const run = (allow: boolean) =>
      executeHipthrustable(
        withDefaultImplementations(HTPipe(San, gate(allow), Fin, Rest)), // refused: index-frag
        {}
      );
    expect((await run(true)).response).toEqual({ secret: 'staff only' });
    await expect(run(false)).rejects.toBeInstanceOf(HipForbidden);
  });
});
