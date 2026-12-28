// The type verdict: many cases per program, one function per case, checked
// with the target's own TypeScript against the target's src. Each file is
// virtual (never written), placed inside the target so that its imports
// resolve as the target's own tests' do. A diagnostic is mapped to the case
// whose function holds it. Runs in worker threads, each keeping its last
// program so the library's files are parsed once.
import os from 'node:os';
import path from 'node:path';
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { imports, TS_PREAMBLE, renderTs } from './render.mjs';

const self = fileURLToPath(import.meta.url);
const RECYCLE = 10;

// The first hipthrusts sentence in a diagnostic's text (or the split's
// unannotated-context marker type).
export function sentenceOf(text) {
  const m = /hipthrusts: (.*?)"(?=[;\s}]|$)/s.exec(text);
  if (m) return m[1];
  if (/HTPipe_does_not_type_inline_ctx/.test(text))
    return 'HTPipe_does_not_type_inline_ctx__annotate_it_or_use_extendPipe';
  return null;
}

export class Checker {
  constructor(
    target,
    { workers = Math.max(1, Math.min(3, os.availableParallelism() - 1)) } = {}
  ) {
    this.target = target;
    this.pool = [];
    this.queue = [];
    this.nworkers = workers;
    this.seq = 0;
  }
  start() {
    for (let i = 0; i < this.nworkers; i++) this.pool.push(this.spawn(i));
  }
  // A worker, recycled after RECYCLE batches: tsc's memory grows with
  // each program, and a long campaign would run out of it.
  spawn(i) {
    const w = new Worker(self, {
      workerData: {
        root: this.target.root,
        src: this.target.src,
        tsPath: this.target.tsPath,
        api: this.target.api,
        slot: i,
      },
      resourceLimits: { maxOldGenerationSizeMb: 3072 },
    });
    w.unref();
    const entry = { w, busy: null, jobs: 0, slot: i };
    w.on('message', (m) => {
      const job = entry.busy;
      entry.busy = null;
      if (m.error) job.reject(new Error(m.error));
      else job.resolve(m.result);
      if (++entry.jobs >= RECYCLE) {
        w.terminate();
        this.pool[this.pool.indexOf(entry)] = this.spawn(i);
      }
      this.pump();
    });
    w.on('error', (e) => {
      if (entry.busy) entry.busy.reject(e);
      entry.busy = null;
    });
    return entry;
  }
  pump() {
    for (const e of this.pool) {
      if (e.busy || !this.queue.length) continue;
      const job = this.queue.shift();
      e.busy = job;
      e.w.postMessage({ cases: job.cases, n: job.n });
    }
  }
  // cases: [{ id, code }] (code from renderTs); resolves to
  // { [id]: { rejected, codes, sentence, text } }
  check(cases) {
    if (!this.pool.length) this.start();
    return new Promise((resolve, reject) => {
      this.queue.push({ cases, resolve, reject, n: this.seq++ });
      this.pump();
    });
  }
  async checkAll(cases, batch = 60) {
    const parts = [];
    for (let i = 0; i < cases.length; i += batch)
      parts.push(this.check(cases.slice(i, i + batch)));
    return Object.assign({}, ...(await Promise.all(parts)));
  }
  async close() {
    await Promise.all(this.pool.map((e) => e.w.terminate()));
    this.pool = [];
  }
}

// Render the cases of a batch as one file's text, with each case's range.
export function batchText(api, cases, hip) {
  let text = imports(api, hip) + TS_PREAMBLE;
  const ranges = [];
  for (const c of cases) {
    const start = text.length;
    text += c.code;
    ranges.push([c.id, start, text.length]);
  }
  return { text, ranges };
}

export const tsCode = (c, api) => ({ id: c.id, code: renderTs(c, api) });

if (!isMainThread) {
  const { root, src, tsPath, api, slot } = workerData;
  const ts = (await import(pathToFileURL(tsPath).href)).default;
  const hip = {
    index: 'hipthrusts',
    express: 'hipthrusts/express',
    zod: 'hipthrusts/zod',
    zodLib: 'zod',
  };
  const options = {
    target: ts.ScriptTarget.ES2022,
    lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noImplicitAny: true,
    strictNullChecks: true,
    noImplicitThis: true,
    noImplicitReturns: true,
    esModuleInterop: true,
    skipLibCheck: true,
    noEmit: true,
    types: [],
    baseUrl: root,
    paths: {
      hipthrusts: [path.join(src, 'index.ts')],
      'hipthrusts/*': [path.join(src, '*.ts')],
    },
  };
  const virtual = new Map();
  const host = ts.createCompilerHost(options, true);
  const baseGet = host.getSourceFile.bind(host);
  const cache = new Map();
  host.getSourceFile = (fileName, lang, onError, create) => {
    if (virtual.has(fileName))
      return ts.createSourceFile(fileName, virtual.get(fileName), lang, true);
    if (!create && cache.has(fileName)) return cache.get(fileName);
    const sf = baseGet(fileName, lang, onError, create);
    if (sf) cache.set(fileName, sf);
    return sf;
  };
  const baseExists = host.fileExists.bind(host);
  host.fileExists = (f) => virtual.has(f) || baseExists(f);
  const baseRead = host.readFile.bind(host);
  host.readFile = (f) => (virtual.has(f) ? virtual.get(f) : baseRead(f));
  let old;
  parentPort.on('message', ({ cases, n }) => {
    try {
      const file = path
        .join(root, `.fuzz-virtual-${slot}-${n}.ts`)
        .split(path.sep)
        .join('/');
      const { text, ranges } = batchText(api, cases, hip);
      virtual.clear();
      virtual.set(file, text);
      const program = ts.createProgram([file], options, host, old);
      old = program;
      const sf = program.getSourceFile(file);
      const diags = [
        ...program.getSyntacticDiagnostics(sf),
        ...program.getSemanticDiagnostics(sf),
      ];
      const result = {};
      for (const [id] of ranges)
        result[id] = { rejected: false, codes: [], sentence: null, text: '' };
      const stray = [];
      for (const d of diags) {
        const at = d.start ?? -1;
        const hit = ranges.find(([, s, e]) => at >= s && at < e);
        const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
        if (!hit) {
          stray.push(`TS${d.code} ${msg.slice(0, 300)}`);
          continue;
        }
        const r = result[hit[0]];
        r.rejected = true;
        r.codes.push(d.code);
        if (r.text.length < 4000)
          r.text += `TS${d.code} ${msg.slice(0, 2000)}\n`;
        if (!r.sentence) r.sentence = sentenceOf(msg);
        if (!r.line) {
          const lc = sf.getLineAndCharacterOfPosition(at);
          const s0 = sf.getLineAndCharacterOfPosition(hit[1]);
          r.line = lc.line - s0.line + 1;
        }
      }
      if (stray.length)
        throw new Error(`errors outside the cases: ${stray.join(' | ')}`);
      parentPort.postMessage({ result });
    } catch (e) {
      parentPort.postMessage({ error: String(e && e.stack ? e.stack : e) });
    }
  });
}
