// A later extractInputs gets the request with the earlier one's result
// spread over it, so a key the earlier one returns in only some results
// is otherwise the request's own: a reader that takes it only through an
// index signature is compared without the undefined that tsc gives the
// other members (`tenant?: undefined`), as a sanitizer is. (It was refused:
// "extractInputs reads canonical.tenant as a union, but the extractInputs
// before it returns it as undefined".)
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import type { FoldErr } from '../../src/pipe-state.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
type CallMsg<Ts extends readonly unknown[]> =
  FoldErr<Ts> extends { hipthrusts_error: infer M } ? M : 'ok';

declare const flag: boolean;
const First = {
  extractInputs: (c: { query: { a?: string } }) =>
    flag ? { tenant: c.query.a ?? 't' } : { region: 'r' },
};
const Tail = {
  sanitizeInputs: (u: unknown) => ({ u }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({}),
  redactResponse: (u: {}) => u,
};

describe('a chained extractInputs that reads through an index signature', () => {
  it('is accepted (unknown values)', () => {
    const p = HTPipe(
      First,
      {
        extractInputs: (c: { [k: string]: unknown }) => ({
          keys: Object.keys(c).length,
        }),
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
  });
  it('is accepted (values the results fit)', () => {
    const p = HTPipe(
      First,
      {
        extractInputs: (c: Record<string, string | object>) => ({
          keys: Object.keys(c).length,
        }),
      },
      Tail
    );
    expectTypeOf<Msg<typeof p>>().toEqualTypeOf<'ok'>();
  });
  it('is refused when a result does not fit the values', () => {
    // (region's value fits, so the sentence names tenant)
    const args = [
      {
        extractInputs: (c: { query: { a?: string } }) =>
          flag ? { tenant: c.query.a ?? 't' } : { region: { code: 'r' } },
      },
      {
        extractInputs: (c: Record<string, number | object>) => ({
          keys: Object.keys(c).length,
        }),
      },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: extractInputs reads canonical.tenant as a union, but the extractInputs before it returns it as string'>();
  });
  it('a declared key only some results have is still refused', () => {
    const args = [
      First,
      { extractInputs: (c: { tenant: string }) => ({ t: c.tenant }) },
      Tail,
    ] as const;
    // @ts-expect-error - rejected at the HTPipe call
    HTPipe(...args);
    expectTypeOf<
      CallMsg<typeof args>
    >().toEqualTypeOf<'hipthrusts: extractInputs reads canonical.tenant, but the extractInputs before it may return a result without it; declare it optional in its canonical parameter (tenant?: …) and handle the missing case'>();
  });
});
