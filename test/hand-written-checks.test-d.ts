// A hand-written config given to a core entry point (withDefaultImplementations,
// executeHipthrustable) gets the checks HTPipe(config) makes, with the same
// sentences: before, it was checked per stage by the deps-met types, which
// accepted several configs HTPipe refuses (each of them passed a check at
// run time, or failed with a 500) and named a branded marker
// (HipDepNotMet<"execute", "user">) instead of a sentence. (An adapter takes
// only a pipe: the configs below that compile, given to an adapter as they
// are, are in test/refused/plain-config-at-adapter.test-d.ts; wrapped in
// defineExpressHandler, they compile.)
import { describe, expectTypeOf, it } from 'vitest';
import type { ConfigDepsMet } from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';

type Msg<T> = ConfigDepsMet<T> extends { hipthrusts_error: infer M } ? M : 'ok';

declare const n: number;
const Rest = {
  sanitizeInputs: (u: { query: { o?: string } }) => ({ o: u.query.o }),
  preAuthorize: () => true as const,
  finalAuthorize: () => true as const,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => ({ ok2: u.ok }),
};

describe('a hand-written config', () => {
  it('refuses an index-signature context', () => {
    const cfg = {
      ...Rest,
      preAuthorize: (c: Record<string, boolean>) => !c.blocked,
    };
    const m =
      "hipthrusts: preAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys preAuthorize reads (a context typed any opts out)" as const;
    expectTypeOf<Msg<typeof cfg>>().toEqualTypeOf<typeof m>();
  });
  it('refuses a key read as present that a result may lack', () => {
    const cfg = {
      ...Rest,
      loadResources: (): { principal: boolean } | {} => ({}),
      finalAuthorize: (c: { principal: boolean }) => !c.principal,
    };
    expectTypeOf<
      Msg<typeof cfg>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.principal, but loadResources may return a result without it; declare it optional in finalAuthorize's context (principal?: …) and make finalAuthorize deny when it is missing">();
  });
  it('refuses reading the inputs of a sanitizer that may return a falsy value', () => {
    // (the sentence said "the stages before finalAuthorize provide it as 0")
    const cfg = {
      ...Rest,
      sanitizeInputs: (u: unknown) => n && { dryRun: { locked: true } },
      finalAuthorize: (c: { inputs: { dryRun?: { locked?: boolean } } }) =>
        !c.inputs.dryRun?.locked,
    };
    expectTypeOf<
      Msg<typeof cfg>
    >().toEqualTypeOf<'hipthrusts: finalAuthorize reads ctx.inputs as an object, but sanitizeInputs may return 0, which the lifecycle passes on as ctx.inputs; return an object in every case'>();
  });
  it("checks a functional responseMeta's context", () => {
    const user = {
      ...Rest,
      responseMeta: (c: { user: { id: string } }) => ({
        headers: { 'x-u': c.user.id },
      }),
    };
    expectTypeOf<
      Msg<typeof user>
    >().toEqualTypeOf<'hipthrusts: responseMeta reads ctx.user, but no stage that runs before responseMeta provides it'>();
    const response = {
      ...Rest,
      responseMeta: (c: { response: { ok2: string } }) => ({
        headers: { 'x-u': c.response.ok2 },
      }),
    };
    expectTypeOf<
      Msg<typeof response>
    >().toEqualTypeOf<'hipthrusts: responseMeta reads ctx.response.ok2 as string, but the stages before responseMeta provide it as boolean'>();
    const ok = {
      ...Rest,
      responseMeta: (c: { response: { ok2: boolean }; ok: boolean }) => ({
        headers: { 'x-u': String(c.response.ok2 && c.ok) },
      }),
    };
    toExpressHandler(defineExpressHandler(ok));
  });
  it('names the stage and the key of an unprovided read in a sentence', () => {
    const cfg = {
      ...Rest,
      execute: (c: { user: { id: string } }) => ({ ok: c.user.id !== '' }),
    };
    expectTypeOf<
      Msg<typeof cfg>
    >().toEqualTypeOf<'hipthrusts: execute reads ctx.user, but no stage that runs before execute provides it'>();
  });
  it('refuses a key that is not a stage, and says where data goes', () => {
    // (1.4.0 ignored it; a misspelt stage is refused the same way, as the
    // check it was meant to add would be skipped)
    const cfg = { ...Rest, description: 'get thing' };
    expectTypeOf<
      Msg<typeof cfg>
    >().toEqualTypeOf<'hipthrusts: description is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse), or keep other data outside the stages: { note, handler }'>();
    const route = { description: 'get thing', handler: Rest };
    toExpressHandler(defineExpressHandler(route.handler));
  });
  it('compiles when HTPipe(config) does', () => {
    expectTypeOf<Msg<typeof Rest>>().toEqualTypeOf<'ok'>();
    toExpressHandler(defineExpressHandler(Rest));
    toExpressHandler(
      defineExpressHandler({
        ...Rest,
        loadResources: (): { principal: boolean } | {} => ({}),
        finalAuthorize: (c: { principal?: boolean }) => c.principal === true,
      })
    );
    toExpressHandler(
      defineExpressHandler({ ...Rest, execute: (c) => ({ ok: !!c.inputs }) })
    );
  });
});

describe('a define*Handler config', () => {
  it("refuses a stage that returns the lifecycle's reserved defer", () => {
    // (it compiled, and failed every request with a 500)
    // @ts-expect-error - hipthrusts: loadResources contributes ctx.defer, but that key is reserved by the lifecycle …
    defineExpressHandler({
      ...Rest,
      loadResources: () => ({ defer: 1 }),
    });
    // @ts-expect-error - hipthrusts: finalAuthorize contributes ctx.defer, but that key is reserved by the lifecycle …
    defineExpressHandler({
      ...Rest,
      finalAuthorize: () => ({ defer: 'x' }),
    });
    defineExpressHandler({ ...Rest, loadResources: () => ({ deferred: 1 }) });
    // (a stage returning a type parameter isn't checked: the lifecycle's
    // 500 still catches it. A generic function returns the pipe, which is
    // adapted where its types are concrete: adapting it inside is refused,
    // see test/refused/plain-config-at-adapter.test-d.ts)
    function loader<T extends object>(load: () => T) {
      return defineExpressHandler({ ...Rest, loadResources: () => load() });
    }
    toExpressHandler(loader(() => ({ doc: 1 })));
  });
});

describe('an extractAmbient that may return undefined', () => {
  it('names it, as it is ctx.ambient', () => {
    const cfg = {
      ...Rest,
      extractAmbient: () => (n ? { u: 1 } : undefined),
      preAuthorize: (c: { ambient: { u?: number } }) => !!c.ambient.u,
    };
    expectTypeOf<
      Msg<typeof cfg>
    >().toEqualTypeOf<'hipthrusts: preAuthorize reads ctx.ambient as an object, but extractAmbient may return undefined, which the lifecycle passes on as ctx.ambient; return an object in every case'>();
  });
});
