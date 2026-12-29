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
import type { FoldErr } from '../src/pipe-state.js';
import { toExpressHandler } from '../src/express.js';

// The sentence the adapters report for T, or 'ok'.
type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
// (a pipe whose stages were changed afterwards is re-read when piped again;
// given to an adapter as it is, it is refused: plain-config-at-adapter)
type PipedMsg<T> = Msg<ReturnType<typeof HTPipe<[T]>>>;
// The sentence HTPipe reports at the call for these arguments, or 'ok'.
type CallMsg<Ts extends readonly unknown[]> =
  FoldErr<Ts> extends { hipthrusts_error: infer M } ? M : 'ok';

type User = { id: string };
const Sanitize = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Final = { finalAuthorize: () => true };
const Exec = { execute: () => 1 };
const Redact = { redactResponse: (x: number) => x };
const Tail = { ...Final, ...Exec, ...Redact };
// union-typed fragments, two members each (four: 16 combinations)
type U<N extends number> =
  | { preAuthorize: () => { [K in `a${N}`]: 1 } }
  | { preAuthorize: () => { [K in `b${N}`]: 1 } };
declare const u1: U<1>, u2: U<2>, u3: U<3>, u4: U<4>;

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
    // (before this change: "…but this preAuthorize returns a Promise…")
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<'hipthrusts: preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize'>();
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

// (a stage that may be undefined is refused, so the note naming one that
// could have provided a key is never reached)
describe('a possibly undefined stage that could have provided the key', () => {
  const maybeLoads = (() => ({ principal: { id: 'u' } })) as
    | (() => { principal: User })
    | undefined;
  const maybeOther = (() => ({ warmed: true })) as
    | (() => { warmed: boolean })
    | undefined;
  const Reads = {
    finalAuthorize: (ctx: { principal: User }) => !!ctx.principal.id,
  };
  it('is named when its contribution has the key', () => {
    const pipe = HTPipe(
      Sanitize,
      Pre,
      // @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
      { loadResources: maybeLoads },
      Reads,
      Exec,
      Redact
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes">();
  });
  it("is not named when it couldn't have provided it", () => {
    const pipe = HTPipe(
      Sanitize,
      Pre,
      // @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
      { loadResources: maybeOther },
      Reads,
      Exec,
      Redact
    );
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes">();
  });
});

describe('a fragment typed any', () => {
  it('compiles in HTPipe, and the adapters reject the result', () => {
    const anyFrag: any = {};
    const pipe = HTPipe(Sanitize, anyFrag, Tail);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)">();
    const finished = finishPipe(HTPipe(Sanitize, anyFrag), Tail);
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<"hipthrusts: this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)">();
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
    const args = [
      Sanitize,
      Pre,
      { loadResources: () => ({ count: 'one' }) },
      { loadResources: (ctx: { count: number }) => ({ more: ctx.count }) },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: loadResources reads ctx.count as number, but the loadResources before it provides it as string'>();
  });

  it('names a nested key it lacks', () => {
    const args = [
      Sanitize,
      { preAuthorize: () => ({ principal: { id: 'u' } }) },
      {
        preAuthorize: (ctx: { principal: { id: string; role: string } }) =>
          !!ctx,
      },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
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
    const args = [
      { sanitizeInputs: () => ({ id: 'x' }) },
      { sanitizeInputs: (u: { slug: string }) => u },
      Pre,
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.slug, but the sanitizeInputs before it returns no such key'>();
  });

  it('sanitizeInputs: a key of the wrong type', () => {
    const args = [
      { sanitizeInputs: () => ({ id: 1 }) },
      { sanitizeInputs: (u: { id: string }) => u },
      Pre,
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.id as string, but the sanitizeInputs before it returns it as number'>();
  });

  it('redactResponse: a non-object mismatch', () => {
    const args = [
      Sanitize,
      Pre,
      Final,
      Exec,
      { redactResponse: (x: number) => String(x) },
      { redactResponse: (y: number) => y },
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: redactResponse takes unsafe as number, but the redactResponse before it returns string'>();
  });
});

describe('a stage typed never', () => {
  it('is not a stage function', () => {
    const args = [
      Sanitize,
      { preAuthorize: null as never },
      { preAuthorize: () => true },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: preAuthorize is typed never, so it is not a stage function'>();
  });
});

describe('a stage the lifecycle calls with arguments it does not declare', () => {
  it('a required parameter the lifecycle never passes', () => {
    const args = [
      Sanitize,
      { preAuthorize: (_c: unknown, token: string) => token.length > 0 },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: preAuthorize requires more than one argument, but the lifecycle calls it with one'>();
    const red = [
      Sanitize,
      Pre,
      Final,
      Exec,
      { redactResponse: (x: number, _c: unknown, k: string) => x + k },
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...red);
    expectTypeOf<
      CallMsg<typeof red>
    >().toEqualTypeOf<'hipthrusts: redactResponse requires more than two arguments, but the lifecycle calls it with two'>();
  });

  it('a member of a union-typed stage that requires one', () => {
    type Check =
      | ((c: unknown) => boolean)
      | ((c: unknown, role: string) => boolean);
    const check = (() => true) as Check;
    const args = [Sanitize, { preAuthorize: check }, Tail] as const;
    // @ts-expect-error - preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))">();
    // a spread override is checked the same way when piped again
    const good = HTPipe(Sanitize, Pre, Tail);
    const spread = { ...good, preAuthorize: check };
    expectTypeOf<
      PipedMsg<typeof spread>
    >().toEqualTypeOf<"hipthrusts: preAuthorize's type is a union of functions (as from flag ? f : g); write one function that branches: (c) => (flag ? f(c) : g(c))">();
    type Red =
      | ((x: number) => number)
      | ((x: number, c: unknown, k: string) => number);
    const red = [
      Sanitize,
      Pre,
      Final,
      Exec,
      { redactResponse: ((x: number) => x) as Red },
    ] as const;
    // @ts-expect-error - redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))
    HTPipe(...red);
    expectTypeOf<
      CallMsg<typeof red>
    >().toEqualTypeOf<"hipthrusts: redactResponse's type is a union of functions (as from flag ? f : g); write one function that branches: (u, c) => (flag ? f(u, c) : g(u, c))">();
  });

  it('optional and rest parameters are fine', () => {
    const pipe = HTPipe(
      Sanitize,
      { preAuthorize: (_c: unknown, token?: string) => !token },
      { finalAuthorize: (...all: unknown[]) => all.length > 0 },
      Exec,
      Redact
    );
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
  });

  it('a context parameter typed as a non-object', () => {
    const args = [
      Sanitize,
      Pre,
      { loadResources: (n: number) => ({ d: n }) },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: loadResources's context parameter is not typed as an object, but the lifecycle always calls loadResources with the context object">();
  });

  it('a context parameter typed never', () => {
    const args = [
      Sanitize,
      Pre,
      { loadResources: (n: never) => ({ d: n }) },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: loadResources's context parameter is typed never, but the lifecycle always calls loadResources with the context object">();
  });
});

describe('a stage that is not a function', () => {
  // (tsc's own message at the call; the sentence names only the stage: a
  // value typed Function, a class or unknown may be a function at run time.)
  it('is rejected at the HTPipe call, and named', () => {
    const num = [Sanitize, { preAuthorize: 5 }, Tail] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...num);
    expectTypeOf<
      CallMsg<typeof num>
    >().toEqualTypeOf<"hipthrusts: preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage">();
    const obj = [Sanitize, Pre, { finalAuthorize: { a: 1 } }, Tail] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...obj);
    expectTypeOf<
      CallMsg<typeof obj>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage">();
  });

  it('a stage that may be a function or something else', () => {
    const maybeFn = (() => true) as (() => true) | 'skip';
    const args = [Sanitize, { preAuthorize: maybeFn }, Tail] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage">();
  });

  it('a value typed Function, or a class, is named the same way', () => {
    // (Either may be a function at run time; the sentence says only what
    // the types show.)
    class Ctor {}
    // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
    const fnTyped = (() => true) as Function;
    const args = [Sanitize, { preAuthorize: fnTyped }, Tail] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<"hipthrusts: preAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage">();
    const cls = [Sanitize, { preAuthorize: Ctor }, Tail] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...cls);
    expectTypeOf<CallMsg<typeof cls>>().toEqualTypeOf<CallMsg<typeof args>>();
  });

  it('a stage typed as a function or undefined is refused', () => {
    const maybe = (() => true) as (() => true) | undefined;
    // @ts-expect-error - preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes
    const pipe = HTPipe(Sanitize, { preAuthorize: maybe }, Tail);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes">();
    const maybeLoad = (() => ({ user: { id: 'u' } })) as
      | (() => { user: User })
      | undefined;
    const reads = HTPipe(
      Sanitize,
      Pre,
      // @ts-expect-error - loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes
      { loadResources: maybeLoad },
      {
        ...Final,
        execute: (c: { user: User }) => c.user.id.length,
        ...Redact,
      }
    );
    expectTypeOf<
      Msg<typeof reads>
    >().toEqualTypeOf<"hipthrusts: loadResources may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes">();
  });

  it('an undefined stage is no stage, as before', () => {
    const pipe = HTPipe(Sanitize, { preAuthorize: undefined }, Pre, Tail);
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
  });
});

describe('a pipe result whose stages were changed afterwards', () => {
  const withTenant = HTPipe(Sanitize, {
    preAuthorize: () => ({ principal: { id: 'u' } as User, tenant: 't' }),
  });

  it('a stage it was composed with loses a key: says so, not that the stage reads it', () => {
    const finished = finishPipe(withTenant, {
      finalAuthorize: (c) => c.principal.id !== '',
      ...Exec,
      ...Redact,
    });
    // (finalAuthorize's type reads every key contributed before it)
    const overridden = { ...finished, preAuthorize: () => true };
    expectTypeOf<
      PipedMsg<typeof overridden>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize was composed with ctx.tenant in its context, but after the pipe's stages were changed (a spread override, Object.assign, a stage left out), no stage that runs before finalAuthorize provides it">();
    const piped = HTPipe(withTenant, {
      finalAuthorize: (_c: { tenant: string }) => true,
      ...Exec,
      ...Redact,
    });
    const assigned = Object.assign({}, piped, { preAuthorize: () => true });
    expectTypeOf<
      PipedMsg<typeof assigned>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize was composed with ctx.tenant in its context, but after the pipe's stages were changed (a spread override, Object.assign, a stage left out), no stage that runs before finalAuthorize provides it">();
    // re-piped
    expectTypeOf<
      Msg<ReturnType<typeof HTPipe<[typeof assigned]>>>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize was composed with ctx.tenant in its context, but after the pipe's stages were changed (a spread override, Object.assign, a stage left out), no stage that runs before finalAuthorize provides it">();
  });

  it('a stage the override adds, or a key the pipe never provided: the stage reads it', () => {
    const piped = HTPipe(withTenant, Tail);
    const added = {
      ...piped,
      finalAuthorize: (c: { tenant: string; role: string }) => !!c.role,
    };
    expectTypeOf<
      PipedMsg<typeof added>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.role, but no stage that runs before finalAuthorize provides it'>();
    const tail = HTPipe(
      { finalAuthorize: (c: { tenant: string }) => !!c.tenant },
      Exec,
      Redact
    );
    const changed = { ...tail, execute: () => 2 };
    const pipe = HTPipe(Sanitize, Pre, changed);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.tenant, but no stage that runs before finalAuthorize provides it'>();
  });

  it("a spread of finishPipe's error with a pipe repeats finishPipe's sentence", () => {
    const unmet = finishPipe(HTPipe(Sanitize, Pre), {
      finalAuthorize: (c: { principal: User }) => !!c.principal,
      ...Exec,
      ...Redact,
    });
    const spread = { ...unmet, ...HTPipe({ extractAmbient: () => ({}) }) };
    // (before this change, the same sentence ending "provides it with a
    // compatible type"; main: HipTrailingDepNotMet)
    expectTypeOf<
      PipedMsg<typeof spread>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it'>();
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
    // (before this change, the same sentence ending "provides it with a
    // compatible type"; main: HipTrailingDepNotMet)
    expectTypeOf<
      Msg<typeof finished>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.principal, but no stage that runs before finalAuthorize provides it'>();
  });
});

describe('arguments that are not fragments', () => {
  it('a never-typed argument', () => {
    // (every parameter type accepts a never-typed argument, so the call
    // reports it on the HTPipe name: TS2684, with the sentence)
    // @ts-expect-error - argument 3 is typed never, so it is not a fragment
    const pipe = HTPipe(Sanitize, Pre, null as never, Tail);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<'hipthrusts: argument 3 is typed never, so it is not a fragment'>();
  });

  it('past the inline limit, a problem is reported on the call', () => {
    const chain = { sanitizeInputs: (u: { slug: string }) => u };
    // prettier-ignore
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.slug, but the sanitizeInputs before it returns no such key
    HTPipe(Sanitize, chain, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Tail);
  });

  it('union-typed fragments', () => {
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    const pipe = HTPipe(Sanitize, u1, u2, u3, u4, Tail);
    expectTypeOf<
      Msg<typeof pipe>
    >().toEqualTypeOf<"hipthrusts: argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)">();
  });

  it('an array spread', () => {
    const extras: Array<{ preAuthorize: () => boolean }> = [];
    // @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
    HTPipe(Sanitize, Tail, ...extras);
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
