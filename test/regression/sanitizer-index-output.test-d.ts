// A sanitizer whose output type has an index signature next to its keys
// (zod's z.looseObject / .passthrough(), or a hand-typed `{ body; [k:
// string]: unknown }`) provides its declared keys in ctx.inputs. Before,
// ctx.inputs lost every key of such an output (it read as {}), so a reader
// of a declared key got "no stage … provides it". A key only the index
// signature covers still isn't provided.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  FinalAuthorize,
  HTPipe,
  HTPipeWithInfer,
  PreAuthorize,
  SanitizeInputs,
  finishPipe,
} from '../../src/index.js';
import { htZodFactory } from '../../src/zod.js';
import { toExpressHandler } from '../../src/express.js';
const { SanitizeInputsWithZod } = htZodFactory();
const Ok = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const ReqId = {
  extractAmbient: (raw: { req: { id?: string } }) => ({
    reqId: String(raw.req.id),
  }),
};
const Loose = z.looseObject({ body: z.object({ title: z.string() }) });
const Pass = z.object({ body: z.object({ title: z.string() }) }).passthrough();
const HandTyped = SanitizeInputs(
  (u: {
    body: unknown;
  }): { body: { title: string }; [k: string]: unknown } => ({
    body: { title: String(u.body) },
  })
);

// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Loose), PreAuthorize((c: { inputs: { body: { title: string } } }) => c.inputs.body.title !== ''), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipeWithInfer(ReqId, SanitizeInputsWithZod(Loose), { preAuthorize: (c) => c.inputs.body.title !== '' }, FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, HandTyped, PreAuthorize((c: { inputs: { body: { title: string } } }) => c.inputs.body.title !== ''), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputs((u: { body: unknown }) => ({ body: { title: String(u.body) } }) as { body: { title: string } } & Record<string, string | object>), PreAuthorize((c: { inputs: { body: { title: string } } }) => c.inputs.body.title !== ''), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Pass), PreAuthorize((c: { inputs: { body: { title: string } } }) => c.inputs.body.title !== ''), FinalAuthorize(() => true), Ok));
// the reader typed with the schema's own type (its index signature nested
// under inputs, which is a key's type like any other)
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Loose), PreAuthorize((c: { inputs: z.infer<typeof Loose> }) => c.inputs.body.title !== ''), FinalAuthorize(() => true), Ok));
// a finishPipe trailing stage
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(finishPipe(HTPipe(ReqId, SanitizeInputsWithZod(Loose), PreAuthorize(() => true)), { finalAuthorize: (c: { inputs: { body: { title: string } } }) => c.inputs.body.title !== '', ...Ok }));
// a chained sanitizer after it
// main: compiles
// prettier-ignore
toExpressHandler(HTPipe(ReqId, HandTyped, SanitizeInputs((u: { body: { title: string } }) => ({ title: u.body.title })), PreAuthorize((c: { inputs: { title: string } }) => c.inputs.title !== ''), FinalAuthorize(() => true), Ok));

// still an error: a key only the index signature covers
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.draft, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, SanitizeInputsWithZod(Loose), PreAuthorize((c: { inputs: { body: { title: string }; draft: boolean } }) => !c.inputs.draft), FinalAuthorize(() => true), Ok));
// main: compiles
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.draft, but no stage that runs before preAuthorize provides it
toExpressHandler(HTPipe(ReqId, HandTyped, PreAuthorize((c: { inputs: { body: { title: string }; draft?: boolean } }) => !c.inputs.draft), FinalAuthorize(() => true), Ok));

describe('sanitizer-index-output', () => {
  it('keeps the declared keys', () => {
    expectTypeOf(
      HTPipe(ReqId, SanitizeInputsWithZod(Loose)).sanitizeInputs
    ).toBeFunction();
  });
});
