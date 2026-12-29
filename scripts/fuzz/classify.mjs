// Classification of a case from its type verdict and the runtime oracle's
// findings:
//   unsound          tsc accepts, and some combination gives a reader a
//                    value its declared type doesn't allow, or a declared
//                    optional key is never provided (phantom). fail-open
//                    when the reader is an authorizer that passed on it.
//   accepted-fault   tsc accepts, and the lifecycle fails the request with
//                    a 500 of its own (a check the types should have made)
//   accepted-threw   tsc accepts, no guard is violated, but a stage threw
//                    (worth a look: the oracle's guard may be incomplete)
//   refused:<id>     tsc rejects, no combination is unsafe, and the
//                    sentence is a known refusal of valid code
//   false-rejection  tsc rejects, no combination is unsafe, and the
//                    sentence is no known refusal
//   ok               anything else (accepted and safe, rejected and unsafe)
//   refused-runtime:<id>
//                    tsc accepts, no guard is violated, and every 500 is a
//                    known run-time refusal (RUNTIME_REFUSALS)
//   refused-predicted:<shape>
//                    (with --predict-refusals) the case has a shape the
//                    target is expected to refuse (predict.mjs), whatever
//                    its verdict; sub: rejected | accepted, under: the class
//                    it would have had

// Known refusals: valid code a target refuses on purpose (the rebuild's
// and the split's check-refused lists, plus documented limits). Each is
// [id, pattern over the case's diagnostics].
export const REFUSALS = [
  ['index-ctx', /context parameter is typed with an index signature/],
  ['index-frag', /this fragment's type has an index signature/],
  ['unchecked-handler', /this handler can't be checked/],
  ['index-result', /returns a type with an index signature/],
  [
    'maybe-stage',
    /may be undefined \(an optional key, Partial or \| undefined\)/,
  ],
  ['union-fragment', /'s type is a union of fragments/],
  ['union-fn', /'s type is a union of functions/],
  ['any-stage', /is typed any, so hipthrusts can't check it/],
  ['ctx-union', /context parameter is optional or a union type/],
  [
    'inline',
    /a stage in this HTPipe call has an unannotated parameter|HTPipe_does_not_type_inline_ctx/,
  ],
  ['union-cap', /more than 8 combinations of union-typed fragments/],
  ['too-deep', /^TS2589 /m],
  // (an adapter given a hand-written config or a `{ ...pipe, stage }`
  // spread, on a target whose adapters take only pipes and define*Handler
  // results; the sentence varies with how the spread changed the pipe)
  [
    'plain-config',
    /hipthrusts: (pass a pipe to |a pipe [^"]*? is no longer checked as a pipe|a stage or responseMeta in this adapter call has an unannotated parameter)/,
  ],
  // (not a hipthrusts sentence: tsc can't infer a *FromTo projector's
  // context from TContextIn[TWhereToLook], so an annotated parameter is
  // refused, on every target)
  // (tsc's own rule: a property access on a union is an error unless
  // every member has the property — an inline reader of a union-typed
  // context or input must narrow it first)
  [
    'union-access',
    /^TS2339 Property '[^']+' does not exist on type '[^'\n]*\|/m,
  ],
  [
    'fromto-annotated',
    /is not assignable to parameter of type '\(htCtx: unknown\)/,
  ],
];

// Known run-time refusals: a 500 the lifecycle answers on purpose for a
// value the types can't tell apart from a valid one (a target's
// documented fail-closed checks). Each is [id, pattern over the fault's
// reason]. A case whose only faults are these is classed
// `refused-runtime:<id>`, not accepted-fault.
export const RUNTIME_REFUSALS = [
  // a contribution the lifecycle spreads (a loader's, an authorizer's
  // object, a chained extractor's) that isn't a plain object, such as a
  // class instance: spread, it would lose its class's getters
  ['non-plain', /^hipthrusts: \w+ returned .*, not a plain object/],
];
const runtimeRefusalOf = (faults) => {
  const ids = faults.map(
    (f) =>
      f.where === 'lifecycle' &&
      RUNTIME_REFUSALS.find(([, re]) => re.test(f.reason ?? ''))?.[0]
  );
  return ids.length && ids.every((x) => x && x === ids[0]) ? ids[0] : null;
};

export function refusalOf(verdict) {
  for (const [id, re] of REFUSALS) if (re.test(verdict.text)) return id;
  return null;
}

// A sentence with its names taken out, to group findings by the check
// that made them.
export function sentenceTemplate(s) {
  if (!s) return null;
  return s
    .replace(
      /\b(ctx|unsafe|unsafeInputs|raw|canonical|u)((?:\.[\w$]+)+)/g,
      '$1.K'
    )
    .replace(/\(([\w$]+)\?: …\)/g, '(K?: …)')
    .replace(/ as [^,;]+? but/g, ' as T, but')
    .replace(/provide it as [^;]+$/, 'provide it as T')
    .replace(/returns it as [^;]+$/, 'returns it as T')
    .replace(/its values: [^)]+\)/, 'its values: T)');
}

export function classify(verdict, stats, { predicted = null } = {}) {
  if (predicted) {
    const under = classify(verdict, stats);
    // (a refusal the target already makes, by its own sentence, stays one)
    if (under.cls.startsWith('refused:')) return under;
    return {
      cls: `refused-predicted:${predicted}`,
      sub: verdict.rejected ? 'rejected' : 'accepted',
      under: under.cls,
      failOpen: false,
    };
  }
  const v = stats.violations;
  const ph = stats.phantoms;
  const f = stats.faults;
  // (a phantom key alone isn't a fail-open: the reader declared it
  // optional and handles its absence; the CLI's probe reads it as
  // required to see whether the types would let that through)
  const failOpen = v.some((x) => x.auth && x.passed && x.path !== 'result');
  const failOpen200 = v.some((x) => x.auth && x.passed && x.status === 200);
  const unsafe =
    v.length > 0 || ph.length > 0 || f.length > 0 || stats.threw.length > 0;
  if (!verdict.rejected) {
    if (v.length || ph.length) {
      const sub = v.length
        ? v.some((x) => x.missing)
          ? 'missing-key'
          : v.every((x) => x.falsyAsObject)
            ? 'falsy-as-object'
            : 'wrong-type'
        : 'phantom-key';
      return { cls: 'unsound', sub, failOpen, failOpen200 };
    }
    if (f.length) {
      const rr = runtimeRefusalOf(f);
      if (rr) return { cls: `refused-runtime:${rr}`, sub: rr };
      return { cls: 'accepted-fault', sub: f[0].where, failOpen: false };
    }
    if (stats.threw.length)
      return { cls: 'accepted-threw', sub: null, failOpen: false };
    return { cls: 'ok', sub: 'accepted-safe' };
  }
  if (unsafe) return { cls: 'ok', sub: 'rejected-unsafe' };
  const ref = refusalOf(verdict);
  // (a reader no combination reached — overridden, or behind a stage that
  // always throws or denies — wasn't exercised: no claim either way)
  if (!ref && stats.unreached?.length)
    return { cls: 'ok', sub: 'rejected-unreached' };
  if (ref) return { cls: `refused:${ref}`, sub: ref };
  return {
    cls: 'false-rejection',
    sub: sentenceTemplate(verdict.sentence) ?? `TS${verdict.codes[0]}`,
  };
}

export const isFinding = (k) =>
  k.cls === 'unsound' ||
  k.cls === 'accepted-fault' ||
  k.cls === 'accepted-threw' ||
  k.cls === 'false-rejection';

// The key two classifications must share for a shrink step to keep a
// case: the class, and what makes it one.
export function shrinkKey(k, verdict) {
  if (k.cls === 'unsound') return `unsound|${k.sub}|${k.failOpen}`;
  if (k.cls === 'false-rejection')
    return `fr|${(sentenceTemplate(verdict.sentence) ?? `TS${verdict.codes[0]}`).slice(0, 60)}`;
  return k.cls;
}
