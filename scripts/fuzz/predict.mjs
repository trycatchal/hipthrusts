// --predict-refusals: the shapes a target is expected to refuse, read off
// a case's structure (not its diagnostics), so that a campaign run before
// a refusal lands counts the case as refused instead of judging it. The
// five shapes:
//   maybe-stage     a stage that may be undefined (flag ? f : undefined)
//   union-fn        a stage whose type is a union of functions
//   union-fragment  an argument whose type is a union of fragments
//                   (flag ? { …stages } : {})
//   ctx-union       a stage whose context parameter is a union type
//                   (or z.infer of a union schema)
//   any-stage       a stage typed any
// A case with one of them is classified refused-predicted:<shape> whatever
// the verdict; its sub says whether the target already rejects it
// (rejected) or still accepts it (accepted), and k.under keeps the class
// the case would have had, so a campaign can count the predicted shapes a
// target still accepts unsoundly.
//
// Only what a refusal can see in the types is predicted:
// - `flag ? F : {}` over a fragment that isn't an object literal (a
//   const, a helper's or an HTPipe result) is typed {} by TypeScript (the
//   union reduces to its supertype), so it's no union of fragments, and
//   the stages inside it are invisible: neither the fragment nor its
//   stages are predicted refused (the oracle judges them).
// - responseMeta is no lifecycle stage: the refusals don't cover it.
import { functionsOf } from './shrink.mjs';

export const PREDICTED = [
  'maybe-stage',
  'union-fn',
  'union-fragment',
  'ctx-union',
  'any-stage',
];

// (the stages whose first parameter is the lifecycle's context;
// redactResponse's context is its second; extractors and sanitizers take
// the request or the previous result, not a context)
const NO_CTX = new Set(['extractAmbient', 'extractInputs', 'sanitizeInputs']);

const isUnionDecl = (d) =>
  !!d &&
  ((d.t === 'or' && d.m.length > 1) ||
    (d.t === 'zinf' && d.model?.t === 'or' && d.model.m.length > 1));

const reduced = (f) => !!f.cond && (f.f !== 'obj' || !!f.asConst);

// The stages the types see, and whether a fragment is a union of them.
function visible(c) {
  const stages = [];
  let unionFrag = false;
  const walk = (fs) => {
    for (const f of fs) {
      if (reduced(f)) continue;
      if (f.cond) unionFrag = true;
      if (f.f === 'obj') stages.push(...f.stages);
      else if (f.f === 'helper') stages.push(f.stage);
      else if (f.f === 'nest') walk(f.frags);
    }
  };
  walk(c.frags);
  if (c.trailing) stages.push(...c.trailing);
  if (c.override) stages.push(c.override);
  return {
    stages: stages.filter((s) => s.kind !== 'responseMeta'),
    unionFrag,
  };
}

// (a hand-written config is no HTPipe call: the refusals are HTPipe's)
export function predictedRefusalOf(c) {
  if (c.handwritten) return null;
  const { stages, unionFrag } = visible(c);
  if (stages.some((s) => s.anyStage)) return 'any-stage';
  if (stages.some((s) => s.maybe)) return 'maybe-stage';
  if (stages.some((s) => s.unionWith)) return 'union-fn';
  if (unionFrag) return 'union-fragment';
  for (const s of stages) {
    if (NO_CTX.has(s.kind) || !s.value) continue;
    const fns = functionsOf({ decls: [], frags: [{ f: 'obj', stages: [s] }] });
    for (const fn of fns.values()) {
      if (!fn.kind || fn.kind.includes(':') || fn.kind !== s.kind) continue;
      const p = fn.params?.[fn.kind === 'redactResponse' ? 1 : 0];
      if (p && isUnionDecl(p.decl)) return 'ctx-union';
    }
  }
  return null;
}
