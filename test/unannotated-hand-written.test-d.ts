// An unannotated stage in a hand-written config given to an adapter (a
// literal, `{ ...pipe, finalAuthorize: (c) => … }` included) is typed by
// the adapter's shape. That shape typed it any, so nothing it read was
// checked: `{ ...Pipe, finalAuthorize: (c) => c.doc?.ownerId !== 'mallory' }`
// compiled, and passed everyone, as no stage loads a doc. It is now a type
// with no keys, whose name is the sentence: reading from it is an error
// that says to annotate the stage, or to use HTPipeWithInfer or a
// define*Handler helper, which infer it. (The valid code this refuses is
// kept in test/refused/unannotated-hand.test-d.ts.)
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../src/index.js';
import type { HipUnannotatedContext } from '../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../src/express.js';
import { toHonoHandler } from '../src/hono.js';
import { toTrpcProcedure } from '../src/trpc.js';

type Doc = { ownerId: string };
const Pipe = HTPipe(
  {
    sanitizeInputs: (u: { params: { id?: string } }) => ({
      id: String(u.params.id),
    }),
  },
  { preAuthorize: () => true, finalAuthorize: () => true },
  { execute: () => ({ ok: 1 }), redactResponse: (u: { ok: number }) => u }
);
type Sentence<K extends string> =
  HipUnannotatedContext<`hipthrusts: ${K}'s parameter has no type annotation, and an adapter doesn't infer the stages of a handler written as an object: annotate it, (c: { … }) => …, or build the handler with HTPipeWithInfer(pipe, { … }), which infers them, or with the adapter's define*Handler helper`>;

describe('an unannotated stage of a config given to an adapter', () => {
  it('is typed by the sentence, so a read is an error', () => {
    toExpressHandler({
      ...Pipe,
      finalAuthorize: (c) => {
        expectTypeOf(c).toEqualTypeOf<Sentence<'finalAuthorize'>>();
        // @ts-expect-error Property 'doc' does not exist on type 'HipUnannotatedContext<"hipthrusts: finalAuthorize's parameter has no type annotation, …">'
        return c.doc?.ownerId !== 'mallory';
      },
    });
    toExpressHandler({
      sanitizeInputs: (u: { query: { o?: string } }) => ({ o: u.query.o }),
      // @ts-expect-error Property 'ambient' does not exist on type 'HipUnannotatedContext<…>'
      preAuthorize: (c) => !c.ambient.user.banned,
      finalAuthorize: () => true,
      // @ts-expect-error Property 'inputs' does not exist on type 'HipUnannotatedContext<…>'
      execute: (c) => ({ who: c.inputs.nope.toUpperCase() }),
      redactResponse: (u) => u,
    });
  });
  it('gets the sentence for every stage, method shorthand and responseMeta too', () => {
    toExpressHandler({
      extractAmbient(raw) {
        expectTypeOf(raw).toEqualTypeOf<Sentence<'extractAmbient'>>();
        return {};
      },
      sanitizeInputs(u) {
        expectTypeOf(u).toEqualTypeOf<Sentence<'sanitizeInputs'>>();
        return {};
      },
      preAuthorize: () => true,
      loadResources(c) {
        expectTypeOf(c).toEqualTypeOf<Sentence<'loadResources'>>();
        return {};
      },
      finalAuthorize: () => true,
      etag(c) {
        expectTypeOf(c).toEqualTypeOf<Sentence<'etag'>>();
        return 'v1';
      },
      execute: () => ({ ok: 1 }),
      redactResponse(u, c) {
        expectTypeOf(u).toEqualTypeOf<
          Sentence<'redactResponse'> | null | undefined
        >();
        expectTypeOf(c).toEqualTypeOf<Sentence<'redactResponse'> | undefined>();
        return {};
      },
      responseMeta: (c) => {
        expectTypeOf(c).toEqualTypeOf<Sentence<'responseMeta'>>();
        return {};
      },
    });
  });
  it('is the same at every adapter', () => {
    toHonoHandler({
      ...Pipe,
      // @ts-expect-error Property 'doc' does not exist on type 'HipUnannotatedContext<…>'
      finalAuthorize: (c) => c.doc !== undefined,
    });
    toTrpcProcedure({
      ...Pipe,
      // @ts-expect-error Property 'doc' does not exist on type 'HipUnannotatedContext<…>'
      finalAuthorize: (c) => c.doc !== undefined,
    });
  });
  it('compiles annotated, and with the helpers the sentence names', () => {
    toExpressHandler({
      ...Pipe,
      loadResources: (): { doc: Doc | null } => ({ doc: null }),
      finalAuthorize: (c: { doc: Doc | null }) => c.doc?.ownerId !== 'mallory',
      // (a redactor that takes a value execute may return as null)
      execute: (): { ok: number } | null => null,
      redactResponse: (u: { ok: number } | null) => u ?? { ok: 0 },
    });
    toExpressHandler(
      HTPipeWithInfer(Pipe, {
        loadResources: (): { doc: Doc | null } => ({ doc: null }),
        finalAuthorize: (c) => c.doc?.ownerId !== 'mallory',
      })
    );
    toExpressHandler(
      defineExpressHandler({
        sanitizeInputs: (u: { query: { o?: string } }) => ({ o: u.query.o }),
        preAuthorize: (c) => c.inputs.o !== 'x',
        finalAuthorize: () => true,
        execute: (c) => ({ o: c.inputs.o }),
        redactResponse: (u) => u,
      })
    );
  });
});
