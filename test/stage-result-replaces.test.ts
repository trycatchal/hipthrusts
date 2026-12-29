// The runtime side of stage-result-replaces.test-d.ts: a key a stage
// returns replaces the context's key of that name (the context is merged
// key by key, not deeply), except the lifecycle's own inputs, ambient and
// defer, which a stage may not return. The types model this; these pin
// down that the model is the lifecycle's.
import { describe, expect, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';
import { HipInternal } from '../src/errors.js';

const Tail = {
  finalAuthorize: () => true,
  redactResponse: (u: unknown) => u,
};

describe("a stage's result replaces the context's keys", () => {
  it.each(['inputs', 'ambient'])(
    "a preAuthorize returning %s doesn't replace it: it fails with a 500 before the next stage",
    async (key) => {
      const seen: unknown[] = [];
      const pipe = (HTPipe as any)(
        { extractAmbient: () => ({ user: { id: 'u' } }) },
        { sanitizeInputs: () => ({ org: 'acme' }) },
        // (refused by the types too; see stage-result-replaces.test-d.ts)
        { preAuthorize: () => ({ [key]: { requestedBy: 'u' } }) },
        {
          loadResources: (c: { inputs: unknown; ambient: unknown }) => {
            seen.push(c);
            return {};
          },
        },
        { ...Tail, execute: () => ({ ok: true }) }
      );
      const error = await executeHipthrustable(
        withDefaultImplementations(pipe),
        {}
      ).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(HipInternal);
      expect(seen).toEqual([]);
    }
  );
  it("execute's result keys replace the earlier ones in the final context", async () => {
    const pipe = HTPipe(
      { sanitizeInputs: () => ({}) },
      { preAuthorize: () => true },
      { loadResources: () => ({ doc: { title: 't' } }) },
      { ...Tail, execute: () => ({ doc: 'replaced', response: 5 }) }
    );
    const result = await executeHipthrustable(
      withDefaultImplementations(pipe),
      {}
    );
    expect(result.context).toMatchObject({
      doc: 'replaced',
      response: { doc: 'replaced', response: 5 },
    });
  });
});
