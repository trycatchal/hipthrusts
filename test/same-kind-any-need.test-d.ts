// Two stages of a kind that read the same context key, one of them as
// `any`: the other's requirement of the key's type still holds. (An
// intersection of the two needs read `{ role: 'admin' } & any` as any,
// which erased the requirement: a stage typed 'admin' got 'member' at
// run time.) Each Msg<…> is the sentence the adapters report.
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import { HTPipe } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { htZodFactory } from '../src/zod.js';
import mongoose from 'mongoose';
import { htMongooseFactory } from '../src/mongoose.js';
import { toExpressHandler } from '../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
declare function v<T>(): T;

const { PojoToValidated } = htZodFactory();
const San = {
  sanitizeInputs: (u: unknown) => v<{ role?: 'admin' | 'member' }>(),
  preAuthorize: () => true,
};
const Tail = {
  finalAuthorize: () => true,
  execute: () => v<{}>(),
  redactResponse: (u: unknown) => v<{}>(),
};
const ReadsAdmin = {
  loadResources: (c: { inputs: { role: 'admin' } }) => v<{}>(),
};
const ReadsAny = { loadResources: (c: { inputs: any }) => v<{}>() };
type RoleMsg<Stage extends string> =
  `hipthrusts: ${Stage} reads ctx.inputs.role as 'admin', but the stages before ${Stage} provide it as 'member' | undefined`;

describe("a same-kind stage reading a key as any doesn't erase another's type", () => {
  it('after PojoToValidated (its context is { [key]: unknown })', () => {
    const pipe = HTPipe(
      San,
      ReadsAdmin,
      PojoToValidated('inputs', z.object({}).passthrough(), 'validated'),
      Tail
    );
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<RoleMsg<'loadResources'>>();
    // @ts-expect-error - loadResources reads ctx.inputs.role as 'admin', but …
    toExpressHandler(pipe);
  });

  it('the any reader after the typed one, or before it', () => {
    const after = HTPipe(San, ReadsAdmin, ReadsAny, Tail);
    const before = HTPipe(San, ReadsAny, ReadsAdmin, Tail);
    expectTypeOf<Msg<typeof after>>().toEqualTypeOf<RoleMsg<'loadResources'>>();
    expectTypeOf<Msg<typeof before>>().toEqualTypeOf<
      RoleMsg<'loadResources'>
    >();
  });

  it('for every kind whose stages share a context', () => {
    const pre = HTPipe(
      { sanitizeInputs: San.sanitizeInputs },
      { preAuthorize: (c: { inputs: { role: 'admin' } }) => true },
      { preAuthorize: (c: { inputs: any }) => true },
      Tail
    );
    const final = HTPipe(
      San,
      { finalAuthorize: (c: { inputs: { role: 'admin' } }) => true },
      { finalAuthorize: (c: { inputs: any }) => true },
      { execute: Tail.execute, redactResponse: Tail.redactResponse }
    );
    const exec = HTPipe(
      San,
      {
        finalAuthorize: () => true,
        execute: (c: { inputs: { role: 'admin' } }) => v<{}>(),
      },
      {
        execute: (c: { inputs: any }) => v<{}>(),
        redactResponse: Tail.redactResponse,
      }
    );
    const redact = HTPipe(
      San,
      Tail,
      {
        redactResponse: (u: unknown, c: { inputs: { role: 'admin' } }) =>
          v<{}>(),
      },
      { redactResponse: (u: unknown, c: { inputs: any }) => v<{}>() }
    );
    expectTypeOf<Msg<typeof pre>>().toEqualTypeOf<RoleMsg<'preAuthorize'>>();
    expectTypeOf<Msg<typeof final>>().toEqualTypeOf<
      RoleMsg<'finalAuthorize'>
    >();
    expectTypeOf<Msg<typeof exec>>().toEqualTypeOf<RoleMsg<'execute'>>();
    expectTypeOf<Msg<typeof redact>>().toEqualTypeOf<
      RoleMsg<'redactResponse'>
    >();
  });

  it('below the top level, and for a key nothing provides', () => {
    const nested = HTPipe(
      San,
      ReadsAdmin,
      { loadResources: (c: { inputs: { role: any } }) => v<{}>() },
      Tail
    );
    expectTypeOf<Msg<typeof nested>>().toEqualTypeOf<
      RoleMsg<'loadResources'>
    >();
    const none = HTPipe(
      { sanitizeInputs: (u: unknown) => v<{}>(), preAuthorize: () => true },
      ReadsAdmin,
      ReadsAny,
      Tail
    );
    expectTypeOf<
      Msg<typeof none>
    >().toEqualTypeOf<'hipthrusts: loadResources reads ctx.inputs.role, but no stage that runs before loadResources provides it'>();
  });

  it('still accepts the key when it is provided with the type read', () => {
    const ok = HTPipe(
      {
        sanitizeInputs: (u: unknown) => v<{ role: 'admin' }>(),
        preAuthorize: () => true,
      },
      ReadsAdmin,
      ReadsAny,
      { loadResources: (c: { inputs: any }) => v<{}>() },
      Tail
    );
    expectTypeOf<Msg<typeof ok>>().toEqualTypeOf<'ok'>();
    toExpressHandler(ok);
  });
});

describe("the Pojo helpers' contexts provide nothing they can't vouch for", () => {
  it('PojoToValidated and PojoToDocument read their key as unknown', () => {
    const validated = PojoToValidated('inputs', z.object({}), 'validated');
    const doc = htMongooseFactory(mongoose).PojoToDocument(
      'inputs',
      class {},
      'doc'
    );
    expectTypeOf<
      Parameters<typeof validated.loadResources>[0]
    >().toEqualTypeOf<{ inputs: unknown }>();
    expectTypeOf<Parameters<typeof doc.loadResources>[0]>().toEqualTypeOf<{
      inputs: unknown;
    }>();
  });
});
