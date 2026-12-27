// --predict-refusals: the shapes a target is expected to refuse, read off
// a case's structure (not its diagnostics), so that a campaign run before
// a refusal lands counts the case as refused instead of judging it. The
// five shapes:
//   maybe-stage     a stage that may be undefined (flag ? f : undefined)
//   union-fn        a stage whose type is a union of functions
//   union-fragment  an argument whose type is a union of fragments
//                   (flag ? F : {})
//   ctx-union       a stage whose context parameter is a union type
//                   (or z.infer of a union schema)
//   any-stage       a stage typed any
// A case with one of them is classified refused-predicted:<shape> whatever
// the verdict; its sub says whether the target already rejects it
// (rejected) or still accepts it (accepted), and k.under keeps the class
// the case would have had, so a campaign can count the predicted shapes a
// target still accepts unsoundly.
import { allStages, functionsOf } from './shrink.mjs';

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

export function predictedRefusalOf(c) {
  const fragHas = (fs, pred) =>
    fs.some((f) => pred(f) || (f.f === 'nest' && fragHas(f.frags, pred)));
  const stages = allStages(c);
  if (stages.some((s) => s.anyStage)) return 'any-stage';
  if (stages.some((s) => s.maybe)) return 'maybe-stage';
  if (stages.some((s) => s.unionWith)) return 'union-fn';
  if (fragHas(c.frags, (f) => !!f.cond)) return 'union-fragment';
  for (const fn of functionsOf(c).values()) {
    if (!fn.kind || fn.kind.includes(':') || NO_CTX.has(fn.kind)) continue;
    const p = fn.params?.[fn.kind === 'redactResponse' ? 1 : 0];
    if (p && isUnionDecl(p.decl)) return 'ctx-union';
  }
  return null;
}
