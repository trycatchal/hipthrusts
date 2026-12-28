// REFUSED CASES from test/call-sentences.test.ts (round 28's narrowing,
// refused in round 32; and the round 34 and 36 cases below).
// Valid, safe code that the kept-redactor rule rejects, kept in the form it
// had while it was supported (no @ts-expect-error for the refusals), so
// that support can be revived. Reviving support should make the marked
// lines compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>`.
//
// A redactor whose parameter was inferred from an execute's result, kept
// when that execute is replaced or followed by another one, is accepted
// only when the new result is the old one's type, or that type without a
// top-level null, undefined or both. A narrower type with no key the old one
// lacked (a literal, fewer keys, a member of a union, a result typed any)
// passes on nothing new for these redactors, but a narrower type may also
// be a different shape (round 31: a nested union's member or a tuple
// position given a key another one had), so every other type is refused.

import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../../src/express.js';

const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u' } }) }
);

// a result typed any
declare const found: { pub: string; secret: string } | null;
declare const anyv: any;
const P = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => found,
  redactResponse: (u) => u && { pub: u.pub },
});
const { execute: _p, ...restP } = P;
toExpressHandler(HTPipeWithInfer(restP, { execute: () => anyv })); // refused: kept-redactor

// a literal for a string, and `string | undefined` made a literal
const L = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: (): { n: number; s: string | undefined } => ({ n: 1, s: 'a' }),
  redactResponse: (u) => {
    const { s: _s, ...r } = u;
    return r;
  },
});
const { execute: _l, ...restL } = L;
const L1 = HTPipeWithInfer(restL, {
  execute: () => ({ n: 1 as const, s: 'b' }),
});
toExpressHandler(L1); // refused: kept-redactor
const L2 = HTPipeWithInfer(L, { execute: () => ({ n: 1, s: 'b' as const }) });
toExpressHandler(L2); // refused: kept-redactor

// fewer keys (an optional key left out)
const O = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: (): { pub: string; note?: string } => ({ pub: 'a' }),
  redactResponse: (u) => ({ ...u }),
});
const { execute: _o, ...restO } = O;
toExpressHandler(HTPipeWithInfer(restO, { execute: () => ({ pub: 'a' }) })); // refused: kept-redactor

// a member of a union
declare const disc:
  | { ok: true; user: { name: string; secret: string } }
  | { ok: false };
const E = defineExpressHandler({
  sanitizeInputs: (u) => ({ id: String(u.params.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => disc,
  redactResponse: (u) =>
    u.ok ? { ok: true, user: (({ secret: _s, ...r }) => r)(u.user) } : u,
});
const { execute: _e, ...restE } = E;
defineExpressHandler({ ...restE, execute: () => ({ ok: false as const }) }); // refused: kept-redactor
type A = { kind: 'a'; pub: string; secret: string };
type B = { kind: 'b'; secret: string };
declare const ab: A | B;
const P3 = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => ab,
  redactResponse: (u) => {
    const { secret: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _3, ...r3 } = P3;
const B1 = HTPipeWithInfer(r3, {
  execute: () => ({ kind: 'b' as const, secret: 's' }),
});
toExpressHandler(B1); // refused: kept-redactor

// Round 34: not narrower, but not the same type either. Readonly made
// mutable and back, and an optional key made `| undefined` (accepted
// before round 32). The other way, `| undefined` made an optional key (bu
// to bo below), was refused before round 32 too, with a type sentence (an
// optional key isn't assignable to a required one): it was never accepted,
// and is kept here as the pair's other half, not as code once supported.
declare const ro: { readonly a: string; secret: string };
declare const rw: { a: string; secret: string };
const RO = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => ro,
  redactResponse: (u) => {
    const { secret: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _ro, ...restRO } = RO;
toExpressHandler(HTPipeWithInfer(restRO, { execute: () => rw })); // refused: kept-redactor
const RW = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => rw,
  redactResponse: (u) => {
    const { secret: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _rw, ...restRW } = RW;
toExpressHandler(HTPipeWithInfer(restRW, { execute: () => ro })); // refused: kept-redactor
declare const bu: { b: string | undefined; s: string };
declare const bo: { b?: string; s: string };
const BU = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => bu,
  redactResponse: (u) => {
    const { s: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _bu, ...restBU } = BU;
toExpressHandler(HTPipeWithInfer(restBU, { execute: () => bo })); // refused: kept-redactor
const BO = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => bo,
  redactResponse: (u) => {
    const { s: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _bo, ...restBO } = BO;
toExpressHandler(HTPipeWithInfer(restBO, { execute: () => bu })); // refused: kept-redactor

// Round 34: a redactor inferred from a result typed any is typed any, and
// is kept only with the execute it was composed with: a new execute that
// returns any too is refused (round 33 accepted it; one returning a typed
// result, which an omit-style redactor passed on whole, is refused in
// test/call-sentences.test.ts).
declare const json: string;
const J = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => JSON.parse(json),
  redactResponse: (u) => {
    const { secret: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _j, ...restJ } = J;
toExpressHandler(HTPipeWithInfer(restJ, { execute: () => JSON.parse(json) })); // refused: kept-redactor
toExpressHandler(HTPipeWithInfer(J, { execute: () => anyv })); // refused: kept-redactor

// Round 36: an intersection and the object type it makes, through an
// array too, and back. They are structurally the same, and were accepted
// in round 34 (by mapping both over their keys; 1.4.0's unchecked
// `{ ...pipe, execute }` compiled them too); that mapping also made a
// class with private or protected members the plain type of its public
// keys, which a spread redactor sent, so they count as different types
// again.
declare const flat: {
  a: string;
  secret: string;
  list: { id: number; b: string }[];
} | null;
declare const inter: { a: string } & {
  secret: string;
  list: ({ id: number } & { b: string })[];
};
const X = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => flat,
  redactResponse: (u) => {
    if (!u) return null;
    const { secret: _s, ...r } = u;
    return r;
  },
});
const { execute: _x, ...rx } = X;
toExpressHandler(HTPipeWithInfer(rx, { execute: () => inter })); // refused: kept-redactor
toExpressHandler(HTPipeWithInfer(X, { execute: () => inter })); // refused: kept-redactor
const Y = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => inter,
  redactResponse: (u) => {
    const { secret: _s, ...r } = u;
    return r;
  },
});
const { execute: _y, ...ry } = Y;
toExpressHandler(HTPipeWithInfer(ry, { execute: () => flat! })); // refused: kept-redactor
toExpressHandler(HTPipeWithInfer(Y, { execute: () => flat! })); // refused: kept-redactor
