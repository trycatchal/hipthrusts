// REFUSED CASES from test/htpipe-arguments.test-d.ts (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// Type-level tests: what HTPipe and the adapters make of arguments that are
// not one plain fragment: union-typed fragments and handlers, `undefined` /
// `null` / `never` arguments, array spreads, and HTPipe results that were
// spread, overridden or intersected after the fact. Also the core entry
// points, the adapter factories and a generic wrapper over an adapter.
// Run via `vitest --typecheck` (enabled in vitest.config.ts).
import { describe, expectTypeOf, it } from 'vitest';
import { finishPipe, HTPipe } from '../../src/index.js';
import type {
  HasResponseMeta,
  HipAdapterGate,
  OptionalStagesShape,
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
  it('valid unions still pass: members that are each valid, union stages', () => {
    const a = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'a' } }) });
    const b = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'b' } }) });
    const load = (() => ({ doc: { id: 'd' } })) as
      | (() => { doc: User })
      | ((c: { inputs: {} }) => { doc: User });
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(
        HTPipe( // refused: union-fn
          San,
          Pre,
          { loadResources: load }, // refused: union-fn
          {
            finalAuthorize: (c) => !!c.doc.id, // refused: union-fn +follow-on
            execute: () => 1,
            redactResponse: (x) => x, // refused: union-fn +follow-on
          }
        )
      )
    ).toBeFunction();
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
    // prettier-ignore
    const h = HTPipe(San, flag ? asAdmin : asMember, { // refused: union-fragment
      finalAuthorize: (c) => c.role === 'admin', // refused: union-fragment +follow-on
      execute: () => 1,
      redactResponse: (x) => x, // refused: union-fragment +follow-on
    });
    // prettier-ignore
    expectTypeOf(toExpressHandler(h)).toBeFunction(); // refused: union-fragment
    const a = HTPipe(San, withExtra);
    const b = HTPipe(San, withOther);
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(
        HTPipe(flag ? a : b, { // refused: union-fragment
          finalAuthorize: (c) => !!c.principal.id, // refused: union-fragment +follow-on
          execute: (c) => c.principal.id, // refused: union-fragment +follow-on
          redactResponse: (x) => x, // refused: union-fragment +follow-on
        })
      )
    ).toBeFunction();
  });
  it('loaders and contexts with unrelated keys', () => {
    const loadThing = { loadResources: () => ({ thing: 1 }) };
    const loadOther = { loadResources: () => ({ other: 'x' }) };
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(
        HTPipe(San, Pre, flag ? loadThing : loadOther, { // refused: union-fragment
          finalAuthorize: () => true,
          execute: () => 1,
          redactResponse: (x) => x, // refused: union-fragment +follow-on
        })
      )
    ).toBeFunction();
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
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(
        HTPipe(ambient, San, byRole, { // refused: union-fragment
          finalAuthorize: (c) => !!c.principal, // refused: union-fragment +follow-on
          execute: () => 1,
          redactResponse: (x) => x, // refused: union-fragment +follow-on
        })
      )
    ).toBeFunction();
  });
  it('in finishPipe', () => {
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(
        finishPipe(HTPipe(San, flag ? asAdmin : asMember), { // refused: union-fragment
          finalAuthorize: (c) => c.role === 'admin', // refused: union-fragment +follow-on
          execute: () => 1,
          redactResponse: (x) => x,
        })
      )
    ).toBeFunction();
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
  it('8 combinations pass', () => {
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(HTPipe(San, u1, u2, u3, Tail)) // refused: union-fragment
    ).toBeFunction();
  });
  it('counts the members of one union-typed argument too', () => {
    // prettier-ignore
    expectTypeOf(toExpressHandler(HTPipe(San, eight, Tail))).toBeFunction(); // refused: union-fragment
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
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(HTPipe(San2, flag ? preA : preB, Tail)) // refused: union-fragment
    ).toBeFunction();
    const loadA = {
      loadResources: (c: { inputs: { a: number } }) => ({ d: c.inputs.a }),
    };
    const loadB = {
      loadResources: (c: { inputs: { b: number } }) => ({ d: c.inputs.b }),
    };
    // prettier-ignore
    expectTypeOf(
      toExpressHandler(HTPipe(San2, Pre, flag ? loadA : loadB, Tail)) // refused: union-fragment
    ).toBeFunction();
  });
});
