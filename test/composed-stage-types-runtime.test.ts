// Compositions whose types used to compile although a stage ran with a
// value of another type than it declares. The types now reject each one
// (the line marked with a ts-expect-error comment); these tests pin down
// what happens at runtime, and so why they must.
import { describe, expect, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';

type User = { id: string; role: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Rest = {
  execute: () => ({ secret: 'staff only' }),
  redactResponse: (u: { secret: string }) => u,
};

describe('composed stage types', () => {
  it('a stage that may be undefined replaces a contribution with another type', async () => {
    const banned: User = { id: 'u1', role: 'banned' };
    const GivesPrin = { preAuthorize: () => ({ principal: banned }) };
    // typed as a stage that may be undefined, and set
    const anon: { preAuthorize?: () => { principal: string } } = {
      preAuthorize: () => ({ principal: 'anon' }),
    };
    const NotBanned = {
      finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
    };
    const pipe = HTPipe(San, GivesPrin, anon, NotBanned, Rest);
    // @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // the deny check read 'anon'.role (undefined), so it let a banned
    // principal through
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a later extractor reads a key an earlier one returns as another type', async () => {
    type Raw = { headers: Record<string, string | undefined> };
    const FromHeader = {
      extractAmbient: (raw: Raw) => ({
        isAdmin: raw.headers['x-admin'] ?? 'false',
      }),
    };
    const AdminFlag = {
      extractAmbient: (raw: { isAdmin: boolean }) => ({ admin: raw.isAdmin }),
    };
    const AdminOnly = {
      preAuthorize: (c: { ambient: { admin: boolean } }) => !!c.ambient.admin,
    };
    // @ts-expect-error - extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string
    const pipe = HTPipe(FromHeader, AdminFlag, San, AdminOnly, Fin, Rest);
    // @ts-expect-error - extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, { headers: {} });
    // no x-admin header: isAdmin is the string 'false', which is truthy
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('an execute result typed as a union reaches redactResponse as a member it does not take', async () => {
    const run = (): { secret: string; note: string } | { ok: boolean } => ({
      secret: 's',
      note: 'internal',
    });
    const pipe = HTPipe(San, Pre, Fin, {
      execute: run,
      redactResponse: (u: { ok: boolean }) => ({ ...u }),
    });
    // @ts-expect-error - redactResponse reads unsafe.ok, but the execute result has no such key
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // the redactor, typed to pass on only ok, passed on the whole result
    expect(result.response).toEqual({ secret: 's', note: 'internal' });
  });
});
