// Type-level tests: what the adapters check about an HTPipe composition.
// Each rejected case matches what the lifecycle does at runtime: a stage
// sees only what the stages before it provided.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe, HTPipeWithInfer } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type User = { id: string };
const Z = { preAuthorize: () => true };
const Head = { sanitizeInputs: () => ({}), preAuthorize: () => true };
const Tail = {
  sanitizeInputs: () => ({}),
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};
const Rest = { execute: () => 1, redactResponse: (x: number) => x };

describe('preAuthorize stages', () => {
  it('an async preAuthorize after contradictory ones is still rejected', () => {
    const L = { preAuthorize: (c: { kind: 'x' }) => !!c };
    const AR = { preAuthorize: async (c: { kind: 'y' }) => !c };
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler(HTPipe(Z, L, AR, Tail));
  });

  it('reading a key only a LATER preAuthorize contributes is an error', () => {
    toExpressHandler(
      // @ts-expect-error - `principal` is contributed after this stage runs
      HTPipe(
        { preAuthorize: (c: { principal: User }) => !!c.principal },
        { preAuthorize: () => ({ principal: { id: 'u' } }) },
        Tail
      )
    );
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          { preAuthorize: () => ({ principal: { id: 'u' } }) },
          { preAuthorize: (c: { principal: User }) => !!c.principal },
          Tail
        )
      )
    ).toBeFunction();
  });

  it('a key nothing provides is an error, whatever its declared type', () => {
    toExpressHandler(
      // @ts-expect-error - nothing provides `revoked`
      HTPipe({ preAuthorize: (c: { revoked: boolean }) => !c.revoked }, Tail)
    );
    toExpressHandler(
      // @ts-expect-error - optional: still always undefined at runtime
      HTPipe({ preAuthorize: (c: { revoked?: boolean }) => !c.revoked }, Tail)
    );
    toExpressHandler(
      // @ts-expect-error - `any`: still always undefined at runtime
      HTPipe({ preAuthorize: (c: { revoked: any }) => !c.revoked }, Tail)
    );
    toExpressHandler(
      // @ts-expect-error - `unknown`: still always undefined at runtime
      HTPipe({ preAuthorize: (c: { revoked: unknown }) => !c.revoked }, Tail)
    );
  });

  it('an optional key an earlier stage provides is fine', () => {
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          { preAuthorize: () => ({ revoked: false }) },
          { preAuthorize: (c: { revoked?: boolean }) => !c.revoked },
          Tail
        )
      )
    ).toBeFunction();
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          { preAuthorize: () => (Math.random() ? { revoked: false } : {}) },
          { preAuthorize: (c: { revoked?: boolean }) => !c.revoked },
          Tail
        )
      )
    ).toBeFunction();
  });

  it('an any-valued index-signature or any context requires nothing; another index signature is refused', () => {
    expectTypeOf(
      toExpressHandler(
        HTPipe({ preAuthorize: (c: Record<string, any>) => !!c }, Tail)
      )
    ).toBeFunction();
    // main: compiles
    toExpressHandler(
      // @ts-expect-error - preAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys preAuthorize reads (a context typed any opts out)
      HTPipe({ preAuthorize: (c: Record<string, unknown>) => !!c }, Tail)
    );
    expectTypeOf(
      toExpressHandler(HTPipe({ preAuthorize: (c: any) => !!c }, Tail))
    ).toBeFunction();
  });
});

describe('loadResources / finalAuthorize / execute', () => {
  it('a loader reading a same-stage key with the wrong type is an error', () => {
    toExpressHandler(
      // @ts-expect-error - and the adapter repeats the sentence
      HTPipe(
        Head,
        { loadResources: () => ({ count: 'one' }) },
        // @ts-expect-error - `count` is a string, not a number
        { loadResources: (c: { count: number }) => ({ more: c.count + 1 }) },
        Tail
      )
    );
  });

  it('an optional key nothing provides is an error in every stage', () => {
    toExpressHandler(
      // @ts-expect-error - nothing provides `x`
      HTPipe(Head, { loadResources: (c: { x?: number }) => ({ a: c.x }) }, Tail)
    );
    toExpressHandler(
      // @ts-expect-error - nothing provides `x`
      HTPipe(Head, { finalAuthorize: (c: { x?: number }) => !c.x }, Rest)
    );
    toExpressHandler(
      // @ts-expect-error - nothing provides `x`
      HTPipe(Head, Tail, { execute: (c: { x?: number }) => c.x ?? 1 })
    );
  });

  it('piped executes: both get the same context, so the second one is checked against it', () => {
    expectTypeOf(
      HTPipe({ execute: () => 1 }, { execute: (c: { inputs: {} }) => 2 })
    ).toHaveProperty('execute');
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          Head,
          { finalAuthorize: () => true },
          { execute: () => 1 },
          {
            execute: (c: { inputs: {} }) => (c.inputs ? 2 : 3),
            redactResponse: (x: number) => x,
          }
        )
      )
    ).toBeFunction();
    toExpressHandler(
      // @ts-expect-error - only the first execute's RESULT has `missing`; the
      // second execute gets the same context the first did
      HTPipe(
        Head,
        { finalAuthorize: () => true },
        { execute: () => ({ missing: 1 }) },
        {
          execute: (c: { missing: number }) => c.missing,
          redactResponse: (x: number) => x,
        }
      )
    );
  });
});

describe('redactResponse', () => {
  it("its input must accept execute's output, however many fragments", () => {
    toExpressHandler(
      // @ts-expect-error - execute returns a number
      HTPipe(
        { sanitizeInputs: () => ({}) },
        Z,
        { finalAuthorize: () => true },
        { execute: () => 1 },
        { redactResponse: (x: string) => x }
      )
    );
  });

  it("a chained redactor's input must accept the previous redactor's output", () => {
    toExpressHandler(
      // @ts-expect-error - and the adapter repeats the sentence
      HTPipe(
        Head,
        { finalAuthorize: () => true },
        { execute: () => 1 },
        { redactResponse: (x: number) => String(x) },
        // @ts-expect-error - the first redactor returns a string
        { redactResponse: (y: number) => y }
      )
    );
  });

  it('an execute that always throws (returns never) composes', () => {
    const fail = (): never => {
      throw new Error('not implemented');
    };
    expectTypeOf(
      toExpressHandler(
        HTPipeWithInfer(Head, {
          finalAuthorize: () => true,
          execute: fail,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
    expectTypeOf(
      toExpressHandler(
        finishPipe(HTPipe(Head), {
          finalAuthorize: () => true,
          execute: fail,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
    expectTypeOf(
      toExpressHandler(
        finishPipe(HTPipe(Head), {
          finalAuthorize: fail,
          execute: () => 1,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
  });

  it('finishPipe still reports a missing stage', () => {
    toExpressHandler(
      // @ts-expect-error - no redactResponse stage
      finishPipe(HTPipe(Head), {
        finalAuthorize: () => true,
        execute: () => 1,
        responseMeta: { status: 201 },
      })
    );
  });
});

describe('sanitizeInputs', () => {
  it("a chained sanitizer's input must accept the previous sanitizer's output", () => {
    toExpressHandler(
      // @ts-expect-error - and the adapter repeats the sentence
      HTPipe(
        { sanitizeInputs: () => ({ id: 'x' }) },
        // @ts-expect-error - the first sanitizer returns no `slug`
        { sanitizeInputs: (u: { slug: string }) => u },
        Z,
        Tail
      )
    );
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          { sanitizeInputs: () => ({ id: 'x' }) },
          { sanitizeInputs: (u: { id: string }) => u },
          Z,
          Tail
        )
      )
    ).toBeFunction();
  });
});

describe('5+ fragments', () => {
  it('still check that each stage fits', () => {
    toExpressHandler(
      // @ts-expect-error - nothing provides `principal`
      HTPipe(
        { sanitizeInputs: () => ({}) },
        Z,
        Z,
        { loadResources: () => ({ a: 1 }) },
        { finalAuthorize: (c: { principal: User }) => !!c.principal },
        Rest
      )
    );
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          { sanitizeInputs: () => ({}) },
          Z,
          { preAuthorize: () => ({ principal: { id: 'u' } }) },
          { loadResources: () => ({ a: 1 }) },
          { finalAuthorize: (c: { principal: User; a: number }) => !!c.a },
          Rest
        )
      )
    ).toBeFunction();
  });
});

describe('a stage typed as a union of functions needs what every member needs', () => {
  // Each union has a zero-parameter member, which used to hide the other
  // member's requirement.
  const pre = (() => true) as
    | (() => boolean)
    | ((c: { missing: number }) => boolean);
  const load = (() => ({ a: 1 })) as
    | (() => { a: number })
    | ((c: { missing: number }) => { a: number });
  const final = (() => true) as
    | (() => boolean)
    | ((c: { missing: number }) => boolean);
  const exec = (() => 1) as
    | (() => number)
    | ((c: { missing: number }) => number);
  const redactIn = ((x: number) => x) as
    | (() => number)
    | ((x: string) => string);
  const redactCtx = ((x: number) => x) as
    | ((x: number) => number)
    | ((x: number, c: { missing: number }) => number);

  it('in each stage position', () => {
    // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    toExpressHandler(HTPipe({ preAuthorize: pre }, Tail));
    toExpressHandler(
      // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
      HTPipe(
        { sanitizeInputs: () => ({}), preAuthorize: () => true },
        // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
        { loadResources: load },
        { finalAuthorize: () => true },
        { execute: () => 1, redactResponse: (x: number) => x }
      )
    );
    // @ts-expect-error - finalAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    toExpressHandler(HTPipe(Head, { finalAuthorize: final }, Rest));
    toExpressHandler(
      // @ts-expect-error - execute's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
      HTPipe(
        Head,
        // @ts-expect-error - execute's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
        { finalAuthorize: () => true, execute: exec },
        {
          redactResponse: (x: number) => x,
        }
      )
    );
    toExpressHandler(
      // @ts-expect-error - redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))
      HTPipe(
        Head,
        { finalAuthorize: () => true, execute: () => 1 },
        // @ts-expect-error - redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))
        {
          redactResponse: redactIn,
        }
      )
    );
    toExpressHandler(
      // @ts-expect-error - redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))
      HTPipe(
        Head,
        { finalAuthorize: () => true, execute: () => 1 },
        // @ts-expect-error - redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))
        {
          redactResponse: redactCtx,
        }
      )
    );
  });

  it('a member that takes `any` does not hide the others', () => {
    const anyMember = ((c: any) => !!c) as
      | ((c: any) => boolean)
      | ((c: { missing: number }) => boolean);
    // @ts-expect-error - nothing provides `missing`
    toExpressHandler(HTPipe({ preAuthorize: anyMember }, Tail));
  });

  it('on either side of a merge', () => {
    // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    toExpressHandler(HTPipe({ preAuthorize: pre }, Z, Tail));
    // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    toExpressHandler(HTPipe(Z, { preAuthorize: pre }, Tail));
    toExpressHandler(
      // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
      HTPipe(
        Head,
        { loadResources: () => ({ b: 1 }) },
        // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
        { loadResources: load },
        Tail
      )
    );
    toExpressHandler(
      // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
      HTPipe(
        Head,
        // @ts-expect-error - loadResources's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
        HTPipe({ loadResources: load }, { loadResources: () => ({ b: 1 }) }),
        Tail
      )
    );
  });
});

describe("a pre-built finishPipe stage's declared context", () => {
  it('an optional key nothing provides is unmet, as in a pipe', () => {
    const maybeOwner = (c: { owner?: User }) => !c.owner;
    toExpressHandler(
      // main: compiles (before this change: HipTrailingDepNotMet<'finalAuthorize', 'owner'>)
      // @ts-expect-error - finalAuthorize reads ctx.owner, but no stage that runs before finalAuthorize provides it
      finishPipe(HTPipe(Head), { finalAuthorize: maybeOwner, ...Rest })
    );
    expectTypeOf(
      toExpressHandler(
        finishPipe(
          HTPipe(Head, { loadResources: () => ({ owner: { id: 'u' } }) }),
          {
            finalAuthorize: maybeOwner,
            ...Rest,
          }
        )
      )
    ).toBeFunction();
  });
});
