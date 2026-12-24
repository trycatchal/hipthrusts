// Regenerates HTPipe's inline-inference overload in src/index.ts.
// usage: node scripts/gen-htpipe-overload.mjs [N=16]
// N is how many arguments get zero-annotation inline stages; past N, inline
// stages get a context type whose name tells the author to nest HTPipe calls.
import fs from 'node:fs';
import { URL } from 'node:url';

const N = Number(process.argv[2] ?? 16);
const file = new URL('../src/index.ts', import.meta.url);
const tp = [];
const ps = [];
for (let k = 1; k <= N; k++) {
  const S = `S${k}`;
  tp.push(
    `  T${k} = {}, A${k} = never, Z${k} = never, P${k} = never, L${k} = never, F${k} = never, E${k} = never,`,
    `  ${S} = ${k === 1 ? 'Init' : `Step<S${k - 1}, T${k - 1}>`},`,
    `  CP${k} = CPreAt<${S}, A${k}, Z${k}>, CL${k} = CLoadAt<${S}, A${k}, Z${k}, P${k}>, CF${k} = CFinalAt<${S}, A${k}, Z${k}, P${k}, L${k}>,`,
    `  CE${k} = CExecAt<${S}, A${k}, Z${k}, P${k}, L${k}, F${k}>, CR${k} = CE${k}, CU${k} = CUnsafeAt<${S}, E${k}>, CT${k} = CE${k},`
  );
  ps.push(
    `  obj${k}?: T${k} & Tpl<A${k}, Z${k}, P${k}, L${k}, F${k}, E${k}, CP${k}, CL${k}, CF${k}, CE${k}, CR${k}, CU${k}, CT${k}>`
  );
}
const block = `// GEN-BEGIN (scripts/gen-htpipe-overload.mjs ${N})
// Up to ${N} arguments, each inline stage contextually typed from the
// arguments before it (and its own fragment's earlier stages).
// prettier-ignore
export function HTPipe<
${tp.join('\n')}
>(
${ps.join(',\n')}
): CResult<S${N}, T${N}>;
// GEN-END`;
let src = fs.readFileSync(file, 'utf8');
src = src.replace(/\/\/ GEN-BEGIN[\s\S]*?\/\/ GEN-END/, block);
src = src.replace(
  /HTPipe_has_over_[0-9]+_args_so_inline_ctx_is_untyped_nest_with_HTPipe/g,
  `HTPipe_has_over_${N}_args_so_inline_ctx_is_untyped_nest_with_HTPipe`
);
fs.writeFileSync(file, src);
console.log(
  `wrote the ${N}-position HTPipe overload (${block.split('\n').length} lines)`
);
