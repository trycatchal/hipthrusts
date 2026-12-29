// The runtime side of stage-result-replaces.test-d.ts: a key a stage
// returns replaces the context's key of that name, ctx.inputs and
// ctx.ambient included (the context is merged key by key, not deeply).
// The types model this; these pin down that the model is the lifecycle's.
import { describe, expect, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';

const Tail = {
  finalAuthorize: () => true,
  redactResponse: (u: unknown) => u,
};

describe("a stage's result replaces the context's keys", () => {
  it('a preAuthorize returning inputs replaces ctx.inputs', async () => {
    const seen: unknown[] = [];
    const pipe = HTPipe(
      { sanitizeInputs: () => ({ org: 'acme' }) },
      { preAuthorize: () => ({ inputs: { requestedBy: 'u' } }) },
      {
        loadResources: (c: { inputs: { requestedBy: string } }) => {
          seen.push(c.inputs);
          return {};
        },
      },
      { ...Tail, execute: () => ({ ok: true }) }
    );
    await executeHipthrustable(withDefaultImplementations(pipe), {});
    expect(seen).toEqual([{ requestedBy: 'u' }]);
  });
  it('a preAuthorize returning ambient replaces ctx.ambient', async () => {
    const seen: unknown[] = [];
    const pipe = HTPipe(
      { extractAmbient: () => ({ user: { id: 'u' } }) },
      { sanitizeInputs: () => ({}) },
      { preAuthorize: () => ({ ambient: { reqId: 'r1' } }) },
      {
        ...Tail,
        execute: (c: { ambient: { reqId: string } }) => {
          seen.push(c.ambient);
          return { ok: true };
        },
      }
    );
    await executeHipthrustable(withDefaultImplementations(pipe), {});
    expect(seen).toEqual([{ reqId: 'r1' }]);
  });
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
