// Runs another branch's type tests against this checkout's src (or any
// src), so two re-typings of HTPipe can be compared on the same tests as
// both evolve.
//
//   node scripts/compare-upstream.mjs [--ref <git ref>] [--src <dir>]
//        [--tests <glob-ish prefix>] [--out <report.md>] [--json <file>]
//
// --ref   the branch whose test/ tree is used (default: the rebuild
//         branch, fetched first). Its src is the baseline: each test file
//         is also checked against the ref's own src, so a difference is
//         attributable to the src under test, not to the tool.
// --src   the src to test (default: ./src).
//
// Each `// @ts-expect-error - <sentence>` line becomes a recorded
// expectation for the line after it (the directive itself is removed, so
// tsc reports the real error, whose text is compared with the sentence).
// The report lists, per file: expectations with no error now ("missing":
// a check the src under test lacks, or a shape it no longer accepts in the
// same place), errors where none was expected ("new"), and expectations
// whose error text no longer contains the sentence ("changed").
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};
const root = path.resolve(new URL('..', import.meta.url).pathname);
const ref = opt('ref', 'origin/claude/elegant-ritchie-lklscd');
const srcUnderTest = path.resolve(opt('src', path.join(root, 'src')));
const only = opt('tests', '');
const out = opt('out', '');
const jsonOut = opt('json', '');
// --absolute: no baseline; report every expectation the src under test
// doesn't meet (to check a branch's own tests' sentences).
const absolute = args.includes('--absolute');

const git = (...a) =>
  execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
if (ref.startsWith('origin/')) {
  try {
    git('fetch', '-q', 'origin', ref.slice('origin/'.length));
  } catch (e) {
    console.error(`warning: fetch failed (${e.message.split('\n')[0]})`);
  }
}
const sha = git('rev-parse', '--short', ref);

// .upstream/<name>/{src,test}: test/ sits next to src/ as in the repo, so
// the tests' relative imports resolve, and node_modules resolves upward.
const work = path.join(root, '.upstream');
function extract(name, srcFrom) {
  const dir = path.join(work, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const tar = execFileSync('git', ['archive', ref, 'test'], { cwd: root, maxBuffer: 1 << 30 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  if (srcFrom === 'ref') {
    const t2 = execFileSync('git', ['archive', ref, 'src'], { cwd: root, maxBuffer: 1 << 30 });
    execFileSync('tar', ['-x', '-C', dir], { input: t2 });
  } else {
    fs.cpSync(srcFrom, path.join(dir, 'src'), { recursive: true });
  }
  return dir;
}

function listTests(dir) {
  const outFiles = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.test(-d)?\.ts$/.test(e.name)) outFiles.push(p);
    }
  })(path.join(dir, 'test'));
  return outFiles
    .filter((f) => path.relative(dir, f).includes(only))
    .sort();
}

const EXPECT = /^(\s*)\/\/\s*@ts-expect-error\b\s*(?:-\s*)?(.*)$/;
// Rewrites the directives away; returns the expectations by 0-based line.
function strip(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const expects = new Map();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(EXPECT);
    if (!m) continue;
    lines[i] = `${m[1]}// (expect-error) ${m[2]}`;
    let j = i + 1;
    while (j < lines.length && /^\s*\/\//.test(lines[j])) j++;
    expects.set(j, m[2].trim());
  }
  fs.writeFileSync(file, lines.join('\n'));
  return expects;
}

const flat = (d) => ts.flattenDiagnosticMessageText(d.messageText, ' ');
const norm = (s) => s.replace(/\s+/g, ' ').replace(/^hipthrusts: /, '').trim();

function run(dir) {
  const files = listTests(dir);
  const expects = new Map(files.map((f) => [f, strip(f)]));
  const cfg = ts.getParsedCommandLineOfConfigFile(
    path.join(root, 'tsconfig.test.json'),
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} }
  );
  const program = ts.createProgram(files, {
    ...cfg.options,
    noEmit: true,
    incremental: false,
    tsBuildInfoFile: undefined,
  });
  const result = {};
  for (const f of files) {
    const sf = program.getSourceFile(f);
    const diags = [
      ...program.getSyntacticDiagnostics(sf),
      ...program.getSemanticDiagnostics(sf),
    ];
    const byLine = new Map();
    for (const d of diags) {
      if (d.file !== sf || d.start === undefined) continue;
      const line = sf.getLineAndCharacterOfPosition(d.start).line;
      if (!byLine.has(line)) byLine.set(line, []);
      byLine.get(line).push(norm(flat(d)));
    }
    const exp = expects.get(f);
    const rec = { missing: [], unexpected: [], changed: [], moved: [], matched: 0 };
    const text = sf.text.split('\n');
    // The statement each line is in (its first and last line), so an error
    // reported on another line of the same statement counts as "moved".
    const stmtOf = (line) => {
      const pos = sf.getPositionOfLineAndCharacter(line, 0);
      let best = null;
      (function visit(n) {
        if (n.getStart(sf) <= pos && pos < n.end) {
          if (ts.isStatement(n) && !ts.isBlock(n)) best = n;
          ts.forEachChild(n, visit);
        }
      })(sf);
      if (!best) return [line, line];
      return [
        sf.getLineAndCharacterOfPosition(best.getStart(sf)).line,
        sf.getLineAndCharacterOfPosition(best.end).line,
      ];
    };
    for (const [line, sentence] of exp) {
      const got = byLine.get(line);
      const src = (text[line] || '').trim().slice(0, 160);
      if (!got) {
        const [a, b] = stmtOf(line);
        const near = [];
        for (let l = a; l <= b; l++)
          if (byLine.has(l) && !exp.has(l)) near.push(...byLine.get(l).map((g) => `L${l + 1}: ${g}`));
        if (near.length) {
          (rec.moved ||= []).push({ line: line + 1, sentence, src, got: near });
          continue;
        }
        rec.missing.push({ line: line + 1, sentence, src });
      }
      else if (sentence && !got.some((g) => g.includes(norm(sentence))))
        rec.changed.push({ line: line + 1, sentence, got, src });
      else rec.matched++;
    }
    const movedLines = new Set(
      rec.moved.flatMap((m) => m.got.map((g) => Number(g.match(/^L(\d+)/)[1]) - 1))
    );
    for (const [line, got] of byLine) {
      if (!exp.has(line) && !movedLines.has(line))
        rec.unexpected.push({
          line: line + 1,
          got,
          src: (text[line] || '').trim().slice(0, 160),
        });
    }
    result[path.relative(dir, f)] = rec;
  }
  return result;
}

console.error(`tests from ${ref} (${sha})`);
const base = absolute ? {} : run(extract(`ref-${sha}`, 'ref'));
const mine = run(extract('under-test', srcUnderTest));

// Only what differs from the baseline (the ref's src on its own tests).
const key = (e) => `${e.line}`;
const diffOf = (a, b) => {
  const seen = new Set(b.map(key));
  return a.filter((e) => !seen.has(key(e)));
};
const report = {};
let tot = { missing: 0, moved: 0, unexpected: 0, changed: 0, files: 0, clean: 0 };
for (const f of Object.keys(mine)) {
  const m = mine[f];
  const b = base[f] || { missing: [], unexpected: [], changed: [] };
  const r = {
    missing: diffOf(m.missing, b.missing),
    unexpected: diffOf(m.unexpected, b.unexpected),
    changed: diffOf(m.changed, b.changed),
    moved: diffOf(m.moved, b.moved || []),
  };
  tot.files++;
  if (!r.missing.length && !r.unexpected.length && !r.changed.length && !r.moved.length) {
    tot.clean++;
    continue;
  }
  report[f] = r;
  tot.missing += r.missing.length;
  tot.unexpected += r.unexpected.length;
  tot.changed += r.changed.length;
  tot.moved += r.moved.length;
}
const baseNoise = Object.values(base).reduce(
  (n, r) => n + r.missing.length + r.unexpected.length + r.changed.length,
  0
);

let md = `# ${ref} (${sha}) tests against ${path.relative(root, srcUnderTest) || '.'}\n\n`;
md += `${tot.files} files: ${tot.clean} as on the ref's own src; `;
md += `${tot.missing} expected errors missing (no error in the statement), ${tot.moved} moved to another line of the statement, ${tot.unexpected} new errors, ${tot.changed} changed messages.`;
md += ` (Baseline noise, the ref's src on its own tests: ${baseNoise}.)\n`;
for (const [f, r] of Object.entries(report)) {
  md += `\n## ${f}\n`;
  for (const e of r.missing)
    md += `- missing L${e.line}: \`${e.src}\`\n  - expected: ${e.sentence || '(any error)'}\n`;
  for (const e of r.moved)
    md += `- moved L${e.line}: \`${e.src}\`\n  - expected: ${e.sentence || '(any error)'}\n  - now: ${e.got.join(' | ').slice(0, 600)}\n`;
  for (const e of r.changed)
    md += `- changed L${e.line}: \`${e.src}\`\n  - expected: ${e.sentence}\n  - now: ${e.got.join(' | ').slice(0, 600)}\n`;
  for (const e of r.unexpected)
    md += `- new L${e.line}: \`${e.src}\`\n  - now: ${e.got.join(' | ').slice(0, 600)}\n`;
}
if (out) fs.writeFileSync(out, md);
else process.stdout.write(md);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ ref, sha, tot, report }, null, 1));
console.error(
  `${tot.clean}/${tot.files} files as baseline; missing ${tot.missing}, moved ${tot.moved}, new ${tot.unexpected}, changed ${tot.changed}`
);
