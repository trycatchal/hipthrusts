import { describe, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

// A composed stage whose input is a union with no key every member has
// ({} doesn't fit it) takes its context as a required parameter: an
// optional one's `| undefined` made the result fit neither way the type
// an adapter gives an unannotated stage, so the adapter refused it with
// "sanitizeInputs's parameter has no type annotation", though it was
// annotated (fuzz 5372, 4336, 3007).
declare const pick: boolean;
const Rest = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('a composed stage reading a union with no common key', () => {
  it('compiles in an adapter (sanitizeInputs)', () => {
    toExpressHandler(
      HTPipeWithInfer(
        { preAuthorize: () => true },
        {
          extractInputs: (raw: { query: { t?: string } }) =>
            pick ? { tenant: true } : { other: raw.query.t ?? '' },
          sanitizeInputs: (u: { tenant: boolean } | { other: string }) => ({
            id: 'tenant' in u ? 'a' : u.other,
          }),
        },
        Rest
      )
    );
  });
  it('compiles in an adapter (extractAmbient)', () => {
    toExpressHandler(
      HTPipe(
        {
          sanitizeInputs: () => ({ id: 'a' }),
          preAuthorize: () => true,
          extractAmbient: (
            raw: { req: { s: string } } | { other: string }
          ) => ({
            seen: 'other' in raw ? raw.other : raw.req.s,
          }),
        },
        Rest
      )
    );
  });
});
