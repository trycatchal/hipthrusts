// pnpm check:refused: test/refused holds valid code that a refusal rejects
// (a check that turns down code it can't verify, or deny-safe code that a
// rule rejects for consistency, rather than code that is wrong), written as it was when it was supported, so that the cases are
// kept if support is ever revived. Each line a refusal rejects ends with
// `// refused: <id>`. This type-checks tsconfig.refused.json and fails if
//   - an error is on a line with no `// refused:` marker,
//   - an error on a marked line isn't that refusal's sentence,
//   - a marked line compiles ("revived? remove the marker"),
// and prints how many lines each refusal rejects.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// One sentence pattern per refusal (the start of its hipthrusts sentence).
const REFUSALS = {
  // a stage's context parameter typed with an index signature whose
  // values aren't any (84e9a73, b9df2b4)
  'index-ctx':
    /hipthrusts: \w+'s context parameter is typed with an index signature, so the types can't check which keys it reads/,
  // a fragment typed with an index signature (84e9a73)
  'index-frag':
    /hipthrusts: this fragment's type has an index signature \(Record<string, …>\), so it may hold stages the types can't see/,
  // a handler with a fragment typed any, at an entry point (0a763bf)
  'unchecked-handler':
    /hipthrusts: this handler can't be checked: a fragment's type is any, or a check depends on a type parameter/,
  // an optional reader of a key under ctx.ambient / ctx.inputs that only a
  // fragment the types don't count as a stage provides: one that may be
  // undefined, or one typed {} (c1aa475; deny-safe code, refused for
  // consistency with the top-level rule)
  'maybe-provider':
    /hipthrusts: \w+ reads ctx\.(?:ambient|inputs)\.\w+, but no stage that runs before \w+ provides it \((?:\w+ may be undefined, so it isn't counted as a stage|a fragment typed \{\} provides nothing)/,
  // an HTPipe call with more than 8 combinations of union-typed fragments
  // (c308103, which lowered the cap from 16)
  'union-cap':
    /hipthrusts: this HTPipe call has more than 8 combinations of union-typed fragments/,
  // a preAuthorize / loadResources / finalAuthorize result typed with a
  // template-literal pattern index signature (round 13)
  'index-result':
    /hipthrusts: \w+ returns a type with an index signature \(its values: [^)]*\), so it may hold any key/,
  // a fragment (or a pipe result spread at an adapter) with a key that is
  // neither a stage nor responseMeta, such as a note (round 15, with
  // misspelt stage keys)
  'non-stage-key':
    /hipthrusts: \w+ is not a stage or responseMeta, so it would be ignored/,
};
const MARKER = /\/\/ refused: ([\w-]+)\s*$/;

const configPath = path.join(root, 'tsconfig.refused.json');
const read = ts.readConfigFile(configPath, ts.sys.readFile);
if (read.error) {
  console.error(ts.flattenDiagnosticMessageText(read.error.messageText, '\n'));
  process.exit(2);
}
const config = ts.parseJsonConfigFileContent(read.config, ts.sys, root);
const program = ts.createProgram(config.fileNames, config.options);
const ours = new Set(config.fileNames.map((f) => path.resolve(f)));

const problems = [];
// file -> line (0-based) -> refusal id
const marked = new Map();
for (const file of ours) {
  const lines = ts.sys.readFile(file).split('\n');
  const m = new Map();
  lines.forEach((text, i) => {
    const x = MARKER.exec(text);
    if (!x) return;
    if (!REFUSALS[x[1]])
      problems.push(
        `${path.relative(root, file)}:${i + 1}: unknown refusal "${x[1]}" (known: ${Object.keys(REFUSALS).join(', ')})`
      );
    m.set(i, x[1]);
  });
  marked.set(file, m);
}

// file -> line -> the messages of the errors on it
const errors = new Map();
for (const d of ts.getPreEmitDiagnostics(program)) {
  const text = ts.flattenDiagnosticMessageText(d.messageText, '\n');
  if (!d.file) {
    problems.push(`(no file): TS${d.code} ${text}`);
    continue;
  }
  const file = path.resolve(d.file.fileName);
  const { line } = d.file.getLineAndCharacterOfPosition(d.start ?? 0);
  if (!ours.has(file)) {
    problems.push(
      `${path.relative(root, file)}:${line + 1}: TS${d.code} ${text.slice(0, 300)}`
    );
    continue;
  }
  if (!errors.has(file)) errors.set(file, new Map());
  const at = errors.get(file);
  if (!at.has(line)) at.set(line, []);
  at.get(line).push(`TS${d.code} ${text}`);
}

const counts = Object.fromEntries(Object.keys(REFUSALS).map((k) => [k, 0]));
for (const file of ours) {
  const rel = path.relative(root, file);
  const m = marked.get(file);
  const at = errors.get(file) ?? new Map();
  for (const [line, msgs] of at) {
    const id = m.get(line);
    if (!id) {
      for (const msg of msgs)
        problems.push(
          `${rel}:${line + 1}: an error on a line with no "// refused:" marker: ${msg.slice(0, 300)}`
        );
      continue;
    }
    const want = REFUSALS[id];
    if (!want) continue;
    const wrong = msgs.filter((msg) => !want.test(msg));
    for (const msg of wrong)
      problems.push(
        `${rel}:${line + 1}: not the ${id} refusal's sentence: ${msg.slice(0, 300)}`
      );
    if (!wrong.length) counts[id]++;
  }
  for (const [line, id] of m) {
    if (!at.has(line))
      problems.push(
        `${rel}:${line + 1}: compiles, but is marked "// refused: ${id}": revived? remove the marker`
      );
  }
}

for (const p of problems) console.log(p);
console.log(
  `${ours.size} files; lines each refusal rejects: ${Object.entries(counts)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ')}; ${problems.length} problems`
);
process.exitCode = problems.length ? 1 : 0;
