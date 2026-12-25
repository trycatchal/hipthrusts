// Generates test/regression/stage-shape-matrix-*.test-d.ts: every way of
// writing a stage's type (a "shape": a plain function, a union, `F |
// undefined`, an optional property, a spread override, a class field, ...)
// crossed with every check the types make on a stage (a "defect", injected
// one at a time into an otherwise valid pipe: an extra required argument, a
// context parameter that can't be the context, a key nothing provides, ...),
// with a control row per shape that must compile. The whole matrix goes
// through toExpressHandler; a sample goes through every other entry point.
//
// usage:
//   node scripts/gen-stage-shape-matrix.mjs
//     writes the test files from the cases, EXPECT and KNOWN below, and the
//     record of the 1.x types' verdicts (MAIN_ACCEPTS). Type-checks nothing.
//   node scripts/gen-stage-shape-matrix.mjs --check-against <main-src> [--update]
//     type-checks every case (the full matrix, also the cases the test files
//     leave out) against <main-src>, the src directory of a checkout of the
//     1.x types with its own node_modules, and against this repo's src, and
//     reports:
//       1. a case 1.x rejects that these types accept and that KNOWN doesn't
//          list (a check lost);
//       2. a control that doesn't compile here;
//       3. a case whose verdict here isn't EXPECT's, or whose error doesn't
//          contain EXPECT's sentence;
//       4. every case that neither rejects (KNOWN gives the reason for each
//          one that is known);
//       5. where 1.x's verdicts differ from MAIN_ACCEPTS; with --update, the
//          record is rewritten from this run.
//     Exits 1 if it finds any of 1-3, or a new case for 4.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(self), '..');

// ---- the stage kinds ------------------------------------------------------
// args: the fragments of a valid pipe around X, the fragment under test. X
// comes after a definite stage of the same kind, so that a stage that may
// be undefined still leaves a complete handler, and a chained stage has one
// before it.
// ok: the control stage, as [parameters, return type].
// ctxAt: which parameter the lifecycle passes the context in.
const KINDS = {
  extractAmbient: {
    args: ['X', 'San', 'Pre', 'Fin', 'Exec', 'Red'],
    ok: ['raw: unknown', '{ tenant: string }'],
  },
  extractInputs: {
    args: ['X', 'San', 'Pre', 'Fin', 'Exec', 'Red'],
    ok: ['raw: unknown', '{ q: string }'],
  },
  sanitizeInputs: {
    args: ['San', 'X', 'Pre', 'Fin', 'Exec', 'Red'],
    ok: ['u: { id: string }', '{ id: string }'],
    chain: ['u: { nope: string }', '{ id: string }'],
  },
  preAuthorize: {
    args: ['San', 'Pre', 'X', 'Fin', 'Exec', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', 'boolean'],
    later: 'GivesPre',
    sync: true,
  },
  loadResources: {
    args: ['San', 'Pre', 'X', 'Fin', 'Exec', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', '{ doc: { n: number } }'],
    later: 'GivesLoad',
  },
  finalAuthorize: {
    args: ['San', 'Pre', 'Fin', 'X', 'Exec', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', 'boolean'],
    later: 'GivesFin',
  },
  etag: {
    args: ['San', 'Pre', 'Fin', 'X', 'Exec', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', 'string'],
    etag: true,
  },
  execute: {
    args: ['San', 'Pre', 'Fin', 'Exec', 'X', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', '{ ok: boolean }'],
  },
  redactResponse: {
    args: ['San', 'Pre', 'Fin', 'Exec', 'Red', 'X'],
    ctxAt: 1,
    ok: [
      'u: { ok: boolean }, c: { inputs: { id: string } }',
      '{ ok: boolean }',
    ],
    chain: ['u: { nope: string }', '{ ok: boolean }'],
  },
};
const KIND_NAMES = Object.keys(KINDS);
const hasCtx = (k) => KINDS[k].ctxAt !== undefined;
// the parameters before the context one (redactResponse's unsafe)
const before = (k) => (KINDS[k].ctxAt === 1 ? 'u: { ok: boolean }, ' : '');

// ---- the defects ----------------------------------------------------------
// fn: the stage function, as [parameters, return type]; value: the stage's
// value type, for a defect that isn't a function; only: the kinds it
// applies to; arrow: the inline arrow, where it differs from the type's.
const DEFECTS = {
  control: { fn: (k) => KINDS[k].ok },
  arity: {
    fn: (k) => [
      `${KINDS[k].ok[0].replace('c: { inputs: { id: string } }', 'c: unknown')}, extra: string`,
      KINDS[k].ok[1],
    ],
  },
  nonfn: { value: 'number' },
  'ctx-number': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: number`, KINDS[k].ok[1]],
  },
  'ctx-never': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: never`, KINDS[k].ok[1]],
  },
  'ctx-string': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: string`, KINDS[k].ok[1]],
  },
  'ctx-union': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: string | number`, KINDS[k].ok[1]],
  },
  // reads a key nothing provides
  dep: {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: { principal: User }`, KINDS[k].ok[1]],
  },
  // reads a key only a stage that runs after it provides
  'dep-later': {
    only: (k) => !!KINDS[k].later,
    fn: (k) => [`${before(k)}c: { principal: User }`, KINDS[k].ok[1]],
  },
  async: {
    only: (k) => !!KINDS[k].sync,
    fn: () => ['', 'Promise<boolean>'],
    arrow: () => 'async () => true',
  },
  // sometimes returns a Promise
  promise: {
    only: (k) => !!KINDS[k].sync,
    fn: () => ['', 'boolean | Promise<boolean>'],
  },
  // a chained stage whose input doesn't take the previous one's output
  chain: { only: (k) => !!KINDS[k].chain, fn: (k) => KINDS[k].chain },
  'etag-shape': { only: (k) => !!KINDS[k].etag, fn: () => ['', 'number'] },
  // stage values typed any / unknown / never (no function to wrap)
  'any-value': { value: 'any' },
  'unknown-value': { value: 'unknown' },
  'never-value': { value: 'never' },
};
const DEFECT_NAMES = Object.keys(DEFECTS);
const VALUE_DEFECTS = ['any-value', 'unknown-value', 'never-value'];

// ---- the shapes -----------------------------------------------------------
// Each turns the stage (function type T, or value type T) into a statement:
// c.pipe(frag) places fragment expression frag in the kind's pipe, under
// the entry point. null: the shape doesn't apply.
const fnType = ([p, r]) => `((${p}) => ${r})`;
const paramCount = (p) => (p ? p.split(/,(?![^{]*\})/).length : 0);
const SHAPES = {
  // a declared fragment whose stage is a plain function
  fn: (c) => c.pipe(`v<{ ${c.k}: ${c.T} }>()`),
  // an inline object with an arrow function
  arrow: (c) => c.pipe(`{ ${c.k}: ${c.arrow} }`),
  union: (c) => c.pipe(`v<{ ${c.k}: ${c.T} | ${fnType(KINDS[c.k].ok)} }>()`),
  'or-undef': (c) => c.pipe(`v<{ ${c.k}: ${c.T} | undefined }>()`),
  optional: (c) => c.pipe(`v<{ ${c.k}?: ${c.T} }>()`),
  partial: (c) => c.pipe(`v<Partial<{ ${c.k}: ${c.T} }>>()`),
  'cond-undef': (c) => c.pipe(`{ ${c.k}: flag ? v<${c.T}>() : undefined }`),
  'cond-alt': (c) =>
    c.pipe(`{ ${c.k}: flag ? v<${c.T}>() : v<${fnType(KINDS[c.k].ok)}>() }`),
  // two signatures, both with the defect (the second takes one more
  // optional argument than the first: the context, or an extra one)
  overload: (c) => {
    if (!c.fn) return null;
    const [p, r] = c.fn;
    const n = paramCount(p);
    const more = n <= (KINDS[c.k].ctxAt ?? -1) ? 'c?: {}' : 'more?: 1';
    return c.pipe(
      `v<{ ${c.k}: { (${p}): ${r}; (${p}${n ? ', ' : ''}${more}): ${r} } }>()`
    );
  },
  // a function type with a property
  intersection: (c) =>
    c.fn ? c.pipe(`v<{ ${c.k}: ${c.T} & { tag: 'x' } }>()`) : null,
  // a stage replaced or added on a complete pipe
  spread: (c) => c.over(`{ ...good, ${c.k}: v<${c.T}>() }`),
  assign: (c) => c.over(`Object.assign({}, good, { ${c.k}: v<${c.T}>() })`),
  // the pipe up to X, piped again with the rest
  repipe: (c) => c.pipe(`v<{ ${c.k}: ${c.T} }>()`, 'repipe'),
  // X alone in its own HTPipe
  nested: (c) => c.pipe(`HTPipe(v<{ ${c.k}: ${c.T} }>())`),
  // a stage that may be undefined, through a nested HTPipe
  'nested-optional': (c) => c.pipe(`HTPipe(v<{ ${c.k}?: ${c.T} }>())`),
  // a generic helper that returns the pipe, used with a concrete type
  generic: (c) => c.pipe(`v<{ ${c.k}: ${c.T} }>()`, 'generic'),
  'class-field': (c) =>
    c.pipe('new C()', '', `class C { ${c.k} = v<${c.T}>(); }`),
  'class-method': (c) =>
    c.fn
      ? c.pipe(
          'new C()',
          '',
          `class C { ${c.k}(${c.fn[0]}): ${c.fn[1]} { return v<${c.fn[1]}>(); } }`
        )
      : null,
};
const SHAPE_NAMES = Object.keys(SHAPES);
const VALUE_SHAPES = ['fn', 'arrow', 'spread'];

// ---- entry points ---------------------------------------------------------
// finishPipe: the pipe minus Exec and Red, finished by finishPipe with a
// trailing execute and redactResponse, then adapted. executeHipthrustable:
// with every stage defined (it fills in no defaults).
const ENTRIES = {
  express: (h) => `toExpressHandler(${h});`,
  hono: (h) => `toHonoHandler(${h});`,
  fastify: (h) => `toFastifyHandler(${h});`,
  next: (h) => `toNextHandler(${h});`,
  trpc: (h) => `toTrpcProcedure(${h});`,
  'express-factory': (h) => `mkExpress(${h});`,
  'hono-factory': (h) => `mkHono(${h});`,
  'fastify-factory': (h) => `mkFastify(${h});`,
  'next-factory': (h) => `mkNext(${h});`,
  withDefaultImplementations: (h) => `withDefaultImplementations(${h});`,
  executeHipthrustable: (h) => `void executeHipthrustable(${h}, {});`,
  finishPipe: (h) => `toExpressHandler(${h});`,
};
const ENTRY_NAMES = Object.keys(ENTRIES);
// the cases the other entry points get
const SAMPLE = {
  kinds: ['preAuthorize', 'loadResources', 'finalAuthorize', 'execute'],
  defects: ['control', 'arity', 'ctx-number', 'dep', 'async', 'nonfn'],
  shapes: ['fn', 'arrow', 'or-undef', 'optional', 'union', 'nested'],
};

// ---- the cases ------------------------------------------------------------
function build(kind, defect, shape, entry) {
  const K = KINDS[kind];
  const D = DEFECTS[defect];
  if (D.only && !D.only(kind)) return null;
  const finishing = entry === 'finishPipe';
  const core = entry === 'executeHipthrustable';
  if (finishing && ['execute', 'redactResponse', 'etag'].includes(kind))
    return null;
  const fn = D.fn ? D.fn(kind) : null;
  const T = fn ? fnType(fn) : D.value;
  const arrow = D.arrow
    ? D.arrow(kind)
    : fn
      ? `(${fn[0]}) => v<${fn[1]}>()`
      : `v<${D.value}>()`;
  const c = { k: kind, d: defect, T, fn, arrow };
  c.pipe = (x, how = '', decl = '') => {
    let a = K.args.map((n) => (n === 'X' ? x : n));
    if (defect === 'dep-later') a.splice(a.indexOf(x) + 1, 0, K.later);
    if (core) a = ['Full', ...a];
    let p;
    let helper = '';
    if (finishing) {
      const rest = a.filter((n) => n !== 'Exec' && n !== 'Red');
      p = `finishPipe(HTPipe(${rest.join(', ')}), { execute: () => ({ ok: true }), redactResponse: (u) => u })`;
    } else if (how === 'repipe') {
      const i = a.indexOf(x);
      p = `HTPipe(HTPipe(${a.slice(0, i + 1).join(', ')}), ${a.slice(i + 1).join(', ')})`;
    } else if (how === 'generic') {
      const ps = a.map((n) => (n === x ? 'frag' : n));
      helper = `function mk<T extends object>(frag: T) { return HTPipe(${ps.join(', ')}); } `;
      p = `mk(${x})`;
    } else {
      p = `HTPipe(${a.join(', ')})`;
    }
    return `${decl ? decl + ' ' : ''}${helper}${ENTRIES[entry](p)}`;
  };
  // replaces a stage of a complete pipe: nothing runs after it, and a
  // sanitizer replaced has none before it
  c.over = (h) =>
    finishing ||
    core ||
    defect === 'dep-later' ||
    (defect === 'chain' && kind === 'sanitizeInputs')
      ? null
      : ENTRIES[entry](h);
  const stmt = SHAPES[shape](c);
  if (stmt === null) return null;
  return {
    id: `${entry}/${kind}/${shape}/${defect}`,
    entry,
    kind,
    shape,
    defect,
    code: `{ ${stmt} }`,
  };
}

function allCases() {
  const out = [];
  for (const kind of KIND_NAMES)
    for (const defect of DEFECT_NAMES)
      for (const shape of VALUE_DEFECTS.includes(defect)
        ? VALUE_SHAPES
        : SHAPE_NAMES) {
        const c = build(kind, defect, shape, 'express');
        if (c) out.push(c);
      }
  for (const entry of ENTRY_NAMES.slice(1))
    for (const kind of SAMPLE.kinds)
      for (const defect of SAMPLE.defects)
        for (const shape of SAMPLE.shapes) {
          const c = build(kind, defect, shape, entry);
          if (c) out.push(c);
        }
  return out;
}

// ---- what these types report ----------------------------------------------
// The sentence (or the start of tsc's own error) each case gets here, or
// null for one that compiles.
const many = (k) => (k === 'redactResponse' ? 'two' : 'one');
const args = (k) => `argument${k === 'redactResponse' ? 's' : ''}`;
// (`flag ? f : g` is typed f | g only if neither is a subtype of the other;
// else it is typed as the supertype, the one that takes more arguments or
// a narrower context.)
const unionish = (shape) => shape === 'union' || shape === 'cond-alt';
const notFn = (k) =>
  `${k}'s type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage`;
const ctxSentence = (k, shape, never) =>
  unionish(shape)
    ? `a member of ${k}'s union type takes a context parameter ${never ? 'typed never' : 'not typed as an object'}, but the lifecycle always calls ${k} with the context object`
    : `${k}'s context parameter is ${never ? 'typed never' : 'not typed as an object'}, but the lifecycle always calls ${k} with the context object`;
const deps = (k) =>
  `${k} reads ctx.principal, but no stage that runs before ${k} provides it`;
const EXPECT = {
  control: () => null,
  arity: (k, shape) =>
    shape === 'union' || (shape === 'cond-alt' && hasCtx(k))
      ? `a member of ${k}'s union type requires more than ${many(k)} ${args(k)}, but the lifecycle calls ${k} with ${many(k)}`
      : `${k} requires more than ${many(k)} ${args(k)}, but the lifecycle calls it with ${many(k)}`,
  nonfn: (k) => notFn(k),
  'ctx-number': (k, shape) => ctxSentence(k, shape),
  'ctx-never': (k, shape) =>
    ctxSentence(k, shape === 'cond-alt' ? 'fn' : shape, true),
  'ctx-string': (k, shape) => ctxSentence(k, shape),
  'ctx-union': (k, shape) => ctxSentence(k, shape),
  dep: (k) => deps(k),
  'dep-later': (k) => deps(k),
  async: () =>
    'preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize',
  promise: () =>
    'preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize',
  chain: (k, shape) =>
    k === 'sanitizeInputs'
      ? 'sanitizeInputs reads unsafeInputs.nope, but the sanitizeInputs before it returns no such key'
      : shape === 'spread' || shape === 'assign'
        ? 'redactResponse reads unsafe.nope, but the execute result has no such key'
        : 'redactResponse reads unsafe.nope, but the redactResponse before it returns no such key',
  'etag-shape': () =>
    'etag returns number, but an etag stage must return a string, a { value, weak } object, null or undefined',
  // An execute typed any returns unknown, which the redactor's input
  // doesn't take (as before this change; 1.x accepts it).
  'any-value': (k, shape) =>
    k === 'execute' && shape !== 'spread'
      ? 'redactResponse takes unsafe as an object, but execute returns unknown'
      : null,
  'unknown-value': (k) => notFn(k),
  'never-value': (k) => `${k} is typed never, so it is not a stage function`,
};
const expected = (c) =>
  KNOWN.some((g) => g.ids.includes(c.id))
    ? null
    : EXPECT[c.defect](c.kind, c.shape);

// ---- settled and known gaps -----------------------------------------------
// Cases that compile here although the stage has the defect: each group is
// a settled decision or a known gap, with the reason. A case here that 1.x
// rejects is allowed only because it is listed.
const KNOWN = [
  {
    reason:
      "Object.assign types the stage as an intersection of the pipe's stage and the new one, which tsc treats as an overload set; the checks see the pipe's signature, which takes the context (settled: round 5's 🟣2, docs/composition.md)",
    ids: Object.entries({
      sanitizeInputs: 'arity nonfn',
      preAuthorize:
        'arity nonfn ctx-number ctx-never ctx-string ctx-union dep promise',
      finalAuthorize: 'arity nonfn',
      execute: 'arity nonfn',
      redactResponse:
        'arity nonfn ctx-number ctx-never ctx-string ctx-union dep',
    }).flatMap(([k, ds]) =>
      ds.split(' ').map((d) => `express/${k}/assign/${d}`)
    ),
  },
  {
    // (1.x rejects these only by accident: its piped type drops a
    // preAuthorize or finalAuthorize typed any and then reports the stage
    // missing; it has no etag in an HTPipe fragment at all; and it reads an
    // execute typed any as returning nothing the redactor reads.)
    reason:
      'a stage value typed any is accepted, as any is at an inference boundary (as in round 5); only a whole fragment typed any is rejected',
    ids: [
      'express/preAuthorize/fn/any-value',
      'express/preAuthorize/arrow/any-value',
      'express/finalAuthorize/fn/any-value',
      'express/finalAuthorize/arrow/any-value',
      'express/etag/fn/any-value',
      'express/etag/arrow/any-value',
      'express/execute/spread/any-value',
    ],
  },
];

// ---- the record of 1.x's verdicts -----------------------------------------
// The cases 1.x's types ACCEPT, from the last --check-against run, as
// "entry/kind: shape/defect ...". Every other case they reject.
// BEGIN MAIN_ACCEPTS
// prettier-ignore
const MAIN_ACCEPTS = {
  'express/extractAmbient':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control generic/control class-field/control class-method/control generic/arity generic/nonfn fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value',
  'express/extractInputs':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control generic/control class-field/control class-method/control generic/arity generic/nonfn fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value',
  'express/sanitizeInputs':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control repipe/control generic/control class-field/control class-method/control assign/arity generic/arity assign/nonfn generic/nonfn fn/chain arrow/chain union/chain or-undef/chain optional/chain partial/chain cond-undef/chain cond-alt/chain overload/chain intersection/chain generic/chain class-field/chain class-method/chain fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value',
  'express/preAuthorize':
    'or-undef/control optional/control partial/control cond-undef/control spread/control assign/control assign/arity generic/arity assign/nonfn generic/nonfn or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number spread/ctx-number assign/ctx-number assign/ctx-never generic/ctx-never or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string spread/ctx-string assign/ctx-string or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union spread/ctx-union assign/ctx-union or-undef/dep optional/dep partial/dep cond-undef/dep spread/dep assign/dep repipe/dep-later or-undef/async optional/async partial/async cond-undef/async or-undef/promise optional/promise partial/promise cond-undef/promise spread/any-value spread/never-value',
  'express/loadResources':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control repipe/control generic/control class-field/control class-method/control generic/arity generic/nonfn union/ctx-number or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number cond-alt/ctx-number generic/ctx-never union/ctx-string or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string cond-alt/ctx-string union/ctx-union or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union cond-alt/ctx-union union/dep or-undef/dep optional/dep partial/dep cond-undef/dep cond-alt/dep union/dep-later or-undef/dep-later optional/dep-later partial/dep-later cond-undef/dep-later cond-alt/dep-later fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value',
  'express/finalAuthorize':
    'or-undef/control optional/control partial/control cond-undef/control spread/control assign/control assign/arity generic/arity assign/nonfn generic/nonfn or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number assign/ctx-never generic/ctx-never or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union or-undef/dep optional/dep partial/dep cond-undef/dep repipe/dep-later spread/any-value spread/never-value',
  'express/etag':
    'spread/control assign/control generic/control spread/arity assign/arity generic/arity spread/nonfn assign/nonfn generic/nonfn spread/ctx-number assign/ctx-number generic/ctx-number spread/ctx-never assign/ctx-never generic/ctx-never spread/ctx-string assign/ctx-string generic/ctx-string spread/ctx-union assign/ctx-union generic/ctx-union spread/dep assign/dep generic/dep spread/etag-shape assign/etag-shape generic/etag-shape spread/any-value spread/unknown-value spread/never-value',
  'express/execute':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control repipe/control generic/control class-field/control class-method/control assign/arity generic/arity assign/nonfn generic/nonfn fn/ctx-number arrow/ctx-number union/ctx-number or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number cond-alt/ctx-number overload/ctx-number intersection/ctx-number repipe/ctx-number generic/ctx-number class-field/ctx-number class-method/ctx-number assign/ctx-never generic/ctx-never fn/ctx-string arrow/ctx-string union/ctx-string or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string cond-alt/ctx-string overload/ctx-string intersection/ctx-string repipe/ctx-string generic/ctx-string class-field/ctx-string class-method/ctx-string fn/ctx-union arrow/ctx-union union/ctx-union or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union cond-alt/ctx-union overload/ctx-union intersection/ctx-union repipe/ctx-union generic/ctx-union class-field/ctx-union class-method/ctx-union fn/dep arrow/dep union/dep or-undef/dep optional/dep partial/dep cond-undef/dep cond-alt/dep overload/dep intersection/dep repipe/dep generic/dep class-field/dep class-method/dep fn/any-value arrow/any-value',
  'express/redactResponse':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control generic/control class-field/control class-method/control assign/arity generic/arity assign/nonfn generic/nonfn fn/ctx-number arrow/ctx-number union/ctx-number or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number cond-alt/ctx-number overload/ctx-number intersection/ctx-number generic/ctx-number class-field/ctx-number class-method/ctx-number assign/ctx-never generic/ctx-never fn/ctx-string arrow/ctx-string union/ctx-string or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string cond-alt/ctx-string overload/ctx-string intersection/ctx-string generic/ctx-string class-field/ctx-string class-method/ctx-string fn/ctx-union arrow/ctx-union union/ctx-union or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union cond-alt/ctx-union overload/ctx-union intersection/ctx-union generic/ctx-union class-field/ctx-union class-method/ctx-union fn/dep arrow/dep union/dep or-undef/dep optional/dep partial/dep cond-undef/dep cond-alt/dep overload/dep intersection/dep generic/dep class-field/dep class-method/dep fn/chain arrow/chain union/chain or-undef/chain optional/chain partial/chain cond-undef/chain cond-alt/chain overload/chain intersection/chain generic/chain class-field/chain class-method/chain fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value',
  'hono/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'hono/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'hono/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'hono/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'fastify/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'fastify/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'fastify/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'fastify/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'next/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'next/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'next/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'next/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'trpc/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'trpc/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'trpc/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'trpc/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'express-factory/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'express-factory/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'express-factory/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'express-factory/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'hono-factory/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'hono-factory/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'hono-factory/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'hono-factory/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'fastify-factory/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'fastify-factory/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'fastify-factory/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'fastify-factory/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'next-factory/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'next-factory/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'next-factory/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'next-factory/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'withDefaultImplementations/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'withDefaultImplementations/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number union/ctx-number or-undef/dep optional/dep union/dep',
  'withDefaultImplementations/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'withDefaultImplementations/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'executeHipthrustable/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'executeHipthrustable/loadResources':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'executeHipthrustable/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'executeHipthrustable/execute':
    'fn/control arrow/control or-undef/control optional/control union/control fn/ctx-number arrow/ctx-number or-undef/ctx-number optional/ctx-number union/ctx-number fn/dep arrow/dep or-undef/dep optional/dep union/dep',
  'finishPipe/preAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep or-undef/async optional/async',
  'finishPipe/loadResources':
    'fn/control arrow/control or-undef/control optional/control union/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
  'finishPipe/finalAuthorize':
    'or-undef/control optional/control or-undef/ctx-number optional/ctx-number or-undef/dep optional/dep',
};
// END MAIN_ACCEPTS
const mainAccepts = (id) => {
  const [e, k, sh, d] = id.split('/');
  return (MAIN_ACCEPTS[`${e}/${k}`] ?? '').split(' ').includes(`${sh}/${d}`);
};

// ---- the committed test files ---------------------------------------------
// The whole matrix takes tsc about 50 s, so the test files hold a sample:
// at toExpressHandler, every control (each shape for each kind), each shape
// that may be undefined with an arity and a dependency defect for each
// kind, and every other shape x defect pair for one kind (rotating through
// the kinds it applies to); at the other entry points, every twelfth case.
const MAYBE_SHAPES = [
  'or-undef',
  'optional',
  'partial',
  'cond-undef',
  'nested-optional',
];
function inTest(c, i) {
  if (c.entry !== 'express')
    return i % 12 === ENTRY_NAMES.indexOf(c.entry) % 12;
  if (c.defect === 'control') return true;
  if (MAYBE_SHAPES.includes(c.shape) && ['arity', 'dep'].includes(c.defect))
    return true;
  const kinds = KIND_NAMES.filter((k) =>
    build(k, c.defect, c.shape, 'express')
  );
  const at = SHAPE_NAMES.indexOf(c.shape) + DEFECT_NAMES.indexOf(c.defect);
  return kinds[at % kinds.length] === c.kind;
}
const FILES = [
  [
    '1',
    'extractAmbient, extractInputs, sanitizeInputs and preAuthorize',
    (c) =>
      c.entry === 'express' &&
      [
        'extractAmbient',
        'extractInputs',
        'sanitizeInputs',
        'preAuthorize',
      ].includes(c.kind),
  ],
  [
    '2',
    'loadResources, finalAuthorize and etag',
    (c) =>
      c.entry === 'express' &&
      ['loadResources', 'finalAuthorize', 'etag'].includes(c.kind),
  ],
  [
    '3',
    'execute and redactResponse',
    (c) =>
      c.entry === 'express' && ['execute', 'redactResponse'].includes(c.kind),
  ],
  ['4', 'the other entry points', (c) => c.entry !== 'express'],
];

const IMPORTS = (rel) => `import { HTPipe, finishPipe } from '${rel}';
import {
  toExpressHandler,
  makeExpressHandlerFactory,
} from '${rel}/express';
import { toHonoHandler, makeHonoHandlerFactory } from '${rel}/hono';
import { toFastifyHandler, makeFastifyHandlerFactory } from '${rel}/fastify';
import { toNextHandler, makeNextHandlerFactory } from '${rel}/next';
import { toTrpcProcedure } from '${rel}/trpc';
import {
  executeHipthrustable,
  withDefaultImplementations,
} from '${rel}/core';
`;
const PREAMBLE = `
// A value of type T.
declare function v<T>(): T;
declare const flag: boolean;
type User = { id: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => u };
// provide ctx.principal, but run after the stage that reads it
const GivesPre = { preAuthorize: () => ({ principal: v<User>() }) };
const GivesLoad = { loadResources: () => ({ principal: v<User>() }) };
const GivesFin = { finalAuthorize: () => ({ principal: v<User>() }) };
// the stages executeHipthrustable needs defined
const Full = {
  extractAmbient: () => ({}),
  extractInputs: () => ({}),
  loadResources: () => ({}),
};
const good = HTPipe(San, Pre, Fin, Exec, Red);
const mkExpress = makeExpressHandlerFactory({});
const mkHono = makeHonoHandlerFactory({});
const mkFastify = makeFastifyHandlerFactory({});
const mkNext = makeNextHandlerFactory({});
`;

function testFile(n, what, cases) {
  const rel = '../../src/index.js';
  const imports = IMPORTS('../../src')
    .replace(`'../../src'`, `'${rel}'`)
    .replace(/'\.\.\/\.\.\/src\/(\w+)'/g, `'../../src/$1.js'`);
  let out = `// GENERATED by scripts/gen-stage-shape-matrix.mjs: edit the generator,
// not this file (node scripts/gen-stage-shape-matrix.mjs).
// The stage-shape x check matrix, part ${n}: ${what}.
// Each case is one way of writing a stage's type (entry/kind/shape/defect)
// with one defect in an otherwise valid pipe, or a control (no defect).
// Each @ts-expect-error records the error these types report on the
// next line; a \`main:\` note says what the 1.x types reported there
// (recorded by --check-against); \`known:\` marks a case that compiles
// here although it has the defect (the generator's KNOWN says why).

import { describe, expectTypeOf, it } from 'vitest';
${imports}${PREAMBLE}`;
  for (const c of cases) {
    const msg = expected(c);
    const known = KNOWN.find((g) => g.ids.includes(c.id));
    out += `\n// ${c.id}\n`;
    if (c.defect !== 'control')
      out += `// main: ${mainAccepts(c.id) ? 'compiles' : 'an error too'}\n`;
    if (known) out += `// known: ${known.reason.split(' (')[0]}\n`;
    out += '// prettier-ignore\n';
    if (msg !== null) out += `// @ts-expect-error - ${msg}\n`;
    out += `${c.code}\n`;
  }
  out += `
describe('stage-shape-matrix-${n}', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
`;
  return out;
}

async function writeTests() {
  // (formatted as the repo formats tests; the cases are prettier-ignore'd,
  // so each stays on the line after its @ts-expect-error)
  const prettier = await import('prettier');
  const cases = allCases();
  const perEntry = {};
  const picked = cases.filter((c) => {
    const i = (perEntry[c.entry] = (perEntry[c.entry] ?? -1) + 1);
    return inTest(c, i);
  });
  for (const [n, what, pick] of FILES) {
    const file = path.join(
      root,
      `test/regression/stage-shape-matrix-${n}.test-d.ts`
    );
    const options = (await prettier.resolveConfig(file)) ?? {};
    const text = await prettier.format(testFile(n, what, picked.filter(pick)), {
      ...options,
      filepath: file,
    });
    fs.writeFileSync(file, text);
  }
  console.log(
    `${picked.length} of ${cases.length} cases written to test/regression/stage-shape-matrix-{${FILES.map((f) => f[0]).join(',')}}.test-d.ts`
  );
}

// ---- --check-against --------------------------------------------------------
function typeCheck(dir, name, srcDir, cases) {
  const lines = (IMPORTS('hipthrusts') + PREAMBLE).split('\n');
  const first = lines.length; // 1-based line of the first case
  const file = path.join(dir, `cases-${name}.ts`);
  fs.writeFileSync(
    file,
    lines.join('\n') + cases.map((c) => c.code).join('\n') + '\n'
  );
  const cfg = path.join(dir, `tsconfig-${path.basename(file, '.ts')}.json`);
  fs.writeFileSync(
    cfg,
    JSON.stringify({
      extends: path.join(root, 'tsconfig.base.json'),
      compilerOptions: {
        module: 'esnext',
        moduleResolution: 'bundler',
        noEmit: true,
        types: ['node'],
        typeRoots: [path.join(root, 'node_modules/@types')],
        paths: {
          hipthrusts: [path.join(srcDir, 'index.ts')],
          'hipthrusts/*': [path.join(srcDir, '*.ts')],
        },
      },
      files: [file],
    })
  );
  let out;
  try {
    out = execFileSync(
      process.execPath,
      [
        path.join(root, 'node_modules/typescript/bin/tsc'),
        '--pretty',
        'false',
        '--noErrorTruncation',
        '-p',
        cfg,
      ],
      { encoding: 'utf8', maxBuffer: 1 << 30 }
    );
  } catch (e) {
    out = e.stdout;
  }
  const errs = {};
  let cur = null;
  for (const l of out.split('\n')) {
    const m = /\((\d+),\d+\): error (TS\d+): (.*)$/.exec(l);
    if (m && l.includes(`${path.basename(file)}(`)) {
      cur = { code: m[2], text: m[3] };
      (errs[+m[1]] ||= []).push(cur);
    } else if (cur && l.startsWith(' ')) cur.text += '\n' + l;
    else if (l.trim()) {
      cur = null;
      if (!l.startsWith(' ')) throw new Error(`unexpected tsc output: ${l}`);
    }
  }
  const res = {};
  cases.forEach((c, i) => {
    const e = errs[first + i] ?? [];
    delete errs[first + i];
    res[c.id] = {
      rejected: e.length > 0,
      text: e.map((x) => `${x.code} ${x.text}`).join('\n'),
    };
  });
  const stray = Object.keys(errs);
  if (stray.length)
    throw new Error(
      `errors outside the cases (${srcDir}), line ${stray[0]}: ${errs[stray[0]][0].text}`
    );
  return res;
}

function check(mainSrc, update) {
  const cases = allCases();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-shape-matrix-'));
  console.log(
    `${cases.length} cases; type-checking against ${mainSrc} and ${path.join(root, 'src')} (${dir})`
  );
  const mn = typeCheck(dir, 'main', path.resolve(mainSrc), cases);
  const br = typeCheck(dir, 'here', path.join(root, 'src'), cases);
  const lost = [];
  const ctrl = [];
  const wrong = [];
  const neither = [];
  const record = {};
  for (const c of cases) {
    const m = mn[c.id].rejected;
    const b = br[c.id].rejected;
    const known = KNOWN.find((g) => g.ids.includes(c.id));
    if (!m) {
      const key = `${c.entry}/${c.kind}`;
      record[key] =
        `${record[key] ? record[key] + ' ' : ''}${c.shape}/${c.defect}`;
    }
    const want = expected(c);
    if (c.defect === 'control') {
      if (b) ctrl.push(`${c.id}: ${br[c.id].text.split('\n')[0]}`);
      continue;
    }
    if (m && !b && !known) lost.push(c.id);
    if (!m && !b && c.defect !== 'any-value')
      neither.push(`${c.id}${known ? '' : ' (NEW)'}`);
    if (want === null ? b : !b || !br[c.id].text.includes(want))
      wrong.push(
        `${c.id}: expected ${want === null ? 'no error' : JSON.stringify(want)}, got ${b ? JSON.stringify(br[c.id].text.slice(0, 400)) : 'no error'}`
      );
  }
  const show = (title, l) => {
    console.log(`\n${title}: ${l.length}`);
    for (const x of l) console.log(`  ${x}`);
  };
  show('1. rejected by 1.x, accepted here, not in KNOWN', lost);
  show('2. controls that do not compile here', ctrl);
  show('3. not what EXPECT says', wrong);
  show('4. rejected by neither', neither);
  const drift = cases.filter((c) => mainAccepts(c.id) !== !mn[c.id].rejected);
  show(
    '5. 1.x verdicts that differ from MAIN_ACCEPTS',
    drift.map(
      (c) => `${c.id}: 1.x ${mn[c.id].rejected ? 'rejects' : 'accepts'}`
    )
  );
  const counts = {
    cases: cases.length,
    controls: cases.filter((c) => c.defect === 'control').length,
    rejectedBy1x: cases.filter((c) => mn[c.id].rejected).length,
    rejectedHere: cases.filter((c) => br[c.id].rejected).length,
  };
  console.log(`\n${JSON.stringify(counts)}`);
  if (update) {
    const text = fs.readFileSync(self, 'utf8');
    const body = Object.entries(record)
      .map(([k, v]) => `  '${k}':\n    '${v}',`)
      .join('\n');
    const next = text.replace(
      /(\/\/ BEGIN MAIN_ACCEPTS\n)[\s\S]*(\/\/ END MAIN_ACCEPTS)/,
      `$1// prettier-ignore\nconst MAIN_ACCEPTS = {\n${body}\n};\n$2`
    );
    fs.writeFileSync(self, next);
    console.log('MAIN_ACCEPTS rewritten');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  const bad =
    lost.length +
    ctrl.length +
    wrong.length +
    neither.filter((x) => x.endsWith('(NEW)')).length;
  process.exitCode = bad ? 1 : 0;
}

const argv = process.argv.slice(2);
const at = argv.indexOf('--check-against');
if (at >= 0) {
  if (!argv[at + 1]) {
    console.error(
      'usage: node scripts/gen-stage-shape-matrix.mjs --check-against <main-src> [--update]'
    );
    process.exit(2);
  }
  check(argv[at + 1], argv.includes('--update'));
} else {
  await writeTests();
}
