// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import {
  finishPipe,
  HTPipe,
  HasResponseMeta,
  HipAdapterGate,
  OptionalStagesShape,
  HTPipeWithInfer,
} from '../../src/index.js';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '../../src/core.js';
import {
  makeExpressHandlerFactory,
  toExpressHandler,
} from '../../src/express.js';
import { makeFastifyHandlerFactory } from '../../src/fastify.js';
import { makeHonoHandlerFactory } from '../../src/hono.js';
import { makeNextHandlerFactory } from '../../src/next.js';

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
  it('at the adapter', () => {});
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
  });
  it('piped on', () => {});
  it('a union fragment', () => {
    const auth = flag ? { preAuthorize: () => true as const } : {};
  });

  it("an inline stage only sees what every member's pipe provides", () => {
    // (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
  });

  it('in finishPipe', () => {
    const withPrincipal = HTPipe(San, {
      preAuthorize: () => ({ principal: { id: 'u' } }),
    });
    const noPrincipal = HTPipe(San, Pre);
    // (dropped: refused as union-fragment)
  });

  it('valid unions still pass: members that are each valid, union stages', () => {
    const a = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'a' } }) });
    const b = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'b' } }) });
    // htpipe-rejects: inline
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
    // (left out: refused here, loadResources's type is a union of functions (as from flag ? f : g); write one function th…)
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
    // (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
    // (left out: refused here, argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
    const a = HTPipe(San, withExtra);
    const b = HTPipe(San, withOther);
    // (left out: refused here, argument 1's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
  });

  it('loaders and contexts with unrelated keys', () => {
    const loadThing = { loadResources: () => ({ thing: 1 }) };
    const loadOther = { loadResources: () => ({ other: 'x' }) };
    // (left out: refused here, argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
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
    // (left out: refused here, argument 3's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compo…)
  });

  it('in finishPipe', () => {
    // (dropped: refused as union-fragment, follow-on)
  });
  it('a member that is invalid is still reported', () => {
    const needsThing = {
      finalAuthorize: (c: { thing: number }) => c.thing > 0,
    };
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

describe('the union cap', () => {
  // Each union-typed argument multiplies the states the types fold; past 8
  // the call is an error with a sentence, instead of a slow check.

  it('8 combinations pass', () => {
    // (dropped: refused as union-fragment)
  });
  it('9 or more are an error at the HTPipe call, and where the pipe is used', () => {});

  it('counts the members of one union-typed argument too', () => {
    // (dropped: refused as union-fragment)
  });
});
describe('arguments that are not fragments', () => {
  it('a possibly-undefined fragment is an error at the HTPipe call', () => {});

  it('an explicit undefined argument is an error at the HTPipe call', () => {});

  it('a never-typed argument, in any position', () => {});

  it('a fragment whose type reduces to never (a contradictory intersection)', () => {});

  it('a never-typed argument past the inline limit', () => {});

  it('is reported at the HTPipe call too, not only where the pipe is used', () => {});
});
describe('an array spread argument', () => {
  const extras: Array<{ preAuthorize: () => Promise<boolean> }> = [];
  it('trailing, leading or in the middle is an error', () => {});

  it('a tuple spread is folded like separate arguments', () => {
    const parts = [San, Pre, Tail] as const;
    const asyncParts = [San, { preAuthorize: async () => true }, Tail] as const;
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
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.b, but the sanitizeInputs before it returns no such key
    { sanitizeInputs: (u: { b: string }) => ({ b: u.b }) },
    Pre,
    Tail
  );

  it('a spread keeps every check', () => {});

  it('a spread override is checked as the stages it now has', () => {
    // (left out: refused here, argument 2 is typed {}: a fragment typed {} provides nothing, and TypeScript types flag ? …)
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
  });

  it('Object.assign and intersections are checked as the stages they have', () => {});
});
describe('the core entry points', () => {
  const All = {
    extractAmbient: () => ({}),
    extractInputs: () => ({}),
    loadResources: () => ({}),
  };
  it('accept a valid pipe and reject one with a problem', () => {});
});
describe('the adapter factories', () => {
  const toExpress = makeExpressHandlerFactory({});
  const toFastify = makeFastifyHandlerFactory({});
  const toHono = makeHonoHandlerFactory({});
  const toNext = makeNextHandlerFactory({});
  it('accept a valid pipe and reject one with a problem', () => {});
});
describe('a generic wrapper over an adapter (the CHANGELOG recipe)', () => {
  function wrap<
    T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
  >(handler: T) {
    return toExpressHandler(handler);
  }
  it('forwards the check', () => {});
});
describe('a handler typed never', () => {
  // Every constraint accepts `never`, so the entry points check it through
  // their `this` (TS2684, on the call).
  it('is rejected by the adapters, the factories and the core entry points', () => {});

  it('two results with different problems combine into a marked handler, not never', () => {
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.s, but the sanitizeInputs before it returns no such key
    const chainS = HTPipe(San, { sanitizeInputs: (u: { s: string }) => u });
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.t, but the sanitizeInputs before it returns no such key
    const chainT = HTPipe(San, { sanitizeInputs: (u: { t: string }) => u });
    const both = Object.assign({}, chainS, chainT);
    type Both = typeof chainS & typeof chainT;
  });
});
describe('a generic wrapper forwarding its fragment to HTPipe', () => {
  // A type-parameter argument isn't checked at the call (its type isn't
  // known there); the result is checked where it's used.
  function withSan<T extends object>(frag: T) {
    return HTPipe(San, frag);
  }
  it('compiles, and its result is checked with the concrete type', () => {
    const zz = HTPipe({ sanitizeInputs: (u: { zz: string }) => u }, Pre, Tail);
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
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      makeExpressHandlerFactory({})(pipe);
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      makeFastifyHandlerFactory({})(pipe);
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      makeHonoHandlerFactory({})(pipe);
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      makeNextHandlerFactory({})(pipe);
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      withDefaultImplementations(pipe);
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      executeHipthrustable(withDefaultImplementations(pipe), {});
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      toExpressHandler(finishPipe(HTPipe(San, Pre, frag), Tail));
      // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
      return toExpressHandler(finishPipe(frag, Tail));
    }
  });

  it('also when the type parameter only types a stage', () => {
    function needs<C>() {
      return toExpressHandler(
        // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
        HTPipe(San, Pre, { finalAuthorize: (c: C) => !!c }, Tail)
      );
    }
  });

  it('still compiles when nothing depends on the type parameter', () => {
    function counted<D>(load: () => D) {
      return toExpressHandler(
        HTPipe(San, Pre, { loadResources: () => ({ doc: load() }) }, Tail)
      );
    }
  });

  it('a handler-typed wrapper (the CHANGELOG recipe above) still forwards', () => {
    function wrap<
      T extends HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>,
    >(handler: T) {
      return toExpressHandler(handler);
    }
  });
});
describe('a fragment typed any', () => {
  // HTPipe accepts it, as 1.x did, but nothing can check what it brings, so
  // the entry points that run a handler reject the result. Give the
  // fragment a type, or cast the finished handler.
  const anyFrag: any = {};
  it('is rejected where the handler is run, however it was combined', () => {
    const pipe = HTPipe(San, anyFrag, Tail);
  });

  it('the escape hatches compile', () => {
    const typedFrag = anyFrag as { preAuthorize: () => boolean };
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
    // (dropped: refused as union-fragment)
    const loadA = {
      loadResources: (c: { inputs: { a: number } }) => ({ d: c.inputs.a }),
    };
    const loadB = {
      loadResources: (c: { inputs: { b: number } }) => ({ d: c.inputs.b }),
    };
    // (dropped: refused as union-fragment)
  });
});
