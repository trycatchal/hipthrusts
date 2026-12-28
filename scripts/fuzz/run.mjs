// The runtime oracle. A case's runtime rendering is transpiled (types
// stripped) and imported with the target's runtime modules; for each
// combination of branches (one per value site: each union member, falsy or
// not, undefined / null, true, the key a helper stores under, a
// conditional fragment's flag, an If-None-Match header when there is an
// etag), the handler is built and run through the express adapter with a
// mock request and response. Each wrapped stage function checks what it is
// given against the type its parameter declares (or its body pins its reads
// to) and records a violation if it doesn't match; an authorizer records
// whether it passed. Across the combinations, an optional key that a
// context reader declares (top level, or one level down in ctx.ambient /
// ctx.inputs) and that is never present is a "phantom" key: the types
// counted a provider that never provides it.
/* global setImmediate */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderRt, imports } from './render.mjs';

// ---- the guard ----------------------------------------------------------------
const admitsUndef = (s) =>
  s.t === 'undef' ||
  s.t === 'unknown' ||
  s.t === 'any' ||
  (s.t === 'or' && s.m.some(admitsUndef));
const describe = (x) =>
  x === null
    ? 'null'
    : Array.isArray(x)
      ? 'array'
      : typeof x === 'object'
        ? `object{${Object.keys(x).slice(0, 6).join(',')}}`
        : typeof x === 'string'
          ? JSON.stringify(x)
          : String(x);

// The adapter's own inputs to the extractors and the first sanitizer
// (express's req / res, and the canonical params / query / body / headers,
// which its types give as any): an input reader's guard leaves them out.
const ADAPTER_KEYS = new Set([
  'req',
  'res',
  'params',
  'query',
  'body',
  'headers',
]);

export function check(s, val, path, out, depth = 0, skip = null) {
  if (depth > 8) return;
  switch (s.t) {
    case 'any':
    case 'unknown':
      return;
    case 'bool':
      if (typeof val !== 'boolean')
        out.push({ path, want: 'boolean', got: describe(val) });
      return;
    case 'str':
      if (typeof val !== 'string')
        out.push({ path, want: 'string', got: describe(val) });
      return;
    case 'num':
      if (typeof val !== 'number')
        out.push({ path, want: 'number', got: describe(val) });
      return;
    case 'tpl':
      if (typeof val !== 'string' || !val.startsWith(s.pre))
        out.push({ path, want: `\`${s.pre}\${string}\``, got: describe(val) });
      return;
    case 'lit':
      if (val !== s.v)
        out.push({ path, want: JSON.stringify(s.v), got: describe(val) });
      return;
    case 'undef':
      if (val !== undefined)
        out.push({ path, want: 'undefined', got: describe(val) });
      return;
    case 'nul':
      if (val !== null) out.push({ path, want: 'null', got: describe(val) });
      return;
    case 'prom':
      if (!val || typeof val.then !== 'function')
        out.push({ path, want: 'Promise', got: describe(val) });
      return;
    case 'arr':
      if (!Array.isArray(val)) {
        out.push({ path, want: 'array', got: describe(val) });
        return;
      }
      val.forEach((x, i) => check(s.e, x, `${path}[${i}]`, out, depth + 1));
      return;
    case 'or': {
      for (const m of s.m) {
        const o = [];
        check(m, val, path, o, depth);
        if (!o.length) return;
      }
      // (a union with undefined or a falsy member, given an object no
      // member matches: the pipeline's `|| {}` turned the falsy value
      // into {} — typed as the falsy value, it is an object)
      const falsyMember = s.m.some(
        (m) =>
          ['undef', 'nul', 'bool', 'num', 'str'].includes(m.t) ||
          (m.t === 'lit' && !m.v)
      );
      out.push({
        path,
        want: 'a union member',
        got: describe(val),
        ...(falsyMember && val && typeof val === 'object'
          ? { falsyAsObject: true }
          : {}),
      });
      return;
    }
    case 'obj': {
      if (
        val === null ||
        (typeof val !== 'object' && typeof val !== 'function')
      ) {
        out.push({ path, want: 'object', got: describe(val) });
        return;
      }
      for (const p of s.p) {
        if (skip && skip.has(p.n)) continue;
        const x = val[p.n];
        if (x === undefined) {
          if (!p.o && !admitsUndef(p.t))
            out.push({
              path: `${path}.${p.n}`,
              want: 'present',
              got: 'missing',
              missing: true,
            });
          continue;
        }
        check(p.t, x, `${path}.${p.n}`, out, depth + 1);
      }
      // an index signature's values, over the keys the type doesn't name
      // (a reader's index-signature context covers the lifecycle's keys
      // too: ambient, inputs, defer)
      if (s.idx && depth > 0) {
        for (const k of Object.keys(val)) {
          if (s.p.some((p) => p.n === k) || (skip && skip.has(k))) continue;
          if (s.idx.key !== 'string' && !k.startsWith(s.idx.key)) continue;
          check(s.idx.v, val[k], `${path}.${k}`, out, depth + 1);
        }
      }
      return;
    }
    default:
      return;
  }
}

// The optional key paths a context reader declares, whose presence the
// oracle tracks: the top level, and one level down in ambient / inputs.
export function trackedPaths(s, reads) {
  const out = [];
  if (s.t === 'obj') {
    for (const p of s.p) {
      if (p.o || admitsUndef(p.t)) out.push([p.n]);
      if ((p.n === 'ambient' || p.n === 'inputs') && p.t.t === 'obj')
        for (const q of p.t.p)
          if (q.o || admitsUndef(q.t)) out.push([p.n, q.n]);
    }
  }
  for (const r of reads || []) out.push(r);
  return out;
}
const at = (v, p) => p.reduce((x, k) => (x == null ? undefined : x[k]), v);
const passes = (r) =>
  r === true || (!!r && typeof r === 'object' && typeof r.then !== 'function');

// ---- the mock express request / response ------------------------------------------
function mockReq(ifNoneMatch) {
  return {
    method: 'GET',
    url: '/x',
    headers: ifNoneMatch ? { 'if-none-match': '*' } : {},
    params: {},
    query: {},
    body: {},
  };
}
function mockRes() {
  const res = {
    statusCode: 200,
    headersSent: false,
    writableFinished: true,
    _headers: {},
    _body: undefined,
    status(c) {
      this.statusCode = c;
      return this;
    },
    json(b) {
      this._body = b;
      this.headersSent = true;
      return this;
    },
    send(b) {
      this._body = b;
      this.headersSent = true;
      return this;
    },
    end() {
      this.headersSent = true;
      return this;
    },
    setHeader(k, v) {
      this._headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return this._headers[k.toLowerCase()];
    },
    removeHeader(k) {
      delete this._headers[k.toLowerCase()];
    },
    on() {},
    once() {},
  };
  return res;
}

// ---- combinations -------------------------------------------------------------
function* combos(sites, cap, rnd) {
  const dims = sites.map((s) => s.n);
  const total = dims.reduce((a, n) => a * n, 1);
  if (total <= cap) {
    const idx = dims.map(() => 0);
    for (let i = 0; i < total; i++) {
      yield [...idx];
      for (let d = 0; d < dims.length; d++) {
        if (++idx[d] < dims[d]) break;
        idx[d] = 0;
      }
    }
    return { exhaustive: true };
  }
  const seen = new Set();
  const emit = (x) => {
    const k = x.join(',');
    if (seen.has(k)) return null;
    seen.add(k);
    return x;
  };
  const base = dims.map(() => 0);
  let x = emit(base);
  if (x) yield x;
  for (let d = 0; d < dims.length; d++)
    for (let j = 1; j < dims[d]; j++) {
      const y = [...base];
      y[d] = j;
      x = emit(y);
      if (x) yield x;
    }
  let guard = 0;
  while (seen.size < cap && guard++ < cap * 4) {
    x = emit(dims.map((n) => Math.floor(rnd() * n)));
    if (x) yield x;
  }
  return { exhaustive: false };
}

// ---- running ---------------------------------------------------------------------
// Prepare a module of cases for one target: [{ case, meta }] with meta the
// sites and readers of its runtime rendering.
export async function loadRuntimeBatch(target, rt, cases, dir, tag) {
  const ts = (await import(pathToFileURL(target.tsPath).href)).default;
  const metas = {};
  let text = imports(target.api, rt);
  for (const c of cases) {
    const r = renderRt(c, target.api);
    metas[c.id] = r;
    text += r.code;
  }
  const js = ts.transpileModule(text, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${tag}.mjs`);
  fs.writeFileSync(file, js);
  const mod = await import(pathToFileURL(file).href);
  return { mod, metas, file };
}

// Run one case: every (or a sample of the) combination(s). Returns the
// oracle's findings for it.
export async function runCase(fnc, meta, { cap = 96, seed = 1 } = {}) {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0;
    return s / 4294967296;
  };
  const sites = [...meta.sites];
  if (meta.hasEtag) sites.push({ id: '__inm', n: 2 });
  const stats = {
    runs: 0,
    statuses: {},
    violations: [], // { reader, kind, param, path, want, got, auth, passed, combo }
    faults: [], // { where, reason }
    threw: [], // a stage threw (on a context it may not have expected)
    exhaustive: true,
  };
  // per reader-param: reached count, and per tracked path: present count
  const track = {};
  const recordViolation = (v) => {
    if (stats.violations.length < 40) stats.violations.push(v);
  };
  const gen = combos(sites, cap, rnd);
  let step;
  while (!(step = gen.next()).done) {
    const sel = {};
    step.value.forEach((j, d) => (sel[sites[d].id] = j));
    // the values of the structural flags (conditional fragments, stages
    // that may be undefined): the types check each on its own, so a key
    // must be provided under each
    const skey = sites
      .filter((x) => x.structural)
      .map((x) => sel[x.id])
      .join(',');
    const runV = [];
    // (this run's order: the first sanitizer, with no extractInputs run
    // before it, gets the request's inputs, which the types don't check —
    // documented: the sanitizer validates them. Likewise the first
    // extractAmbient gets the raw request, framework-typed by the author)
    const ran = {
      extractAmbient: false,
      extractInputs: false,
      sanitizer: false,
    };
    const H = {
      v: (id, thunk) => {
        const xs = thunk();
        return xs[(sel[id] ?? 0) < xs.length ? (sel[id] ?? 0) : 0];
      },
      zin: (id, frag, thunk) => ({
        ...frag,
        sanitizeInputs: (u) => {
          ran.sanitizer = true;
          const xs = thunk();
          void u;
          return frag.sanitizeInputs(
            xs[(sel[id] ?? 0) < xs.length ? (sel[id] ?? 0) : 0]
          );
        },
      }),
      r: (id, f) => {
        const rm = meta.readers[id];
        return function (...args) {
          const seen = [];
          const kind = rm?.kind.split(':')[0];
          const requestInputs =
            (kind === 'sanitizeInputs' &&
              !ran.sanitizer &&
              !ran.extractInputs) ||
            (kind === 'extractAmbient' && !ran.extractAmbient);
          if (kind === 'sanitizeInputs') ran.sanitizer = true;
          if (kind === 'extractInputs') ran.extractInputs = true;
          if (kind === 'extractAmbient') ran.extractAmbient = true;
          for (const p of rm?.params ?? []) {
            const out = [];
            if (!(requestInputs && (p.slot === 'u' || p.slot === 'raw')))
              check(
                p.schema,
                args[p.idx],
                p.slot,
                out,
                1,
                p.slot === 'raw' || p.slot === 'u' ? ADAPTER_KEYS : null
              );
            const key = `${id}#${p.idx}`;
            const tr = (track[key] ||= {
              reader: id,
              kind: rm.kind,
              slot: p.slot,
              auth: rm.auth,
              reached: 0,
              passes: 0,
              paths: p.presence
                ? trackedPaths(p.schema, p.reads).map((x) => ({
                    path: x,
                    present: 0,
                    by: {},
                  }))
                : [],
            });
            tr.reached++;
            for (const t of tr.paths) {
              const by = (t.by[skey] ||= { reached: 0, present: 0 });
              by.reached++;
              if (at(args[p.idx], t.path) !== undefined) {
                t.present++;
                by.present++;
              }
            }
            for (const o of out)
              seen.push({ reader: id, kind: rm.kind, param: p.idx, ...o });
          }
          // (recorded before the call: a stage that throws on what it got
          // still got it)
          const mine = seen.map((x) => ({
            ...x,
            auth: !!rm?.auth,
            passed: undefined,
          }));
          runV.push(...mine);
          const result = f.apply(this, args);
          const settle = (r) => {
            if (!rm?.auth) return;
            const passed = passes(r);
            for (const x of mine) x.passed = passed;
            if (passed)
              for (const p of rm.params)
                if (track[`${id}#${p.idx}`]) track[`${id}#${p.idx}`].passes++;
            // a truthy result that is neither true nor an object denies at
            // runtime, which no authorizer means (the types refuse it)
            if (
              r &&
              r !== true &&
              typeof r !== 'object' &&
              typeof r !== 'function'
            )
              runV.push({
                reader: id,
                kind: rm.kind,
                param: -1,
                path: 'result',
                want: 'boolean or object',
                got: describe(r),
                auth: true,
                passed: false,
              });
          };
          if (result && typeof result.then === 'function')
            result.then(settle, () => settle(undefined));
          else settle(result);
          return result;
        };
      },
      opts: {
        onError: (e) => {
          // a library check failing (a 500 with a reason, no cause) is a
          // fault; a stage that threw is a 500 with the stage's error as
          // its cause
          if (e && e.kind === 'internal' && !e.cause)
            stats.faults.push({
              where: 'lifecycle',
              reason: e.detail?.reason ?? e.message,
            });
          else if (e && e.kind === 'internal' && e.cause)
            stats.threw.push(String(e.cause?.message ?? e.cause).slice(0, 200));
        },
      },
    };
    let handler;
    try {
      handler = fnc(H);
    } catch (e) {
      stats.faults.push({
        where: 'build',
        reason: String(e?.message ?? e).slice(0, 200),
      });
      stats.runs++;
      continue;
    }
    const res = mockRes();
    try {
      await handler(mockReq(sel.__inm === 1), res, () => {});
    } catch (e) {
      stats.faults.push({
        where: 'adapter',
        reason: String(e?.message ?? e).slice(0, 200),
      });
    }
    // let settled thens of async authorizers record
    await new Promise((r) => setImmediate(r));
    stats.runs++;
    stats.statuses[res.statusCode] = (stats.statuses[res.statusCode] || 0) + 1;
    for (const x of runV) {
      recordViolation({ ...x, combo: sel, status: res.statusCode });
    }
  }
  stats.exhaustive = !!step.value?.exhaustive;
  // phantom keys: tracked optional paths of a reached reader never present
  stats.phantoms = [];
  for (const tr of Object.values(track))
    for (const t of tr.paths) {
      const never = Object.entries(t.by).find(
        ([, b]) => b.reached > 0 && b.present === 0
      );
      if (never)
        stats.phantoms.push({
          under: never[0] || undefined,
          everPresent: t.present > 0,
          reader: tr.reader,
          kind: tr.kind,
          path: t.path.join('.'),
          auth: tr.auth,
          passes: tr.passes,
          reached: tr.reached,
        });
    }
  stats.track = track;
  stats.unreached = Object.entries(meta.readers)
    .filter(
      ([id, rm]) =>
        rm.params.length &&
        !rm.kind.includes(':') &&
        !(`${id}#${rm.params[0].idx}` in track)
    )
    .map(([id]) => id);
  return stats;
}
