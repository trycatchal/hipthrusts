// Type-check cost of composing handlers, per entry point, for comparing two
// src trees (or watching one for a regression).
//
//   node scripts/bench-types.mjs [--src <dir>] [--label <name>] [--only <regex>]
//
// Writes generic benchmark files next to a copy of the src under test (in
// .bench/<label>/, gitignored) and prints tsc's instantiation count and
// check time for each:
//   <entry>-N : N endpoints of the common shape: a shared pipe of declared
//               fragments, then a handler's stages (loadResources,
//               finalAuthorize, execute, a spread-in redactor, responseMeta)
//               written after it with <entry>: finishPipe(pipe, { … }),
//               HTPipeWithInfer(pipe, { … }), HTPipe(pipe, stagesAfter(pipe,
//               { … })), or HTPipe(pipe, { … }) with annotated stages
//   args-N    : one HTPipe call with N declared fragments
// Compare N = 10 with N = 70 (and args-8 with args-32) for linearity.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n, d) =>
  args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.resolve(opt('src', path.join(root, 'src')));
const label = opt('label', 'local');
const only = new RegExp(opt('only', '.'));
const dir = path.join(root, '.bench', label);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'b'), { recursive: true });
fs.cpSync(src, path.join(dir, 'src'), { recursive: true });
const has = (name) =>
  fs.readFileSync(path.join(src, 'index.ts'), 'utf8').includes(name);

const head = `import { HTPipe, finishPipe${has('HTPipeWithInfer') ? ', HTPipeWithInfer' : ''}${has('stagesAfter') ? ', stagesAfter' : ''} } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';
type User = { id: string; role: 'admin' | 'member' };
const WithAmbient = { extractAmbient: (raw: { user: User | null }) => ({ user: raw.user }) };
const SignedIn = { preAuthorize: (c: { ambient: { user: User | null } }) => (c.ambient.user ? { principal: c.ambient.user } : false) };
const Auth = HTPipe(WithAmbient, SignedIn);
const Params = <K extends string>(k: K) => ({ sanitizeInputs: (u: { params: Record<string, unknown> }) => ({ params: { [k]: String(u.params[k]) } as Record<K, string> }) });
const CanAccess = { finalAuthorize: (c: { principal: User; inputs: { params: { groupId: string } } }) => c.principal.role === 'admin' || !!c.inputs.params.groupId };
const Redact = <T extends object>(pick: (u: T) => object) => ({ redactResponse: (u: T) => pick(u) });
const Base = HTPipe(Auth, Params('groupId'), CanAccess);
type Doc = { owner: string; group: string; n: number };
`;
const stages = (i, annotate) => {
  const a = (t) => (annotate ? `: ${t}` : '');
  return `{
  loadResources: async (c${a('{ principal: User; inputs: { params: { groupId: string } } }')}) => ({ doc${i}: { owner: c.principal.id, group: c.inputs.params.groupId, n: ${i} } }),
  finalAuthorize: (c${a(`{ principal: User; doc${i}: Doc }`)}) => c.doc${i}.owner === c.principal.id,
  execute: async (c${a(`{ doc${i}: Doc }`)}) => ({ id: c.doc${i}.group, n: c.doc${i}.n, secret: 's' }),
  ...Redact((u: { id: string; n: number }) => ({ id: u.id, n: u.n })),
  responseMeta: { status: 200 },
}`;
};
const ENTRIES = {
  finishPipe: (i) => `finishPipe(Base, ${stages(i, false)})`,
  HTPipeWithInfer: (i) => `HTPipeWithInfer(Base, ${stages(i, false)})`,
  stagesAfter: (i) => `HTPipe(Base, stagesAfter(Base, ${stages(i, false)}))`,
  HTPipe: (i) => `HTPipe(Base, ${stages(i, true)})`,
};
const endpoints = (entry, n) => {
  let s = head;
  for (let i = 0; i < n; i++)
    s += `export const e${i} = toExpressHandler(${ENTRIES[entry](i)});\n`;
  return s;
};
const manyArgs = (n) => {
  let s = head;
  const frags = [];
  for (let i = 0; i < n; i++) {
    s += `const L${i} = { loadResources: (c: { ${i ? `k${i - 1}: number` : 'principal: User'} }) => ({ k${i}: ${i ? `c.k${i - 1} + 1` : '0'} }) };\n`;
    frags.push(`L${i}`);
  }
  s += `export const p = toExpressHandler(HTPipe(Auth, Params('groupId'), ${frags.join(', ')}, { finalAuthorize: (c: { k${n - 1}: number }) => c.k${n - 1} > 0 }, { execute: (c: { k${n - 1}: number }) => ({ n: c.k${n - 1} }) }, Redact((u: { n: number }) => u)));\n`;
  return s;
};
const cases = {};
for (const entry of Object.keys(ENTRIES)) {
  if (entry !== 'HTPipe' && entry !== 'finishPipe' && !has(entry)) continue;
  for (const n of [10, 70]) cases[`${entry}-${n}`] = () => endpoints(entry, n);
}
for (const n of [4, 8, 16, 32]) cases[`args-${n}`] = () => manyArgs(n);

const tsc = path.join(root, 'node_modules', '.bin', 'tsc');
for (const [name, make] of Object.entries(cases)) {
  if (!only.test(name)) continue;
  const f = path.join(dir, 'b', `${name}.ts`);
  fs.writeFileSync(f, make());
  let out;
  try {
    out = execFileSync(
      tsc,
      [
        '--ignoreConfig',
        '--noEmit',
        '--strict',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--module',
        'nodenext',
        '--moduleResolution',
        'nodenext',
        '--extendedDiagnostics',
        f,
      ],
      { encoding: 'utf8', maxBuffer: 1 << 28 }
    );
  } catch (e) {
    out = e.stdout || '';
  }
  const inst = out.match(/Instantiations:\s+(\d+)/)?.[1];
  const time = out.match(/Check time:\s+([\d.]+)s/)?.[1];
  const errs = (out.match(/error TS/g) || []).length;
  console.log(`${label}\t${name}\t${inst}\t${time}s\t${errs} errors`);
  if (errs)
    console.log(
      out
        .split('\n')
        .filter((l) => l.includes('error TS'))
        .slice(0, 3)
        .join('\n')
    );
}
