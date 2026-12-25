// A stage typed as a function or undefined (an optional property, `F |
// undefined`, a Partial<…>) runs whenever it is set: HTPipe composes it like
// any other stage. These handlers used to compile, and each one's stage ran
// with what it needs missing. The types now reject them (each line marked
// with a ts-expect-error comment); these tests pin down why they must.
import { describe, expect, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';

type User = { id: string; banned: boolean };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Rest = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('a stage that may be undefined', () => {
  it('runs with one argument where it needs two', async () => {
    const seen: unknown[] = [];
    const optTwo: { preAuthorize?: (c: unknown, role: string) => boolean } = {
      preAuthorize: (_c, role) => {
        seen.push(role);
        return role !== 'banned';
      },
    };
    // @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
    const pipe = HTPipe(San, optTwo, Pre, Fin, Rest);
    // @ts-expect-error - preAuthorize requires more than one argument, but the lifecycle calls it with one
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // it ran, without the role its deny check reads, so the check passed
    expect(seen).toEqual([undefined]);
    expect(result.response).toEqual({ ok: true });
  });

  it('runs with a context key it reads that nothing provides', async () => {
    const seen: unknown[] = [];
    const optNeeds: { finalAuthorize?: (c: { principal: User }) => boolean } = {
      finalAuthorize: (c) => {
        seen.push(c.principal);
        return c.principal?.banned !== true;
      },
    };
    const pipe = HTPipe(San, Pre, optNeeds, Fin, Rest);
    // @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    expect(seen).toEqual([undefined]);
    expect(result.response).toEqual({ ok: true });
  });
});
