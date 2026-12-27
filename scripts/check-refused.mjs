// pnpm check:refused: test/refused holds valid code that a refusal rejects
// (a check that turns down code it can't verify, or deny-safe code that a
// rule rejects for consistency, rather than code that is wrong), written as
// it was when it was supported, so that the cases are kept if support is
// ever revived. Each line a refusal rejects ends with `// refused: <id>`,
// or `// refused: <id> +follow-on` where the refusal also causes follow-on
// errors (FOLLOW_ON below). This type-checks tsconfig.refused.json and
// fails if
//   - an error is on a line with no `// refused:` marker,
//   - an error on a marked line isn't that refusal's sentence (or, with
//     +follow-on, one of the follow-on errors),
//   - a line marked without +follow-on lacks the refusal's sentence, or a
//     +follow-on line's statement has none,
//   - a marked line compiles ("revived? remove the marker"),
//   - a refusal's pattern doesn't match its sample sentences (SAMPLES), or
//     matches another's, or src no longer has a sample's text,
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
  // a stage that may be undefined (an optional key, Partial, `| undefined`,
  // `flag ? f : undefined`), a fragment that may be undefined or null, and
  // (merged in) an optional reader of a key under ctx.ambient / ctx.inputs
  // that only a fragment typed {} would provide (c1aa475, round 15)
  'maybe-stage':
    /hipthrusts: (?:\w+ may be undefined \(an optional key, Partial or \| undefined\); hipthrusts doesn't compose a stage that may be missing|argument \d+ may be (?:undefined|null)(?: \| (?:undefined|null))?; hipthrusts doesn't compose a fragment that may be missing|the handler's \w+ stage may be undefined \(a handler needs|\w+ reads ctx\.(?:ambient|inputs)\.\w+, but no stage that runs before \w+ provides it \(a fragment typed \{\} provides nothing)/,
  // a union-typed HTPipe argument or finishPipe pipe (flag ? a : b; merged
  // in: the union cap of c308103) (round 15)
  'union-fragment':
    /hipthrusts: argument \d+'s type is a union of fragments \(as from flag \? a : b\)/,
  // a stage typed as a union of functions (flag ? f : g) (round 15)
  'union-fn':
    /hipthrusts: \w+'s type is a union of functions \(as from flag \? f : g\)/,
  // a stage typed any (round 15)
  'any-stage': /hipthrusts: \w+ is typed any, so hipthrusts can't check it/,
  // a stage's context parameter that is optional or a union type (round 15)
  'ctx-union':
    /hipthrusts: \w+'s context parameter is optional or a union type/,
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
// What a refusal causes elsewhere in its statement, allowed on a line whose
// marker names that refusal and adds `+follow-on`: once a call fails, its
// inline stages' parameters are implicitly any (TS7006, TS7031) or typed
// from what is left of the pipe (TS2339 on a key it lacks; a type
// assertion in the stage, TS2344 "'false' does not satisfy the constraint
// 'true'"), an @ts-expect-error inside one is then unused (TS2578), and
// finishPipe's handler can't be checked. The refusal's own error must be in the same
// statement.
const FOLLOW_ON =
  /^TS70(?:06|31) |^TS2578 |^TS2339 |^TS2344 Type 'false' does not satisfy the constraint 'true'|hipthrusts: this finishPipe call has a type error \(reported at the call\), so its handler can't be checked here/;
const MARKER = /\/\/ refused: ([\w-]+)( \+follow-on)?\s*$/;

// Each pattern must match its own sentences, as src writes them, and no
// other refusal's: a sample of each (with the stage or argument filled in),
// and the text src has for it (outside the filled-in parts), so a sentence
// changed in src fails here rather than every marked line.
const SAMPLES = {
  'index-ctx': [
    "hipthrusts: preAuthorize's context parameter is typed with an index signature, so the types can't check which keys it reads",
  ],
  'index-frag': [
    "hipthrusts: this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see",
  ],
  'unchecked-handler': [
    "hipthrusts: this handler can't be checked: a fragment's type is any, or a check depends on a type parameter",
  ],
  'maybe-stage': [
    "hipthrusts: preAuthorize may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing",
    "hipthrusts: argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing",
    "hipthrusts: argument 2 may be null | undefined; hipthrusts doesn't compose a fragment that may be missing",
    "hipthrusts: the handler's finalAuthorize stage may be undefined (a handler needs",
    'hipthrusts: preAuthorize reads ctx.ambient.user, but no stage that runs before preAuthorize provides it (a fragment typed {} provides nothing',
  ],
  'union-fragment': [
    "hipthrusts: argument 2's type is a union of fragments (as from flag ? a : b)",
  ],
  'union-fn': [
    "hipthrusts: preAuthorize's type is a union of functions (as from flag ? f : g)",
  ],
  'any-stage': [
    "hipthrusts: preAuthorize is typed any, so hipthrusts can't check it",
  ],
  'ctx-union': [
    "hipthrusts: preAuthorize's context parameter is optional or a union type",
  ],
  'index-result': [
    'hipthrusts: preAuthorize returns a type with an index signature (its values: boolean), so it may hold any key',
  ],
  'non-stage-key': [
    'hipthrusts: note is not a stage or responseMeta, so it would be ignored',
  ],
};
{
  const src = ['pipe-state.ts', 'finish-pipe.ts', 'index.ts']
    .map((f) => ts.sys.readFile(path.join(root, 'src', f)))
    .join('\n');
  // (the sample's text between its filled-in parts)
  const FILLED =
    /\b(?:preAuthorize|finalAuthorize|note|ambient\.user|provides it|2|boolean|null \| undefined|undefined)\b/;
  const bad = [];
  for (const id of Object.keys(REFUSALS)) {
    if (!SAMPLES[id]) bad.push(`${id}: no sample sentence`);
    for (const sample of SAMPLES[id] ?? []) {
      for (const [other, re] of Object.entries(REFUSALS))
        if ((other === id) !== re.test(sample))
          bad.push(
            `${other}'s pattern ${other === id ? "doesn't match" : 'matches'} ${id}'s sentence: ${sample}`
          );
      for (const part of sample.replace(/^hipthrusts: /, '').split(FILLED))
        if (part.length > 12 && !src.includes(part))
          bad.push(`${id}: src has no ${JSON.stringify(part)}`);
    }
  }
  if (bad.length) {
    for (const b of bad) console.log(b);
    process.exit(1);
  }
}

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
    m.set(i, { id: x[1], follow: !!x[2] });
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

// The lines (0-based, first and last) of the innermost statement around
// each line, for a follow-on line's statement.
function statementOf(file, line) {
  const sf = program.getSourceFile(file);
  let best = null;
  (function visit(n) {
    const s = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    const e = sf.getLineAndCharacterOfPosition(n.getEnd()).line;
    if (line < s || line > e) return;
    if (ts.isStatement(n) && !ts.isBlock(n)) best = [s, e];
    ts.forEachChild(n, visit);
  })(sf);
  return best ?? [line, line];
}
// (the outermost statement: a follow-on can be lines away in an inline
// stage, inside the refused call's statement)
function outerStatementOf(file, line) {
  const sf = program.getSourceFile(file);
  for (const n of sf.statements) {
    const s = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
    const e = sf.getLineAndCharacterOfPosition(n.getEnd()).line;
    if (line >= s && line <= e) {
      // inside describe/it callbacks: the statement of the callback body
      let best = [s, e];
      (function visit(x) {
        if (ts.isBlock(x) && x !== n && isTestBody(x))
          for (const st of x.statements) {
            const a = sf.getLineAndCharacterOfPosition(st.getStart(sf)).line;
            const b = sf.getLineAndCharacterOfPosition(st.getEnd()).line;
            if (line >= a && line <= b) {
              best = [a, b];
              visit(st);
              return;
            }
          }
        ts.forEachChild(x, visit);
      })(n);
      return best;
    }
  }
  return statementOf(file, line);
}

// a describe / it / test callback's body
function isTestBody(block) {
  const fn = block.parent;
  const call = fn?.parent;
  return (
    (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
    call &&
    ts.isCallExpression(call) &&
    /^(?:describe|it|test)$/.test(call.expression.getText())
  );
}
const counts = Object.fromEntries(Object.keys(REFUSALS).map((k) => [k, 0]));
for (const file of ours) {
  const rel = path.relative(root, file);
  const m = marked.get(file);
  const at = errors.get(file) ?? new Map();
  for (const [line, msgs] of at) {
    const mark = m.get(line);
    const id = mark?.id;
    if (!id) {
      for (const msg of msgs)
        problems.push(
          `${rel}:${line + 1}: an error on a line with no "// refused:" marker: ${msg.slice(0, 300)}`
        );
      continue;
    }
    const want = REFUSALS[id];
    if (!want) continue;
    const wrong = msgs.filter(
      (msg) => !want.test(msg) && !(mark.follow && FOLLOW_ON.test(msg))
    );
    for (const msg of wrong)
      problems.push(
        `${rel}:${line + 1}: not the ${id} refusal's sentence${mark.follow ? ' or a follow-on of it' : ''}: ${msg.slice(0, 300)}`
      );
    // (a line marked without +follow-on has the refusal's own error; one
    // with it, the refusal's error in its statement)
    const own = msgs.some((msg) => want.test(msg));
    if (!mark.follow && !own)
      problems.push(`${rel}:${line + 1}: no ${id} sentence on this line`);
    if (mark.follow && !own) {
      const [s, e] = outerStatementOf(file, line);
      let found = false;
      for (let l = s; l <= e && !found; l++)
        found = (at.get(l) ?? []).some((msg) => want.test(msg));
      if (!found)
        problems.push(
          `${rel}:${line + 1}: marked "+follow-on", but its statement (lines ${s + 1}-${e + 1}) has no ${id} sentence`
        );
    }
    if (!wrong.length && own) counts[id]++;
  }
  for (const [line, { id }] of m) {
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
