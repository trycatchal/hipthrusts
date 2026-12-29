// Compositions whose types used to compile although a stage ran with a
// value of another type than it declares. The types now reject each one
// (the line marked with a ts-expect-error comment); these tests pin down
// what happens at runtime, and so why they must.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  HTPipe,
  LoadResourcesTo,
  PreAuthorizeTo,
  SanitizeInputs,
  SanitizeInputsSlices,
  finishPipe,
} from '../src/index.js';
import { htZodFactory } from '../src/zod.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';
import { HipForbidden } from '../src/errors.js';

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
    // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    const pipe = HTPipe(San, GivesPrin, anon, NotBanned, Rest);
    // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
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
    // @ts-expect-error - redactResponse reads unsafe.ok, but not every execute result has it
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // the redactor, typed to pass on only ok, passed on the whole result
    expect(result.response).toEqual({ secret: 's', note: 'internal' });
  });

  it('a stage that may be undefined, with a union return, replaces a contribution with another type', async () => {
    const banned: User = { id: 'u1', role: 'banned' };
    const GivesPrin = { preAuthorize: () => ({ principal: banned }) };
    const Header = {
      extractAmbient: (raw: { as?: string }) => ({ as: raw.as }),
    };
    // a feature-flagged stage whose return is annotated as a union
    const flag = true;
    const actAs = (c: {
      ambient: { as?: string };
    }): { principal: string } | {} =>
      c.ambient.as ? { principal: c.ambient.as } : {};
    const NotBanned = {
      finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
    };
    const pipe = HTPipe(
      Header,
      San,
      GivesPrin,
      // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
      { preAuthorize: flag ? actAs : undefined },
      NotBanned,
      Rest
    );
    // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    const handler = withDefaultImplementations(pipe);
    // without the header the banned principal is denied; with it, the
    // deny check reads 'anon'.role (undefined)
    await expect(executeHipthrustable(handler, {})).rejects.toBeInstanceOf(
      HipForbidden
    );
    const result = await executeHipthrustable(handler, { as: 'anon' });
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a pipe spread with a non-stage key added still has a stage that may be undefined read a key nothing provides', async () => {
    const seen: unknown[] = [];
    // typed as a stage that may be undefined, and set
    const maybeFinal: {
      finalAuthorize?: (c: { principal?: User }) => boolean;
    } = {
      finalAuthorize: (c) => {
        seen.push(c.principal);
        return c.principal?.role !== 'banned';
      },
    };
    // @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    const pipe = HTPipe(San, Pre, maybeFinal, Fin, Rest);
    const withMeta = { ...pipe, responseMeta: { status: 201 } };
    // @ts-expect-error - finalAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    const handler = withDefaultImplementations(withMeta);
    const result = await executeHipthrustable(handler, {});
    // the "not banned" check ran with no principal at all, and passed
    expect(seen).toEqual([undefined]);
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a pipe with one stage replaced still has its other stages read what they declare', async () => {
    const seen: unknown[] = [];
    // an optional key nothing provides
    const NotBanned = {
      finalAuthorize: (c: { principal?: User }) => {
        seen.push(c.principal);
        return c.principal?.role !== 'banned';
      },
    };
    const pipe = HTPipe(San, Pre, NotBanned, Rest);
    const replaced = { ...pipe, execute: () => ({ secret: 'v2' }) };
    // @ts-expect-error - finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it
    const handler = withDefaultImplementations(replaced);
    const result = await executeHipthrustable(handler, {});
    expect(seen).toEqual([undefined]);
    expect(result.response).toEqual({ secret: 'v2' });
  });

  it('a finishPipe trailing loader that may be undefined, read by an inline finalAuthorize', async () => {
    const flag = false as boolean;
    const front = HTPipe(San, {
      preAuthorize: () => ({ principal: { id: 'u1', role: 'user' } }),
    });
    // every document is locked
    const loadLock = async () => ({ locked: true as boolean });
    // @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
    const pipe = finishPipe(front, {
      loadResources: flag ? loadLock : undefined,
      finalAuthorize: (c) => !c.locked,
      ...Rest,
    });
    // @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // the "not locked" check read no lock at all, and passed
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a finishPipe trailing redactor reads a key the execute result of the pipe has not', async () => {
    const seen: unknown[] = [];
    const pipe = HTPipe(San, Pre, Fin, { execute: () => ({ id: 'd1' }) });
    const finished = finishPipe(pipe, {
      redactResponse: (u: { id: string; ownerId: string }) => {
        seen.push(u.ownerId);
        return { id: u.id };
      },
    });
    // @ts-expect-error - redactResponse reads unsafe.ownerId, but the execute result has no such key
    const handler = withDefaultImplementations(finished);
    const result = await executeHipthrustable(handler, {});
    expect(seen).toEqual([undefined]);
    expect(result.response).toEqual({ id: 'd1' });
  });

  it('a loader replaces a key a preAuthorize provides, and a later stage reads the earlier type', async () => {
    const banned: User = { id: 'u1', role: 'banned' };
    const GivesPrin = { preAuthorize: () => ({ principal: banned }) };
    // a loader of a later kind, returning the same key with another type
    const Anon = { loadResources: async () => ({ principal: 'anon' }) };
    const NotBanned = {
      finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
    };
    const pipe = HTPipe(San, GivesPrin, Anon, NotBanned, Rest);
    // @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // the deny check read 'anon'.role (undefined), so it let a banned
    // principal through
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a preAuthorize typed `X | undefined` replaces a contribution with another type', async () => {
    const banned: User = { id: 'u1', role: 'banned' };
    const GivesPrin = { preAuthorize: () => ({ principal: banned }) };
    const actAs = (): { principal: string } | undefined => ({
      principal: 'anon',
    });
    const NotBanned = {
      finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
    };
    const pipe = HTPipe(
      San,
      GivesPrin,
      { preAuthorize: actAs },
      NotBanned,
      Rest
    );
    // @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a finishPipe trailing handler typed as a union, one member without the loader its finalAuthorize reads', async () => {
    const front = HTPipe(San, Pre);
    const loadLock = async () => ({ locked: true });
    const NotLocked = (c: { locked: boolean }) => !c.locked;
    const pick = (withLoader: boolean) =>
      withLoader
        ? { loadResources: loadLock, finalAuthorize: NotLocked, ...Rest }
        : { finalAuthorize: NotLocked, ...Rest };
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    const finished = finishPipe(front, pick(false));
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    const handler = withDefaultImplementations(finished);
    const result = await executeHipthrustable(handler, {});
    // nothing loaded `locked`, so the lock check read undefined and let
    // the request through
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a finishPipe trailing loader typed `X | undefined` replaces a contribution with another type', async () => {
    const banned: User = { id: 'u1', role: 'banned' };
    const front = HTPipe(San, { preAuthorize: () => ({ principal: banned }) });
    const actAs = (): { principal: string } | undefined => ({
      principal: 'anon',
    });
    const finished = finishPipe(front, {
      loadResources: actAs,
      finalAuthorize: (c: { principal: User }) => c.principal.role !== 'banned',
      ...Rest,
    });
    // @ts-expect-error - finalAuthorize reads ctx.principal as an object, but the stages before finalAuthorize provide it as string
    const handler = withDefaultImplementations(finished);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a stage whose context parameter is optional still gets the context', async () => {
    const pipe = HTPipe(
      San,
      Pre,
      // @ts-expect-error - finalAuthorize's context parameter is optional or a union type; the lifecycle always passes finalAuthorize one context object: type it as one object type, with the keys that may be missing optional
      {
        finalAuthorize: (c?: { principal: User }) =>
          c?.principal?.role !== 'banned',
      },
      Rest
    );
    // @ts-expect-error - finalAuthorize's context parameter is optional or a union type; the lifecycle always passes finalAuthorize one context object: type it as one object type, with the keys that may be missing optional
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // the context is passed (without principal), so the deny check read
    // undefined and let the request through
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a finishPipe trailing loader that returns undefined on one path, read by a declared finalAuthorize', async () => {
    const front = HTPipe(San, Pre);
    const isBlocked = async () => true; // every user is blocked
    const finished = finishPipe(front, {
      loadResources: async (c: { inputs: { id: string } }) => {
        if (c.inputs.id === 'x') return undefined;
        return { blocked: await isBlocked() };
      },
      finalAuthorize: (c: { blocked: boolean }) => !c.blocked,
      ...Rest,
    });
    // @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
    const handler = withDefaultImplementations(finished);
    const result = await executeHipthrustable(handler, {});
    // the loader's undefined is read as {}, so the block check read
    // undefined and let a blocked user through
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a loader typed `R | {}` that returns {}, read by a declared finalAuthorize', async () => {
    const MaybeBlocked = {
      loadResources: async (): Promise<{ blocked: boolean } | {}> => ({}),
    };
    const NotBlocked = {
      finalAuthorize: (c: { blocked: boolean }) => !c.blocked,
    };
    const pipe = HTPipe(San, Pre, MaybeBlocked, NotBlocked, Rest);
    // @ts-expect-error - finalAuthorize reads ctx.blocked, but loadResources may return a result without it; declare it optional in finalAuthorize's context (blocked?: …) and make finalAuthorize deny when it is missing
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a preAuthorize typed `{ k } | {}` that returns {}, read by a declared finalAuthorize in a later fragment', async () => {
    const front = HTPipe(San, Pre);
    const MaybeLocked = { preAuthorize: (): { locked: boolean } | {} => ({}) };
    const NotLocked = {
      finalAuthorize: (c: { locked: boolean }) => !c.locked,
    };
    const pipe = HTPipe(front, MaybeLocked, NotLocked, Rest);
    // @ts-expect-error - finalAuthorize reads ctx.locked, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (locked?: …) and make finalAuthorize deny when it is missing
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // {} is truthy, so preAuthorize allowed the request, and the lock
    // check read undefined
    expect(result.response).toEqual({ secret: 'staff only' });
  });
  it('an authorizer typed `{ k } | true` that returns true, read by a declared execute', async () => {
    const MaybeScoped = {
      finalAuthorize: (): { scope: string } | true => true,
    };
    const pipe = HTPipe(San, Pre, MaybeScoped, {
      execute: (c: { scope: string }) => ({
        secret: c.scope === 'none' ? 'nothing' : 'staff only',
      }),
      redactResponse: (u: { secret: string }) => u,
    });
    // @ts-expect-error - execute reads ctx.scope, but finalAuthorize may return a result without it; declare it optional in execute's context (scope?: …) and handle the missing case
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // true passes and contributes nothing, so execute read undefined
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('an HTPipe stage whose context is typed with an index signature', async () => {
    const NotBlocked = {
      finalAuthorize: (c: Record<string, boolean>) => !c.blocked,
    };
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const pipe = HTPipe(San, Pre, NotBlocked, Rest);
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // nothing provides ctx.blocked, so the block check read undefined
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a finishPipe stage whose context is typed with an index signature', async () => {
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const finished = finishPipe(HTPipe(San, Pre), {
      finalAuthorize: (c: Record<string, boolean>) => !c.blocked,
      ...Rest,
    });
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const handler = withDefaultImplementations(finished);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a fragment typed with an index signature, holding a stage the types cannot see', async () => {
    // a finalAuthorize that only the index signature declares: the types
    // read no finalAuthorize here, yet the lifecycle composes and calls it
    const flags: Record<string, (c: { blocked?: boolean }) => boolean> = {
      finalAuthorize: (c) => !c.blocked,
    };
    // @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
    const pipe = HTPipe(San, Pre, Fin, flags, Rest);
    // @ts-expect-error - this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    // nothing provides ctx.blocked, so the hidden check read undefined
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('an HTPipe stage whose context is typed with an unknown-valued index signature', async () => {
    // the rewrite the old sentence offered: it requires nothing, so the
    // deny check reads a key nothing provides as undefined
    const NotBlocked = {
      finalAuthorize: (c: Record<string, unknown>) => !c.blocked,
    };
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const pipe = HTPipe(San, Pre, NotBlocked, Rest);
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a finishPipe stage whose context is typed with a template-literal index signature', async () => {
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const finished = finishPipe(HTPipe(San, Pre), {
      finalAuthorize: (c: Record<`is${string}`, boolean>) => !c.isBlocked,
      ...Rest,
    });
    // @ts-expect-error - finalAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys finalAuthorize reads (a context typed any opts out)
    const handler = withDefaultImplementations(finished);
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('two composed extractAmbient stages, the first with a falsy result (`session && { readOnly }`)', async () => {
    type Raw = { session?: { readOnly: boolean } };
    const SessionAmb = {
      extractAmbient: (raw: Raw) =>
        raw.session && { readOnly: raw.session.readOnly },
    };
    const ReqId = { extractAmbient: () => ({ reqId: 'r1' }) };
    const Write = {
      preAuthorize: (c: { ambient: { readOnly: boolean } }) =>
        !c.ambient.readOnly,
    };
    const pipe = HTPipe(SessionAmb, ReqId, San, Write, Fin, Rest);
    // @ts-expect-error - preAuthorize reads ctx.ambient.readOnly, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { readOnly?: … }) and make preAuthorize deny when it is missing
    const handler = withDefaultImplementations(pipe);
    // a read-only session is denied
    await expect(
      executeHipthrustable(handler, { session: { readOnly: true } })
    ).rejects.toBeInstanceOf(HipForbidden);
    // no session: the composed extractor read `undefined || {}`, so the
    // write check read readOnly as undefined and let the request through
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
    // the deny-safe reader compiles
    const Safe = {
      preAuthorize: (c: { ambient: { readOnly?: boolean } }) =>
        c.ambient.readOnly === false,
    };
    const safe = withDefaultImplementations(
      HTPipe(SessionAmb, ReqId, San, Safe, Fin, Rest)
    );
    await expect(executeHipthrustable(safe, {})).rejects.toBeInstanceOf(
      HipForbidden
    );
  });

  it('two composed extractInputs stages, the first with a falsy result, read by the sanitizer', async () => {
    type Raw = { dryRun?: string; id: string };
    const DryRun = {
      extractInputs: (raw: Raw) => raw.dryRun && { dryRun: raw.dryRun === '1' },
    };
    const Id = { extractInputs: (raw: { id: string }) => ({ id: raw.id }) };
    // the sanitizer trusts the extractors' types for dryRun
    const Trusting = {
      sanitizeInputs: (u: { dryRun: boolean; id: string }) => ({
        dryRun: u.dryRun,
        id: u.id,
      }),
    };
    const WriteUnlessDry = {
      execute: (c: { inputs: { dryRun: boolean } }) => ({
        wrote: c.inputs.dryRun !== true,
        dryRun: c.inputs.dryRun,
      }),
      redactResponse: (u: { wrote: boolean; dryRun: boolean }) => u,
    };
    const pipe = HTPipe(DryRun, Id, Trusting, Pre, Fin, WriteUnlessDry);
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.dryRun, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (dryRun?: …) and handle the missing case
    const handler = withDefaultImplementations(pipe);
    // no dryRun given: the composed extractor read `'' || {}`, so the
    // sanitizer passed dryRun on as undefined, typed boolean
    const result = await executeHipthrustable(handler, { dryRun: '', id: 'a' });
    expect(result.response).toEqual({ wrote: true, dryRun: undefined });
  });

  it('a string-guarded authorizer (`token && { principal }`) compiles, and denies an empty token', async () => {
    const Amb = {
      extractAmbient: (raw: { token?: string }) => ({ token: raw.token }),
    };
    const pipe = HTPipe(
      Amb,
      San,
      {
        preAuthorize: (c: { ambient: { token?: string } }) =>
          c.ambient.token && { principal: { id: c.ambient.token } },
      },
      { finalAuthorize: (c: { principal: { id: string } }) => !!c.principal },
      {
        execute: (c: { principal: { id: string } }) => ({
          who: c.principal.id,
        }),
      },
      { redactResponse: (u: { who: string }) => u }
    );
    const handler = withDefaultImplementations(pipe);
    for (const raw of [{}, { token: '' }])
      await expect(executeHipthrustable(handler, raw)).rejects.toBeInstanceOf(
        HipForbidden
      );
    const result = await executeHipthrustable(handler, { token: 'u1' });
    expect(result.response).toEqual({ who: 'u1' });
  });

  it('a *To helper given a store key typed as a union, read by the key it did not store', async () => {
    // a reusable loader factory: every call's key is typed as the union
    const flagLoader = (key: 'suspended' | 'archived') =>
      LoadResourcesTo(async () => true, key);
    const NotSuspended = {
      finalAuthorize: (c: { suspended: boolean }) => !c.suspended,
    };
    const pipe = HTPipe(San, Pre, flagLoader('archived'), NotSuspended, Rest);
    // @ts-expect-error - finalAuthorize reads ctx.suspended, but loadResources may return a result without it; declare it optional in finalAuthorize's context (suspended?: …) and make finalAuthorize deny when it is missing
    const handler = withDefaultImplementations(pipe);
    // the account is flagged (under archived), but the deny check read
    // ctx.suspended, which nothing stored
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
    // the deny-safe reader compiles, and denies
    const Safe = {
      finalAuthorize: (c: { suspended?: boolean }) => c.suspended === false,
    };
    const safe = withDefaultImplementations(
      HTPipe(San, Pre, flagLoader('archived'), Safe, Rest)
    );
    await expect(executeHipthrustable(safe, {})).rejects.toBeInstanceOf(
      HipForbidden
    );
  });

  it('a key under ctx.ambient that no extractor provides, read optional next to a provided one', async () => {
    const ReqId = { extractAmbient: () => ({ reqId: 'r1' }) };
    const NotBlocked = {
      preAuthorize: (c: { ambient: { reqId: string; blocked?: boolean } }) =>
        !c.ambient.blocked,
    };
    const pipe = HTPipe(ReqId, San, NotBlocked, Fin, Rest);
    // @ts-expect-error - preAuthorize reads ctx.ambient.blocked, but no stage that runs before preAuthorize provides it
    const handler = withDefaultImplementations(pipe);
    // nothing extracts blocked, so the deny check passes everyone
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('PreAuthorizeTo with a `user ?? false` projector compiles with a reader of the user, and denies without one', async () => {
    const Amb = {
      extractAmbient: (raw: { user?: User }) => ({ user: raw.user }),
    };
    const pipe = HTPipe(
      Amb,
      San,
      PreAuthorizeTo(
        (c: { ambient: { user?: User } }) => c.ambient.user ?? false,
        'principal'
      ),
      {
        finalAuthorize: (c: { principal: User }) =>
          c.principal.role === 'admin',
      },
      {
        execute: (c: { principal: User }) => ({ who: c.principal.id }),
        redactResponse: (u: { who: string }) => u,
      }
    );
    const handler = withDefaultImplementations(pipe);
    // a false projection denies: nothing is stored, nothing later runs
    await expect(executeHipthrustable(handler, {})).rejects.toBeInstanceOf(
      HipForbidden
    );
    // a passing one stores the value itself, never false
    const result = await executeHipthrustable(handler, {
      user: { id: 'u1', role: 'admin' },
    });
    expect(result.response).toEqual({ who: 'u1' });
  });

  it('a zod looseObject sanitizer provides its declared keys', async () => {
    const { SanitizeInputsWithZod } = htZodFactory();
    const Loose = z.looseObject({ body: z.object({ title: z.string() }) });
    const pipe = HTPipe(
      { extractInputs: (raw: { body: unknown }) => ({ body: raw.body }) },
      SanitizeInputsWithZod(Loose),
      {
        preAuthorize: (c: { inputs: { body: { title: string } } }) =>
          c.inputs.body.title !== '',
      },
      Fin,
      {
        execute: (c: { inputs: { body: { title: string } } }) => ({
          title: c.inputs.body.title,
        }),
        redactResponse: (u: { title: string }) => u,
      }
    );
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {
      body: { title: 'hello' },
    });
    expect(result.response).toEqual({ title: 'hello' });
    await expect(
      executeHipthrustable(handler, { body: { title: '' } })
    ).rejects.toBeInstanceOf(HipForbidden);
  });

  it('a loader factory whose store key is typed as a template-literal pattern, read by a key it did not store', async () => {
    // every call's result is typed Record<`flag_${string}`, boolean>, which
    // counted as providing every flag_… key
    const flagLoader = (key: `flag_${string}`) =>
      LoadResourcesTo(async () => true, key);
    const NotSuspended = {
      finalAuthorize: (c: { flag_suspended?: boolean }) => !c.flag_suspended,
    };
    const pipe = HTPipe(
      San,
      Pre,
      flagLoader('flag_archived'),
      NotSuspended,
      Rest
    );
    // @ts-expect-error - loadResources returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved inputs, ambient and defer included; declare the keys it returns (Record<string, never> or {} for none)
    const handler = withDefaultImplementations(pipe);
    // the account is flagged (under flag_archived), but the deny check read
    // ctx.flag_suspended, which nothing stored
    const result = await executeHipthrustable(handler, {});
    expect(result.response).toEqual({ secret: 'staff only' });
    // a factory generic in its key types each call's result with its key:
    // this one compiles, and denies
    const flagLoaderK = <K extends `flag_${string}`>(key: K) =>
      LoadResourcesTo(async () => true, key);
    const safe = withDefaultImplementations(
      HTPipe(San, Pre, flagLoaderK('flag_suspended'), NotSuspended, Rest)
    );
    await expect(executeHipthrustable(safe, {})).rejects.toBeInstanceOf(
      HipForbidden
    );
  });

  it('a hand-written preAuthorize that reads a top-level key nothing provides', async () => {
    const NotBlocked = {
      preAuthorize: (c: { blocked: boolean }) => !c.blocked,
    };
    // @ts-expect-error - preAuthorize reads ctx.blocked, but no stage that runs before preAuthorize provides it
    const handler = withDefaultImplementations({
      ...San,
      ...NotBlocked,
      ...Fin,
      ...Rest,
    });
    // only extractAmbient and sanitizeInputs run before preAuthorize, so
    // ctx.blocked is undefined, and the deny check passes everyone
    const result = await executeHipthrustable(handler, { blocked: true });
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a slice-style sanitizer chained after a full-replace one keeps none of its keys', async () => {
    const Flags = SanitizeInputs((u: { blocked?: unknown; q?: unknown }) => ({
      blocked: u.blocked === true,
      q: String(u.q),
    }));
    const Query = SanitizeInputsSlices({ q: (q: unknown) => String(q) });
    const NotBlocked = {
      preAuthorize: (c: { inputs: { blocked: boolean } }) => !c.inputs.blocked,
    };
    const pipe = HTPipe(
      { extractInputs: (raw: { blocked?: boolean }) => raw },
      Flags,
      Query,
      NotBlocked,
      Fin,
      Rest
    );
    // @ts-expect-error - preAuthorize reads ctx.inputs.blocked, but no stage that runs before preAuthorize provides it
    const handler = withDefaultImplementations(pipe);
    // the slice sanitizer read Flags' output as its raw slices and returned
    // only q: ctx.inputs.blocked is undefined, and the deny check passes
    const result = await executeHipthrustable(handler, { blocked: true });
    expect(result.response).toEqual({ secret: 'staff only' });
  });

  it('a zod discriminatedUnion sanitizer, read by a stage that narrows by the discriminant', async () => {
    const { SanitizeInputsWithZod } = htZodFactory();
    const Pay = z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('card'), last4: z.string() }),
      z.object({ kind: z.literal('bank'), iban: z.string() }),
    ]);
    const pipe = HTPipe(
      { extractInputs: (raw: { body: unknown }) => raw.body },
      SanitizeInputsWithZod(Pay),
      {
        preAuthorize: (c: { inputs: z.infer<typeof Pay> }) =>
          c.inputs.kind === 'card'
            ? c.inputs.last4.length === 4
            : c.inputs.iban !== '',
      },
      Fin,
      Rest
    );
    const handler = withDefaultImplementations(pipe);
    const result = await executeHipthrustable(handler, {
      body: { kind: 'card', last4: '4242' },
    });
    expect(result.response).toEqual({ secret: 'staff only' });
    await expect(
      executeHipthrustable(handler, { body: { kind: 'bank', iban: '' } })
    ).rejects.toBeInstanceOf(HipForbidden);
  });
});
