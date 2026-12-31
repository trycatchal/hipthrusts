// HipResponseBody<P>: what a handler sends on success, the type its
// redactResponse is declared to return (the value before JSON
// serialization). The tRPC adapter's procedure resolves to it, so a tRPC
// client infers it. It is never narrower than the redactor's declared types
// allow (it can be narrower than what is sent by a redactor that spreads or
// passes on a value: test/redactor-upstream-change.test-d.ts): a redactor
// typed in an earlier pipe gives unknown once any earlier stage is
// replaced, added or left out (test/redactor-upstream-change.test-d.ts), as it may
// pass on whatever the new stages give it (see
// test/replace-stage-runtime.test.ts and, through a real tRPC router,
// test/trpc.test.ts), and so does a redactor typed any.
// An async redactor is a compile error: test/sync-redact-response.test-d.ts.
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
import type { HipResponseBody } from '../src/index.js';
import type { HipResponseBody as FromTypes } from '../src/types.js';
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
declare const closed: boolean;
declare const otherResponse: () => NextResponse;
declare function run<T>(f: () => Promise<T>): Promise<T>;

const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u' } }) }
);

const Pick = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => ({ id: u.id, name: u.name }),
});
// A denylist redactor, on purpose: what such a redactor's type says, and
// sends, once execute returns more (write allowlists: build a new object
// from picked fields).
const OmitP = HTPipeWithInfer(Base, {
  finalAuthorize: () => true,
  execute: () => row,
  redactResponse: (u) => {
    const { passwordHash: _p, ...safe } = u;
    return safe;
  },
});

describe('HipResponseBody', () => {
  it('is the redactor output of an HTPipeWithInfer pipe', () => {
    expectTypeOf<HipResponseBody<typeof Pick>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
    expectTypeOf<HipResponseBody<typeof OmitP>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
    // (not unknown either, which the negative below would also accept)
    expectTypeOf<HipResponseBody<typeof OmitP>>().not.toBeUnknown();
    // @ts-expect-error - the redactor removed passwordHash
    expectTypeOf<HipResponseBody<typeof OmitP>>().toEqualTypeOf<Row>();
    const sent: HipResponseBody<typeof Pick> = { id: 'u', name: 'n' };
    void sent;
    const withHash = { id: 'u', name: 'n', passwordHash: 'h' } as const;
    // @ts-expect-error - passwordHash is not part of the response
    expectTypeOf(withHash).toEqualTypeOf<HipResponseBody<typeof Pick>>();
  });

  it('is exported from hipthrusts/types as well', () => {
    expectTypeOf<FromTypes<typeof Pick>>().toEqualTypeOf<
      HipResponseBody<typeof Pick>
    >();
  });

  it('is the redactor output of an HTPipe of annotated fragments', () => {
    const P = HTPipe(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: (u: Row) => ({ id: u.id }),
    });
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponseBody<typeof P>>().not.toBeUnknown();
    // @ts-expect-error - not the execute result
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<Row>();
  });

  it('is the last redactor output of chained redactors', () => {
    const P = HTPipeWithInfer(Pick, { redactResponse: (u) => ({ n: u.name }) });
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<{ n: string }>();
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
    expectTypeOf<HipResponseBody<typeof viaStagesAfter>>().toEqualTypeOf<{
      id: string;
    }>();
    const viaFinish = finishPipe(Base, {
      finalAuthorize: () => true,
      execute: () => ({ id: 'x', secret: 's' }),
      redactResponse: (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponseBody<typeof viaFinish>>().toEqualTypeOf<{
      id: string;
    }>();
    // @ts-expect-error - secret was not sent
    expectTypeOf<HipResponseBody<typeof viaFinish>>().toHaveProperty('secret');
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
    expectTypeOf<HipResponseBody<typeof e>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponseBody<typeof f>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponseBody<typeof h>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponseBody<typeof n>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<{ id: string }>();
    expectTypeOf<HipResponseBody<typeof e>>().not.toBeUnknown();
    // @ts-expect-error - secret was not sent
    expectTypeOf<HipResponseBody<typeof e>>().toEqualTypeOf<{
      id: string;
      secret: string;
    }>();
  });

  it('keeps a union result a union', () => {
    const P = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () =>
        found ? { kind: 'row' as const, row } : { kind: 'none' as const },
      redactResponse: (u) =>
        u.kind === 'row' ? { kind: u.kind, id: u.row.id } : { kind: u.kind },
    });
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<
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
    expectTypeOf<HipResponseBody<typeof sw>>().toEqualTypeOf<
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
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<{ id: string }>();
    // @ts-expect-error - the schema drops passwordHash
    expectTypeOf<HipResponseBody<typeof P>>().toHaveProperty('passwordHash');
  });

  it('is the 200 body only: not a 304, not responseMeta', () => {
    const P = HTPipeWithInfer(Pick, {
      etag: () => 'v1',
      responseMeta: (c) => ({ status: 200, headers: { 'X-Id': c.inputs.id } }),
    });
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<{
      id: string;
      name: string;
    }>();
  });

  it('is never for an object without a redactResponse', () => {
    expectTypeOf<HipResponseBody<typeof Base>>().toBeNever();
    expectTypeOf<HipResponseBody<{ execute: () => 1 }>>().toBeNever();
  });

  it('is the union of a union of pipes', () => {
    const viaNum = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (n) => ({ n }),
    });
    expectTypeOf<HipResponseBody<typeof Pick | typeof viaNum>>().toEqualTypeOf<
      { id: string; name: string } | { n: number }
    >();
  });
});

describe('HipResponseBody after a kept redactor', () => {
  const wider = () => ({ ...row, resetToken: 't' });
  type Precise = { id: string; name: string };

  it('is unknown for a redactor kept across a replaced execute', () => {
    const { execute: _e, ...rest } = OmitP;
    const Reset = HTPipeWithInfer(rest, { execute: wider });
    expectTypeOf<HipResponseBody<typeof Reset>>().toBeUnknown();
    // (an allowlist one too: the types can't tell the two apart)
    const { execute: _p, ...pickRest } = Pick;
    const PickReset = HTPipeWithInfer(pickRest, { execute: wider });
    expectTypeOf<HipResponseBody<typeof PickReset>>().toBeUnknown();
    // (and one whose new result adds no key)
    const Same = HTPipeWithInfer(rest, { execute: () => row });
    expectTypeOf<HipResponseBody<typeof Same>>().toBeUnknown();
  });

  it('is unknown for a kept pass-through or nested-key redactor', () => {
    // (the extra keys are nested: user.token)
    type Acc = { user: { id: string } };
    const Account = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: (): Acc => ({ user: { id: 'u' } }),
      redactResponse: (r) => r.user,
    });
    const { execute: _e, ...rest } = Account;
    const Leaky = HTPipeWithInfer(rest, {
      execute: () => ({ user: { id: 'u', token: 't' } }),
    });
    expectTypeOf<HipResponseBody<typeof Leaky>>().toBeUnknown();
    // @ts-expect-error - not { id: string }: user.token is sent
    expectTypeOf<HipResponseBody<typeof Leaky>>().toEqualTypeOf<{
      id: string;
    }>();
  });

  it('is unknown for an execute added after the pipe, on every path', () => {
    const Added = HTPipeWithInfer(OmitP, { execute: wider });
    const ByHTPipe = HTPipe(OmitP, { execute: wider });
    const ByFinish = finishPipe(OmitP, { execute: wider });
    const ByAfter = HTPipe(OmitP, stagesAfter(OmitP, { execute: wider }));
    const { execute: _e, ...rest } = OmitP;
    const ByDefine = defineExpressHandler({ ...rest, execute: wider });
    const ByTrpc = defineTrpcProcedure({ ...rest, execute: wider });
    expectTypeOf<HipResponseBody<typeof Added>>().toBeUnknown();
    expectTypeOf<HipResponseBody<typeof ByHTPipe>>().toBeUnknown();
    expectTypeOf<HipResponseBody<typeof ByFinish>>().toBeUnknown();
    expectTypeOf<HipResponseBody<typeof ByAfter>>().toBeUnknown();
    expectTypeOf<HipResponseBody<typeof ByDefine>>().toBeUnknown();
    expectTypeOf<HipResponseBody<typeof ByTrpc>>().toBeUnknown();
  });

  it('stays unknown with a redactor chained after the kept one', () => {
    const { execute: _e, ...rest } = OmitP;
    const Chained = HTPipeWithInfer(rest, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id }),
    });
    expectTypeOf<HipResponseBody<typeof Chained>>().toBeUnknown();
  });

  it('is unknown when another earlier stage was replaced (execute kept)', () => {
    // (finalAuthorize's object result feeds execute's context: see
    // test/redactor-upstream-change.test-d.ts)
    const { finalAuthorize: _f, ...rest } = Pick;
    const ByInfer = HTPipeWithInfer(rest, { finalAuthorize: () => true });
    const ByDefine = defineExpressHandler({
      ...rest,
      finalAuthorize: () => true,
    });
    expectTypeOf<HipResponseBody<typeof ByInfer>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof ByDefine>>().toEqualTypeOf<unknown>();
  });

  it('is precise when only a stage after execute changed (etag)', () => {
    const ByDefine = defineExpressHandler({ ...Pick, etag: () => 'v1' });
    expectTypeOf<HipResponseBody<typeof ByDefine>>().toEqualTypeOf<Precise>();
  });

  it('is precise once the kept redactor is left out, on every path', () => {
    // the fix: leave the old redactor (and a replaced execute) out, and
    // write an allowlist redactor after the new execute
    const { execute: _e, redactResponse: _r, ...rest } = OmitP;
    const allow = (u: Row & { resetToken: string }) => ({
      id: u.id,
      name: u.name,
    });
    const ByInfer = HTPipeWithInfer(rest, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
    const ByHTPipe = HTPipe(rest, { execute: wider, redactResponse: allow });
    const ByFinish = finishPipe(rest, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
    const ByAfter = HTPipe(
      rest,
      stagesAfter(rest, {
        execute: wider,
        redactResponse: (u) => ({ id: u.id, name: u.name }),
      })
    );
    const ByDefine = defineExpressHandler({
      ...rest,
      execute: wider,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
    const ByTrpc = defineTrpcProcedure({
      ...rest,
      execute: wider,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
    expectTypeOf<HipResponseBody<typeof ByInfer>>().toEqualTypeOf<Precise>();
    expectTypeOf<HipResponseBody<typeof ByHTPipe>>().toEqualTypeOf<Precise>();
    expectTypeOf<HipResponseBody<typeof ByFinish>>().toEqualTypeOf<Precise>();
    expectTypeOf<HipResponseBody<typeof ByAfter>>().toEqualTypeOf<Precise>();
    expectTypeOf<HipResponseBody<typeof ByDefine>>().toEqualTypeOf<Precise>();
    expectTypeOf<HipResponseBody<typeof ByTrpc>>().toEqualTypeOf<Precise>();
    // and for an added execute: build the pipe without the old redactor
    const NoRed = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () => row,
    });
    const Added = HTPipeWithInfer(NoRed, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
    expectTypeOf<HipResponseBody<typeof Added>>().toEqualTypeOf<Precise>();
  });

  it("is a schema's output, and unknown for an annotated kept redactor", () => {
    // (an annotated redactor kept across a replaced execute is typed in an
    // earlier pipe too: unknown. A schema's, which strips unknown keys,
    // keeps its output type)
    const Annotated = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: (u: { id: string; name: string }) => ({
        id: u.id,
        name: u.name,
      }),
    });
    const { execute: _e, ...rest } = Annotated;
    const P = HTPipeWithInfer(rest, { execute: wider });
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof Annotated>>().toEqualTypeOf<Precise>();
    const Z = HTPipe(
      Base,
      { finalAuthorize: () => true, execute: () => row },
      RedactResponseWithZod(z.object({ id: z.string() }))
    );
    const { execute: _z, ...zRest } = Z;
    const Q = HTPipeWithInfer(zRest, { execute: wider });
    expectTypeOf<HipResponseBody<typeof Q>>().toEqualTypeOf<{ id: string }>();
  });

  it('makes a tRPC output parser fail to compile until the fix', () => {
    const t = initTRPC.create();
    const { execute: _e, ...kept } = OmitP;
    const Reset = HTPipeWithInfer(kept, { execute: wider });
    const proc = t.procedure.query(toTrpcProcedure(Reset));
    expectTypeOf<inferProcedureOutput<typeof proc>>().toBeUnknown();
    t.procedure
      .output(z.object({ id: z.string(), name: z.string() }))
      // @ts-expect-error - the output is unknown: the kept redactor may send more
      .query(toTrpcProcedure(Reset));
    const { execute: _f, redactResponse: _r, ...rest } = OmitP;
    const Fixed = HTPipeWithInfer(rest, {
      execute: wider,
      redactResponse: (u) => ({ id: u.id, name: u.name }),
    });
    t.procedure
      .output(z.object({ id: z.string(), name: z.string() }))
      .query(toTrpcProcedure(Fixed));
    const fixed = t.procedure.query(toTrpcProcedure(Fixed));
    expectTypeOf<inferProcedureOutput<typeof fixed>>().toEqualTypeOf<Precise>();
  });
});

describe('HipResponseBody of any, and of chained redactors', () => {
  it('is unknown, not any, for a redactor that returns any', () => {
    const P = HTPipeWithInfer(Base, {
      finalAuthorize: () => true,
      execute: (): any => row,
      redactResponse: (u) => u,
    });
    expectTypeOf<HipResponseBody<typeof P>>().toBeUnknown();
    const t = initTRPC.create();
    const proc = t.procedure.query(toTrpcProcedure(P));
    expectTypeOf<inferProcedureOutput<typeof proc>>().toBeUnknown();
    expectTypeOf<
      HipResponseBody<{ redactResponse: (u: any) => any }>
    >().toBeUnknown();
  });

  it("may be {} for a chained string, number or bigint ('', 0, 0n)", () => {
    // (no falsy member in the type: '' is sent as {})
    const S = HTPipeWithInfer(Pick, { redactResponse: (u) => u.name });
    const N = HTPipeWithInfer(Pick, { redactResponse: (u) => u.name.length });
    const B = HTPipeWithInfer(Pick, {
      redactResponse: (u) => BigInt(u.name.length),
    });
    expectTypeOf<HipResponseBody<typeof S>>().toEqualTypeOf<string | {}>();
    expectTypeOf<HipResponseBody<typeof N>>().toEqualTypeOf<number | {}>();
    expectTypeOf<HipResponseBody<typeof B>>().toEqualTypeOf<bigint | {}>();
    // (a literal that can't be falsy stays as it is)
    const L = HTPipeWithInfer(Pick, { redactResponse: (): 'ok' => 'ok' });
    expectTypeOf<HipResponseBody<typeof L>>().toEqualTypeOf<'ok'>();
    // one redactor alone sends its '' as it is
    const One = HTPipe(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: (u: Row) => u.name,
    });
    expectTypeOf<HipResponseBody<typeof One>>().toEqualTypeOf<string>();
  });

  it('is {} for a falsy output of a chained redactor (out || {})', () => {
    const P = HTPipeWithInfer(Pick, {
      redactResponse: (u) => (found ? { n: u.name } : null),
    });
    expectTypeOf<HipResponseBody<typeof P>>().toEqualTypeOf<
      { n: string } | {}
    >();
    // (each falsy member, and a string, number or bigint that may be '' or 0)
    const Q = HTPipe(Pick, {
      redactResponse: (u: { id: string }): string | false | undefined => u.id,
    });
    expectTypeOf<HipResponseBody<typeof Q>>().toEqualTypeOf<string | {}>();
    const N = HTPipe(Pick, { redactResponse: (): 1 | 0 => 1 });
    expectTypeOf<HipResponseBody<typeof N>>().toEqualTypeOf<1 | {}>();
    // (also once the pipe is spread into a define function with its etag
    // replaced)
    const D = defineExpressHandler({ ...P, etag: () => 'v1' });
    expectTypeOf<HipResponseBody<typeof D>>().toEqualTypeOf<
      { n: string } | {}
    >();
    // (and the composed redactor's own type says so: reused by reference,
    // its '' is still sent as {})
    const c1 = HTPipeWithInfer(Pick, { redactResponse: (u) => u.name });
    expectTypeOf<ReturnType<typeof c1.redactResponse>>().toEqualTypeOf<
      string | {}
    >();
    const ByRef = defineExpressHandler({
      ...c1,
      redactResponse: c1.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof ByRef>>().toEqualTypeOf<string | {}>();
    // (in a later call, the reference is typed against other stages:
    // unknown, see test/redactor-upstream-change.test-d.ts)
    const InCall = HTPipe(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: c1.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof InCall>>().toBeUnknown();
    // one redactor alone sends its falsy output as it is
    const One = HTPipe(Base, {
      finalAuthorize: () => true,
      execute: () => row,
      redactResponse: (u: Row) => (found ? { id: u.id } : null),
    });
    expectTypeOf<HipResponseBody<typeof One>>().toEqualTypeOf<{
      id: string;
    } | null>();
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
  const router = t.router({
    get: t.procedure
      .input((v) => v as { id: string })
      .query(toTrpcProcedure(Get)),
    make: t.procedure.mutation(toTrpcProcedure(Make)),
  });
  type Out = inferRouterOutputs<typeof router>;

  it('is the redactor output, as a tRPC client infers it', () => {
    expectTypeOf<Out['get']>().toEqualTypeOf<{ id: string }>();
    // (execute may be async; redactResponse is sync)
    expectTypeOf<Out['make']>().toEqualTypeOf<{ n: number }>();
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
  it('is a Promise<NextResponse>, as before', () => {
    const GET = toNextHandler(Pick);
    expectTypeOf<
      Awaited<ReturnType<typeof GET>>
    >().toEqualTypeOf<NextResponse>();
    // (the body type is HipResponseBody, applied by the route's user)
    type Body = HipResponseBody<typeof Pick>;
    expectTypeOf<Body>().toEqualTypeOf<{ id: string; name: string }>();
  });

  it('keeps a wrapper typed as the factory compiling', () => {
    // A wrapper that answers some requests with a NextResponse of its own
    // (a 503 here), typed as the factory: it compiles only while the
    // factory's route returns a plain NextResponse.
    const factory = makeNextHandlerFactory({});
    const guarded: typeof factory = (h, o) => {
      const handler = factory(h, o);
      return (req, rc) =>
        run(async () => (closed ? otherResponse() : await handler(req, rc)));
    };
    void guarded;
  });
});
