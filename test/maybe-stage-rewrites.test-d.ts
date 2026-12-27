// A stage that may be undefined is refused with a sentence that names, per
// stage kind, the rewrite to use instead: branch inside the stage, doing
// nothing when the flag is off. Each rewrite here is written as the
// sentence gives it, and must compile, and type the stages after it: a key
// the stage returns only when the flag is on is optional to them.
// (TypeScript types `flag ? x : {}` as {}, and `flag ? x : y` as y when x
// is a subtype of y, so the rewrites of the stages that return objects
// declare their result types; a loader returns undefined instead.)
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import type { MaybeMsg } from '../src/pipe-state.js';
import { toExpressHandler } from '../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';
type Fix<K extends string> =
  MaybeMsg<K> extends `${K} may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: ${infer F}`
    ? F
    : never;

declare const flag: boolean;
type User = { id: string; role: string };
type Doc = { owner: string };
declare const check: (c: {
  inputs: { id: string };
}) => { principal: User } | false;
declare const load: (c: { inputs: { id: string } }) => Promise<{ doc: Doc }>;
declare const extract: (raw: { headers: { u?: string } }) => { user: User };
type Raw = { params: { id: string } };
type Extracted = { params: { id: string }; tenant: string };
declare const extractIn: (raw: Raw) => Extracted;
type In = { id: string };
type Out = { id: string; extra: number };
declare const sanitize: (u: In) => Out;
declare const redact: (u: { ok: boolean }) => { ok: boolean; at: number };
declare const tag: (c: { inputs: { id: string } }) => string;
declare const meta: (c: { inputs: { id: string } }) => { status: 201 };

const San = {
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
};
const Pre = { preAuthorize: () => true as const };
const Exec = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const Tail = { finalAuthorize: () => true as const, ...Exec };

describe('the rewrite each maybe-stage sentence names', () => {
  it('is the one tested below, per kind', () => {
    expectTypeOf<
      Fix<'finalAuthorize'>
    >().toEqualTypeOf<'branch inside it, (c) => (flag ? check(c) : true), or choose between two whole pipes'>();
    expectTypeOf<
      Fix<'loadResources'>
    >().toEqualTypeOf<'branch inside it, (c) => (flag ? load(c) : undefined), or choose between two whole pipes'>();
    expectTypeOf<
      MaybeMsg<'extractAmbient'>
    >().toEqualTypeOf<"extractAmbient may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes">();
    expectTypeOf<
      MaybeMsg<'extractInputs'>
    >().toEqualTypeOf<"extractInputs may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result type, as TypeScript may type flag ? x : y as the wider of the two: (raw: Raw): Extracted | Raw => (flag ? extract(raw) : raw), or choose between two whole pipes">();
    expectTypeOf<
      MaybeMsg<'sanitizeInputs'>
    >().toEqualTypeOf<"sanitizeInputs may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: choose between two whole pipes, or, after another sanitizer, branch inside it, declaring its result type, as TypeScript may type flag ? x : y as the wider of the two: (u: In): Out | In => (flag ? sanitize(u) : u)">();
    expectTypeOf<
      Fix<'redactResponse'>
    >().toEqualTypeOf<'branch inside it, (u) => (flag ? redact(u) : u), or choose between two whole pipes'>();
    expectTypeOf<
      Fix<'etag'>
    >().toEqualTypeOf<'branch inside it, (c) => (flag ? tag(c) : undefined), or choose between two whole pipes'>();
    expectTypeOf<
      Fix<'responseMeta'>
    >().toEqualTypeOf<'branch inside it, (c) => (flag ? meta(c) : {}), or choose between two whole pipes'>();
  });
});

describe('each rewrite compiles and types the stages after it', () => {
  it('an authorizer: (c) => (flag ? check(c) : true)', () => {
    const optional = HTPipe(
      San,
      {
        preAuthorize: (c: { inputs: { id: string } }) =>
          flag ? check(c) : true,
      },
      { finalAuthorize: (c: { principal?: User }) => !!c.principal },
      Exec
    );
    expectTypeOf<Msg<typeof optional>>().toEqualTypeOf<'ok'>();
    const required = HTPipe(
      San,
      {
        preAuthorize: (c: { inputs: { id: string } }) =>
          flag ? check(c) : true,
      },
      { finalAuthorize: (c: { principal: User }) => !!c.principal },
      Exec
    );
    expectTypeOf<
      Msg<typeof required>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.principal, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (principal?: …) and make finalAuthorize deny when it is missing">();
    const inferred = HTPipeWithInfer(
      San,
      { preAuthorize: (c) => (flag ? check(c) : true) },
      { finalAuthorize: (c) => ('principal' in c ? true : false) },
      Exec
    );
    toExpressHandler(inferred);
  });

  it('a loader: (c) => (flag ? load(c) : undefined)', () => {
    const optional = HTPipe(
      San,
      Pre,
      {
        loadResources: (c: { inputs: { id: string } }) =>
          flag ? load(c) : undefined,
      },
      { finalAuthorize: (c: { doc?: Doc }) => c.doc?.owner === 'x' },
      Exec
    );
    expectTypeOf<Msg<typeof optional>>().toEqualTypeOf<'ok'>();
    const required = HTPipe(
      San,
      Pre,
      {
        loadResources: (c: { inputs: { id: string } }) =>
          flag ? load(c) : undefined,
      },
      { finalAuthorize: (c: { doc: Doc }) => c.doc.owner === 'x' },
      Exec
    );
    expectTypeOf<
      Msg<typeof required>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.doc, but loadResources may return a result without it; declare it optional in finalAuthorize's context (doc?: …) and make finalAuthorize deny when it is missing">();
    const inferred = HTPipeWithInfer(
      San,
      Pre,
      { loadResources: (c) => (flag ? load(c) : undefined) },
      { finalAuthorize: (c) => ('doc' in c ? c.doc.owner === 'x' : false) },
      Exec
    );
    toExpressHandler(inferred);
  });

  it('extractAmbient: (raw): { user?: … } => (flag ? extract(raw) : {})', () => {
    const optional = HTPipe(
      {
        extractAmbient: (raw: { headers: { u?: string } }): { user?: User } =>
          flag ? extract(raw) : {},
      },
      San,
      Pre,
      {
        finalAuthorize: (c: { ambient: { user?: User } }) =>
          c.ambient.user?.role === 'admin',
      },
      Exec
    );
    expectTypeOf<Msg<typeof optional>>().toEqualTypeOf<'ok'>();
    const required = HTPipe(
      {
        extractAmbient: (raw: { headers: { u?: string } }): { user?: User } =>
          flag ? extract(raw) : {},
      },
      San,
      Pre,
      {
        finalAuthorize: (c: { ambient: { user: User } }) =>
          c.ambient.user.role === 'admin',
      },
      Exec
    );
    expectTypeOf<Msg<typeof required>>().not.toEqualTypeOf<'ok'>();
    const inferred = HTPipeWithInfer(
      {
        extractAmbient: (raw: { headers: { u?: string } }): { user?: User } =>
          flag ? extract(raw) : {},
      },
      San,
      Pre,
      { finalAuthorize: (c) => c.ambient.user?.role === 'admin' },
      Exec
    );
    toExpressHandler(inferred);
  });

  it('extractInputs: (raw: Raw): Extracted | Raw => (flag ? extract(raw) : raw)', () => {
    const optional = HTPipe(
      {
        extractInputs: (raw: Raw): Extracted | Raw =>
          flag ? extractIn(raw) : raw,
      },
      {
        sanitizeInputs: (u: { params: { id: string }; tenant?: string }) => ({
          id: u.params.id,
          tenant: u.tenant,
        }),
      },
      Pre,
      Tail
    );
    expectTypeOf<Msg<typeof optional>>().toEqualTypeOf<'ok'>();
    const required = HTPipe(
      {
        extractInputs: (raw: Raw): Extracted | Raw =>
          flag ? extractIn(raw) : raw,
      },
      {
        sanitizeInputs: (u: { params: { id: string }; tenant: string }) => ({
          id: u.params.id,
          tenant: u.tenant,
        }),
      },
      Pre,
      Tail
    );
    expectTypeOf<
      Msg<typeof required>
    >().toEqualTypeOf<"hipthrusts: sanitizeInputs reads unsafeInputs.tenant, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (tenant?: …) and handle the missing case">();
  });

  it('a later sanitizer: (u: In): Out | In => (flag ? sanitize(u) : u)', () => {
    const optional = HTPipe(
      San,
      { sanitizeInputs: (u: In): Out | In => (flag ? sanitize(u) : u) },
      Pre,
      {
        finalAuthorize: (c: { inputs: { extra?: number } }) =>
          c.inputs.extra !== 1,
      },
      Exec
    );
    expectTypeOf<Msg<typeof optional>>().toEqualTypeOf<'ok'>();
    const required = HTPipe(
      San,
      { sanitizeInputs: (u: In): Out | In => (flag ? sanitize(u) : u) },
      Pre,
      {
        finalAuthorize: (c: { inputs: { extra: number } }) =>
          c.inputs.extra !== 1,
      },
      Exec
    );
    expectTypeOf<Msg<typeof required>>().not.toEqualTypeOf<'ok'>();
    const inferred = HTPipeWithInfer(
      San,
      { sanitizeInputs: (u: In): Out | In => (flag ? sanitize(u) : u) },
      Pre,
      {
        finalAuthorize: (c) =>
          'extra' in c.inputs ? c.inputs.extra !== 1 : true,
      },
      Exec
    );
    toExpressHandler(inferred);
  });

  it('a redactor, an etag and a functional responseMeta', () => {
    const pipe = HTPipe(
      San,
      Pre,
      Tail,
      {
        redactResponse: (u: { ok: boolean }) => (flag ? redact(u) : u),
      },
      {
        etag: (c: { inputs: { id: string } }) => (flag ? tag(c) : undefined),
      },
      {
        responseMeta: (c: { inputs: { id: string } }) => (flag ? meta(c) : {}),
      }
    );
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
  });
});
