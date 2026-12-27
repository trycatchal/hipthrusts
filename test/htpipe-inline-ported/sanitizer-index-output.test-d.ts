// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  FinalAuthorize,
  HTPipe,
  PreAuthorize,
  SanitizeInputs,
  finishPipe,
  HTPipeWithInfer,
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
// htpipe-rejects: inline
toExpressHandler(HTPipeWithInfer(ReqId, SanitizeInputsWithZod(Loose), { preAuthorize: (c) => c.inputs.body.title !== '' }, FinalAuthorize(() => true), Ok));
describe('sanitizer-index-output', () => {
  it('keeps the declared keys', () => {});
});
