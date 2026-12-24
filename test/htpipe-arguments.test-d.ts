// Type-level tests: what HTPipe and the adapters make of arguments that are
// not one plain fragment: union-typed fragments and handlers, `undefined` /
// `null` / `never` arguments, array spreads, and HTPipe results that were
// spread, overridden or intersected after the fact. Also the core entry
// points, the adapter factories and a generic wrapper over an adapter.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe } from '../src/index.js';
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
    // @ts-expect-error - one member has no preAuthorize
    toExpressHandler(HTPipe(flag ? good : noPre, {}));
  });

  it('a union fragment', () => {
    // @ts-expect-error - one member has no preAuthorize
    toExpressHandler(HTPipe(San, maybeAuth, Tail));
    toExpressHandler(
      // @ts-expect-error - each member lacks a stage the other has
      HTPipe(San, Pre, either, { redactResponse: (x: number) => x })
    );
    const auth = flag ? { preAuthorize: () => true as const } : {};
    // @ts-expect-error - one member has no preAuthorize
    toExpressHandler(HTPipe(San, auth, Tail));
  });

  it("an inline stage only sees what every member's pipe provides", () => {
    HTPipe(San, maybePrincipal, {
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
        redactResponse: (x) => x,
      })
    );
    const withPrincipal = HTPipe(San, {
      preAuthorize: () => ({ principal: { id: 'u' } }),
    });
    const noPrincipal = HTPipe(San, Pre);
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
        HTPipe(flag ? a : b, {
          finalAuthorize: (c) => !!c.principal.id,
          execute: (c) => c.principal.id,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
    const load = (() => ({ doc: { id: 'd' } })) as
      | (() => { doc: User })
      | ((c: { inputs: {} }) => { doc: User });
    expectTypeOf(
      toExpressHandler(
        HTPipe(
          San,
          Pre,
          { loadResources: load },
          {
            finalAuthorize: (c) => !!c.doc.id,
            execute: () => 1,
            redactResponse: (x) => x,
          }
        )
      )
    ).toBeFunction();
  });
});

describe('arguments that are not fragments', () => {
  it('a possibly-undefined fragment is an error at the HTPipe call', () => {
    // @ts-expect-error - maybeUndef may be undefined (HTPipe throws on it)
    HTPipe(San, maybeUndef, Tail);
    // @ts-expect-error - maybeNull may be null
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
});

describe('an array spread argument', () => {
  const extras: Array<{ preAuthorize: () => Promise<boolean> }> = [];
  it('trailing, leading or in the middle is an error', () => {
    // @ts-expect-error - the spread fragments can't be checked
    toExpressHandler(HTPipe(San, Pre, Tail, ...extras));
    // @ts-expect-error - the spread fragments can't be checked
    toExpressHandler(HTPipe(...extras, San, Pre, Tail));
    // @ts-expect-error - the spread fragments can't be checked
    toExpressHandler(HTPipe(San, ...extras, Pre, Tail));
  });

  it('a tuple spread is folded like separate arguments', () => {
    const parts = [San, Pre, Tail] as const;
    expectTypeOf(toExpressHandler(HTPipe(...parts))).toBeFunction();
    const asyncParts = [San, { preAuthorize: async () => true }, Tail] as const;
    // @ts-expect-error - preAuthorize must be synchronous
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
    { sanitizeInputs: (u: { b: string }) => ({ b: u.b }) },
    Pre,
    Tail
  );

  it('a spread keeps every check', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler({ ...pa });
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler(HTPipe({ ...pa }, {}));
    // @ts-expect-error - nothing provides ctx.principal to redactResponse
    toExpressHandler({ ...pr });
    // @ts-expect-error - the second sanitizeInputs can't take the first's output
    toExpressHandler({ ...ps });
    expectTypeOf(toExpressHandler({ ...good })).toBeFunction();
    expectTypeOf(toExpressHandler(HTPipe({ ...good }, {}))).toBeFunction();
  });

  it('a spread override is checked as the stages it now has', () => {
    // @ts-expect-error - preAuthorize must be synchronous
    toExpressHandler({ ...good, preAuthorize: async () => true });
    // @ts-expect-error - nothing provides ctx.principal to execute
    toExpressHandler({ ...good, execute: (c: { principal: User }) => c });
    expectTypeOf(
      toExpressHandler({
        ...good,
        execute: () => 2,
        responseMeta: { status: 201 },
      })
    ).toBeFunction();
    const withMeta = HTPipe({ ...good, responseMeta: { status: 201 } }, {});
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
      toExpressHandler({ ...finished, execute: () => 2 })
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
