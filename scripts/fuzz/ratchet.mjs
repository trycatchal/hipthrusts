// pnpm fuzz:ratchet --target <dir> [--record] [--file <baseline.json>]
//                   [--out <results.json>] [--seeds a,b,…] [--count N]
//
// A deterministic ratchet over fixed case ids: the seeds in SEEDS, ids
// <seed>-0 … <seed>-(COUNT-1), each classified as the campaign classifies
// it (the type verdict, the runtime oracle, the confirmation of sampled
// findings with more combinations, and the phantom-key probe; no
// shrinking, no --predict-refusals: the target's own verdicts). Every id
// gets its class, and every finding its root-cause group (its reported
// class, the check that made it, the kind of stage that got the bad value,
// and the case's provider / reader / slot features: the campaign's
// pre-shrink group).
//
// With --record, writes the classes and groups to the baseline file
// (ratchet-baseline.json next to this script). Without it, compares the
// run with the baseline and exits 1 if
//   - an id is now unsound or accepted-fault and was neither (or is now a
//     worse one of them: accepted-fault -> unsound, or a fail-open that
//     wasn't), or
//   - a finding's root-cause group is new, unless every id in it moved
//     there from a worse class (an unsound case that now fails closed with
//     a 500 forms an accepted-fault group the baseline didn't have: that
//     is the improvement, not a new root cause).
// It prints the improvements (ids in a less severe class than before) and
// the other changes. Exit 2 on a usage error or when the baseline was
// recorded with other seeds or another count.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCase } from './grammar.mjs';
import { loadTarget } from './target.mjs';
import { Engine } from './engine.mjs';
import { isFinding, shrinkKey } from './classify.mjs';
import { probePhantoms, reportedClass } from './cli.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SEEDS = [4242, 777, 31337, 2026];
export const COUNT = 2500;
const DEFAULT_FILE = path.join(here, 'ratchet-baseline.json');
const CHUNK = 240;

// How bad a class is: the ratchet's order.
const SEVERITY = {
  'unsound!': 6, // unsound and fail-open
  unsound: 5,
  'accepted-fault': 4,
  'accepted-threw': 3,
  'phantom-maybe': 2,
  'false-rejection': 1,
};
const sev = (e) => SEVERITY[e.failOpen ? `${e.cls}!` : e.cls] ?? 0;
const BAD = new Set(['unsound', 'accepted-fault']);

function parseArgs(argv) {
  const a = { file: DEFAULT_FILE, seeds: SEEDS, count: COUNT };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    const next = () => argv[++i];
    if (x === '--target') a.target = next();
    else if (x === '--record') a.record = true;
    else if (x === '--file') a.file = path.resolve(next());
    else if (x === '--out') a.out = path.resolve(next());
    else if (x === '--seeds') a.seeds = next().split(',').map(Number);
    else if (x === '--count') a.count = Number(next());
    else if (x === '--workers') a.workers = Number(next());
    else if (x === '--help' || x === '-h') a.help = true;
    else throw new Error(`unknown argument ${x}`);
  }
  return a;
}

// The pre-shrink group of a finding (cli.mjs's preKey, with the reported
// class in front).
function groupOf(r) {
  const v = r.stats.violations[0] ?? r.stats.phantoms[0];
  const fs_ = r.case.feats.filter((f) => /^(res|reader|to|zod|slot)-/.test(f));
  return `${reportedClass(r)}|${shrinkKey(r.k, r.verdict)}|${v?.kind ?? ''}|${fs_.join(',')}`;
}

// Every id of every seed, classified: { id: { cls, failOpen, group } }.
async function run(a, log) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'hipthrusts-ratchet-'));
  const target = loadTarget(a.target, { scratch });
  const engine = new Engine(target, { workers: a.workers, scratch });
  await engine.init();
  log(
    `target ${target.name} (${target.sha}, ${target.api} API, runtime ${target.runtime.how}); seeds ${a.seeds.join(',')} x ${a.count}`
  );
  const t0 = Date.now();
  const cases = {};
  try {
    for (const seed of a.seeds) {
      for (let i = 0; i < a.count; i += CHUNK) {
        const batch = [];
        for (let j = i; j < Math.min(a.count, i + CHUNK); j++) {
          const c = generateCase(seed, j, {});
          if (c) batch.push(c);
        }
        const res = await engine.evaluate(batch);
        // (as the campaign does: a sampled finding is confirmed with more
        // combinations, and the confirmed classification is the one kept)
        const sampled = res.filter(
          (r) => isFinding(r.k) && !r.stats.exhaustive
        );
        if (sampled.length) {
          const again = await engine.evaluate(
            sampled.map((r) => ({ ...r.case, id: `${r.case.id}~c` })),
            { cap: 2048 }
          );
          again.forEach((r2, k) => {
            const r = sampled[k];
            r.k = r2.k;
            r.stats = r2.stats;
            r.verdict = r2.verdict;
          });
        }
        await probePhantoms(
          engine,
          res.filter((r) => isFinding(r.k))
        );
        for (const r of res) {
          const cls = isFinding(r.k)
            ? reportedClass(r)
            : `${r.k.cls}${r.k.cls === 'ok' ? `:${r.k.sub}` : ''}`;
          const e = { cls };
          if (isFinding(r.k)) {
            e.group = groupOf(r);
            if (r.k.sub === 'phantom-key' ? r.phantom?.failOpen : r.k.failOpen)
              e.failOpen = true;
          }
          cases[r.case.id] = e;
        }
        log(
          `seed ${seed}: ${Math.min(a.count, i + CHUNK)}/${a.count}, ${((Date.now() - t0) / 1000).toFixed(0)}s`
        );
      }
    }
  } finally {
    await engine.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  return { target, cases, seconds: (Date.now() - t0) / 1000 };
}

// The baseline's form: groups interned, an entry per id.
function pack({ target, cases }, a) {
  const groups = [];
  const gi = new Map();
  const out = {};
  for (const [id, e] of Object.entries(cases)) {
    if (!e.group) {
      out[id] = e.cls;
      continue;
    }
    if (!gi.has(e.group)) {
      gi.set(e.group, groups.length);
      groups.push(e.group);
    }
    out[id] = [e.cls, gi.get(e.group), ...(e.failOpen ? [1] : [])];
  }
  return {
    note: 'pnpm fuzz:ratchet --record writes this; see scripts/fuzz/ratchet.mjs',
    sha: target.sha,
    seeds: a.seeds,
    count: a.count,
    groups,
    cases: out,
  };
}
function unpack(b) {
  const cases = {};
  for (const [id, v] of Object.entries(b.cases))
    cases[id] =
      typeof v === 'string'
        ? { cls: v }
        : {
            cls: v[0],
            group: b.groups[v[1]],
            ...(v[2] ? { failOpen: true } : {}),
          };
  return cases;
}

const show = (e) => `${e.cls}${e.failOpen ? ' (fail-open)' : ''}`;

export function compare(base, now) {
  const failing = [];
  const improved = [];
  const changed = [];
  const baseGroups = new Set(
    Object.values(base)
      .map((e) => e.group)
      .filter(Boolean)
  );
  const newGroups = new Map();
  for (const [id, e] of Object.entries(now)) {
    const b = base[id];
    if (!b) {
      failing.push(`${id}: not in the baseline (seeds or count changed?)`);
      continue;
    }
    const [sb, sn] = [sev(b), sev(e)];
    const line = `${id}: ${show(b)} -> ${show(e)}`;
    if (BAD.has(e.cls) && (!BAD.has(b.cls) || sn > sb)) failing.push(line);
    else if (sn < sb) improved.push(line);
    else if (
      b.cls !== e.cls ||
      b.group !== e.group ||
      !!b.failOpen !== !!e.failOpen
    )
      changed.push(line);
    if (e.group && !baseGroups.has(e.group)) {
      if (!newGroups.has(e.group)) newGroups.set(e.group, []);
      newGroups.get(e.group).push({ id, worse: sn >= sb, line });
    }
  }
  const groupsFailing = [];
  const groupsFromImprovements = [];
  for (const [g, ms] of newGroups) {
    const text = `${g}\n    ${ms.map((m) => m.line).join('\n    ')}`;
    if (ms.some((m) => m.worse)) groupsFailing.push(text);
    else groupsFromImprovements.push(text);
  }
  return { failing, improved, changed, groupsFailing, groupsFromImprovements };
}

export async function main(argv) {
  const a = parseArgs(argv);
  if (a.help || !a.target) {
    console.log(
      fs
        .readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('\n')
        .slice(0, 25)
        .join('\n')
    );
    return a.help ? 0 : 2;
  }
  const log = (...x) => console.error(...x);
  let base = null;
  if (!a.record) {
    if (!fs.existsSync(a.file)) {
      console.error(`no baseline at ${a.file} (record one with --record)`);
      return 2;
    }
    base = JSON.parse(fs.readFileSync(a.file, 'utf8'));
    if (base.seeds.join(',') !== a.seeds.join(',') || base.count !== a.count) {
      console.error(
        `the baseline was recorded with seeds ${base.seeds.join(',')} x ${base.count}; this run is ${a.seeds.join(',')} x ${a.count}`
      );
      return 2;
    }
  }
  const r = await run(a, log);
  const counts = {};
  for (const e of Object.values(r.cases))
    counts[show(e)] = (counts[show(e)] || 0) + 1;
  const summary = Object.entries(counts)
    .sort((x, y) => y[1] - x[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
  const packed = pack(r, a);
  if (a.out) fs.writeFileSync(a.out, `${JSON.stringify(packed, null, 1)}\n`);
  if (a.record) {
    fs.writeFileSync(a.file, `${JSON.stringify(packed, null, 1)}\n`);
    console.log(
      `recorded ${Object.keys(r.cases).length} ids at ${r.target.sha} in ${r.seconds.toFixed(0)}s (${packed.groups.length} groups): ${summary}`
    );
    return 0;
  }
  const c = compare(unpack(base), r.cases);
  const list = (title, xs) =>
    xs.length && console.log(`${title} (${xs.length}):\n  ${xs.join('\n  ')}`);
  console.log(
    `${Object.keys(r.cases).length} ids at ${r.target.sha} vs the baseline at ${base.sha}, in ${r.seconds.toFixed(0)}s: ${summary}`
  );
  list('improved', c.improved);
  list('new groups, all from improved ids', c.groupsFromImprovements);
  list('changed, not worse', c.changed);
  list('FAILING: now unsound or accepted-fault', c.failing);
  list('FAILING: new root-cause groups', c.groupsFailing);
  const fail = c.failing.length + c.groupsFailing.length;
  console.log(fail ? 'ratchet: FAIL' : 'ratchet: pass');
  return fail ? 1 : 0;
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
