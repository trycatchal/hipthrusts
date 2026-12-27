// After a stage that may contribute a key (a loader returning { doc } or
// nothing), the next inline stage's context is a union: in HTPipeWithInfer
// and stagesAfter each member has the keys only others have as optional
// undefined, as TypeScript types the object literals of a conditional, so
// c.doc?.owner compiles (on the plain union it was TS2339) and the stage
// can still narrow. finishPipe types its handler as 1.4.0 did.

import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  stagesAfter,
} from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type Doc = { owner: string };
declare function getDoc(id: string): Doc | undefined;

const Base = HTPipe(
  { sanitizeInputs: (u: { query: { id: string } }) => ({ id: u.query.id }) },
  { preAuthorize: () => true as const }
);
const Tail = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('the context after a stage that may contribute a key', () => {
  it('gives the members without it the key as optional undefined', () => {
    const p = HTPipeWithInfer(
      Base,
      {
        loadResources: (c) => {
          const doc = getDoc(c.inputs.id);
          return doc ? { doc } : undefined;
        },
      },
      {
        finalAuthorize: (c) => {
          expectTypeOf(c.doc).toEqualTypeOf<Doc | undefined>();
          return c.doc?.owner === 'x';
        },
      },
      Tail
    );
    toExpressHandler(p);
    const after = stagesAfter(Base, {
      loadResources: (c) =>
        c.inputs.id ? { doc: { owner: c.inputs.id } } : null,
      finalAuthorize: (c) => c.doc !== undefined && c.doc.owner === 'x',
    });
    toExpressHandler(HTPipe(Base, after, Tail));
  });
  it('still narrows on a discriminant', () => {
    const p = HTPipeWithInfer(
      Base,
      {
        loadResources: (c) =>
          c.inputs.id === 'a'
            ? { kind: 'a' as const, a: 1 }
            : { kind: 'b' as const, b: 'x' },
      },
      {
        finalAuthorize: (c) => (c.kind === 'a' ? c.a === 1 : c.b === 'x'),
      },
      Tail
    );
    toExpressHandler(p);
  });
  it('still requires a key read as present', () => {
    HTPipeWithInfer(
      Base,
      { loadResources: (c) => (c.inputs.id ? { doc: { owner: 'o' } } : null) },
      // @ts-expect-error - 'c.doc' is possibly 'undefined'
      { finalAuthorize: (c) => c.doc.owner === 'x' }
    );
  });
  it('is the plain union in finishPipe, which types its handler as 1.4.0 did', () => {
    const Loaded = HTPipe(Base, {
      loadResources: (c: { inputs: { id: string } }) => {
        const doc = getDoc(c.inputs.id);
        return doc ? { doc } : undefined;
      },
    });
    toExpressHandler(
      finishPipe(Loaded, {
        finalAuthorize: (c) => ('doc' in c ? c.doc.owner === 'x' : false),
        ...Tail,
      })
    );
  });
});

describe('a sanitizer or redactor after one that may return a falsy value', () => {
  // (the lifecycle passes the one before's output || {})
  const MaybeQ = {
    sanitizeInputs: (u: { query: { q?: string } }) =>
      u.query.q ? { q: u.query.q } : null,
  };
  const Rest = {
    preAuthorize: () => true as const,
    finalAuthorize: () => true as const,
    execute: (): { a: string } | null => null,
  };
  it('may read its keys as optional', () => {
    toExpressHandler(
      HTPipe(
        MaybeQ,
        { sanitizeInputs: (u: { q?: string }) => ({ q: u.q ?? '' }) },
        Rest,
        { redactResponse: (u: { a: string } | null) => u },
        { redactResponse: (u: { a?: string }) => ({ a: u.a ?? '' }) }
      )
    );
  });
  it('may not read them as present', () => {
    expectTypeOf(
      // @ts-expect-error - sanitizeInputs reads unsafeInputs.q, but the sanitizeInputs before it may return a result without it
      HTPipe(MaybeQ, { sanitizeInputs: (u: { q: string }) => ({ q: u.q }) })
    ).not.toBeNever();
  });
});

describe('a union with a non-object member', () => {
  it('keeps the member as it is', () => {
    // (execute's Thing | null: the null isn't given Thing's keys, which
    // made it never, and the redactor's parameter Thing alone)
    const p = HTPipeWithInfer(
      Base,
      { loadResources: (c) => ({ doc: getDoc(c.inputs.id) ?? null }) },
      {
        finalAuthorize: () => true,
        execute: (c) => c.doc,
        redactResponse: (u) => {
          expectTypeOf(u).toEqualTypeOf<Doc | null>();
          return u ? { owner: u.owner } : null;
        },
      }
    );
    toExpressHandler(p);
  });
});
