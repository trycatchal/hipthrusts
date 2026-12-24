// Type-level tests: the sentence an adapter reports for an HTPipe /
// finishPipe result with a problem. The adapters' argument constraint
// (HipAdapterGate) is then `{ hipthrusts_error: "hipthrusts: <sentence>" }`,
// so tsc's message for e.g. toExpressHandler(pipe) reads
//   Argument of type '…' is not assignable to parameter of type
//   '{ hipthrusts_error: "hipthrusts: <sentence>"; }'.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

// The sentence the adapters report for T, or 'ok'.
type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

type User = { id: string };
const Sanitize = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Final = { finalAuthorize: () => true };
const Exec = { execute: () => 1 };
const Redact = { redactResponse: (x: number) => x };
const Tail = { ...Final, ...Exec, ...Redact };

describe('a valid handler', () => {
  it('has no sentence', () => {
    const pipe = HTPipe(Sanitize, Pre, Tail);
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    expectTypeOf(toExpressHandler(pipe)).toBeFunction();
  });
});

describe('a missing stage', () => {
  it('names the first required stage the handler lacks', () => {
    const pipe = HTPipe(Sanitize, Pre, Final, Exec);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: the handler has no redactResponse stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)'>();
    // @ts-expect-error - no redactResponse stage
    toExpressHandler(pipe);
  });
});

describe('an async preAuthorize', () => {
  it('in a pipe', () => {
    const pipe = HTPipe(Sanitize, { preAuthorize: async () => true }, Tail);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize'>();
  });

  it("in finishPipe's trailing handler (reported at the call, and again at the adapter)", () => {
    // @ts-expect-error - preAuthorize must be synchronous
    const finished = finishPipe(HTPipe(Sanitize), {
      preAuthorize: async () => true,
      ...Tail,
    });
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<'hipthrusts: preAuthorize must be synchronous (the lifecycle does not await it), but this preAuthorize returns a Promise; move async checks to finalAuthorize'>();
  });
});

describe('a contribution that shadows a reserved key', () => {
  it('in a pipe, for each contributing stage', () => {
    const pre = HTPipe(Sanitize, { preAuthorize: () => ({ defer: 1 }) }, Tail);
    expectTypeOf<
      Msg<typeof pre>
    >().toEqualTypeOf<'hipthrusts: preAuthorize contributes ctx.defer, but that key is reserved by the lifecycle; rename it'>();
    const load = HTPipe(
      Sanitize,
      Pre,
      { loadResources: () => ({ defer: 1 }) },
      Tail
    );
    expectTypeOf<
      Msg<typeof load>
    >().toEqualTypeOf<'hipthrusts: loadResources contributes ctx.defer, but that key is reserved by the lifecycle; rename it'>();
    const final = HTPipe(
      Sanitize,
      Pre,
      { finalAuthorize: () => ({ defer: 1 }) },
      Exec,
      Redact
    );
    expectTypeOf<
      Msg<typeof final>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize contributes ctx.defer, but that key is reserved by the lifecycle; rename it'>();
  });

  it("in finishPipe's trailing handler", () => {
    // @ts-expect-error - `defer` is reserved
    const finished = finishPipe(HTPipe(Sanitize, Pre), {
      loadResources: () => ({ defer: 1 }),
      ...Tail,
    });
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<'hipthrusts: loadResources contributes ctx.defer, but that key is reserved by the lifecycle; rename it'>();
  });
});

describe('a context key no earlier stage provides', () => {
  it('names the stage and the key', () => {
    const pipe = HTPipe(
      Sanitize,
      Pre,
      { loadResources: (ctx: { principal: User }) => ({ thing: ctx }) },
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: loadResources reads ctx.principal, but no stage that runs before loadResources provides it'>();
  });

  it('names the nested key that is missing', () => {
    const pipe = HTPipe(
      Sanitize,
      {
        preAuthorize: (ctx: { inputs: { id: string; slug: string } }) => !!ctx,
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: preAuthorize reads ctx.inputs.slug, but no stage that runs before preAuthorize provides it'>();
  });

  it('for redactResponse, through its context parameter', () => {
    const pipe = HTPipe(Sanitize, Pre, Final, Exec, {
      redactResponse: (x: number, ctx: { viewer: User }) => (ctx ? x : 0),
    });
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: redactResponse reads ctx.viewer, but no stage that runs before redactResponse provides it'>();
  });
});

describe('a context key provided with an incompatible type', () => {
  it('names the path and both types', () => {
    const pipe = HTPipe(
      Sanitize,
      Pre,
      { loadResources: () => ({ count: 'one' }) },
      { finalAuthorize: (ctx: { count: number }) => ctx.count > 0 },
      Exec,
      Redact
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.count as number, but the stages before finalAuthorize provide it as string'>();
  });
});

describe('a key an earlier stage of the same kind provides with an incompatible type', () => {
  it('names the path and both types', () => {
    const pipe = HTPipe(
      Sanitize,
      Pre,
      { loadResources: () => ({ count: 'one' }) },
      { loadResources: (ctx: { count: number }) => ({ more: ctx.count }) },
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: loadResources reads ctx.count as number, but the loadResources before it provides it as string'>();
  });

  it('names a nested key it lacks', () => {
    const pipe = HTPipe(
      Sanitize,
      { preAuthorize: () => ({ principal: { id: 'u' } }) },
      {
        preAuthorize: (ctx: { principal: { id: string; role: string } }) =>
          !!ctx,
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: preAuthorize reads ctx.principal.role, but the preAuthorize before it provides no such key'>();
  });
});

describe('stages of one kind whose context types contradict each other', () => {
  it('is reported instead of a key', () => {
    const pipe = HTPipe(
      Sanitize,
      { preAuthorize: (c: { kind: 'a' }) => !!c },
      { preAuthorize: (c: { kind: 'b' }) => !!c },
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: the preAuthorize stages declare context types that contradict each other, so no context satisfies them all'>();
  });
});

describe("redactResponse's input vs execute's output", () => {
  it('a key the execute result lacks', () => {
    const pipe = HTPipe(Sanitize, Pre, Final, {
      execute: () => ({ title: 't' }),
      redactResponse: (x: { title: string; body: string }) => x,
    });
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: redactResponse reads unsafe.body, but the execute result has no such key'>();
  });

  it('a key of the wrong type', () => {
    const pipe = HTPipe(Sanitize, Pre, Final, {
      execute: () => ({ title: 1 }),
      redactResponse: (x: { title: string }) => x,
    });
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: redactResponse reads unsafe.title as string, but execute returns it as number'>();
  });

  it('a non-object mismatch', () => {
    const pipe = HTPipe(Sanitize, Pre, Final, Exec, {
      redactResponse: (x: string) => x,
    });
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: redactResponse takes unsafe as string, but execute returns number'>();
  });
});

describe('a chained stage that cannot take the previous one’s output', () => {
  it('sanitizeInputs: a missing key', () => {
    const pipe = HTPipe(
      { sanitizeInputs: () => ({ id: 'x' }) },
      { sanitizeInputs: (u: { slug: string }) => u },
      Pre,
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.slug, but the sanitizeInputs before it returns no such key'>();
  });

  it('sanitizeInputs: a key of the wrong type', () => {
    const pipe = HTPipe(
      { sanitizeInputs: () => ({ id: 1 }) },
      { sanitizeInputs: (u: { id: string }) => u },
      Pre,
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.id as string, but the sanitizeInputs before it returns it as number'>();
  });

  it('redactResponse: a non-object mismatch', () => {
    const pipe = HTPipe(
      Sanitize,
      Pre,
      Final,
      Exec,
      { redactResponse: (x: number) => String(x) },
      { redactResponse: (y: number) => y }
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: redactResponse takes unsafe as number, but the redactResponse before it returns string'>();
  });
});

describe('a stage typed never', () => {
  it('is not a stage function', () => {
    const pipe = HTPipe(
      Sanitize,
      { preAuthorize: null as never },
      { preAuthorize: () => true },
      Tail
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: preAuthorize is typed never, so it is not a stage function'>();
  });
});

describe("a pre-built finishPipe stage whose declared context the pipe doesn't provide", () => {
  it('names the stage and the key', () => {
    const needsPrincipal = (ctx: { principal: User }) => !!ctx.principal;
    const finished = finishPipe(HTPipe(Sanitize, Pre), {
      finalAuthorize: needsPrincipal,
      ...Exec,
      ...Redact,
    });
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it with a compatible type'>();
  });
});

describe('arguments that are not fragments', () => {
  it('a never-typed argument', () => {
    const pipe = HTPipe(Sanitize, Pre, null as never, Tail);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: argument 3 is typed never, so it is not a fragment'>();
  });

  it('an array spread', () => {
    const extras: Array<{ preAuthorize: () => boolean }> = [];
    const pipe = HTPipe(Sanitize, Tail, ...extras);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple">();
  });
});

describe('a union-typed handler', () => {
  it("reports a failing member's sentence", () => {
    const good = HTPipe(Sanitize, Pre, Tail);
    const noPre = HTPipe(Sanitize, Tail);
    expectTypeOf<
      Msg<typeof good | typeof noPre>
    >().toEqualTypeOf<'hipthrusts: the handler has no preAuthorize stage (a handler needs sanitizeInputs, preAuthorize, finalAuthorize, execute and redactResponse)'>();
  });

  it('that may be undefined', () => {
    const good = HTPipe(Sanitize, Pre, Tail);
    expectTypeOf<
      Msg<typeof good | undefined>
    >().toEqualTypeOf<'hipthrusts: the handler may be undefined'>();
  });
});
