// HipResponse<P>: what a handler sends on success, the type its
// redactResponse returns (the JSON body before serialization). The
// tRPC adapter's procedure resolves to it, so a tRPC client infers it, and
// the Next.js adapter's NextResponse carries it. A redactor kept across a
// replaced or added execute reports the keys the new result has beyond the
// earlier one's as optional: an omit-style redactor sends them (see
// test/replace-stage-runtime.test.ts). An async redactor sends nothing (the
// lifecycle fails a sync stage's Promise with a 500: test/trpc.test.ts), so
// its response is never.
import { describe, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  initTRPC,
  type inferProcedureOutput,
  type inferRouterOutputs,
} from '@trpc/server';
import type { NextResponse } from 'next/server.js';
import {
  finishPipe,
  HTPipe,
  HTPipeWithInfer,
  RedactResponseSwitch,
  stagesAfter,
} from '../src/index.js';
import type { HipResponse } from '../src/index.js';
import type { HipResponse as FromTypes } from '../src/types.js';
import { defineExpressHandler } from '../src/express.js';
import { defineFastifyHandler } from '../src/fastify.js';
import { defineHonoHandler } from '../src/hono.js';
import {
  defineNextHandler,
  makeNextHandlerFactory,
  toNextHandler,
} from '../src/next.js';
import { defineTrpcProcedure, toTrpcProcedure } from '../src/trpc.js';
import { htZodFactory } from '../src/zod.js';

const { RedactResponseWithZod } = htZodFactory();

type Row = { id: string; name: string; passwordHash: string };
declare const row: Row;
declare const found: boolean;
declare const reset: boolean;
declare const maybe: (u: Row) => { id: string } | Promise<{ id: string }>;

const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u' } }) }
);

const Pick = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => ({ id: u.id, name: u.name }),
});
const OmitP = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => {
    const { passwordHash: _p, ...safe } = u;
    return safe;
  },
});

describe('HipResponse', () => {
  it('is the redactor output of an HTPipeWithInfer pipe', () => {
    expectTypeOf<HipResponse<typeof Pick>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
    expectTypeOf<HipResponse<typeof OmitP>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
    // @ts-expect-error - the redactor removed passwordHash
    expectTypeOf<HipResponse<typeof OmitP>>().toEqualTypeOf<Row>();
    const sent: HipResponse<typeof Pick> = { id: 'u', name: 'n' };
    void sent;
    const withHash = { id: 'u', name: 'n', passwordHash: 'h' } as const;
    // @ts-expect-error - passwordHash is not part of the response
    expectTypeOf(withHash).toEqualTypeOf<HipResponse<typeof Pick>>();
  });

  it('is exported from hipthrusts/types as well', () => {
    expectTypeOf<FromTypes<typeof Pick>>().toEqualTypeOf<
      HipResponse<typeof Pick>
    >();
  });

  it('is the redactor output of an HTPipe of annotated fragments', () => {
    const P = HTPipe(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: (u: Row) => ({ id: u.id }),
    });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{ id: string }>();
    // @ts-expect-error - not the execute result
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<Row>();
  });

  it('is the last redactor output of chained redactors', () => {
    const P = HTPipeWithInfer(Pick, { redactResponse: (u) => ({ n: u.name }) });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{ n: string }>();
  });

  it('reads stagesAfter and finishPipe results', () => {
    const viaStagesAfter = HTPipe(
      Base,
      stagesAfter(Base, {
        finalAuthorize: (c) => c.user.id === 'u',
        execute: (c) => ({ id: c.inputs.id, secret: 's' }),
        redactResponse: (u) => ({ id: u.id }),
      })
    );
    expectTypeOf<HipResponse<typeof viaStagesAfter>>().toEqualTypeOf<{
      id: string;
    }>();
    const viaFinish = finishPipe(Base, {
      finalAuthorize: () => true,
      execute: () => ({ id: 'x', secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponse<typeof viaFinish>>().toEqualTypeOf<{
      id: string;
    }>();
    // @ts-expect-error - secret was not sent
    expectTypeOf<HipResponse<typeof viaFinish>>().toHaveProperty('secret');
  });

  it('reads every define function result', () => {
    const stages = {
      sanitizeInputs: (i: unknown) => ({ id: String(i) }),
      preAuthorize: () => true,
      finalAuthorize: () => true,
    };
    const e = defineExpressHandler({
      ...stages,
      execute: (c) => ({ id: c.inputs.id, secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    const f = defineFastifyHandler({
      ...stages,
      execute: (c) => ({ id: c.inputs.id, secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    const h = defineHonoHandler({
      ...stages,
      execute: (c) => ({ id: c.inputs.id, secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    const n = defineNextHandler({
      ...stages,
      execute: (c) => ({ id: c.inputs.id, secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    const t = defineTrpcProcedure({
      ...stages,
      execute: (c) => ({ id: c.inputs.id, secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponse<typeof e>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponse<typeof f>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponse<typeof h>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponse<typeof n>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponse<typeof t>>().toEqualTypeOf<{ id: string }>();
    // @ts-expect-error - secret was not sent
    expectTypeOf<HipResponse<typeof e>>().toEqualTypeOf<{
      id: string;
      secret: string;
    }>();
  });

  it('is never for an async redactor (a sync stage: always a 500)', () => {
    const P = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: async () => row,
      redactResponse: async (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponse<typeof P>>().toBeNever();
    // @ts-expect-error - not the awaited body: nothing is sent
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{ id: string }>();
    // a redactor that may return a Promise sends only its other results

    const Q = HTPipe(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: maybe,
    });
    expectTypeOf<HipResponse<typeof Q>>().toEqualTypeOf<{ id: string }>();
  });

  it('keeps a union result a union', () => {
    const P = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () =>
        found ? { kind: 'row' as const, row } : { kind: 'none' as const },
      redactResponse: (u) =>
        u.kind === 'row' ? { kind: u.kind, id: u.row.id } : { kind: u.kind },
    });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<
      { kind: 'row'; id: string } | { kind: 'none'; id?: undefined }
    >();
    const sw = HTPipe(
      Base,
      {
        finalAuthorize: () => ({ admin: true }),
        execute: () => ({ n: 1 }),
      },
      RedactResponseSwitch('admin', {
        true: { redactResponse: (u: { n: number }) => ({ a: u.n }) },
        false: { redactResponse: (u: { n: number }) => ({ b: String(u.n) }) },
      })
    );
    expectTypeOf<HipResponse<typeof sw>>().toEqualTypeOf<
      { a: number } | { b: string }
    >();
  });

  it("is a RedactResponseWithZod schema's output", () => {
    const Out = z.object({ id: z.string() });
    const P = HTPipe(
      Base,
      { finalAuthorize: () => true, execute: () => row },
      RedactResponseWithZod(Out)
    );
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{ id: string }>();
    // @ts-expect-error - the schema drops passwordHash
    expectTypeOf<HipResponse<typeof P>>().toHaveProperty('passwordHash');
  });

  it('is the 200 body only: not a 304, not responseMeta', () => {
    const P = HTPipeWithInfer(Pick, {
      etag: () => 'v1',
      responseMeta: (c) => ({ status: 200, headers: { 'X-Id': c.inputs.id } }),
    });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it('is never for an object without a redactResponse', () => {
    expectTypeOf<HipResponse<typeof Base>>().toBeNever();
    expectTypeOf<HipResponse<{ execute: () => 1 }>>().toBeNever();
  });

  it('is the union of a union of pipes', () => {
    const viaNum = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (n) => ({ n }),
    });
    expectTypeOf<HipResponse<typeof Pick | typeof viaNum>>().toEqualTypeOf<
      { id: string; name: string } | { n: number }
    >();
  });
});

describe('HipResponse after a kept redactor', () => {
  const wider = () => ({ ...row, resetToken: 't', touch: () => 1 });

  it('reports the keys a replaced execute adds as optional', () => {
    const { execute: _e, ...rest } = OmitP;
    const Reset = HTPipeWithInfer(rest, { execute: wider });
    // (touch is a function: JSON drops it)
    expectTypeOf<HipResponse<typeof Reset>>().toEqualTypeOf<{
      id: string;
      name: string;
      resetToken?: string;
    }>();
    // @ts-expect-error - resetToken may be sent: the type says so
    expectTypeOf<HipResponse<typeof Reset>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
    // the allowlist redactor sees only what it declares; the leak shows
    // up on the response type where the developer reads it
    const r = {} as HipResponse<typeof Reset>;
    expectTypeOf(r.resetToken).toEqualTypeOf<string | undefined>();
  });

  it('reports them for an allowlist redactor too (tsc cannot tell)', () => {
    const { execute: _e, ...rest } = Pick;
    const Reset = HTPipeWithInfer(rest, { execute: wider });
    expectTypeOf<HipResponse<typeof Reset>>().toEqualTypeOf<{
      id: string;
      name: string;
      resetToken?: string;
    }>();
  });

  it('reports them for an execute added after the pipe, on every path', () => {
    const Added = HTPipeWithInfer(OmitP, { execute: wider });
    const ByHTPipe = HTPipe(OmitP, { execute: wider });
    const ByFinish = finishPipe(OmitP, { execute: wider });
    const ByAfter = HTPipe(OmitP, stagesAfter(OmitP, { execute: wider }));
    const { execute: _e, ...rest } = OmitP;
    const ByDefine = defineExpressHandler({ ...rest, execute: wider });
    type Leaky = { id: string; name: string; resetToken?: string };
    expectTypeOf<HipResponse<typeof Added>>().toEqualTypeOf<Leaky>();
    expectTypeOf<HipResponse<typeof ByHTPipe>>().toEqualTypeOf<Leaky>();
    expectTypeOf<HipResponse<typeof ByFinish>>().toEqualTypeOf<Leaky>();
    expectTypeOf<HipResponse<typeof ByAfter>>().toEqualTypeOf<Leaky>();
    expectTypeOf<HipResponse<typeof ByDefine>>().toEqualTypeOf<Leaky>();
  });

  it('reports the keys a member of a union result adds', () => {
    const { execute: _e, ...rest } = OmitP;
    const P = HTPipeWithInfer(rest, {
      execute: () => (reset ? { ...row, resetToken: 't' } : row),
    });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{
      id: string;
      name: string;
      resetToken?: string;
    }>();
  });

  it('reports nothing when the new result adds no key', () => {
    const { execute: _e, ...rest } = OmitP;
    const Same = HTPipeWithInfer(rest, { execute: () => row });
    expectTypeOf<HipResponse<typeof Same>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it('reports nothing for a redactor annotated narrower than the result', () => {
    const Annotated = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: (u: { id: string; name: string }) => ({ ...u }),
    });
    const { execute: _e, ...rest } = Annotated;
    const P = HTPipeWithInfer(rest, { execute: wider });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it('reports nothing for a zod redactor', () => {
    const Z = HTPipe(
      Base,
      { finalAuthorize: () => true, execute: () => row },
      RedactResponseWithZod(z.object({ id: z.string() }))
    );
    const { execute: _e, ...rest } = Z;
    const P = HTPipeWithInfer(rest, { execute: wider });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{ id: string }>();
  });

  it('reports nothing once a later redactor takes another type', () => {
    const { execute: _e, ...rest } = OmitP;
    // an allowlist written after the new execute, annotated
    const Annotated = HTPipeWithInfer(rest, {
      execute: wider,
      redactResponse: (u: { id: string }) => ({ id: u.id }),
    });
    expectTypeOf<HipResponse<typeof Annotated>>().toEqualTypeOf<{
      id: string;
    }>();
    // or a schema's
    const Schema = HTPipe(
      HTPipeWithInfer(rest, { execute: wider }),
      RedactResponseWithZod(z.object({ id: z.string() }))
    );
    expectTypeOf<HipResponse<typeof Schema>>().toEqualTypeOf<{
      id: string;
    }>();
    // one inferred from the kept redactor's output still may pass them on
    const Inferred = HTPipeWithInfer(rest, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponse<typeof Inferred>>().toEqualTypeOf<{
      id: string;
      resetToken?: string;
    }>();
  });

  it('reports nothing once the kept redactor is replaced too', () => {
    const { execute: _e, redactResponse: _r, ...rest } = OmitP;
    const P = HTPipeWithInfer(rest, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id, resetToken: u.resetToken }),
    });
    expectTypeOf<HipResponse<typeof P>>().toEqualTypeOf<{
      id: string;
      resetToken: string;
    }>();
  });

  it('the tRPC output reports them too', () => {
    const { execute: _e, ...rest } = OmitP;
    const t = initTRPC.create();
    const proc = t.procedure.query(
      toTrpcProcedure(HTPipeWithInfer(rest, { execute: wider }))
    );
    expectTypeOf<inferProcedureOutput<typeof proc>>().toEqualTypeOf<{
      id: string;
      name: string;
      resetToken?: string;
    }>();
  });
});

describe('toTrpcProcedure output', () => {
  const t = initTRPC.context<{ user?: { id: string } }>().create();
  const Get = HTPipeWithInfer({
    extractAmbient: (raw: { ctx: { user?: { id: string } } }) => ({
      user: raw.ctx.user,
    }),
    sanitizeInputs: (i: { id: string }) => i,
    preAuthorize: (c) => !!c.ambient.user,
    finalAuthorize: () => true,
    execute: (c) => ({ id: c.inputs.id, secret: 's' }),
    redactResponse: (r) => ({ id: r.id }),
  });
  const Make = defineTrpcProcedure({
    sanitizeInputs: (i: unknown) => ({ name: String(i) }),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: async (c) => ({ name: c.inputs.name, n: 1 }),
    redactResponse: (r) => ({ n: r.n }),
  });
  const AsyncRedactor = defineTrpcProcedure({
    sanitizeInputs: (i: unknown) => ({ name: String(i) }),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: (c) => ({ n: c.inputs.name.length }),
    redactResponse: async (r) => ({ n: r.n }),
  });
  const router = t.router({
    get: t.procedure
      .input((v) => v as { id: string })
      .query(toTrpcProcedure(Get)),
    make: t.procedure.mutation(toTrpcProcedure(Make)),
    broken: t.procedure.query(toTrpcProcedure(AsyncRedactor)),
  });
  type Out = inferRouterOutputs<typeof router>;

  it('is the redactor output, as a tRPC client infers it', () => {
    expectTypeOf<Out['get']>().toEqualTypeOf<{ id: string }>();
    // (execute may be async; redactResponse is sync)
    expectTypeOf<Out['make']>().toEqualTypeOf<{ n: number }>();
    // an async redactor's procedure always fails
    expectTypeOf<Out['broken']>().toBeNever();
    // @ts-expect-error - secret is redacted
    expectTypeOf<Out['get']>().toHaveProperty('secret');
    // @ts-expect-error - not unknown any more
    expectTypeOf<Out['get']>().toBeUnknown();
  });

  it('resolves to the redactor output when called directly', () => {
    const run = toTrpcProcedure(Get);
    expectTypeOf(run({ ctx: {}, input: { id: '1' } })).resolves.toEqualTypeOf<{
      id: string;
    }>();
  });

  it("is checked against a tRPC output parser's type", () => {
    // (with Promise<unknown>, neither compiled)
    t.procedure
      .input((v) => v as { id: string })
      .output(z.object({ id: z.string() }))
      .query(toTrpcProcedure(Get));
    t.procedure
      .input((v) => v as { id: string })
      .output(z.object({ id: z.string(), secret: z.string() }))
      // @ts-expect-error - the procedure doesn't send secret
      .query(toTrpcProcedure(Get));
  });

  it('still refuses a pipe without its required stages', () => {
    const NoRedactor = HTPipeWithInfer({
      sanitizeInputs: (i: { id: string }) => i,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: (c) => ({ id: c.inputs.id }),
    });
    // @ts-expect-error - missing redactResponse
    toTrpcProcedure(NoRedactor);
    // @ts-expect-error - pass a pipe, not an object
    toTrpcProcedure({
      sanitizeInputs: (i: { id: string }) => i,
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => ({ id: 'x' }),
      redactResponse: (r: { id: string }) => r,
    });
  });
});

describe('toNextHandler response', () => {
  it('is a NextResponse typed with the success body', () => {
    const GET = toNextHandler(Pick);
    expectTypeOf<Awaited<ReturnType<typeof GET>>>().toEqualTypeOf<
      NextResponse<{ id: string; name: string }>
    >();
    // still a plain NextResponse (and Response) where one is expected
    const asPlain: (req: never) => Promise<NextResponse> = GET;
    const asResponse: (req: never) => Promise<Response> = GET;
    void asPlain;
    void asResponse;
    // and through a preset factory
    const viaFactory = makeNextHandlerFactory({})(Pick);
    expectTypeOf<Awaited<ReturnType<typeof viaFactory>>>().toEqualTypeOf<
      NextResponse<{ id: string; name: string }>
    >();
    // @ts-expect-error - the body type is the redactor's
    const wrong: (req: never) => Promise<NextResponse<Row>> = GET;
    void wrong;
  });
});
