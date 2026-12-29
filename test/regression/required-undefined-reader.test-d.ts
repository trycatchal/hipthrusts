// A stage that reads a key as required but typed with undefined (`doc:
// Doc | undefined`, `inputs: { q: string | undefined }`), after a stage
// that may leave it out (`doc?: Doc`, zod's `.optional()` output), reads
// undefined then, which its type allows: it is accepted, as the optional
// key is. (It got "the stages before execute provide it with a type that
// isn't assignable to the one read there".) A key without undefined, or
// with another type, or that nothing provides, is still refused.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

type Doc = { id: string };
const San = {
  sanitizeInputs: (u: {
    query: { q?: string };
  }): { id: string; q?: string } => ({
    id: 'x',
    ...(u.query.q ? { q: u.query.q } : {}),
  }),
};
const Pre = { preAuthorize: () => true };
const Load = { loadResources: (): { doc?: Doc } => ({}) };
const Tail = {
  finalAuthorize: () => true,
  redactResponse: (u: { q: string }) => u,
};

describe('a required key typed with undefined, after an optional one', () => {
  it('is accepted', () => {
    toExpressHandler(
      HTPipe(San, Pre, Tail, {
        execute: (c: { inputs: { q: string | undefined } }) => ({
          q: c.inputs.q ?? '',
        }),
      })
    );
    toExpressHandler(
      HTPipe(San, Pre, Load, Tail, {
        execute: (c: { doc: Doc | undefined }) => ({ q: c.doc?.id ?? '' }),
      })
    );
    toExpressHandler(
      HTPipeWithInfer(San, Pre, Load, Tail, {
        execute: (c: { doc: Doc | undefined }) => ({ q: c.doc?.id ?? '' }),
      })
    );
    // (a hand-written config)
    toExpressHandler(
      HTPipe({
        ...San,
        ...Pre,
        ...Load,
        ...Tail,
        execute: (c: {
          doc: Doc | undefined;
          inputs: { id: string; q: string | undefined };
        }) => ({ q: c.doc?.id ?? c.inputs.q ?? c.inputs.id }),
      })
    );
  });

  it('is still refused without undefined, with another type, or unprovided', () => {
    const noUndefined = HTPipe(San, Pre, Load, Tail, {
      execute: (c: { doc: Doc }) => ({ q: c.doc.id }),
    });
    expectTypeOf<
      Msg<typeof noUndefined>
    >().toEqualTypeOf<"hipthrusts: execute reads ctx.doc, but loadResources may return a result without it; declare it optional in execute's context (doc?: …) and handle the missing case">();
    const otherType = HTPipe(San, Pre, Tail, {
      execute: (c: { inputs: { q: number | undefined } }) => ({
        q: String(c.inputs.q),
      }),
    });
    expectTypeOf<
      Msg<typeof otherType>
    >().toEqualTypeOf<'hipthrusts: execute reads ctx.inputs.q as number, but the stages before execute provide it as string'>();
    const unprovided = HTPipe(San, Pre, Tail, {
      execute: (c: { doc: Doc | undefined }) => ({ q: c.doc?.id ?? '' }),
    });
    expectTypeOf<
      Msg<typeof unprovided>
    >().toEqualTypeOf<'hipthrusts: execute reads ctx.doc, but no stage that runs before execute provides it'>();
    const unprovidedInput = HTPipe(San, Pre, Tail, {
      execute: (c: { inputs: { r: string | undefined } }) => ({
        q: c.inputs.r ?? '',
      }),
    });
    expectTypeOf<
      Msg<typeof unprovidedInput>
    >().toEqualTypeOf<'hipthrusts: execute reads ctx.inputs.r, but no stage that runs before execute provides it'>();
  });
});
