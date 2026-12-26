// Type-check cost of HTPipe compositions, for comparing two src trees.
//
//   node scripts/bench-types.mjs [--src <dir>] [--label <name>]
//
// Writes generic benchmark files next to the src under test (in
// .bench/<label>/, gitignored) and prints tsc's instantiation count and
// check time for each:
//   endpoints-N : N endpoints of the common shape: a shared partial pipe of
//                 declared fragments, then finishPipe(pipe, { inline
//                 loadResources, finalAuthorize, execute, ...redactor,
//                 responseMeta })
//   args-N      : one HTPipe call with N declared fragments (linearity)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const root = path.resolve(new URL('..', import.meta.url).pathname);
const src = path.resolve(opt('src', path.join(root, 'src')));
const label = opt('label', 'local');
const dir = path.join(root, '.bench', label);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(path.join(dir, 'b'), { recursive: true });
fs.cpSync(src, path.join(dir, 'src'), { recursive: true });

const head = `import { HTPipe, finishPipe } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';
type User = { id: string; role: 'admin' | 'member' };
const WithAmbient = { extractAmbient: (raw: { user: User | null }) => ({ user: raw.user }) };
const SignedIn = { preAuthorize: (c: { ambient: { user: User | null } }) => (c.ambient.user ? { principal: c.ambient.user } : false) };
const Auth = HTPipe(WithAmbient, SignedIn);
const Params = <K extends string>(k: K) => ({ sanitizeInputs: (u: { params: Record<string, unknown> }) => ({ params: { [k]: String(u.params[k]) } as Record<K, string> }) });
const CanAccess = { finalAuthorize: (c: { principal: User; inputs: { params: { groupId: string } } }) => c.principal.role === 'admin' || !!c.inputs.params.groupId };
const Redact = <T extends object>(pick: (u: T) => object) => ({ redactResponse: (u: T) => pick(u) });
`;
function endpoints(n) {
  let s = head;
  for (let i = 0; i < n; i++) {
    s += `export const e${i} = toExpressHandler(finishPipe(HTPipe(Auth, Params('groupId'), CanAccess), {
  loadResources: async (c) => ({ doc${i}: { owner: c.principal.id, group: c.inputs.params.groupId, n: ${i} } }),
  finalAuthorize: (c) => c.doc${i}.owner === c.principal.id,
  execute: async (c) => ({ id: c.doc${i}.group, n: c.doc${i}.n, secret: 's' }),
  ...Redact((u: { id: string; n: number }) => ({ id: u.id, n: u.n })),
  responseMeta: { status: 200 },
}));\n`;
  }
  return s;
}
function manyArgs(n) {
  let s = head;
  const frags = [];
  for (let i = 0; i < n; i++) {
    s += `const L${i} = { loadResources: (c: { ${i ? `k${i - 1}: number` : 'principal: User'} }) => ({ k${i}: ${i ? `c.k${i - 1} + 1` : '0'} }) };\n`;
    frags.push(`L${i}`);
  }
  s += `export const p = toExpressHandler(HTPipe(Auth, Params('groupId'), ${frags.join(', ')}, { finalAuthorize: (c: { k${n - 1}: number }) => c.k${n - 1} > 0 }, { execute: (c: { k${n - 1}: number }) => ({ n: c.k${n - 1} }) }, Redact((u: { n: number }) => u)));\n`;
  return s;
}
const cases = {
  'endpoints-10': endpoints(10),
  'endpoints-70': endpoints(70),
  'args-4': manyArgs(4),
  'args-8': manyArgs(8),
  'args-16': manyArgs(16),
  'args-32': manyArgs(32),
};
const tsc = path.join(root, 'node_modules', '.bin', 'tsc');
for (const [name, text] of Object.entries(cases)) {
  const f = path.join(dir, 'b', `${name}.ts`);
  fs.writeFileSync(f, text);
  let out = '';
  try {
    out = execFileSync(
      tsc,
      ['--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--target', 'es2022', '--module', 'nodenext', '--moduleResolution', 'nodenext', '--extendedDiagnostics', f],
      { encoding: 'utf8', maxBuffer: 1 << 28 }
    );
  } catch (e) {
    out = e.stdout || '';
  }
  const inst = out.match(/Instantiations:\s+(\d+)/)?.[1];
  const time = out.match(/Check time:\s+([\d.]+)s/)?.[1];
  const errs = (out.match(/error TS/g) || []).length;
  console.log(`${label}\t${name}\t${inst}\t${time}s\t${errs} errors`);
  if (errs) console.log(out.split('\n').filter((l) => l.includes('error TS')).slice(0, 3).join('\n'));
}
