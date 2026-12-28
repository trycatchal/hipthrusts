// Helpers that store their result under a key the caller names type it by
// that key (Record<'doc', …>, not { [x: string]: … }), so the pipe can
// compose them: an index-signature result or context is refused.
import mongoose from 'mongoose';
import type { Model } from 'mongoose';
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer, LoadResources } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { FindScoped, htMongooseFactory } from '../src/mongoose.js';
import type { FindScopedOptions } from '../src/mongoose.js';
import { toExpressHandler } from '../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

class Thing {
  name = '';
}
const ThingModel = {} as unknown as Model<{ name: string }>;
const { PojoToDocument } = htMongooseFactory(mongoose);

const Head = {
  sanitizeInputs: (i: any) => ({ name: String(i?.body?.name) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
};

describe('PojoToDocument types its result by its key', () => {
  it('returns Record<key, instance>', () => {
    const frag = PojoToDocument('inputs', Thing, 'doc');
    expectTypeOf(frag.loadResources).returns.toEqualTypeOf<
      Record<'doc', Thing>
    >();
  });

  it('composes in HTPipeWithInfer at an adapter', () => {
    const pipe = HTPipeWithInfer(Head, PojoToDocument('inputs', Thing, 'doc'), {
      execute: (c) => c.doc.name,
      redactResponse: (r) => ({ name: r }),
    });
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
  });

  it('composes in HTPipe at an adapter', () => {
    const pipe = HTPipe(Head, PojoToDocument('inputs', Thing, 'doc'), {
      execute: (c: { doc: Thing }) => c.doc.name,
      redactResponse: (r: string) => ({ name: r }),
    });
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
  });

  it('a later stage reading a key it did not store is refused', () => {
    HTPipeWithInfer(Head, PojoToDocument('inputs', Thing, 'doc'), {
      // @ts-expect-error - nothing stored `other`
      execute: (c) => c.other.name,
      redactResponse: (r: unknown) => ({ r }),
    });
    const pipe = HTPipe(Head, PojoToDocument('inputs', Thing, 'doc'), {
      execute: (c: { other: Thing }) => c.other.name,
      redactResponse: (r: string) => ({ name: r }),
    });
    expectTypeOf<Msg<typeof pipe>>().not.toEqualTypeOf<'ok'>();
    // @ts-expect-error - nothing stored `other`
    toExpressHandler(pipe);
  });
});

const WithTenantScope = LoadResources((ctx: { inputs: unknown }) => ({
  queryScope: { tenant: 't1' } as Record<string, unknown>,
}));

describe('FindScoped types its rows by their key in every form', () => {
  it('no third argument: scopedDocs', () => {
    expectTypeOf(FindScoped(ThingModel).execute)
      .parameter(0)
      .toEqualTypeOf<Record<'scopedDocs', any[]>>();
  });
  it('a bare key', () => {
    expectTypeOf(FindScoped(ThingModel, undefined, 'things').execute)
      .parameter(0)
      .toEqualTypeOf<Record<'things', any[]>>();
  });
  it('options with a docsKey', () => {
    expectTypeOf(
      FindScoped(ThingModel, undefined, { docsKey: 'things', limit: 1 }).execute
    )
      .parameter(0)
      .toEqualTypeOf<Record<'things', any[]>>();
  });
  it('options without a docsKey: scopedDocs', () => {
    expectTypeOf(
      FindScoped(ThingModel, undefined, { sort: { createdAt: -1 }, limit: 100 })
        .execute
    )
      .parameter(0)
      .toEqualTypeOf<Record<'scopedDocs', any[]>>();
  });

  it('the docs example (options, no docsKey) composes at an adapter', () => {
    const pipe = HTPipeWithInfer(Head, WithTenantScope, {
      ...FindScoped(ThingModel, undefined, {
        sort: { createdAt: -1 },
        limit: 100,
      }),
      redactResponse: (rows) =>
        rows.map(({ name }: { name: string }) => ({ name })),
    });
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
  });

  it('a later stage reading the wrong key is refused', () => {
    HTPipeWithInfer(
      Head,
      WithTenantScope,
      FindScoped(ThingModel, undefined, { limit: 100 }),
      {
        // @ts-expect-error - the rows are under scopedDocs, not things
        finalAuthorize: (c) => c.things.length > 0,
        redactResponse: (rows: unknown) => ({ rows }),
      }
    );
    const pipe = HTPipe(
      Head,
      WithTenantScope,
      FindScoped(ThingModel, undefined, { limit: 100 }),
      {
        finalAuthorize: (c: { things: any[] }) => c.things.length > 0,
        redactResponse: (rows: unknown) => ({ rows }),
      }
    );
    expectTypeOf<Msg<typeof pipe>>().not.toEqualTypeOf<'ok'>();
    // @ts-expect-error - the rows are under scopedDocs, not things
    toExpressHandler(pipe);
  });

  it('an options value typed FindScopedOptions: scopedDocs', () => {
    const opts: FindScopedOptions = { sort: { createdAt: -1 }, limit: 100 };
    expectTypeOf(FindScoped(ThingModel, undefined, opts).execute)
      .parameter(0)
      .toEqualTypeOf<Record<'scopedDocs', any[]>>();
    const pipe = HTPipeWithInfer(
      Head,
      WithTenantScope,
      FindScoped(ThingModel, undefined, opts),
      {
        finalAuthorize: (c) => c.scopedDocs.length < 1000,
        redactResponse: (rows: unknown) => ({ rows }),
      }
    );
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
  });

  it('a helper forwarding a FindScopedOptions: scopedDocs', () => {
    const listThings = (opts: FindScopedOptions) =>
      FindScoped(ThingModel, undefined, opts);
    const pipe = HTPipe(Head, WithTenantScope, listThings({ limit: 10 }), {
      finalAuthorize: (c: { scopedDocs: any[] }) => c.scopedDocs.length < 1000,
      redactResponse: (rows: unknown) => ({ rows }),
    });
    expectTypeOf<Msg<typeof pipe>>().toEqualTypeOf<'ok'>();
    toExpressHandler(pipe);
  });

  it('a FindScopedOptions<K> whose docsKey is set: K', () => {
    const opts: FindScopedOptions<'things'> & { docsKey: 'things' } = {
      docsKey: 'things',
      limit: 1,
    };
    expectTypeOf(FindScoped(ThingModel, undefined, opts).execute)
      .parameter(0)
      .toEqualTypeOf<Record<'things', any[]>>();
  });

  it('a FindScopedOptions<K> whose docsKey may be missing is refused', () => {
    // (it may store under scopedDocs or under things: neither key can be
    // typed as set)
    const opts: FindScopedOptions<'things'> = { limit: 1 };
    // @ts-expect-error - No overload matches this call
    FindScoped(ThingModel, undefined, opts);
  });
});
