// hipthrusts/mongoose's dtoSchemaObj (mask a schema config to a DTO schema
// and wipe its defaults) on configs with arrays, and the DTO it gives used
// through SanitizeInputsWithMongoose.
import mongoose from 'mongoose';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { htMongooseFactory } from '../src/mongoose.js';
import { echoInputs, runExpress, stages } from './fixtures/helper-harness.js';

const ht = htMongooseFactory(mongoose);

// Each path of a schema (or a config) and the SchemaType mongoose made of it.
function instances(schemaOrConfig: any): Record<string, string> {
  const schema =
    schemaOrConfig instanceof mongoose.Schema
      ? schemaOrConfig
      : new mongoose.Schema(schemaOrConfig, { _id: false });
  const out: Record<string, string> = {};
  schema.eachPath((path, type) => {
    out[path] = type.instance;
  });
  return out;
}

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

  it('keeps a schema field that is named `default`', () => {
    const dto = ht.dtoSchemaObj({ default: Boolean, n: Number }, 'default,n');
    expect(dto).toEqual({ default: Boolean, n: Number });
    expect(instances(dto)).toEqual({ default: 'Boolean', n: 'Number' });
  });

  it('keeps a nested schema field that is named `default`', () => {
    const dto = ht.dtoSchemaObj({ meta: { default: String } }, 'meta');
    expect(dto).toEqual({ meta: { default: String } });
    expect(instances(dto)).toEqual({ 'meta.default': 'String' });
  });

  it('accepts a null in the config', () => {
    const config = { s: { type: String, enum: ['a', null] } };
    expect(() => new mongoose.Schema(config)).not.toThrow();
    expect(ht.dtoSchemaObj(config, 's')).toEqual(config);
  });

  it('keeps a `default` field inside a definition held by `type`', () => {
    const dto = ht.dtoSchemaObj(
      { sub: { type: { default: String }, default: () => ({}) } },
      'sub'
    );
    expect(dto).toEqual({ sub: { type: { default: String } } });
    const sub = new mongoose.Schema(dto).path('sub') as any;
    expect(sub.instance).toBe('Embedded');
    expect(instances(sub.schema)).toEqual({
      default: 'String',
      _id: 'ObjectId',
    });
  });

  it('keeps a `default` field whose value is an options object, wiping its option', () => {
    const dto = ht.dtoSchemaObj(
      { meta: { default: { type: String, default: 'x' } } },
      'meta'
    );
    expect(dto).toEqual({ meta: { default: { type: String } } });
    expect(instances(dto)).toEqual({ 'meta.default': 'String' });
    const path = new mongoose.Schema(dto).path('meta.default') as any;
    expect(path.defaultValue).toBeUndefined();
  });

  it('keeps a `default` field of an array element, and wipes an element option', () => {
    const dto = ht.dtoSchemaObj(
      {
        docs: [{ default: Number }],
        strs: [{ type: String, default: 'x' }],
        deep: [[{ default: Number }]],
        typed: { type: [{ default: Number }], default: [] },
      },
      'docs,strs,deep,typed'
    );
    expect(dto).toEqual({
      docs: [{ default: Number }],
      strs: [{ type: String }],
      deep: [[{ default: Number }]],
      typed: { type: [{ default: Number }] },
    });
    const schema = new mongoose.Schema(dto);
    for (const path of ['docs', 'typed']) {
      expect(instances((schema.path(path) as any).schema)).toEqual({
        default: 'Number',
        _id: 'ObjectId',
      });
    }
    expect(schema.path('strs').instance).toBe('Array');
    const strs = schema.path('strs') as any;
    expect((strs.embeddedSchemaType ?? strs.caster).instance).toBe('String');
  });

  it('keeps a field named `type`, wiping its option', () => {
    const dto = ht.dtoSchemaObj(
      {
        t: { type: { type: String, default: 'x' } },
        n: [{ type: { type: Number } }],
      },
      't,n'
    );
    expect(dto).toEqual({
      t: { type: { type: String } },
      n: [{ type: { type: Number } }],
    });
    const schema = new mongoose.Schema(dto);
    expect(schema.path('t.type').instance).toBe('String');
    expect(instances((schema.path('n') as any).schema)).toEqual({
      type: 'Number',
      _id: 'ObjectId',
    });
  });

  it('walks a Map `of`, keeping its `default` field and wiping its option', () => {
    const dto = ht.dtoSchemaObj(
      {
        m: { type: Map, of: { default: String }, default: {} },
        o: { type: Map, of: { type: String, default: 'x' } },
      },
      'm,o'
    );
    expect(dto).toEqual({
      m: { type: Map, of: { default: String } },
      o: { type: Map, of: { type: String } },
    });
    const schema = new mongoose.Schema(dto);
    expect(instances((schema.path('m.$*') as any).schema)).toEqual({
      default: 'String',
      _id: 'ObjectId',
    });
    expect(schema.path('o.$*').instance).toBe('String');
  });

  it('keeps Schema instances and other non-plain values as they are', () => {
    const sub = new mongoose.Schema({ a: { type: String, default: 'a' } });
    const at = new Date(0);
    const re = /^a/;
    const id = new mongoose.Types.ObjectId();
    const config = {
      subs: [{ type: sub, default: [] }],
      d: { type: Date, default: at },
      r: { type: String, match: re },
      o: { type: mongoose.Schema.Types.ObjectId, default: id },
    };
    const dto = ht.dtoSchemaObj(config, 'subs,d,r,o');
    expect(dto.subs[0].type).toBe(sub);
    expect(dto.r.match).toBe(re);
    expect(dto).toEqual({
      subs: [{ type: sub }],
      d: { type: Date },
      r: { type: String, match: re },
      o: { type: mongoose.Schema.Types.ObjectId },
    });
  });

  it('refuses a config whose `default` it cannot place', () => {
    const odd = Object.assign(function Odd() {}, { type: String });
    expect(() =>
      ht.dtoSchemaObj({ x: { type: odd, default: 'x' } }, 'x')
    ).toThrow(/dtoSchemaObj can't tell/);
    expect(() =>
      ht.dtoSchemaObj(
        { m: { type: Map, of: { type: { type: String }, default: String } } },
        'm'
      )
    ).toThrow(/dtoSchemaObj can't tell/);
  });

  it("reads an array's `of` by the element rules, not a Map's", () => {
    // A Map's `of` with a `type` key is refused above; an array's is an
    // element definition with a field named `type`, as mongoose reads it.
    const dto = ht.dtoSchemaObj(
      { a: { type: Array, of: { type: { type: String }, default: Number } } },
      'a'
    );
    expect(dto).toEqual({
      a: { type: Array, of: { type: { type: String }, default: Number } },
    });
    const schema = new mongoose.Schema(dto);
    expect(instances((schema.path('a') as any).schema)).toEqual({
      type: 'String',
      default: 'Number',
      _id: 'ObjectId',
    });
    for (const map of [Map, mongoose.Schema.Types.Map, 'Map', 'map']) {
      expect(() =>
        ht.dtoSchemaObj(
          { m: { type: map, of: { type: { type: String }, default: String } } },
          'm'
        )
      ).toThrow(/dtoSchemaObj can't tell/);
    }
  });

  it('refuses a SchemaType instance with a default, keeps one without', () => {
    const withDefault = new mongoose.Schema.Types.String('a', { default: 'x' });
    expect(() => ht.dtoSchemaObj({ a: withDefault }, 'a')).toThrow(
      /can't wipe the `default` of a SchemaType instance/
    );
    expect(() => ht.dtoSchemaObj({ n: { a: withDefault } }, 'n')).toThrow(
      /can't wipe the `default` of a SchemaType instance/
    );
    const plain = new mongoose.Schema.Types.String('a', {});
    expect(ht.dtoSchemaObj({ a: plain }, 'a').a).toBe(plain);
    const later = new mongoose.Schema.Types.String('a', {});
    later.default('q');
    expect(() => ht.dtoSchemaObj({ a: later }, 'a')).toThrow(
      /can't wipe the `default` of a SchemaType instance/
    );
  });

  it("keeps an array SchemaType instance whose only default is mongoose's []", () => {
    const arr = new mongoose.Schema.Types.Array('a', String);
    expect(ht.dtoSchemaObj({ a: arr }, 'a').a).toBe(arr);
    // (mongoose's typings name a third `string` parameter; at run time it
    // takes the path options, as SchemaType's constructor does)
    const ArrayType: any = mongoose.Schema.Types.Array;
    const withDefault = new ArrayType('a', String, { default: ['z'] });
    expect(() => ht.dtoSchemaObj({ a: withDefault }, 'a')).toThrow(
      /can't wipe the `default` of a SchemaType instance/
    );
    for (const later of [['z'], () => ['z']]) {
      const arr2 = new mongoose.Schema.Types.Array('a', String);
      arr2.default(later);
      expect(() => ht.dtoSchemaObj({ a: arr2 }, 'a')).toThrow(
        /can't wipe the `default` of a SchemaType instance/
      );
    }
  });

  it('refuses a config object that inherits its keys', () => {
    const a = Object.create({ type: String });
    a.default = 'x';
    expect(() => ht.dtoSchemaObj({ a }, 'a')).toThrow(
      /inherits keys from a prototype/
    );
    // a null-prototype object that only has a `constructor` named Object
    for (const constructor of [Object, { name: 'Object' }]) {
      const fake = Object.create(null);
      fake.constructor = constructor;
      fake.type = String;
      const b = Object.create(fake);
      b.default = 'x';
      expect(() => ht.dtoSchemaObj({ b }, 'b')).toThrow(
        /inherits keys from a prototype/
      );
    }
    const nested = Object.create({ type: String });
    expect(() => ht.dtoSchemaObj({ n: { m: nested } }, 'n')).toThrow(
      /inherits keys from a prototype/
    );
  });

  it('walks a definition made in another realm as mongoose reads it', () => {
    const config = vm.runInNewContext(
      "({ n: { default: { type: 'String' } }, d: { type: 'String', default: 'y' } })"
    );
    const dto = ht.dtoSchemaObj(config, 'n,d');
    expect(dto).toEqual({
      n: { default: { type: 'String' } },
      d: { type: 'String' },
    });
    const schema = new mongoose.Schema(dto);
    expect(schema.path('n.default').instance).toBe('String');
    expect((schema.path('d') as any).defaultValue).toBeUndefined();
  });

  it('the DTO rejects a wrong-typed or operator value at a nested `default` field', async () => {
    const factory = ht.documentFactoryFromForRequest(
      ht.dtoSchemaObj({ meta: { default: Number }, owner: String }, 'meta')
    );
    const fragment = stages(
      {
        sanitizeInputs: (raw: any) =>
          ht.SanitizeInputsWithMongoose(factory).sanitizeInputs(raw.body),
      },
      echoInputs
    );
    for (const value of ['abc', { $ne: null }, { $where: '1' }]) {
      const out = await runExpress(fragment, {
        body: { meta: { default: value } },
      });
      expect(out.status).toBe(422);
    }
    expect(
      await runExpress(fragment, { body: { meta: { default: 3 }, owner: 'x' } })
    ).toEqual({ status: 200, body: { inputs: { meta: { default: 3 } } } });
  });
});
