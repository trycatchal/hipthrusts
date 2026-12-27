// The README's, docs/composition.md's and docs/adapters.md's main examples compile under the
// test config (strict), with realistic model types: a mongoose-like
// ThingModel whose findById(...).exec() is Promise<Thing | null>. Each
// ```ts block is taken from the markdown as it is, its 'hipthrusts'
// imports pointed at src, and type-checked with the compiler API; the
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
export { z };
import { htZodFactory } from '../../src/zod.js';
export { toNextHandler } from '../../src/next.js';
export { toExpressHandler } from '../../src/express.js';
export type Thing = { _id: string; id: string; name: string; ownerId: string; save(): Promise<Thing> };
type Query<T> = { exec(): Promise<T>; lean(): { exec(): Promise<T> } };
export declare const ThingModel: {
  findById(id: string): Query<Thing | null>;
  findByIdAndUpdate(id: string, update: { name: string }): Promise<Thing>;
  create(doc: { name: string }): Promise<Thing>;
  find(filter: {}, projection: {}): { lean(): Promise<Thing[]> };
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

const EXAMPLES = {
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
  // (up to the stagesAfter line, whose stages are elided: "/* … */")
  'composition.md: Trailing stages': block(
    COMPOSITION,
    'export const GET = toNextHandler'
  ).split('// the same stages, named')[0],
  'adapters.md: HTTP response metadata': block(
    ADAPTERS,
    'responseMeta:    (ctx) => ({'
  ),
  'adapters.md: tRPC': block(ADAPTERS, 'toTrpcProcedure(HTPipeWithInfer'),
  'adapters.md: Hono': block(ADAPTERS, 'toHonoHandler(HTPipeWithInfer'),
  'adapters.md: Fastify': block(ADAPTERS, 'toFastifyHandler(HTPipeWithInfer'),
  'adapters.md: Next.js': block(ADAPTERS, 'export const GET = toNextHandler('),
  'adapters.md: Defining handlers away from the route': block(
    ADAPTERS,
    'export const getThing = defineExpressHandler'
  ),
};
type Name = keyof typeof EXAMPLES;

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
  const names = Object.keys(EXAMPLES) as Name[];
  names.forEach((name, i) =>
    files.set(
      path.join(dir, `example${i}.ts`),
      asModule(EXAMPLES[name], 'block')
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
      return `${line}: TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 300)}`;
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
