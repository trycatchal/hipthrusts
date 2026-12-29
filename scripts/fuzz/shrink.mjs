// Delta-debugging reducer. From a finding's case it tries smaller variants
// (drop a fragment or a stage, flatten a nested HTPipe, drop a conditional,
// a const, a maybe-stage, a trailing handler or a spread override, a
// declaration, replace a type with a simpler one, drop a union member or a
// property) and keeps the smallest variant whose classification is the
// same, until none is. The handler is kept complete: a variant missing a
// required stage gets a filler for it.
/* global structuredClone */
import { REQUIRED } from './grammar.mjs';
import { renderTs } from './render.mjs';
import { shrinkKey } from './classify.mjs';
import * as T from './types.mjs';

const clone = (x) => structuredClone(x);
export const sizeOf = (c) => renderTs(c, 'finish').replace(/\s+/g, ' ').length;

function fragLists(c) {
  const out = [c.frags];
  const walk = (fs) => {
    for (const f of fs)
      if (f.f === 'nest') {
        out.push(f.frags);
        walk(f.frags);
      }
  };
  walk(c.frags);
  return out;
}
export function allStages(c) {
  const out = [];
  const walk = (fs) => {
    for (const f of fs) {
      if (f.f === 'obj') out.push(...f.stages);
      else if (f.f === 'helper') out.push(f.stage);
      else if (f.f === 'nest') walk(f.frags);
    }
  };
  walk(c.frags);
  if (c.trailing) out.push(...c.trailing);
  if (c.override) out.push(c.override);
  return out;
}

// Make the handler complete again (after a removal).
let nfill = 0;
function repair(c) {
  const kinds = new Set(allStages(c).map((s) => s.kind));
  const fill = {
    sanitizeInputs: () => ({
      kind: 'sanitizeInputs',
      value: [
        {
          fn: {
            id: `fill${nfill++}`,
            kind: 'sanitizeInputs',
            params: [{ name: 'u', decl: T.UNK }],
            body: [{ v: T.obj([['id', T.S]]) }],
          },
        },
      ],
    }),
    preAuthorize: () => ({
      kind: 'preAuthorize',
      value: [
        {
          fn: {
            id: `fill${nfill++}`,
            kind: 'preAuthorize',
            params: [],
            body: ['true'],
          },
        },
      ],
    }),
    finalAuthorize: () => ({
      kind: 'finalAuthorize',
      value: [
        {
          fn: {
            id: `fill${nfill++}`,
            kind: 'finalAuthorize',
            params: [],
            body: ['true'],
          },
        },
      ],
    }),
    execute: () => ({
      kind: 'execute',
      value: [
        {
          fn: {
            id: `fill${nfill++}`,
            kind: 'execute',
            params: [],
            body: [{ v: T.obj([['ok', T.B]]) }],
          },
        },
      ],
    }),
    redactResponse: () => ({
      kind: 'redactResponse',
      value: [
        {
          fn: {
            id: `fill${nfill++}`,
            kind: 'redactResponse',
            params: [{ name: 'u', decl: T.UNK }],
            body: [{ v: T.obj([['ok', T.B]]) }],
          },
        },
      ],
    }),
  };
  const missing = REQUIRED.filter((k) => !kinds.has(k));
  if (missing.length) {
    const stages = missing.map((k) => ({ ...fill[k](), filler: true }));
    if (c.handwritten && c.frags[0]?.stages) c.frags[0].stages.push(...stages);
    else c.frags.push({ f: 'obj', stages });
  }
  if (!c.frags.length) c.frags.push({ f: 'obj', stages: [] });
  return c;
}

// The type positions of a case, in a fixed traversal order: each is a
// { get, set } over one { v } part, one parameter's declared type, or one
// return annotation.
function typeSlots(c) {
  const slots = [];
  const visitParts = (ps) => {
    if (!Array.isArray(ps)) return;
    for (const p of ps) {
      if (!p || typeof p !== 'object') continue;
      if (p.v) slots.push({ get: () => p.v, set: (t) => (p.v = t) });
      if (p.fn) {
        for (const x of p.fn.params) {
          if (x.decl)
            slots.push({ get: () => x.decl, set: (t) => (x.decl = t) });
          for (const pin of x.pins || [])
            slots.push({ get: () => pin.t, set: (t) => (pin.t = t) });
        }
        if (p.fn.ret)
          slots.push({
            get: () => p.fn.ret,
            set: (t) => (p.fn.ret = t),
            ret: p.fn,
          });
        visitParts(p.fn.body);
      }
    }
  };
  for (const d of c.decls) visitParts(d.parts);
  for (const s of allStages(c)) {
    visitParts(s.value);
    visitParts(s.helperFrag);
  }
  return slots;
}
function simpler(t) {
  const out = [];
  if (t.t === 'or') {
    if (t.m.length > 1) for (const m of t.m) out.push(m);
    if (t.m.length > 2)
      t.m.forEach((_, i) =>
        out.push({ ...t, m: t.m.filter((__, j) => j !== i) })
      );
  }
  if (t.t === 'obj') {
    t.p.forEach((p, i) => {
      out.push({ ...t, p: t.p.filter((_, j) => j !== i) });
      if (p.o)
        out.push({
          ...t,
          p: t.p.map((q, j) => (j === i ? { ...q, o: false } : q)),
        });
      for (const s of simpler(p.t))
        out.push({
          ...t,
          p: t.p.map((q, j) => (j === i ? { ...q, t: s } : q)),
        });
    });
    if (t.idx && t.p.length) out.push({ ...t, idx: undefined });
  }
  if (t.t === 'prom') out.push(t.v);
  if (t.t === 'arr') out.push(t.e);
  if (
    ['obj', 'or', 'arr', 'rec', 'cls'].includes(t.t) &&
    JSON.stringify(t).length > 60
  )
    out.push(T.B);
  return out;
}

export function candidates(c) {
  const out = [];
  const push = (f) => {
    // (a candidate the edit or the repair can't make is skipped)
    try {
      const x = clone(c);
      if (f(x) !== false) out.push(repair(x));
    } catch {
      /* skipped */
    }
  };
  // drop a fragment
  fragLists(c).forEach((fs, li) =>
    fs.forEach((_, i) =>
      push((x) => {
        fragLists(x)[li].splice(i, 1);
      })
    )
  );
  // flatten a nested HTPipe; drop a cond / const / maybe / union-fn
  fragLists(c).forEach((fs, li) =>
    fs.forEach((f, i) => {
      if (f.f === 'nest')
        push((x) => {
          const l = fragLists(x)[li];
          l.splice(i, 1, ...l[i].frags);
        });
      if (f.cond) push((x) => void delete fragLists(x)[li][i].cond);
      if (f.asConst) push((x) => void delete fragLists(x)[li][i].asConst);
      if (f.f === 'obj')
        f.stages.forEach((s, j) => {
          if (f.stages.length > 1)
            push((x) => void fragLists(x)[li][i].stages.splice(j, 1));
          if (s.maybe)
            push((x) => void delete fragLists(x)[li][i].stages[j].maybe);
          if (s.unionWith)
            push((x) => void delete fragLists(x)[li][i].stages[j].unionWith);
          if (s.anyStage)
            push((x) => void delete fragLists(x)[li][i].stages[j].anyStage);
          // split a fragment's stage off into its own fragment
          if (f.stages.length > 1)
            push((x) => {
              const l = fragLists(x)[li];
              const [st] = l[i].stages.splice(j, 1);
              l.splice(i + 1, 0, { f: 'obj', stages: [st] });
            });
        });
    })
  );
  // the trailing handler: into the pipe, or drop one of its stages
  if (c.trailing) {
    push((x) => {
      x.frags.push({ f: 'obj', stages: x.trailing });
      x.trailing = null;
    });
    c.trailing.forEach((_, j) =>
      push((x) => {
        x.trailing.splice(j, 1);
        if (!x.trailing.length) x.trailing = null;
      })
    );
  }
  if (c.override) push((x) => void (x.override = null));
  if (c.handwritten)
    push((x) => {
      x.handwritten = false;
    });
  // drop a declaration
  c.decls.forEach((_, i) => push((x) => void x.decls.splice(i, 1)));
  // simpler types
  const n = typeSlots(c).length;
  for (let i = 0; i < n; i++) {
    const t = typeSlots(c)[i];
    if (t.ret) push((x) => void (typeSlots(x)[i].ret.ret = null));
    for (const s of simpler(t.get()))
      push((x) => typeSlots(x)[i].set(clone(s)));
  }
  return out;
}

// Shrink one finding with an Engine; returns the smallest equivalent
// evaluation ({ case, verdict, stats, k }), and the rounds it took.
export async function shrink(
  engine,
  finding,
  { maxRounds = 40, chunk = 24, cap = 256 } = {}
) {
  const key = shrinkKey(finding.k, finding.verdict);
  let best = finding;
  let bestSize = sizeOf(best.case);
  const base = finding.case.id.split('~')[0];
  let round = 0;
  for (; round < maxRounds; round++) {
    const cands = candidates(best.case)
      .map((c) => ({ c, n: sizeOf(c) }))
      .filter((x) => x.n < bestSize)
      .sort((a, b) => a.n - b.n);
    const seen = new Set();
    const uniq = [];
    for (const x of cands) {
      let k;
      try {
        k = renderTs({ ...x.c, id: 'x' }, 'finish');
      } catch {
        continue;
      }
      if (seen.has(k)) continue;
      seen.add(k);
      uniq.push(x);
    }
    let found = null;
    for (let i = 0; i < uniq.length && !found; i += chunk) {
      const part = uniq
        .slice(i, i + chunk)
        .map((x, j) => ({ ...x.c, id: `${base}~${round}.${i + j}` }));
      const res = await engine.evaluate(part, { cap });
      found = res.find((r) => shrinkKey(r.k, r.verdict) === key) ?? null;
    }
    if (!found) break;
    best = found;
    bestSize = sizeOf(found.case);
  }
  return { ...best, rounds: round };
}

// Every function of a case (stages, projectors, responseMeta), by id.
export function functionsOf(c) {
  const out = new Map();
  const visit = (ps) => {
    for (const p of ps || []) {
      if (!p || typeof p !== 'object') continue;
      if (p.fn) {
        out.set(p.fn.id, p.fn);
        visit(p.fn.body);
      }
    }
  };
  for (const d of c.decls) visit(d.parts);
  for (const s of allStages(c)) {
    visit(s.value);
    visit(s.helperFrag);
  }
  return out;
}
