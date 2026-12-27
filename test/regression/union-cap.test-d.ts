// Once the union cap (how many combinations of union-typed fragments a call
// may have): a union-typed argument is now refused whatever its count (the
// valid cases are in test/refused/union-fragment.test-d.ts).
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const f: boolean;
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ x: 1 }),
  redactResponse: (u: { x: number }) => u,
};
const m = <K extends string>(k: K) => ({
  preAuthorize: () => ({ [k]: 1 }) as { [P in K]: number },
});
const u1 = f ? m('a1') : m('b1');
const u2 = f ? m('a2') : m('b2');
const u3 = f ? m('a3') : m('b3');
const u4 = f ? m('a4') : m('b4');
const u5 = f ? m('a5') : m('b5');
// 16 states (fine under the cap)
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const ok16 = HTPipe(San, u1, u2, u3, u4, Rest);
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(ok16);
// 32 states (past the cap)
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const cap = HTPipe(San, u1, u2, u3, u4, u5, Rest);
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(cap);
// inline stages after the refused arguments
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const cap2 = HTPipe(
  San,
  u1,
  u2,
  u3,
  u4,
  u5,
  // main: compiles
  // @ts-expect-error - TS7006 Parameter 'ctx' implicitly has an 'any' type.; TS7006 Parameter 'u' implicitly has an 'any' type.
  { execute: (ctx) => ctx.inputs, redactResponse: (u) => u },
  Rest
);
// a single 17-member union argument
type U17 =
  | { preAuthorize: () => { k1: 1 } }
  | { preAuthorize: () => { k2: 1 } }
  | { preAuthorize: () => { k3: 1 } }
  | { preAuthorize: () => { k4: 1 } }
  | { preAuthorize: () => { k5: 1 } }
  | { preAuthorize: () => { k6: 1 } }
  | { preAuthorize: () => { k7: 1 } }
  | { preAuthorize: () => { k8: 1 } }
  | { preAuthorize: () => { k9: 1 } }
  | { preAuthorize: () => { k10: 1 } }
  | { preAuthorize: () => { k11: 1 } }
  | { preAuthorize: () => { k12: 1 } }
  | { preAuthorize: () => { k13: 1 } }
  | { preAuthorize: () => { k14: 1 } }
  | { preAuthorize: () => { k15: 1 } }
  | { preAuthorize: () => { k16: 1 } }
  | { preAuthorize: () => { k17: 1 } };
declare const x17: U17;
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const c17 = HTPipe(San, x17, Rest);
type U16 = Exclude<U17, { preAuthorize: () => { k17: 1 } }>;
declare const x16: U16;
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const c16 = HTPipe(San, x16, Rest);
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(c16);
// cap reached through a pipe-result argument (a union of 32 results)
// main: compiles
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
const capThenPipe = HTPipe(ok16, u5);
// main: an error too (TS2345)
// @ts-expect-error - argument 2's type is a union of fragments (as from flag ? a : b); hipthrusts doesn't compose union-typed fragments: make the stages conditional instead (one fragment whose stages branch inside), or choose between two whole pipes, flag ? HTPipe(…, a) : HTPipe(…, b)
toExpressHandler(capThenPipe);

describe('union-cap', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
