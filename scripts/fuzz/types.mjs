// The type model the grammar writes types in. One value describes a type
// three ways: as TypeScript source (ts), as the values the runtime may
// produce for it (inh: JS expressions, one per branch the oracle drives),
// and as the shape a reader's runtime guard checks (schema). zod schemas
// are written from the same model (zod), so a zod-derived type's branches
// and guard are its model's.
//
// Kinds:
//   bool str num | lit(v) | undef | nul | unknown | any | tpl(prefix)
//   obj(props, idx?) with props [{ n, t, o }] (o: optional) and idx
//     { key: 'string' | prefix-string-for-a-template-key, v }
//   or(...members) | arr(t) | rec(keys, t) | prom(t)
//   cls(name, fields, getters): a class instance (declared in the case)
//   zinf(name, model): z.infer<typeof name> | ref(name, model): a type alias
export const B = { t: 'bool' };
export const S = { t: 'str' };
export const N = { t: 'num' };
export const U = { t: 'undef' };
export const NUL = { t: 'nul' };
export const UNK = { t: 'unknown' };
export const ANY = { t: 'any' };
export const TRUE = { t: 'lit', v: true };
export const FALSE = { t: 'lit', v: false };
export const lit = (v) => ({ t: 'lit', v });
export const tpl = (pre) => ({ t: 'tpl', pre });
export const obj = (props, idx, extra = {}) => ({
  t: 'obj',
  p: props.map(([n, t, o]) => ({ n, t, o: !!o })),
  ...(idx ? { idx } : {}),
  ...extra,
});
export const or = (...m) => ({ t: 'or', m });
export const arr = (e) => ({ t: 'arr', e });
export const rec = (keys, v) => ({ t: 'rec', keys, v });
export const prom = (v) => ({ t: 'prom', v });
export const cls = (name, fields, getters) => ({
  t: 'cls',
  name,
  fields,
  getters,
});
export const zinf = (name, model) => ({ t: 'zinf', name, model });
export const ref = (name, model) => ({ t: 'ref', name, model });

const ident = /^[A-Za-z_$][\w$]*$/;
const keyTs = (n) => (ident.test(n) ? n : JSON.stringify(n));
const keyJs = keyTs;

export function ts(t) {
  switch (t.t) {
    case 'bool':
      return 'boolean';
    case 'str':
      return 'string';
    case 'num':
      return 'number';
    case 'lit':
      return JSON.stringify(t.v).replace(/"/g, "'");
    case 'undef':
      return 'undefined';
    case 'nul':
      return 'null';
    case 'unknown':
      return 'unknown';
    case 'any':
      return 'any';
    case 'tpl':
      return '`' + t.pre + '${string}`';
    case 'obj': {
      const ps = t.p.map((p) => `${keyTs(p.n)}${p.o ? '?' : ''}: ${ts(p.t)}`);
      if (t.idx) {
        const k = t.idx.key === 'string' ? 'string' : ts(tpl(t.idx.key));
        if (!ps.length && t.idx.form === 'record')
          return `Record<${k}, ${ts(t.idx.v)}>`;
        ps.push(`[key: ${k}]: ${ts(t.idx.v)}`);
      }
      return ps.length ? `{ ${ps.join('; ')} }` : '{}';
    }
    case 'or':
      return t.m.map((m) => paren(m)).join(' | ');
    case 'arr':
      return `${paren(t.e)}[]`;
    case 'rec':
      return `Record<${t.keys.map((k) => `'${k}'`).join(' | ')}, ${ts(t.v)}>`;
    case 'prom':
      return `Promise<${ts(t.v)}>`;
    case 'cls':
      return t.name;
    case 'zinf':
      return `z.infer<typeof ${t.name}>`;
    case 'ref':
      return t.name;
    default:
      throw new Error(`ts: unknown kind ${t.t}`);
  }
}
const paren = (t) => (t.t === 'or' ? `(${ts(t)})` : ts(t));

// The class declaration for a cls type (fields are constructor-set own
// properties; getters live on the prototype, so a spread drops them).
export function classDecl(t) {
  const fields = t.fields.map(([n, ft]) => `${n}: ${ts(ft)}`).join('; ');
  const init = t.fields
    .map(([n, ft]) => `this.${n} = ${inh(ft)[0]};`)
    .join(' ');
  const getters = t.getters
    .map(([n, gt]) => `get ${n}(): ${ts(gt)} { return ${inh(gt)[0]}; }`)
    .join(' ');
  return `class ${t.name} { ${fields}${fields ? ';' : ''} constructor() { ${init} } ${getters} }`;
}

// The values the runtime may give a value of type t: JS expressions, the
// first being the "typical" one. Each is a branch the oracle can select.
// (Kept small: an object varies one property at a time.)
export function inh(t, depth = 0) {
  const out = inhRaw(t, depth);
  return [...new Set(out)].slice(0, 8);
}
function inhRaw(t, depth) {
  switch (t.t) {
    case 'bool':
      return ['true', 'false'];
    case 'str':
      return ["'s'", "''"];
    case 'num':
      return ['1', '0'];
    case 'lit':
      return [JSON.stringify(t.v)];
    case 'undef':
      return ['undefined'];
    case 'nul':
      return ['null'];
    case 'unknown':
    case 'any':
      return ["'u'", 'undefined'];
    case 'tpl':
      return [`'${t.pre}zz'`];
    case 'obj': {
      if (depth > 4) return ['{}'];
      const base = t.p.map((p) => [p.n, inh(p.t, depth + 1)]);
      const render = (entries) =>
        `{ ${entries
          .filter(([, v]) => v !== null)
          .map(([n, v]) => `${keyJs(n)}: ${v}`)
          .join(', ')} }`;
      const first = base.map(([n, vs]) => [n, vs[0]]);
      const res = [render(first)];
      // each key's alternatives (an absent optional key, then its
      // undefined / null members, then two others), taken one per key in
      // turn, so that the cap on inhabitants still varies every key
      const NIL = new Set(['undefined', 'null']);
      const alts = base.map(([, vs], i) => [
        ...(t.p[i].o ? [null] : []),
        ...vs.slice(1).filter((x) => NIL.has(x)),
        ...vs
          .slice(1)
          .filter((x) => !NIL.has(x))
          .slice(0, 2),
      ]);
      for (let r = 0; alts.some((a) => r < a.length); r++)
        alts.forEach((a, i) => {
          if (r >= a.length) return;
          const e = first.map((x) => [...x]);
          e[i][1] = a[r];
          res.push(render(e));
        });
      if (t.idx) {
        // a key only the index signature covers (never a key a reader
        // names: it may hold any key, so the oracle gives it one nobody
        // reads)
        const k = t.idx.key === 'string' ? 'zz' : `${t.idx.key}zz`;
        res.push(render([...first, [k, inh(t.idx.v, depth + 1)[0]]]));
      }
      return res;
    }
    case 'or':
      return t.m.flatMap((m) => inh(m, depth));
    case 'arr':
      return ['[]', `[${inh(t.e, depth + 1)[0]}]`];
    case 'rec':
      return [
        `{ ${t.keys.map((k) => `${keyJs(k)}: ${inh(t.v, depth + 1)[0]}`).join(', ')} }`,
      ];
    case 'prom':
      return inh(t.v, depth).map((x) => `Promise.resolve(${x})`);
    case 'cls':
      return [`new ${t.name}()`];
    case 'zinf':
    case 'ref':
      return inh(t.model, depth);
    default:
      throw new Error(`inh: unknown kind ${t.t}`);
  }
}

// The runtime guard's shape for t: the model with class instances, zod
// inferences and aliases resolved to what a value of them has.
export function schema(t) {
  switch (t.t) {
    case 'obj':
      return {
        t: 'obj',
        p: t.p.map((p) => ({ n: p.n, o: p.o, t: schema(p.t) })),
        ...(t.idx ? { idx: { key: t.idx.key, v: schema(t.idx.v) } } : {}),
      };
    case 'or':
      return { t: 'or', m: t.m.map(schema) };
    case 'arr':
      return { t: 'arr', e: schema(t.e) };
    case 'rec':
      return {
        t: 'obj',
        p: t.keys.map((k) => ({ n: k, o: false, t: schema(t.v) })),
      };
    case 'prom':
      return { t: 'prom', v: schema(t.v) };
    case 'cls':
      return {
        t: 'obj',
        p: [...t.fields, ...t.getters].map(([n, ft]) => ({
          n,
          o: false,
          t: schema(ft),
        })),
      };
    case 'zinf':
    case 'ref':
      return schema(t.model);
    default:
      return { ...t };
  }
}

// Whether a value of type t may be undefined (a key typed so may be missing).
export function admitsUndef(t) {
  switch (t.t) {
    case 'undef':
    case 'unknown':
    case 'any':
      return true;
    case 'or':
      return t.m.some(admitsUndef);
    case 'zinf':
    case 'ref':
      return admitsUndef(t.model);
    default:
      return false;
  }
}

// zod source for a model (the subset zod-derived types use). Hints on the
// model pick the form: obj.loose ('passthrough' | 'looseObject'), or.zod
// ('du' | 'union' | 'or'), rec over literal keys or string keys.
export function zod(t) {
  switch (t.t) {
    case 'bool':
      return 'z.boolean()';
    case 'str':
      return 'z.string()';
    case 'num':
      return 'z.number()';
    case 'lit':
      return `z.literal(${JSON.stringify(t.v).replace(/"/g, "'")})`;
    case 'undef':
      return 'z.undefined()';
    case 'nul':
      return 'z.null()';
    case 'unknown':
      return 'z.unknown()';
    case 'any':
      return 'z.any()';
    case 'obj': {
      if (t.idx && !t.p.length && !t.loose)
        return `z.record(z.string(), ${zod(t.idx.v)})`;
      const body = `{ ${t.p
        .map((p) => `${keyJs(p.n)}: ${zod(p.t)}${p.o ? '.optional()' : ''}`)
        .join(', ')} }`;
      if (t.loose === 'looseObject') return `z.looseObject(${body})`;
      if (t.loose === 'passthrough') return `z.object(${body}).passthrough()`;
      return `z.object(${body})`;
    }
    case 'or':
      if (t.zod === 'du')
        return `z.discriminatedUnion('kind', [${t.m.map(zod).join(', ')}])`;
      if (t.zod === 'or')
        return t.m.slice(1).reduce((a, m) => `${a}.or(${zod(m)})`, zod(t.m[0]));
      if (t.m.length === 2 && t.m[1].t === 'undef')
        return `${zod(t.m[0])}.optional()`;
      if (t.m.length === 2 && t.m[1].t === 'nul')
        return `${zod(t.m[0])}.nullable()`;
      return `z.union([${t.m.map(zod).join(', ')}])`;
    case 'arr':
      return `z.array(${zod(t.e)})`;
    case 'rec':
      return `z.record(z.enum([${t.keys.map((k) => `'${k}'`).join(', ')}]), ${zod(t.v)})`;
    default:
      throw new Error(`zod: no zod form for ${t.t}`);
  }
}

// The output type a zod schema written by zod(t) infers, as a model: a
// passthrough / looseObject gets an unknown-valued index signature.
export function zodOut(t) {
  switch (t.t) {
    case 'obj':
      return obj(
        t.p.map((p) => [p.n, zodOut(p.t), p.o]),
        t.loose ? { key: 'string', v: UNK } : t.idx
      );
    case 'or':
      return or(...t.m.map(zodOut));
    case 'arr':
      return arr(zodOut(t.e));
    default:
      return t;
  }
}

// The keys a value of type t (an object type, or a union of them) always
// has / may have, for the grammar's choice of what a reader reads.
export function keysOf(t) {
  if (t.t === 'zinf' || t.t === 'ref') return keysOf(t.model);
  if (t.t === 'prom') return keysOf(t.v);
  if (t.t === 'obj') return t.p.map((p) => p.n);
  if (t.t === 'rec') return t.keys;
  if (t.t === 'cls') return [...t.fields, ...t.getters].map(([n]) => n);
  if (t.t === 'or') return [...new Set(t.m.flatMap(keysOf))];
  return [];
}
// The type of key k in t (the union of its members' types, for a union).
export function keyType(t, k) {
  if (t.t === 'zinf' || t.t === 'ref') return keyType(t.model, k);
  if (t.t === 'prom') return keyType(t.v, k);
  if (t.t === 'obj') {
    const p = t.p.find((x) => x.n === k);
    if (p) return p.t;
    if (t.idx) return t.idx.v;
    return null;
  }
  if (t.t === 'rec') return t.keys.includes(k) ? t.v : null;
  if (t.t === 'cls') {
    const f = [...t.fields, ...t.getters].find(([n]) => n === k);
    return f ? f[1] : null;
  }
  if (t.t === 'or') {
    const ms = t.m.map((m) => keyType(m, k)).filter(Boolean);
    if (!ms.length) return null;
    return ms.length === 1 ? ms[0] : or(...dedupe(ms));
  }
  return null;
}
function dedupe(ts_) {
  const seen = new Set();
  return ts_.filter((t) => {
    const k = JSON.stringify(t);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// A short, stable description of a type's form, for findings' grouping.
export function formOf(t) {
  switch (t.t) {
    case 'obj':
      return t.idx
        ? t.idx.key === 'string'
          ? t.p.length
            ? 'obj+index'
            : 'index'
          : 'pattern-index'
        : t.loose
          ? 'loose'
          : 'obj';
    case 'or':
      return `union(${t.m.map(formOf).join('|')})`;
    case 'zinf':
      return `zod:${formOf(t.model)}`;
    case 'ref':
      return formOf(t.model);
    default:
      return t.t === 'lit' ? `lit` : t.t;
  }
}
