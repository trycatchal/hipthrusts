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
declare const safeU: Safe;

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

  it('gives unknown once a redactor is put in front of it', () => {
    // (Me's pass-through redactor sends what the one in front gives it,
    // even one that reads no context, as a schema redactor doesn't)
    const Pass = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => ({ id: 'u' }),
        redactResponse: (u) => u,
      }
    );
    const free = HTPipe({ redactResponse: (_u: unknown) => fullUser }, Pass);
    const schema = HTPipe(
      RedactResponseWithZod(
        z.object({ id: z.string(), passwordHash: z.string() })
      ),
      Pass
    );
    const ctx = HTPipe({ redactResponse: (_u: unknown) => fullUser }, Me);
    expectTypeOf<HipResponseBody<typeof Pass>>().toEqualTypeOf<{
      id: string;
    }>();
    expectTypeOf<HipResponseBody<typeof free>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof schema>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof ctx>>().toEqualTypeOf<unknown>();
    // (and a schema redactor behind it keeps its output type)
    const Z = HTPipe(
      HTPipeWithInfer(HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }), {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => fullUser,
      }),
      RedactResponseWithZod(z.object({ id: z.string(), email: z.string() }))
    );
    const zFront = HTPipe({ redactResponse: (_u: unknown) => fullUser }, Z);
    expectTypeOf<HipResponseBody<typeof zFront>>().toEqualTypeOf<Safe>();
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

  it('gives unknown once a pipe with no redactor is spread over it', () => {
    // (the spread replaces Me's phantom state with Pre's, but keeps Me's
    // redactor, which now gets Pre's fuller user)
    const Pre = HTPipe({ preAuthorize: () => ({ user: fullUser }) });
    const Load = HTPipe({ loadResources: () => ({ user: fullUser }) });
    const d = defineExpressHandler({ ...Me, ...Pre });
    const l = defineExpressHandler({ ...Me, ...Load });
    const t = defineTrpcProcedure({ ...Me, ...Pre });
    const assigned = defineExpressHandler(Object.assign({}, Me, Pre));
    const piped = HTPipe({ ...Me, ...Pre });
    const three = defineExpressHandler({ ...Me, ...Load, ...Pre });
    const assigned3 = defineExpressHandler(Object.assign({}, Me, Pre, Load));
    const loadFirst = defineExpressHandler({ ...Load, ...Me });
    const later = HTPipeWithInfer({ ...Me, ...Pre }, { etag: () => 'v1' });
    const plain = defineExpressHandler({
      ...Me,
      ...{ preAuthorize: () => ({ user: fullUser }) },
    });
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof l>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof assigned>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof piped>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof three>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof assigned3>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof loadFirst>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof later>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof plain>>().toEqualTypeOf<unknown>();
  });

  it('is precise for a spread that keeps its stages, or writes an allowlist', () => {
    const Pre = HTPipe({ preAuthorize: () => ({ user: fullUser }) });
    const alone = defineExpressHandler({ ...Me });
    const withEtag = defineExpressHandler({ ...Me, etag: () => 'v1' });
    // (Me's preAuthorize wins: nothing before the redactor changed)
    const meLast = defineExpressHandler({ ...Pre, ...Me });
    const allow = defineExpressHandler({
      ...Me,
      ...Pre,
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    const allowT = defineTrpcProcedure({
      ...Me,
      ...Pre,
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    expectTypeOf<HipResponseBody<typeof alone>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof withEtag>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof meLast>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof allow>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof allowT>>().toEqualTypeOf<Safe>();
  });

  it('gives unknown once an earlier stage is left out', () => {
    // (the loadResources left out gave the inferred execute the narrower
    // user; preAuthorize's fuller one is sent without it)
    const P0 = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => ({ user: fullUser }),
        loadResources: () => ({ user: { id: 'u', email: 'e' } }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
        redactResponse: (u) => {
          const { ...safe } = u;
          return safe;
        },
      }
    );
    expectTypeOf<HipResponseBody<typeof P0>>().toEqualTypeOf<Safe>();
    const { loadResources: _l, ...rest } = P0;
    const d = defineExpressHandler(rest);
    const e = HTPipeWithInfer(rest, { etag: () => 'v1' });
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof e>>().toEqualTypeOf<unknown>();
  });

  it('gives unknown for a schema redactor kept across an execute that returned any', () => {
    // (documented: its `any` input can't be told from one inferred from
    // that result)
    const Resp = z.object({ id: z.string() });
    const AnyExec = HTPipe({
      sanitizeInputs: (_u: unknown) => ({}),
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: (): any => ({ id: 'x' }),
      ...RedactResponseWithZod(Resp),
    });
    const { execute: _e, ...noExec } = AnyExec;
    const Next = HTPipe(noExec, { execute: () => fullUser });
    expectTypeOf<HipResponseBody<typeof AnyExec>>().toEqualTypeOf<{
      id: string;
    }>();
    expectTypeOf<HipResponseBody<typeof Next>>().toEqualTypeOf<unknown>();
  });

  it('stays unknown for a context-free redactor kept across an execute', () => {
    // (it was kept across a replaced execute; Object.assign re-reads the
    // pipe from its stages, and the mark keeps it unknown)
    const Free = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: (): unknown => null,
        redactResponse: (_u: unknown) => ({ ok: true }),
      }
    );
    const { execute: _e, ...noExec } = Free;
    const Reset = HTPipeWithInfer(noExec, { execute: () => fullUser });
    const assigned = defineExpressHandler(
      Object.assign({}, Reset, { etag: () => 'v1' })
    );
    expectTypeOf<HipResponseBody<typeof Reset>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof assigned>>().toEqualTypeOf<unknown>();
  });

  it("gives unknown for its redactor spread over another pipe's stages", () => {
    // (a rest that leaves Other's redactor out keeps Other's phantom; Me's
    // redactor is checked against where it is used, whichever spread wins
    // the phantom)
    const Other = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => ({ user: fullUser }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
        redactResponse: (u) => ({ id: u.id }),
      }
    );
    const { redactResponse: _r, ...OtherNoRed } = Other;
    const t = defineTrpcProcedure({ ...Me, ...OtherNoRed });
    const d = defineExpressHandler({ ...Me, ...OtherNoRed });
    const assigned = defineExpressHandler(Object.assign({}, Me, OtherNoRed));
    const piped = HTPipe({ ...Me, ...OtherNoRed });
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof assigned>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof piped>>().toEqualTypeOf<unknown>();
    // (several stages left out by the rest)
    const {
      redactResponse: _r2,
      finalAuthorize: _f,
      sanitizeInputs: _s,
      ...OtherPre
    } = Other;
    const several = defineTrpcProcedure({ ...Me, ...OtherPre });
    expectTypeOf<HipResponseBody<typeof several>>().toEqualTypeOf<unknown>();
    // (two rest-omitted pipes: Me's preAuthorize, Other's execute)
    const { preAuthorize: _p, ...MeNoPre } = Me;
    const { execute: _e, redactResponse: _r3, ...OtherNoExec } = Other;
    const two = defineExpressHandler({ ...OtherNoExec, ...MeNoPre });
    const twoT = defineTrpcProcedure({ ...MeNoPre, ...OtherNoRed });
    expectTypeOf<HipResponseBody<typeof two>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof twoT>>().toEqualTypeOf<unknown>();
    // (positive control: Me spread last keeps all its stages)
    const meLast = defineTrpcProcedure({ ...OtherNoRed, ...Me });
    expectTypeOf<HipResponseBody<typeof meLast>>().toEqualTypeOf<Safe>();
  });

  it('gives unknown for its redactor reused by reference with other stages', () => {
    const base = HTPipe({ sanitizeInputs: (_u: unknown) => ({}) });
    const b = HTPipeWithInfer(base, {
      preAuthorize: () => ({ user: fullUser }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: Me.redactResponse,
    });
    const { redactResponse: _r, preAuthorize: _p, ...noRed } = Me;
    const d = defineExpressHandler({
      ...noRed,
      preAuthorize: () => ({ user: fullUser }),
      redactResponse: Me.redactResponse,
    });
    const f = finishPipe(HTPipeWithInfer(base, { preAuthorize: () => true }), {
      finalAuthorize: () => true,
      execute: () => fullUser,
      redactResponse: Me.redactResponse,
    });
    const plain = defineTrpcProcedure({
      sanitizeInputs: (_u: unknown) => ({}),
      preAuthorize: () => true,
      finalAuthorize: () => true,
      execute: () => fullUser,
      redactResponse: Me.redactResponse,
    });
    // (chained after another redactor, it still takes the stale output)
    const chained = HTPipeWithInfer(Me, {
      loadResources: () => ({ user: fullUser }),
      redactResponse: Me.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof b>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof d>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof f>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof plain>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof chained>>().toEqualTypeOf<unknown>();
  });

  it('is precise for its redactor by reference with nothing changed', () => {
    const { redactResponse: _r, ...noRed } = Me;
    const same = defineTrpcProcedure({
      ...Me,
      redactResponse: Me.redactResponse,
    });
    const back = defineExpressHandler({
      ...noRed,
      redactResponse: Me.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof same>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof back>>().toEqualTypeOf<Safe>();
    // (a schema redactor by reference keeps its schema's output type)
    const Z = HTPipe(
      HTPipe({
        sanitizeInputs: (_u: unknown) => ({}),
        preAuthorize: () => true,
        finalAuthorize: () => true,
        execute: () => fullUser,
      }),
      RedactResponseWithZod(z.object({ id: z.string(), email: z.string() }))
    );
    const zRef = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => ({ user: fullUser }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
        redactResponse: Z.redactResponse,
      }
    );
    expectTypeOf<HipResponseBody<typeof zRef>>().toEqualTypeOf<Safe>();
  });

  it('accepts a branded redactor where a plain function is expected, and back', () => {
    const fn: (u: Safe) => Safe = Me.redactResponse;
    const back: typeof Me = { ...Me, redactResponse: (u: Safe) => u };
    expectTypeOf(fn).toBeFunction();
    expectTypeOf(back).toMatchTypeOf<typeof Me>();
  });

  it('is precise when only responseMeta or etag is added', () => {
    const m = HTPipe(Me, { responseMeta: { status: 201 } });
    const e = HTPipeWithInfer(Me, { etag: () => 'v1' });
    expectTypeOf<HipResponseBody<typeof m>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof e>>().toEqualTypeOf<Safe>();
  });

  it('gives unknown for its redactor over a pipe whose redactor has the same type', () => {
    // (Twin's allowlist redactor and Me's pass-through one have the same
    // type; the brand records what each was typed against, so Me's, given
    // Twin's full user, isn't read as Twin's own)
    const Twin = HTPipeWithInfer(
      HTPipeWithInfer({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        preAuthorize: () => ({ user: fullUser }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
        redactResponse: (u: { id: string; email: string }) => ({
          id: u.id,
          email: u.email,
        }),
      }
    );
    expectTypeOf<HipResponseBody<typeof Twin>>().toEqualTypeOf<Safe>();
    const { redactResponse: _r, ...TwinNoRed } = Twin;
    const t = defineTrpcProcedure({ ...Me, ...TwinNoRed });
    const piped = HTPipe({ ...Me, ...TwinNoRed });
    const byRef = defineTrpcProcedure({
      ...TwinNoRed,
      redactResponse: Me.redactResponse,
    });
    const byRefD = defineExpressHandler({
      ...TwinNoRed,
      redactResponse: Me.redactResponse,
    });
    const assigned = defineExpressHandler(Object.assign({}, Me, TwinNoRed));
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof piped>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof byRef>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof byRefD>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof assigned>>().toEqualTypeOf<unknown>();
    // (positive controls: Twin's own redactor back over its stages, and Me
    // spread last)
    const own = defineTrpcProcedure({
      ...TwinNoRed,
      redactResponse: Twin.redactResponse,
    });
    const meLast = defineTrpcProcedure({ ...TwinNoRed, ...Me });
    expectTypeOf<HipResponseBody<typeof own>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof meLast>>().toEqualTypeOf<Safe>();
  });

  it('gives unknown for a branded redactor on an object with no phantom', () => {
    // (HipResponseBody's own check, with no pipe state to compare with)
    const bare = { redactResponse: Me.redactResponse };
    expectTypeOf<HipResponseBody<typeof bare>>().toEqualTypeOf<unknown>();
    // (positive control: a plain redactor written there is read as declared)
    const plain = { redactResponse: (u: Safe) => ({ id: u.id }) };
    expectTypeOf<HipResponseBody<typeof plain>>().toEqualTypeOf<{
      id: string;
    }>();
  });

  it("types a wrapper or an annotated variable by its declared types; a bound copy is still Me's", () => {
    // (neither carries Me's brand, so each reads as a redactor written in
    // the call that uses it: its declared return type, whatever it passes on)
    const base = HTPipe({ sanitizeInputs: (_u: unknown) => ({}) });
    const stages = {
      preAuthorize: () => ({ user: fullUser }),
      finalAuthorize: () => true,
      execute: (c: { user: User }) => c.user,
    };
    const wrapped = HTPipeWithInfer(base, {
      ...stages,
      redactResponse: (u: Safe) => Me.redactResponse(u),
    });
    const bound = HTPipeWithInfer(base, {
      ...stages,
      redactResponse: Me.redactResponse.bind(null),
    });
    const annotated: (u: Safe) => Safe = Me.redactResponse;
    const viaVar = HTPipeWithInfer(base, {
      ...stages,
      redactResponse: annotated,
    });
    expectTypeOf<HipResponseBody<typeof wrapped>>().toEqualTypeOf<Safe>();
    // (bind's type is OmitThisParameter's, which for a redactor with no
    // `this` is its own type, brand included: still Me's, so unknown)
    expectTypeOf<HipResponseBody<typeof bound>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof viaVar>>().toEqualTypeOf<Safe>();
  });
});

// (A redactor reads the whole context, so what tells two pipes apart is
// also which context keys there are: a pipe with no extractAmbient gives
// none, where one declared `{}` gives `ambient`; one with no
// sanitizeInputs gives no `inputs`, where `(u: unknown) => u` gives the raw
// input.)
describe('a redactor typed in a pipe with fewer context keys', () => {
  const Me = HTPipeWithInfer(
    HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
    {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (_u, c) => {
        const { defer: _d, ...rest } = c;
        return rest;
      },
    }
  );
  type MeCtx = Parameters<typeof Me.redactResponse>[1];

  it('gives unknown over a pipe that adds extractAmbient', () => {
    expectTypeOf<HipResponseBody<typeof Me>>().toEqualTypeOf<{
      inputs: {};
      user: Safe;
    }>();
    const Twin = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({}) }),
      {
        extractAmbient: (raw: any): {} => raw.ctx,
        preAuthorize: () => ({ user: safeU }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
        redactResponse: (_u: Safe, c: MeCtx) => ({
          inputs: c.inputs,
          user: c.user,
        }),
      }
    );
    const { redactResponse: _r, ...TwinNoRed } = Twin;
    const t = defineTrpcProcedure({ ...Me, ...TwinNoRed });
    const byRef = defineTrpcProcedure({
      ...TwinNoRed,
      redactResponse: Me.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof byRef>>().toEqualTypeOf<unknown>();
  });

  it('gives unknown over a pipe that adds sanitizeInputs', () => {
    const MeNoSan = HTPipeWithInfer({
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (_u, c) => {
        const { defer: _d, ...rest } = c;
        return rest;
      },
    });
    type NoSanCtx = Parameters<typeof MeNoSan.redactResponse>[1];
    expectTypeOf<HipResponseBody<typeof MeNoSan>>().toEqualTypeOf<{
      user: Safe;
    }>();
    const Twin = HTPipeWithInfer({
      sanitizeInputs: (u: unknown) => u,
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (_u: Safe, c: NoSanCtx) => ({ user: c.user }),
    });
    const { redactResponse: _r, ...TwinNoRed } = Twin;
    const t = defineTrpcProcedure({ ...MeNoSan, ...TwinNoRed });
    const byRef = defineTrpcProcedure({
      ...TwinNoRed,
      redactResponse: MeNoSan.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof byRef>>().toEqualTypeOf<unknown>();
  });
});

// (Each pair below differs in one thing its redactor was typed against, and
// in nothing else the brand records; the redactor's declared types are the
// same in both, so only the brand tells Me's from Twin's own.)
describe('a redactor typed in an earlier pipe, one difference at a time', () => {
  const red = (_u: {}, c: { user: Safe }) => ({ ...c.user });
  const san = HTPipe({ sanitizeInputs: (_u: unknown) => ({}) });

  it('the execute result', () => {
    const outRed = (u: Safe) => ({ ...u });
    const MeX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: outRed,
    });
    const TwinX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (): User => fullUser,
      redactResponse: outRed,
    });
    const { redactResponse: _r, ...TwinXNoRed } = TwinX;
    const t = defineTrpcProcedure({ ...MeX, ...TwinXNoRed });
    expectTypeOf<HipResponseBody<typeof MeX>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });

  it("extractAmbient's output", () => {
    const MeX = HTPipeWithInfer(san, {
      extractAmbient: (): {} => ({}),
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinX = HTPipeWithInfer(san, {
      extractAmbient: (raw: any): { session: string } => raw.ctx,
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const { redactResponse: _r, ...TwinXNoRed } = TwinX;
    const t = defineTrpcProcedure({ ...MeX, ...TwinXNoRed });
    expectTypeOf<HipResponseBody<typeof MeX>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });

  it("sanitizeInputs' output", () => {
    const MeX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinX = HTPipeWithInfer(
      HTPipe({ sanitizeInputs: (_u: unknown) => ({ q: '' }) }),
      {
        preAuthorize: () => ({ user: safeU }),
        finalAuthorize: () => true,
        execute: (c) => c.user,
        redactResponse: red,
      }
    );
    const { redactResponse: _r, ...TwinXNoRed } = TwinX;
    const t = defineTrpcProcedure({ ...MeX, ...TwinXNoRed });
    expectTypeOf<HipResponseBody<typeof MeX>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });

  it("preAuthorize's output", () => {
    const MeX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU, role: 'admin' }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const { redactResponse: _r, ...TwinXNoRed } = TwinX;
    const t = defineTrpcProcedure({ ...MeX, ...TwinXNoRed });
    expectTypeOf<HipResponseBody<typeof MeX>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });

  it("loadResources' output", () => {
    const MeX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      loadResources: () => ({ doc: 1 }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const { redactResponse: _r, ...TwinXNoRed } = TwinX;
    const t = defineTrpcProcedure({ ...MeX, ...TwinXNoRed });
    expectTypeOf<HipResponseBody<typeof MeX>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });

  it("finalAuthorize's output", () => {
    const MeX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinX = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => ({ scope: 'all' }),
      execute: (c) => c.user,
      redactResponse: red,
    });
    const { redactResponse: _r, ...TwinXNoRed } = TwinX;
    const t = defineTrpcProcedure({ ...MeX, ...TwinXNoRed });
    expectTypeOf<HipResponseBody<typeof MeX>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });

  it('which of extractAmbient and sanitizeInputs there are', () => {
    // (no extractAmbient gives `{}`, as one declared `{}` does; no
    // sanitizeInputs gives unknown, as `(u: unknown) => u` does)
    const MeA = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinA = HTPipeWithInfer(san, {
      extractAmbient: (): {} => ({}),
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const MeS = HTPipeWithInfer({
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const TwinS = HTPipeWithInfer({
      sanitizeInputs: (u: unknown) => u,
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: red,
    });
    const { redactResponse: _r, ...TwinANoRed } = TwinA;
    const { redactResponse: _r2, ...TwinSNoRed } = TwinS;
    const a = defineTrpcProcedure({ ...MeA, ...TwinANoRed });
    const s = defineTrpcProcedure({ ...MeS, ...TwinSNoRed });
    expectTypeOf<HipResponseBody<typeof MeA>>().toEqualTypeOf<Safe>();
    expectTypeOf<HipResponseBody<typeof a>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof s>>().toEqualTypeOf<unknown>();
  });
  it('whether it was already stale there', () => {
    // (a stale redactor reused by reference in a pipe whose own redactor
    // has the same types, and whose stages give it the same types, is
    // still stale: at run time it spreads the fuller user)
    type Full = { id: string; token: string };
    const Orig = HTPipe({
      sanitizeInputs: (_u: unknown) => ({}),
      preAuthorize: () => ({ user: { id: 'u' } }),
      finalAuthorize: () => true,
      execute: () => ({}),
      redactResponse: (_u: unknown, c: { user: { id: string } }) => ({
        ...c.user,
      }),
    });
    const { preAuthorize: _p, ...rest } = Orig;
    const Stale = HTPipe(rest, {
      preAuthorize: (): { user: Full } => ({
        user: { id: 'u', token: 't' },
      }),
    });
    const Twin = HTPipe({
      sanitizeInputs: (_u: unknown) => ({}),
      preAuthorize: (): { user: Full } => ({
        user: { id: 'u', token: 't' },
      }),
      finalAuthorize: () => true,
      execute: () => ({}),
      redactResponse: (_u: unknown, c: { user: { id: string } }) => ({
        id: c.user.id,
      }),
    });
    const t = defineTrpcProcedure({
      ...Twin,
      redactResponse: Stale.redactResponse,
    });
    expectTypeOf<HipResponseBody<typeof Twin>>().toEqualTypeOf<{
      id: string;
    }>();
    expectTypeOf<HipResponseBody<typeof Stale>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof t>>().toEqualTypeOf<unknown>();
  });
});

describe('a pipe whose redactor is chained after another one', () => {
  it("gives unknown when the stages before it aren't its own", () => {
    // (tail's redactor was typed in its own call; base's redactor, chained
    // before it, doesn't stop base's stages from feeding it)
    type Full = { id: string; token: string };
    const tail = HTPipe({
      redactResponse: (_u: unknown, c: { user: { id: string } }) => ({
        ...c.user,
      }),
    });
    const base = {
      sanitizeInputs: (_u: unknown) => ({}),
      preAuthorize: () => true,
      loadResources: (): { user: Full } => ({
        user: { id: 'u', token: 't' },
      }),
      finalAuthorize: () => true,
      execute: () => ({}),
    };
    const plain = HTPipe(base, tail);
    const chained = HTPipe(
      { ...base, redactResponse: (_: unknown) => true },
      tail
    );
    expectTypeOf<HipResponseBody<typeof plain>>().toEqualTypeOf<unknown>();
    expectTypeOf<HipResponseBody<typeof chained>>().toEqualTypeOf<unknown>();
  });
});

// Documented limitation (docs/adapters.md#when-it-is-narrower-than-what-is-sent):
// a redactor that spreads or passes on a value, instead of picking fields,
// sends whatever that value holds at run time, and a value typed Safe may
// hold more keys. These pin that HipResponseBody is then the narrow declared
// type (Safe), not what is sent, and that the allowlist version of each
// redactor, which sends only the keys it picks, has the same precise type.
describe('a spreading redactor narrower than what is sent (documented)', () => {
  const san = HTPipe({ sanitizeInputs: (_u: unknown) => ({}) });
  const Amb = HTPipeWithInfer(san, {
    extractAmbient: (_raw: unknown) => ({ user: safeU }),
    preAuthorize: (c) => ({ user: c.ambient.user }),
    finalAuthorize: () => true,
    execute: () => true,
    redactResponse: (_r, c) => ({ id: c.user.id, email: c.user.email }),
  });
  const { extractAmbient: _a, redactResponse: _r, ...AmbRest } = Amb;

  it('after a kept inferred preAuthorize whose upstream changed', () => {
    // (the kept preAuthorize passes on the new ambient user, passwordHash
    // and all, but is typed by its old declared return, { user: Safe })
    const spread = HTPipeWithInfer(AmbRest, {
      extractAmbient: (_raw: unknown) => ({ user: fullUser }),
      redactResponse: (_r, c) => ({ ...c.user }),
    });
    expectTypeOf<HipResponseBody<typeof spread>>().toEqualTypeOf<Safe>();
    const allowlist = HTPipeWithInfer(AmbRest, {
      extractAmbient: (_raw: unknown) => ({ user: fullUser }),
      redactResponse: (_r, c) => ({ id: c.user.id, email: c.user.email }),
    });
    expectTypeOf<HipResponseBody<typeof allowlist>>().toEqualTypeOf<Safe>();
    // (a key whose value is the object it was given passes it on too)
    const passOn = HTPipeWithInfer(AmbRest, {
      extractAmbient: (_raw: unknown) => ({ user: fullUser }),
      redactResponse: (_r, c) => ({ user: c.user }),
    });
    expectTypeOf<HipResponseBody<typeof passOn>>().toEqualTypeOf<{
      user: Safe;
    }>();
    const nested = HTPipeWithInfer(AmbRest, {
      extractAmbient: (_raw: unknown) => ({ user: fullUser }),
      redactResponse: (_r, c) => ({ user: { id: c.user.id } }),
    });
    expectTypeOf<HipResponseBody<typeof nested>>().toEqualTypeOf<{
      user: { id: string };
    }>();
  });

  it('after a kept inferred loadResources whose upstream changed', () => {
    const Load = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      loadResources: (c) => ({ doc: c.user }),
      finalAuthorize: () => true,
      execute: () => true,
      redactResponse: (_r, c) => ({ id: c.doc.id, email: c.doc.email }),
    });
    const { preAuthorize: _p, redactResponse: _lr, ...LoadRest } = Load;
    const spread = HTPipeWithInfer(LoadRest, {
      preAuthorize: () => ({ user: fullUser }),
      redactResponse: (_r, c) => ({ ...c.doc }),
    });
    expectTypeOf<HipResponseBody<typeof spread>>().toEqualTypeOf<Safe>();
    const allowlist = HTPipeWithInfer(LoadRest, {
      preAuthorize: () => ({ user: fullUser }),
      redactResponse: (_r, c) => ({ id: c.doc.id, email: c.doc.email }),
    });
    expectTypeOf<HipResponseBody<typeof allowlist>>().toEqualTypeOf<Safe>();
  });

  it('with a conditional spread of a stage', () => {
    // (TypeScript reduces the spread's union to Me's own preAuthorize type,
    // so the replacement can't be seen: Me's rest-spread redactor is typed
    // Safe and, when flag is true, sends fullUser)
    const flag = Math.random() > 0.5;
    const cond = defineTrpcProcedure({
      ...Me,
      ...(flag ? { preAuthorize: () => ({ user: fullUser }) } : {}),
    });
    expectTypeOf<HipResponseBody<typeof cond>>().toEqualTypeOf<Safe>();
    const MeAllow = HTPipeWithInfer(san, {
      preAuthorize: () => ({ user: safeU }),
      finalAuthorize: () => true,
      execute: (c) => c.user,
      redactResponse: (u) => ({ id: u.id, email: u.email }),
    });
    const allow = defineTrpcProcedure({
      ...MeAllow,
      ...(flag ? { preAuthorize: () => ({ user: fullUser }) } : {}),
    });
    expectTypeOf<HipResponseBody<typeof allow>>().toEqualTypeOf<Safe>();
  });

  it('but not a conditional spread of a whole pipe', () => {
    const flag = Math.random() > 0.5;
    const Pre = HTPipe({ preAuthorize: () => ({ user: fullUser }) });
    const cond = defineTrpcProcedure({ ...Me, ...(flag ? Pre : {}) });
    expectTypeOf<HipResponseBody<typeof cond>>().toEqualTypeOf<unknown>();
  });
});
