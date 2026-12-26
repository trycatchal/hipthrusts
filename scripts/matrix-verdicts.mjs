// Per-case verdicts of the stage-shape matrix under two srcs, after
// compare-upstream.mjs has extracted them (.upstream/ref-<sha> and
// .upstream/under-test).
//
//   node scripts/matrix-verdicts.mjs [--sha <short sha>] [--out <file.md>]
//
// For each case (`// entry/kind/shape/defect` above one statement): does the
// statement compile under each src, and with which hipthrusts sentence.
// Groups the outcomes by shape: same verdict, refused here (a refusal
// sentence where the ref compiled or reported something else), stricter or
// looser here, and FAIL-OPEN (a defect the ref rejects that compiles here).
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const root = path.resolve(new URL('..', import.meta.url).pathname);
const work = path.join(root, '.upstream');
const sha =
  opt('sha', '') ||
  fs.readdirSync(work).find((d) => d.startsWith('ref-'))?.slice(4);
const out = opt('out', '');

const REFUSAL =
  /union of fragments|index signature|may be undefined|union of functions|is typed any, so|context parameter is optional|unannotated parameter/;

function verdicts(dir) {
  const files = fs
    .readdirSync(path.join(dir, 'test/regression'))
    .filter((f) => f.startsWith('stage-shape-matrix-'))
    .map((f) => path.join(dir, 'test/regression', f));
  const cfg = ts.getParsedCommandLineOfConfigFile(
    path.join(root, 'tsconfig.test.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} }
  );
  const program = ts.createProgram(files, { ...cfg.options, noEmit: true, incremental: false });
  const res = {};
  for (const f of files) {
    const sf = program.getSourceFile(f);
    const lines = sf.text.split('\n');
    const diags = program.getSemanticDiagnostics(sf);
    const byLine = new Map();
    for (const d of diags) {
      if (d.start === undefined) continue;
      const l = sf.getLineAndCharacterOfPosition(d.start).line;
      const m = ts.flattenDiagnosticMessageText(d.messageText, ' ');
      const sent = m.match(/hipthrusts: ([^"]*)"/)?.[1] || m.slice(0, 120);
      if (!byLine.has(l)) byLine.set(l, []);
      byLine.get(l).push(sent);
    }
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^\/\/ ([\w-]+\/\w+\/[\w+-]+\/[\w-]+)$/);
      if (!m) continue;
      let j = i + 1;
      while (j < lines.length && /^\s*\/\//.test(lines[j])) j++;
      res[m[1]] = byLine.get(j) || null;
    }
  }
  return res;
}

const ref = verdicts(path.join(work, `ref-${sha}`));
const mine = verdicts(path.join(work, 'under-test'));
const groups = {};
const failOpen = [];
for (const id of Object.keys(ref)) {
  const [, , shape, defect] = id.split('/');
  const r = ref[id];
  const m = mine[id];
  let k;
  if (r && !m) {
    k = 'FAIL-OPEN here';
    failOpen.push({ id, ref: r[0] });
  } else if (!r && !m) k = 'both compile';
  else if (!r && m) k = REFUSAL.test(m.join(' ')) ? 'refused here (ref compiles)' : 'stricter here';
  else if (r.join() === m.join()) k = 'same sentence';
  else k = REFUSAL.test(m.join(' ')) ? 'both reject; refusal sentence here' : 'both reject; other sentence';
  ((groups[shape] ||= {})[k] ||= []).push(defect);
}
const cols = [
  'same sentence',
  'both reject; other sentence',
  'both reject; refusal sentence here',
  'refused here (ref compiles)',
  'stricter here',
  'both compile',
  'FAIL-OPEN here',
];
let md = `# Stage-shape matrix: ref ${sha} vs this src (${Object.keys(ref).length} cases)\n\n`;
md += `| shape | ${cols.join(' | ')} |\n|${'---|'.repeat(cols.length + 1)}\n`;
const tot = Object.fromEntries(cols.map((c) => [c, 0]));
for (const [shape, g] of Object.entries(groups)) {
  md += `| ${shape} | ${cols.map((c) => { tot[c] += (g[c] || []).length; return (g[c] || []).length || ''; }).join(' | ')} |\n`;
}
md += `| **total** | ${cols.map((c) => `**${tot[c]}**`).join(' | ')} |\n`;
if (failOpen.length) {
  md += `\n## FAIL-OPEN cases\n`;
  for (const f of failOpen) md += `- ${f.id}: ref says ${f.ref}\n`;
}
const other = [];
for (const id of Object.keys(ref)) {
  const r = ref[id], m = mine[id];
  if (r && m && r.join() !== m.join() && !REFUSAL.test(m.join(' '))) other.push(`- ${id}\n  - ref: ${r[0]}\n  - here: ${m[0]}`);
}
if (other.length) md += `\n## Both reject, other sentence (first 40 of ${other.length})\n${other.slice(0, 40).join('\n')}\n`;
if (out) fs.writeFileSync(out, md);
else process.stdout.write(md);
if (args.includes('--list')) {
  const want = opt('list', '');
  for (const id of Object.keys(ref)) {
    const [, , shape] = id.split('/');
    if (shape !== want) continue;
    const r = ref[id], m = mine[id];
    if ((!r && m) || (r && m && REFUSAL.test(m.join(' ')))) console.log(`${id}\n  ref: ${r ? r[0].slice(0, 120) : '(compiles)'}\n  here: ${m[0].slice(0, 160)}`);
  }
}
