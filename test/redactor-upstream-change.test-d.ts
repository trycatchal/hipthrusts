// A redactor typed in an earlier pipe gives HipResponseBody `unknown` once
// any stage that runs before it and can feed it (sanitizeInputs,
// extractAmbient, extractInputs, preAuthorize, loadResources,
// finalAuthorize, execute) is replaced, added or left out in a later
// composition: its declared return type was worked out from the earlier
// pipe's context, and an inferred execute or redactor that passes context
// through (`c => c.user`, a rest-spread) sends whatever the new stages give
// it. A redactor written in that same later call (the old one left out) is
// typed against the new pipe, so the type is precise again; a schema
// redactor (RedactResponseWithZod) keeps its schema's output type.
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  stagesAfter,
} from '../src/index.js';
import type { HipResponseBody } from '../src/index.js';
import { defineExpressHandler } from '../src/express.js';
import { defineTrpcProcedure } from '../src/trpc.js';
import { htZodFactory } from '../src/zod.js';

const { RedactResponseWithZod } = htZodFactory();

type User = { id: string; email: string; passwordHash: string };
declare const fullUser: User;
type Safe = { id: string; email: string };

const Me = HTPipeWithInfer(HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }), {
  preAuthorize: () => ({ user: { id: 'u', email: 'e' } }),
  finalAuthorize: () => true,
  execute: (c) => c.user,
  redactResponse: (u) => {
    const { ...safe } = u;
    return safe;
  },
});

describe('a redactor typed in an earlier pipe', () => {
  it('is precise in the pipe it was typed in', () => {
    expectTypeOf<HipResponseBody<typeof Me>>().toEqualTypeOf<Safe>();
  });

  it('gives unknown once an earlier stage is replaced', () => {
    const { preAuthorize: _p, ...rest } = Me;
    const b = HTPipeWithInfer(rest, {
      preAuthorize: () => ({ user: fullUser }),
    });
    const d = defineExpressHandler({
      ...rest,
      preAuthorize: () => ({ user: fullUser }),
    });
    const t = defineTrpcProcedure({
      ...rest,
      preAuthorize: () => ({ user: fullUser }),
    });
    const prepended = HTPipe(
      { preAuthorize: () => ({ user: fullUser }) },
      rest
    );
    const assigned = Object.assign({}, Me, {
      preAuthorize: () => ({ user: fullUser }),
    });
    expectTypeOf<HipResponseBody<typeof b>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof prepended>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof assigned>>().toEqualTypeOf<unknown>();
  });

  it('gives unknown once an earlier stage is added', () => {
    const a = HTPipeWithInfer(Me, {
      loadResources: () => ({ user: fullUser }),
    });
    const h = HTPipe(Me, { loadResources: () => ({ user: fullUser }) });
    const f = finishPipe(Me, { loadResources: () => ({ user: fullUser }) });
    const s = HTPipe(
      Me,
      stagesAfter(Me, { loadResources: () => ({ user: fullUser }) })
    );
    const prepended = HTPipe({ loadResources: () => ({ user: fullUser }) }, Me);
    const d = defineExpressHandler({
      ...Me,
      loadResources: () => ({ user: fullUser }),
    });
    expectTypeOf<HipResponseBody<typeof a>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof h>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof f>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof s>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof prepended>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<unknown>();
  });

  it('stays unknown with a redactor chained after the stale one', () => {
    const a = HTPipeWithInfer(Me, {
      loadResources: () => ({ user: fullUser }),
      redactResponse: (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponseBody<typeof a>>().toEqualTypeOf<unknown>();
  });

  it('stays unknown through a later composition', () => {
    const a = HTPipeWithInfer(Me, {
      loadResources: () => ({ user: fullUser }),
    });
    const again = defineExpressHandler({ ...a, etag: () => 'v1' });
    const piped = HTPipe(a, { responseMeta: { status: 200 } });
    expectTypeOf<HipResponseBody<typeof again>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof piped>>().toEqualTypeOf<unknown>();
    // (a redactor already kept across a replaced execute, then another
    // stage changed with the execute kept)
    const { execute: _e, ...noExec } = Me;
    const Reset = HTPipeWithInfer(noExec, { execute: () => fullUser });
    const { finalAuthorize: _f, ...r2 } = Reset;
    const later = defineExpressHandler({ ...r2, finalAuthorize: () => true });
    expectTypeOf<HipResponseBody<typeof later>>().toEqualTypeOf<unknown>();
  });

  it('is precise with an allowlist redactor written in the same call', () => {
    const { preAuthorize: _p, redactResponse: _r, ...rest } = Me;
    const b = HTPipeWithInfer(rest, {
      preAuthorize: () => ({ user: fullUser }),
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    const d = defineExpressHandler({
      ...rest,
      preAuthorize: () => ({ user: fullUser }),
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    const t = defineTrpcProcedure({
      ...rest,
      preAuthorize: () => ({ user: fullUser }),
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    expectTypeOf<HipResponseBody<typeof b>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<Safe>();
    // and for an added stage: the pipe built without the old redactor
    const { redactResponse: _r2, ...noRed } = Me;
    const a = HTPipeWithInfer(noRed, {
      loadResources: () => ({ user: fullUser }),
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    const f = finishPipe(noRed, {
      loadResources: () => ({ user: fullUser }),
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    expectTypeOf<HipResponseBody<typeof a>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof f>>().toEqualTypeOf<Safe>();
  });

  it("keeps a schema redactor's output type (it strips unknown keys)", () => {
    const Z = HTPipe(
      HTPipeWithInfer(HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }), {
        preAuthorize: () => ({ user: { id: 'u', email: 'e' } }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
      }),
      RedactResponseWithZod(z.object({ id: z.string(), email: z.string() }))
    );
    const a = HTPipeWithInfer(Z, { loadResources: () => ({ user: fullUser }) });
    const { preAuthorize: _p, ...rest } = Z;
    const b = HTPipeWithInfer(rest, {
      preAuthorize: () => ({ user: fullUser }),
    });
    const prepended = HTPipe({ loadResources: () => ({ user: fullUser }) }, Z);
    expectTypeOf<HipResponseBody<typeof a>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof b>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof prepended>>().toEqualTypeOf<Safe>();
  });

  it('is unknown for a redactor that reads its context, even with unknown input', () => {
    const Ctx = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => ({ user: { id: 'u', email: 'e' } }),
        finalAuthorize: () => true,
        execute: () => null,
        redactResponse: (_u: unknown, c) => c.user,
      }
    );
    expectTypeOf<HipResponseBody<typeof Ctx>>().toEqualTypeOf<Safe>();
    const a = HTPipeWithInfer(Ctx, {
      loadResources: () => ({ user: fullUser }),
    });
    expectTypeOf<HipResponseBody<typeof a>>().toEqualTypeOf<unknown>();
  });

  it('is precise when only responseMeta or etag is added', () => {
    const m = HTPipe(Me, { responseMeta: { status: 201 } });
    const e = HTPipeWithInfer(Me, { etag: () => 'v1' });
    expectTypeOf<HipResponseBody<typeof m>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof e>>().toEqualTypeOf<Safe>();
  });
});
