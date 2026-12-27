// Regenerates HTPipeWithInfer's inline-inference overloads in src/index.ts
// (the call signatures of HTPipeWithInferFn, HTPipeWithInfer's type).
// usage: node scripts/gen-htpipe-overload.mjs [N=16]
// N is how many arguments get zero-annotation inline stages; past N, inline
// stages get a context type whose name tells the author to use stagesAfter.
import fs from 'node:fs';
import { URL } from 'node:url';

const arg = process.argv[2] ?? '16';
const N = Number(arg);
if (!/^[0-9]+$/.test(arg) || !Number.isSafeInteger(N) || N < 1) {
  console.error(
    `usage: node scripts/gen-htpipe-overload.mjs [N], N an integer >= 1 (got ${arg})`
  );
  process.exit(1);
}
const file = new URL('../src/index.ts', import.meta.url);
// Each argument's type is StagesArg's (src/pipe-state.ts), the type of
// stagesAfter's stages parameter, with its body written out (so tsc's
// message starts with the sentence, not the alias's name): StagesArg is
// the one place it is defined, and this script writes it out at both.
const stateSrc = fs.readFileSync(
  new URL('../src/pipe-state.ts', import.meta.url),
  'utf8'
);
const sa = /^export type StagesArg<([^>]*)> =\s*([^;]*);/m.exec(stateSrc);
if (!sa) {
  console.error('StagesArg not found in src/pipe-state.ts');
  process.exit(1);
}
const saParams = sa[1].split(',').map((p) => p.trim().split(/\s/)[0]);
const saBody = sa[2].replace(/\s+/g, ' ').trim();
const stagesArg = (...args) => {
  if (args.length !== saParams.length) throw new Error('StagesArg arity');
  const sub = new Map(saParams.map((p, i) => [p, args[i]]));
  return saBody.replace(/\b[A-Z][A-Za-z0-9]*\b/g, (w) => sub.get(w) ?? w);
};

// Each overload's return type is HTPipe's result type for the same
// arguments (AssembledPipe, through InferredPipe, which marks a failed
// call's result), so a call types as HTPipe(a1, stagesAfter(a1,
// a2), stagesAfter(HTPipe(a1, a2), a3), …) does.
// One overload per argument count, with REQUIRED parameters: an optional
// parameter would accept `undefined`, and inference would drop the
// `| undefined` of a possibly-undefined fragment.
const overloads = [];
for (let n = 1; n <= N; n++) {
  const tp = [];
  const ps = [];
  for (let k = 1; k <= n; k++) {
    const S = `S${k}`;
    const X = (j) => `[A${j}, Z${j}, P${j}, L${j}, F${j}]`;
    tp.push(
      `  T${k} = Uninferred, A${k} = never, Z${k} = never, P${k} = never, L${k} = never, F${k} = never, E${k} = never, R${k} = never, G${k} = never,`,
      `  ${S} = ${k === 1 ? 'Init' : `Step<S${k - 1}, T${k - 1}, ${k - 1}, ${X(k - 1)}>`},`,
      `  CP${k} = CPreAt<${S}, A${k}, Z${k}>, CL${k} = CLoadAt<${S}, A${k}, Z${k}, P${k}>, CF${k} = CFinalAt<${S}, A${k}, Z${k}, P${k}, L${k}>,`,
      `  CE${k} = CExecAt<${S}, A${k}, Z${k}, P${k}, L${k}, F${k}>, CR${k} = CE${k}, CU${k} = CUnsafeAt<${S}, E${k}>, CT${k} = CE${k},
  FC${k} = MetaCtxAt<${S}, A${k}, Z${k}, P${k}, L${k}, F${k}, E${k}, R${k}, G${k}>, CX${k} = ChainIns<${S}>,`
    );
    ps.push(
      `  obj${k}: ${stagesArg(`S${k}`, `T${k}`, `${k}`, ...['A', 'Z', 'P', 'L', 'F', 'E', 'R', 'G', 'CP', 'CL', 'CF', 'CE', 'CR', 'CU', 'CT', 'FC', 'CX'].map((x) => `${x}${k}`))}`
    );
  }
  overloads.push(`<
${tp.join('\n')}
>(
  this: CallThis<S${n}, T${n}, ${n}, [A${n}, Z${n}, P${n}, L${n}, F${n}], [${Array.from({ length: n }, (_, i) => `T${i + 1}`).join(', ')}]>,
${ps.join(',\n')}
): InferredPipe<[${Array.from({ length: n }, (_, i) => `T${i + 1}`).join(', ')}], readonly AssemblyArg[]>;`);
}
// Past the inline limit (N + 1 arguments or more): pre-typed fragments still
// fold exactly, but an inline, unannotated stage's `ctx` is a named, empty
// type, so reading anything from it is an error whose text says what to do.
// Method syntax keeps parameters bivariant, so annotated stages still fit.
// Its N + 1 REQUIRED parameters keep a shorter call that the overloads above
// reject from falling through to it: tsc then reports that call against its
// one overload, on the offending argument.
const M = N + 1;
const ks = Array.from({ length: M }, (_, i) => i + 1);
const all = `[${ks.map((k) => `T${k}`).join(', ')}, ...R]`;
const pastNote = `// Past the inline limit: pre-typed fragments still fold exactly, but an
// inline, unannotated stage's \`ctx\` is a named, empty type, so reading
// anything from it is an error whose text says what to do. ${M} required
// parameters, so a shorter call the overloads above reject is reported
// against its one overload, on the offending argument. (T1..T${M} are
// unconstrained, so a fragment that doesn't fit the shape is still
// inferred as itself and folded: the result then carries its problem.)`;
const pastSig = `<${ks.map((k) => `T${k}`).join(', ')}, R extends PastInlineLimitShape[]>(
  this: CallThisAll<${all}>,
  ${ks.map((k) => `obj${k}: T${k} & PastInlineLimitShape`).join(', ')}, ...more: R
): AssembledPipe<${all}, readonly AssemblyArg[]>;`;
const asMember = (sig) =>
  `  // prettier-ignore\n  ${sig.replace(/\n/g, '\n  ')}`;
const block = `// GEN-BEGIN (scripts/gen-htpipe-overload.mjs ${N})
// 1 to ${N} arguments, each inline stage contextually typed from the
// arguments before it (and its own fragment's earlier stages).
export interface HTPipeWithInferFn {
  (): {};
${overloads.map(asMember).join('\n')}
  ${pastNote.replace(/\n/g, '\n  ')}
${asMember(pastSig)}
} // GEN-END (a trailing comment: on its own line, tsc would emit it)`;
let src = fs.readFileSync(file, 'utf8');
src = src.replace(/\/\/ GEN-BEGIN[\s\S]*?\/\/ GEN-END[^\n]*/, block);
src = src.replace(
  /HTPipeWithInfer_has_over_[0-9]+_args_so_inline_ctx_is_untyped_use_stagesAfter/g,
  `HTPipeWithInfer_has_over_${N}_args_so_inline_ctx_is_untyped_use_stagesAfter`
);
fs.writeFileSync(file, src);

// stagesAfter's stages parameter (src/stages-after.ts).
const afterFile = new URL('../src/stages-after.ts', import.meta.url);
const afterSrc = fs.readFileSync(afterFile, 'utf8');
const stagesLine = /^ {2}stages: .*$/m;
if (!stagesLine.test(afterSrc)) {
  console.error("stagesAfter's stages parameter not found");
  process.exit(1);
}
fs.writeFileSync(
  afterFile,
  afterSrc.replace(
    stagesLine,
    `  stages: ${stagesArg('S', 'T', '2', 'A', 'Z', 'Pr', 'L', 'F', 'E', 'R', 'G', 'CP', 'CL', 'CF', 'CE', 'CR', 'CU', 'CT', 'FC', 'CX')}`
  )
);
console.log(
  `wrote the HTPipeWithInfer overloads for 1 to ${N} arguments (${block.split('\n').length} lines)`
);
