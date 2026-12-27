// HTPipe only assembles fragments whose stages have declared types;
// stagesAfter(pipe, { … }) types stages from the pipe they follow (and
// checks nothing HTPipe doesn't), ContextAt / UnsafeAt name the same
// contexts, and HTPipeWithInfer infers inline stages. Each @ts-expect-error
// records the sentence the error reports on the next line.

import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  RedactResponse,
  stagesAfter,
  type ContextAt,
  type UnsafeAt,
} from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type User = { id: string };
type Doc = { ownerId: string; secret: string };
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

describe('HTPipe', () => {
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

  it("doesn't type an inline stage, and says what to do", () => {
    // @ts-expect-error - a stage in this HTPipe call has an unannotated parameter, and HTPipe doesn't infer stage types: annotate it, (c: { … }) => …, write those stages with stagesAfter(pipe, { … }), which types them from the pipe before them, or call HTPipeWithInfer, which infers them
    HTPipe(Base, {
      // @ts-expect-error - TS2339 Property 'principal' does not exist on type 'HTPipe_does_not_type_inline_ctx__annotate_it_…
      finalAuthorize: (c) => !!c.principal,
    });
    // an unannotated sanitizer too: annotate it, (u: unknown) => …
    // @ts-expect-error - a stage in this HTPipe call has an unannotated parameter, and HTPipe doesn't infer stage types: annotate it, (c: { … }) => …, write those stages with stagesAfter(pipe, { … }), which types them from the pipe before them, or call HTPipeWithInfer, which infers them
    HTPipe({ sanitizeInputs: (u) => ({ u }) });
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

  it('reports a failed call where its result is used', () => {
    const p = HTPipe(
      Base,
      // @ts-expect-error - a stage in this HTPipe call has an unannotated parameter, and HTPipe doesn't infer stage types: annotate it, (c: { … }) => …, write those stages with stagesAfter(pipe, { … }), which types them from the pipe before them, or call HTPipeWithInfer, which infers them
      { finalAuthorize: (c) => c === undefined, ...Exec, ...Redact }
    );
    // @ts-expect-error - argument 2's type is unknown: it is typed unknown, or (in an HTPipe call with an error) it has a stage with an unannotated parameter, which HTPipe doesn't type; pass a fragment whose stages have declared types
    toExpressHandler(p);
  });
});

describe('stagesAfter / ContextAt / UnsafeAt', () => {
  it('types stages from the pipe, and from each other', () => {
    const endpoint = HTPipe(
      Base,
      stagesAfter(Base, {
        loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
        finalAuthorize: (c) => c.doc.ownerId === c.principal.id,
        execute: (c) => ({ ownerId: c.doc.ownerId }),
        ...Redact,
        responseMeta: { status: 200 },
      })
    );
    toExpressHandler(endpoint);
    // the same stages, inferred by HTPipeWithInfer (or finishPipe)
    toExpressHandler(
      HTPipeWithInfer(Base, {
        loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
        finalAuthorize: (c) => c.doc.ownerId === c.principal.id,
        execute: (c) => ({ ownerId: c.doc.ownerId }),
        ...Redact,
        responseMeta: { status: 200 },
      })
    );
    toExpressHandler(
      finishPipe(Base, {
        loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
        ...RequireOwner,
        ...Exec,
        ...Redact,
      })
    );
  });

  it('returns a typed fragment to compose anywhere', () => {
    const LoadDoc = stagesAfter(Base, {
      loadResources: async (c) => ({ doc: await getDoc(c.inputs.id) }),
    });
    toExpressHandler(HTPipe(Base, LoadDoc, RequireOwner, Exec, Redact));
    expectTypeOf(LoadDoc.loadResources)
      .parameter(0)
      .toHaveProperty('principal');
  });

  it('ContextAt types a named stage, UnsafeAt a named redactor', () => {
    const load = async (c: ContextAt<typeof Base, 'loadResources'>) => ({
      doc: await getDoc(c.inputs.id),
    });
    expectTypeOf<
      ContextAt<typeof Base, 'loadResources'>['principal']
    >().toEqualTypeOf<User>();
    toExpressHandler(
      HTPipe(Base, { loadResources: load }, RequireOwner, Exec, Redact)
    );
    expectTypeOf<UnsafeAt<typeof Exec>>().toEqualTypeOf<{ ownerId: string }>();
  });

  it('reports what HTPipe would for those stages, and where the pipe is used', () => {
    const e = HTPipe(
      Base,
      stagesAfter(Base, { finalAuthorize: () => true, execute: () => 5 }),
      Redact
    );
    // @ts-expect-error - redactResponse takes unsafe as an object, but execute returns number
    toExpressHandler(e);
    // at the stages, as at an HTPipe argument: a problem no later stage
    // can fix
    HTPipe(
      Base,
      // @ts-expect-error - sanitizeInputs reads unsafeInputs.nope, but the sanitizeInputs before it returns no such key
      stagesAfter(Base, { sanitizeInputs: (u: { nope: string }) => u })
    );
  });

  it('a failed call: its error at the call, and its result says so where used', () => {
    // @ts-expect-error - extra is not a stage or responseMeta, so it would be ignored; did you mean extractAmbient?
    const Stages = stagesAfter(Base, {
      finalAuthorize: (c) => c.principal.id === 'x',
      ...Exec,
      extra: 1,
    });
    toExpressHandler(
      // @ts-expect-error - this stagesAfter call has a type error (reported at the call), so its stages can't be checked here
      HTPipe(
        Base,
        // @ts-expect-error - this stagesAfter call has a type error (reported at the call), so its stages can't be checked here
        Stages
      )
    );
  });

  it('names a key that is neither a stage nor responseMeta', () => {
    // @ts-expect-error - exectue is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse)
    stagesAfter(Base, { exectue: () => 1 });
    // the same sentence from HTPipeWithInfer and finishPipe (not tsc's
    // TS2561, which names the whole template type)
    // @ts-expect-error - exectue is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse)
    HTPipeWithInfer(Base, { exectue: () => 1 });
    // @ts-expect-error - exectue is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse)
    finishPipe(Base, { exectue: () => 1 });
    // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
    finishPipe(Base, { finalAuthorise: (c) => !!c.principal, ...Exec });
  });

  it("a spread-in redactor's any context doesn't erase the others", () => {
    stagesAfter(Base, {
      execute: (c) => {
        // @ts-expect-error - TS2322 Type '{ ambient: { user: User | null; }; inputs: { id: string; }; defer: Defer; principal:…
        const n: number = c;
        return { ownerId: String(n) };
      },
      ...RedactResponse((u: { ownerId: string }) => u),
    });
  });
});

describe('an unannotated extractor or sanitizer', () => {
  it("is unknown, not any: the raw request's shape is the adapter's", () => {
    stagesAfter(HTPipe(San), {
      // @ts-expect-error - 'raw' is of type 'unknown'
      extractAmbient: (raw) => ({ user: raw.user }),
    });
    HTPipeWithInfer(Auth, {
      extractInputs: (canonical) => {
        expectTypeOf(canonical).toBeUnknown();
        return {};
      },
      // @ts-expect-error - 'u' is of type 'unknown'
      sanitizeInputs: (u) => ({ id: String(u.params.id) }),
    });
    finishPipe(
      {
        // @ts-expect-error - 'u' is of type 'unknown'
        sanitizeInputs: (u) => ({ id: String(u.params.id) }),
      },
      { execute: () => ({ ok: true }) }
    );
  });
  it("after one of its kind, gets that one's output", () => {
    // (the lifecycle passes the one before's output on: spread over the
    // raw request, for an extractor; as it is, or {} if falsy, for a
    // sanitizer)
    stagesAfter(Base, {
      extractAmbient: (raw) => {
        expectTypeOf(raw).toEqualTypeOf<{ user: User | null }>();
        return { signedIn: raw.user !== null };
      },
    });
    const Ids = HTPipe({
      extractInputs: (raw: { params: { id: string } }) => ({
        id: raw.params.id,
      }),
    });
    HTPipeWithInfer(Ids, {
      extractInputs: (prev) => {
        expectTypeOf(prev).toEqualTypeOf<{ id: string }>();
        return { idUpper: prev.id.toUpperCase() };
      },
    });
    const both = HTPipeWithInfer(
      Base,
      { sanitizeInputs: (u) => ({ id: u.id, n: u.id.length }) },
      { sanitizeInputs: (u) => ({ id: u.id, short: u.n < 3 }) },
      {
        finalAuthorize: () => true,
        execute: (c) => {
          expectTypeOf(c.inputs).toEqualTypeOf<{
            id: string;
            short: boolean;
          }>();
          return { ownerId: c.inputs.id };
        },
      },
      Redact
    );
    toExpressHandler(both);
    stagesAfter(Base, {
      // @ts-expect-error - Property 'nope' does not exist on type '{ id: string; }'
      sanitizeInputs: (u) => ({ id: u.nope }),
    });
    // (a falsy output is passed on as {})
    const MaybeQ = HTPipe({
      sanitizeInputs: (u: { query: { q?: string } }) =>
        u.query.q ? { q: u.query.q } : null,
    });
    HTPipeWithInfer(MaybeQ, {
      sanitizeInputs: (u) => {
        expectTypeOf(u).toEqualTypeOf<{ q: string } | { q?: undefined }>();
        return { q: u.q ?? '' };
      },
    });
    // (and so is a redactor's, to the redactor after it)
    const MaybeOwner = HTPipe(Base, RequireOwner, Exec, {
      redactResponse: (u: { ownerId: string }) =>
        u.ownerId ? { id: u.ownerId } : null,
    });
    stagesAfter(MaybeOwner, {
      redactResponse: (u) => {
        expectTypeOf(u).toEqualTypeOf<{ id: string } | { id?: undefined }>();
        return { id: u.id ?? '' };
      },
    });
  });
  it('is typed by its annotation', () => {
    HTPipeWithInfer(
      Auth,
      {
        sanitizeInputs: (u: { params: { id: string } }) => ({
          id: u.params.id,
        }),
      },
      {
        execute: (c) => {
          expectTypeOf(c.inputs).toEqualTypeOf<{ id: string }>();
          return { id: c.inputs.id };
        },
      }
    );
  });
});

describe('a functional responseMeta', () => {
  it("gets the final context: execute's output keys and the response", () => {
    const Owner = HTPipe(
      Base,
      {
        loadResources: async (c: { inputs: { id: string } }) => ({
          doc: await getDoc(c.inputs.id),
        }),
      },
      RequireOwner
    );
    const check = (c: { response: { id: string }; internal: number }) => {
      expectTypeOf(c.response).toEqualTypeOf<{ id: string }>();
      expectTypeOf(c.internal).toEqualTypeOf<number>();
      return { status: 200 };
    };
    toExpressHandler(
      HTPipe(
        Owner,
        stagesAfter(Owner, {
          execute: () => ({ ownerId: 'o', internal: 1 }),
          ...Redact,
          responseMeta: (c) => {
            expectTypeOf(c.response).toEqualTypeOf<{ id: string }>();
            expectTypeOf(c.internal).toEqualTypeOf<number>();
            return { status: 200 };
          },
        })
      )
    );
    toExpressHandler(
      HTPipeWithInfer(Owner, {
        execute: () => ({ ownerId: 'o', internal: 1 }),
        ...Redact,
        responseMeta: (c) => {
          expectTypeOf(c.response).toEqualTypeOf<{ id: string }>();
          expectTypeOf(c.internal).toEqualTypeOf<number>();
          return { status: 200 };
        },
      })
    );
    // in an argument of its own, after the stages
    toExpressHandler(
      HTPipeWithInfer(
        Owner,
        { execute: () => ({ ownerId: 'o', internal: 1 }), ...Redact },
        { responseMeta: (c) => check(c) }
      )
    );
    toExpressHandler(
      finishPipe(Owner, {
        execute: () => ({ ownerId: 'o', internal: 1 }),
        ...Redact,
        responseMeta: (c) => check(c),
      })
    );
  });
  it('annotated, is checked at the adapter, not by the template', () => {
    // (a context typed { internal?: number } has no key in common with the
    // final context's member for execute's 0; the adapter accepts it)
    toExpressHandler(
      HTPipeWithInfer(Base, {
        finalAuthorize: (c) => !!c.principal,
        execute: (): 0 | { internal: number } => ({ internal: 1 }),
        redactResponse: (u: unknown) => ({ ok: !!u }),
        responseMeta: (c: { internal?: number }) => ({
          status: c.internal ? 200 : 204,
        }),
      })
    );
  });
  it('each member of a union execute output', () => {
    const Owner = HTPipe(Base, RequireOwner, {
      loadResources: async (c: { inputs: { id: string } }) => ({
        doc: await getDoc(c.inputs.id),
      }),
    });
    toExpressHandler(
      HTPipeWithInfer(Owner, {
        execute: (): { kind: 'a'; a: number } | { kind: 'b'; b: string } => ({
          kind: 'a',
          a: 1,
        }),
        redactResponse: (u: { kind: string }) => ({ kind: u.kind }),
        responseMeta: (c) => ({ status: c.kind === 'a' ? c.a : c.b.length }),
      })
    );
  });
  it('written before a later redactor, is checked at the adapter', () => {
    const Owner = HTPipe(
      Base,
      {
        loadResources: async (c: { inputs: { id: string } }) => ({
          doc: await getDoc(c.inputs.id),
        }),
      },
      RequireOwner
    );
    toExpressHandler(
      // @ts-expect-error - responseMeta reads ctx.response.secret, but no stage that runs before responseMeta provides it
      HTPipeWithInfer(
        Owner,
        {
          execute: () => ({ ownerId: 'o', secret: 's' }),
          redactResponse: (u: { ownerId: string; secret: string }) => u,
          responseMeta: (c) => ({ status: c.response.secret ? 200 : 500 }),
        },
        { redactResponse: (u: { ownerId: string }) => ({ id: u.ownerId }) }
      )
    );
  });
});

describe('a misspelt or non-function stage beside an unannotated one', () => {
  it("gets HTPipe's sentence (test/call-sentences.test.ts asserts its text)", () => {
    // @ts-expect-error - exectue is not a stage or responseMeta, so it would be ignored; check its spelling (…)
    stagesAfter(Base, { exectue: (c) => c.inputs });
    // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
    HTPipeWithInfer(Base, { finalAuthorise: (c) => c.principal.id === 'u' });
    // @ts-expect-error - finalAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage
    stagesAfter(Base, { finalAuthorize: true, execute: (c) => c.inputs });
    // @ts-expect-error - finalAuthorize's type is not a function type (…)
    HTPipeWithInfer(Base, { finalAuthorize: true });
  });
});
