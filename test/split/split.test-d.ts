// The split: HTPipe only assembles fragments whose stages have declared
// types; extendPipe / stagesAfter / ContextAt type stages from the pipe they
// follow and check nothing. Each @ts-expect-error records the sentence the
// error reports on the next line (scripts/compare-upstream.mjs compares
// them).

import { describe, expectTypeOf, it } from 'vitest';
import {
  extendPipe,
  finishPipe,
  HTPipe,
  RedactResponse,
  stagesAfter,
  type ContextAt,
  type UnsafeAt,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string };
type Doc = { ownerId: string; secret: string };
declare const flag: boolean;
declare function getDoc(id: string): Promise<Doc>;

const WithAmbient = {
  extractAmbient: (raw: { user: User | null }) => ({ user: raw.user }),
};
const SignedIn = {
  preAuthorize: (c: { ambient: { user: User | null } }) =>
    c.ambient.user ? { principal: c.ambient.user } : false,
};
const Auth = HTPipe(WithAmbient, SignedIn);
const San = {
  sanitizeInputs: (u: { params: { id?: unknown } }) => ({
    id: String(u.params.id),
  }),
};
const Base = HTPipe(Auth, San);
const RequireOwner = {
  finalAuthorize: (c: { doc: { ownerId: string }; principal: User }) =>
    c.doc.ownerId === c.principal.id,
};
const Exec = { execute: (c: { doc: Doc }) => ({ ownerId: c.doc.ownerId }) };
const Redact = RedactResponse((u: { ownerId: string }) => ({ id: u.ownerId }));

describe('assembly', () => {
  it('composes declared fragments, partial or complete', () => {
    const LoadDoc = {
      loadResources: async (c: { inputs: { id: string } }) => ({
        doc: await getDoc(c.inputs.id),
      }),
    };
    const partial = HTPipe(San, LoadDoc, RequireOwner);
    const full = HTPipe(Auth, partial, Exec, Redact);
    toExpressHandler(full);
    // a partial pipe that needs keys a later fragment provides is fine
    expectTypeOf(partial).toHaveProperty('finalAuthorize');
  });

  it('reports a problem no later fragment can fix at the argument', () => {
    // @ts-expect-error - redactResponse takes unsafe as number, but the redactResponse before it returns an object
    HTPipe(Exec, Redact, { redactResponse: (x: number) => x });
  });

  it('reports what the pipe lacks where the pipe is used', () => {
    // @ts-expect-error - finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it
    toExpressHandler(HTPipe(Base, RequireOwner, Exec, Redact));
  });

  it("doesn't type an inline stage, and says what to do", () => {
    // @ts-expect-error - a stage in this HTPipe call has an unannotated parameter (or is typed unknown), and HTPipe doesn't infer stage types
    HTPipe(Base, {
      // @ts-expect-error - Property 'principal' does not exist on type 'HTPipe_does_not_type_inline_ctx__annotate_it_or_use_extendPipe'
      finalAuthorize: (c) => !!c.principal,
    });
    // zero-parameter and annotated inline stages are declared types
    toExpressHandler(
      HTPipe(
        Base,
        { finalAuthorize: () => true },
        { execute: (c: { principal: User }) => ({ ownerId: c.principal.id }) },
        Redact
      )
    );
  });
});

describe('extendPipe / stagesAfter / ContextAt', () => {
  it('types trailing stages from the pipe, and from each other', () => {
    const endpoint = extendPipe(Base, {
      loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
      finalAuthorize: (c) => c.doc.ownerId === c.principal.id,
      execute: (c) => ({ ownerId: c.doc.ownerId }),
      ...Redact,
      responseMeta: { status: 200 },
    });
    toExpressHandler(endpoint);
  });

  it('finishPipe is a deprecated alias', () => {
    toExpressHandler(
      finishPipe(Base, {
        loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
        ...RequireOwner,
        ...Exec,
        ...Redact,
      })
    );
  });

  it('stagesAfter returns a typed fragment to compose anywhere', () => {
    const LoadDoc = stagesAfter(Base, {
      loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
    });
    toExpressHandler(HTPipe(Base, LoadDoc, RequireOwner, Exec, Redact));
  });

  it('ContextAt types a named stage', () => {
    const load = async (c: ContextAt<typeof Base, 'loadResources'>) => ({
      doc: await getDoc(c.inputs.id),
    });
    expectTypeOf<
      ContextAt<typeof Base, 'loadResources'>['principal']
    >().toEqualTypeOf<User>();
    toExpressHandler(
      HTPipe(Base, { loadResources: load }, RequireOwner, Exec, Redact)
    );
    expectTypeOf<
      UnsafeAt<typeof Exec>
    >().toEqualTypeOf<{ ownerId: string }>();
  });

  it("checks nothing itself: HTPipe's checks report where the result is used", () => {
    const e = extendPipe(Base, {
      finalAuthorize: () => true,
      execute: () => 5,
      ...Redact,
    });
    // @ts-expect-error - redactResponse takes unsafe as an object, but execute returns number
    toExpressHandler(e);
  });

  it('names a key that is neither a stage nor responseMeta', () => {
    // @ts-expect-error - exectue is not a stage or responseMeta, so it would be ignored; check its spelling
    extendPipe(Base, { exectue: () => 1 });
  });

  it("a spread-in redactor's any context doesn't erase the others", () => {
    extendPipe(Base, {
      execute: (c) => {
        // @ts-expect-error - is not assignable to type 'number'
        const n: number = c;
        return { ownerId: String(n) };
      },
      ...RedactResponse((u: { ownerId: string }) => u),
    });
  });

  it("types a functional responseMeta's context", () => {
    extendPipe(Base, {
      execute: () => ({ ownerId: 'o', internal: 1 }),
      ...Redact,
      responseMeta: (c) => {
        expectTypeOf(c.response).toEqualTypeOf<{ id: string }>();
        expectTypeOf(c.internal).toEqualTypeOf<number>();
        return { status: 200 };
      },
    });
  });
});

describe('refused shapes, each with what to write instead', () => {
  const Tail = {
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x: number) => x,
  };
  it('a stage that may be undefined', () => {
    const check = (c: { inputs: { id: string } }) => !!c.inputs.id;
    // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    HTPipe(Base, { preAuthorize: flag ? check : undefined }, Tail);
    // the rewrite
    toExpressHandler(
      HTPipe(
        Base,
        {
          preAuthorize: (c: { inputs: { id: string } }) =>
            flag ? check(c) : true,
        },
        Tail
      )
    );
    const optional: { preAuthorize?: () => boolean } = {};
    // @ts-expect-error - preAuthorize may be undefined
    HTPipe(Base, optional, Tail);
  });
  it('a stage typed as a union of functions', () => {
    const a = (c: { inputs: { id: string } }) => !!c.inputs.id;
    const b = (c: { principal: User }) => !!c.principal;
    // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    HTPipe(Base, { preAuthorize: flag ? a : b }, Tail);
  });
  it('a union-typed fragment', () => {
    const A = { loadResources: () => ({ role: 'admin' as const }) };
    const B = { finalAuthorize: (c: { inputs: { id: string } }) => !!c };
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    HTPipe(Base, flag ? A : B, Tail);
    // the rewrite
    toExpressHandler(flag ? HTPipe(Base, A, Tail) : HTPipe(Base, B, Tail));
  });
  it('an index-signature fragment', () => {
    const stages: Record<string, (c: object) => unknown> = {};
    // @ts-expect-error - argument 2 has an index signature (such as Record<string, …>), so hipthrusts can't tell its stages apart; give it a type with named stage keys
    HTPipe(Base, stages, Tail);
  });
  it('a stage typed any', () => {
    const loose: { preAuthorize: any } = { preAuthorize: () => true };
    // @ts-expect-error - preAuthorize is typed any, so hipthrusts can't check it; give it a function type
    HTPipe(Base, loose, Tail);
  });
  it('a context parameter typed as a union', () => {
    const load = {
      loadResources: (c: { inputs: { id: string } } | { principal: User }) =>
        ({ ok: 'inputs' in c }),
    };
    // @ts-expect-error - loadResources's context parameter is optional or a union type; the lifecycle always passes loadResources one context object: type it as one object type
    HTPipe(Base, load, Tail);
  });
  it('a union return is still the conditional-load idiom', () => {
    const MaybeDoc = {
      loadResources: async (c: { inputs: { id: string } }) =>
        c.inputs.id ? { doc: await getDoc(c.inputs.id) } : {},
    };
    // @ts-expect-error - finalAuthorize reads ctx.doc
    toExpressHandler(HTPipe(Base, MaybeDoc, RequireOwner, Exec, Redact));
  });
  it('an argument typed never, and an array spread', () => {
    const nothing = null as never;
    // @ts-expect-error - argument 2 is typed never, so it is not a fragment
    HTPipe(San, nothing);
    const extras = [Tail, Tail];
    // @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check
    HTPipe(San, ...extras);
    HTPipe(San, ...([Tail, Tail] as const));
  });
});
