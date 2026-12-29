// The first sanitizer gets the adapter's canonical inputs with
// extractInputs' result spread over them, so a key every member of that
// result has is the result's value, whatever the request held. The types
// compared only the keys some members lack, so a sanitizer reading a
// string the extractor returns as boolean compiled, and `?force=false`
// passed the truthy 'false' on as `force: boolean`. A key the result
// doesn't have is the request's, which the types don't model: it stays
// unchecked.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

const Rest = {
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: 1 }),
  redactResponse: (u: { ok: number }) => u,
};
const Force = {
  extractInputs: (raw: { query: { force?: string } }) => ({
    force: raw.query.force ?? 'false',
  }),
};

describe("a key extractInputs' result always has", () => {
  it('is checked against the type the sanitizer reads it as', () => {
    const P = HTPipe(
      Force,
      { sanitizeInputs: (u: { force: boolean }) => ({ force: u.force }) },
      Rest
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.force as boolean, but extractInputs returns it as string'>();
    // (main: compiles)
    // @ts-expect-error - sanitizeInputs reads unsafeInputs.force as boolean, but extractInputs returns it as string
    toExpressHandler(P);
  });
  it('is checked when read as optional, without the undefined', () => {
    const P = HTPipe(
      Force,
      { sanitizeInputs: (u: { force?: boolean }) => ({ force: !!u.force }) },
      Rest
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.force as boolean, but extractInputs returns it as string'>();
  });
  it('in one fragment, and nested', () => {
    const P = HTPipe(
      {
        extractInputs: (raw: { query: { page?: string } }) => ({
          q: { page: Number(raw.query.page) },
        }),
        sanitizeInputs: (u: { q: { page: string } }) => ({ page: u.q.page }),
      },
      Rest
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.q.page as string, but extractInputs returns it as number'>();
  });
  it('in a union result, on a key every member has', () => {
    const P = HTPipe(
      {
        extractInputs: (raw: { query: { a?: string } }) =>
          raw.query.a ? { mode: 1, a: raw.query.a } : { mode: 2 },
      },
      { sanitizeInputs: (u: { mode: string }) => ({ mode: u.mode }) },
      Rest
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.mode as string, but extractInputs returns it as number'>();
  });
  it('compiles when it fits', () => {
    toExpressHandler(
      HTPipe(
        Force,
        {
          sanitizeInputs: (u: { force: string }) => ({
            force: u.force === 'true',
          }),
        },
        Rest
      )
    );
    toExpressHandler(
      HTPipe(
        Force,
        { sanitizeInputs: (u: { force: unknown }) => ({ force: !!u.force }) },
        Rest
      )
    );
  });
});

describe("a key only some members of extractInputs' result have", () => {
  // (where it is set, it is the result's value; elsewhere the request's)
  const Some = {
    extractInputs: (raw: { query: { q?: string } }) =>
      raw.query.q ? { other: raw.query.q } : {},
  };
  it("is checked where it is set, against a sanitizer input's index signature too", () => {
    // (fuzz 4148: compiled, and u.other was a string read as an object)
    const P = HTPipe(
      Some,
      {
        sanitizeInputs: (u: Record<string, object>) => ({
          n: Object.keys(u).length,
        }),
      },
      Rest
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.other as an object, but extractInputs returns it as string'>();
    const Q = HTPipe(
      Some,
      { sanitizeInputs: (u: { other?: number }) => ({ n: u.other }) },
      Rest
    );
    expectTypeOf<
      Msg<typeof Q>
    >().toEqualTypeOf<'hipthrusts: sanitizeInputs reads unsafeInputs.other as number, but extractInputs returns it as string'>();
  });
  it('compiles when it fits', () => {
    toExpressHandler(
      HTPipe(
        Some,
        { sanitizeInputs: (u: { other?: string }) => ({ n: u.other }) },
        Rest
      )
    );
    toExpressHandler(
      HTPipe(
        Some,
        { sanitizeInputs: (u: Record<string, unknown>) => ({ n: u.other }) },
        Rest
      )
    );
  });
});

describe('a sanitizer input with a primitive member', () => {
  // (the sanitizer gets an object either way: the request's inputs with
  // the extractor's result spread over them, a falsy one as {})
  it('is checked by its object members', () => {
    // (fuzz smoke 367: compiled, and the sanitizer got the request's
    // inputs, without tenant, when the extractor returned '')
    const P = HTPipe(
      {
        extractInputs: (raw: { query: { t?: string } }) =>
          (raw.query.t ?? '') && { tenant: true },
      },
      {
        sanitizeInputs: (u: string | { tenant: boolean }) => ({
          id: typeof u === 'string' ? u : String(u.tenant),
        }),
      },
      Rest
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<"hipthrusts: sanitizeInputs reads unsafeInputs.tenant, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (tenant?: …) and handle the missing case">();
    toExpressHandler(
      HTPipe(
        {
          extractInputs: (raw: { query: { t?: string } }) =>
            (raw.query.t ?? '') && { tenant: true },
        },
        {
          sanitizeInputs: (u: string | { tenant?: boolean }) => ({
            id: typeof u === 'string' ? u : String(u.tenant),
          }),
        },
        Rest
      )
    );
  });
});

describe("a key extractInputs' result doesn't have", () => {
  it('stays unchecked (the request has it, or not)', () => {
    toExpressHandler(
      HTPipe(
        Force,
        {
          sanitizeInputs: (u: { params: { id: string } }) => ({
            id: u.params.id,
          }),
        },
        Rest
      )
    );
  });
  it("isn't read as set from a sanitizer input's index signature", () => {
    // (fuzz 031: refused as "may return a result without it", though the
    // sanitizer declares no such key)
    toExpressHandler(
      HTPipe(
        {
          extractInputs: (raw: { query: { a?: string } }) =>
            raw.query.a ? { flag_a: 1 } : {},
        },
        {
          sanitizeInputs: (u: Record<string, number>) => ({
            n: Object.keys(u).length,
          }),
        },
        Rest
      )
    );
  });
});
