// A stage's result typed with an index signature (`Record<string,
// string>`), read for a key by the stage it is passed to (a redactor
// reading execute's result, a chained sanitizer or redactor, a nested key
// of the context): the type doesn't say the key is there, so the read is
// rejected, with a sentence that says so and what to declare.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import {
  FinalAuthorize,
  HTPipe,
  PreAuthorize,
  SanitizeInputs,
  finishPipe,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare function v<T>(): T;
const San = SanitizeInputs((u: { params: { id: string } }) => ({
  id: String(u.params.id),
}));
const Auth = HTPipe(
  San,
  PreAuthorize(() => true),
  FinalAuthorize(() => true)
);

// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.out, but execute returns a type with an index signature, which may not have it; declare out in execute's result
toExpressHandler(HTPipe(Auth, { execute: () => v<Record<string, string>>(), redactResponse: (u: { out: string }) => u }));
// main: an error too (TS2322)
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.out, but execute returns a type with an index signature, which may not have it; declare out in execute's result
toExpressHandler(finishPipe(Auth, { execute: () => v<Record<string, string>>(), redactResponse: (u: { out: string }) => u }));
// a template-literal index
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.out, but execute returns a type with an index signature, which may not have it; declare out in execute's result
toExpressHandler(HTPipe(Auth, { execute: () => v<Record<`o${string}`, string>>(), redactResponse: (u: { out: string }) => u }));
// main: compiles
// prettier-ignore
// @ts-expect-error - sanitizeInputs reads unsafeInputs.page, but the sanitizeInputs before it returns a type with an index signature, which may not have it; declare page in its result
toExpressHandler(HTPipe(SanitizeInputs((u: { query: Record<string, string> }) => u.query), SanitizeInputs((q: { page: string }) => ({ page: Number(q.page) })), PreAuthorize(() => true), FinalAuthorize(() => true), { execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u }));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.out, but the redactResponse before it returns a type with an index signature, which may not have it; declare out in its result
toExpressHandler(HTPipe(Auth, { execute: () => ({ out: 'x' }), redactResponse: (u: { out: string }) => v<Record<string, string>>() }, { redactResponse: (u: { out: string }) => u }));
// main: compiles
// prettier-ignore
// @ts-expect-error - redactResponse reads unsafe.out, but the redactResponse before it returns a type with an index signature, which may not have it; declare out in its result
toExpressHandler(HTPipe({ sanitizeInputs: () => ({}) }, PreAuthorize(() => true), FinalAuthorize(() => true), { execute: () => ({ out: 'x' }), redactResponse: (u: { out: string }) => v<Record<string, string>>() }, { redactResponse: (u: { out: string }) => u }));
// a nested index signature in the context, read for a key
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - preAuthorize reads ctx.inputs.tags.kind, but the stages before preAuthorize provide ctx.inputs.tags as a type with an index signature, which may not have it; declare kind in the type that provides ctx.inputs.tags
toExpressHandler(HTPipe({ sanitizeInputs: (u: { query: Record<string, string> }) => ({ tags: u.query }) }, PreAuthorize((c: { inputs: { tags: { kind: string } } }) => c.inputs.tags.kind !== 'x'), FinalAuthorize(() => true), { execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u }));

// compiles: the key declared in the result, or the index signature read
// as one
// prettier-ignore
toExpressHandler(HTPipe(Auth, { execute: () => v<{ out: string } & Record<string, string>>(), redactResponse: (u: { out: string }) => u }));
// prettier-ignore
toExpressHandler(HTPipe(Auth, { execute: () => v<Record<string, string>>(), redactResponse: (u: Record<string, string>) => ({ out: u.out ?? '' }) }));
// prettier-ignore
toExpressHandler(HTPipe(SanitizeInputs((u: { query: { page: string } }) => u.query), SanitizeInputs((q: { page: string }) => ({ page: Number(q.page) })), PreAuthorize(() => true), FinalAuthorize(() => true), { execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u }));

describe('index-signature-results-read', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(Auth).not.toBeAny();
  });
});
