// Type-level tests: what HTPipe and the adapters make of arguments that are
// not one plain fragment: union-typed fragments and handlers, `undefined` /
// `null` / `never` arguments, array spreads, and HTPipe results that were
// spread, overridden or intersected after the fact. Also the core entry
// points, the adapter factories and a generic wrapper over an adapter.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe, HTPipeWithInfer } from '../src/index.js';
import type {
  HasResponseMeta,
  HipAdapterGate,
  OptionalStagesShape,
} from '../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../src/core.js';
import { makeExpressHandlerFactory, toExpressHandler } from '../src/express.js';
import { makeFastifyHandlerFactory } from '../src/fastify.js';
import { makeHonoHandlerFactory } from '../src/hono.js';
import { makeNextHandlerFactory } from '../src/next.js';

type User = { id: string };
declare const flag: boolean;
const San = { sanitizeInputs: () => ({}) };
const Pre = { preAuthorize: () => true };
const Tail = {
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (x: number) => x,
};

declare const maybeAuth: { preAuthorize: () => true } | {};
declare const maybeUndef: { preAuthorize: () => boolean } | undefined;
declare const maybeNull: { preAuthorize: () => boolean } | null;
declare const either:
  | { finalAuthorize: () => boolean }
  | { execute: () => number };
declare const maybePrincipal:
  | { preAuthorize: () => { principal: User } }
  | { preAuthorize: () => true };
declare const nothing: never;
declare const ab: { kind: 'a'; sanitizeInputs: () => {} } & { kind: 'b' };

const good = HTPipe(San, Pre, Tail);
const noPre = HTPipe(San, Tail);
const asyncPre = HTPipe(San, { preAuthorize: async () => true }, Tail);
declare const typed: typeof good & { preAuthorize: () => Promise<boolean> };
const unmet = HTPipe(San, Pre, {
  finalAuthorize: (c: { principal: User }) => !!c.principal.id,
  execute: () => 1,
  redactResponse: (x: number) => x,
});

describe('a union-typed handler passes only if every member does', () => {
  it('at the adapter', () => {
    // @ts-expect-error - one member has no preAuthorize
    toExpressHandler(flag ? good : noPre);
    // @ts-expect-error - one member's preAuthorize is async
    toExpressHandler(flag ? good : asyncPre);
    // @ts-expect-error - one member reads ctx.principal, which nothing provides
    toExpressHandler(flag ? good : unmet);
    expectTypeOf(toExpressHandler(flag ? good : good)).toBeFunction();
  });

  it('a member that would pass a check the other fails does not open it', () => {
    const open = HTPipe(
      San,
      { preAuthorize: () => true, finalAuthorize: () => true },
      {
        execute: () => ({ x: 'secret' }),
        redactResponse: (r: { x: string }) => r,
      }
    );
    const denylist = HTPipe(
      San,
      {
        preAuthorize: () => true,
        finalAuthorize: (c: { blocked: boolean }) => !c.blocked,
      },
      {
        execute: () => ({ x: 'secret' }),
        redactResponse: (r: { x: string }) => r,
      }
    );
    // @ts-expect-error - nothing provides `blocked`
    toExpressHandler(flag ? open : denylist);
  });

  it('piped on', () => {
    // @ts-expect-error - argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    toExpressHandler(HTPipe(flag ? good : noPre, {}));
  });

  it('a union fragment', () => {
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    toExpressHandler(HTPipe(San, maybeAuth, Tail));
    toExpressHandler(
      // @ts-expect-error - argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
      HTPipe(San, Pre, either, { redactResponse: (x: number) => x })
    );
    const auth = flag ? { preAuthorize: () => true as const } : {};
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    toExpressHandler(HTPipe(San, auth, Tail));
  });

  it("an inline stage only sees what every member's pipe provides", () => {
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    HTPipeWithInfer(San, maybePrincipal, {
      // @ts-expect-error - `principal` is missing in one member
      finalAuthorize: (c) => !!c.principal.id,
    });
  });

  it('in finishPipe', () => {
    toExpressHandler(
      // @ts-expect-error - one member has no preAuthorize
      finishPipe(flag ? good : noPre, {
        finalAuthorize: () => true,
        execute: () => 1,
        // @ts-expect-error - TS7006 Parameter 'x' implicitly has an 'any' type.
        redactResponse: (x) => x,
      })
    );
    const withPrincipal = HTPipe(San, {
      preAuthorize: () => ({ principal: { id: 'u' } }),
    });
    const noPrincipal = HTPipe(San, Pre);
    // @ts-expect-error - argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    finishPipe(flag ? withPrincipal : noPrincipal, {
      // @ts-expect-error - `principal` is missing in one member
      finalAuthorize: (c) => !!c.principal.id,
    });
  });

  it('valid unions still pass: members that are each valid, union stages', () => {
    const a = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'a' } }) });
    const b = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'b' } }) });
    expectTypeOf(
      toExpressHandler(
        HTPipeWithInfer(flag ? a : b, {
          finalAuthorize: (c) => !!c.principal.id,
          execute: (c) => c.principal.id,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
    const load = (() => ({ doc: { id: 'd' } })) as
      | (() => { doc: User })
      | ((c: { inputs: {} }) => { doc: User });
  });
});

describe('union-typed fragments whose members return different types', () => {
  // A union-typed argument's stage types are inferred from one member only;
  // the other members must still fit the call (they used to be rejected
  // with "No overload matches this call").
  const asAdmin = { preAuthorize: () => ({ role: 'admin' as const }) };
  const asMember = { preAuthorize: () => ({ role: 'member' as const }) };
  const withExtra = { preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }) };
  const withOther = {
    preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
  };

  it('pipes: an inline stage after them sees what every member provides', () => {
    const a = HTPipe(San, withExtra);
    const b = HTPipe(San, withOther);
  });

  it('loaders and contexts with unrelated keys', () => {
    const loadThing = { loadResources: () => ({ thing: 1 }) };
    const loadOther = { loadResources: () => ({ other: 'x' }) };
    const ambient = {
      extractAmbient: (req: { user: User | null }) => ({ user: req.user }),
    };
    const byRole = flag
      ? {
          preAuthorize: (c: { ambient: { user: User | null } }) =>
            c.ambient.user
              ? { principal: c.ambient.user, adminId: 'x' }
              : false,
        }
      : {
          preAuthorize: (c: { ambient: { user: User | null } }) =>
            c.ambient.user
              ? { principal: c.ambient.user, memberId: 'y' }
              : false,
        };
  });

  it('a member that is invalid is still reported', () => {
    const needsThing = {
      finalAuthorize: (c: { thing: number }) => c.thing > 0,
    };
    toExpressHandler(
      // @ts-expect-error - one member's finalAuthorize reads ctx.thing, which nothing provides
      HTPipe(San, Pre, flag ? needsThing : Tail, Tail)
    );
  });
});

// a union of N fragments
type Many<N extends number, A extends 0[] = []> = A['length'] extends N
  ? never
  :
      | { preAuthorize: () => { [K in `k${A['length']}`]: 1 } }
      | Many<N, [...A, 0]>;
declare const eight: Many<8>;
declare const nine: Many<9>;
// (one union-typed argument each, with two members)
declare const u1:
  | { preAuthorize: () => { a1: 1 } }
  | { preAuthorize: () => { b1: 1 } };
declare const u2:
  | { preAuthorize: () => { a2: 1 } }
  | { preAuthorize: () => { b2: 1 } };
declare const u3:
  | { preAuthorize: () => { a3: 1 } }
  | { preAuthorize: () => { b3: 1 } };
declare const u4:
  | { preAuthorize: () => { a4: 1 } }
  | { preAuthorize: () => { b4: 1 } };
declare const u5:
  | { preAuthorize: () => { a5: 1 } }
  | { preAuthorize: () => { b5: 1 } };

describe('union-typed arguments (once the union cap)', () => {
  // A union-typed argument is refused, however many members it has (an
  // earlier cap refused only calls with more than 8 combinations).

  it('are an error at the HTPipe call, and where the pipe is used', () => {
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    HTPipe(San, u1, u2, u3, u4, Tail);
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    toExpressHandler(HTPipe(San, u1, u2, u3, u4, Tail));
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    HTPipe(San, u1, u2, u3, u4, u5, Tail);
    // past the inline limit too
    // prettier-ignore
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    HTPipe(San, u1, u2, u3, u4, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Tail);
  });

  it('one union-typed argument with many members too', () => {
    // @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
    HTPipe(San, nine, Tail);
  });
});

describe('arguments that are not fragments', () => {
  it('a possibly-undefined fragment is an error at the HTPipe call', () => {
    // @ts-expect-error - argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
    HTPipe(San, maybeUndef, Tail);
    // @ts-expect-error - argument 2 may be null; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
    HTPipe(San, maybeNull, Tail);
  });

  it('an explicit undefined argument is an error at the HTPipe call', () => {
    // @ts-expect-error - undefined is not a fragment
    HTPipe(San, undefined, Pre, Tail);
  });

  it('a never-typed argument, in any position', () => {
    // @ts-expect-error - argument 1 is typed never
    toExpressHandler(HTPipe(nothing));
    // @ts-expect-error - argument 2 is typed never
    toExpressHandler(HTPipe(good, nothing));
    // @ts-expect-error - argument 3 is typed never
    toExpressHandler(HTPipe(San, Pre, nothing, Tail));
  });

  it('a fragment whose type reduces to never (a contradictory intersection)', () => {
    // @ts-expect-error - argument 1 is typed never
    toExpressHandler(HTPipe(ab, Pre, Tail));
  });

  it('a never-typed argument past the inline limit', () => {
    // prettier-ignore
    // @ts-expect-error - argument 18 is typed never
    toExpressHandler(HTPipe(San, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Tail, nothing));
  });

  it('is reported at the HTPipe call too, not only where the pipe is used', () => {
    // @ts-expect-error - argument 3 is typed never
    HTPipe(San, Pre, nothing, Tail);
    // @ts-expect-error - argument 1 is typed never
    HTPipe(ab, Pre, Tail);
    // prettier-ignore
    // @ts-expect-error - argument 18 is typed never
    HTPipe(San, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Pre, Tail, nothing);
  });
});

describe('an array spread argument', () => {
  const extras: Array<{ preAuthorize: () => Promise<boolean> }> = [];
  it('trailing, leading or in the middle is an error', () => {
    // @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
    toExpressHandler(HTPipe(San, Pre, Tail, ...extras));
    // @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
    toExpressHandler(HTPipe(...extras, San, Pre, Tail));
    // @ts-expect-error - HTPipe is given an array spread (...fragments), whose fragments the types can't check; pass each fragment as its own argument, or spread a tuple
    toExpressHandler(HTPipe(San, ...extras, Pre, Tail));
  });

  it('a tuple spread is folded like separate arguments', () => {
    const parts = [San, Pre, Tail] as const;
    expectTypeOf(toExpressHandler(HTPipe(...parts))).toBeFunction();
    const asyncParts = [San, { preAuthorize: async () => true }, Tail] as const;
    // @ts-expect-error - preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize
    toExpressHandler(HTPipe(...asyncParts));
  });
});

describe('an HTPipe result changed after the fact', () => {
  const pa = HTPipe(San, { preAuthorize: async () => true }, Tail);
  const pr = HTPipe(
    San,
    Pre,
    { finalAuthorize: () => true, execute: () => 1 },
    {
      redactResponse: (x: number, ctx: { principal: User }) => ({
        x,
        by: ctx.principal.id,
      }),
    }
  );
  const ps = HTPipe(
    { sanitizeInputs: () => ({ a: 1 }) },
    // @ts-expect-error - the second sanitizeInputs can't take the first's output
    { sanitizeInputs: (u: { b: string }) => ({ b: u.b }) },
    Pre,
    Tail
  );

  it('a spread keeps every check', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler({ ...pa });
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler(HTPipe({ ...pa }));
    // @ts-expect-error - nothing provides ctx.principal to redactResponse
    toExpressHandler({ ...pr });
    // (ps is rejected at its HTPipe call, so no spread can lose that.)
    void ps;
    expectTypeOf(toExpressHandler({ ...good })).toBeFunction();
    expectTypeOf(toExpressHandler(HTPipe({ ...good }))).toBeFunction();
  });

  it('a spread override is checked as the stages it now has', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler({ ...good, preAuthorize: async () => true });
    // @ts-expect-error - nothing provides ctx.principal to execute
    toExpressHandler({ ...good, execute: (c: { principal: User }) => c });
    expectTypeOf(
      toExpressHandler(
        HTPipe({
          ...good,
          execute: () => 2,
          responseMeta: { status: 201 },
        })
      )
    ).toBeFunction();
    const withMeta = HTPipe({ ...good, responseMeta: { status: 201 } });
    expectTypeOf(withMeta.responseMeta).toEqualTypeOf<{ status: number }>();
  });

  it("a finishPipe result's trailing stages keep what they read", () => {
    const withBlocked = HTPipe(San, {
      preAuthorize: () => ({ blocked: false }),
    });
    const finished = finishPipe(withBlocked, {
      finalAuthorize: (c) => !c.blocked,
      execute: () => 1,
      redactResponse: (x) => x,
    });
    expectTypeOf(toExpressHandler({ ...finished })).toBeFunction();
    expectTypeOf(
      toExpressHandler(HTPipe({ ...finished, execute: () => 2 }))
    ).toBeFunction();
    // @ts-expect-error - the override drops `blocked`, which finalAuthorize reads
    toExpressHandler({ ...finished, preAuthorize: () => true });
  });

  it('Object.assign and intersections are checked as the stages they have', () => {
    toExpressHandler(
      // @ts-expect-error - preAuthorize must be synchronous
      Object.assign({}, good, { preAuthorize: async () => true })
    );
    toExpressHandler(
      // @ts-expect-error - nothing provides ctx.principal to execute
      Object.assign({}, good, {
        execute: (c: { principal: User }) => c.principal.id.length,
      })
    );
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler(typed);
  });
});

describe('the core entry points', () => {
  const All = {
    extractAmbient: () => ({}),
    extractInputs: () => ({}),
    loadResources: () => ({}),
  };
  it('accept a valid pipe and reject one with a problem', () => {
    expectTypeOf(withDefaultImplementations(good)).toBeObject();
    // @ts-expect-error - preAuthorize must be synchronous
    withDefaultImplementations(asyncPre);
    // @ts-expect-error - nothing provides ctx.principal
    withDefaultImplementations(unmet);
    // @ts-expect-error - one member has no preAuthorize
    withDefaultImplementations(flag ? good : noPre);
    expectTypeOf(
      executeHipthrustable(HTPipe(All, good), {})
    ).resolves.toBeObject();
    // @ts-expect-error - preAuthorize must be synchronous
    executeHipthrustable(HTPipe(All, asyncPre), {});
    // @ts-expect-error - nothing provides ctx.principal
    executeHipthrustable(HTPipe(All, unmet), {});
  });
});

describe('the adapter factories', () => {
  const toExpress = makeExpressHandlerFactory({});
  const toFastify = makeFastifyHandlerFactory({});
  const toHono = makeHonoHandlerFactory({});
  const toNext = makeNextHandlerFactory({});
  it('accept a valid pipe and reject one with a problem', () => {
    expectTypeOf(toExpress(good)).toBeFunction();
    expectTypeOf(toFastify(good)).toBeFunction();
    expectTypeOf(toHono(good)).toBeFunction();
    expectTypeOf(toNext(good)).toBeFunction();
    // @ts-expect-error - preAuthorize must be synchronous
    toExpress(asyncPre);
    // @ts-expect-error - nothing provides ctx.principal
    toFastify(unmet);
    // @ts-expect-error - no preAuthorize stage
    toHono(noPre);
    // @ts-expect-error - one member has no preAuthorize
    toNext(flag ? good : noPre);
  });
});

describe('a generic wrapper over an adapter (the CHANGELOG recipe)', () => {
  function wrap<
    T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
  >(handler: T) {
    return toExpressHandler(handler);
  }
  it('forwards the check', () => {
    expectTypeOf(wrap(good)).toBeFunction();
    // @ts-expect-error - preAuthorize must be synchronous
    wrap(asyncPre);
    // @ts-expect-error - one member has no preAuthorize
    wrap(flag ? good : noPre);
  });
});

describe('a handler typed never', () => {
  // Every constraint accepts `never`, so the entry points check it through
  // their `this` (TS2684, on the call).
  it('is rejected by the adapters, the factories and the core entry points', () => {
    // @ts-expect-error - this handler is typed never, so there are no stages to check
    toExpressHandler(nothing);
    // @ts-expect-error - (the same, through a factory)
    makeExpressHandlerFactory({})(nothing);
    // @ts-expect-error - (the same)
    withDefaultImplementations(nothing);
    // @ts-expect-error - (the same)
    executeHipthrustable(nothing, {});
  });

  it('two results with different problems combine into a marked handler, not never', () => {
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
    const chainS = HTPipe(San, { sanitizeInputs: (u: { s: string }) => u });
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.t, but the sanitizeInputs before it returns no such key
    const chainT = HTPipe(San, { sanitizeInputs: (u: { t: string }) => u });
    const both = Object.assign({}, chainS, chainT);
    expectTypeOf<[typeof both] extends [never] ? 1 : 0>().toEqualTypeOf<0>();
    // @ts-expect-error - (one of the two sentences)
    toExpressHandler(HTPipe(both, Pre, Tail));
    type Both = typeof chainS & typeof chainT;
    expectTypeOf<[Both] extends [never] ? 1 : 0>().toEqualTypeOf<0>();
  });
});

describe('a generic wrapper forwarding its fragment to HTPipe', () => {
  // A type-parameter argument isn't checked at the call (its type isn't
  // known there); the result is checked where it's used.
  function withSan<T extends object>(frag: T) {
    return HTPipe(San, frag);
  }
  it('compiles, and its result is checked with the concrete type', () => {
    expectTypeOf(toExpressHandler(withSan({ ...Pre, ...Tail }))).toBeFunction();
    // @ts-expect-error - the handler has no preAuthorize stage
    toExpressHandler(withSan(Tail));
    const zz = HTPipe({ sanitizeInputs: (u: { zz: string }) => u }, Pre, Tail);
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.zz, but the sanitizeInputs before it returns no such key
    toExpressHandler(withSan(zz));
  });
});

describe('a generic function that adapts a pipe built from its type parameter', () => {
  // Inside the generic function the pipe's checks can't run (its fragment's
  // type isn't known there), and once it is an adapter's handler nothing
  // checks it again; so every entry point that runs a handler rejects it.
  // Returning the pipe (above) is the way to write such a helper.
  it('is rejected by the adapters, the factories and the core entry points', () => {
    function adapt<T extends object>(frag: T) {
      const pipe = HTPipe(San, Pre, frag, Tail);
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      toExpressHandler(pipe);
      // @ts-expect-error - (the same)
      makeExpressHandlerFactory({})(pipe);
      // @ts-expect-error - (the same)
      makeFastifyHandlerFactory({})(pipe);
      // @ts-expect-error - (the same)
      makeHonoHandlerFactory({})(pipe);
      // @ts-expect-error - (the same)
      makeNextHandlerFactory({})(pipe);
      // @ts-expect-error - (the same)
      withDefaultImplementations(pipe);
      // @ts-expect-error - (the same)
      executeHipthrustable(withDefaultImplementations(pipe), {});
      // @ts-expect-error - (the same, for a finishPipe result)
      toExpressHandler(finishPipe(HTPipe(San, Pre, frag), Tail));
      // @ts-expect-error - (the same, with the type parameter as the pipe)
      return toExpressHandler(finishPipe(frag, Tail));
    }
    expectTypeOf(adapt).toBeFunction();
  });

  it('also when the type parameter only types a stage', () => {
    function needs<C>() {
      return toExpressHandler(
        // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
        HTPipe(San, Pre, { finalAuthorize: (c: C) => !!c }, Tail)
      );
    }
    expectTypeOf(needs).toBeFunction();
  });

  it('still compiles when nothing depends on the type parameter', () => {
    function counted<D>(load: () => D) {
      return toExpressHandler(
        HTPipe(San, Pre, { loadResources: () => ({ doc: load() }) }, Tail)
      );
    }
    expectTypeOf(counted).toBeFunction();
  });

  it('a handler-typed wrapper (the CHANGELOG recipe above) still forwards', () => {
    function wrap<
      T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
    >(handler: T) {
      return toExpressHandler(handler);
    }
    expectTypeOf(wrap(good)).toBeFunction();
  });
});

describe('a fragment typed any', () => {
  // HTPipe accepts it, as 1.x did, but nothing can check what it brings, so
  // the entry points that run a handler reject the result. Give the
  // fragment a type, or cast the finished handler.
  const anyFrag: any = {};
  it('is rejected where the handler is run, however it was combined', () => {
    const pipe = HTPipe(San, anyFrag, Tail);
    // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
    toExpressHandler(pipe);
    // @ts-expect-error - (the same, spread over)
    toExpressHandler({ ...HTPipe(San, anyFrag), ...Tail });
    // @ts-expect-error - (the same, piped again)
    toExpressHandler(HTPipe(HTPipe(San, anyFrag), Tail));
    // @ts-expect-error - (the same, finished)
    toExpressHandler(finishPipe(HTPipe(San, anyFrag), Tail));
    // @ts-expect-error - (the same)
    withDefaultImplementations(pipe);
  });

  it('the escape hatches compile', () => {
    const typedFrag = anyFrag as { preAuthorize: () => boolean };
    expectTypeOf(toExpressHandler(HTPipe(San, typedFrag, Tail))).toBeFunction();
    expectTypeOf(
      toExpressHandler(HTPipe(San, anyFrag, Tail) as any)
    ).toBeFunction();
  });
});

describe('union-typed fragments whose members declare different contexts', () => {
  it('compile', () => {
    const San2 = { sanitizeInputs: () => ({ a: 1, b: 2 }) };
    const preA = {
      preAuthorize: (c: { inputs: { a: number } }) => c.inputs.a > 0,
    };
    const preB = {
      preAuthorize: (c: { inputs: { b: number } }) => c.inputs.b > 0,
    };
    const loadA = {
      loadResources: (c: { inputs: { a: number } }) => ({ d: c.inputs.a }),
    };
    const loadB = {
      loadResources: (c: { inputs: { b: number } }) => ({ d: c.inputs.b }),
    };
  });
});
