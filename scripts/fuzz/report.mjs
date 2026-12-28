// Repro files and the findings report.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { imports, TS_PREAMBLE, renderTs, renderRt } from './render.mjs';
import { sentenceTemplate } from './classify.mjs';

const hipPkg = {
  index: 'hipthrusts',
  express: 'hipthrusts/express',
  zod: 'hipthrusts/zod',
  zodLib: 'zod',
};

export function describeFinding(f) {
  const v =
    f.stats.violations.find((x) => x.path !== 'result') ??
    f.stats.violations[0];
  const ph = f.stats.phantoms[0];
  if (f.k.cls === 'unsound' && v)
    return `${v.kind} gets ${v.path} ${v.missing ? 'missing' : `as ${v.got}`} (declared ${v.want})${v.auth ? (v.passed ? ', and passes' : ', and denies') : ''}`;
  if (f.k.cls === 'unsound' && ph)
    return `${ph.kind} declares ${ph.path} optional, and no combination provides it${ph.auth ? (ph.passes ? ' (it passes)' : ' (it denies)') : ''}`;
  if (f.k.cls === 'accepted-fault')
    return `the lifecycle fails it: ${f.stats.faults[0].reason}`;
  if (f.k.cls === 'accepted-threw') return `a stage threw: ${f.stats.threw[0]}`;
  if (f.k.cls === 'false-rejection')
    return `rejected (${f.verdict.sentence ?? `TS${f.verdict.codes[0]}`}), and no combination of ${f.stats.runs} gives a stage anything its type doesn't allow`;
  return f.k.cls;
}

export function writeRepro(dir, name, f, target, extra = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const ts = path.join(dir, `${name}.ts`);
  const mjs = path.join(dir, `${name}.mjs`);
  const header = [
    `// ${f.rcls ?? f.k.cls}${(f.failOpen ?? f.k.failOpen) ? ' (fail-open)' : ''}${f.k.sub ? `: ${f.k.sub}` : ''}`,
    `// target: ${target.name} (${target.sha ?? '?'}, ${target.api} API)`,
    `// tsc: ${f.verdict.rejected ? `rejects (line ${f.verdict.line ?? '?'} of the function): ${f.verdict.sentence ?? f.verdict.text.split('\n')[0].slice(0, 300)}` : 'accepts'}`,
    `// runtime: ${describeFinding(f)}`,
    ...(extra.baseline
      ? [`// baseline (${extra.baseline.name}): ${extra.baseline.text}`]
      : []),
    ...(extra.probe ? [`// probe: ${extra.probe}`] : []),
    `// (v<T>() is a value of type T; the runtime demo, ${path.basename(mjs)}, runs it)`,
  ].join('\n');
  fs.writeFileSync(
    ts,
    `${header}\n${imports(target.api, hipPkg)}${TS_PREAMBLE}\n${renderTs(f.case, target.api)}`
  );
  // the demo: the case with its values fixed to the first combination that
  // shows the finding, each stage logging what it got
  const r = renderRt(f.case, target.api);
  const v = f.stats.violations.find((x) => x.path !== 'result');
  const sel = v?.combo ?? {};
  const kinds = Object.fromEntries(
    Object.entries(r.readers).map(([id, m]) => [id, m.kind])
  );
  return { ts, mjs, demo: { code: r.code, sel, kinds, target, header } };
}

export async function writeDemo(d) {
  const tsMod = (await import(pathToFileURL(d.target.tsPath).href)).default;
  const rt = d.target.runtime;
  const body = tsMod.transpileModule(imports(d.target.api, rt) + d.demo.code, {
    compilerOptions: {
      module: tsMod.ModuleKind.ESNext,
      target: tsMod.ScriptTarget.ES2022,
    },
  }).outputText;
  const fn = /export function (case_\w+)/.exec(d.demo.code)[1];
  const text = `${d.demo.header.replace(/^\/\/ \(v<T>.*$/m, '// the values fixed to the combination below; each stage logs what it got')}
// node ${path.basename(d.mjs)}
${body}
const sel = ${JSON.stringify(d.demo.sel)};
const kinds = ${JSON.stringify(d.demo.kinds)};
const show = (x) => JSON.stringify(x, (k, v) => (typeof v === 'function' ? undefined : v));
const H = {
  v: (id, th) => {
    const xs = th();
    return xs[(sel[id] ?? 0) < xs.length ? (sel[id] ?? 0) : 0];
  },
  zin: (id, frag, th) => ({ ...frag, sanitizeInputs: () => { const xs = th(); return frag.sanitizeInputs(xs[(sel[id] ?? 0) < xs.length ? (sel[id] ?? 0) : 0]); } }),
  r: (id, f) =>
    function (...args) {
      const out = f.apply(this, args);
      Promise.resolve(out).then(
        (o) => console.log(\`\${kinds[id]} got \${args.map(show).join(', ')} -> \${show(o)}\`),
        (e) => console.log(\`\${kinds[id]} got \${args.map(show).join(', ')} -> threw \${e.message}\`)
      );
      return out;
    },
  opts: { onError: (e) => console.log('onError:', e.message, e.detail?.reason ?? '', e.cause?.message ?? '') },
};
const res = {
  statusCode: 200, headersSent: false, writableFinished: true, body: undefined,
  status(c) { this.statusCode = c; return this; },
  json(b) { this.body = b; this.headersSent = true; return this; },
  end() { this.headersSent = true; return this; },
  setHeader() {}, getHeader() {}, removeHeader() {}, on() {}, once() {},
};
await ${fn}(H)({ method: 'GET', url: '/x', headers: ${d.demo.sel.__inm === 1 ? "{ 'if-none-match': '*' }" : '{}'}, params: {}, query: {}, body: {} }, res, () => {});
await new Promise((r) => setImmediate(r));
console.log('response:', res.statusCode, show(res.body));
`;
  fs.writeFileSync(d.mjs, text);
}

export function writeReport(outDir, run) {
  const { target, baseline, findings, counts, throughput, groups } = run;
  fs.writeFileSync(
    path.join(outDir, 'findings.json'),
    JSON.stringify(run.json, null, 1)
  );
  const L = [];
  L.push(`# Fuzz findings: ${target.name} (${target.sha ?? '?'})`);
  L.push('');
  L.push(
    `- target: \`${target.root}\` (${target.api} API, ${target.types} types; runtime from ${target.runtime.how})`
  );
  if (baseline)
    L.push(`- baseline: \`${baseline.root}\` (${baseline.sha ?? '?'})`);
  L.push(
    `- seed ${run.seed}, ${counts.cases} cases${run.only ? `, only ${run.only}` : ''}`
  );
  L.push(
    `- throughput: ${throughput.casesPerSec.toFixed(1)} cases/s overall (type-check ${throughput.checkPerSec.toFixed(1)}/s with ${run.workers} workers, runtime ${throughput.runPerSec.toFixed(1)}/s, ${throughput.combosPerCase.toFixed(1)} combinations per case)`
  );
  L.push('');
  L.push('## Verdicts');
  L.push('');
  L.push('| class | cases |');
  L.push('| --- | --- |');
  for (const [k, n] of Object.entries(counts.byClass).sort(
    (a, b) => b[1] - a[1]
  ))
    L.push(`| ${k} | ${n} |`);
  L.push('');
  const pred = Object.entries(counts.predicted ?? {});
  if (pred.length) {
    L.push('## Predicted refusals (--predict-refusals)');
    L.push('');
    L.push(
      'Cases with a shape the target is expected to refuse, by shape, whether the target already rejects it, and the class the case would otherwise have had. `accepted unsound` rows are shapes the target still accepts unsoundly: the planned refusal has to catch them.'
    );
    L.push('');
    L.push('| shape | verdict | would be | cases |');
    L.push('| --- | --- | --- | --- |');
    for (const [k, n] of pred.sort((a, b) => b[1] - a[1]))
      L.push(`| ${k.split(' ').join(' | ')} | ${n} |`);
    L.push('');
  }
  L.push(`## Findings (shrunk, by root cause): ${groups.length}`);
  L.push('');
  const byCls = {};
  for (const g of groups) (byCls[g.cls] ||= []).push(g);
  for (const [cls, gs] of Object.entries(byCls)) {
    L.push(`### ${cls}`);
    L.push('');
    for (const g of gs) {
      L.push(
        `- **${g.title}** — ${g.count} case(s) before shrinking; features: ${g.features.join(', ')}`
      );
      if (g.baseline) L.push(`  - baseline: ${g.baseline}`);
      if (g.probe) L.push(`  - probe: ${g.probe}`);
      L.push(`  - repro: \`${g.repro.ts}\` (runtime demo \`${g.repro.mjs}\`)`);
      L.push('  ```ts');
      L.push(...g.code.split('\n').map((l) => `  ${l}`));
      L.push('  ```');
    }
    L.push('');
  }
  if (run.unshrunk.length) {
    L.push(`## Not shrunk (over --shrink-max): ${run.unshrunk.length}`);
    for (const u of run.unshrunk.slice(0, 80))
      L.push(`- ${u.id}: ${u.cls} ${u.sub ?? ''} — ${u.summary}`);
    L.push('');
  }
  fs.writeFileSync(path.join(outDir, 'findings.md'), L.join('\n'));
  void findings;
}

export const templ = sentenceTemplate;
