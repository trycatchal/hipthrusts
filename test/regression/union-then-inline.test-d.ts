// A union-typed fragment followed by an inline stage.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
declare const flag: boolean;
const San = { sanitizeInputs: () => ({}) };
const a = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'a' }, x: 1 }),
});
const b = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'b' }, y: 'z' }),
});
const c = HTPipe(San, { preAuthorize: () => ({ principal: { id: 'c' } }) });
const d = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'c' } }),
  finalAuthorize: () => ({ z: 1 }),
});
HTPipeWithInfer(flag ? a : c, { finalAuthorize: (ctx) => !!ctx.principal.id });
const ab = flag ? a : b;

describe('union-then-inline', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
