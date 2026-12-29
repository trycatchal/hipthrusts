// A sanitizer whose output is typed with an index signature (the query
// passed through as a Record, a zod z.record or .passthrough()) provides
// a key only that signature covers to a stage that reads it optional with
// a type its values fit, as an extractAmbient typed so provides one in
// ctx.ambient. ctx.inputs dropped the index signature, so the reader got
// "no stage that runs before finalAuthorize provides it". A reader that
// declares the key required, or with a type the values don't fit, is
// still refused, with the index-signature sentences.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer, stagesAfter } from '../../src/index.js';
import type { HipAdapterGate } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

const Query = {
  sanitizeInputs: (u: { query: Record<string, string> }) => u.query,
};
const Pre = { preAuthorize: () => true };
const Tail = {
  execute: () => ({ ok: 1 }),
  redactResponse: (u: { ok: number }) => u,
};

describe("a key only a sanitizer output's index signature covers", () => {
  it('is provided to a reader that declares it optional', () => {
    // (main: compiles; the previous round: an error)
    toExpressHandler(
      HTPipe(
        Query,
        Pre,
        {
          finalAuthorize: (c: { inputs: { page?: string } }) =>
            c.inputs.page !== '0',
        },
        Tail
      )
    );
    toExpressHandler(
      HTPipe(
        {
          sanitizeInputs: (u: { query: Record<string, string | undefined> }) =>
            u.query,
        },
        Pre,
        {
          finalAuthorize: (c: { inputs: { page?: string } }) =>
            c.inputs.page !== '0',
        },
        Tail
      )
    );
    // next to declared keys
    toExpressHandler(
      HTPipe(
        {
          sanitizeInputs: (u: {
            query: Record<string, string>;
          }): { id: string } & Record<string, string> => ({
            ...u.query,
            id: '1',
          }),
        },
        Pre,
        {
          finalAuthorize: (c: { inputs: { id: string; page?: string } }) =>
            c.inputs.page !== c.inputs.id,
        },
        Tail
      )
    );
  });
  it('is refused to a reader that declares it required', () => {
    const P = HTPipe(
      Query,
      Pre,
      {
        finalAuthorize: (c: { inputs: { page: string } }) =>
          c.inputs.page !== '0',
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.inputs.page, but the stages before finalAuthorize provide ctx.inputs as a type with an index signature, which may not have it; declare page in sanitizeInputs's result type">();
  });
  it("is refused to a reader of a type the signature's values don't fit", () => {
    const P = HTPipe(
      Query,
      Pre,
      {
        finalAuthorize: (c: { inputs: { page?: number } }) =>
          c.inputs.page !== 0,
      },
      Tail
    );
    expectTypeOf<
      Msg<typeof P>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.inputs.page as number, but the stages before finalAuthorize provide ctx.inputs with an index signature, so page may be there as string; declare page in sanitizeInputs's result type">();
  });
  it('is not read as present by an inline stage', () => {
    // (TypeScript types record[key] as present, but the sanitizer may not
    // have returned it: an inline stage sees the declared keys only, as
    // 1.4.0's finishPipe did)
    const Front = HTPipe(Query, Pre);
    HTPipeWithInfer(Front, {
      // @ts-expect-error - Property 'page' does not exist on type '{}'
      finalAuthorize: (c) => c.inputs.page.length > 0,
    });
    stagesAfter(Front, {
      // @ts-expect-error - Property 'page' does not exist on type '{}'
      finalAuthorize: (c) => c.inputs.page.length > 0,
    });
    HTPipeWithInfer(Front, {
      finalAuthorize: (c) => {
        expectTypeOf(c.inputs).toEqualTypeOf<{}>();
        return true;
      },
    });
  });
});
