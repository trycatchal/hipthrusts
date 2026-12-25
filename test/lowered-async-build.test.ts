// The stored-value check in a build whose `async` functions were compiled
// to generators that call the global `new Promise(...)`, the library's
// included: esbuild with `supported: { 'async-await': false }`, as Angular's
// build does for every zone.js app (also Babel's
// transform-async-to-generator, TypeScript below ES2017). With zone.js or
// Bluebird as the global `Promise`, an `async` function there returns an
// instance of the global, not of the engine's Promise. Each scenario bundles
// test/fixtures/lowered-async-build with the repo's esbuild and runs the
// bundle in a child process.
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { storedValueSites } from './fixtures/stored-value-sites.js';

const fixtures = fileURLToPath(
  new URL('./fixtures/lowered-async-build/', import.meta.url)
);

type Scenario = {
  global: 'zone' | 'bluebird';
  order: 'before' | 'after';
  check: 'brand' | 'fallback';
};
type Report = {
  storedPromiseCheck: string;
  asyncCompiled: boolean;
  results: Array<{ site: string; case: string; result: string }>;
  fakeConstructions: number;
  nonInstanceThenCalls: number;
  unhandled: string[];
};

let outDir: string;
beforeAll(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), 'hipthrusts-lowered-'));
});
afterAll(async () => {
  await rm(outDir, { recursive: true, force: true });
});

// The bundle's entry: the global installed before or after the library
// loads, and process.getBuiltinModule hidden while it loads for the
// fallback.
async function bundle(scenario: Scenario): Promise<string> {
  const install = `import './install-${scenario.global}.js';`;
  const imports = [
    scenario.order === 'before' ? install : '',
    scenario.check === 'fallback'
      ? "import './hide-get-builtin-module.js';"
      : '',
    "import './library.js';",
    scenario.order === 'after' ? install : '',
    "import './report.js';",
  ];
  const outfile = path.join(
    outDir,
    `${scenario.global}-${scenario.order}-${scenario.check}.mjs`
  );
  await build({
    stdin: {
      contents: imports.join('\n'),
      resolveDir: fixtures,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    supported: { 'async-await': false },
    // Bluebird is CommonJS and requires Node builtins.
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
    outfile,
    logLevel: 'silent',
  });
  return outfile;
}

async function runBundle(
  outfile: string,
  mode: 'strict' | 'throw',
  recordUnhandled: boolean
): Promise<Report> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [`--unhandled-rejections=${mode}`, outfile],
    {
      env: { ...process.env, RECORD_UNHANDLED: recordUnhandled ? '1' : '0' },
    }
  );
  return JSON.parse(stdout.trim().split('\n').pop()!);
}

// Only each site's name and reason are read here; the bundle builds them
// from its own copy of the library.
const sites = storedValueSites({} as any);
const reasonOf = new Map(sites.map((site) => [site.name, site.reason]));

function expectEvery500(report: Report) {
  expect(report.asyncCompiled).toBe(true);
  expect(report.results).toHaveLength(sites.length * 4);
  for (const { site, case: label, result } of report.results) {
    expect(result, `${site}: ${label}`).toBe(`500: ${reasonOf.get(site)}`);
  }
  // Neither the tagged fake's constructor nor the global's `then` on
  // anything but its own instances ran.
  expect(report.fakeConstructions).toBe(0);
  expect(report.nonInstanceThenCalls).toBe(0);
}

const globals = ['zone', 'bluebird'] as const;

// With process.getBuiltinModule (Node 20.16+, 22.3+) the engine's
// Promise.prototype.then is taken from a Promise Node's own code made, so
// the build's compiled `async` doesn't matter.
describe.skipIf(typeof process.getBuiltinModule !== 'function').each(globals)(
  'the brand check: %s as the global Promise, installed before the library loads',
  (global) => {
    let outfile: string;
    beforeAll(async () => {
      outfile = await bundle({ global, order: 'before', check: 'brand' });
    }, 60_000);

    it('every stored Promise is a 500 and is marked handled (--unhandled-rejections=strict)', async () => {
      const report = await runBundle(outfile, 'strict', true);
      expect(report.storedPromiseCheck).toBe('brand');
      expectEvery500(report);
      expect(report.unhandled).toEqual([]);
    }, 60_000);

    it('the process survives --unhandled-rejections=throw with no listener', async () => {
      const report = await runBundle(outfile, 'throw', false);
      expect(report.storedPromiseCheck).toBe('brand');
      expectEvery500(report);
    }, 60_000);
  }
);

// Without process.getBuiltinModule the library can't find the engine's
// Promise.prototype.then in such a build, so only an instance of the
// global `Promise`, as it is or as it was when the library loaded, is
// marked handled. Every stored Promise is still a 500, and nothing else is
// passed to any `then`.
describe.each(
  globals.flatMap((global) =>
    (['before', 'after'] as const).map((order) => ({ global, order }))
  )
)(
  'the fallback check: $global as the global Promise, installed $order the library loads',
  ({ global, order }) => {
    it('every stored Promise is a 500, and only a native one can be left unhandled', async () => {
      const outfile = await bundle({ global, order, check: 'fallback' });
      const report = await runBundle(outfile, 'throw', true);
      expect(report.storedPromiseCheck).toBe('fallback');
      expectEvery500(report);
      // What the compiled `async` projector returns is an instance of the
      // global, so it is marked. A native Promise is an instance of the
      // global as it was when the library loaded, and so marked, only if
      // the app replaced the global afterwards; one from another realm
      // never is.
      const mayBeLeft = (reason: string) =>
        reason.startsWith('other realm ') ||
        (order === 'before' && reason.startsWith('ENOENT: '));
      expect(report.unhandled.filter((reason) => !mayBeLeft(reason))).toEqual(
        []
      );
    }, 60_000);
  }
);
