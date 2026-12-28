// The sentences reported AT a call (an HTPipeWithInfer or stagesAfter
// argument), which a type-level test can't read: each snippet is
// type-checked with the TypeScript compiler against src, and the test
// asserts the errors' text. (An @ts-expect-error only says that there is
// an error, not what it says.)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'test', '__call_sentences__');

const header = `
import { HTPipe, HTPipeWithInfer, stagesAfter, finishPipe } from '../../src/index.js';
const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u' } }) }
);
void finishPipe;
`;

// Each snippet, as its own module (a statement or a few).
const SNIPPETS = {
  typoInferOnly: `HTPipeWithInfer(Base, { exectue: (c) => c.inputs });`,
  typoAfterOnly: `stagesAfter(Base, { loadResource: async (c) => ({ doc: c.inputs.id }) });`,
  typoInferClose: `HTPipeWithInfer(Base, { finalAuthorise: (c) => c.user.id === 'u' });`,
  nonFnInfer: `HTPipeWithInfer(Base, { finalAuthorize: true });`,
  nonFnAfter: `stagesAfter(Base, { finalAuthorize: true });`,
  nonFnFinish: `finishPipe(Base, { finalAuthorize: true });`,
  nonFnHTPipe: `HTPipe(Base, { finalAuthorize: true });`,
  arrayCtx: `HTPipe(Base, { finalAuthorize: (c: string[]) => c.length > 0 });`,
  authString: `HTPipe(Base, { finalAuthorize: () => 'yes' });`,
  authBranded: `type UserId = string & { __brand: 'UserId' };
HTPipe(Base, { finalAuthorize: (c: { user: { id: string } }) => c.user.id as UserId });`,
  authArray: `HTPipe(Base, { finalAuthorize: (c: { user: { id: string } }) => c.user.id !== '' && [c.user.id] });`,
  authMap: `HTPipe(Base, { finalAuthorize: (c: { user: { id: string } }) => new Map([[c.user.id, 1]]) });`,
  authSet: `HTPipe(Base, { finalAuthorize: async () => new Set(['a']) });`,
  authReadonlyMap: `declare const m: ReadonlyMap<string, number>;
HTPipe(Base, { finalAuthorize: () => m });`,
  authSearchParams: `HTPipe(Base, { finalAuthorize: () => new URLSearchParams() });`,
  authError: `HTPipe(Base, { finalAuthorize: () => new Error('no') });`,
  preArray: `HTPipe({ sanitizeInputs: () => ({}) }, { preAuthorize: () => ['a'] as const });`,
  inferAuthAtAdapter: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler(HTPipeWithInfer(Base, { finalAuthorize: (c) => c.user.id }, { execute: () => 1, redactResponse: (u: number) => u }));`,
  handLiteral: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: (c: { doc: { owner: string } }) => c.doc.owner === 'x',
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  defineDefer: `import { defineExpressHandler } from '../../src/express.js';
defineExpressHandler({
  sanitizeInputs: (u: { query: { q?: string } }) => ({ q: String(u.query.q) }),
  preAuthorize: () => true,
  loadResources: async () => ({ defer: 'later', doc: 1 }),
  finalAuthorize: () => true,
  execute: (c) => ({ d: c.doc }),
  redactResponse: (u) => u,
});`,
  defineLiteral: `import { defineExpressHandler } from '../../src/express.js';
defineExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: (c: { doc: { owner: string } }) => c.doc.owner === 'x',
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  handUnannotated: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => ({ id: c.inputs.id }),
  redactResponse: (u: { id: string }) => u,
});`,
  plainExpress: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainExpressFactory: `import { makeExpressHandlerFactory } from '../../src/express.js';
makeExpressHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainHono: `import { toHonoHandler, makeHonoHandlerFactory } from '../../src/hono.js';
toHonoHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
makeHonoHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainFastify: `import { toFastifyHandler, makeFastifyHandlerFactory } from '../../src/fastify.js';
toFastifyHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
makeFastifyHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainNext: `import { toNextHandler, makeNextHandlerFactory } from '../../src/next.js';
toNextHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
makeNextHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainTrpc: `import { toTrpcProcedure } from '../../src/trpc.js';
toTrpcProcedure({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  spreadMetaUnannotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler({ ...P, responseMeta: (ctx) => ({ headers: { 'x-id': ctx.inputs.id } }) });`,
  spreadMetaRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler(HTPipeWithInfer(P, { responseMeta: (ctx) => ({ headers: { 'x-id': ctx.inputs.id } }) }));`,
  spreadExecUnannotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler({ ...P, execute: (c) => c.inputs.id.length });`,
  spreadExecAnnotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler({ ...P, execute: (c: { inputs: { id: string } }) => c.inputs.id.length });`,
  inferArityAtAdapter: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler(HTPipeWithInfer(Base, { finalAuthorize: (c, x: number) => c.user.id === 'u' && x > 0 }, { execute: () => 1, redactResponse: (u: number) => u }));`,
};
type Name = keyof typeof SNIPPETS;

// The diagnostics of each snippet, flattened to text.
const errors = new Map<Name, string[]>();

beforeAll(() => {
  const cfg = ts.parseJsonConfigFileContent(
    ts.readConfigFile(path.join(root, 'tsconfig.test.json'), ts.sys.readFile)
      .config,
    ts.sys,
    root
  );
  const files = new Map<string, string>();
  for (const [name, code] of Object.entries(SNIPPETS))
    files.set(path.join(dir, `${name}.ts`), `${header}\n${code}\nexport {};\n`);
  const host = ts.createCompilerHost(cfg.options);
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (f, lang, ...rest) =>
    files.has(path.resolve(f))
      ? ts.createSourceFile(f, files.get(path.resolve(f))!, lang, true)
      : getSourceFile.call(host, f, lang, ...rest);
  const fileExists = host.fileExists;
  host.fileExists = (f) => files.has(path.resolve(f)) || fileExists(f);
  const program = ts.createProgram([...files.keys()], cfg.options, host);
  for (const name of Object.keys(SNIPPETS) as Name[]) {
    const sf = program.getSourceFile(path.join(dir, `${name}.ts`))!;
    errors.set(
      name,
      ts
        .getPreEmitDiagnostics(program, sf)
        .map(
          (d) =>
            `TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
        )
    );
  }
}, 120_000);

// The hipthrusts sentences among a snippet's errors, and the codes of the
// others.
function report(name: Name) {
  const all = errors.get(name)!;
  return {
    sentences: [
      ...new Set(
        all.flatMap((e) =>
          [...e.matchAll(/hipthrusts: ([^"]*)"/g)].map((m) => m[1])
        )
      ),
    ],
    codes: all
      .filter((e) => !e.includes('hipthrusts: '))
      .map((e) => e.slice(0, 6)),
  };
}

describe('a misspelt stage key in an inferring call', () => {
  const list =
    'check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse), or keep other data outside the stages: { note, handler }';
  it('gets the sentence when it is the only, unannotated stage', () => {
    // (it was TS2561, naming `Uninferred & Tpl<…>`)
    expect(report('typoInferOnly')).toEqual({
      sentences: [
        `exectue is not a stage or responseMeta, so it would be ignored; ${list}`,
      ],
      codes: ['TS7006'],
    });
    expect(report('typoAfterOnly')).toEqual({
      sentences: [
        'loadResource is not a stage or responseMeta, so it would be ignored; did you mean loadResources?',
      ],
      codes: ['TS7006'],
    });
    expect(report('typoInferClose').sentences).toEqual([
      'finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?',
    ]);
  });
});

describe('a stage that is not a function', () => {
  it('gets the sentence in every entry point', () => {
    // (HTPipeWithInfer and stagesAfter gave tsc's TS2322 against the slot)
    const sentence =
      "finalAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage";
    for (const name of ['nonFnHTPipe', 'nonFnInfer', 'nonFnAfter'] as const)
      expect(report(name), name).toEqual({ sentences: [sentence], codes: [] });
    expect(report('nonFnFinish').sentences).toEqual([sentence]);
  });
});

describe("a stage the lifecycle would call with what it can't take", () => {
  it('names an array context parameter as an array', () => {
    // (it got the index-signature sentence, which spoke of zod)
    expect(report('arrayCtx')).toEqual({
      sentences: [
        "finalAuthorize's context parameter is typed as an array, but the lifecycle passes finalAuthorize one context object: type it as an object type with the keys finalAuthorize reads",
      ],
      codes: [],
    });
  });
  it('refuses an authorizer that may return a string or a number', () => {
    // (it compiled, and always denied at run time)
    expect(report('authString')).toEqual({
      sentences: [
        'finalAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      ],
      codes: [],
    });
    // (a branded string compiled: it is an object to Exclude)
    expect(report('authBranded')).toEqual({
      sentences: [
        'finalAuthorize may return a string intersected with an object type (such as a branded string), but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      ],
      codes: [],
    });
  });
});

describe('an authorizer result the lifecycle answers with a 500', () => {
  // (an array, Map, Set or Error compiled as an object, and every request
  // it passed failed with a 500)
  const sentence = (stage: string, what: string) =>
    `${stage} may return ${what}, which the lifecycle refuses from an authorizer (the request fails with a 500); return true, false or a plain object (to pass with what it found, return it in an object: { found })`;
  it('is refused, named', () => {
    for (const [name, stage, what] of [
      ['authArray', 'finalAuthorize', 'an array'],
      ['authMap', 'finalAuthorize', 'a Map'],
      ['authSet', 'finalAuthorize', 'a Set'],
      ['authReadonlyMap', 'finalAuthorize', 'a Map'],
      // (structurally a ReadonlyMap: it was named "a Map")
      ['authSearchParams', 'finalAuthorize', 'an iterable'],
      ['authError', 'finalAuthorize', 'an Error'],
      ['preArray', 'preAuthorize', 'an array'],
    ] as const)
      expect(report(name), name).toEqual({
        sentences: [sentence(stage, what)],
        codes: [],
      });
  });
});

describe('an inline stage refused at an HTPipeWithInfer call, at the adapter', () => {
  // (the adapter said "the handler has no finalAuthorize stage": tsc types
  // a failed call's result without its inline stages)
  const failed =
    "this HTPipeWithInfer call has a type error (reported at the call), so its result can't be checked here";
  it('says the call failed, not that the stage is missing', () => {
    expect(report('inferAuthAtAdapter')).toEqual({
      sentences: [
        failed,
        'finalAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      ],
      codes: [],
    });
    expect(report('inferArityAtAdapter').sentences).toEqual([
      failed,
      'finalAuthorize requires more than one argument, but the lifecycle calls it with one',
    ]);
  });
});

const plain = (define: string) =>
  `pass a pipe to the adapter, not an object: wrap it in ${define}({ … }), or in HTPipe({ … }) if its stages are annotated`;
const PLAIN = plain('defineExpressHandler');
const untyped = (define: string) =>
  `a stage or responseMeta in this adapter call has an unannotated parameter, which an adapter doesn't type: write a config as ${define}({ … }); add a stage or responseMeta to a pipe with HTPipeWithInfer(pipe, { … }) (to replace a stage, leave it out first)`;

describe("each adapter's sentence for a config", () => {
  it('names its own define function (and so does its factory)', () => {
    // (every adapter named defineExpressHandler, which toTrpcProcedure's
    // caller could follow to a handler that compiles and answers a 500)
    for (const [name, define] of [
      ['plainExpress', 'defineExpressHandler'],
      ['plainExpressFactory', 'defineExpressHandler'],
      ['plainHono', 'defineHonoHandler'],
      ['plainFastify', 'defineFastifyHandler'],
      ['plainNext', 'defineNextHandler'],
      ['plainTrpc', 'defineTrpcProcedure'],
    ] as const)
      expect(report(name), name).toEqual({
        sentences: [plain(define)],
        codes: [],
      });
  });
});

describe('a pipe spread in the adapter call', () => {
  it('with an unannotated responseMeta, says the adapter does not type it', () => {
    // (it said "pass a pipe to the adapter, not an object", of a pipe)
    expect(report('spreadMetaUnannotated')).toEqual({
      sentences: [untyped('defineExpressHandler')],
      codes: ['TS7006'],
    });
    // and the rewrite it names compiles, with ctx typed
    expect(errors.get('spreadMetaRewrite')).toEqual([]);
  });
  it('with a stage replaced, says how to replace it', () => {
    expect(report('spreadExecUnannotated')).toEqual({
      sentences: [untyped('defineExpressHandler')],
      codes: [],
    });
    expect(report('spreadExecAnnotated')).toEqual({
      sentences: [
        'a pipe whose execute was replaced by a spread is no longer checked as a pipe: HTPipeWithInfer(pipe, { execute }) would add a second one; leave it out: const { execute: _, ...rest } = pipe; HTPipeWithInfer(rest, { execute })',
      ],
      codes: [],
    });
  });
});

describe('a hand-written literal at an adapter', () => {
  it('is refused at the argument, not as an excess first key', () => {
    // (it was TS2353 at sanitizeInputs: "Object literal may only specify
    // known properties, and 'sanitizeInputs' does not exist in type …",
    // whichever stage was wrong; then the sentence of its first problem)
    const all = errors.get('handLiteral')!;
    expect(all.map((e) => e.slice(0, 6))).toEqual(['TS2345']);
    expect(report('handLiteral').sentences).toEqual([PLAIN]);
  });
  it('wrapped in define*Handler, gets the sentence of its problem', () => {
    const all = errors.get('defineLiteral')!;
    expect(all.map((e) => e.slice(0, 6))).toEqual(['TS2345']);
    expect(report('defineLiteral').sentences).toEqual([
      'finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it',
    ]);
  });
});

describe('a define*Handler stage that returns the reserved defer', () => {
  it('gets the sentence in the marker', () => {
    // (it was `… is not assignable to type 'HipReservedContextKey<"loadResources", "defer">'`)
    expect(report('defineDefer')).toEqual({
      sentences: [
        'loadResources contributes ctx.defer, but that key is reserved by the lifecycle; rename it',
      ],
      codes: [],
    });
  });
});

describe('an unannotated stage of a hand-written literal', () => {
  it('gets the sentence that says to wrap the object, and no error of its own', () => {
    expect(report('handUnannotated')).toEqual({
      sentences: [untyped('defineExpressHandler')],
      codes: [],
    });
  });
});
