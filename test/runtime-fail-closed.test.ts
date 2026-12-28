// Run-time checks for what the types already refuse (or can't see), for
// plain-JS callers, casts and values whose type hides what they are:
// - HTPipe, HTPipeWithInfer, finishPipe and every adapter throw a
//   TypeError for an argument that isn't a fragment: null or undefined, a
//   key that is neither a stage nor responseMeta, a stage that isn't a
//   function (undefined is no stage, as the types take it), a
//   responseMeta that is neither an object nor a function (or an array);
// - an authorization stage passes only with true or a plain object, and
//   denies with a falsy value; anything else is a 500: a truthy string or
//   number or a function (which denied), a class instance with methods or
//   getters, or a Date (which passed, with their own keys spread into the
//   context);
// - a stage result the lifecycle spreads (a loader's, a chained
//   extractor's, the handler extractInputs an adapter composes with its
//   baseline) must be a plain object or falsy, else a 500 naming the stage:
//   spreading a class instance keeps only its own keys, not its getters.
// "Plain" includes a null-prototype object, one from another realm (a vm
// context) and a class instance whose data is all own fields (its
// prototypes hold nothing but `constructor`), whose spread loses nothing.
// execute's result is the response, and isn't checked.
import express from 'express';
import fastify from 'fastify';
import { Hono } from 'hono';
import { NextRequest } from 'next/server';
import type { AddressInfo } from 'node:net';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  executeHipthrustable,
  finishPipe,
  HipBadInputs,
  HipInternal,
  HTPipe,
  HTPipeWithInfer,
  UNSAFE_SLICES,
  withDefaultImplementations,
} from '../src/index.js';
import { toExpressHandler } from '../src/express.js';
import { toFastifyHandler } from '../src/fastify.js';
import { toHonoHandler } from '../src/hono.js';
import { toNextHandler } from '../src/next.js';
import { toTrpcProcedure } from '../src/trpc.js';

const Full = {
  sanitizeInputs: () => ({ id: 'x' }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: unknown) => u,
};
const loose = (x: unknown): any => x;
// (each call below is refused by the types; the casts run it as written)
const pipeOf = loose(HTPipe);
const inferOf = loose(HTPipeWithInfer);

// GET path on a real express server.
async function get(app: express.Express, path: string) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function runCore(handler: unknown, raw: unknown = {}) {
  try {
    return {
      ok: await executeHipthrustable(
        withDefaultImplementations(handler as any),
        raw
      ),
    };
  } catch (error) {
    return { error };
  }
}
async function internalReason(handler: unknown) {
  const { error } = await runCore(handler);
  expect(error).toBeInstanceOf(HipInternal);
  return ((error as HipInternal).detail as { reason: string }).reason;
}

class Session {
  constructor(public userId: string) {}
  get role() {
    return 'admin';
  }
}
// (all of their data is own fields: spreading one loses nothing)
class Bag {
  constructor(public post: { id: string }) {}
}
class Sess {
  constructor(public id = 's') {}
}
class SubSess extends Sess {}
// (a method on the prototype: spreading one loses it)
class Doc {
  constructor(public id: string) {}
  save() {
    return this.id;
  }
}
// (an own field, but not enumerable: spreading one loses it)
class HiddenBag {
  declare post: { id: string };
  constructor(post: { id: string }) {
    Object.defineProperty(this, 'post', { value: post, enumerable: false });
  }
}
// a responseMeta that reads its status and headers through getters
class MetaWithGetters {
  get status() {
    return 201;
  }
  get headers() {
    return { 'x-meta': 'getter' };
  }
}
// a plain object made in another realm
const foreign = (source: string): object => vm.runInNewContext(source);

describe('HTPipe and HTPipeWithInfer check each argument at run time', () => {
  it('throw for a null or undefined argument, naming it', () => {
    expect(() => pipeOf(Full, undefined)).toThrow(
      new TypeError(
        "hipthrusts: HTPipe's argument 2 is undefined, not a fragment (an object of stages); hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes"
      )
    );
    expect(() => inferOf(null, Full)).toThrow(
      "hipthrusts: HTPipeWithInfer's argument 1 is null, not a fragment"
    );
    // (it used to drop a falsy fragment's absence silently in some
    // positions, and throw a bare TypeError in others)
    expect(() => pipeOf(Full, Full, undefined)).toThrow(
      "HTPipe's argument 3 is undefined"
    );
  });

  it('throw for a key that is neither a stage nor responseMeta', () => {
    expect(() =>
      pipeOf(Full, { finalAuthorise: () => false, responseMeta: {} })
    ).toThrow(
      new TypeError(
        'hipthrusts: HTPipe\'s argument 2 has the key "finalAuthorise", which is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?'
      )
    );
    expect(() => inferOf(Full, { note: 'x' })).toThrow(
      new TypeError(
        'hipthrusts: HTPipeWithInfer\'s argument 2 has the key "note", which is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse), or keep other data outside the stages: { note, handler }'
      )
    );
  });

  it('throw for an adapter option used as a key, saying where it goes', () => {
    // (finally used to get "did you mean finalAuthorize?", which made an
    // authorizer that denies everyone)
    expect(() => pipeOf(Full, { finally: () => {} })).toThrow(
      new TypeError(
        'hipthrusts: HTPipe\'s argument 2 has the key "finally", which is an adapter option, not a stage: pass it as the adapter\'s second argument, as toExpressHandler(pipe, { finally })'
      )
    );
    for (const [key, adapter] of [
      ['onError', 'toExpressHandler'],
      ['afterResponse', 'toExpressHandler'],
      ['scheduleAfterResponse', 'toExpressHandler'],
      ['delegateErrors', 'toExpressHandler'],
      ['allowMalformedBody', 'toHonoHandler'],
      ['gatherContext', 'toNextHandler'],
    ]) {
      expect(() => pipeOf(Full, { [key]: () => {} })).toThrow(
        `has the key "${key}", which is an adapter option, not a stage: pass it as the adapter's second argument, as ${adapter}(pipe, { ${key} })`
      );
    }
    expect(() =>
      toExpressHandler(loose({ ...Full, onError: () => {} }))
    ).toThrow(
      'hipthrusts: toExpressHandler\'s handler has the key "onError", which is an adapter option, not a stage'
    );
  });

  it("suggest the closest stage, by the types' rule", () => {
    const suggested: Array<[string, string | undefined]> = [
      ['loadResource', 'loadResources'],
      ['Execute', 'execute'],
      ['pre_authorize', 'preAuthorize'],
      ['execut', 'execute'],
      ['responsemeta', 'responseMeta'],
      ['sanitise', 'sanitizeInputs'],
      // (equal to sanitizeInputs only with s read as z: no shared prefix)
      ['zanitizeInputs', 'sanitizeInputs'],
      // (shares only "exec", under 5 letters: no guess)
      ['exectue', undefined],
      ['etags', undefined],
    ];
    for (const [key, closest] of suggested) {
      expect(() => pipeOf(Full, { [key]: () => true })).toThrow(
        closest
          ? `which is not a stage or responseMeta, so it would be ignored; did you mean ${closest}?`
          : 'which is not a stage or responseMeta, so it would be ignored; check its spelling'
      );
    }
  });

  it('throw for a stage that is not a function', () => {
    expect(() => pipeOf(Full, { preAuthorize: null })).toThrow(
      new TypeError(
        "hipthrusts: HTPipe's argument 2's preAuthorize is null, not a function; a stage is a function (leave the key out, or set it to undefined, for no preAuthorize stage)"
      )
    );
    expect(() => pipeOf({ ...Full, finalAuthorize: true })).toThrow(
      "HTPipe's argument 1's finalAuthorize is a boolean, not a function"
    );
    expect(() => pipeOf(Full, { etag: 'v1' })).toThrow(
      "HTPipe's argument 2's etag is a string, not a function"
    );
    expect(() => pipeOf(Full, { execute: { run: () => 1 } })).toThrow(
      "HTPipe's argument 2's execute is a plain object, not a function"
    );
  });

  it('throw for a responseMeta that is neither an object nor a function', () => {
    expect(() => pipeOf(Full, { responseMeta: 201 })).toThrow(
      "hipthrusts: HTPipe's argument 2's responseMeta is a number; responseMeta is an object ({ status, headers }) or a function of the final context that returns one"
    );
    expect(() => pipeOf(Full, { responseMeta: null })).toThrow(
      'responseMeta is null; responseMeta is an object'
    );
  });

  it('throw for a responseMeta that is an array', () => {
    expect(() => pipeOf(Full, { responseMeta: [] })).toThrow(
      new TypeError(
        "hipthrusts: HTPipe's argument 2's responseMeta is an array; responseMeta is an object ({ status, headers }) or a function of the final context that returns one"
      )
    );
    expect(() =>
      toExpressHandler(loose({ ...Full, responseMeta: [] }))
    ).toThrow("toExpressHandler's handler's responseMeta is an array");
    // (any other object passes: the adapters read its status and headers,
    // and never spread it)
    for (const meta of [
      foreign('({ status: 201 })'),
      Object.assign(Object.create(null), { status: 201 }),
      new Sess(),
      new Doc('d'),
      new MetaWithGetters(),
      Object.create({ status: 201 }),
    ]) {
      expect(() => pipeOf(Full, { responseMeta: meta })).not.toThrow();
    }
  });

  it('throw for a static responseMeta that is a thenable or a slotted built-in', () => {
    // (each is an object whose status and headers the adapters can't read,
    // so it was ignored: a Cache-Control: no-store it meant to set dropped)
    const refused: Array<[string, () => object]> = [
      ['a Promise or other thenable', () => Promise.resolve({ status: 201 })],
      [
        'a Promise or other thenable',
        () => ({ then: (r: (v: unknown) => void) => r({}) }),
      ],
      // (a real Promise whose `then` an own property shadows: still a
      // Promise by its brand)
      ['a Promise', () => Object.assign(Promise.resolve({}), { then: 1 })],
      ['a Map', () => new Map([['status', 201]])],
      ['a Set', () => new Set()],
      ['a WeakMap', () => new WeakMap()],
      ['a WeakSet', () => new WeakSet()],
      ['a Date', () => new Date(0)],
      ['a RegExp', () => /x/],
      ['a Number', () => new Number(5)],
      ['a String', () => new String('no-store')],
      ['a Boolean', () => new Boolean(true)],
      ['a Symbol', () => Object(Symbol('s'))],
      ['a BigInt', () => Object(BigInt(1))],
      ['an ArrayBuffer', () => new ArrayBuffer(1)],
      ['a Float64Array', () => new Float64Array(1)],
      ['a Uint8Array', () => new Uint8Array(1)],
      ['a DataView', () => new DataView(new ArrayBuffer(1))],
      ['a Map', () => foreign('new Map()')],
      // (a Map whose prototype was replaced: still a Map by its slot)
      [
        'a plain object',
        () => Object.setPrototypeOf(new Map(), Object.prototype),
      ],
    ];
    for (const [described, meta] of refused) {
      expect(() => pipeOf(Full, { responseMeta: meta() })).toThrow(
        new TypeError(
          `hipthrusts: HTPipe's argument 2's responseMeta is ${described}; responseMeta is an object ({ status, headers }) or a function of the final context that returns one`
        )
      );
      expect(() =>
        toExpressHandler(loose({ ...Full, responseMeta: meta() }))
      ).toThrow(`toExpressHandler's handler's responseMeta is ${described};`);
    }
    // (a function's result isn't checked here: it runs per request)
    expect(() => pipeOf(Full, { responseMeta: () => new Map() })).not.toThrow();
  });

  it('accept fragments, stages set to undefined, and both responseMeta forms', async () => {
    const pipe = HTPipe(
      Full,
      // (undefined is no stage, as the types take it: Full's stays)
      { preAuthorize: undefined },
      { responseMeta: { status: 201 } },
      { responseMeta: () => ({ status: 202 }), etag: () => 'v' }
    );
    expect(typeof pipe.preAuthorize).toBe('function');
    expect((await runCore(pipe)).ok?.response).toEqual({ ok: true });
    // (a class instance's prototype stages are not its own keys)
    class Frag {
      preAuthorize() {
        return true;
      }
    }
    expect(() => pipeOf(Full, new Frag())).not.toThrow();
  });

  it('finishPipe checks its pipe and its handler under their own names', () => {
    expect(() => loose(finishPipe)(Full, { execute: 'x' })).toThrow(
      "hipthrusts: finishPipe's handler's execute is a string, not a function"
    );
    expect(() => loose(finishPipe)(undefined, Full)).toThrow(
      new TypeError(
        "hipthrusts: finishPipe's pipe is undefined: check that the pipe is exported and imported where it is used (an import cycle can leave it undefined)"
      )
    );
    // (a handler is a fragment, as an HTPipe argument is)
    expect(() => loose(finishPipe)(Full, null)).toThrow(
      "hipthrusts: finishPipe's handler is null, not a fragment"
    );
  });
});

describe('the adapters check the handler they get', () => {
  const bad: Array<[string, unknown, string]> = [
    [
      'undefined',
      undefined,
      'handler is undefined: check that the pipe is exported and imported where it is used (an import cycle can leave it undefined)$',
    ],
    [
      'a misspelt stage key',
      { ...Full, finalAuthorise: () => false },
      'handler has the key "finalAuthorise", which is not a stage or responseMeta',
    ],
    ['null', null, 'handler is null, not a pipe (an object of stages)$'],
    [
      'a stage that is not a function',
      { ...Full, loadResources: 'doc' },
      "handler's loadResources is a string, not a function",
    ],
  ];
  const adapters: Array<[string, (h: any) => unknown]> = [
    ['toExpressHandler', (h) => toExpressHandler(h)],
    ['toHonoHandler', (h) => toHonoHandler(h)],
    ['toFastifyHandler', (h) => toFastifyHandler(h)],
    ['toNextHandler', (h) => toNextHandler(h)],
    ['toTrpcProcedure', (h) => toTrpcProcedure(h)],
  ];
  for (const [adapter, adapt] of adapters)
    for (const [what, handler, text] of bad)
      it(`${adapter} throws for ${what}`, () => {
        expect(() => adapt(handler)).toThrow(
          new RegExp(
            `^hipthrusts: ${adapter}'s ${text.replace(/[()]/g, '\\$&')}`
          )
        );
      });
  for (const [adapter, adapt] of adapters)
    it(`${adapter} accepts a pipe`, () => {
      expect(() => adapt(HTPipe(Full))).not.toThrow();
    });
});

describe('an authorization result that is neither true, falsy nor a plain object is a 500', () => {
  const notAPass: Array<[string, () => unknown, string]> = [
    ['a truthy string', () => 'yes', 'a string'],
    ['a number', () => 1, 'a number'],
    ['a function', () => () => true, 'a function'],
    ['a class instance', () => new Session('u1'), 'an instance of Session'],
    ['a Date', () => new Date(0), 'a Date'],
    ['a RegExp', () => /x/, 'a RegExp'],
    ['an instance with a method', () => new Doc('d'), 'an instance of Doc'],
    ['a Date from another realm', () => foreign('new Date(0)'), 'a Date'],
  ];
  for (const [name, result, described] of notAPass) {
    it(`preAuthorize returning ${name}`, async () => {
      const reason = await internalReason({
        ...Full,
        preAuthorize: result,
      });
      expect(reason).toMatch(`hipthrusts: preAuthorize returned ${described}`);
    });
    it(`finalAuthorize returning ${name}, and in a composed one`, async () => {
      expect(
        await internalReason({ ...Full, finalAuthorize: async () => result() })
      ).toMatch(`hipthrusts: finalAuthorize returned ${described}`);
      expect(
        await internalReason(
          HTPipe(Full, { finalAuthorize: () => true }, {
            finalAuthorize: result,
          } as any)
        )
      ).toMatch(`hipthrusts: finalAuthorize returned ${described}`);
    });
  }

  it('says how to fix it', async () => {
    expect(await internalReason({ ...Full, preAuthorize: () => 'ok' })).toBe(
      'hipthrusts: preAuthorize returned a string; an authorization stage returns true or a plain object of context keys to allow, and false (or another falsy value) to deny'
    );
    expect(
      await internalReason({
        ...Full,
        finalAuthorize: () => new Session('u'),
      })
    ).toBe(
      "hipthrusts: finalAuthorize returned an instance of Session, not a plain object; the lifecycle spreads an authorization stage's object into the context, which keeps only an object's own enumerable keys (not a class's getters and methods), so return true, false, or a plain object of context keys, such as { key: value }"
    );
  });

  it('falsy values deny, and true and plain objects pass', async () => {
    for (const denial of [false, null, undefined, '', 0, 0n, NaN]) {
      const { error } = await runCore({ ...Full, preAuthorize: () => denial });
      expect((error as { kind?: string }).kind).toBe('forbidden');
    }
    let seen: any;
    const { ok } = await runCore({
      ...Full,
      preAuthorize: () => ({ user: 'u' }),
      finalAuthorize: () => Object.assign(Object.create(null), { t: 1 }),
      execute: (c: any) => {
        seen = c;
        return 1;
      },
    });
    expect(ok?.response).toBe(1);
    expect([seen.user, seen.t]).toEqual(['u', 1]);
  });

  it('objects whose spread loses nothing pass: from another realm, frozen, or own fields only', async () => {
    let seen: any;
    const { ok } = await runCore({
      ...Full,
      preAuthorize: () => foreign('({ user: "u" })'),
      finalAuthorize: () => new Bag({ id: 'p1' }),
      execute: (c: any) => {
        seen = c;
        return 1;
      },
    });
    expect(ok?.response).toBe(1);
    expect([seen.user, seen.post]).toEqual(['u', { id: 'p1' }]);
    for (const pass of [
      () => Object.freeze({ a: 1 }),
      () => new Sess(),
      () => new SubSess(),
      () => foreign('Object.create(null)'),
    ]) {
      const { ok: passed } = await runCore({ ...Full, finalAuthorize: pass });
      expect(passed?.response).toEqual({ ok: true });
    }
  });

  it('an instance with a non-enumerable own field is a 500: the spread would drop it', async () => {
    expect(
      await internalReason({
        ...Full,
        finalAuthorize: () => new HiddenBag({ id: 'p1' }),
      })
    ).toBe(
      "hipthrusts: finalAuthorize returned an instance of HiddenBag; the lifecycle spreads an authorization stage's object into the context, which keeps only an object's own enumerable keys and would drop its non-enumerable own key post, so return true, false, or a plain object of context keys, such as { key: value }"
    );
    expect(
      await internalReason({
        ...Full,
        loadResources: () => new HiddenBag({ id: 'p1' }),
      })
    ).toBe(
      "hipthrusts: loadResources returned an instance of HiddenBag; the lifecycle spreads loadResources's result into the context, which keeps only an object's own enumerable keys and would drop its non-enumerable own key post, so return a plain object, such as { key: value }, or a falsy value for nothing"
    );
  });

  it('a plain object with a non-enumerable own key is a 500 too: the spread would drop it', async () => {
    const hidden = () =>
      Object.defineProperty({}, 'doc', { value: { id: 'd1' } });
    for (const stage of ['loadResources', 'finalAuthorize'] as const) {
      const reason = await internalReason({ ...Full, [stage]: hidden });
      expect(reason).toMatch(
        `hipthrusts: ${stage} returned an object with a non-enumerable own key (doc); the lifecycle spreads `
      );
      expect(reason).toMatch(
        "which keeps only an object's own enumerable keys and would drop its non-enumerable own key doc, so return "
      );
      const nullProto = () =>
        Object.defineProperty(Object.create(null), Symbol.for('t'), {
          value: 1,
        });
      const symReason = await internalReason({ ...Full, [stage]: nullProto });
      expect(symReason).toMatch(
        `hipthrusts: ${stage} returned an object with a non-enumerable own key (Symbol(t)); the lifecycle spreads `
      );
      expect(symReason).toMatch(
        'would drop its non-enumerable own key Symbol(t), so return '
      );
    }
  });

  it('ordinary plain objects, null-prototype objects and JSON.parse results still pass, symbol keys included', async () => {
    const sym = Symbol('s');
    for (const stage of ['loadResources', 'finalAuthorize'] as const) {
      for (const make of [
        () => ({ doc: 1 }),
        () => ({ doc: 1, [sym]: 2 }),
        () => Object.assign(Object.create(null), { doc: 1 }),
        () => JSON.parse('{"doc":1}'),
      ]) {
        let seen: any;
        const { ok } = await runCore({
          ...Full,
          [stage]: make,
          execute: (c: any) => {
            seen = c;
            return 1;
          },
        });
        expect(ok?.response).toBe(1);
        expect(seen.doc).toBe(1);
      }
    }
  });
});

describe('a stage result the lifecycle spreads must be a plain object or falsy', () => {
  const notPlain: Array<[string, () => unknown, string]> = [
    ['a class instance', () => new Session('u1'), 'an instance of Session'],
    ['a Date', () => new Date(0), 'a Date'],
    ['a Map', () => new Map([['doc', 1]]), 'a Map'],
    ['an array', () => [{ doc: 1 }], 'an array'],
    ['a string', () => 'doc', 'a string'],
    ['an instance with a method', () => new Doc('d'), 'an instance of Doc'],
    ['an array from another realm', () => foreign('[{ doc: 1 }]'), 'an array'],
  ];
  for (const [name, result, described] of notPlain) {
    it(`loadResources returning ${name} is a 500 naming it`, async () => {
      expect(
        await internalReason({ ...Full, loadResources: async () => result() })
      ).toBe(
        `hipthrusts: loadResources returned ${described}, not a plain object; the lifecycle spreads loadResources's result into the context, which keeps only an object's own enumerable keys (not a class's getters and methods), so return a plain object, such as { key: value }, or a falsy value for nothing`
      );
    });
    it(`a composed loadResources, extractAmbient or extractInputs returning ${name}`, async () => {
      for (const side of ['left', 'right'] as const) {
        const two = (stage: string, value: () => unknown) =>
          side === 'left'
            ? pipeOf(Full, { [stage]: value }, { [stage]: () => ({}) })
            : pipeOf(Full, { [stage]: () => ({}) }, { [stage]: value });
        expect(await internalReason(two('loadResources', result))).toMatch(
          `hipthrusts: loadResources returned ${described}, not a plain object`
        );
        expect(await internalReason(two('extractAmbient', result))).toMatch(
          `hipthrusts: extractAmbient returned ${described}, not a plain object`
        );
        if (described === 'an array' || described === 'a string') {
          // A JSON-shaped value: a handler that hands the body through lets
          // the client pick it, so it's the client's bad input (422), with
          // the sentence kept server-side as the cause.
          const { error } = await runCore(two('extractInputs', result));
          expect(error).toBeInstanceOf(HipBadInputs);
          expect((error as HipBadInputs).message).toBe(
            'User input sanitization failure'
          );
          expect(((error as Error).cause as Error).message).toMatch(
            `hipthrusts: extractInputs returned ${described}, not a plain object`
          );
        } else {
          // (an input stage's throw is a 422, but this is no input problem)
          expect(await internalReason(two('extractInputs', result))).toMatch(
            `hipthrusts: extractInputs returned ${described}, not a plain object`
          );
        }
      }
    });
  }

  it('a plain, null-prototype or falsy result is still spread or skipped', async () => {
    for (const none of [undefined, null, false, 0, '']) {
      const { ok } = await runCore({ ...Full, loadResources: () => none });
      expect(ok?.response).toEqual({ ok: true });
    }
    let seen: any;
    const { ok } = await runCore(
      HTPipe(
        Full,
        { loadResources: () => ({ a: 1 }) },
        { loadResources: () => Object.assign(Object.create(null), { b: 2 }) },
        {
          execute: (c: any) => {
            seen = c;
            return 1;
          },
        }
      )
    );
    expect(ok?.response).toBe(1);
    expect([seen.a, seen.b]).toEqual([1, 2]);
  });

  it('a plain object from another realm, or an instance whose data is all own fields, is spread', async () => {
    let seen: any;
    const { ok } = await runCore(
      HTPipe(
        Full,
        { loadResources: () => foreign('({ a: 1 })') },
        { loadResources: () => new Bag({ id: 'p1' }) },
        { loadResources: () => new SubSess('s2') },
        {
          execute: (c: any) => {
            seen = c;
            return 1;
          },
        }
      )
    );
    expect(ok?.response).toBe(1);
    expect([seen.a, seen.post, seen.id]).toEqual([1, { id: 'p1' }, 's2']);
  });

  it('a sanitizer output carrying the UNSAFE_SLICES remainder must be plain too', async () => {
    // (its spread drops the remainder; on a Doc it would drop save too)
    const out = Object.assign(new Doc('d'), { [UNSAFE_SLICES]: {} });
    expect(
      await internalReason({ ...Full, sanitizeInputs: () => out })
    ).toMatch('hipthrusts: sanitizeInputs returned an instance of Doc');
    let seen: any;
    const { ok } = await runCore({
      ...Full,
      sanitizeInputs: () =>
        Object.assign(new Sess('s1'), { [UNSAFE_SLICES]: {} }),
      execute: (c: any) => {
        seen = c.inputs;
        return 1;
      },
    });
    expect(ok?.response).toBe(1);
    expect(seen).toEqual({ id: 's1' });
  });

  it("a class instance's getter used to be lost: the 500 is instead of that", async () => {
    // (spread, the instance kept userId and lost role, so a role check
    // read undefined; on main this ran with ctx.role undefined)
    const reason = await internalReason(
      HTPipe(Full, {
        loadResources: () => new Session('u1'),
        finalAuthorize: (c: { role: string }) => c.role === 'admin',
      } as any)
    );
    expect(reason).toMatch('loadResources returned an instance of Session');
  });
});

describe("an adapter's composed extractInputs result must be a plain object or falsy", () => {
  const Ext = {
    ...Full,
    extractInputs: () => new Session('u1'),
  };
  const reason =
    "hipthrusts: extractInputs returned an instance of Session, not a plain object; the lifecycle spreads extractInputs's result into the canonical inputs (or the next extractInputs's input)";
  const errors: unknown[] = [];
  const onError = (error: unknown) => {
    errors.push(error);
  };
  const lastReason = () =>
    ((errors.at(-1) as HipInternal).detail as { reason: string }).reason;

  it('express', async () => {
    const app = express();
    app.get('/x', toExpressHandler(loose(Ext), { onError }));
    const res = await get(app, '/x');
    expect(res.status).toBe(500);
    expect(lastReason()).toMatch(reason);
  });

  it('hono', async () => {
    const app = new Hono();
    app.get('/x', toHonoHandler(loose(Ext), { onError }));
    const res = await app.request('/x');
    expect(res.status).toBe(500);
    expect(lastReason()).toMatch(reason);
  });

  it('fastify', async () => {
    const app = fastify();
    app.get('/x', toFastifyHandler(loose(Ext), { onError }));
    const res = await app.inject({ method: 'GET', url: '/x' });
    expect(res.statusCode).toBe(500);
    expect(lastReason()).toMatch(reason);
    await app.close();
  });

  it('next', async () => {
    const handler = toNextHandler(loose(Ext), { onError });
    const res = await handler(new NextRequest('http://localhost/x'), {
      params: Promise.resolve({}),
    } as any);
    expect(res.status).toBe(500);
    expect(lastReason()).toMatch(reason);
  });

  it('trpc, when it spreads (an object input), and not otherwise', async () => {
    const proc = toTrpcProcedure(loose(Ext));
    await expect(proc({ ctx: {}, input: { a: 1 } })).rejects.toMatchObject({
      detail: { reason: expect.stringContaining(reason) },
    });
    // (a primitive input: the handler's extractInputs owns the result,
    // which isn't spread)
    const own = toTrpcProcedure(
      loose({
        ...Full,
        extractInputs: () => 'kept',
        sanitizeInputs: (u: unknown) => u,
      })
    );
    await expect(own({ ctx: {}, input: 'raw' })).resolves.toEqual({ ok: true });
  });

  it('an instance whose data is all own fields is merged; one with a method is a 500', async () => {
    const app = express();
    let seen: any;
    const ok = (extractInputs: () => unknown) =>
      toExpressHandler(
        loose({
          ...Full,
          extractInputs,
          sanitizeInputs: (u: any) => {
            seen = u;
            return {};
          },
          finalAuthorize: () => new Bag({ id: 'p1' }),
          execute: (c: any) => ({ post: c.post }),
        }),
        { onError }
      );
    app.get(
      '/own',
      ok(() => new Sess('s1'))
    );
    app.get(
      '/method',
      ok(() => new Doc('d'))
    );
    const own = await get(app, '/own?q=1');
    expect(own).toEqual({ status: 200, body: { post: { id: 'p1' } } });
    expect([seen.id, seen.query.q]).toEqual(['s1', '1']);
    expect((await get(app, '/method')).status).toBe(500);
    expect(lastReason()).toMatch(
      'hipthrusts: extractInputs returned an instance of Doc, not a plain object'
    );
  });

  it('a plain or falsy result is still merged over the canonical inputs', async () => {
    const app = express();
    let seen: any;
    app.get(
      '/x',
      toExpressHandler(
        loose({
          ...Full,
          extractInputs: () => ({ extra: 1 }),
          sanitizeInputs: (u: any) => {
            seen = u;
            return {};
          },
        })
      )
    );
    expect((await get(app, '/x?q=1')).status).toBe(200);
    expect([seen.extra, seen.query.q]).toEqual([1, '1']);
    const none = express();
    none.get(
      '/x',
      toExpressHandler(loose({ ...Full, extractInputs: () => undefined }))
    );
    expect((await get(none, '/x')).status).toBe(200);
  });
});

describe("execute's result is the response, and isn't checked", () => {
  it('a class instance is returned as is; spread into the final context it keeps its own fields only', async () => {
    let meta: any;
    const app = express();
    app.get(
      '/x',
      toExpressHandler(
        HTPipe(
          {
            sanitizeInputs: () => ({}),
            preAuthorize: () => true,
            finalAuthorize: () => true,
          },
          {
            execute: () => new Session('u1'),
            redactResponse: (u: Session) => ({ id: u.userId, role: u.role }),
            responseMeta: (c: any) => {
              meta = { userId: c.userId, role: c.role, response: c.response };
              return {};
            },
          }
        )
      )
    );
    const res = await get(app, '/x');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: 'u1', role: 'admin' });
    // (the getter is on the class, which the spread doesn't copy)
    expect(meta).toEqual({
      userId: 'u1',
      role: undefined,
      response: { id: 'u1', role: 'admin' },
    });
  });
});

describe('a static responseMeta that is not plain answers as written', () => {
  const metas: Array<[string, () => object]> = [
    [
      'a plain object',
      () => ({ status: 201, headers: { 'x-meta': 'getter' } }),
    ],
    [
      'a class instance with own fields',
      () =>
        new (class {
          status = 201;
          headers = { 'x-meta': 'getter' };
        })(),
    ],
    ['a class instance with getters', () => new MetaWithGetters()],
    [
      'an object with a prototype of defaults',
      () => Object.create({ status: 201, headers: { 'x-meta': 'getter' } }),
    ],
  ];
  for (const [name, meta] of metas) {
    it(`express: ${name}`, async () => {
      const app = express();
      app.get('/x', toExpressHandler(loose({ ...Full, responseMeta: meta() })));
      const server = app.listen(0);
      await new Promise((resolve) => server.once('listening', resolve));
      try {
        const { port } = server.address() as AddressInfo;
        const res = await fetch(`http://127.0.0.1:${port}/x`);
        expect(res.status).toBe(201);
        expect(res.headers.get('x-meta')).toBe('getter');
        expect(await res.json()).toEqual({ ok: true });
      } finally {
        await new Promise((resolve) => server.close(resolve));
      }
    });
    it(`hono: ${name}`, async () => {
      const app = new Hono();
      app.get('/x', toHonoHandler(loose({ ...Full, responseMeta: meta() })));
      const res = await app.request('/x');
      expect(res.status).toBe(201);
      expect(res.headers.get('x-meta')).toBe('getter');
      expect(await res.json()).toEqual({ ok: true });
    });
  }
});
