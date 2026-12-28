// A redactor kept from a pipe whose execute is replaced (left out by a
// rest-spread and given again, by HTPipe, HTPipeWithInfer, a define
// function, Object.assign, finishPipe or stagesAfter), or one an execute
// is added after, is checked like any other redactor: the new execute's
// result must be assignable to its parameter (as in 1.4.0). A result with
// more keys is accepted: the types can't tell an allowlist redactor from
// an omit-style one, which would send the extra keys (see
// test/replace-stage-runtime.test.ts, and the docs on writing redactors as
// allowlists). A result that lacks a key the redactor reads, or types it
// differently, is still refused.
import { describe, it } from 'vitest';
import {
  HTPipe,
  HTPipeWithInfer,
  finishPipe,
  stagesAfter,
} from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';

const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u' } }) }
);
type Row = { id: string; name: string; passwordHash: string };
declare const row: Row;
const wider = () => ({ ...row, resetToken: 't' });
const lacks = () => ({ id: 'u', passwordHash: 'h' });
const differs = () => ({ id: 'u', name: 1, passwordHash: 'h' });

// an allowlist redactor and an omit-style one, both inferred from row
const Pick = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => ({ id: u.id, name: u.name }),
});
const OmitP = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => {
    const { passwordHash: _p, ...safe } = u;
    return safe;
  },
});
const DefPick = defineExpressHandler({
  sanitizeInputs: (u) => ({ id: String(u.params.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => ({ id: u.id, name: u.name }),
});

describe('a redactor kept across a new execute', () => {
  it('accepts a result with more keys, on every path', () => {
    for (const P of [Pick, OmitP]) {
      const { execute: _e, ...rest } = P;
      toExpressHandler(HTPipe(rest, { execute: wider }));
      toExpressHandler(HTPipeWithInfer(rest, { execute: wider }));
      toExpressHandler(HTPipeWithInfer(P, { execute: wider }));
      toExpressHandler(HTPipe(Object.assign({}, rest, { execute: wider })));
      toExpressHandler(finishPipe(rest, { execute: wider }));
      toExpressHandler(HTPipe(rest, stagesAfter(rest, { execute: wider })));
    }
    const { execute: _d, ...restD } = DefPick;
    toExpressHandler(defineExpressHandler({ ...restD, execute: wider }));
  });
  it('refuses a result that lacks a key the redactor reads', () => {
    const { execute: _e, ...rest } = Pick;
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, but the execute result has no such key; …
    toExpressHandler(HTPipe(rest, { execute: lacks }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, …
    toExpressHandler(HTPipeWithInfer(rest, { execute: lacks }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, … (an added execute)
    toExpressHandler(HTPipeWithInfer(Pick, { execute: lacks }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, …
    toExpressHandler(HTPipe(Object.assign({}, rest, { execute: lacks })));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, …
    toExpressHandler(finishPipe(rest, { execute: lacks }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, …
    toExpressHandler(HTPipe(rest, stagesAfter(rest, { execute: lacks })));
    const { execute: _d, ...restD } = DefPick;
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name, …
    defineExpressHandler({ ...restD, execute: lacks });
  });
  it('refuses a result that types a key the redactor reads differently', () => {
    const { execute: _e, ...rest } = Pick;
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, but execute returns it as number; …
    toExpressHandler(HTPipe(rest, { execute: differs }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, …
    toExpressHandler(HTPipeWithInfer(rest, { execute: differs }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, … (an added execute)
    toExpressHandler(HTPipeWithInfer(Pick, { execute: differs }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, …
    toExpressHandler(HTPipe(Object.assign({}, rest, { execute: differs })));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, …
    toExpressHandler(finishPipe(rest, { execute: differs }));
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, …
    toExpressHandler(HTPipe(rest, stagesAfter(rest, { execute: differs })));
    const { execute: _d, ...restD } = DefPick;
    // @ts-expect-error - the pipe's redactResponse is typed for an earlier execute's result with unsafe.name as string, …
    defineExpressHandler({ ...restD, execute: differs });
  });
});

// Narrower or structurally equal results, which compile. (A pre-release
// rule accepted a kept redactor only with a new result of the old type;
// these cases were kept in test/refused/ meanwhile.)

// a result typed any
declare const found: { pub: string; secret: string } | null;
declare const anyv: any;
const P = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => found,
  redactResponse: (u) => u && { pub: u.pub },
});
const { execute: _p, ...restP } = P;
toExpressHandler(HTPipeWithInfer(restP, { execute: () => anyv }));
toExpressHandler(HTPipeWithInfer(P, { execute: (): any => anyv })); // added, as a fresh pipe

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
toExpressHandler(L1);
const L2 = HTPipeWithInfer(L, {
  execute: () => ({ n: 1, s: 'b' as const }),
});
toExpressHandler(L2);

// fewer keys (an optional key left out)
const O = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: (): { pub: string; note?: string } => ({ pub: 'a' }),
  redactResponse: (u) => ({ ...u }),
});
const { execute: _o, ...restO } = O;
toExpressHandler(HTPipeWithInfer(restO, { execute: () => ({ pub: 'a' }) }));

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
defineExpressHandler({ ...restE, execute: () => ({ ok: false as const }) });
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
toExpressHandler(B1);

// Not narrower, but not the same type either: readonly made mutable and
// back, and an optional key made `| undefined`. The other way, `|
// undefined` made an optional key (bu to bo below), is refused as 1.4.0
// refused it: an optional key isn't assignable to a required one.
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
toExpressHandler(HTPipeWithInfer(restRO, { execute: () => rw }));
const RW = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => rw,
  redactResponse: (u) => {
    const { secret: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _rw, ...restRW } = RW;
toExpressHandler(HTPipeWithInfer(restRW, { execute: () => ro }));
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
// @ts-expect-error - redactResponse reads unsafe.b, but execute returns it with a type that isn't assignable …
toExpressHandler(HTPipeWithInfer(restBU, { execute: () => bo }));
const BO = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => bo,
  redactResponse: (u) => {
    const { s: _s, ...rest } = u;
    return rest;
  },
});
const { execute: _bo, ...restBO } = BO;
toExpressHandler(HTPipeWithInfer(restBO, { execute: () => bu }));

// A redactor inferred from a result typed any is typed any, and takes any
// new result.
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
toExpressHandler(HTPipeWithInfer(restJ, { execute: () => JSON.parse(json) }));
toExpressHandler(HTPipeWithInfer(J, { execute: () => anyv }));

// An intersection and the object type it makes, through an array too, and
// back.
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
toExpressHandler(HTPipeWithInfer(rx, { execute: () => inter }));
toExpressHandler(HTPipeWithInfer(X, { execute: () => inter }));
const Y = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => inter,
  redactResponse: (u) => {
    const { secret: _s, ...r } = u;
    return r;
  },
});
const { execute: _y, ...ry } = Y;
toExpressHandler(HTPipeWithInfer(ry, { execute: () => flat! }));
toExpressHandler(HTPipeWithInfer(Y, { execute: () => flat! }));
