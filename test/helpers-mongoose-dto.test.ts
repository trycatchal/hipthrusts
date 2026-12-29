// hipthrusts/mongoose's dtoSchemaObj (mask a schema config to a DTO schema
// and wipe its defaults) on configs with arrays, and the DTO it gives used
// through SanitizeInputsWithMongoose.
import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';
import { htMongooseFactory } from '../src/mongoose.js';
import { runExpress, stages } from './fixtures/helper-harness.js';

const ht = htMongooseFactory(mongoose);

describe('dtoSchemaObj', () => {
  it('wipes the defaults of array elements, keeping their types', () => {
    const dto = ht.dtoSchemaObj(
      {
        tags: [{ type: String, default: 'x' }],
        nested: [{ label: { type: String, default: 'l' }, n: Number }],
        hidden: String,
      },
      'tags,nested'
    );
    expect(dto).toEqual({
      tags: [{ type: String }],
      nested: [{ label: { type: String }, n: Number }],
    });
  });

  it('keeps a Schema instance as is', () => {
    const sub = new mongoose.Schema({ a: { type: String, default: 'a' } });
    const dto = ht.dtoSchemaObj({ sub, other: String }, 'sub');
    expect(dto.sub).toBe(sub);
  });

  it('the DTO it gives drops unknown keys and fields outside the mask', async () => {
    const config = {
      title: { type: String, required: true },
      tags: [{ type: String, default: 'x' }],
      ownerId: String,
    };
    const factory = ht.documentFactoryFromForRequest(
      ht.dtoSchemaObj(config, 'title,tags')
    );
    const fragment = stages(
      {
        sanitizeInputs: (raw: any) =>
          ht.SanitizeInputsWithMongoose(factory).sanitizeInputs(raw.body),
      },
      { execute: (ctx: any) => ({ inputs: ctx.inputs }) }
    );
    const out = await runExpress(fragment, {
      body: { title: 't', tags: ['a'], ownerId: 'someone-else', isAdmin: true },
    });
    expect(out).toEqual({
      status: 200,
      body: { inputs: { title: 't', tags: ['a'] } },
    });
  });

  it('the DTO rejects an operator object where a string is expected', async () => {
    const factory = ht.documentFactoryFromForRequest(
      ht.dtoSchemaObj({ title: { type: String, required: true } }, 'title')
    );
    const fragment = stages({
      sanitizeInputs: (raw: any) =>
        ht.SanitizeInputsWithMongoose(factory).sanitizeInputs(raw.body),
    });
    for (const title of [{ $ne: null }, { $where: '1' }]) {
      expect((await runExpress(fragment, { body: { title } })).status).toBe(
        422
      );
    }
  });

  // BUG (security, fix in a follow-up): dtoSchemaObj drops every key named
  // `default`, also a schema field of that name. At the top level the field
  // is lost; as the only key of a nested object it leaves `{}`, a Mixed path
  // that takes any value.
  it.fails('keeps a schema field that is named `default`', () => {
    const dto = ht.dtoSchemaObj({ default: Boolean, n: Number }, 'default,n');
    expect(dto).toEqual({ default: Boolean, n: Number });
  });

  it.fails('keeps a nested schema field that is named `default`', () => {
    const dto = ht.dtoSchemaObj({ meta: { default: String } }, 'meta');
    expect(new mongoose.Schema(dto).path('meta.default')?.instance).toBe(
      'String'
    );
  });

  // BUG: dtoSchemaObj throws a TypeError on a null anywhere in the config (e.g. `enum: ['a', null]`).
  it.fails('accepts a null in the config', () => {
    const config = { s: { type: String, enum: ['a', null] } };
    expect(() => new mongoose.Schema(config)).not.toThrow();
    expect(ht.dtoSchemaObj(config, 's')).toEqual(config);
  });
});
