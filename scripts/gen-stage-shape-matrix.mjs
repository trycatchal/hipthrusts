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
//   node scripts/gen-stage-shape-matrix.mjs --check-against <main-src> [--update] [--only <regex>]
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
//     Exits 1 if it finds any of 1-3, or a new case for 4. --only checks
//     only the cases whose id (entry/kind/shape/defect) matches.
//     --trailing HTPipe writes the trailing entry's cases (the stage under
//     test in the handler that finishes a pipe) as HTPipe(front, handler)
//     instead of finishPipe(front, handler), and checks them against what
//     HTPipe reports (not with --update: MAIN_ACCEPTS records finishPipe);
//     --trailing HTPipeWithInfer, as HTPipeWithInfer(front, handler);
//     --trailing stagesAfter, as HTPipe(front, stagesAfter(front, handler)).
//     The four give every case the same verdict and the same sentences; the
//     errors differ only in where and how often they are reported:
//     finishPipe also reports a problem with what a stage returns (a
//     Promise from a sync stage, a Defer) at the handler's own stage;
//     stagesAfter reports a problem of the stages at its
//     own argument and again at HTPipe's (the same sentence).
//   node scripts/gen-stage-shape-matrix.mjs --list [--only <regex>]
//     prints each case's id and code.
//   node scripts/gen-stage-shape-matrix.mjs --verify
//     checks that the test files are what the first form writes, and
//     type-checks their cases against this repo's src: exits 1 if a case's
//     error doesn't contain EXPECT's sentence, or a control (or a KNOWN
//     case) has an error. Needs no 1.x checkout; CI runs it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(self), '..');
const argv = process.argv.slice(2);
// The call the trailing entry finishes a pipe with: finishPipe(front,
// handler), HTPipe(front, handler), HTPipeWithInfer(front, handler) or
// HTPipe(front, stagesAfter(front, handler)).
const TRAIL = argv.includes('--trailing')
  ? argv[argv.indexOf('--trailing') + 1]
  : 'finishPipe';
if (
  !['finishPipe', 'HTPipe', 'HTPipeWithInfer', 'stagesAfter'].includes(TRAIL)
) {
  console.error(
    '--trailing takes finishPipe, HTPipe, HTPipeWithInfer or stagesAfter'
  );
  process.exit(2);
}

// ---- the stage kinds ------------------------------------------------------
// args: the fragments of a valid pipe around X, the fragment under test. X
// comes after a definite stage of the same kind (same: that fragment), so
// that a stage that may be undefined still leaves a complete handler, and a
// chained stage has one before it. (The lone-* shapes leave `same` out.)
// ok: the control stage, as [parameters, return type].
// ctxAt: which parameter the lifecycle passes the context in.
// chain: a chained stage whose input doesn't take the earlier one's output.
// out: a stage whose output a later stage (reader, placed after X) reads as
// another type. shadow: the later stage that reads ctx.principal after X
// returns it as a string, where an earlier stage of X's kind provided it as
// a User. earlier: a stage of an earlier kind that provides ctx.principal as
// a User (which X's contribution replaces at run time). part: the later
// stage that reads ctx.part as always set, where X's result has it in only
// some members (samePart: such a stage of X's own kind; extPart: for an
// extractor, the stage that reads the key from its output). union: the
// preamble's readers of X's output typed as a union (ReadsU<union>, as
// the union; ReadsU<union>Opt, a key one member has as optional;
// ReadsU<union>Part, that key as always set). pattern: the stage that reads
// an optional key of a result typed with a template-literal pattern index
// signature.
const KINDS = {
  extractAmbient: {
    args: ['Amb', 'X', 'San', 'Pre', 'Fin', 'Exec', 'Red'],
    same: 'Amb',
    ok: ['raw: unknown', '{ tenant: string }'],
    chain: ['raw: { tenant: number }', '{ tenant: string }'],
    out: { fn: ['raw: unknown', '{ tenant: number }'], reader: 'ReadsAmb' },
    extPart: ['ReadsPartAmb', 'ReadsPartAmbOpt'],
    union: 'Amb',
  },
  extractInputs: {
    args: ['Inp', 'X', 'San', 'Pre', 'Fin', 'Exec', 'Red'],
    same: 'Inp',
    ok: ['raw: unknown', '{ q: string }'],
    chain: ['raw: { q: number }', '{ q: string }'],
    extPart: ['ReadsPartInp', 'ReadsPartInpOpt'],
    union: 'Inp',
  },
  sanitizeInputs: {
    args: ['San', 'X', 'Pre', 'Fin', 'Exec', 'Red'],
    same: 'San',
    ok: ['u: { id: string }', '{ id: string }'],
    chain: ['u: { nope: string }', '{ id: string }'],
    out: { fn: ['u: { id: string }', '{ id: number }'], reader: 'ReadsId' },
    union: 'In',
  },
  preAuthorize: {
    args: ['San', 'Pre', 'X', 'Fin', 'Exec', 'Red'],
    same: 'Pre',
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', 'boolean'],
    later: 'GivesPre',
    shadow: 'ReadsPrinFin',
    part: 'ReadsPartFin',
    samePart: ['ReadsPartPre', 'ReadsPartPreOpt'],
    sync: true,
    union: 'Fin',
    pattern: 'ReadsPatFin',
  },
  loadResources: {
    args: ['San', 'Pre', 'X', 'Fin', 'Exec', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', '{ doc: { n: number } }'],
    later: 'GivesLoad',
    shadow: 'ReadsPrinFin',
    part: 'ReadsPartEtag',
    samePart: ['ReadsPartLoad', 'ReadsPartLoadOpt'],
    earlier: 'GivesPre',
    union: 'Fin',
    pattern: 'ReadsPatFin',
  },
  finalAuthorize: {
    args: ['San', 'Pre', 'Fin', 'X', 'Exec', 'Red'],
    same: 'Fin',
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', 'boolean'],
    later: 'GivesFin',
    shadow: 'ReadsPrinExec',
    part: 'ReadsPartRed',
    samePart: ['ReadsPartFin', 'ReadsPartFinOpt'],
    earlier: 'GivesLoad',
    union: 'Exec',
    pattern: 'ReadsPatExec',
  },
  etag: {
    args: ['San', 'Pre', 'Fin', 'X', 'Exec', 'Red'],
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', 'string'],
    etag: true,
  },
  execute: {
    args: ['San', 'Pre', 'Fin', 'Exec', 'X', 'Red'],
    same: 'Exec',
    ctxAt: 0,
    ok: ['c: { inputs: { id: string } }', '{ ok: boolean }'],
    out: { fn: ['c: { inputs: { id: string } }', '{ ok: string }'] },
    union: 'Red',
  },
  redactResponse: {
    args: ['San', 'Pre', 'Fin', 'Exec', 'Red', 'X'],
    same: 'Red',
    ctxAt: 1,
    ok: [
      'u: { ok: boolean }, c: { inputs: { id: string } }',
      '{ ok: boolean }',
    ],
    chain: ['u: { nope: string }', '{ ok: boolean }'],
    out: { fn: ['u: { ok: boolean }', '{ ok: string }'], reader: 'Red' },
    union: 'Red',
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
  // an output a later stage reads as another type
  'out-type': { only: (k) => !!KINDS[k].out, fn: (k) => KINDS[k].out.fn },
  // a contribution that shadows an earlier one of the same kind with
  // another type, which a later stage reads
  shadow: {
    only: (k) => !!KINDS[k].shadow,
    fn: (k) => [
      `${before(k)}c: { inputs: { id: string } }`,
      '{ principal: string }',
    ],
  },
  // a contribution with a key the lifecycle reserves
  defer: {
    only: (k) => !!KINDS[k].shadow,
    fn: (k) => [
      `${before(k)}c: { inputs: { id: string } }`,
      '{ defer: string }',
    ],
  },
  'etag-shape': { only: (k) => !!KINDS[k].etag, fn: () => ['', 'number'] },
  // a context parameter that is optional, `| undefined` or a union, around
  // a key nothing provides (a known gap: see KNOWN)
  'dep-opt': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c?: { principal: User }`, KINDS[k].ok[1]],
  },
  'dep-undef': {
    only: hasCtx,
    fn: (k) => [
      `${before(k)}c: { principal: User } | undefined`,
      KINDS[k].ok[1],
    ],
  },
  'dep-union': {
    only: hasCtx,
    fn: (k) => [
      `${before(k)}c: { principal: User } | { inputs: { id: string } }`,
      KINDS[k].ok[1],
    ],
  },
  // stage values typed any / unknown / never (no function to wrap)
  'any-value': { value: 'any' },
  'unknown-value': { value: 'unknown' },
  'never-value': { value: 'never' },
  // reads an optional key nothing provides (at runtime it is always
  // undefined, which the stage's type allows, so an authorizer that reads
  // it as "not banned" passes everyone)
  'dep-optkey': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: { principal?: User }`, KINDS[k].ok[1]],
  },
  // the same one level down, under ctx.inputs (an object the lifecycle
  // builds from the sanitizers' outputs): an optional key nothing provides,
  // next to a key that is provided, and alone (a weak type)
  'dep-optkey-nested': {
    only: hasCtx,
    fn: (k) => [
      `${before(k)}c: { inputs: { id: string; principal?: User } }`,
      KINDS[k].ok[1],
    ],
  },
  'dep-optkey-nested-weak': {
    only: hasCtx,
    fn: (k) => [
      `${before(k)}c: { inputs: { principal?: User } }`,
      KINDS[k].ok[1],
    ],
  },
  // a contribution that replaces a key a stage of an earlier kind provides,
  // with another type, which a later stage reads (at run time the later
  // kind's value wins)
  'shadow-kind': {
    only: (k) => !!KINDS[k].earlier,
    fn: (k) => [
      `${before(k)}c: { inputs: { id: string } }`,
      '{ principal: string }',
    ],
  },
  // a contribution that only some of X's results have (a conditional
  // load; a loader's falsy result, which the lifecycle reads as {}; one
  // function of a union returning {}), which a later stage reads as always
  // set (an authorizer's nullish result denies, so only a loader's counts)
  'dep-part': {
    only: (k) => !!KINDS[k].part,
    fn: (k) => [
      `${before(k)}c: { inputs: { id: string } }`,
      '{ part: boolean } | {}',
    ],
  },
  'dep-part-undef': {
    only: (k) => k === 'loadResources',
    fn: () => [
      'c: { inputs: { id: string } }',
      '{ part: boolean } | undefined',
    ],
  },
  'dep-part-null': {
    only: (k) => k === 'loadResources',
    fn: () => ['c: { inputs: { id: string } }', '{ part: boolean } | null'],
  },
  // X built by a *To helper given a store key typed as a union ('part' |
  // 'other'): it stores under one of them, so its result has ctx.part in
  // only some members
  'dep-part-key': {
    only: (k) => !!KINDS[k].part,
    fn: (k) => [
      'c: { inputs: { id: string } }',
      `ReturnType<(typeof ${KEYED[k]})['${k}']>`,
    ],
  },
  'dep-part-fn': {
    only: (k) => !!KINDS[k].part,
    value:
      '((c: { inputs: { id: string } }) => { part: boolean }) | (() => {})',
  },
  // a result guarded by a falsy primitive (`id && { part }`, typed
  // `'' | { part }`; a number's `0`, a bigint's `0n`): an authorizer's
  // falsy primitive denies, so whenever a later stage runs it has the key
  // (valid: these compile); a loader's is read as {}, so it may lack it
  'dep-part-str': {
    only: (k) => !!KINDS[k].part,
    valid: (k) => k !== 'loadResources',
    fn: () => ['c: { inputs: { id: string } }', "'' | { part: boolean }"],
    arrow: () =>
      '(c: { inputs: { id: string } }) => c.inputs.id && { part: true }',
  },
  'dep-part-num': {
    only: (k) => !!KINDS[k].part,
    valid: (k) => k !== 'loadResources',
    fn: () => ['c: { inputs: { id: string } }', '0 | { part: boolean }'],
    arrow: () =>
      '(c: { inputs: { id: string } }) => c.inputs.id.length && { part: true }',
  },
  'dep-part-big': {
    only: (k) => !!KINDS[k].part,
    valid: (k) => k !== 'loadResources',
    fn: () => ['c: { inputs: { id: string } }', '0n | { part: boolean }'],
    arrow: () =>
      '(c: { inputs: { id: string } }) => BigInt(c.inputs.id.length) && { part: true }',
  },
  // `{ part } | true`: an authorizer's true passes and provides nothing; a
  // loader's true adds no key either
  'dep-part-true': {
    only: (k) => !!KINDS[k].part,
    fn: () => ['c: { inputs: { id: string } }', '{ part: boolean } | true'],
    arrow: () =>
      '(c: { inputs: { id: string } }) => (c.inputs.id ? { part: true } : true)',
  },
  // a context parameter typed with an index signature whose values can't
  // be undefined (it reads any key as set; one nothing provides is
  // undefined at run time): refused
  'dep-index': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: Record<string, boolean>`, KINDS[k].ok[1]],
  },
  // the same with unknown values: it requires nothing, so a key nothing
  // provides reads as undefined (a deny check written `!c.blocked` passes):
  // refused too (only an index signature with any values opts out)
  'dep-index-unknown': {
    only: hasCtx,
    fn: (k) => [`${before(k)}c: Record<string, unknown>`, KINDS[k].ok[1]],
    // (a refusal: the stage reads no key, so it was a valid control until
    // b9df2b4 refused every index-signature context but an any-valued one;
    // what it reports if that refusal is lifted, see REFUSALS)
    revive: () => null,
  },
  // a result of a stage of X's own kind that has ctx.part in only some of
  // its members (`{ part } | true`), read by the next stage of that kind as
  // always set (-opt: as optional, which compiles)
  'dep-same-part': {
    only: (k) => !!KINDS[k].samePart,
    fn: () => ['c: { inputs: { id: string } }', '{ part: boolean } | true'],
    arrow: () =>
      '(c: { inputs: { id: string } }) => (c.inputs.id ? { part: true } : true)',
  },
  'dep-same-part-opt': {
    only: (k) => !!KINDS[k].samePart,
    valid: () => true,
    fn: () => ['c: { inputs: { id: string } }', '{ part: boolean } | true'],
    arrow: () =>
      '(c: { inputs: { id: string } }) => (c.inputs.id ? { part: true } : true)',
  },
  // an extractor composed with another of its kind, whose result is
  // `{ part } | undefined` (or `'' | { part }`, from `x && { part }`): the
  // composed extractor reads a falsy one as {}, so the key may be missing;
  // read as always set by the stage given its output (the next stage
  // kind's reader of ctx.ambient, or the first sanitizer). -first: X before
  // the other extractor; -opt: the reader takes it optional (compiles).
  'ext-part': {
    only: (k) => !!KINDS[k].extPart,
    fn: () => ['raw: unknown', '{ part: boolean } | undefined'],
  },
  'ext-part-and': {
    only: (k) => !!KINDS[k].extPart,
    fn: () => ['raw: unknown', "'' | { part: boolean }"],
    arrow: () => '(raw: unknown) => String(raw) && { part: true }',
  },
  'ext-part-first': {
    only: (k) => !!KINDS[k].extPart,
    fn: () => ['raw: unknown', '{ part: boolean } | undefined'],
  },
  'ext-part-opt': {
    only: (k) => !!KINDS[k].extPart,
    valid: () => true,
    fn: () => ['raw: unknown', '{ part: boolean } | undefined'],
  },
  // a sanitizer whose output type has an index signature next to its keys
  // (zod's looseObject / .passthrough()), whose declared key a later stage
  // reads (valid: the declared key is provided)
  'out-loose': {
    only: (k) => k === 'sanitizeInputs',
    valid: () => true,
    fn: () => ['u: { id: string }', '{ id: string; [k: string]: unknown }'],
  },
  // an output typed as a union of objects (a discriminated union, such as
  // zod's z.discriminatedUnion), which a later stage reads: as that union
  // (valid), with a key only one member has as optional (valid), and with
  // that key as always set. (The shapes where X always runs and returns
  // only this type: a stage that may be undefined, or a union with the
  // control's function or return, gives the reader a result outside the
  // union.)
  'out-union': {
    only: (k) => !!KINDS[k].union,
    shapes: (shape) => definite(shape),
    valid: () => true,
    fn: (k) => [KINDS[k].ok[0], 'UOut'],
  },
  'out-union-opt': {
    only: (k) => !!KINDS[k].union,
    shapes: (shape) => definite(shape),
    valid: () => true,
    fn: (k) => [KINDS[k].ok[0], 'UOut'],
  },
  'out-union-part': {
    only: (k) => !!KINDS[k].union,
    shapes: (shape) => definite(shape),
    fn: (k) => [KINDS[k].ok[0], 'UOut'],
  },
  // a result typed with a template-literal pattern index signature
  // (Record<`part_${string}`, boolean>, or a *To helper given a key typed
  // `part_${string}`): it may hold any key that fits the pattern, so the
  // types can't say which it holds, and a later stage reads one of them as
  // optional (at run time, undefined: a deny check of it passes everyone).
  // Refused, as a result typed with a string index signature is.
  'ret-pattern': {
    only: (k) => !!KINDS[k].pattern,
    // (not the handler-union shapes: their other member has the valid
    // stage, which provides nothing for the part_x? reader after X)
    shapes: (shape) => !shape.startsWith('handler-union'),
    fn: () => [
      'c: { inputs: { id: string } }',
      'Record<`part_${string}`, boolean>',
    ],
  },
  // an HTPipe argument (a finishPipe handler, for the trailing entry) that
  // isn't a fragment, in place of X: the stage under a misspelt key, the
  // stage function itself, an array of X, a string. The lifecycle would
  // drop it at run time, the stage's check included (only the fn and arrow
  // shapes: X is replaced as a whole)
  'arg-typo': { arg: 'typo', fn: (k) => KINDS[k].ok },
  'arg-fn': { arg: 'fn', fn: (k) => KINDS[k].ok },
  'arg-array': { arg: 'array', fn: (k) => KINDS[k].ok },
  'arg-prim': { arg: 'prim', fn: (k) => KINDS[k].ok },
};
// a misspelling of stage key k (preAuthorise, loadResource, ...)
const typoOf = (k) =>
  k.includes('ize') ? k.replace('ize', 'ise') : k.slice(0, -1);
// the argument an arg-* defect puts in X's place
const argOf = (c, how, shape) =>
  ({
    typo:
      shape === 'arrow'
        ? `{ ${typoOf(c.k)}: ${c.arrow} }`
        : `v<{ ${typoOf(c.k)}: ${c.T} }>()`,
    fn: `v<${c.T}>()`,
    array: `[v<{ ${c.k}: ${c.T} }>()]`,
    prim: "'x'",
  })[how];
// the out-union defects, and the reader each puts after X
const UNION_DEFECTS = {
  'out-union': '',
  'out-union-opt': 'Opt',
  'out-union-part': 'Part',
};
// the preamble's helper-built fragments of dep-part-key
const KEYED = {
  preAuthorize: 'KeyPre',
  loadResources: 'KeyLoad',
  finalAuthorize: 'KeyFin',
};
const DEFECT_NAMES = Object.keys(DEFECTS);
const PART_DEFECTS = DEFECT_NAMES.filter((d) => d.startsWith('dep-part'));
const SAME_PART_DEFECTS = ['dep-same-part', 'dep-same-part-opt'];
const EXT_PART_DEFECTS = DEFECT_NAMES.filter((d) => d.startsWith('ext-part'));
// a reader of the key, as optional (-opt) or as always set
const partReader = (pair, d) => pair[d.endsWith('-opt') ? 1 : 0];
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
  // a stage replaced on a pipe that has every stage (etag included), by
  // Object.assign, by an intersection type, and then piped again or spread
  'assign-over': (c) =>
    c.overAll(`Object.assign({}, goodAll, { ${c.k}: v<${c.T}>() })`),
  'and-type': (c) => c.overAll(`v<typeof goodAll & { ${c.k}: ${c.T} }>()`),
  'assign-repipe': (c) =>
    c.overAll(`HTPipe(Object.assign({}, goodAll, { ${c.k}: v<${c.T}>() }))`),
  'assign-spread': (c) =>
    c.overAll(`{ ...Object.assign({}, goodAll, { ${c.k}: v<${c.T}>() }) }`),
  // an index signature with the stage declared next to it
  'index-opt': (c) =>
    c.pipe(`v<Record<string, AnyFn> & { ${c.k}?: ${c.T} }>()`),
  'index-req': (c) => c.pipe(`v<Record<string, AnyFn> & { ${c.k}: ${c.T} }>()`),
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
  // X as the only stage of its kind (the other shapes put it after one)
  'lone-fn': (c) => c.lone(`v<{ ${c.k}: ${c.T} }>()`),
  'lone-arrow': (c) => c.lone(`{ ${c.k}: ${c.arrow} }`),
  'lone-union': (c) =>
    c.lone(`v<{ ${c.k}: ${c.T} | ${fnType(KINDS[c.k].ok)} }>()`),
  'lone-overload': (c) =>
    c.fn ? SHAPES.overload({ ...c, pipe: c.lone }) : null,
};
// The composed shapes: the declared fragment (fn) varied along several
// axes at once, each axis a way the shapes above vary one at a time. A
// composed shape is named by its axis values joined by '+' ('maybe+ret-union'):
// every pair of values from two different axes, and each value alone that no
// shape above already is. (Each review round of the rebuild found a check
// that a pair of shapes dropped, such as a stage that may be undefined with a
// union return: the pairs are generated so that a new axis value is crossed
// with every other one.)
const MERGED = [
  'extractAmbient',
  'extractInputs',
  'preAuthorize',
  'loadResources',
  'finalAuthorize',
];
const AXES = {
  // the pipe, extended with a non-stage key
  ext: {
    'meta-spread': (s) => ({
      ...s,
      ext: (h) => `{ ...${h}, responseMeta: { status: 201 } }`,
    }),
    'meta-assign': (s) => ({
      ...s,
      ext: (h) => `Object.assign({}, ${h}, { responseMeta: { status: 201 } })`,
    }),
  },
  // the property may be undefined (as `optional` above)
  presence: { maybe: (s) => ({ ...s, opt: '?' }) },
  // a union with the control's function (as `union` above)
  form: { 'union-fn': (s) => ({ ...s, T: `${s.T} | ${fnType(s.ok)}` }) },
  // a union return: for a stage whose contribution is merged, the
  // conditional-load idiom `R | {}`; for a chained or single-valued one, a
  // union with the control's return
  ret: {
    'ret-union': (s) =>
      s.k === 'etag'
        ? null
        : {
            ...s,
            T: fnType([
              s.fn[0],
              `${s.fn[1]} | ${MERGED.includes(s.k) ? '{}' : s.ok[1]}`,
            ]),
          },
  },
};
// (the single values the hand-listed shapes already are)
const AS_SHAPE = { maybe: 'optional', 'union-fn': 'union' };
const composedShape = (vals) => (c) => {
  if (!c.fn) return null;
  let s = { k: c.k, T: c.T, fn: c.fn, ok: KINDS[c.k].ok, opt: '', ext: null };
  // (last axis first: the return is changed before the function is put
  // in a union, and the property made optional after that)
  for (const a of Object.values(AXES).reverse())
    for (const v of vals.filter((x) => a[x])) {
      s = a[v](s);
      if (s === null) return null;
    }
  c.ext = s.ext;
  return c.pipe(`v<{ ${c.k}${s.opt}: ${s.T} }>()`);
};
{
  const axes = Object.values(AXES).map((a) => Object.keys(a));
  for (const [i, a] of axes.entries()) {
    for (const v of a) if (!AS_SHAPE[v]) SHAPES[v] = composedShape([v]);
    for (const b of axes.slice(i + 1))
      for (const v of a)
        for (const w of b) SHAPES[`${v}+${w}`] = composedShape([v, w]);
  }
}
// (the trailing entry only) the stage as a property typed T: its other
// shapes spread a declared fragment into the handler
SHAPES.prop = (c) => (c.trailing ? c.pipe(`{ ${c.k}: v<${c.T}>() }`) : null);
// (the trailing entry only) a handler typed as a union: of one with the stage and one with the control's, and
// of one with the stage and one without it
SHAPES['handler-union'] = (c) =>
  c.trailing ? c.pipe(`v<{ ${c.k}: ${c.T} }>()`, 'union') : null;
SHAPES['handler-union-maybe'] = (c) =>
  c.trailing ? c.pipe(`v<{ ${c.k}: ${c.T} }>()`, 'union-maybe') : null;
const SHAPE_NAMES = Object.keys(SHAPES);
// the composed shapes of a single axis value
const AXES_OF = Object.fromEntries(
  Object.values(AXES).flatMap((a) =>
    Object.keys(a)
      .filter((v) => !AS_SHAPE[v])
      .map((v) => [v, true])
  )
);
const VALUE_SHAPES = ['fn', 'arrow', 'spread', 'prop'];
// a composed shape's axis values
const mods = (shape) => shape.split('+');

// ---- entry points ---------------------------------------------------------
// finishPipe: the pipe minus Exec and Red, finished by finishPipe with a
// trailing execute and redactResponse, then adapted. executeHipthrustable:
// with every stage defined (it fills in no defaults). trailing: the stage
// under test in the handler that finishes the pipe, with the stages after it
// (TRAIL(HTPipe(<the fragments before it>), { <it>, ...<the ones after> })),
// then adapted.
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
  trailing: (h) => `toExpressHandler(${h});`,
};
const ENTRY_NAMES = Object.keys(ENTRIES);
// the stage kinds a trailing handler may have, and the shapes the trailing
// entry gets (the composed ones too): a stage of the handler as a property
// or an arrow, or spread from a declared fragment, or the whole handler
// typed as a union.
const TRAILING_KINDS = [
  'preAuthorize',
  'loadResources',
  'finalAuthorize',
  'etag',
  'execute',
  'redactResponse',
];
const TRAILING_SHAPES = [
  'fn',
  'arrow',
  'prop',
  'union',
  'or-undef',
  'optional',
  'partial',
  'cond-undef',
  'cond-alt',
  'overload',
  'intersection',
  'handler-union',
  'handler-union-maybe',
];
const inTrailing = (shape) =>
  TRAILING_SHAPES.includes(shape) || shape.includes('+') || !!AXES_OF[shape];
// the cases the other entry points get
const SAMPLE = {
  kinds: ['preAuthorize', 'loadResources', 'finalAuthorize', 'execute'],
  defects: ['control', 'arity', 'ctx-number', 'dep', 'async', 'nonfn'],
  shapes: ['fn', 'arrow', 'or-undef', 'optional', 'union', 'nested'],
};

// ---- the cases ------------------------------------------------------------
// the stage kind of each preamble fragment
const FRAG_KIND = {
  Amb: 'extractAmbient',
  Inp: 'extractInputs',
  San: 'sanitizeInputs',
  Pre: 'preAuthorize',
  Fin: 'finalAuthorize',
  Exec: 'execute',
  Red: 'redactResponse',
  ReadsAmb: 'preAuthorize',
  ReadsId: 'finalAuthorize',
  ReadsPrinFin: 'finalAuthorize',
  ReadsPrinExec: 'execute',
  GivesPre: 'preAuthorize',
  GivesLoad: 'loadResources',
  GivesFin: 'finalAuthorize',
  ReadsPartFin: 'finalAuthorize',
  ReadsPartEtag: 'etag',
  ReadsPartRed: 'redactResponse',
  ReadsPartPre: 'preAuthorize',
  ReadsPartPreOpt: 'preAuthorize',
  ReadsPartLoad: 'loadResources',
  ReadsPartLoadOpt: 'loadResources',
  ReadsPartFinOpt: 'finalAuthorize',
  ReadsPartAmb: 'preAuthorize',
  ReadsPartAmbOpt: 'preAuthorize',
  ReadsPartInp: 'sanitizeInputs',
  ReadsPartInpOpt: 'sanitizeInputs',
  ...Object.fromEntries(
    Object.entries({
      Amb: 'preAuthorize',
      Inp: 'sanitizeInputs',
      In: 'finalAuthorize',
      Fin: 'finalAuthorize',
      Exec: 'execute',
      Red: 'redactResponse',
    }).flatMap(([u, k]) =>
      ['', 'Opt', 'Part'].map((m) => [`ReadsU${u}${m}`, k])
    )
  ),
  ReadsPatFin: 'finalAuthorize',
  ReadsPatExec: 'execute',
};
// The trailing entry's call: the fragments before X piped, finished by one
// handler with X and the fragments after it (where two of those have one
// kind, the first: the stage a defect puts right after X). null where a
// fragment after X has X's kind (a handler has one stage per kind).
// how: 'union' types the handler as a union with one that has the
// control's stage instead; 'union-maybe', with one that has no such stage.
function trailingCall(kind, a, x, how) {
  const i = a.indexOf(x);
  const after = [];
  for (const n of a.slice(i + 1)) {
    if (FRAG_KIND[n] === kind) return null;
    if (!after.some((m) => FRAG_KIND[m] === FRAG_KIND[n])) after.push(n);
  }
  const rest = after.map((n) => `...${n}`);
  // (an object literal's properties go in the handler itself, so that they
  // are contextually typed by it; a declared value is spread)
  const own = (y) => (/^\{ .* \}$/.test(y) ? y.slice(2, -2) : `...${y}`);
  const h = (y) => `{ ${[own(y), ...rest].join(', ')} }`;
  const handler =
    how === 'whole'
      ? x
      : how === 'union'
        ? `(flag ? ${h(x)} : ${h(`{ ${kind}: v<${fnType(KINDS[kind].ok)}>() }`)})`
        : how === 'union-maybe'
          ? // (the other member has a key the first lacks: else the
            // conditional's type would be the one without the stage)
            `(flag ? ${h(x)} : { ${[...rest, 'responseMeta: { status: 200 }'].join(', ')} })`
          : h(x);
  if (how && how !== 'whole' && !how.startsWith('union')) return null;
  const front = `HTPipe(${a.slice(0, i).join(', ')})`;
  return TRAIL === 'stagesAfter'
    ? `HTPipe(${front}, stagesAfter(${front}, ${handler}))`
    : `${TRAIL}(${front}, ${handler})`;
}
function build(kind, defect, shape, entry) {
  const K = KINDS[kind];
  const D = DEFECTS[defect];
  if (D.only && !D.only(kind)) return null;
  if (D.shapes && !D.shapes(shape)) return null;
  const finishing = entry === 'finishPipe';
  const core = entry === 'executeHipthrustable';
  const trailing = entry === 'trailing';
  if (finishing && ['execute', 'redactResponse', 'etag'].includes(kind))
    return null;
  if (trailing && (!TRAILING_KINDS.includes(kind) || !inTrailing(shape)))
    return null;
  const fn = D.fn ? D.fn(kind) : null;
  const T = fn ? fnType(fn) : D.value;
  const arrow = D.arrow
    ? D.arrow(kind)
    : fn
      ? `(${fn[0]}) => v<${fn[1]}>()`
      : `v<${D.value}>()`;
  const c = { k: kind, d: defect, T, fn, arrow, trailing };
  c.pipe = (x, how = '', decl = '', lone = false) => {
    let a = K.args
      .filter((n) => !(lone && n === K.same))
      .map((n) => (n === 'X' ? x : n));
    if (defect === 'dep-later') a.splice(a.indexOf(x) + 1, 0, K.later);
    if ((defect === 'out-type' || defect === 'out-loose') && K.out.reader)
      a.splice(a.indexOf(x) + 1, 0, K.out.reader);
    if (PART_DEFECTS.includes(defect)) a.splice(a.indexOf(x) + 1, 0, K.part);
    if (defect in UNION_DEFECTS)
      a.splice(a.indexOf(x) + 1, 0, `ReadsU${K.union}${UNION_DEFECTS[defect]}`);
    if (defect === 'ret-pattern') a.splice(a.indexOf(x) + 1, 0, K.pattern);
    if (SAME_PART_DEFECTS.includes(defect))
      a.splice(a.indexOf(x) + 1, 0, partReader(K.samePart, defect));
    if (EXT_PART_DEFECTS.includes(defect)) {
      a.splice(a.indexOf(x) + 1, 0, partReader(K.extPart, defect));
      if (defect === 'ext-part-first' && a.includes(K.same)) {
        a.splice(a.indexOf(K.same), 1);
        a.splice(a.indexOf(x) + 1, 0, K.same);
      }
    }
    if (defect === 'shadow') {
      a.splice(a.indexOf(x), 0, K.later);
      a.splice(a.indexOf(x) + 1, 0, K.shadow);
    }
    if (defect === 'shadow-kind') {
      a.splice(a.indexOf(x), 0, K.earlier);
      a.splice(a.indexOf(x) + 1, 0, K.shadow);
    }
    if (core) a = ['Full', ...a];
    let p;
    let helper = '';
    if (trailing) {
      p = trailingCall(kind, a, x, how);
      if (p === null) return null;
    } else if (finishing) {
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
    return `${decl ? decl + ' ' : ''}${helper}${ENTRIES[entry](c.ext ? c.ext(p) : p)}`;
  };
  // X as the only stage of its kind
  c.lone = (x, how = '', decl = '') =>
    trailing ||
    !K.same ||
    defect === 'shadow' ||
    (defect === 'chain' && kind !== 'redactResponse')
      ? null
      : c.pipe(x, how, decl, true);
  // replaces a stage of a complete pipe: nothing runs after it, and a
  // sanitizer or extractor replaced has none before it
  // (piped again, as an adapter takes only a pipe, so a pipe with a stage
  // replaced is checked by HTPipe, as it is re-read there; 1.x's adapter
  // took the object itself, so --check-against gives 1.x the object, as
  // its users wrote it: c.repipe false)
  c.repipe = true;
  c.over = (h) =>
    finishing ||
    trailing ||
    core ||
    [
      'dep-later',
      'shadow',
      'shadow-kind',
      'ret-pattern',
      ...Object.keys(UNION_DEFECTS),
      ...PART_DEFECTS,
      ...SAME_PART_DEFECTS,
      ...EXT_PART_DEFECTS,
    ].includes(defect) ||
    (['out-type', 'out-loose'].includes(defect) && kind !== 'execute') ||
    (defect === 'chain' && kind !== 'redactResponse')
      ? null
      : ENTRIES[entry](
          !c.repipe || h.startsWith('HTPipe(') ? h : `HTPipe(${h})`
        );
  c.overAll = c.over;
  const stmt = D.arg
    ? (D.arg === 'typo' ? ['fn', 'arrow'] : ['fn']).includes(shape)
      ? c.pipe(argOf(c, D.arg, shape), D.arg === 'typo' ? '' : 'whole')
      : null
    : SHAPES[shape](c);
  if (stmt === null) return null;
  c.repipe = false;
  const mainStmt = D.arg ? stmt : SHAPES[shape](c);
  return {
    id: `${entry}/${kind}/${shape}/${defect}`,
    entry,
    kind,
    shape,
    defect,
    code: `{ ${stmt} }`,
    // (what --check-against gives 1.x's types)
    mainCode: `{ ${mainStmt} }`,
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
  // (the trailing entry: every kind a handler may have, with each defect
  // and each shape it gets)
  for (const kind of TRAILING_KINDS)
    for (const defect of DEFECT_NAMES)
      for (const shape of VALUE_DEFECTS.includes(defect)
        ? VALUE_SHAPES
        : SHAPE_NAMES) {
        const c = build(kind, defect, shape, 'trailing');
        if (c) out.push(c);
      }
  for (const entry of ENTRY_NAMES.slice(1).filter((e) => e !== 'trailing'))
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
const unionish = (shape) =>
  shape === 'union' ||
  shape === 'lone-union' ||
  shape === 'cond-alt' ||
  mods(shape).includes('union-fn');
// a pipe's stage replaced by Object.assign or an intersection type
const ASSIGN_SHAPES = [
  'assign',
  'assign-over',
  'and-type',
  'assign-repipe',
  'assign-spread',
];
// the stages of the preamble's \`good\` pipe (goodAll has every kind)
const IN_GOOD = [
  'sanitizeInputs',
  'preAuthorize',
  'finalAuthorize',
  'execute',
  'redactResponse',
];
// a stage that may be undefined
const maybeish = (shape) =>
  [
    'or-undef',
    'optional',
    'partial',
    'cond-undef',
    'index-opt',
    'nested-optional',
  ].includes(shape) || mods(shape).includes('maybe');
// a stage that always runs and returns only its function's type (see
// out-union)
const definite = (shape) =>
  !maybeish(shape) &&
  !unionish(shape) &&
  !mods(shape).includes('ret-union') &&
  !shape.startsWith('handler-union');
const overShape = (shape) =>
  shape === 'spread' || ASSIGN_SHAPES.includes(shape);
const notFn = (k) =>
  `${k}'s type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage`;
const ctxSentence = (k, shape, never) =>
  unionish(shape)
    ? `a member of ${k}'s union type takes a context parameter ${never ? 'typed never' : 'not typed as an object'}, but the lifecycle always calls ${k} with the context object`
    : `${k}'s context parameter is ${never ? 'typed never' : 'not typed as an object'}, but the lifecycle always calls ${k} with the context object`;
const deps = (k) =>
  `${k} reads ctx.principal, but no stage that runs before ${k} provides it`;
const nestedDeps = (k) =>
  `${k} reads ctx.inputs.principal, but no stage that runs before ${k} provides it`;
// a later stage reads a key a stage that may be undefined replaces, with
// the type before it (it may get either value)
const maybeSentence = (r, path, key, want, m, got) =>
  `${r} reads ctx.${path} as ${want}, but ${m} may be undefined, so ${r} gets ctx.${key} from ${m} or from the stages before it, and one of them has it as ${got}; declare ${r}'s context with a type that takes both`;
// (a stage that may be undefined isn't counted, so nothing provides it;
// X is the stage whose result may lack the key)
const partSentence = (k, shape) => {
  const r = {
    ReadsPartFin: 'finalAuthorize',
    ReadsPartEtag: 'etag',
    ReadsPartRed: 'redactResponse',
  }[KINDS[k].part];
  // (a union handler: the member reported is the first that fails, which
  // may be the one without X, where nothing provides it)
  return shape.startsWith('handler-union')
    ? `${r} reads ctx.part, but `
    : maybeish(shape)
      ? `${r} reads ctx.part, but no stage that runs before ${r} provides it`
      : `${r} reads ctx.part, but ${k} may return a result without it; declare it optional in ${r}'s context (part?: …) and ${r === 'finalAuthorize' ? 'make finalAuthorize deny when it is missing' : 'handle the missing case'}`;
};
const lackingShape = (shape) =>
  maybeish(shape) ||
  unionish(shape) ||
  mods(shape).includes('ret-union') ||
  shape.startsWith('handler-union');
const indexCtxSentence = (k) =>
  `${k}'s context parameter is typed with an index signature, so the types can't check which keys it reads, and a key no stage provides is undefined at runtime; declare the keys ${k} reads (a context typed any opts out)`;
const deny = (r) =>
  ['preAuthorize', 'finalAuthorize'].includes(r)
    ? `make ${r} deny when it is missing`
    : 'handle the missing case';
// a later stage of X's kind reads ctx.part, which X may not return
// (X that may be undefined isn't counted, so nothing provides it: an
// optional reader of it is refused too, as for dep-optkey)
const samePartSentence = (k, shape, opt) =>
  maybeish(shape)
    ? `${k} reads ctx.part, but no stage that runs before ${k} provides it`
    : opt
      ? null
      : `${k} reads ctx.part, but the ${k} before it may return a result without it; declare it optional in ${k}'s context (part?: …) and ${deny(k)}`;
// the stage given a composed extractor's output reads part as always set
// (opt: as optional). An extractAmbient alone (the lone-* shapes) is
// ctx.ambient itself, which may be undefined; one that may be undefined
// isn't counted (so nothing provides ctx.ambient.part, also for an
// optional reader of it: a key under ctx.ambient that nothing counted
// provides is unmet, as one at the top level is). A
// sanitizer's input isn't checked against an extractInputs that may be
// undefined (KNOWN below).
const extPartSentence = (k, shape, opt, and) =>
  k === 'extractAmbient'
    ? shape.startsWith('lone-')
      ? shape === 'lone-union'
        ? `preAuthorize reads ctx.ambient as an object, but the stages before preAuthorize provide it as ${and ? '' : 'an object | undefined'}`
        : `preAuthorize reads ctx.ambient as an object, but extractAmbient may return ${and ? "''" : 'undefined'}, which the lifecycle passes on as ctx.ambient; return an object in every case`
      : maybeish(shape)
        ? 'preAuthorize reads ctx.ambient.part, but no stage that runs before preAuthorize provides it'
        : opt
          ? null
          : `preAuthorize reads ctx.ambient.part, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { part?: … }) and ${deny('preAuthorize')}`
    : opt || maybeish(shape)
      ? null
      : "sanitizeInputs reads unsafeInputs.part, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (part?: …) and handle the missing case";
// the reader after X reads ctx.a (unsafe.a, …), which only one member of
// X's union output has, as always set
const unionPartSentence = (k) =>
  ({
    extractAmbient: `preAuthorize reads ctx.ambient.a, but extractAmbient may return a result without it; declare it optional in preAuthorize's context (ambient: { a?: … }) and ${deny('preAuthorize')}`,
    extractInputs:
      "sanitizeInputs reads unsafeInputs.a, but extractInputs may return a result without it; declare it optional in sanitizeInputs's input (a?: …) and handle the missing case",
    sanitizeInputs: `finalAuthorize reads ctx.inputs.a, but sanitizeInputs may return a result without it; declare it optional in finalAuthorize's context (inputs: { a?: … }) and ${deny('finalAuthorize')}`,
    preAuthorize: `finalAuthorize reads ctx.a, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (a?: …) and ${deny('finalAuthorize')}`,
    loadResources: `finalAuthorize reads ctx.a, but loadResources may return a result without it; declare it optional in finalAuthorize's context (a?: …) and ${deny('finalAuthorize')}`,
    finalAuthorize: `execute reads ctx.a, but finalAuthorize may return a result without it; declare it optional in execute's context (a?: …) and ${deny('execute')}`,
    execute:
      'redactResponse reads unsafe.a, but not every execute result has it',
    redactResponse:
      'redactResponse reads unsafe.a, but the redactResponse before it may return a result without it',
  })[k];
// every case of a fragment typed with an index signature (the index-*
// shapes) is refused
const INDEX_FRAG =
  "this fragment's type has an index signature (Record<string, …>), so it may hold stages the types can't see, which the lifecycle would still call; declare the keys the fragment has instead";
const indexShape = (shape) => shape.startsWith('index-');
const EXPECT = {
  control: () => null,
  arity: (k, shape) =>
    shape === 'union' ||
    shape === 'lone-union' ||
    mods(shape).includes('union-fn') ||
    (shape === 'cond-alt' && hasCtx(k))
      ? `a member of ${k}'s union type requires more than ${many(k)} ${args(k)}, but the lifecycle calls ${k} with ${many(k)}`
      : `${k} requires more than ${many(k)} ${args(k)}, but the lifecycle calls it with ${many(k)}`,
  nonfn: (k, shape) =>
    ASSIGN_SHAPES.includes(shape) && (shape !== 'assign' || IN_GOOD.includes(k))
      ? `${k}'s type is a function type intersected with one that isn't (Object.assign over a stage types it as both the old stage and the new value), so the value may not be a function`
      : notFn(k),
  'ctx-number': (k, shape) => ctxSentence(k, shape),
  'ctx-never': (k, shape) =>
    ctxSentence(k, shape === 'cond-alt' ? 'fn' : shape, true),
  'ctx-string': (k, shape) => ctxSentence(k, shape),
  'ctx-union': (k, shape) => ctxSentence(k, shape),
  dep: (k) => deps(k),
  'dep-later': (k) => deps(k),
  'dep-optkey': (k) => deps(k),
  'dep-optkey-nested': (k) => nestedDeps(k),
  'dep-optkey-nested-weak': (k) => nestedDeps(k),
  async: () =>
    'preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize',
  promise: () =>
    'preAuthorize must be synchronous (the lifecycle does not await it), but a preAuthorize stage returns a Promise; move async checks to finalAuthorize',
  chain: (k, shape) =>
    k === 'sanitizeInputs'
      ? 'sanitizeInputs reads unsafeInputs.nope, but the sanitizeInputs before it returns no such key'
      : k === 'extractAmbient'
        ? 'extractAmbient reads raw.tenant as number, but the extractAmbient before it returns it as string'
        : k === 'extractInputs'
          ? 'extractInputs reads canonical.q as number, but the extractInputs before it returns it as string'
          : overShape(shape) || shape.startsWith('lone-')
            ? 'redactResponse reads unsafe.nope, but the execute result has no such key'
            : 'redactResponse reads unsafe.nope, but the redactResponse before it returns no such key',
  'out-type': (k, shape) =>
    k === 'redactResponse' && maybeish(shape)
      ? 'redactResponse reads unsafe.ok as boolean, but the redactResponse before it may be undefined, so redactResponse gets its output or the output before it, and one of them has it as string'
      : // (a nested HTPipe of a sanitizer that may be undefined keeps that
        // record: the extractor's is KNOWN below)
        maybeish(shape) &&
          (shape !== 'nested-optional' || k === 'sanitizeInputs') &&
          ['extractAmbient', 'sanitizeInputs'].includes(k)
        ? k === 'extractAmbient'
          ? maybeSentence(
              'preAuthorize',
              'ambient.tenant',
              'ambient',
              'string',
              k,
              'number'
            )
          : maybeSentence(
              'finalAuthorize',
              'inputs.id',
              'inputs',
              'string',
              k,
              'number'
            )
        : {
            extractAmbient:
              'preAuthorize reads ctx.ambient.tenant as string, but the stages before preAuthorize provide it as number',
            sanitizeInputs:
              'finalAuthorize reads ctx.inputs.id as string, but the stages before finalAuthorize provide it as number',
            // (a redactor kept from the pipe is checked against a replaced
            // execute as against any other; the sentence says it came with
            // the pipe)
            execute: overShape(shape)
              ? "the pipe's redactResponse is typed for an earlier execute's result with unsafe.ok as boolean, but execute returns it as string; leave it out (const { redactResponse: _r, ...rest } = pipe) and add an allowlist one after the new execute"
              : 'redactResponse reads unsafe.ok as boolean, but execute returns it as string',
            redactResponse:
              'redactResponse reads unsafe.ok as boolean, but the redactResponse before it returns it as string',
          }[k],
  shadow: (k, shape) => {
    const r = k === 'finalAuthorize' ? 'execute' : 'finalAuthorize';
    return maybeish(shape) && shape !== 'nested-optional'
      ? maybeSentence(r, 'principal', 'principal', 'an object', k, 'string')
      : `${r} reads ctx.principal as an object, but the stages before ${r} provide it as string`;
  },
  'shadow-kind': (k, shape) => EXPECT.shadow(k, shape),
  defer: (k) =>
    `${k} contributes ctx.defer, but that key is reserved by the lifecycle; rename it`,
  'dep-opt': (k) => deps(k),
  'dep-undef': (k) => deps(k),
  'dep-union': () => null,
  'dep-part': (k, shape) => partSentence(k, shape),
  'dep-part-undef': (k, shape) => partSentence(k, shape),
  'dep-part-null': (k, shape) => partSentence(k, shape),
  'dep-part-fn': (k, shape) => partSentence(k, shape),
  'dep-part-key': (k, shape) => partSentence(k, shape),
  // (valid for an authorizer, unless the shape itself adds a result without
  // the key: a stage that may be undefined, a union with the control's
  // function or return, a union handler)
  'dep-part-str': (k, shape) =>
    k === 'loadResources' || lackingShape(shape)
      ? partSentence(k, shape)
      : null,
  'dep-part-num': (k, shape) => EXPECT['dep-part-str'](k, shape),
  'dep-part-big': (k, shape) => EXPECT['dep-part-str'](k, shape),
  'dep-part-true': (k, shape) => partSentence(k, shape),
  'dep-index': (k) => indexCtxSentence(k),
  'dep-index-unknown': (k) => indexCtxSentence(k),
  'dep-same-part': (k, shape) => samePartSentence(k, shape),
  'dep-same-part-opt': (k, shape) => samePartSentence(k, shape, true),
  'ext-part': (k, shape) => extPartSentence(k, shape),
  'ext-part-and': (k, shape) => extPartSentence(k, shape, false, true),
  'ext-part-first': (k, shape) => extPartSentence(k, shape),
  'ext-part-opt': (k, shape) => extPartSentence(k, shape, true),
  'out-loose': () => null,
  'out-union': () => null,
  'out-union-opt': () => null,
  'out-union-part': (k) => unionPartSentence(k),
  'ret-pattern': (k) =>
    `${k} returns a type with an index signature (its values: boolean), so it may hold any key, the lifecycle's reserved defer included; declare the keys it returns (Record<string, never> or {} for none)`,
  'etag-shape': () =>
    'etag returns number, but an etag stage must return a string, a { value, weak } object, null or undefined',
  // An execute typed any returns unknown, which the redactor's input
  // doesn't take (as before this change; 1.x accepts it).
  'any-value': (k) =>
    k === 'execute'
      ? 'redactResponse takes unsafe as an object, but execute returns unknown'
      : null,
  'unknown-value': (k) => notFn(k),
  'never-value': (k) => `${k} is typed never, so it is not a stage function`,
  'arg-typo': (k) =>
    `${typoOf(k)} is not a stage or responseMeta, so it would be ignored`,
  'arg-fn': () => 'is a function, not a fragment (an object of stages)',
  'arg-array': () => 'is an array, not a fragment (an object of stages)',
  'arg-prim': () => "is 'x', not a fragment (an object of stages)",
};
// what the case's entry reports for its defect
const reported = (c) =>
  indexShape(c.shape) ? INDEX_FRAG : EXPECT[c.defect](c.kind, c.shape);
// a case that must compile: a control, or a valid variant of a defect
const isControl = (c) =>
  (c.defect === 'control' || !!DEFECTS[c.defect].valid?.(c.kind)) &&
  reported(c) === null;
// ---- what HTPipe refuses ---------------------------------------------------
// HTPipe refuses some stage shapes and defects outright, with a
// sentence saying what to write instead (see test/refused/README.md). A
// refused case that would otherwise compile (a control, or a valid variant)
// is written to test/refused/stage-shape-matrix-refused.test-d.ts, as when
// it was supported, its line marked `// refused: <id>`; every refused case
// expects the refusal's sentence. To revive a refusal, delete its entry
// here: its cases then keep the expectations above (EXPECT, KNOWN).
const SPLIT_SHAPE_REFUSALS = [
  [
    'union-fragment',
    // (the trailing handler typed as a union: finishPipe's or HTPipe's
    // second argument; a control's handler-union collapses, both members
    // being the control's handler, but handler-union-maybe's other member
    // lacks the stage)
    (c) =>
      (c.shape === 'handler-union' && c.defect !== 'control') ||
      c.shape === 'handler-union-maybe',
    () => "argument 2's type is a union of fragments (as from flag ? a : b)",
  ],
  [
    'maybe-stage',
    (c) => maybeish(c.shape) && !indexShape(c.shape),
    (c) =>
      `${c.kind} may be undefined (an optional key, Partial or | undefined)`,
  ],
  [
    'union-fn',
    // (a control's union collapses: both members are the control's
    // function, unless the shape also changes the return; a union with a
    // value that isn't a function is reported as not a function type)
    (c) =>
      unionish(c.shape) &&
      c.defect !== 'nonfn' &&
      (c.defect !== 'control' ||
        (c.shape === 'union-fn+ret-union' && MERGED.includes(c.kind))),
    (c) => `${c.kind}'s type is a union of functions (as from flag ? f : g)`,
  ],
];
const SPLIT_DEFECT_REFUSALS = {
  'any-value': [
    'any-stage',
    (k) => `${k} is typed any, so hipthrusts can't check it`,
  ],
  // (not ctx-union, c: string | number: a context parameter that can't be
  // an object is reported as that, EXPECT's sentence)
  'dep-opt': [
    'ctx-union',
    (k) => `${k}'s context parameter is optional or a union type`,
  ],
  'dep-undef': [
    'ctx-union',
    (k) => `${k}'s context parameter is optional or a union type`,
  ],
  // (the reader after X takes X's union output as its context: after a
  // preAuthorize, loadResources or finalAuthorize; the other readers take
  // it as a key of the context or as their input)
  'out-union': [
    'ctx-union',
    () => "'s context parameter is optional or a union type",
    (k) => ['Fin', 'Exec'].includes(KINDS[k].union),
  ],
  // (X itself is typed as a union of functions, one returning {})
  'dep-part-fn': [
    'union-fn',
    (k) => `${k}'s type is a union of functions (as from flag ? f : g)`,
  ],
  'dep-union': [
    'ctx-union',
    (k) => `${k}'s context parameter is optional or a union type`,
  ],
};
// the refusal a sentence is (for a refused control's marker)
const REFUSAL_OF_SENTENCE = [
  ['maybe-stage', /may be undefined \(an optional key/],
  ['union-fragment', /'s type is a union of fragments/],
  ['union-fn', /'s type is a union of functions/],
  ['any-stage', /is typed any, so hipthrusts can't check it/],
  ['ctx-union', /context parameter is optional or a union type/],
];
// (an index refusal reported first: index-frag or index-ctx)
const refusalId = (c) =>
  (/ index signature/.test(expected(c) ?? '')
    ? (indexRefusalOf(c) ?? 'index-frag')
    : null) ??
  REFUSAL_OF_SENTENCE.find(([, re]) => re.test(expected(c) ?? ''))?.[0] ??
  splitRefusal(c).id;
// the split's refusal of case c: { id, sentence }, or null
const splitRefusal = (c) => {
  for (const [id, applies, sentence] of SPLIT_SHAPE_REFUSALS)
    if (applies(c)) return { id, sentence: sentence(c) };
  const d = SPLIT_DEFECT_REFUSALS[c.defect];
  // (a fragment typed with an index signature is refused first, as that)
  if (d && !indexShape(c.shape) && (d[2]?.(c.kind) ?? true) && hasCtxDefect(c))
    return { id: d[0], sentence: d[1](c.kind) };
  return null;
};
// (the context-parameter defects only refuse a stage that has one)
const hasCtxDefect = (c) => !!build(c.kind, c.defect, c.shape, c.entry);
// a refused case that would compile were the refusal revived
const isRefusedControl = (c) =>
  isControl(c) && splitRefusal(c) !== null && expected(c) !== null;
const expected = (c) =>
  c.id in SPLIT_EXPECT
    ? SPLIT_EXPECT[c.id]
    : (splitRefusal(c)?.sentence ?? (knownOf(c) ? null : reported(c)));
// The cases whose sentence here the rules above don't give (mostly a
// shape whose union TypeScript reduces, so the stage's own check reports
// first, or a refusal that pre-empts EXPECT's sentence): the first
// sentence these types report, recorded by --check-against --update-split
// (as MAIN_ACCEPTS records 1.x's verdicts). null: compiles here, allowed
// only for a case KNOWN lists.
// BEGIN SPLIT_EXPECT
// prettier-ignore
const SPLIT_EXPECT = {
  "express/etag/cond-alt/ctx-never": "etag's context parameter is typed never, but the lifecycle always calls etag with the context object",
  "express/etag/cond-alt/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "express/etag/cond-alt/dep-union": null,
  "express/etag/meta-assign+union-fn/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "express/etag/meta-spread+union-fn/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "express/etag/union/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "express/execute/cond-alt/ctx-never": "execute's context parameter is typed never, but the lifecycle always calls execute with the context object",
  "express/execute/cond-alt/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "express/execute/cond-alt/dep-union": null,
  "express/execute/lone-union/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "express/execute/meta-assign+union-fn/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "express/execute/meta-spread+union-fn/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "express/execute/union-fn+ret-union/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "express/execute/union/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "express/extractAmbient/cond-alt/arity": "extractAmbient requires more than one argument, but the lifecycle calls it with one",
  "express/extractAmbient/cond-alt/chain": "extractAmbient reads raw.tenant as number, but the extractAmbient before it returns it as string",
  "express/extractInputs/cond-alt/arity": "extractInputs requires more than one argument, but the lifecycle calls it with one",
  "express/extractInputs/cond-alt/chain": "extractInputs reads canonical.q as number, but the extractInputs before it returns it as string",
  "express/finalAuthorize/cond-alt/ctx-never": "finalAuthorize's context parameter is typed never, but the lifecycle always calls finalAuthorize with the context object",
  "express/finalAuthorize/cond-alt/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "express/finalAuthorize/cond-alt/dep-part": "redactResponse reads ctx.part, but finalAuthorize may return a result without it; declare it optional in redactResponse's context (part?: …) and handle the missing case",
  "express/finalAuthorize/cond-alt/dep-union": null,
  "express/finalAuthorize/lone-union/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "express/finalAuthorize/meta-assign+union-fn/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "express/finalAuthorize/meta-spread+union-fn/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "express/finalAuthorize/union/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "express/loadResources/cond-alt/ctx-never": "loadResources's context parameter is typed never, but the lifecycle always calls loadResources with the context object",
  "express/loadResources/cond-alt/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "express/loadResources/cond-alt/dep-part": "etag reads ctx.part, but loadResources may return a result without it; declare it optional in etag's context (part?: …) and handle the missing case",
  "express/loadResources/cond-alt/dep-union": null,
  "express/loadResources/meta-assign+union-fn/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "express/loadResources/meta-spread+union-fn/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "express/loadResources/union/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "express/preAuthorize/cond-alt/ctx-never": "preAuthorize's context parameter is typed never, but the lifecycle always calls preAuthorize with the context object",
  "express/preAuthorize/cond-alt/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "express/preAuthorize/cond-alt/dep-part": "finalAuthorize reads ctx.part, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (part?: …) and make finalAuthorize deny when it is missing",
  "express/preAuthorize/cond-alt/dep-union": null,
  "express/preAuthorize/lone-union/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "express/preAuthorize/meta-assign+union-fn/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "express/preAuthorize/meta-spread+union-fn/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "express/preAuthorize/union/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "express/redactResponse/cond-alt/ctx-never": "redactResponse's context parameter is typed never, but the lifecycle always calls redactResponse with the context object",
  "express/redactResponse/cond-alt/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "express/redactResponse/cond-alt/dep-union": null,
  "express/redactResponse/lone-union/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "express/redactResponse/meta-assign+union-fn/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "express/redactResponse/meta-spread+union-fn/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "express/redactResponse/union-fn+ret-union/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "express/redactResponse/union/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "express/sanitizeInputs/cond-alt/arity": "sanitizeInputs requires more than one argument, but the lifecycle calls it with one",
  "express/sanitizeInputs/cond-alt/out-loose": null,
  "express/sanitizeInputs/lone-union/out-loose": null,
  "express/sanitizeInputs/meta-assign+union-fn/out-loose": null,
  "express/sanitizeInputs/meta-spread+union-fn/out-loose": null,
  "express/sanitizeInputs/union-fn+ret-union/out-loose": null,
  "express/sanitizeInputs/union/out-loose": null,
  "trailing/etag/cond-alt/ctx-never": "etag's context parameter is typed never, but the lifecycle always calls etag with the context object",
  "trailing/etag/cond-alt/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "trailing/etag/cond-alt/dep-union": null,
  "trailing/etag/handler-union/ctx-never": "etag's context parameter is typed never, but the lifecycle always calls etag with the context object",
  "trailing/etag/handler-union/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "trailing/etag/handler-union/dep-union": null,
  "trailing/etag/meta-assign+union-fn/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "trailing/etag/meta-spread+union-fn/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "trailing/etag/union/dep-optkey-nested": "etag reads ctx.inputs.principal, but no stage that runs before etag provides it",
  "trailing/execute/cond-alt/ctx-never": "execute's context parameter is typed never, but the lifecycle always calls execute with the context object",
  "trailing/execute/cond-alt/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "trailing/execute/cond-alt/dep-union": null,
  "trailing/execute/handler-union/ctx-never": "execute's context parameter is typed never, but the lifecycle always calls execute with the context object",
  "trailing/execute/handler-union/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "trailing/execute/handler-union/dep-union": null,
  "trailing/execute/meta-assign+union-fn/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "trailing/execute/meta-spread+union-fn/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "trailing/execute/union-fn+ret-union/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "trailing/execute/union/dep-optkey-nested": "execute reads ctx.inputs.principal, but no stage that runs before execute provides it",
  "trailing/finalAuthorize/cond-alt/ctx-never": "finalAuthorize's context parameter is typed never, but the lifecycle always calls finalAuthorize with the context object",
  "trailing/finalAuthorize/cond-alt/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "trailing/finalAuthorize/cond-alt/dep-part": "redactResponse reads ctx.part, but finalAuthorize may return a result without it; declare it optional in redactResponse's context (part?: …) and handle the missing case",
  "trailing/finalAuthorize/cond-alt/dep-union": null,
  "trailing/finalAuthorize/handler-union/ctx-never": "finalAuthorize's context parameter is typed never, but the lifecycle always calls finalAuthorize with the context object",
  "trailing/finalAuthorize/handler-union/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "trailing/finalAuthorize/handler-union/dep-part": "redactResponse reads ctx.part, but finalAuthorize may return a result without it; declare it optional in redactResponse's context (part?: …) and handle the missing case",
  "trailing/finalAuthorize/handler-union/dep-union": null,
  "trailing/finalAuthorize/meta-assign+union-fn/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "trailing/finalAuthorize/meta-spread+union-fn/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "trailing/finalAuthorize/union/dep-optkey-nested": "finalAuthorize reads ctx.inputs.principal, but no stage that runs before finalAuthorize provides it",
  "trailing/loadResources/cond-alt/ctx-never": "loadResources's context parameter is typed never, but the lifecycle always calls loadResources with the context object",
  "trailing/loadResources/cond-alt/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "trailing/loadResources/cond-alt/dep-part": "etag reads ctx.part, but loadResources may return a result without it; declare it optional in etag's context (part?: …) and handle the missing case",
  "trailing/loadResources/cond-alt/dep-union": null,
  "trailing/loadResources/handler-union/ctx-never": "loadResources's context parameter is typed never, but the lifecycle always calls loadResources with the context object",
  "trailing/loadResources/handler-union/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "trailing/loadResources/handler-union/dep-part": "etag reads ctx.part, but loadResources may return a result without it; declare it optional in etag's context (part?: …) and handle the missing case",
  "trailing/loadResources/handler-union/dep-union": null,
  "trailing/loadResources/meta-assign+union-fn/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "trailing/loadResources/meta-spread+union-fn/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "trailing/loadResources/union/dep-optkey-nested": "loadResources reads ctx.inputs.principal, but no stage that runs before loadResources provides it",
  "trailing/preAuthorize/cond-alt/ctx-never": "preAuthorize's context parameter is typed never, but the lifecycle always calls preAuthorize with the context object",
  "trailing/preAuthorize/cond-alt/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "trailing/preAuthorize/cond-alt/dep-part": "finalAuthorize reads ctx.part, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (part?: …) and make finalAuthorize deny when it is missing",
  "trailing/preAuthorize/cond-alt/dep-union": null,
  "trailing/preAuthorize/handler-union/ctx-never": "preAuthorize's context parameter is typed never, but the lifecycle always calls preAuthorize with the context object",
  "trailing/preAuthorize/handler-union/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "trailing/preAuthorize/handler-union/dep-part": "finalAuthorize reads ctx.part, but preAuthorize may return a result without it; declare it optional in finalAuthorize's context (part?: …) and make finalAuthorize deny when it is missing",
  "trailing/preAuthorize/handler-union/dep-union": null,
  "trailing/preAuthorize/meta-assign+union-fn/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "trailing/preAuthorize/meta-spread+union-fn/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "trailing/preAuthorize/union/dep-optkey-nested": "preAuthorize reads ctx.inputs.principal, but no stage that runs before preAuthorize provides it",
  "trailing/redactResponse/cond-alt/ctx-never": "redactResponse's context parameter is typed never, but the lifecycle always calls redactResponse with the context object",
  "trailing/redactResponse/cond-alt/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "trailing/redactResponse/cond-alt/dep-union": null,
  "trailing/redactResponse/handler-union/ctx-never": "redactResponse's context parameter is typed never, but the lifecycle always calls redactResponse with the context object",
  "trailing/redactResponse/handler-union/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "trailing/redactResponse/handler-union/dep-union": null,
  "trailing/redactResponse/meta-assign+union-fn/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "trailing/redactResponse/meta-spread+union-fn/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "trailing/redactResponse/union-fn+ret-union/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
  "trailing/redactResponse/union/dep-optkey-nested": "redactResponse reads ctx.inputs.principal, but no stage that runs before redactResponse provides it",
};
// END SPLIT_EXPECT
// ---- refusals -------------------------------------------------------------
// Valid code a refusal rejects: a case that compiled before the refusal, and
// would compile again if it were lifted. Each is also written, without its
// @ts-expect-error and with a `// refused: <id>` marker, to
// test/refused/stage-shape-matrix-refused.test-d.ts, which pnpm check:refused
// checks (each marked line must fail with that refusal's sentence). These
// verdicts don't change check:matrix's.
//   index-frag: a fragment typed with an index signature (the index-*
//     shapes, 84e9a73): its controls and valid variants
//   index-ctx: a context parameter typed with an index signature (b9df2b4):
//     dep-index-unknown, which reads no key (its DEFECTS entry's revive)
//   maybe-stage (was maybe-provider): an optional reader of a key under
//     ctx.ambient that only an extractor that may be undefined provides
//     (c1aa475): ext-part-opt
//     on the maybe shapes (deny-safe, refused for consistency; the lone-*
//     shapes read ctx.ambient itself, which may be undefined)
const indexRefusalOf = (c) => {
  if (knownOf(c)) return null;
  const d = DEFECTS[c.defect];
  if (indexShape(c.shape)) {
    // (one refusal per case: a case with both is left out)
    if (d?.revive) return null;
    const valid = c.defect === 'control' || !!d.valid?.(c.kind);
    return valid && EXPECT[c.defect](c.kind, c.shape) === null
      ? 'index-frag'
      : null;
  }
  if (
    c.defect === 'ext-part-opt' &&
    c.kind === 'extractAmbient' &&
    maybeish(c.shape) &&
    !c.shape.startsWith('lone-')
  )
    return 'maybe-stage';
  return d?.revive && d.revive(c.kind, c.shape) === null ? 'index-ctx' : null;
};
//   and HTPipe's refusals of stage shapes (SPLIT_SHAPE_REFUSALS,
//   SPLIT_DEFECT_REFUSALS above): a refused control, marked with its
//   refusal's id
// (a case the index refusals reject that another refusal rejects first is
// marked with that refusal; one whose sentence is neither is left out)
const refusalOf = (c) => {
  if (isRefusedControl(c)) return refusalId(c);
  const r = indexRefusalOf(c);
  if (!r) return null;
  const e = expected(c) ?? '';
  if (/ index signature/.test(e)) return r;
  return REFUSAL_OF_SENTENCE.find(([, re]) => re.test(e))?.[0] ?? null;
};
// whether a case's error text is what EXPECT says
const matches = (want, text) => text.includes(want);

// ---- settled and known gaps -----------------------------------------------
// Cases that compile here although the stage has the defect: each group is
// a settled decision or a known gap, with the reason. A case here that 1.x
// rejects is allowed only because it is listed.
const KNOWN = [
  {
    // (1.x accepts these too.)
    reason:
      "a context parameter typed as a union, in a union TypeScript reduces to its other member (flag ? f : g, where f's context is A | B and g's is B, is typed as g; so is a union of two handlers that differ only so): the types never see the union, and g's context is what the lifecycle passes",
    ids: [],
    test: (c) =>
      c.defect === 'dep-union' &&
      (c.shape === 'cond-alt' || c.shape === 'handler-union'),
  },
];
const knownOf = (c) =>
  KNOWN.find(
    (g) =>
      g.ids.includes(c.id) ||
      g.test?.(c) ||
      (g.defects?.includes(c.defect) && reported(c) === null)
  );

// ---- the record of 1.x's verdicts -----------------------------------------
// The cases 1.x's types ACCEPT, from the last --check-against run, as
// "entry/kind: shape/defect ...". Every other case they reject.
// BEGIN MAIN_ACCEPTS
// prettier-ignore
const MAIN_ACCEPTS = {
  'express/extractAmbient':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control index-req/control repipe/control generic/control class-field/control class-method/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn fn/chain arrow/chain union/chain or-undef/chain optional/chain partial/chain cond-undef/chain cond-alt/chain overload/chain intersection/chain index-opt/chain index-req/chain generic/chain class-field/chain class-method/chain meta-spread/chain meta-assign/chain meta-spread+maybe/chain meta-assign+maybe/chain meta-spread+union-fn/chain meta-assign+union-fn/chain meta-spread+ret-union/chain meta-assign+ret-union/chain maybe+union-fn/chain maybe+ret-union/chain union-fn+ret-union/chain ret-union/chain or-undef/out-type optional/out-type partial/out-type cond-undef/out-type index-opt/out-type meta-spread+maybe/out-type meta-assign+maybe/out-type meta-spread+ret-union/out-type meta-assign+ret-union/out-type maybe+union-fn/out-type maybe+ret-union/out-type union-fn+ret-union/out-type ret-union/out-type fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value fn/ext-part arrow/ext-part overload/ext-part intersection/ext-part index-req/ext-part repipe/ext-part generic/ext-part class-field/ext-part class-method/ext-part meta-spread/ext-part meta-assign/ext-part fn/ext-part-opt arrow/ext-part-opt union/ext-part-opt or-undef/ext-part-opt optional/ext-part-opt partial/ext-part-opt cond-undef/ext-part-opt cond-alt/ext-part-opt overload/ext-part-opt intersection/ext-part-opt index-opt/ext-part-opt index-req/ext-part-opt repipe/ext-part-opt generic/ext-part-opt class-field/ext-part-opt class-method/ext-part-opt meta-spread/ext-part-opt meta-assign/ext-part-opt meta-spread+maybe/ext-part-opt meta-assign+maybe/ext-part-opt meta-spread+union-fn/ext-part-opt meta-assign+union-fn/ext-part-opt meta-spread+ret-union/ext-part-opt meta-assign+ret-union/ext-part-opt maybe+union-fn/ext-part-opt maybe+ret-union/ext-part-opt union-fn+ret-union/ext-part-opt ret-union/ext-part-opt fn/out-union arrow/out-union overload/out-union intersection/out-union index-req/out-union repipe/out-union generic/out-union class-field/out-union class-method/out-union lone-fn/out-union lone-arrow/out-union lone-overload/out-union meta-spread/out-union meta-assign/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt index-req/out-union-opt repipe/out-union-opt generic/out-union-opt class-field/out-union-opt class-method/out-union-opt lone-fn/out-union-opt lone-arrow/out-union-opt lone-overload/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt',
  'express/extractInputs':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control index-req/control repipe/control generic/control class-field/control class-method/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn fn/chain arrow/chain union/chain or-undef/chain optional/chain partial/chain cond-undef/chain cond-alt/chain overload/chain intersection/chain index-opt/chain index-req/chain generic/chain class-field/chain class-method/chain meta-spread/chain meta-assign/chain meta-spread+maybe/chain meta-assign+maybe/chain meta-spread+union-fn/chain meta-assign+union-fn/chain meta-spread+ret-union/chain meta-assign+ret-union/chain maybe+union-fn/chain maybe+ret-union/chain union-fn+ret-union/chain ret-union/chain fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value fn/ext-part arrow/ext-part union/ext-part or-undef/ext-part optional/ext-part partial/ext-part cond-undef/ext-part cond-alt/ext-part overload/ext-part intersection/ext-part index-opt/ext-part index-req/ext-part repipe/ext-part generic/ext-part class-field/ext-part class-method/ext-part lone-fn/ext-part lone-arrow/ext-part lone-union/ext-part lone-overload/ext-part meta-spread/ext-part meta-assign/ext-part meta-spread+maybe/ext-part meta-assign+maybe/ext-part meta-spread+union-fn/ext-part meta-assign+union-fn/ext-part meta-spread+ret-union/ext-part meta-assign+ret-union/ext-part maybe+union-fn/ext-part maybe+ret-union/ext-part union-fn+ret-union/ext-part ret-union/ext-part fn/ext-part-and arrow/ext-part-and union/ext-part-and or-undef/ext-part-and optional/ext-part-and partial/ext-part-and cond-undef/ext-part-and cond-alt/ext-part-and overload/ext-part-and intersection/ext-part-and index-opt/ext-part-and index-req/ext-part-and repipe/ext-part-and generic/ext-part-and class-field/ext-part-and class-method/ext-part-and lone-fn/ext-part-and lone-arrow/ext-part-and lone-union/ext-part-and lone-overload/ext-part-and meta-spread/ext-part-and meta-assign/ext-part-and meta-spread+maybe/ext-part-and meta-assign+maybe/ext-part-and meta-spread+union-fn/ext-part-and meta-assign+union-fn/ext-part-and meta-spread+ret-union/ext-part-and meta-assign+ret-union/ext-part-and maybe+union-fn/ext-part-and maybe+ret-union/ext-part-and union-fn+ret-union/ext-part-and ret-union/ext-part-and fn/ext-part-first arrow/ext-part-first union/ext-part-first or-undef/ext-part-first optional/ext-part-first partial/ext-part-first cond-undef/ext-part-first cond-alt/ext-part-first overload/ext-part-first intersection/ext-part-first index-opt/ext-part-first index-req/ext-part-first generic/ext-part-first class-field/ext-part-first class-method/ext-part-first lone-fn/ext-part-first lone-arrow/ext-part-first lone-union/ext-part-first lone-overload/ext-part-first meta-spread/ext-part-first meta-assign/ext-part-first meta-spread+maybe/ext-part-first meta-assign+maybe/ext-part-first meta-spread+union-fn/ext-part-first meta-assign+union-fn/ext-part-first meta-spread+ret-union/ext-part-first meta-assign+ret-union/ext-part-first maybe+union-fn/ext-part-first maybe+ret-union/ext-part-first union-fn+ret-union/ext-part-first ret-union/ext-part-first fn/ext-part-opt arrow/ext-part-opt union/ext-part-opt or-undef/ext-part-opt optional/ext-part-opt partial/ext-part-opt cond-undef/ext-part-opt cond-alt/ext-part-opt overload/ext-part-opt intersection/ext-part-opt index-opt/ext-part-opt index-req/ext-part-opt repipe/ext-part-opt generic/ext-part-opt class-field/ext-part-opt class-method/ext-part-opt lone-fn/ext-part-opt lone-arrow/ext-part-opt lone-union/ext-part-opt lone-overload/ext-part-opt meta-spread/ext-part-opt meta-assign/ext-part-opt meta-spread+maybe/ext-part-opt meta-assign+maybe/ext-part-opt meta-spread+union-fn/ext-part-opt meta-assign+union-fn/ext-part-opt meta-spread+ret-union/ext-part-opt meta-assign+ret-union/ext-part-opt maybe+union-fn/ext-part-opt maybe+ret-union/ext-part-opt union-fn+ret-union/ext-part-opt ret-union/ext-part-opt fn/out-union arrow/out-union overload/out-union intersection/out-union index-req/out-union repipe/out-union generic/out-union class-field/out-union class-method/out-union lone-fn/out-union lone-arrow/out-union lone-overload/out-union meta-spread/out-union meta-assign/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt index-req/out-union-opt repipe/out-union-opt generic/out-union-opt class-field/out-union-opt class-method/out-union-opt lone-fn/out-union-opt lone-arrow/out-union-opt lone-overload/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt fn/out-union-part arrow/out-union-part overload/out-union-part intersection/out-union-part index-req/out-union-part repipe/out-union-part generic/out-union-part class-field/out-union-part class-method/out-union-part lone-fn/out-union-part lone-arrow/out-union-part lone-overload/out-union-part meta-spread/out-union-part meta-assign/out-union-part',
  'express/sanitizeInputs':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control index-req/control repipe/control generic/control class-field/control class-method/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control assign/arity assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign/nonfn assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn fn/chain arrow/chain union/chain or-undef/chain optional/chain partial/chain cond-undef/chain cond-alt/chain overload/chain intersection/chain index-opt/chain index-req/chain generic/chain class-field/chain class-method/chain meta-spread/chain meta-assign/chain meta-spread+maybe/chain meta-assign+maybe/chain meta-spread+union-fn/chain meta-assign+union-fn/chain meta-spread+ret-union/chain meta-assign+ret-union/chain maybe+union-fn/chain maybe+ret-union/chain union-fn+ret-union/chain ret-union/chain or-undef/out-type optional/out-type partial/out-type cond-undef/out-type index-opt/out-type meta-spread+maybe/out-type meta-assign+maybe/out-type maybe+union-fn/out-type maybe+ret-union/out-type fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value fn/out-loose arrow/out-loose union/out-loose or-undef/out-loose optional/out-loose partial/out-loose cond-undef/out-loose cond-alt/out-loose overload/out-loose intersection/out-loose index-opt/out-loose index-req/out-loose repipe/out-loose generic/out-loose class-field/out-loose class-method/out-loose lone-fn/out-loose lone-arrow/out-loose lone-union/out-loose lone-overload/out-loose meta-spread/out-loose meta-assign/out-loose meta-spread+maybe/out-loose meta-assign+maybe/out-loose meta-spread+union-fn/out-loose meta-assign+union-fn/out-loose meta-spread+ret-union/out-loose meta-assign+ret-union/out-loose maybe+union-fn/out-loose maybe+ret-union/out-loose union-fn+ret-union/out-loose ret-union/out-loose fn/out-union arrow/out-union overload/out-union intersection/out-union index-req/out-union repipe/out-union generic/out-union class-field/out-union class-method/out-union lone-fn/out-union lone-arrow/out-union lone-overload/out-union meta-spread/out-union meta-assign/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt index-req/out-union-opt repipe/out-union-opt generic/out-union-opt class-field/out-union-opt class-method/out-union-opt lone-fn/out-union-opt lone-arrow/out-union-opt lone-overload/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt',
  'express/preAuthorize':
    'or-undef/control optional/control partial/control cond-undef/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread+maybe/control meta-assign+maybe/control maybe+union-fn/control maybe+ret-union/control assign/arity assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign/nonfn assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number spread/ctx-number assign/ctx-number assign-over/ctx-number and-type/ctx-number assign-repipe/ctx-number assign-spread/ctx-number index-opt/ctx-number lone-fn/ctx-number lone-arrow/ctx-number lone-union/ctx-number lone-overload/ctx-number meta-spread+maybe/ctx-number meta-assign+maybe/ctx-number maybe+union-fn/ctx-number maybe+ret-union/ctx-number assign/ctx-never assign-over/ctx-never and-type/ctx-never assign-repipe/ctx-never assign-spread/ctx-never generic/ctx-never or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string spread/ctx-string assign/ctx-string assign-over/ctx-string and-type/ctx-string assign-repipe/ctx-string assign-spread/ctx-string index-opt/ctx-string lone-fn/ctx-string lone-arrow/ctx-string lone-union/ctx-string lone-overload/ctx-string meta-spread+maybe/ctx-string meta-assign+maybe/ctx-string maybe+union-fn/ctx-string maybe+ret-union/ctx-string or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union spread/ctx-union assign/ctx-union assign-over/ctx-union and-type/ctx-union assign-repipe/ctx-union assign-spread/ctx-union index-opt/ctx-union lone-fn/ctx-union lone-arrow/ctx-union lone-union/ctx-union lone-overload/ctx-union meta-spread+maybe/ctx-union meta-assign+maybe/ctx-union maybe+union-fn/ctx-union maybe+ret-union/ctx-union or-undef/dep optional/dep partial/dep cond-undef/dep spread/dep assign/dep assign-over/dep and-type/dep assign-repipe/dep assign-spread/dep index-opt/dep lone-fn/dep lone-arrow/dep lone-union/dep lone-overload/dep meta-spread+maybe/dep meta-assign+maybe/dep maybe+union-fn/dep maybe+ret-union/dep repipe/dep-later lone-fn/dep-later lone-arrow/dep-later lone-union/dep-later lone-overload/dep-later or-undef/async optional/async partial/async cond-undef/async index-opt/async meta-spread+maybe/async meta-assign+maybe/async maybe+union-fn/async maybe+ret-union/async or-undef/promise optional/promise partial/promise cond-undef/promise index-opt/promise meta-spread+maybe/promise meta-assign+maybe/promise maybe+union-fn/promise maybe+ret-union/promise or-undef/defer optional/defer partial/defer cond-undef/defer index-opt/defer meta-spread+maybe/defer meta-assign+maybe/defer maybe+union-fn/defer maybe+ret-union/defer or-undef/dep-opt optional/dep-opt partial/dep-opt cond-undef/dep-opt spread/dep-opt assign/dep-opt assign-over/dep-opt and-type/dep-opt assign-repipe/dep-opt assign-spread/dep-opt index-opt/dep-opt lone-fn/dep-opt lone-arrow/dep-opt lone-union/dep-opt lone-overload/dep-opt meta-spread+maybe/dep-opt meta-assign+maybe/dep-opt maybe+union-fn/dep-opt maybe+ret-union/dep-opt or-undef/dep-undef optional/dep-undef partial/dep-undef cond-undef/dep-undef spread/dep-undef assign/dep-undef assign-over/dep-undef and-type/dep-undef assign-repipe/dep-undef assign-spread/dep-undef index-opt/dep-undef lone-fn/dep-undef lone-arrow/dep-undef lone-union/dep-undef lone-overload/dep-undef meta-spread+maybe/dep-undef meta-assign+maybe/dep-undef maybe+union-fn/dep-undef maybe+ret-union/dep-undef or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union spread/dep-union assign/dep-union assign-over/dep-union and-type/dep-union assign-repipe/dep-union assign-spread/dep-union index-opt/dep-union lone-fn/dep-union lone-arrow/dep-union lone-union/dep-union lone-overload/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union spread/any-value spread/never-value or-undef/dep-optkey optional/dep-optkey partial/dep-optkey cond-undef/dep-optkey index-opt/dep-optkey lone-union/dep-optkey meta-spread+maybe/dep-optkey meta-assign+maybe/dep-optkey maybe+union-fn/dep-optkey maybe+ret-union/dep-optkey or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested spread/dep-optkey-nested assign/dep-optkey-nested assign-over/dep-optkey-nested and-type/dep-optkey-nested assign-repipe/dep-optkey-nested assign-spread/dep-optkey-nested index-opt/dep-optkey-nested lone-fn/dep-optkey-nested lone-arrow/dep-optkey-nested lone-union/dep-optkey-nested lone-overload/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested or-undef/dep-optkey-nested-weak optional/dep-optkey-nested-weak partial/dep-optkey-nested-weak cond-undef/dep-optkey-nested-weak spread/dep-optkey-nested-weak assign/dep-optkey-nested-weak assign-over/dep-optkey-nested-weak and-type/dep-optkey-nested-weak assign-repipe/dep-optkey-nested-weak assign-spread/dep-optkey-nested-weak index-opt/dep-optkey-nested-weak lone-fn/dep-optkey-nested-weak lone-arrow/dep-optkey-nested-weak lone-union/dep-optkey-nested-weak lone-overload/dep-optkey-nested-weak meta-spread+maybe/dep-optkey-nested-weak meta-assign+maybe/dep-optkey-nested-weak maybe+union-fn/dep-optkey-nested-weak maybe+ret-union/dep-optkey-nested-weak lone-fn/dep-part lone-arrow/dep-part lone-overload/dep-part lone-fn/dep-part-str lone-arrow/dep-part-str lone-union/dep-part-str lone-overload/dep-part-str lone-fn/dep-part-num lone-arrow/dep-part-num lone-union/dep-part-num lone-overload/dep-part-num lone-fn/dep-part-big lone-arrow/dep-part-big lone-union/dep-part-big lone-overload/dep-part-big lone-fn/dep-part-true lone-arrow/dep-part-true lone-union/dep-part-true lone-overload/dep-part-true or-undef/dep-index optional/dep-index partial/dep-index cond-undef/dep-index spread/dep-index assign/dep-index assign-over/dep-index and-type/dep-index assign-repipe/dep-index assign-spread/dep-index index-opt/dep-index lone-fn/dep-index lone-arrow/dep-index lone-union/dep-index lone-overload/dep-index meta-spread+maybe/dep-index meta-assign+maybe/dep-index maybe+union-fn/dep-index maybe+ret-union/dep-index or-undef/dep-index-unknown optional/dep-index-unknown partial/dep-index-unknown cond-undef/dep-index-unknown spread/dep-index-unknown assign/dep-index-unknown assign-over/dep-index-unknown and-type/dep-index-unknown assign-repipe/dep-index-unknown assign-spread/dep-index-unknown index-opt/dep-index-unknown lone-fn/dep-index-unknown lone-arrow/dep-index-unknown lone-union/dep-index-unknown lone-overload/dep-index-unknown meta-spread+maybe/dep-index-unknown meta-assign+maybe/dep-index-unknown maybe+union-fn/dep-index-unknown maybe+ret-union/dep-index-unknown repipe/dep-same-part lone-fn/dep-same-part lone-arrow/dep-same-part lone-union/dep-same-part lone-overload/dep-same-part lone-fn/out-union lone-arrow/out-union lone-overload/out-union lone-fn/out-union-part lone-arrow/out-union-part lone-overload/out-union-part',
  'express/loadResources':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control index-req/control repipe/control generic/control class-field/control class-method/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn union/ctx-number or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number cond-alt/ctx-number index-opt/ctx-number meta-spread+maybe/ctx-number meta-assign+maybe/ctx-number meta-spread+union-fn/ctx-number meta-assign+union-fn/ctx-number maybe+union-fn/ctx-number maybe+ret-union/ctx-number union-fn+ret-union/ctx-number assign-over/ctx-never and-type/ctx-never assign-repipe/ctx-never assign-spread/ctx-never generic/ctx-never union/ctx-string or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string cond-alt/ctx-string index-opt/ctx-string meta-spread+maybe/ctx-string meta-assign+maybe/ctx-string meta-spread+union-fn/ctx-string meta-assign+union-fn/ctx-string maybe+union-fn/ctx-string maybe+ret-union/ctx-string union-fn+ret-union/ctx-string union/ctx-union or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union cond-alt/ctx-union index-opt/ctx-union meta-spread+maybe/ctx-union meta-assign+maybe/ctx-union meta-spread+union-fn/ctx-union meta-assign+union-fn/ctx-union maybe+union-fn/ctx-union maybe+ret-union/ctx-union union-fn+ret-union/ctx-union union/dep or-undef/dep optional/dep partial/dep cond-undef/dep cond-alt/dep index-opt/dep meta-spread+maybe/dep meta-assign+maybe/dep meta-spread+union-fn/dep meta-assign+union-fn/dep maybe+union-fn/dep maybe+ret-union/dep union-fn+ret-union/dep union/dep-later or-undef/dep-later optional/dep-later partial/dep-later cond-undef/dep-later cond-alt/dep-later index-opt/dep-later meta-spread+maybe/dep-later meta-assign+maybe/dep-later meta-spread+union-fn/dep-later meta-assign+union-fn/dep-later maybe+union-fn/dep-later maybe+ret-union/dep-later union-fn+ret-union/dep-later or-undef/shadow optional/shadow partial/shadow cond-undef/shadow index-opt/shadow meta-spread+maybe/shadow meta-assign+maybe/shadow maybe+union-fn/shadow maybe+ret-union/shadow or-undef/defer optional/defer partial/defer cond-undef/defer index-opt/defer meta-spread+maybe/defer meta-assign+maybe/defer maybe+union-fn/defer maybe+ret-union/defer union-fn+ret-union/defer fn/dep-opt arrow/dep-opt union/dep-opt or-undef/dep-opt optional/dep-opt partial/dep-opt cond-undef/dep-opt cond-alt/dep-opt overload/dep-opt intersection/dep-opt spread/dep-opt assign/dep-opt assign-over/dep-opt and-type/dep-opt assign-repipe/dep-opt assign-spread/dep-opt index-opt/dep-opt index-req/dep-opt repipe/dep-opt generic/dep-opt class-field/dep-opt class-method/dep-opt meta-spread/dep-opt meta-assign/dep-opt meta-spread+maybe/dep-opt meta-assign+maybe/dep-opt meta-spread+union-fn/dep-opt meta-assign+union-fn/dep-opt meta-spread+ret-union/dep-opt meta-assign+ret-union/dep-opt maybe+union-fn/dep-opt maybe+ret-union/dep-opt union-fn+ret-union/dep-opt ret-union/dep-opt fn/dep-undef arrow/dep-undef union/dep-undef or-undef/dep-undef optional/dep-undef partial/dep-undef cond-undef/dep-undef cond-alt/dep-undef overload/dep-undef intersection/dep-undef spread/dep-undef assign/dep-undef assign-over/dep-undef and-type/dep-undef assign-repipe/dep-undef assign-spread/dep-undef index-opt/dep-undef index-req/dep-undef repipe/dep-undef generic/dep-undef class-field/dep-undef class-method/dep-undef meta-spread/dep-undef meta-assign/dep-undef meta-spread+maybe/dep-undef meta-assign+maybe/dep-undef meta-spread+union-fn/dep-undef meta-assign+union-fn/dep-undef meta-spread+ret-union/dep-undef meta-assign+ret-union/dep-undef maybe+union-fn/dep-undef maybe+ret-union/dep-undef union-fn+ret-union/dep-undef ret-union/dep-undef fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union spread/dep-union assign/dep-union assign-over/dep-union and-type/dep-union assign-repipe/dep-union assign-spread/dep-union index-opt/dep-union index-req/dep-union repipe/dep-union generic/dep-union class-field/dep-union class-method/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value union/dep-optkey or-undef/dep-optkey optional/dep-optkey partial/dep-optkey cond-undef/dep-optkey cond-alt/dep-optkey index-opt/dep-optkey meta-spread+maybe/dep-optkey meta-assign+maybe/dep-optkey meta-spread+union-fn/dep-optkey meta-assign+union-fn/dep-optkey maybe+union-fn/dep-optkey maybe+ret-union/dep-optkey union-fn+ret-union/dep-optkey fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested spread/dep-optkey-nested assign/dep-optkey-nested assign-over/dep-optkey-nested and-type/dep-optkey-nested assign-repipe/dep-optkey-nested assign-spread/dep-optkey-nested index-opt/dep-optkey-nested index-req/dep-optkey-nested repipe/dep-optkey-nested generic/dep-optkey-nested class-field/dep-optkey-nested class-method/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested fn/dep-optkey-nested-weak arrow/dep-optkey-nested-weak union/dep-optkey-nested-weak or-undef/dep-optkey-nested-weak optional/dep-optkey-nested-weak partial/dep-optkey-nested-weak cond-undef/dep-optkey-nested-weak cond-alt/dep-optkey-nested-weak overload/dep-optkey-nested-weak intersection/dep-optkey-nested-weak spread/dep-optkey-nested-weak assign/dep-optkey-nested-weak assign-over/dep-optkey-nested-weak and-type/dep-optkey-nested-weak assign-repipe/dep-optkey-nested-weak assign-spread/dep-optkey-nested-weak index-opt/dep-optkey-nested-weak index-req/dep-optkey-nested-weak repipe/dep-optkey-nested-weak generic/dep-optkey-nested-weak class-field/dep-optkey-nested-weak class-method/dep-optkey-nested-weak meta-spread/dep-optkey-nested-weak meta-assign/dep-optkey-nested-weak meta-spread+maybe/dep-optkey-nested-weak meta-assign+maybe/dep-optkey-nested-weak meta-spread+union-fn/dep-optkey-nested-weak meta-assign+union-fn/dep-optkey-nested-weak meta-spread+ret-union/dep-optkey-nested-weak meta-assign+ret-union/dep-optkey-nested-weak maybe+union-fn/dep-optkey-nested-weak maybe+ret-union/dep-optkey-nested-weak union-fn+ret-union/dep-optkey-nested-weak ret-union/dep-optkey-nested-weak union/dep-index or-undef/dep-index optional/dep-index partial/dep-index cond-undef/dep-index cond-alt/dep-index index-opt/dep-index meta-spread+maybe/dep-index meta-assign+maybe/dep-index meta-spread+union-fn/dep-index meta-assign+union-fn/dep-index maybe+union-fn/dep-index maybe+ret-union/dep-index union-fn+ret-union/dep-index union/dep-index-unknown or-undef/dep-index-unknown optional/dep-index-unknown partial/dep-index-unknown cond-undef/dep-index-unknown cond-alt/dep-index-unknown index-opt/dep-index-unknown meta-spread+maybe/dep-index-unknown meta-assign+maybe/dep-index-unknown meta-spread+union-fn/dep-index-unknown meta-assign+union-fn/dep-index-unknown maybe+union-fn/dep-index-unknown maybe+ret-union/dep-index-unknown union-fn+ret-union/dep-index-unknown fn/out-union arrow/out-union overload/out-union intersection/out-union index-req/out-union repipe/out-union generic/out-union class-field/out-union class-method/out-union meta-spread/out-union meta-assign/out-union fn/out-union-part arrow/out-union-part overload/out-union-part intersection/out-union-part index-req/out-union-part repipe/out-union-part generic/out-union-part class-field/out-union-part class-method/out-union-part meta-spread/out-union-part meta-assign/out-union-part',
  'express/finalAuthorize':
    'or-undef/control optional/control partial/control cond-undef/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread+maybe/control meta-assign+maybe/control maybe+union-fn/control maybe+ret-union/control assign/arity assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign/nonfn assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number index-opt/ctx-number lone-union/ctx-number meta-spread+maybe/ctx-number meta-assign+maybe/ctx-number maybe+union-fn/ctx-number maybe+ret-union/ctx-number assign/ctx-never assign-over/ctx-never and-type/ctx-never assign-repipe/ctx-never assign-spread/ctx-never generic/ctx-never or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string index-opt/ctx-string lone-union/ctx-string meta-spread+maybe/ctx-string meta-assign+maybe/ctx-string maybe+union-fn/ctx-string maybe+ret-union/ctx-string or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union index-opt/ctx-union lone-union/ctx-union meta-spread+maybe/ctx-union meta-assign+maybe/ctx-union maybe+union-fn/ctx-union maybe+ret-union/ctx-union or-undef/dep optional/dep partial/dep cond-undef/dep index-opt/dep lone-union/dep meta-spread+maybe/dep meta-assign+maybe/dep maybe+union-fn/dep maybe+ret-union/dep repipe/dep-later lone-union/dep-later or-undef/defer optional/defer partial/defer cond-undef/defer index-opt/defer meta-spread+maybe/defer meta-assign+maybe/defer maybe+union-fn/defer maybe+ret-union/defer or-undef/dep-opt optional/dep-opt partial/dep-opt cond-undef/dep-opt spread/dep-opt assign/dep-opt assign-over/dep-opt and-type/dep-opt assign-repipe/dep-opt assign-spread/dep-opt index-opt/dep-opt lone-fn/dep-opt lone-arrow/dep-opt lone-union/dep-opt lone-overload/dep-opt meta-spread+maybe/dep-opt meta-assign+maybe/dep-opt maybe+union-fn/dep-opt maybe+ret-union/dep-opt or-undef/dep-undef optional/dep-undef partial/dep-undef cond-undef/dep-undef spread/dep-undef assign/dep-undef assign-over/dep-undef and-type/dep-undef assign-repipe/dep-undef assign-spread/dep-undef index-opt/dep-undef lone-fn/dep-undef lone-arrow/dep-undef lone-union/dep-undef lone-overload/dep-undef meta-spread+maybe/dep-undef meta-assign+maybe/dep-undef maybe+union-fn/dep-undef maybe+ret-union/dep-undef or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union spread/dep-union assign/dep-union assign-over/dep-union and-type/dep-union assign-repipe/dep-union assign-spread/dep-union index-opt/dep-union lone-fn/dep-union lone-arrow/dep-union lone-union/dep-union lone-overload/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union spread/any-value spread/never-value or-undef/dep-optkey optional/dep-optkey partial/dep-optkey cond-undef/dep-optkey index-opt/dep-optkey lone-union/dep-optkey meta-spread+maybe/dep-optkey meta-assign+maybe/dep-optkey maybe+union-fn/dep-optkey maybe+ret-union/dep-optkey or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested spread/dep-optkey-nested assign/dep-optkey-nested assign-over/dep-optkey-nested and-type/dep-optkey-nested assign-repipe/dep-optkey-nested assign-spread/dep-optkey-nested index-opt/dep-optkey-nested lone-fn/dep-optkey-nested lone-arrow/dep-optkey-nested lone-union/dep-optkey-nested lone-overload/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested or-undef/dep-optkey-nested-weak optional/dep-optkey-nested-weak partial/dep-optkey-nested-weak cond-undef/dep-optkey-nested-weak spread/dep-optkey-nested-weak assign/dep-optkey-nested-weak assign-over/dep-optkey-nested-weak and-type/dep-optkey-nested-weak assign-repipe/dep-optkey-nested-weak assign-spread/dep-optkey-nested-weak index-opt/dep-optkey-nested-weak lone-fn/dep-optkey-nested-weak lone-arrow/dep-optkey-nested-weak lone-union/dep-optkey-nested-weak lone-overload/dep-optkey-nested-weak meta-spread+maybe/dep-optkey-nested-weak meta-assign+maybe/dep-optkey-nested-weak maybe+union-fn/dep-optkey-nested-weak maybe+ret-union/dep-optkey-nested-weak or-undef/shadow-kind optional/shadow-kind partial/shadow-kind cond-undef/shadow-kind index-opt/shadow-kind lone-fn/shadow-kind lone-arrow/shadow-kind lone-union/shadow-kind lone-overload/shadow-kind meta-spread+maybe/shadow-kind meta-assign+maybe/shadow-kind maybe+union-fn/shadow-kind maybe+ret-union/shadow-kind or-undef/dep-part optional/dep-part partial/dep-part cond-undef/dep-part index-opt/dep-part lone-fn/dep-part lone-arrow/dep-part lone-union/dep-part lone-overload/dep-part meta-spread+maybe/dep-part meta-assign+maybe/dep-part maybe+union-fn/dep-part maybe+ret-union/dep-part or-undef/dep-part-key optional/dep-part-key partial/dep-part-key cond-undef/dep-part-key index-opt/dep-part-key meta-spread+maybe/dep-part-key meta-assign+maybe/dep-part-key maybe+union-fn/dep-part-key maybe+ret-union/dep-part-key or-undef/dep-part-fn optional/dep-part-fn partial/dep-part-fn cond-undef/dep-part-fn index-opt/dep-part-fn lone-fn/dep-part-fn lone-arrow/dep-part-fn lone-union/dep-part-fn or-undef/dep-part-str optional/dep-part-str partial/dep-part-str cond-undef/dep-part-str index-opt/dep-part-str lone-fn/dep-part-str lone-arrow/dep-part-str lone-union/dep-part-str lone-overload/dep-part-str meta-spread+maybe/dep-part-str meta-assign+maybe/dep-part-str maybe+union-fn/dep-part-str maybe+ret-union/dep-part-str or-undef/dep-part-num optional/dep-part-num partial/dep-part-num cond-undef/dep-part-num index-opt/dep-part-num lone-fn/dep-part-num lone-arrow/dep-part-num lone-union/dep-part-num lone-overload/dep-part-num meta-spread+maybe/dep-part-num meta-assign+maybe/dep-part-num maybe+union-fn/dep-part-num maybe+ret-union/dep-part-num or-undef/dep-part-big optional/dep-part-big partial/dep-part-big cond-undef/dep-part-big index-opt/dep-part-big lone-fn/dep-part-big lone-arrow/dep-part-big lone-union/dep-part-big lone-overload/dep-part-big meta-spread+maybe/dep-part-big meta-assign+maybe/dep-part-big maybe+union-fn/dep-part-big maybe+ret-union/dep-part-big or-undef/dep-part-true optional/dep-part-true partial/dep-part-true cond-undef/dep-part-true index-opt/dep-part-true lone-fn/dep-part-true lone-arrow/dep-part-true lone-union/dep-part-true lone-overload/dep-part-true meta-spread+maybe/dep-part-true meta-assign+maybe/dep-part-true maybe+union-fn/dep-part-true maybe+ret-union/dep-part-true or-undef/dep-index optional/dep-index partial/dep-index cond-undef/dep-index index-opt/dep-index lone-union/dep-index meta-spread+maybe/dep-index meta-assign+maybe/dep-index maybe+union-fn/dep-index maybe+ret-union/dep-index or-undef/dep-index-unknown optional/dep-index-unknown partial/dep-index-unknown cond-undef/dep-index-unknown assign-over/dep-index-unknown and-type/dep-index-unknown assign-repipe/dep-index-unknown assign-spread/dep-index-unknown index-opt/dep-index-unknown lone-union/dep-index-unknown meta-spread+maybe/dep-index-unknown meta-assign+maybe/dep-index-unknown maybe+union-fn/dep-index-unknown maybe+ret-union/dep-index-unknown lone-fn/out-union lone-arrow/out-union lone-overload/out-union lone-fn/out-union-part lone-arrow/out-union-part lone-overload/out-union-part',
  'express/etag':
    'spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control generic/control spread/arity assign/arity assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity spread/nonfn assign/nonfn assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn spread/ctx-number assign/ctx-number assign-over/ctx-number and-type/ctx-number assign-repipe/ctx-number assign-spread/ctx-number generic/ctx-number spread/ctx-never assign/ctx-never assign-over/ctx-never and-type/ctx-never assign-repipe/ctx-never assign-spread/ctx-never generic/ctx-never spread/ctx-string assign/ctx-string assign-over/ctx-string and-type/ctx-string assign-repipe/ctx-string assign-spread/ctx-string generic/ctx-string spread/ctx-union assign/ctx-union assign-over/ctx-union and-type/ctx-union assign-repipe/ctx-union assign-spread/ctx-union generic/ctx-union spread/dep assign/dep assign-over/dep and-type/dep assign-repipe/dep assign-spread/dep generic/dep spread/etag-shape assign/etag-shape assign-over/etag-shape and-type/etag-shape assign-repipe/etag-shape assign-spread/etag-shape generic/etag-shape spread/dep-opt assign/dep-opt assign-over/dep-opt and-type/dep-opt assign-repipe/dep-opt assign-spread/dep-opt generic/dep-opt spread/dep-undef assign/dep-undef assign-over/dep-undef and-type/dep-undef assign-repipe/dep-undef assign-spread/dep-undef generic/dep-undef spread/dep-union assign/dep-union assign-over/dep-union and-type/dep-union assign-repipe/dep-union assign-spread/dep-union generic/dep-union spread/any-value spread/unknown-value spread/never-value spread/dep-optkey assign/dep-optkey assign-over/dep-optkey and-type/dep-optkey assign-repipe/dep-optkey assign-spread/dep-optkey generic/dep-optkey spread/dep-optkey-nested assign/dep-optkey-nested assign-over/dep-optkey-nested and-type/dep-optkey-nested assign-repipe/dep-optkey-nested assign-spread/dep-optkey-nested generic/dep-optkey-nested spread/dep-optkey-nested-weak assign/dep-optkey-nested-weak assign-over/dep-optkey-nested-weak and-type/dep-optkey-nested-weak assign-repipe/dep-optkey-nested-weak assign-spread/dep-optkey-nested-weak generic/dep-optkey-nested-weak spread/dep-index assign/dep-index assign-over/dep-index and-type/dep-index assign-repipe/dep-index assign-spread/dep-index generic/dep-index spread/dep-index-unknown assign/dep-index-unknown assign-over/dep-index-unknown and-type/dep-index-unknown assign-repipe/dep-index-unknown assign-spread/dep-index-unknown generic/dep-index-unknown',
  'express/execute':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control index-req/control repipe/control generic/control class-field/control class-method/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control assign/arity assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign/nonfn assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn fn/ctx-number arrow/ctx-number union/ctx-number or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number cond-alt/ctx-number overload/ctx-number intersection/ctx-number index-opt/ctx-number index-req/ctx-number repipe/ctx-number generic/ctx-number class-field/ctx-number class-method/ctx-number lone-union/ctx-number meta-spread/ctx-number meta-assign/ctx-number meta-spread+maybe/ctx-number meta-assign+maybe/ctx-number meta-spread+union-fn/ctx-number meta-assign+union-fn/ctx-number meta-spread+ret-union/ctx-number meta-assign+ret-union/ctx-number maybe+union-fn/ctx-number maybe+ret-union/ctx-number union-fn+ret-union/ctx-number ret-union/ctx-number assign/ctx-never assign-over/ctx-never and-type/ctx-never assign-repipe/ctx-never assign-spread/ctx-never generic/ctx-never fn/ctx-string arrow/ctx-string union/ctx-string or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string cond-alt/ctx-string overload/ctx-string intersection/ctx-string index-opt/ctx-string index-req/ctx-string repipe/ctx-string generic/ctx-string class-field/ctx-string class-method/ctx-string lone-union/ctx-string meta-spread/ctx-string meta-assign/ctx-string meta-spread+maybe/ctx-string meta-assign+maybe/ctx-string meta-spread+union-fn/ctx-string meta-assign+union-fn/ctx-string meta-spread+ret-union/ctx-string meta-assign+ret-union/ctx-string maybe+union-fn/ctx-string maybe+ret-union/ctx-string union-fn+ret-union/ctx-string ret-union/ctx-string fn/ctx-union arrow/ctx-union union/ctx-union or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union cond-alt/ctx-union overload/ctx-union intersection/ctx-union index-opt/ctx-union index-req/ctx-union repipe/ctx-union generic/ctx-union class-field/ctx-union class-method/ctx-union lone-union/ctx-union meta-spread/ctx-union meta-assign/ctx-union meta-spread+maybe/ctx-union meta-assign+maybe/ctx-union meta-spread+union-fn/ctx-union meta-assign+union-fn/ctx-union meta-spread+ret-union/ctx-union meta-assign+ret-union/ctx-union maybe+union-fn/ctx-union maybe+ret-union/ctx-union union-fn+ret-union/ctx-union ret-union/ctx-union fn/dep arrow/dep union/dep or-undef/dep optional/dep partial/dep cond-undef/dep cond-alt/dep overload/dep intersection/dep index-opt/dep index-req/dep repipe/dep generic/dep class-field/dep class-method/dep lone-union/dep meta-spread/dep meta-assign/dep meta-spread+maybe/dep meta-assign+maybe/dep meta-spread+union-fn/dep meta-assign+union-fn/dep meta-spread+ret-union/dep meta-assign+ret-union/dep maybe+union-fn/dep maybe+ret-union/dep union-fn+ret-union/dep ret-union/dep union/out-type or-undef/out-type optional/out-type partial/out-type cond-undef/out-type cond-alt/out-type index-opt/out-type lone-union/out-type meta-spread+maybe/out-type meta-assign+maybe/out-type meta-spread+union-fn/out-type meta-assign+union-fn/out-type meta-spread+ret-union/out-type meta-assign+ret-union/out-type maybe+union-fn/out-type maybe+ret-union/out-type union-fn+ret-union/out-type ret-union/out-type fn/dep-opt arrow/dep-opt union/dep-opt or-undef/dep-opt optional/dep-opt partial/dep-opt cond-undef/dep-opt cond-alt/dep-opt overload/dep-opt intersection/dep-opt spread/dep-opt assign/dep-opt assign-over/dep-opt and-type/dep-opt assign-repipe/dep-opt assign-spread/dep-opt index-opt/dep-opt index-req/dep-opt repipe/dep-opt generic/dep-opt class-field/dep-opt class-method/dep-opt lone-fn/dep-opt lone-arrow/dep-opt lone-union/dep-opt lone-overload/dep-opt meta-spread/dep-opt meta-assign/dep-opt meta-spread+maybe/dep-opt meta-assign+maybe/dep-opt meta-spread+union-fn/dep-opt meta-assign+union-fn/dep-opt meta-spread+ret-union/dep-opt meta-assign+ret-union/dep-opt maybe+union-fn/dep-opt maybe+ret-union/dep-opt union-fn+ret-union/dep-opt ret-union/dep-opt fn/dep-undef arrow/dep-undef union/dep-undef or-undef/dep-undef optional/dep-undef partial/dep-undef cond-undef/dep-undef cond-alt/dep-undef overload/dep-undef intersection/dep-undef spread/dep-undef assign/dep-undef assign-over/dep-undef and-type/dep-undef assign-repipe/dep-undef assign-spread/dep-undef index-opt/dep-undef index-req/dep-undef repipe/dep-undef generic/dep-undef class-field/dep-undef class-method/dep-undef lone-fn/dep-undef lone-arrow/dep-undef lone-union/dep-undef lone-overload/dep-undef meta-spread/dep-undef meta-assign/dep-undef meta-spread+maybe/dep-undef meta-assign+maybe/dep-undef meta-spread+union-fn/dep-undef meta-assign+union-fn/dep-undef meta-spread+ret-union/dep-undef meta-assign+ret-union/dep-undef maybe+union-fn/dep-undef maybe+ret-union/dep-undef union-fn+ret-union/dep-undef ret-union/dep-undef fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union spread/dep-union assign/dep-union assign-over/dep-union and-type/dep-union assign-repipe/dep-union assign-spread/dep-union index-opt/dep-union index-req/dep-union repipe/dep-union generic/dep-union class-field/dep-union class-method/dep-union lone-fn/dep-union lone-arrow/dep-union lone-union/dep-union lone-overload/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union fn/any-value arrow/any-value fn/dep-optkey arrow/dep-optkey union/dep-optkey or-undef/dep-optkey optional/dep-optkey partial/dep-optkey cond-undef/dep-optkey cond-alt/dep-optkey overload/dep-optkey intersection/dep-optkey index-opt/dep-optkey index-req/dep-optkey repipe/dep-optkey generic/dep-optkey class-field/dep-optkey class-method/dep-optkey lone-union/dep-optkey meta-spread/dep-optkey meta-assign/dep-optkey meta-spread+maybe/dep-optkey meta-assign+maybe/dep-optkey meta-spread+union-fn/dep-optkey meta-assign+union-fn/dep-optkey meta-spread+ret-union/dep-optkey meta-assign+ret-union/dep-optkey maybe+union-fn/dep-optkey maybe+ret-union/dep-optkey union-fn+ret-union/dep-optkey ret-union/dep-optkey fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested spread/dep-optkey-nested assign/dep-optkey-nested assign-over/dep-optkey-nested and-type/dep-optkey-nested assign-repipe/dep-optkey-nested assign-spread/dep-optkey-nested index-opt/dep-optkey-nested index-req/dep-optkey-nested repipe/dep-optkey-nested generic/dep-optkey-nested class-field/dep-optkey-nested class-method/dep-optkey-nested lone-fn/dep-optkey-nested lone-arrow/dep-optkey-nested lone-union/dep-optkey-nested lone-overload/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested fn/dep-optkey-nested-weak arrow/dep-optkey-nested-weak union/dep-optkey-nested-weak or-undef/dep-optkey-nested-weak optional/dep-optkey-nested-weak partial/dep-optkey-nested-weak cond-undef/dep-optkey-nested-weak cond-alt/dep-optkey-nested-weak overload/dep-optkey-nested-weak intersection/dep-optkey-nested-weak spread/dep-optkey-nested-weak assign/dep-optkey-nested-weak assign-over/dep-optkey-nested-weak and-type/dep-optkey-nested-weak assign-repipe/dep-optkey-nested-weak assign-spread/dep-optkey-nested-weak index-opt/dep-optkey-nested-weak index-req/dep-optkey-nested-weak repipe/dep-optkey-nested-weak generic/dep-optkey-nested-weak class-field/dep-optkey-nested-weak class-method/dep-optkey-nested-weak lone-fn/dep-optkey-nested-weak lone-arrow/dep-optkey-nested-weak lone-union/dep-optkey-nested-weak lone-overload/dep-optkey-nested-weak meta-spread/dep-optkey-nested-weak meta-assign/dep-optkey-nested-weak meta-spread+maybe/dep-optkey-nested-weak meta-assign+maybe/dep-optkey-nested-weak meta-spread+union-fn/dep-optkey-nested-weak meta-assign+union-fn/dep-optkey-nested-weak meta-spread+ret-union/dep-optkey-nested-weak meta-assign+ret-union/dep-optkey-nested-weak maybe+union-fn/dep-optkey-nested-weak maybe+ret-union/dep-optkey-nested-weak union-fn+ret-union/dep-optkey-nested-weak ret-union/dep-optkey-nested-weak fn/dep-index arrow/dep-index union/dep-index or-undef/dep-index optional/dep-index partial/dep-index cond-undef/dep-index cond-alt/dep-index overload/dep-index intersection/dep-index index-opt/dep-index index-req/dep-index repipe/dep-index generic/dep-index class-field/dep-index class-method/dep-index lone-union/dep-index meta-spread/dep-index meta-assign/dep-index meta-spread+maybe/dep-index meta-assign+maybe/dep-index meta-spread+union-fn/dep-index meta-assign+union-fn/dep-index meta-spread+ret-union/dep-index meta-assign+ret-union/dep-index maybe+union-fn/dep-index maybe+ret-union/dep-index union-fn+ret-union/dep-index ret-union/dep-index fn/dep-index-unknown arrow/dep-index-unknown union/dep-index-unknown or-undef/dep-index-unknown optional/dep-index-unknown partial/dep-index-unknown cond-undef/dep-index-unknown cond-alt/dep-index-unknown overload/dep-index-unknown intersection/dep-index-unknown assign-over/dep-index-unknown and-type/dep-index-unknown assign-repipe/dep-index-unknown assign-spread/dep-index-unknown index-opt/dep-index-unknown index-req/dep-index-unknown repipe/dep-index-unknown generic/dep-index-unknown class-field/dep-index-unknown class-method/dep-index-unknown lone-union/dep-index-unknown meta-spread/dep-index-unknown meta-assign/dep-index-unknown meta-spread+maybe/dep-index-unknown meta-assign+maybe/dep-index-unknown meta-spread+union-fn/dep-index-unknown meta-assign+union-fn/dep-index-unknown meta-spread+ret-union/dep-index-unknown meta-assign+ret-union/dep-index-unknown maybe+union-fn/dep-index-unknown maybe+ret-union/dep-index-unknown union-fn+ret-union/dep-index-unknown ret-union/dep-index-unknown fn/out-union arrow/out-union overload/out-union intersection/out-union index-req/out-union repipe/out-union generic/out-union class-field/out-union class-method/out-union lone-fn/out-union lone-arrow/out-union lone-overload/out-union meta-spread/out-union meta-assign/out-union fn/out-union-part arrow/out-union-part overload/out-union-part intersection/out-union-part index-req/out-union-part repipe/out-union-part generic/out-union-part class-field/out-union-part class-method/out-union-part lone-fn/out-union-part lone-arrow/out-union-part lone-overload/out-union-part meta-spread/out-union-part meta-assign/out-union-part',
  'express/redactResponse':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control spread/control assign/control assign-over/control and-type/control assign-repipe/control assign-spread/control index-opt/control index-req/control generic/control class-field/control class-method/control lone-fn/control lone-arrow/control lone-union/control lone-overload/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control assign/arity assign-over/arity and-type/arity assign-repipe/arity assign-spread/arity generic/arity assign/nonfn assign-over/nonfn and-type/nonfn assign-repipe/nonfn assign-spread/nonfn generic/nonfn fn/ctx-number arrow/ctx-number union/ctx-number or-undef/ctx-number optional/ctx-number partial/ctx-number cond-undef/ctx-number cond-alt/ctx-number overload/ctx-number intersection/ctx-number index-opt/ctx-number index-req/ctx-number generic/ctx-number class-field/ctx-number class-method/ctx-number meta-spread/ctx-number meta-assign/ctx-number meta-spread+maybe/ctx-number meta-assign+maybe/ctx-number meta-spread+union-fn/ctx-number meta-assign+union-fn/ctx-number meta-spread+ret-union/ctx-number meta-assign+ret-union/ctx-number maybe+union-fn/ctx-number maybe+ret-union/ctx-number union-fn+ret-union/ctx-number ret-union/ctx-number assign/ctx-never assign-over/ctx-never and-type/ctx-never assign-repipe/ctx-never assign-spread/ctx-never generic/ctx-never fn/ctx-string arrow/ctx-string union/ctx-string or-undef/ctx-string optional/ctx-string partial/ctx-string cond-undef/ctx-string cond-alt/ctx-string overload/ctx-string intersection/ctx-string index-opt/ctx-string index-req/ctx-string generic/ctx-string class-field/ctx-string class-method/ctx-string meta-spread/ctx-string meta-assign/ctx-string meta-spread+maybe/ctx-string meta-assign+maybe/ctx-string meta-spread+union-fn/ctx-string meta-assign+union-fn/ctx-string meta-spread+ret-union/ctx-string meta-assign+ret-union/ctx-string maybe+union-fn/ctx-string maybe+ret-union/ctx-string union-fn+ret-union/ctx-string ret-union/ctx-string fn/ctx-union arrow/ctx-union union/ctx-union or-undef/ctx-union optional/ctx-union partial/ctx-union cond-undef/ctx-union cond-alt/ctx-union overload/ctx-union intersection/ctx-union index-opt/ctx-union index-req/ctx-union generic/ctx-union class-field/ctx-union class-method/ctx-union meta-spread/ctx-union meta-assign/ctx-union meta-spread+maybe/ctx-union meta-assign+maybe/ctx-union meta-spread+union-fn/ctx-union meta-assign+union-fn/ctx-union meta-spread+ret-union/ctx-union meta-assign+ret-union/ctx-union maybe+union-fn/ctx-union maybe+ret-union/ctx-union union-fn+ret-union/ctx-union ret-union/ctx-union fn/dep arrow/dep union/dep or-undef/dep optional/dep partial/dep cond-undef/dep cond-alt/dep overload/dep intersection/dep index-opt/dep index-req/dep generic/dep class-field/dep class-method/dep meta-spread/dep meta-assign/dep meta-spread+maybe/dep meta-assign+maybe/dep meta-spread+union-fn/dep meta-assign+union-fn/dep meta-spread+ret-union/dep meta-assign+ret-union/dep maybe+union-fn/dep maybe+ret-union/dep union-fn+ret-union/dep ret-union/dep fn/chain arrow/chain union/chain or-undef/chain optional/chain partial/chain cond-undef/chain cond-alt/chain overload/chain intersection/chain index-opt/chain index-req/chain generic/chain class-field/chain class-method/chain lone-union/chain meta-spread/chain meta-assign/chain meta-spread+maybe/chain meta-assign+maybe/chain meta-spread+union-fn/chain meta-assign+union-fn/chain meta-spread+ret-union/chain meta-assign+ret-union/chain maybe+union-fn/chain maybe+ret-union/chain union-fn+ret-union/chain ret-union/chain fn/out-type arrow/out-type union/out-type or-undef/out-type optional/out-type partial/out-type cond-undef/out-type cond-alt/out-type overload/out-type intersection/out-type index-opt/out-type index-req/out-type generic/out-type class-field/out-type class-method/out-type lone-fn/out-type lone-arrow/out-type lone-union/out-type lone-overload/out-type meta-spread/out-type meta-assign/out-type meta-spread+maybe/out-type meta-assign+maybe/out-type meta-spread+union-fn/out-type meta-assign+union-fn/out-type meta-spread+ret-union/out-type meta-assign+ret-union/out-type maybe+union-fn/out-type maybe+ret-union/out-type union-fn+ret-union/out-type ret-union/out-type fn/dep-opt arrow/dep-opt union/dep-opt or-undef/dep-opt optional/dep-opt partial/dep-opt cond-undef/dep-opt cond-alt/dep-opt overload/dep-opt intersection/dep-opt spread/dep-opt assign/dep-opt assign-over/dep-opt and-type/dep-opt assign-repipe/dep-opt assign-spread/dep-opt index-opt/dep-opt index-req/dep-opt generic/dep-opt class-field/dep-opt class-method/dep-opt lone-fn/dep-opt lone-arrow/dep-opt lone-overload/dep-opt meta-spread/dep-opt meta-assign/dep-opt meta-spread+maybe/dep-opt meta-assign+maybe/dep-opt meta-spread+union-fn/dep-opt meta-assign+union-fn/dep-opt meta-spread+ret-union/dep-opt meta-assign+ret-union/dep-opt maybe+union-fn/dep-opt maybe+ret-union/dep-opt union-fn+ret-union/dep-opt ret-union/dep-opt fn/dep-undef arrow/dep-undef union/dep-undef or-undef/dep-undef optional/dep-undef partial/dep-undef cond-undef/dep-undef cond-alt/dep-undef overload/dep-undef intersection/dep-undef spread/dep-undef assign/dep-undef assign-over/dep-undef and-type/dep-undef assign-repipe/dep-undef assign-spread/dep-undef index-opt/dep-undef index-req/dep-undef generic/dep-undef class-field/dep-undef class-method/dep-undef lone-fn/dep-undef lone-arrow/dep-undef lone-overload/dep-undef meta-spread/dep-undef meta-assign/dep-undef meta-spread+maybe/dep-undef meta-assign+maybe/dep-undef meta-spread+union-fn/dep-undef meta-assign+union-fn/dep-undef meta-spread+ret-union/dep-undef meta-assign+ret-union/dep-undef maybe+union-fn/dep-undef maybe+ret-union/dep-undef union-fn+ret-union/dep-undef ret-union/dep-undef fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union spread/dep-union assign/dep-union assign-over/dep-union and-type/dep-union assign-repipe/dep-union assign-spread/dep-union index-opt/dep-union index-req/dep-union generic/dep-union class-field/dep-union class-method/dep-union lone-fn/dep-union lone-arrow/dep-union lone-union/dep-union lone-overload/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union fn/any-value arrow/any-value spread/any-value fn/never-value arrow/never-value spread/never-value fn/dep-optkey arrow/dep-optkey union/dep-optkey or-undef/dep-optkey optional/dep-optkey partial/dep-optkey cond-undef/dep-optkey cond-alt/dep-optkey overload/dep-optkey intersection/dep-optkey index-opt/dep-optkey index-req/dep-optkey generic/dep-optkey class-field/dep-optkey class-method/dep-optkey meta-spread/dep-optkey meta-assign/dep-optkey meta-spread+maybe/dep-optkey meta-assign+maybe/dep-optkey meta-spread+union-fn/dep-optkey meta-assign+union-fn/dep-optkey meta-spread+ret-union/dep-optkey meta-assign+ret-union/dep-optkey maybe+union-fn/dep-optkey maybe+ret-union/dep-optkey union-fn+ret-union/dep-optkey ret-union/dep-optkey fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested spread/dep-optkey-nested assign/dep-optkey-nested assign-over/dep-optkey-nested and-type/dep-optkey-nested assign-repipe/dep-optkey-nested assign-spread/dep-optkey-nested index-opt/dep-optkey-nested index-req/dep-optkey-nested generic/dep-optkey-nested class-field/dep-optkey-nested class-method/dep-optkey-nested lone-fn/dep-optkey-nested lone-arrow/dep-optkey-nested lone-union/dep-optkey-nested lone-overload/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested fn/dep-optkey-nested-weak arrow/dep-optkey-nested-weak union/dep-optkey-nested-weak or-undef/dep-optkey-nested-weak optional/dep-optkey-nested-weak partial/dep-optkey-nested-weak cond-undef/dep-optkey-nested-weak cond-alt/dep-optkey-nested-weak overload/dep-optkey-nested-weak intersection/dep-optkey-nested-weak spread/dep-optkey-nested-weak assign/dep-optkey-nested-weak assign-over/dep-optkey-nested-weak and-type/dep-optkey-nested-weak assign-repipe/dep-optkey-nested-weak assign-spread/dep-optkey-nested-weak index-opt/dep-optkey-nested-weak index-req/dep-optkey-nested-weak generic/dep-optkey-nested-weak class-field/dep-optkey-nested-weak class-method/dep-optkey-nested-weak lone-fn/dep-optkey-nested-weak lone-arrow/dep-optkey-nested-weak lone-union/dep-optkey-nested-weak lone-overload/dep-optkey-nested-weak meta-spread/dep-optkey-nested-weak meta-assign/dep-optkey-nested-weak meta-spread+maybe/dep-optkey-nested-weak meta-assign+maybe/dep-optkey-nested-weak meta-spread+union-fn/dep-optkey-nested-weak meta-assign+union-fn/dep-optkey-nested-weak meta-spread+ret-union/dep-optkey-nested-weak meta-assign+ret-union/dep-optkey-nested-weak maybe+union-fn/dep-optkey-nested-weak maybe+ret-union/dep-optkey-nested-weak union-fn+ret-union/dep-optkey-nested-weak ret-union/dep-optkey-nested-weak fn/dep-index arrow/dep-index union/dep-index or-undef/dep-index optional/dep-index partial/dep-index cond-undef/dep-index cond-alt/dep-index overload/dep-index intersection/dep-index index-opt/dep-index index-req/dep-index generic/dep-index class-field/dep-index class-method/dep-index meta-spread/dep-index meta-assign/dep-index meta-spread+maybe/dep-index meta-assign+maybe/dep-index meta-spread+union-fn/dep-index meta-assign+union-fn/dep-index meta-spread+ret-union/dep-index meta-assign+ret-union/dep-index maybe+union-fn/dep-index maybe+ret-union/dep-index union-fn+ret-union/dep-index ret-union/dep-index fn/dep-index-unknown arrow/dep-index-unknown union/dep-index-unknown or-undef/dep-index-unknown optional/dep-index-unknown partial/dep-index-unknown cond-undef/dep-index-unknown cond-alt/dep-index-unknown overload/dep-index-unknown intersection/dep-index-unknown assign-over/dep-index-unknown and-type/dep-index-unknown assign-repipe/dep-index-unknown assign-spread/dep-index-unknown index-opt/dep-index-unknown index-req/dep-index-unknown generic/dep-index-unknown class-field/dep-index-unknown class-method/dep-index-unknown meta-spread/dep-index-unknown meta-assign/dep-index-unknown meta-spread+maybe/dep-index-unknown meta-assign+maybe/dep-index-unknown meta-spread+union-fn/dep-index-unknown meta-assign+union-fn/dep-index-unknown meta-spread+ret-union/dep-index-unknown meta-assign+ret-union/dep-index-unknown maybe+union-fn/dep-index-unknown maybe+ret-union/dep-index-unknown union-fn+ret-union/dep-index-unknown ret-union/dep-index-unknown fn/out-union arrow/out-union overload/out-union intersection/out-union index-req/out-union repipe/out-union generic/out-union class-field/out-union class-method/out-union lone-fn/out-union lone-arrow/out-union lone-overload/out-union meta-spread/out-union meta-assign/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt index-req/out-union-opt repipe/out-union-opt generic/out-union-opt class-field/out-union-opt class-method/out-union-opt lone-fn/out-union-opt lone-arrow/out-union-opt lone-overload/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt fn/out-union-part arrow/out-union-part overload/out-union-part intersection/out-union-part index-req/out-union-part generic/out-union-part class-field/out-union-part class-method/out-union-part lone-fn/out-union-part lone-arrow/out-union-part lone-overload/out-union-part meta-spread/out-union-part meta-assign/out-union-part',
  'trailing/preAuthorize':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control prop/control handler-union/control handler-union-maybe/control fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union prop/dep-union handler-union/dep-union handler-union-maybe/dep-union fn/any-value arrow/any-value prop/any-value fn/never-value arrow/never-value prop/never-value fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested prop/dep-optkey-nested handler-union/dep-optkey-nested handler-union-maybe/dep-optkey-nested fn/dep-part-true arrow/dep-part-true or-undef/dep-part-true optional/dep-part-true partial/dep-part-true cond-undef/dep-part-true overload/dep-part-true intersection/dep-part-true meta-spread/dep-part-true meta-assign/dep-part-true meta-spread+maybe/dep-part-true meta-assign+maybe/dep-part-true prop/dep-part-true handler-union-maybe/dep-part-true fn/out-union arrow/out-union overload/out-union intersection/out-union meta-spread/out-union meta-assign/out-union prop/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt prop/out-union-opt fn/arg-typo',
  'trailing/loadResources':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control prop/control handler-union/control handler-union-maybe/control fn/shadow arrow/shadow or-undef/shadow optional/shadow partial/shadow cond-undef/shadow overload/shadow intersection/shadow meta-spread/shadow meta-assign/shadow meta-spread+maybe/shadow meta-assign+maybe/shadow meta-spread+ret-union/shadow meta-assign+ret-union/shadow maybe+ret-union/shadow union-fn+ret-union/shadow ret-union/shadow prop/shadow handler-union-maybe/shadow fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union prop/dep-union handler-union/dep-union handler-union-maybe/dep-union fn/any-value arrow/any-value prop/any-value fn/never-value arrow/never-value prop/never-value fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested prop/dep-optkey-nested handler-union/dep-optkey-nested handler-union-maybe/dep-optkey-nested fn/out-union arrow/out-union overload/out-union intersection/out-union meta-spread/out-union meta-assign/out-union prop/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt prop/out-union-opt fn/arg-typo',
  'trailing/finalAuthorize':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control prop/control handler-union/control handler-union-maybe/control fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union prop/dep-union handler-union/dep-union handler-union-maybe/dep-union fn/any-value arrow/any-value prop/any-value fn/never-value arrow/never-value prop/never-value fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested prop/dep-optkey-nested handler-union/dep-optkey-nested handler-union-maybe/dep-optkey-nested meta-spread+ret-union/shadow-kind meta-assign+ret-union/shadow-kind maybe+ret-union/shadow-kind union-fn+ret-union/shadow-kind ret-union/shadow-kind fn/dep-part-true arrow/dep-part-true or-undef/dep-part-true optional/dep-part-true partial/dep-part-true cond-undef/dep-part-true overload/dep-part-true intersection/dep-part-true meta-spread/dep-part-true meta-assign/dep-part-true meta-spread+maybe/dep-part-true meta-assign+maybe/dep-part-true prop/dep-part-true handler-union-maybe/dep-part-true fn/out-union arrow/out-union overload/out-union intersection/out-union meta-spread/out-union meta-assign/out-union prop/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt prop/out-union-opt fn/arg-typo',
  'trailing/etag':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control maybe+union-fn/control prop/control handler-union/control handler-union-maybe/control fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union maybe+union-fn/dep-union prop/dep-union handler-union/dep-union handler-union-maybe/dep-union fn/any-value arrow/any-value prop/any-value fn/never-value arrow/never-value prop/never-value fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested maybe+union-fn/dep-optkey-nested prop/dep-optkey-nested handler-union/dep-optkey-nested handler-union-maybe/dep-optkey-nested fn/arg-typo',
  'trailing/execute':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control prop/control handler-union/control handler-union-maybe/control fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union prop/dep-union handler-union/dep-union handler-union-maybe/dep-union fn/any-value arrow/any-value prop/any-value fn/never-value arrow/never-value prop/never-value fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested prop/dep-optkey-nested handler-union/dep-optkey-nested handler-union-maybe/dep-optkey-nested fn/out-union arrow/out-union overload/out-union intersection/out-union meta-spread/out-union meta-assign/out-union prop/out-union fn/out-union-opt arrow/out-union-opt overload/out-union-opt intersection/out-union-opt meta-spread/out-union-opt meta-assign/out-union-opt prop/out-union-opt fn/arg-typo',
  'trailing/redactResponse':
    'fn/control arrow/control union/control or-undef/control optional/control partial/control cond-undef/control cond-alt/control overload/control intersection/control meta-spread/control meta-assign/control meta-spread+maybe/control meta-assign+maybe/control meta-spread+union-fn/control meta-assign+union-fn/control meta-spread+ret-union/control meta-assign+ret-union/control maybe+union-fn/control maybe+ret-union/control union-fn+ret-union/control ret-union/control prop/control handler-union/control handler-union-maybe/control fn/dep-union arrow/dep-union union/dep-union or-undef/dep-union optional/dep-union partial/dep-union cond-undef/dep-union cond-alt/dep-union overload/dep-union intersection/dep-union meta-spread/dep-union meta-assign/dep-union meta-spread+maybe/dep-union meta-assign+maybe/dep-union meta-spread+union-fn/dep-union meta-assign+union-fn/dep-union meta-spread+ret-union/dep-union meta-assign+ret-union/dep-union maybe+union-fn/dep-union maybe+ret-union/dep-union union-fn+ret-union/dep-union ret-union/dep-union prop/dep-union handler-union/dep-union handler-union-maybe/dep-union fn/any-value arrow/any-value prop/any-value fn/never-value arrow/never-value prop/never-value fn/dep-optkey-nested arrow/dep-optkey-nested union/dep-optkey-nested or-undef/dep-optkey-nested optional/dep-optkey-nested partial/dep-optkey-nested cond-undef/dep-optkey-nested cond-alt/dep-optkey-nested overload/dep-optkey-nested intersection/dep-optkey-nested meta-spread/dep-optkey-nested meta-assign/dep-optkey-nested meta-spread+maybe/dep-optkey-nested meta-assign+maybe/dep-optkey-nested meta-spread+union-fn/dep-optkey-nested meta-assign+union-fn/dep-optkey-nested meta-spread+ret-union/dep-optkey-nested meta-assign+ret-union/dep-optkey-nested maybe+union-fn/dep-optkey-nested maybe+ret-union/dep-optkey-nested union-fn+ret-union/dep-optkey-nested ret-union/dep-optkey-nested prop/dep-optkey-nested handler-union/dep-optkey-nested handler-union-maybe/dep-optkey-nested',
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
// The whole matrix takes tsc a few minutes in one process (--verify checks
// it in up to 4), so the test files hold a sample: at toExpressHandler,
// every control (each shape for each kind), each shape that may be
// undefined (composed ones too) with an arity and a dependency defect for
// each kind, and every other shape x defect pair for one kind (rotating through
// the kinds it applies to); the same for the trailing entry; at the other
// entry points, every twelfth case.
const MAYBE_SHAPES = [
  'or-undef',
  'optional',
  'partial',
  'cond-undef',
  'nested-optional',
];
function inTest(c, i) {
  if (c.entry !== 'express' && c.entry !== 'trailing')
    return i % 12 === ENTRY_NAMES.indexOf(c.entry) % 12;
  if (c.defect === 'control') return true;
  // (the context parameter's type, which the shape doesn't change: a few
  // shapes are enough)
  if (['dep-opt', 'dep-undef', 'dep-union'].includes(c.defect))
    return (
      ['fn', 'optional', 'union'].includes(c.shape) &&
      c.kind === 'finalAuthorize'
    );
  if (
    (MAYBE_SHAPES.includes(c.shape) || mods(c.shape).includes('maybe')) &&
    ['arity', 'dep'].includes(c.defect)
  )
    return true;
  const kinds = (c.entry === 'trailing' ? TRAILING_KINDS : KIND_NAMES).filter(
    (k) => build(k, c.defect, c.shape, c.entry)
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
  [
    '4',
    'the other entry points',
    (c) => c.entry !== 'express' && c.entry !== 'trailing',
  ],
  [
    '5',
    "the stage in finishPipe's trailing handler",
    (c) => c.entry === 'trailing',
  ],
];

// (main: the 1.x types, which have no HTPipeWithInfer or stagesAfter: the
// trailing entry's cases with those are checked there as finishPipe(front,
// handler) and HTPipe(front, handler), its forms that type the same)
const TRAIL_IMPORT =
  TRAIL === 'HTPipeWithInfer' || TRAIL === 'stagesAfter' ? `  ${TRAIL},\n` : '';
const TRAIL_SHIM = (main) =>
  main && TRAIL === 'HTPipeWithInfer'
    ? 'const HTPipeWithInfer = finishPipe;\n'
    : main && TRAIL === 'stagesAfter'
      ? 'const stagesAfter = <P, T>(_pipe: P, stages: T): T => stages;\n'
      : '';
const IMPORTS = (rel, main = false) => `import {
  HTPipe,
${main ? '' : TRAIL_IMPORT}  finishPipe,
  PreAuthorizeTo,
  LoadResourcesTo,
  FinalAuthorizeTo,
} from '${rel}';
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
${TRAIL_SHIM(main)}`;
const PREAMBLE = `
// A value of type T.
declare function v<T>(): T;
declare const flag: boolean;
type User = { id: string };
// built by a *To helper with a store key typed as a union
declare const partOrOther: 'part' | 'other';
const KeyPre = PreAuthorizeTo((c: { inputs: { id: string } }) => !!c.inputs.id, partOrOther);
const KeyLoad = LoadResourcesTo(async (c: { inputs: { id: string } }) => c.inputs.id === 'x', partOrOther);
const KeyFin = FinalAuthorizeTo(async (c: { inputs: { id: string } }) => !!c.inputs.id, partOrOther);
const San = { sanitizeInputs: () => ({ id: 'x' }) };
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ ok: true }) };
const Red = { redactResponse: (u: { ok: boolean }) => u };
const Amb = { extractAmbient: (raw: unknown) => ({ tenant: String(raw) }) };
const Inp = { extractInputs: (raw: unknown) => ({ q: String(raw) }) };
type AnyFn = (...a: any[]) => any;
// read a key of what X returns
const ReadsAmb = { preAuthorize: (c: { ambient: { tenant: string } }) => !!c };
const ReadsId = { finalAuthorize: (c: { inputs: { id: string } }) => !!c };
const ReadsPrinFin = { finalAuthorize: (c: { principal: User }) => !!c };
const ReadsPrinExec = {
  execute: (c: { principal: User }) => ({ ok: !!c }),
};
// read ctx.part, as always set
const ReadsPartFin = { finalAuthorize: (c: { part: boolean }) => !c.part };
const ReadsPartEtag = { etag: (c: { part: boolean }) => String(c.part) };
const ReadsPartRed = {
  redactResponse: (u: { ok: boolean }, c: { part: boolean }) => ({
    ok: u.ok && !c.part,
  }),
};
const ReadsPartPre = { preAuthorize: (c: { part: boolean }) => !c.part };
const ReadsPartLoad = {
  loadResources: (c: { part: boolean }) => ({ seen: c.part }),
};
const ReadsPartAmb = {
  preAuthorize: (c: { ambient: { part: boolean } }) => !c.ambient.part,
};
const ReadsPartInp = {
  sanitizeInputs: (u: { part: boolean }) => ({ id: String(u.part) }),
};
// read ctx.part as optional, which handles a result without it
const ReadsPartPreOpt = {
  preAuthorize: (c: { part?: boolean }) => c.part === false,
};
const ReadsPartLoadOpt = {
  loadResources: (c: { part?: boolean }) => ({ seen: c.part === true }),
};
const ReadsPartFinOpt = {
  finalAuthorize: (c: { part?: boolean }) => c.part === false,
};
const ReadsPartAmbOpt = {
  preAuthorize: (c: { ambient: { part?: boolean } }) =>
    c.ambient.part === false,
};
const ReadsPartInpOpt = {
  sanitizeInputs: (u: { part?: boolean }) => ({ id: String(u.part === true) }),
};
// an output typed as a union, read as it (ReadsU…), with a key only one
// member has as optional (…Opt) and as always set (…Part); by the stage
// given X's output (ctx.ambient, a sanitizer's input, ctx.inputs, the
// context, an execute or redactResponse output)
type UOut = { kind: 'a'; a: string } | { kind: 'b'; b: number };
const ReadsUAmb = {
  preAuthorize: (c: { ambient: UOut }) =>
    c.ambient.kind === 'a' ? c.ambient.a !== '' : c.ambient.b > 0,
};
const ReadsUAmbOpt = {
  preAuthorize: (c: { ambient: { kind: string; a?: string } }) =>
    c.ambient.a === 'x',
};
const ReadsUAmbPart = {
  preAuthorize: (c: { ambient: { a: string } }) => c.ambient.a === 'x',
};
const ReadsUInp = {
  sanitizeInputs: (u: UOut) => ({ id: u.kind === 'a' ? u.a : String(u.b) }),
};
const ReadsUInpOpt = {
  sanitizeInputs: (u: { kind: string; a?: string }) => ({ id: String(u.a) }),
};
const ReadsUInpPart = { sanitizeInputs: (u: { a: string }) => ({ id: u.a }) };
const ReadsUIn = {
  finalAuthorize: (c: { inputs: UOut }) =>
    c.inputs.kind === 'a' ? c.inputs.a !== '' : c.inputs.b > 0,
};
const ReadsUInOpt = {
  finalAuthorize: (c: { inputs: { kind: string; a?: string } }) =>
    c.inputs.a === 'x',
};
const ReadsUInPart = {
  finalAuthorize: (c: { inputs: { a: string } }) => c.inputs.a === 'x',
};
const ReadsUFin = {
  finalAuthorize: (c: UOut) => (c.kind === 'a' ? c.a !== '' : c.b > 0),
};
const ReadsUFinOpt = {
  finalAuthorize: (c: { kind: string; a?: string }) => c.a === 'x',
};
const ReadsUFinPart = { finalAuthorize: (c: { a: string }) => c.a === 'x' };
const ReadsUExec = {
  execute: (c: UOut) => ({ ok: c.kind === 'a' ? c.a !== '' : c.b > 0 }),
};
const ReadsUExecOpt = {
  execute: (c: { kind: string; a?: string }) => ({ ok: c.a === 'x' }),
};
const ReadsUExecPart = { execute: (c: { a: string }) => ({ ok: c.a === 'x' }) };
const ReadsURed = {
  redactResponse: (u: UOut) => ({ ok: u.kind === 'a' ? u.a !== '' : u.b > 0 }),
};
const ReadsURedOpt = {
  redactResponse: (u: { kind: string; a?: string }) => ({ ok: u.a === 'x' }),
};
const ReadsURedPart = {
  redactResponse: (u: { a: string }) => ({ ok: u.a === 'x' }),
};
// read an optional key a result typed with a pattern index signature
// (ret-pattern) may have
const ReadsPatFin = {
  finalAuthorize: (c: { part_x?: boolean }) => !c.part_x,
};
const ReadsPatExec = {
  execute: (c: { part_x?: boolean }) => ({ ok: !c.part_x }),
};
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
// a pipe with every stage, and an etag
const goodAll = HTPipe(
  Amb,
  Inp,
  San,
  Pre,
  { loadResources: () => ({ doc: { n: 1 } }) },
  Fin,
  { etag: () => 'v1' },
  Exec,
  Red
);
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
  for (const c of cases.filter((c) => !isRefusedControl(c))) {
    const msg = expected(c);
    const known = knownOf(c);
    out += `\n// ${c.id}\n`;
    if (!isControl(c))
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

// test/refused/stage-shape-matrix-refused.test-d.ts: every case a refusal
// rejects (refusalOf), as it was written when it was supported: no
// @ts-expect-error, the line the refusal rejects marked `// refused: <id>`.
const REFUSED_FILE = 'test/refused/stage-shape-matrix-refused.test-d.ts';
function refusedFile(cases) {
  const imports = IMPORTS('../../src')
    .replace(`'../../src'`, `'../../src/index.js'`)
    .replace(/'\.\.\/\.\.\/src\/(\w+)'/g, `'../../src/$1.js'`);
  let out = `// GENERATED by scripts/gen-stage-shape-matrix.mjs: edit the generator,
// not this file (node scripts/gen-stage-shape-matrix.mjs).
// The stage-shape matrix's cases that a refusal rejects (the generator's
// refusalOf), written as they were when they were supported: valid code,
// with no @ts-expect-error. Each case's line ends with \`// refused: <id>\`:
//   index-frag: a fragment typed with an index signature (refused since
//     84e9a73); the refusal's rewrite is to declare the fragment's keys
//   index-ctx: a context parameter typed with an index signature whose
//     values aren't any (refused since b9df2b4; these read no key); the
//     rewrite is to declare the keys the stage reads, or take \`object\`
//   maybe-stage: a stage that may be undefined (an optional key, Partial,
//     | undefined, flag ? f : undefined), and an optional reader of a key
//     under ctx.ambient that only such an extractor provides; the rewrite
//     is to make the stage itself conditional, (c) => (flag ? f(c) : …)
//   union-fn: a stage typed as a union of functions (flag ? f : g); the
//     rewrite is one function that branches inside
//   union-fragment: a handler typed as a union (flag ? a : b); the rewrite
//     is conditional stages, or a choice between two whole pipes
//   ctx-union: a context parameter that is optional or a union type (here
//     a reader of a union output, typed as that union); the rewrite is one
//     object type, with the keys that may be missing optional
// pnpm check:refused checks that each marked line fails with that refusal's
// sentence, and nothing else fails. Reviving support should make the
// marked lines compile (then remove the markers, or move the cases back
// into the matrix's controls).

import { describe, expectTypeOf, it } from 'vitest';
${imports}${PREAMBLE}`;
  for (const c of cases) {
    out += `\n// ${c.id}${c.defect === 'control' ? '' : ` (${c.defect})`}\n`;
    out += '// prettier-ignore\n';
    out += `${c.code} // refused: ${refusalOf(c)}\n`;
  }
  out += `
describe('stage-shape-matrix-refused', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(good).not.toBeAny();
  });
});
`;
  return out;
}
async function refusedText(cases) {
  const prettier = await import('prettier');
  const file = path.join(root, REFUSED_FILE);
  const options = (await prettier.resolveConfig(file)) ?? {};
  return [
    file,
    await prettier.format(refusedFile(cases.filter(refusalOf)), {
      ...options,
      filepath: file,
    }),
  ];
}

function sample(cases) {
  const perEntry = {};
  return cases.filter((c) => {
    const i = (perEntry[c.entry] = (perEntry[c.entry] ?? -1) + 1);
    return inTest(c, i);
  });
}
// The test files, as [path, text].
async function testFiles(picked) {
  // (formatted as the repo formats tests; the cases are prettier-ignore'd,
  // so each stays on the line after its @ts-expect-error)
  const prettier = await import('prettier');
  const out = [];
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
    out.push([file, text]);
  }
  return out;
}
async function writeTests() {
  const cases = allCases();
  const picked = sample(cases);
  for (const [file, text] of await testFiles(picked))
    fs.writeFileSync(file, text);
  const [rfile, rtext] = await refusedText(cases);
  fs.mkdirSync(path.dirname(rfile), { recursive: true });
  fs.writeFileSync(rfile, rtext);
  console.log(
    `${cases.filter(refusalOf).length} refused cases written to ${REFUSED_FILE}`
  );
  console.log(
    `${picked.length} of ${cases.length} cases written to test/regression/stage-shape-matrix-{${FILES.map((f) => f[0]).join(',')}}.test-d.ts`
  );
}
// --verify: the committed test files are what the generator writes, and
// against this repo's src each case's error (the whole matrix, not only the
// test files' sample) has the sentence EXPECT gives (no error for a control
// or a known case). Needs no 1.x checkout.
async function verify() {
  const cases = allCases();
  const picked = sample(cases);
  const stale = [];
  for (const [file, text] of [
    ...(await testFiles(picked)),
    await refusedText(cases),
  ])
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text)
      stale.push(path.relative(root, file));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-shape-matrix-'));
  const br = await typeCheck(dir, 'here', path.join(root, 'src'), cases);
  fs.rmSync(dir, { recursive: true, force: true });
  const bad = [];
  for (const c of cases) {
    const want = expected(c);
    const r = br[c.id];
    if (want === null && r.rejected)
      bad.push(
        `${c.id}: expected no error, got ${JSON.stringify(r.text.slice(0, 400))}`
      );
    else if (want !== null && !r.rejected)
      bad.push(`${c.id}: expected ${JSON.stringify(want)}, got no error`);
    else if (want !== null && !matches(want, r.text))
      bad.push(
        `${c.id}: expected ${JSON.stringify(want)}, got ${JSON.stringify(r.text.slice(0, 400))}`
      );
  }
  for (const f of stale)
    console.log(
      `${f} is not what the generator writes: run node scripts/gen-stage-shape-matrix.mjs`
    );
  for (const x of bad) console.log(x);
  console.log(
    `${cases.length} cases checked: ${bad.length} not as EXPECT says, ${stale.length} stale test files`
  );
  process.exitCode = bad.length + stale.length ? 1 : 0;
}

// ---- --check-against --------------------------------------------------------
// (1.x's HTPipe takes at most 8 arguments and no etag in a fragment, so
// its goodAll is built another way: the same stages, with the etag added
// afterwards. Same line count, so the cases' lines don't move.)
const preambleFor = (main) =>
  main
    ? PREAMBLE.replace(
        /const goodAll = HTPipe\(\n(?:.*\n){9}\);/,
        (m) =>
          `const goodAll = Object.assign(HTPipe(HTPipe(Amb, Inp, San, Pre),${'\n'.repeat(m.split('\n').length - 2)}HTPipe({ loadResources: () => ({ doc: { n: 1 } }) }, Fin, Exec, Red)), { etag: () => 'v1' });`
      )
    : PREAMBLE;
// (in up to 4 tsc processes at once, a part of the cases each)
async function typeCheck(dir, name, srcDir, cases, main = false) {
  const jobs = Math.min(4, os.availableParallelism());
  const size = Math.ceil(cases.length / jobs) || 1;
  const parts = [];
  for (let j = 0; j * size < cases.length; j++)
    parts.push(
      typeCheckPart(
        dir,
        `${name}-${j}`,
        srcDir,
        cases.slice(j * size, (j + 1) * size),
        main
      )
    );
  return Object.assign({}, ...(await Promise.all(parts)));
}
async function typeCheckPart(dir, name, srcDir, cases, main) {
  const lines = (IMPORTS('hipthrusts', main) + preambleFor(main)).split('\n');
  const first = lines.length; // 1-based line of the first case
  const file = path.join(dir, `cases-${name}.ts`);
  fs.writeFileSync(
    file,
    lines.join('\n') +
      cases.map((c) => (main ? c.mainCode : c.code)).join('\n') +
      '\n'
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
    ({ stdout: out } = await promisify(execFile)(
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
    ));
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

async function check(mainSrc, update, only) {
  const cases = allCases().filter((c) => !only || only.test(c.id));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stage-shape-matrix-'));
  console.log(
    `${cases.length} cases; type-checking against ${mainSrc} and ${path.join(root, 'src')} (${dir})`
  );
  const mn = await typeCheck(dir, 'main', path.resolve(mainSrc), cases, true);
  const br = await typeCheck(dir, 'here', path.join(root, 'src'), cases);
  const lost = [];
  const ctrl = [];
  const wrong = [];
  const neither = [];
  const record = {};
  for (const c of cases) {
    const m = mn[c.id].rejected;
    const b = br[c.id].rejected;
    const known = knownOf(c);
    if (!m) {
      const key = `${c.entry}/${c.kind}`;
      record[key] =
        `${record[key] ? record[key] + ' ' : ''}${c.shape}/${c.defect}`;
    }
    const want = expected(c);
    if (isRefusedControl(c)) {
      // (refused: its refusal's sentence, or it was revived)
      if (!b || !matches(want, br[c.id].text))
        wrong.push(
          `${c.id}: expected the refusal ${JSON.stringify(want)}, got ${b ? JSON.stringify(br[c.id].text.slice(0, 400)) : 'no error (revived? delete the refusal)'}`
        );
      continue;
    }
    if (isControl(c)) {
      if (b) ctrl.push(`${c.id}: ${br[c.id].text.split('\n')[0]}`);
      continue;
    }
    if (m && !b && !known) lost.push(c.id);
    if (!m && !b && c.defect !== 'any-value')
      neither.push(`${c.id}${known ? '' : ' (NEW)'}`);
    if (want === null ? b : !b || !matches(want, br[c.id].text))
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
  // (MAIN_ACCEPTS records the trailing entry as finishPipe)
  const drift = cases.filter(
    (c) =>
      (c.entry !== 'trailing' || TRAIL === 'finishPipe') &&
      mainAccepts(c.id) !== !mn[c.id].rejected
  );
  show(
    '5. 1.x verdicts that differ from MAIN_ACCEPTS',
    drift.map(
      (c) => `${c.id}: 1.x ${mn[c.id].rejected ? 'rejects' : 'accepts'}`
    )
  );
  const counts = {
    cases: cases.length,
    controls: cases.filter(isControl).length,
    rejectedBy1x: cases.filter((c) => mn[c.id].rejected).length,
    rejectedHere: cases.filter((c) => br[c.id].rejected).length,
  };
  console.log(`\n${JSON.stringify(counts)}`);
  if (argv.includes('--update-split')) {
    const rec = {};
    for (const c of cases) {
      if (isControl(c) && !splitRefusal(c)) continue;
      const b = br[c.id];
      const want = c.id in SPLIT_EXPECT ? undefined : expected(c);
      const fits =
        want === undefined
          ? false
          : want === null
            ? !b.rejected
            : b.rejected && matches(want, b.text);
      if (fits && !(c.id in SPLIT_EXPECT)) continue;
      if (!b.rejected) {
        // (a refused control whose union TypeScript reduces compiles: null)
        if (!knownOf(c) && !isControl(c)) continue; // (reported as 3 or 4 above)
        rec[c.id] = null;
        continue;
      }
      const m = /hipthrusts: ((?:[^"\\]|\\.)*?)"/.exec(b.text);
      rec[c.id] = m
        ? JSON.parse(`"${m[1]}"`).replace(/\.\.\.$/, '')
        : b.text
            .split('\n')[0]
            .replace(/^TS\d+ /, '')
            .slice(0, 120);
    }
    const text = fs.readFileSync(self, 'utf8');
    const body = Object.entries(rec)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`)
      .join('\n');
    fs.writeFileSync(
      self,
      text.replace(
        /(\/\/ BEGIN SPLIT_EXPECT\n)[\s\S]*(\/\/ END SPLIT_EXPECT)/,
        `$1// prettier-ignore\nconst SPLIT_EXPECT = {\n${body}\n};\n$2`
      )
    );
    console.log(`SPLIT_EXPECT rewritten: ${Object.keys(rec).length} cases`);
  }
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

const at = argv.indexOf('--check-against');
if (TRAIL !== 'finishPipe' && at < 0 && !argv.includes('--list')) {
  console.error(
    '--trailing goes with --check-against or --list (the test files are written with finishPipe)'
  );
  process.exit(2);
}
if (argv.includes('--list')) {
  // (each case's id and code, for debugging: --list [--only <regex>])
  const o = argv.indexOf('--only');
  for (const c of allCases())
    if (o < 0 || new RegExp(argv[o + 1]).test(c.id))
      console.log(
        `${c.id}${refusalOf(c) ? ` (refused: ${refusalOf(c)})` : ''}\n  ${c.code}`
      );
} else if (argv.includes('--verify')) {
  await verify();
} else if (at >= 0) {
  if (!argv[at + 1]) {
    console.error(
      'usage: node scripts/gen-stage-shape-matrix.mjs --check-against <main-src> [--update]'
    );
    process.exit(2);
  }
  const o = argv.indexOf('--only');
  if (o >= 0 && argv.includes('--update')) {
    console.error('--update needs the whole matrix: leave out --only');
    process.exit(2);
  }
  if (TRAIL !== 'finishPipe' && argv.includes('--update')) {
    console.error('--update records finishPipe: leave out --trailing');
    process.exit(2);
  }
  await check(
    argv[at + 1],
    argv.includes('--update'),
    o >= 0 ? new RegExp(argv[o + 1]) : null
  );
} else {
  await writeTests();
}
