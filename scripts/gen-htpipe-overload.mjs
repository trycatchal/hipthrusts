// Regenerates HTPipeWithInfer's inline-inference overloads in src/index.ts
// (the call signatures of HTPipeWithInferFn), and, for now, the same
// overloads for HTPipe.
// usage: node scripts/gen-htpipe-overload.mjs [N=16]
// N is how many arguments get zero-annotation inline stages; past N, inline
// stages get a context type whose name tells the author to nest HTPipe calls.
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
      `  T${k} = Uninferred, A${k} = never, Z${k} = never, P${k} = never, L${k} = never, F${k} = never, E${k} = never,`,
      `  ${S} = ${k === 1 ? 'Init' : `Step<S${k - 1}, T${k - 1}, ${k - 1}, ${X(k - 1)}>`},`,
      `  CP${k} = CPreAt<${S}, A${k}, Z${k}>, CL${k} = CLoadAt<${S}, A${k}, Z${k}, P${k}>, CF${k} = CFinalAt<${S}, A${k}, Z${k}, P${k}, L${k}>,`,
      `  CE${k} = CExecAt<${S}, A${k}, Z${k}, P${k}, L${k}, F${k}>, CR${k} = CE${k}, CU${k} = CUnsafeAt<${S}, E${k}>, CT${k} = CE${k},`
    );
    ps.push(
      `  obj${k}: CallErr<S${k}, T${k}, ${k}, ${X(k)}> & T${k} & Tpl<A${k}, Z${k}, P${k}, L${k}, F${k}, E${k}, CP${k}, CL${k}, CF${k}, CE${k}, CR${k}, CU${k}, CT${k}>`
    );
  }
  overloads.push(`<
${tp.join('\n')}
>(
  this: CallThis<S${n}, T${n}, ${n}, [A${n}, Z${n}, P${n}, L${n}, F${n}], [${Array.from({ length: n }, (_, i) => `T${i + 1}`).join(', ')}]>,
${ps.join(',\n')}
): CResult<S${n}, T${n}, ${n}, [A${n}, Z${n}, P${n}, L${n}, F${n}]>;`);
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
): ResultOf<FoldAll<${all}>>;`;
// (each signature as a call signature of HTPipeWithInferFn, the type of
// HTPipeWithInfer, and as an HTPipe overload)
const asMember = (sig) =>
  `  // prettier-ignore\n  ${sig.replace(/\n/g, '\n  ')}`;
const asOverload = (sig) => `// prettier-ignore\nexport function HTPipe${sig}`;
const block = `// GEN-BEGIN (scripts/gen-htpipe-overload.mjs ${N})
// 1 to ${N} arguments, each inline stage contextually typed from the
// arguments before it (and its own fragment's earlier stages).
export interface HTPipeWithInferFn {
  (): {};
${overloads.map(asMember).join('\n')}
  ${pastNote.replace(/\n/g, '\n  ')}
${asMember(pastSig)}
}
export function HTPipe(): {};
${overloads.map(asOverload).join('\n')}
${pastNote}
${asOverload(pastSig)} // GEN-END (a trailing comment: on its own line, tsc would emit it)`;
let src = fs.readFileSync(file, 'utf8');
src = src.replace(/\/\/ GEN-BEGIN[\s\S]*?\/\/ GEN-END[^\n]*/, block);
src = src.replace(
  /HTPipe_has_over_[0-9]+_args_so_inline_ctx_is_untyped_nest_with_HTPipe/g,
  `HTPipe_has_over_${N}_args_so_inline_ctx_is_untyped_nest_with_HTPipe`
);
fs.writeFileSync(file, src);
console.log(
  `wrote the HTPipeWithInfer and HTPipe overloads for 1 to ${N} arguments (${block.split('\n').length} lines)`
);
