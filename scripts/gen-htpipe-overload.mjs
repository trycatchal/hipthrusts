// Regenerates HTPipe's inline-inference overloads in src/index.ts.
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
    tp.push(
      `  T${k} = {}, A${k} = never, Z${k} = never, P${k} = never, L${k} = never, F${k} = never, E${k} = never,`,
      `  ${S} = ${k === 1 ? 'Init' : `Step<S${k - 1}, T${k - 1}, ${k - 1}>`},`,
      `  CP${k} = CPreAt<${S}, A${k}, Z${k}>, CL${k} = CLoadAt<${S}, A${k}, Z${k}, P${k}>, CF${k} = CFinalAt<${S}, A${k}, Z${k}, P${k}, L${k}>,`,
      `  CE${k} = CExecAt<${S}, A${k}, Z${k}, P${k}, L${k}, F${k}>, CR${k} = CE${k}, CU${k} = CUnsafeAt<${S}, E${k}>, CT${k} = CE${k},`
    );
    ps.push(
      `  obj${k}: T${k} & Tpl<A${k}, Z${k}, P${k}, L${k}, F${k}, E${k}, CP${k}, CL${k}, CF${k}, CE${k}, CR${k}, CU${k}, CT${k}>`
    );
  }
  overloads.push(`// prettier-ignore
export function HTPipe<
${tp.join('\n')}
>(
${ps.join(',\n')}
): CResult<S${n}, T${n}, ${n}>;`);
}
const block = `// GEN-BEGIN (scripts/gen-htpipe-overload.mjs ${N})
// 1 to ${N} arguments, each inline stage contextually typed from the
// arguments before it (and its own fragment's earlier stages).
${overloads.join('\n')}
// GEN-END`;
let src = fs.readFileSync(file, 'utf8');
src = src.replace(/\/\/ GEN-BEGIN[\s\S]*?\/\/ GEN-END/, block);
src = src.replace(
  /HTPipe_has_over_[0-9]+_args_so_inline_ctx_is_untyped_nest_with_HTPipe/g,
  `HTPipe_has_over_${N}_args_so_inline_ctx_is_untyped_nest_with_HTPipe`
);
fs.writeFileSync(file, src);
console.log(
  `wrote the HTPipe overloads for 1 to ${N} arguments (${block.split('\n').length} lines)`
);
