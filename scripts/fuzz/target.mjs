// A target: a hipthrusts checkout (with its own node_modules) whose src the
// cases are type-checked against, and whose built dist (or, when it has
// none or it is older than src, src transpiled here) the runtime runs.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

export function loadTarget(dir, { runtime = 'auto', scratch } = {}) {
  const root = path.resolve(dir);
  const src = path.join(root, 'src');
  if (!fs.existsSync(path.join(src, 'index.ts')))
    throw new Error(`${root}: no src/index.ts (not a hipthrusts checkout?)`);
  if (!fs.existsSync(path.join(root, 'node_modules/typescript')))
    throw new Error(
      `${root}: no node_modules (run pnpm install --frozen-lockfile there)`
    );
  // The API: extendPipe (the split: HTPipe checks only, extendPipe infers),
  // HTPipeWithInfer (HTPipe checks only, HTPipeWithInfer infers, and
  // stagesAfter types stages after a pipe), finishPipe with the pipe-state
  // types (the rebuild), or finishPipe with the 1.x types (main).
  const has = (f) => fs.existsSync(path.join(src, f));
  const api = has('extend-pipe.ts')
    ? 'extend'
    : has('stages-after.ts')
      ? 'infer'
      : 'finish';
  const types = has('pipe-state.ts') ? 'pipe-state' : 'legacy';
  const req = createRequire(path.join(root, 'package.json'));
  const tsPath = req.resolve('typescript');
  let sha;
  try {
    const head = fs.readFileSync(path.join(root, '.git'), 'utf8');
    const gitdir = head.startsWith('gitdir:')
      ? path.resolve(root, head.slice(7).trim())
      : path.join(root, '.git');
    sha = readHead(gitdir);
  } catch {
    try {
      sha = readHead(path.join(root, '.git'));
    } catch {
      sha = null;
    }
  }
  return {
    root,
    src,
    api,
    types,
    tsPath,
    sha,
    name: path.basename(root),
    scratch,
    runtimeMode: runtime,
  };
}
function readHead(gitdir) {
  const h = fs.readFileSync(path.join(gitdir, 'HEAD'), 'utf8').trim();
  if (!h.startsWith('ref:')) return h.slice(0, 12);
  const ref = h.slice(4).trim();
  const p = path.join(gitdir, ref);
  if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8').trim().slice(0, 12);
  // a worktree's refs live in the common dir
  const common = fs.existsSync(path.join(gitdir, 'commondir'))
    ? path.resolve(
        gitdir,
        fs.readFileSync(path.join(gitdir, 'commondir'), 'utf8').trim()
      )
    : gitdir;
  const lp = path.join(common, ref);
  if (fs.existsSync(lp)) return fs.readFileSync(lp, 'utf8').trim().slice(0, 12);
  const packed = fs.readFileSync(path.join(common, 'packed-refs'), 'utf8');
  const m = packed.split('\n').find((l) => l.endsWith(` ${ref}`));
  return m ? m.slice(0, 12) : null;
}

// Where the runtime modules are: the dist's ESM build when it is at least
// as new as src, else src transpiled (each .ts file on its own, as tshy's
// output is) into the scratch directory.
export async function runtimeOf(target) {
  if (target.runtime) return target.runtime;
  const dist = path.join(target.root, 'dist/esm');
  const newest = (dir) =>
    Math.max(
      ...fs
        .readdirSync(dir)
        .filter((f) => /\.(ts|js)$/.test(f))
        .map((f) => fs.statSync(path.join(dir, f)).mtimeMs)
    );
  let dir;
  let how;
  if (
    target.runtimeMode !== 'src' &&
    fs.existsSync(path.join(dist, 'index.js')) &&
    newest(dist) >= newest(target.src)
  ) {
    dir = dist;
    how = 'dist';
  } else {
    if (target.runtimeMode === 'dist')
      throw new Error(
        `${target.root}: no up-to-date dist (run pnpm build there)`
      );
    const ts = (await import(pathToFileURL(target.tsPath).href)).default;
    dir = path.join(
      target.scratch,
      `runtime-${target.name}-${target.sha ?? 'x'}`
    );
    fs.mkdirSync(dir, { recursive: true });
    const req = createRequire(path.join(target.root, 'package.json'));
    for (const f of fs.readdirSync(target.src)) {
      if (!f.endsWith('.ts') || f.endsWith('.d.ts')) continue;
      const text = fs.readFileSync(path.join(target.src, f), 'utf8');
      let out = ts.transpileModule(text, {
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          verbatimModuleSyntax: false,
        },
        fileName: f,
      }).outputText;
      // bare imports resolve from the target's node_modules
      out = out.replace(/from '([^./][^']*)'/g, (m, spec) => {
        try {
          return `from '${pathToFileURL(req.resolve(spec)).href}'`;
        } catch {
          return m;
        }
      });
      fs.writeFileSync(path.join(dir, f.replace(/\.ts$/, '.js')), out);
    }
    how = 'src (transpiled)';
  }
  const req = createRequire(path.join(target.root, 'package.json'));
  target.runtime = {
    dir,
    how,
    index: pathToFileURL(path.join(dir, 'index.js')).href,
    express: pathToFileURL(path.join(dir, 'express.js')).href,
    zod: pathToFileURL(path.join(dir, 'zod.js')).href,
    zodLib: pathToFileURL(req.resolve('zod')).href,
  };
  return target.runtime;
}
