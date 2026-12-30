// The README's, docs/composition.md's and docs/adapters.md's main examples compile under the
// test config (strict), with realistic model types: a mongoose-like
// ThingModel whose findById(...).exec() and findByIdAndUpdate(...).exec()
// are Promise<Thing | null>, as mongoose's are. Each ```ts block is
// taken from the markdown as it is, its 'hipthrusts' imports pointed at
// src, and type-checked with the compiler API; the
// names a block uses without declaring them (app, ThingModel, the shared
// fragments) come from a prelude, and from composition.md's own blocks
// that define them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'test', '__docs_examples__');

const PRELUDE = `
import { z } from 'zod';
import type { Types } from 'mongoose';
export { z };
import { htZodFactory } from '../../src/zod.js';
export { toNextHandler } from '../../src/next.js';
export { toExpressHandler } from '../../src/express.js';
export type Thing = { _id: string; id: string; name: string; ownerId: string; save(): Promise<Thing> };
type Query<T> = {
  exec(): Promise<T>;
  lean(): { exec(): Promise<T> };
  orFail(err?: Error | (() => Error)): Query<NonNullable<T>>;
};
export declare const ThingModel: {
  findById(id: string): Query<Thing | null>;
  findByIdAndUpdate(
    id: string,
    update: { name: string },
    options?: { returnDocument?: 'before' | 'after' }
  ): Query<Thing | null>;
  create(doc: { name: string }): Promise<Thing>;
  // lean() gives plain objects whose _id is an ObjectId, as mongoose's does.
  find(filter: {}, projection: {}): {
    lean(): Promise<{ _id: Types.ObjectId; id: string; name: string; ownerId: string }[]>;
  };
};
type Router = { get(path: string, h: unknown): void; put(path: string, h: unknown): void };
export declare const app: Router;
export declare const thingRouter: Router;
export type Principal = { id: string; access: string[] };
export type User = { id: string; role: string };
export type NextRaw = { principal: unknown };
export const Params = z.object({ id: z.string() });
export const { SanitizeInputsSlicesWithZod } = htZodFactory();
export declare const gatherContext: () => Promise<{ principal: unknown }>;
export declare const readSession: (req: unknown) => Promise<User | undefined>;
export declare const t: {
  procedure: { input(schema: unknown): { mutation(resolver: unknown): unknown } };
};
`;
const PRELUDE_NAMES = [
  'Thing',
  'ThingModel',
  'app',
  'thingRouter',
  'Principal',
  'User',
  'NextRaw',
  'Params',
  'SanitizeInputsSlicesWithZod',
  'gatherContext',
  'readSession',
  'z',
  't',
  'toNextHandler',
  'toExpressHandler',
];
const SHARED_NAMES = [
  'WithUserFromReq',
  'RequireThingOwner',
  'SanitizeThingParams',
  'Authed',
];

function read(file: string) {
  return fs.readFileSync(path.join(root, file), 'utf8');
}
// The ```ts block of a markdown file that contains `marker`.
function block(file: string, marker: string) {
  const blocks = [...read(file).matchAll(/```ts\n([\s\S]*?)```/g)].map(
    (m) => m[1]
  );
  const found = blocks.filter((b) => b.includes(marker));
  if (found.length !== 1)
    throw new Error(`${file}: ${found.length} ts blocks contain ${marker}`);
  return found[0];
}
const SPECIFIERS: Record<string, string> = {
  hipthrusts: '../../src/index.js',
  'hipthrusts/express': '../../src/express.js',
  'hipthrusts/next': '../../src/next.js',
  'hipthrusts/zod': '../../src/zod.js',
  'hipthrusts/hono': '../../src/hono.js',
  'hipthrusts/fastify': '../../src/fastify.js',
  'hipthrusts/trpc': '../../src/trpc.js',
  '@/lib/session': './prelude.js',
  './shared': './shared.js',
};
// The block as a module: its imports pointed at src, and the prelude's and
// the shared fragments' names it uses but doesn't declare imported.
function asModule(code: string, own: 'shared' | 'block') {
  const body = code.replace(
    /from '([^']+)'/g,
    (m, spec: string) => `from '${SPECIFIERS[spec] ?? spec}'`
  );
  const declares = (name: string) =>
    new RegExp(
      `\\b(?:const|let|function|type|interface)\\s+${name}\\b|import\\s*(?:type\\s*)?\\{[^}]*\\b${name}\\b[^}]*\\}`
    ).test(body);
  const uses = (name: string) => new RegExp(`\\b${name}\\b`).test(body);
  const from = (names: string[], spec: string) => {
    const wanted = names.filter((n) => uses(n) && !declares(n));
    return wanted.length
      ? `import { ${wanted.join(', ')} } from '${spec}';\n`
      : '';
  };
  return (
    from(PRELUDE_NAMES, './prelude.js') +
    (own === 'block' ? from(SHARED_NAMES, './shared.js') : '') +
    body +
    '\nexport {};\n'
  );
}

const COMPOSITION = 'docs/composition.md';
const ADAPTERS = 'docs/adapters.md';
// composition.md's fragments the other examples use (the "Compose" and
// "Partial pipelines" blocks), and the README's two shared fragments
const SHARED = [
  block(COMPOSITION, 'export const WithUserFromReq'),
  block(COMPOSITION, 'export const Authed'),
  `export const SanitizeThingParams = SanitizeInputsSlices({
  params: (p: any) => ({ id: String(p.id) }),
  body: (b: any) => ({ name: String(b.name) }),
});`,
].join('\n');
const SHARED_IMPORTS = `import { PreAuthorize, SanitizeInputsSlices } from '../../src/index.js';\n`;

const TRAILING = block(COMPOSITION, 'export const GET = toNextHandler');
// the names the generic-helper examples use
const GENERIC = `import { HTPipe } from 'hipthrusts';
import { toExpressHandler } from 'hipthrusts/express';
const San = { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) };
const Pre = { preAuthorize: () => ({ user: { id: 'u' } }) };
const Tail = { execute: () => ({ ok: true }), redactResponse: (u: { ok: boolean }) => u };
const finalAuthorize = (c: { user: { id: string } }) => c.user.id === 'u';
const execute = () => ({ ok: true });
const redactResponse = (u: { ok: boolean }) => u;
`;

// The "Upgrading from 1.4.0" checklist's rewrites, as the CHANGELOG writes
// them (each `…` filled in), in the code each one replaces.
const CHECKLIST = read('CHANGELOG.md')
  .split('### Upgrading from 1.4.0')[1]
  .split('\n### ')[0]
  .replace(/\s+/g, ' ');
function rewrite(code: string, ...fills: string[]) {
  if (!CHECKLIST.includes('`' + code + '`'))
    throw new Error(`the CHANGELOG checklist has no \`${code}\``);
  return fills.reduce((c, fill) => c.replace('…', fill), code);
}
const CHECK = `import { HTPipe, HTPipeWithInfer, stagesAfter, LoadResourcesTo } from 'hipthrusts';
import type { HipAdapterGate, OptionalStagesShape, HasResponseMeta } from 'hipthrusts';
import { defineExpressHandler } from 'hipthrusts/express';
declare const flag: boolean;
type Ctx = { inputs: { org: string } };
declare const check: (c: Ctx) => boolean;
const San = { sanitizeInputs: (u: { query: { org?: string } }) => ({ org: String(u.query.org) }) };
const Pre = { preAuthorize: () => true };
const Tail = { finalAuthorize: () => true, execute: () => ({ ok: 1 }), redactResponse: (u: { ok: number }) => u };
const End = { execute: () => ({ ok: 1 }), redactResponse: (u: { ok: number }) => u };
const pipe = HTPipe(San, Pre);
`;
const BRANCH = rewrite('(c: Ctx) => (flag ? check(c) : true)');
const CHECKLIST_EXAMPLES = {
  'CHANGELOG checklist: branch inside a stage': `${CHECK}
export const a = toExpressHandler(HTPipe(San, { preAuthorize: ${BRANCH} }, Tail));
export const b = toExpressHandler(HTPipeWithInfer(San, { preAuthorize: ${BRANCH.replace('(c: Ctx)', '(c)')} }, Tail));`,
  'CHANGELOG checklist: choose between two pipes': `${CHECK}
const a = { finalAuthorize: () => true, ...End };
const b = { finalAuthorize: () => false, ...End };
export const h = toExpressHandler(${rewrite('flag ? HTPipe(…, a) : HTPipe(…, b)', 'San, Pre', 'San, Pre')});`,
  'CHANGELOG checklist: a fragment typed with an index signature': `${CHECK}
type G = () => boolean;
const Frag: ${rewrite('{ preAuthorize: G }')} = { preAuthorize: () => true };
export const h = toExpressHandler(HTPipe(San, Frag, Tail));
export const o = toExpressHandler(HTPipe(San, Pre, { finalAuthorize: ${rewrite('(c: object) => …', 'c !== null')} }, End));`,
  'CHANGELOG checklist: generic helpers': `${CHECK}
export function route<T extends object>(frag: T) {
  const pipe = HTPipe(San, Pre, frag, Tail);
  return ${rewrite('toExpressHandler(pipe as any)')};
}
export function wrap<T extends ${rewrite('HipAdapterGate<T, OptionalStagesShape & HasResponseMeta>')}>(handler: T) {
  return toExpressHandler(handler);
}
export const w = wrap(HTPipe(San, Pre, Tail));
const load = () => ({ id: 'x' });
const loadAs = ${rewrite('<K extends …>(key: K) => …', "'a' | 'b'", 'LoadResourcesTo(load, key)')};
export const k = toExpressHandler(HTPipe(San, Pre, loadAs('a'), { finalAuthorize: (c: { a: { id: string } }) => c.a.id !== '', ...End }));`,
  'CHANGELOG checklist: reserved inputs, optional keys, shared types': `${CHECK}
export const i = toExpressHandler(HTPipeWithInfer(San, { preAuthorize: () => { const requestedBy = 'u'; return ${rewrite('{ requestedBy }')}; } }, { finalAuthorize: (c) => c.inputs.org !== '' && c.requestedBy === 'u', ...End }));
export const d = toExpressHandler(HTPipe(San, { preAuthorize: () => (flag ? { blocked: false } : {}) }, { finalAuthorize: (c: { blocked?: boolean }) => ${rewrite('c.blocked === false')}, ...End }));
type User = { id: string };
type AppAmbient = { reqId: string; user: User; tenant: string };
export const p = toExpressHandler(HTPipe({ extractAmbient: (): { reqId: string; user: User } => ({ reqId: 'r', user: { id: 'u' } }) }, San, Pre, { finalAuthorize: (c: { ${rewrite("ambient: Pick<AppAmbient, 'reqId' | 'user'>")} }) => c.ambient.user.id !== '', ...End }));`,
  'CHANGELOG checklist: inferred stages': `${CHECK}
export const f = toExpressHandler(${rewrite('HTPipeWithInfer(pipe, handler)').replace('handler', '{ finalAuthorize: (c) => c.inputs.org !== "", execute: (c) => ({ ok: c.inputs.org.length }), redactResponse: (u) => u }')});
export const s = toExpressHandler(HTPipe(pipe, ${rewrite('stagesAfter(pipe, { … })', 'finalAuthorize: (c) => c.inputs.org !== "", execute: (c) => ({ ok: c.inputs.org.length }), redactResponse: (u) => u')}));
`,
  'CHANGELOG checklist: an adapter takes only a pipe': `${CHECK}
export const d = ${rewrite('toExpressHandler(defineExpressHandler({ … }))', '...San, preAuthorize: (c) => c.inputs.org !== "", finalAuthorize: () => ({ doc: { id: "d" } }), execute: (c) => ({ ok: c.doc.id.length }), redactResponse: (u) => u')};
export const h = toExpressHandler(${rewrite('HTPipe({ … })', '...San, preAuthorize: (c: Ctx) => c.inputs.org !== "", finalAuthorize: () => true, execute: () => ({ ok: 1 }), redactResponse: (u: { ok: number }) => u')});
const base = HTPipe(San, Pre, Tail);
const execute = (c: Ctx) => ({ ok: c.inputs.org.length });
export const o = (() => {
  ${rewrite('const { execute: _, ...rest } = pipe; HTPipeWithInfer(rest, { execute })').replace('= pipe', '= base').replace('HTPipeWithInfer(', 'return toExpressHandler(HTPipeWithInfer(')});
})();
const etag = () => 'v1';
export const e = toExpressHandler(${rewrite('HTPipeWithInfer(pipe, { etag })').replace('pipe', 'base')});
const responseMeta = (ctx: { inputs: { org: string } }) => ({ headers: { 'x-org': ctx.inputs.org } });
export const m = toExpressHandler({ ...base, responseMeta });
export const n = toExpressHandler(${rewrite('HTPipeWithInfer(pipe, { responseMeta: (ctx) => … })', "({ headers: { 'x-org': ctx.inputs.org } })").replace('(pipe', '(base')});`,
};

const EXAMPLES = {
  ...CHECKLIST_EXAMPLES,
  'README: the opening example': block(
    'README.md',
    'extractAmbient:  (raw: { req'
  ),
  'README: Compose': block('README.md', 'export const RequireThingOwner'),
  'README: No magic': block(
    'README.md',
    "throw new HipNotFound('Thing not found')"
  ),
  'composition.md: Compose, its use': block(
    COMPOSITION,
    "app.put('/things/:id'"
  ),
  'composition.md: A small routes file': block(
    COMPOSITION,
    '// GET /things — public list'
  ),
  // (the stagesAfter line's elided stages filled in with the
  // HTPipeWithInfer call's)
  'composition.md: Trailing stages': TRAILING.replace(
    '{ /* … the same stages … */ }',
    `{${TRAILING.split('HTPipeWithInfer(Pipe, {')[1].split('}), {')[0]}}`
  ),
  // (the stages after a pipe, run through an adapter; the pipe and the
  // stages before them as the trailing-stages example has them, and a
  // finalAuthorize, which the example leaves out)
  'composition.md: responseMeta with an etag':
    `import { HTPipe, HTPipeWithInfer } from 'hipthrusts';
import { htZodFactory } from 'hipthrusts/zod';
const { RedactResponseWithZod } = htZodFactory();
type Header = { computedAt: Date | null; id: string };
declare function loadRollupHeader(id: string): Promise<{ header: Header }>;
declare function assembleRollup(ctx: { header: Header }): Promise<{ total: number }>;
const RollupResponse = z.object({ total: z.number() });
${TRAILING.split('\n').find((l) => l.startsWith('const Pipe = '))}
export const R = toNextHandler(
` +
    block(COMPOSITION, 'RedactResponseWithZod(RollupResponse)').replace(
      /\}\);\s*$/,
      '}, { finalAuthorize: () => true }), { gatherContext });'
    ),
  'composition.md: Generic helpers':
    GENERIC + block(COMPOSITION, 'const withAuth = '),
  'adapters.md: HTTP response metadata': block(
    ADAPTERS,
    'responseMeta:    (ctx) => ({'
  ),
  'adapters.md: tRPC': block(ADAPTERS, 'toTrpcProcedure(HTPipeWithInfer'),
  'adapters.md: Hono': block(ADAPTERS, 'toHonoHandler(HTPipeWithInfer'),
  'adapters.md: Fastify': block(ADAPTERS, 'toFastifyHandler(HTPipeWithInfer'),
  'adapters.md: Next.js': block(ADAPTERS, 'export const GET = toNextHandler('),
  'adapters.md: replacing a stage of a pipe': block(
    ADAPTERS,
    'const { execute: _old, ...rest } = ThingPipe'
  ),
  'adapters.md: Defining handlers away from the route': block(
    ADAPTERS,
    'export const getThing = defineExpressHandler'
  ),
  // (with the types its comments state checked)
  'adapters.md: The response type': `${block(ADAPTERS, 'export type ThingBody = HipResponseBody')}
export const sent: ThingBody = { id: '', name: '' };
export const read: { id: string; name: string } = {} as ThingBody;
// @ts-expect-error - not sent
export const extra: ThingBody = { id: '', name: '', ownerId: '' };`,
  // (a kept redactor's body is unknown; the fix's is precise)
  'adapters.md: a kept redactor': `${block(ADAPTERS, 'type KeptBody = HipResponseBody')}
export const kept: unknown extends KeptBody ? true : false = true;
// @ts-expect-error - unknown: not { id; name }
export const keptRead: { id: string } = {} as KeptBody;
export const sent: Sent = { id: '', resetToken: '' };
export const read: { id: string; resetToken: string } = {} as Sent;
// @ts-expect-error - not sent
export const hash: Sent = { id: '', resetToken: '', passwordHash: '' };`,
};
// Examples the docs show as errors, and the sentence each gets.
const ERRORS = {
  'composition.md: Generic helpers, adapted inside the function': {
    code: GENERIC + block(COMPOSITION, 'function route<T extends object>'),
    sentence:
      "hipthrusts: this handler can't be checked: a fragment's type is any, or a check depends on a type parameter",
  },
};
type Name = keyof typeof EXAMPLES | keyof typeof ERRORS;

const errors = new Map<Name | 'shared', string[]>();

beforeAll(() => {
  const cfg = ts.parseJsonConfigFileContent(
    ts.readConfigFile(path.join(root, 'tsconfig.test.json'), ts.sys.readFile)
      .config,
    ts.sys,
    root
  );
  const files = new Map<string, string>([
    [path.join(dir, 'prelude.ts'), PRELUDE],
    [path.join(dir, 'shared.ts'), SHARED_IMPORTS + asModule(SHARED, 'shared')],
  ]);
  const sources: Record<Name, string> = {
    ...EXAMPLES,
    ...Object.fromEntries(
      Object.entries(ERRORS).map(([name, e]) => [name, e.code])
    ),
  } as Record<Name, string>;
  const names = Object.keys(sources) as Name[];
  names.forEach((name, i) =>
    files.set(
      path.join(dir, `example${i}.ts`),
      asModule(sources[name], 'block')
    )
  );
  const host = ts.createCompilerHost(cfg.options);
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (f, lang, ...rest) =>
    files.has(path.resolve(f))
      ? ts.createSourceFile(f, files.get(path.resolve(f))!, lang, true)
      : getSourceFile.call(host, f, lang, ...rest);
  const fileExists = host.fileExists;
  host.fileExists = (f) => files.has(path.resolve(f)) || fileExists(f);
  const directoryExists = host.directoryExists?.bind(host);
  host.directoryExists = (d) =>
    path.resolve(d) === dir || (directoryExists ? directoryExists(d) : true);
  const program = ts.createProgram([...files.keys()], cfg.options, host);
  const diags = (file: string) =>
    ts.getPreEmitDiagnostics(program, program.getSourceFile(file)).map((d) => {
      const line =
        d.file && d.start !== undefined
          ? d.file.getLineAndCharacterOfPosition(d.start).line + 1
          : 0;
      return `${line}: TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 1500)}`;
    });
  errors.set('shared', [
    ...diags(path.join(dir, 'prelude.ts')),
    ...diags(path.join(dir, 'shared.ts')),
  ]);
  names.forEach((name, i) =>
    errors.set(name, diags(path.join(dir, `example${i}.ts`)))
  );
}, 120_000);

describe('the docs examples compile', () => {
  it("composition.md's shared fragments", () => {
    expect(errors.get('shared')).toEqual([]);
  });
  for (const name of Object.keys(EXAMPLES) as Name[])
    it(name, () => {
      expect(errors.get(name)).toEqual([]);
    });
});

describe('the docs examples shown as errors get their sentence', () => {
  for (const [name, { sentence }] of Object.entries(ERRORS))
    it(name, () => {
      const got = errors.get(name as Name)!;
      expect(got).toHaveLength(1);
      expect(got[0]).toContain(sentence);
    });
});
