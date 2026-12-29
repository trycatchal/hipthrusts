// pnpm fuzz --target <dir> [--seed N] [--count M] [--baseline <dir>]
//           [--out <dir>] [--only <grammar-feature>] [--time <seconds>]
//           [--workers N] [--shrink-max N] [--no-shrink] [--runtime auto|dist|src]
//           [--predict-refusals]
// pnpm fuzz:smoke   (a fixed seed and count against this checkout; exits 1
//                    on any unsound-accepted case)
//
// A type-checker-vs-runtime fuzzer for hipthrusts: it generates small
// handlers (grammar.mjs), type-checks them against the target checkout's
// src (check.mjs), runs every combination of their values' branches
// through the express adapter on the target's runtime, checking what each
// stage gets against the type it declares (run.mjs), classifies each case
// (classify.mjs), shrinks each finding (shrink.mjs), checks the shrunk
// case against a baseline checkout, and writes findings.md / findings.json
// and a repro .ts plus a runtime demo .mjs per finding (report.mjs).
// Target-agnostic: the target's API (finishPipe, or the split's
// extendPipe) is detected from its src.
/* global structuredClone */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURES, generateCase } from './grammar.mjs';
import { loadTarget } from './target.mjs';
import { Engine } from './engine.mjs';
import { isFinding, shrinkKey, sentenceTemplate } from './classify.mjs';
import { shrink, sizeOf, functionsOf } from './shrink.mjs';
import {
  describeFinding,
  writeRepro,
  writeDemo,
  writeReport,
} from './report.mjs';
import { renderTs } from './render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');

function parseArgs(argv) {
  const a = { seed: 1, count: 500, shrinkMax: 40, time: 0, runtime: 'auto' };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    const next = () => argv[++i];
    if (x === '--target') a.target = next();
    else if (x === '--baseline') a.baseline = next();
    else if (x === '--seed') a.seed = Number(next());
    else if (x === '--count') a.count = Number(next());
    else if (x === '--out') a.out = next();
    else if (x === '--only') a.only = next();
    else if (x === '--time') a.time = Number(next());
    else if (x === '--workers') a.workers = Number(next());
    else if (x === '--shrink-max') a.shrinkMax = Number(next());
    else if (x === '--no-shrink') a.shrinkMax = 0;
    else if (x === '--runtime') a.runtime = next();
    else if (x === '--smoke') a.smoke = true;
    else if (x === '--predict-refusals') a.predict = true;
    else if (x === '--fail-on-unsound') a.failOnUnsound = true;
    else if (x === '--quiet') a.quiet = true;
    else if (x === '--help' || x === '-h') a.help = true;
    else throw new Error(`unknown argument ${x}`);
  }
  if (a.smoke) {
    a.target ??= repo;
    a.seed = 20261226;
    a.count = Math.min(a.count, 400);
    a.shrinkMax = 0;
    a.failOnUnsound = true;
  }
  return a;
}

const KEY_WORDS =
  /\b(blocked|principal|doc|scope|suspended|flag_a|readOnly|user|tenant|dryRun|note|kind|q|body|title|validated|other|extra|seen|seenBy|which\d+|mk\d+|flag\d+|Body\d+|Pojo\d+|Frag\d+|Acct\d+)\b/g;
// A shrunk case's shape, with its names numbered in order of appearance.
function skeleton(c) {
  const m = new Map();
  return renderTs({ ...c, id: 'x' }, 'finish')
    .replace(/function case_x\(\) \{\n/, '')
    .replace(KEY_WORDS, (w) => {
      if (!m.has(w)) m.set(w, `N${m.size}`);
      return m.get(w);
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const log = (q, ...x) => q || console.error(...x);

export async function main(argv) {
  const a = parseArgs(argv);
  if (a.help || !a.target) {
    console.log(
      fs
        .readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('\n')
        .slice(0, 7)
        .join('\n')
    );
    return a.help ? 0 : 2;
  }
  if (a.only && !FEATURES.includes(a.only)) {
    console.error(
      `--only: unknown feature ${a.only} (one of: ${FEATURES.join(', ')})`
    );
    return 2;
  }
  const out = path.resolve(
    a.out ?? fs.mkdtempSync(path.join(os.tmpdir(), 'hipthrusts-fuzz-'))
  );
  fs.mkdirSync(out, { recursive: true });
  const scratch = path.join(out, '.work');
  const target = loadTarget(a.target, { runtime: a.runtime, scratch });
  const engine = new Engine(target, {
    workers: a.workers,
    scratch,
    predict: !!a.predict,
  });
  await engine.init();
  let base = null;
  if (a.baseline) {
    const bt = loadTarget(a.baseline, { runtime: a.runtime, scratch });
    base = new Engine(bt, {
      workers: 1,
      scratch,
    });
    await base.init();
  }
  log(
    a.quiet,
    `target ${target.name} (${target.sha}, ${target.api} API, runtime ${target.runtime.how}); out ${out}`
  );

  // ---- the campaign ---------------------------------------------------------------
  const t0 = Date.now();
  const counts = { cases: 0, byClass: {}, predicted: {} };
  const bump = (k) => (counts.byClass[k] = (counts.byClass[k] || 0) + 1);
  // findings by pre-group key (the class, its sub-kind and sentence, the
  // kind that got the bad value, and the case's provider / reader / slot
  // features): a few kept per key, the rest counted
  const preKey = (r) => {
    const v = r.stats.violations[0] ?? r.stats.phantoms[0];
    const fs_ = r.case.feats.filter((f) =>
      /^(res|reader|to|zod|slot)-/.test(f)
    );
    return `${shrinkKey(r.k, r.verdict)}|${v?.kind ?? ''}|${fs_.join(',')}`;
  };
  const KEEP = 3;
  const pre = new Map();
  const dropped = [];
  let ndropped = 0;
  let combos = 0;
  const CHUNK = 240;
  for (let i = 0; i < a.count; i += CHUNK) {
    if (a.time && (Date.now() - t0) / 1000 > a.time) break;
    const cases = [];
    for (let j = i; j < Math.min(a.count, i + CHUNK); j++) {
      const c = generateCase(a.seed, j, { only: a.only });
      if (c) cases.push(c);
    }
    const res = await engine.evaluate(cases);
    const found = [];
    for (const r of res) {
      counts.cases++;
      combos += r.stats.runs;
      if (isFinding(r.k)) found.push(r);
      else bump(r.k.cls);
      if (r.k.under) {
        const pk = `${r.k.cls.slice('refused-predicted:'.length)} ${r.k.sub} ${r.k.under}`;
        counts.predicted[pk] = (counts.predicted[pk] || 0) + 1;
      }
    }
    // confirm the sampled findings with more combinations
    const sampled = found.filter((r) => !r.stats.exhaustive);
    if (sampled.length) {
      const again = await engine.evaluate(
        sampled.map((r) => ({ ...r.case, id: `${r.case.id}~c` })),
        { cap: 2048 }
      );
      again.forEach((r2, k) => {
        const r = sampled[k];
        if (shrinkKey(r2.k, r2.verdict) !== shrinkKey(r.k, r.verdict))
          r.dropped = `with ${r2.stats.runs} combinations: ${r2.k.cls}`;
      });
    }
    const kept = found.filter((r) => !r.dropped);
    for (const r of found)
      if (r.dropped) {
        ndropped++;
        bump('dropped-on-confirm');
        if (dropped.length < 50)
          dropped.push({ id: r.case.id, why: r.dropped });
      }
    await probePhantoms(engine, kept);
    for (const r of kept) {
      bump(reportedClass(r));
      const k = preKey(r);
      if (!pre.has(k)) pre.set(k, { rs: [], total: 0 });
      const g = pre.get(k);
      g.total++;
      if (g.rs.length < KEEP) g.rs.push(r);
    }
    log(
      a.quiet,
      `${counts.cases} cases, ${((Date.now() - t0) / 1000).toFixed(0)}s, rss ${(process.memoryUsage().rss / 2 ** 20).toFixed(0)}M, ${pre.size} groups: ${Object.entries(
        counts.byClass
      )
        .map(([k, n]) => `${k} ${n}`)
        .join(', ')}`
    );
  }
  const elapsed = (Date.now() - t0) / 1000;
  const throughput = {
    casesPerSec: counts.cases / elapsed,
    checkPerSec: engine.time.cases / (engine.time.check / 1000 || 1),
    runPerSec: engine.time.cases / (engine.time.run / 1000 || 1),
    combosPerCase: combos / (counts.cases || 1),
    seconds: elapsed,
  };
  const findings = [...pre.values()].flatMap((g) => g.rs);
  const unsoundCount = counts.byClass.unsound ?? 0;

  // ---- group, shrink, baseline -------------------------------------------------------------
  const reps = [];
  for (const g of pre.values()) reps.push(g.rs[0]);
  // the fail-opens first, then unsound, then the rest
  const rank = (r) =>
    failOpenOf(r)
      ? 0
      : reportedClass(r) === 'unsound'
        ? 1
        : r.k.cls === 'false-rejection'
          ? 2
          : 3;
  reps.sort((x, y) => rank(x) - rank(y));
  // (a snapshot before shrinking: the run's verdicts and pre-groups)
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(
    path.join(out, 'pre-shrink.json'),
    JSON.stringify({
      counts,
      throughput,
      preGroups: [...pre.entries()].map(([key, g]) => ({
        key,
        total: g.total,
        cls: reportedClass(g.rs[0]),
        failOpen: failOpenOf(g.rs[0]),
        ids: g.rs.map((r) => r.case.id),
        summary: describeFinding(g.rs[0]),
      })),
    })
  );
  // (a quarter of the shrink budget is kept for false rejections, so that
  // a run with many unsound groups still shrinks some of them)
  const isFR = (r) => r.k.cls === 'false-rejection';
  const nFR = Math.min(reps.filter(isFR).length, Math.floor(a.shrinkMax / 4));
  const toShrink = [
    ...reps.filter((r) => !isFR(r)).slice(0, a.shrinkMax - nFR),
  ];
  toShrink.push(...reps.filter(isFR).slice(0, a.shrinkMax - toShrink.length));
  const picked = new Set(toShrink);
  const unshrunk = reps
    .filter((r) => !picked.has(r))
    .map((r) => ({
      id: r.case.id,
      cls: reportedClass(r),
      sub: r.k.sub,
      summary: describeFinding(r),
    }));
  const shrunk = [];
  for (const [i, r] of toShrink.entries()) {
    let s;
    try {
      s = await shrink(engine, r);
    } catch (e) {
      // (a shrinker bug keeps the finding unshrunk, rather than losing
      // the run)
      log(a.quiet, `shrink ${r.case.id} failed: ${e?.message ?? e}`);
      s = {
        case: r.case,
        verdict: r.verdict,
        stats: r.stats,
        k: r.k,
        rounds: 0,
      };
    }
    s.from = r;
    s.preCount = pre.get(preKey(r)).total;
    shrunk.push(s);
    log(
      a.quiet,
      `shrunk ${i + 1}/${toShrink.length}: ${r.case.id} ${r.k.cls} ${sizeOf(r.case)} -> ${sizeOf(s.case)} chars in ${s.rounds} rounds`
    );
  }
  await probePhantoms(engine, shrunk);
  // root causes: the same check (class, sentence) and the same shrunk shape
  const roots = new Map();
  for (const s of shrunk) {
    const k = `${shrinkKey(s.k, s.verdict)}|${sentenceTemplate(s.verdict.sentence) ?? ''}|${skeleton(s.case)}`;
    if (!roots.has(k)) roots.set(k, { ...s, members: [] });
    roots.get(k).members.push(s);
  }
  const groups = [...roots.values()];
  if (base && groups.length) {
    const bres = await base.evaluate(
      groups.map((g) => ({ ...g.case, id: `${g.case.id}~base` })),
      { cap: 2048 }
    );
    groups.forEach((g, i) => {
      const b = bres[i];
      g.baseRes = b;
      if (g.k.cls === 'unsound' || g.k.cls.startsWith('accepted')) {
        g.baseline = b.verdict.rejected
          ? `regression vs baseline (it rejects: ${b.verdict.sentence ?? b.verdict.text.split('\n')[0].slice(0, 160)})`
          : b.k.cls === g.k.cls
            ? `pre-existing (the baseline also accepts it, and its runtime shows the same: ${describeFinding(b)})`
            : `the baseline accepts it, classified ${b.k.cls}`;
      } else if (g.k.cls === 'false-rejection') {
        g.baseline = b.verdict.rejected
          ? `pre-existing (the baseline rejects it too: ${b.verdict.sentence ?? b.verdict.text.split('\n')[0].slice(0, 160)})`
          : 'regression vs baseline (it accepts it)';
      }
    });
  }
  // a phantom key: does the target also accept the key read as required?
  // (then the types count a provider that never provides it; else they
  // only think it may, and the finding is the types' imprecision)
  // an unannotated reader that got what it doesn't expect: is its
  // parameter typed any (an inline stage tsc gave no context type)?
  for (const g of groups) {
    if (g.k.cls !== 'unsound') continue;
    const c2 = structuredClone(g.case);
    c2.id = `${g.case.id}~probe`;
    const fns = functionsOf(c2);
    const v = g.stats.violations.find((x) => x.path !== 'result');
    const ph = g.stats.phantoms[0];
    if (v && g.k.sub !== 'phantom-key') {
      const f = fns.get(v.reader);
      if (!f || !f.params.some((x) => !x.decl)) continue;
      f.probeAny = true;
      const [p] = await engine.evaluate([c2]);
      g.inlineAny =
        p.verdict.rejected &&
        /'"typed"' is not assignable to type '"any"'/.test(p.verdict.text);
      g.probe = g.inlineAny
        ? `the unannotated ${v.kind} parameter is typed any (tsc gave it no context type)`
        : `the unannotated ${v.kind} parameter has a context type (not any)`;
      continue;
    }
    if (ph && g.phantom) {
      g.probe = g.phantom.text;
      g.probeDefinite = g.phantom.definite;
    }
  }

  // ---- write ---------------------------------------------------------------------------
  const rdir = path.join(out, 'repros');
  let n = 0;
  for (const g of groups) {
    g.rcls = reportedClass(g);
    g.failOpen = failOpenOf(g);
    const name = `${String(++n).padStart(3, '0')}-${g.rcls.replace(/[^\w]+/g, '-')}${g.failOpen ? '-failopen' : ''}`;
    const r = writeRepro(rdir, name, g, target, {
      baseline: g.baseline && { name: base.target.name, text: g.baseline },
      probe: g.probe,
    });
    await writeDemo({ ...r, target });
    g.repro = { ts: r.ts, mjs: r.mjs };
    g.title = describeFinding(g);
    g.code = renderTs({ ...g.case, id: name }, target.api).trim();
    const fsum = new Set();
    for (const m of g.members) for (const f of m.from.case.feats) fsum.add(f);
    g.features = [...fsum].sort();
    g.count = g.members.reduce((x, m) => x + m.preCount, 0);
    g.cls = `${g.rcls}${g.failOpen ? ' (fail-open)' : ''}${g.k.sub ? ` — ${g.k.sub}` : ''}`;
  }
  const json = {
    target: {
      root: target.root,
      sha: target.sha,
      api: target.api,
      types: target.types,
      runtime: target.runtime.how,
    },
    baseline: base && { root: base.target.root, sha: base.target.sha },
    seed: a.seed,
    only: a.only ?? null,
    counts,
    throughput,
    findings: findings.map((r) => ({
      id: r.case.id,
      cls: reportedClass(r),
      sub: r.k.sub,
      failOpen: failOpenOf(r),
      phantom: r.phantom ?? null,
      sentence: r.verdict.sentence,
      feats: r.case.feats,
      summary: describeFinding(r),
    })),
    dropped: { count: ndropped, sample: dropped },
    preGroups: [...pre.entries()].map(([key, g]) => ({
      key,
      total: g.total,
      cls: reportedClass(g.rs[0]),
      ids: g.rs.map((r) => r.case.id),
    })),
    groups: groups.map((g) => ({
      cls: g.rcls,
      sub: g.k.sub,
      failOpen: g.failOpen,
      title: g.title,
      sentence: g.verdict.sentence,
      baseline: g.baseline ?? null,
      probe: g.probe ?? null,
      probeDefinite: g.probeDefinite ?? null,
      count: g.count,
      features: g.features,
      repro: g.repro,
      code: g.code,
      from: g.members.map((m) => m.from.case.id),
    })),
    unshrunk,
  };
  writeReport(out, {
    target,
    baseline: base?.target,
    findings,
    counts,
    throughput,
    groups,
    unshrunk,
    json,
    seed: a.seed,
    only: a.only,
    workers: engine.checker.nworkers,
  });
  await engine.close();
  if (base) await base.close();
  const unsound = unsoundCount;
  console.log(
    `${counts.cases} cases in ${elapsed.toFixed(0)}s (${throughput.casesPerSec.toFixed(1)}/s); unsound ${unsound}, false-rejection ${counts.byClass['false-rejection'] ?? 0}, accepted-fault ${counts.byClass['accepted-fault'] ?? 0}; ${groups.length} shrunk root causes; ${path.join(out, 'findings.md')}`
  );
  return a.failOnUnsound && unsound > 0 ? 1 : 0;
}

// A phantom key's probe case: the key read as required (or null if the
// reader's declaration can't be changed).
function phantomProbeCase(c, ph) {
  const c2 = structuredClone(c);
  c2.id = `${c.id}~ph`;
  const f = functionsOf(c2).get(ph.reader);
  let changed = false;
  for (const x of f?.params ?? []) {
    const segs = ph.path.split('.');
    if (x.decl) changed = requireAt(x.decl, segs) || changed;
    for (const pin of x.pins || [])
      if (pin.rel.join('.') === ph.path && pin.t.t === 'or') {
        pin.t = pin.t.m.find((m) => m.t !== 'undef') ?? pin.t;
        changed = true;
      }
  }
  return changed ? c2 : null;
}

// Probe the phantom-key findings: read as required, is the case accepted
// too (the types count a provider that never provides the key: a
// definite hole, fail-open if the required read passes an authorizer)?
// Else the types only think some stage may provide it.
export async function probePhantoms(engine, rs) {
  const todo = [];
  for (const r of rs) {
    if (r.k.sub !== 'phantom-key' || r.phantom) continue;
    const c2 = phantomProbeCase(r.case, r.stats.phantoms[0]);
    if (c2) todo.push([r, c2]);
    else
      r.phantom = {
        definite: false,
        text: "the reader's declaration can't be made required",
      };
  }
  const res = await engine.evaluate(
    todo.map(([, c2]) => c2),
    { cap: 256 }
  );
  todo.forEach(([r], i) => {
    const p = res[i];
    r.phantom = p.verdict.rejected
      ? {
          definite: false,
          text: `read as required, it is rejected (${p.verdict.sentence ?? `TS${p.verdict.codes[0]}`}): the types think some stage may provide it`,
        }
      : {
          definite: true,
          failOpen: !!p.k.failOpen,
          text: `read as required, it is accepted too: the types count it as always provided (${describeFinding(p)})`,
        };
  });
}

// The class a finding is reported (and counted) under: a phantom key the
// types only think may be provided is 'phantom-maybe', not unsound.
export const reportedClass = (r) =>
  r.k.sub === 'phantom-key' && r.phantom && !r.phantom.definite
    ? 'phantom-maybe'
    : r.k.cls;
const failOpenOf = (r) =>
  r.k.sub === 'phantom-key' ? !!r.phantom?.failOpen : !!r.k.failOpen;

// Make the key at path segs required in a declared object type (and drop
// undefined from its type). Returns whether it changed anything.
function requireAt(t, segs) {
  if (t.t !== 'obj') return false;
  const p = t.p.find((x) => x.n === segs[0]);
  if (!p) return false;
  if (segs.length > 1) return requireAt(p.t, segs.slice(1));
  let changed = p.o;
  p.o = false;
  if (p.t.t === 'or' && p.t.m.some((m) => m.t === 'undef')) {
    const m = p.t.m.filter((x) => x.t !== 'undef');
    p.t = m.length === 1 ? m[0] : { ...p.t, m };
    changed = true;
  }
  return changed;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(2);
    }
  );
}
