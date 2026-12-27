// The case grammar: a seeded generator of small handlers. A case is a
// structure (fragments of stages, an optional trailing handler, an
// optional spread override, declarations) whose code is a list of "parts":
//   string                       code as written
//   { v: T }                     a value of type T: `v<T>()` for tsc; for the
//                                runtime, a site whose value the oracle
//                                selects among T's branches (types.inh)
//   { ty: T }                    a type, written out
//   { fn: Fn }                   a function (a stage, a helper's projector,
//                                a responseMeta): for the runtime, wrapped so
//                                its context parameter is checked against
//                                the type it declares (or, unannotated, the
//                                types its body pins its reads to)
//   { zin: { schema, model } }   SanitizeInputsWithZod(schema), whose input
//                                the oracle selects among model's branches
// Each case is built from one to three "scenarios": a provider of a key and
// a reader of it (in some slot: the context, ctx.ambient, ctx.inputs, an
// extractor's or sanitizer's or redactor's input, execute's output), each
// in one of many forms, placed before or after each other, in the same or
// another stage kind. Filler stages then make the handler complete.
import { rngFor } from './rng.mjs';
import * as T from './types.mjs';

export const LIFECYCLE = [
  'extractAmbient',
  'extractInputs',
  'sanitizeInputs',
  'preAuthorize',
  'loadResources',
  'finalAuthorize',
  'etag',
  'execute',
  'redactResponse',
  'responseMeta',
];
export const REQUIRED = [
  'sanitizeInputs',
  'preAuthorize',
  'finalAuthorize',
  'execute',
  'redactResponse',
];
const TRAILING_KINDS = new Set([
  'preAuthorize',
  'loadResources',
  'finalAuthorize',
  'etag',
  'execute',
  'redactResponse',
  'responseMeta',
]);
const AUTH = new Set(['preAuthorize', 'finalAuthorize']);
export const order = (k) => LIFECYCLE.indexOf(k);

// Every feature the grammar can put in a case (for --only, and the report).
export const FEATURES = [
  // composition
  'composed-extractor',
  'composed-sanitizer',
  'composed-redactor',
  'same-kind',
  'cross-kind',
  'reader-before-provider',
  'nested-htpipe',
  'trailing',
  'spread-override',
  'cond-fragment',
  'const-fragment',
  'maybe-stage',
  'union-fn',
  'any-stage',
  'handwritten',
  'shadow',
  'multi-scenario',
  // provider results
  'res-plain',
  'res-nested',
  'res-optional',
  'res-undef-value',
  'res-partial-union',
  'res-du',
  'res-falsy-string',
  'res-falsy-number',
  'res-falsy-boolean',
  'res-or-undefined',
  'res-or-null',
  'res-or-true',
  'res-promise',
  'res-index',
  'res-obj-index',
  'res-pattern-index',
  'res-record-keys',
  'res-array',
  'res-class',
  'zod-object',
  'zod-du',
  'zod-union',
  'zod-or',
  'zod-optional',
  'zod-loose',
  'zod-record',
  'zod-pojo',
  'to-literal',
  'to-union-var',
  'to-factory-union',
  'to-template',
  'to-string-key',
  'fromto',
  'fromto-annotated',
  // readers
  'reader-required',
  'reader-optional-safe',
  'reader-optional-unsafe',
  'reader-undef',
  'reader-same-type',
  'reader-union-ctx',
  'reader-unknown',
  'reader-any-value',
  'reader-any',
  'reader-index',
  'reader-index-any',
  'reader-inline',
  'reader-from-helper',
  'reader-nested-optional',
  'reader-wrong-type',
  // slots
  'slot-ctx',
  'slot-ambient',
  'slot-inputs',
  'slot-extract-chain',
  'slot-xinputs',
  'slot-sanitize-chain',
  'slot-exec',
  'slot-redact-chain',
  'slot-response',
  'etag',
  'responseMeta',
];

// ---- value types ------------------------------------------------------------
const User = T.obj([
  ['id', T.S],
  ['role', T.or(T.lit('admin'), T.lit('member'))],
]);
const Doc = T.obj([
  ['n', T.N],
  ['locked', T.B, true],
]);
const Role = T.or(T.lit('admin'), T.lit('member'));
const VALUES = [
  [5, T.B],
  [2, T.S],
  [1, T.N],
  [2, Role],
  [2, User],
  [2, Doc],
  [1, T.arr(T.S)],
];

const KEYS = {
  ctx: ['blocked', 'principal', 'doc', 'scope', 'suspended', 'flag_a'],
  ambient: ['readOnly', 'user', 'tenant', 'flag_a'],
  inputs: ['dryRun', 'note', 'flag_a'],
  chain: ['tenant', 'q', 'flag_a'],
  exec: ['body', 'title', 'flag_a'],
};

// ---- part helpers -------------------------------------------------------------
const v = (t) => ({ v: t });
const ty = (t) => ({ ty: t });

// A context path as code ('c' + ['ambient', 'readOnly'] -> c.ambient.readOnly).
const pathCode = (base, path) =>
  base +
  path
    .map((k) =>
      /^[A-Za-z_$][\w$]*$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`
    )
    .join('');

// A deny-check over a value read at `p` (code), typed vt, optional or not,
// written safely (denies when missing) or not.
function decide(p, vt, optional, safe) {
  const base = vt.t === 'ref' || vt.t === 'zinf' ? vt.model : vt;
  switch (base.t) {
    case 'bool':
      return optional && safe ? `${p} === false` : `!${p}`;
    case 'str':
    case 'tpl':
      return optional && safe
        ? `${p} !== undefined && ${p} !== 'blocked'`
        : `${p} !== 'blocked'`;
    case 'num':
      return optional
        ? safe
          ? `${p} === 0`
          : `!((${p} ?? 0) > 3)`
        : `!(${p} > 3)`;
    case 'or':
      if (base.m.every((m) => m.t === 'lit'))
        return optional && safe
          ? `${p} === ${JSON.stringify(base.m[0].v).replace(/"/g, "'")}`
          : `${p} !== ${JSON.stringify(base.m[base.m.length - 1].v).replace(/"/g, "'")}`;
      return optional && safe ? `${p} !== undefined` : `!!${p} || true`;
    case 'obj':
      if (base.p.some((x) => x.n === 'role'))
        return optional
          ? safe
            ? `!!${p} && ${p}.role === 'admin'`
            : `${p}?.role !== 'member'`
          : `${p}.role === 'admin'`;
      if (base.p.some((x) => x.n === 'locked'))
        return optional
          ? safe
            ? `!!${p} && !${p}.locked`
            : `!${p}?.locked`
          : `!${p}.locked`;
      return optional && safe ? `${p} !== undefined` : `!!${p}`;
    case 'arr':
      return optional
        ? safe
          ? `!!${p} && ${p}.length === 0`
          : `!${p}?.length`
        : `${p}.length === 0`;
    case 'cls':
      return optional && safe ? `${p} !== undefined` : `!!${p}`;
    default:
      return `!${p}`;
  }
}

// ---- the generator ------------------------------------------------------------
export function generateCase(seed, index, opts = {}) {
  const tries = opts.only ? 400 : 1;
  for (let attempt = 0; attempt < tries; attempt++) {
    const r = rngFor(seed, attempt ? `${index}/${attempt}` : index);
    const c = new Gen(
      r,
      attempt ? `${seed}-${index}.${attempt}` : `${seed}-${index}`
    ).build(opts);
    if (!opts.only || c.feats.includes(opts.only)) return c;
  }
  return null;
}

class Gen {
  constructor(r, id) {
    this.r = r;
    this.id = id;
    this.feats = new Set();
    this.decls = [];
    this.stages = []; // in author order
    this.nfn = 0;
    this.ndecl = 0;
    this.usedKeys = new Set();
    this.flags = 0;
  }
  feat(...f) {
    for (const x of f) this.feats.add(x);
  }
  name(prefix) {
    return `${prefix}${this.ndecl++}`;
  }
  // a boolean the oracle selects (a const in the case, for cond fragments
  // and maybe-stages)
  flag(structural = true) {
    const n = `flag${this.flags++}`;
    this.decls.push({
      name: n,
      parts: [`const ${n} = `, v(T.B), ';'],
      // a conditional fragment's or a maybe-stage's flag: the types check
      // each value of it on its own (a union-typed fragment member by
      // member; a stage that may be undefined isn't counted as provided)
      structural,
    });
    return n;
  }
  fn(spec) {
    return { fn: { id: `f${this.nfn++}`, ...spec } };
  }

  build(opts) {
    const r = this.r;
    const n = r.wpick([
      [6, 1],
      [3, 2],
      [1, 3],
    ]);
    if (n > 1) this.feat('multi-scenario');
    for (let i = 0; i < n; i++) this.scenario(opts);
    this.fill();
    return this.assemble();
  }

  pickValue() {
    return this.r.wpick(VALUES);
  }
  pickKey(slot) {
    const pool = KEYS[slot].filter((k) => !this.usedKeys.has(`${slot}:${k}`));
    const k = this.r.pick(pool.length ? pool : KEYS[slot]);
    this.usedKeys.add(`${slot}:${k}`);
    return k;
  }

  scenario(opts) {
    const r = this.r;
    const slot = opts.slot
      ? opts.slot
      : r.wpick([
          [10, 'ctx'],
          [4, 'ambient'],
          [4, 'inputs'],
          [2, 'extract-chain'],
          [2, 'xinputs'],
          [2, 'sanitize-chain'],
          [2, 'exec'],
          [1, 'redact-chain'],
          [1, 'response'],
        ]);
    this.feat(`slot-${slot}`);
    switch (slot) {
      case 'ctx':
        return this.ctxScenario();
      case 'ambient':
        return this.ambientScenario();
      case 'inputs':
        return this.inputsScenario();
      case 'extract-chain':
      case 'xinputs':
        return this.chainScenario(slot);
      case 'sanitize-chain':
        return this.sanChainScenario();
      case 'exec':
      case 'response':
        return this.execScenario(slot);
      case 'redact-chain':
        return this.redChainScenario();
    }
  }

  // ---- provider results ------------------------------------------------------
  // A result type that has key k (of type vt) in some form, for a stage of
  // `kind` providing into slot. Returns { t, parts?, feats }, where parts
  // (when set) is an expression whose type is inferred (`x && { … }`).
  resultFor(kind, k, vt, { slot = 'ctx', allowIndex = true } = {}) {
    const r = this.r;
    const other = T.obj([['other', T.S]]);
    const forms = [
      [8, 'plain'],
      [2, 'nested'],
      [3, 'optional'],
      [2, 'undef-value'],
      [4, 'partial-union'],
      [3, 'du'],
      [6, 'falsy'],
      [4, 'or-undefined'],
      [1, 'or-null'],
      [AUTH.has(kind) ? 3 : 0, 'or-true'],
      [allowIndex ? 2 : 0, 'index'],
      [allowIndex ? 2 : 0, 'obj-index'],
      [allowIndex && k.startsWith('flag_') ? 6 : 0, 'pattern-index'],
      [2, 'record-keys'],
      [kind === 'loadResources' ? 1 : 0, 'array'],
      [slot === 'ctx' && kind === 'loadResources' ? 2 : 0, 'class'],
    ];
    const form = r.wpick(forms);
    this.feat(`res-${form}`);
    const one = T.obj([[k, vt]]);
    switch (form) {
      case 'plain':
        return {
          t: r.chance(0.4)
            ? T.obj([
                [k, vt],
                ['extra', T.S],
              ])
            : one,
        };
      case 'nested':
        return {
          t: T.obj([
            [k, vt],
            ['meta', T.obj([['at', T.N]])],
          ]),
        };
      case 'optional':
        return { t: T.obj([[k, vt, true]]) };
      case 'undef-value':
        return { t: T.obj([[k, T.or(vt, T.U)]]) };
      case 'partial-union':
        return { t: T.or(one, r.chance(0.5) ? T.obj([]) : other) };
      case 'du':
        return {
          t: T.or(
            T.obj([
              ['kind', T.lit('a')],
              [k, vt],
            ]),
            T.obj([['kind', T.lit('b')]])
          ),
        };
      case 'falsy': {
        const x = r.pick([
          ['string', T.S],
          ['number', T.N],
          ['boolean', T.B],
        ]);
        this.feats.delete('res-falsy');
        this.feat(`res-falsy-${x[0]}`);
        return {
          t: T.or(x[1], one),
          parts: [v(x[1]), ' && { ', `${k}: `, v(vt), ' }'],
        };
      }
      case 'or-undefined':
        return { t: T.or(one, T.U) };
      case 'or-null':
        return { t: T.or(one, T.NUL) };
      case 'or-true':
        return { t: T.or(one, T.TRUE) };
      case 'index':
        return { t: T.obj([], { key: 'string', v: vt, form: 'record' }) };
      case 'obj-index':
        return {
          t: T.obj([['extra', vt]], { key: 'string', v: vt }),
        };
      case 'pattern-index':
        return {
          t: T.obj([], {
            key: k.slice(0, k.indexOf('_') + 1),
            v: vt,
            form: 'record',
          }),
        };
      case 'record-keys':
        return { t: T.rec([k, 'other'], vt) };
      case 'array':
        return { t: T.arr(one) };
      case 'class': {
        const name = this.name('Acct');
        const asGetter = r.chance(0.6);
        const t = T.cls(
          name,
          asGetter ? [['n', T.N]] : [[k, vt]],
          asGetter ? [[k, vt]] : []
        );
        this.decls.push({ name, parts: [T.classDecl(t)] });
        return { t };
      }
    }
  }

  // ---- readers -----------------------------------------------------------------
  // How a stage reads key k of slot (path under the context: [] for a top
  // level key, ['ambient'] / ['inputs'] one level down); the declared type
  // of the value is vt (the provider's), possibly changed. Returns
  // { decl: T | null, pins, body(prefix) -> decision code, feats }.
  readerFor(kind, slot, k, vt, provided) {
    const r = this.r;
    const nested = slot === 'ambient' || slot === 'inputs' ? [slot] : [];
    const form = r.wpick([
      [12, 'required'],
      [5, 'optional-safe'],
      [5, 'optional-unsafe'],
      [2, 'undef'],
      [provided && nested.length ? 4 : provided ? 2 : 0, 'same-type'],
      [nested.length ? 0 : 2, 'union-ctx'],
      [1, 'unknown'],
      [1, 'any-value'],
      [1, 'any'],
      [nested.length ? 1 : 2, 'index'],
      [nested.length ? 0 : 1, 'index-any'],
      [kind === 'responseMeta' ? 0 : 4, 'inline'],
      [
        nested.length ||
        ![
          'preAuthorize',
          'loadResources',
          'finalAuthorize',
          'execute',
        ].includes(kind)
          ? 0
          : 2,
        'from-helper',
      ],
      [nested.length ? 3 : 0, 'nested-optional'],
    ]);
    // the value type it declares: the provider's, or (sometimes) another
    let rvt = vt;
    if (r.chance(0.12) && !['any', 'index-any', 'same-type'].includes(form)) {
      rvt = this.pickValue();
      if (JSON.stringify(rvt) !== JSON.stringify(vt))
        this.feat('reader-wrong-type');
    }
    this.feat(`reader-${form}`);
    const wrap = (inner) =>
      nested.length ? T.obj([[nested[0], inner]]) : inner;
    const p = pathCode('c', [...nested, k]);
    const opt = form === 'optional-safe' || form === 'optional-unsafe';
    const safe = form === 'optional-safe';
    switch (form) {
      case 'required':
        return { decl: wrap(T.obj([[k, rvt]])), d: decide(p, rvt, false) };
      case 'optional-safe':
      case 'optional-unsafe':
        return {
          decl: wrap(T.obj([[k, rvt, true]])),
          d: decide(p, rvt, opt, safe),
        };
      case 'undef':
        return {
          decl: wrap(T.obj([[k, T.or(rvt, T.U)]])),
          d: decide(p, rvt, true, r.chance(0.5)),
        };
      case 'same-type': {
        // the provider's own type, declared for the whole slot value (for
        // a top-level key: the context is the provider's result type)
        const pt = provided;
        const ok = T.keyType(pt, k);
        return {
          decl: nested.length ? T.obj([[nested[0], pt]]) : pt,
          d:
            pt.t === 'or' || (pt.t === 'zinf' && pt.model.t === 'or')
              ? `${T.admitsUndef(pt) ? `${pathCode('c', nested)} !== undefined && ` : ''}'${k}' in ${pathCode('c', nested)} ? ${decide(p, ok ?? rvt, false)} : false`
              : decide(p, ok ?? rvt, false),
        };
      }
      case 'union-ctx':
        return {
          decl: T.or(T.obj([[k, rvt]]), T.obj([['other', T.S]])),
          d: `'${k}' in c ? ${decide(p, rvt, false)} : false`,
        };
      case 'unknown':
        return { decl: wrap(T.obj([[k, T.UNK]])), d: `!${p}` };
      case 'any-value':
        return { decl: wrap(T.obj([[k, T.ANY]])), d: `!${p}` };
      case 'any':
        // (an any-typed context opts out of the checks: read it the way
        // code that opts out must, defensively)
        return {
          decl: T.ANY,
          d: `!${pathCode('c', [...nested, k]).replace(/\./g, '?.')}`,
        };
      case 'index':
        return {
          decl: wrap(T.obj([], { key: 'string', v: rvt, form: 'record' })),
          d: decide(p, rvt, true, false),
          index: true,
        };
      case 'index-any':
        return {
          decl: T.obj([], { key: 'string', v: T.ANY, form: 'record' }),
          d: `!${p}`,
          index: true,
        };
      case 'inline': {
        // unannotated: the body pins what it reads to a type, so the reader
        // compiles only if the context the types give it has that type
        const optPin = r.chance(0.5);
        return {
          decl: null,
          pins: [
            { path: p, t: optPin ? T.or(rvt, T.U) : rvt, rel: [...nested, k] },
          ],
          d: decide('r0', rvt, optPin, r.chance(0.5)),
        };
      }
      case 'from-helper':
        return { from: true, decl: rvt, d: decide('x', rvt, false) };
      case 'nested-optional':
        return {
          decl: wrap(
            T.obj([
              ['reqId', T.S],
              [k, rvt, true],
            ])
          ),
          d: decide(p, rvt, true, r.chance(0.5)),
        };
    }
    return { decl: wrap(T.obj([[k, rvt]])), d: decide(p, rvt, false) };
  }

  // A stage of `kind` that reads (reader spec rd), returning `ret` parts
  // (its contribution) when it passes. auth: an authorizer whose decision
  // is rd.d (deny-check over what it reads).
  readerStage(kind, rd, retParts, slotParam = 'ctx') {
    const auth = AUTH.has(kind);
    const body =
      auth && rd.d
        ? retParts
          ? [`${rd.d} && `, ...retParts]
          : [rd.d]
        : retParts || ['true'];
    const meta = {
      slot: slotParam,
      auth,
      presence: slotParam === 'ctx',
      index: !!rd.index,
    };
    if (rd.from) {
      // FinalAuthorizeFrom('k', (x: V) => …): the projector reads ctx[k]
      return null;
    }
    const param = rd.decl
      ? { name: 'c', decl: rd.decl, reader: meta }
      : { name: 'c', decl: null, pins: rd.pins, reader: meta };
    if (kind === 'redactResponse') {
      return this.fn({
        kind,
        params: [{ name: 'u', decl: T.UNK }, param],
        body,
      });
    }
    return this.fn({ kind, params: [param], body });
  }

  // ---- the context slot --------------------------------------------------------
  ctxScenario() {
    const r = this.r;
    const k = this.pickKey('ctx');
    let vt = this.pickValue();
    const pkind = r.wpick([
      [3, 'preAuthorize'],
      [5, 'loadResources'],
      [3, 'finalAuthorize'],
    ]);
    const viaTo = r.chance(0.25);
    // an authorize helper's projector returns a boolean or an object (any
    // other truthy value denies at runtime, and the types refuse it)
    // (and a *To helper's projector an object: its constraint)
    if (
      viaTo &&
      !(['obj', 'arr'].includes(vt.t) || (AUTH.has(pkind) && vt.t === 'bool'))
    )
      vt = r.pick(AUTH.has(pkind) ? [T.B, User, Doc] : [User, Doc]);
    let prov;
    if (viaTo) prov = this.toProvider(pkind, k, vt);
    else prov = this.plainProvider(pkind, k, vt);

    // placement of the reader
    const placement = r.wpick([
      [8, 'after'],
      [2, 'before'],
    ]);
    const kinds =
      placement === 'after'
        ? LIFECYCLE.filter(
            (x) =>
              order(x) >= order(pkind) &&
              x !== 'extractAmbient' &&
              x !== 'extractInputs' &&
              x !== 'sanitizeInputs'
          )
        : LIFECYCLE.filter(
            (x) => order(x) <= order(pkind) && order(x) >= order('preAuthorize')
          );
    const rkind = r.wpick(
      kinds.map((x) => [
        AUTH.has(x) ? 5 : x === pkind ? 3 : x === 'responseMeta' ? 1 : 2,
        x,
      ])
    );
    if (placement === 'before') this.feat('reader-before-provider');
    if (rkind === pkind) this.feat('same-kind');
    else this.feat('cross-kind');

    // a shadowing second provider of the same key with another type
    let shadow = null;
    if (r.chance(0.12)) {
      const skind = r.pick(
        ['preAuthorize', 'loadResources', 'finalAuthorize'].filter(
          (x) => order(x) >= order(pkind)
        )
      );
      const svt = r.pick([T.S, T.N, User, T.B].filter((x) => x !== vt));
      shadow = this.plainProvider(skind, k, svt, { simple: true });
      this.feat('shadow');
    }

    const rd = this.readerFor(rkind, 'ctx', k, vt, prov.t);
    const rstage = this.makeReader(rkind, rd, k);
    const ordered =
      placement === 'after' ? [prov.stage, rstage] : [rstage, prov.stage];
    if (shadow) ordered.splice(placement === 'after' ? 1 : 2, 0, shadow.stage);
    this.stages.push(...ordered);
  }

  // A stage `kind` returning a result with key k.
  plainProvider(kind, k, vt, { simple = false } = {}) {
    const r = this.r;
    const res = simple ? { t: T.obj([[k, vt]]) } : this.resultFor(kind, k, vt);
    const async =
      kind !== 'preAuthorize' &&
      (r.chance(0.25) || res.t.t === 'prom') &&
      !res.parts;
    if (async) this.feat('res-promise');
    const body = res.parts ? res.parts : [v(res.t)];
    const annotate = !res.parts && r.chance(0.5);
    const f = this.fn({
      kind,
      async,
      params: [],
      ret: annotate ? (async ? T.prom(res.t) : res.t) : null,
      body,
    });
    return { t: res.t, stage: this.stage(kind, f) };
  }

  // A *To helper stage storing the projector's value under a key.
  toProvider(kind, k, vt) {
    const r = this.r;
    const helper = {
      preAuthorize: 'PreAuthorizeTo',
      loadResources: 'LoadResourcesTo',
      finalAuthorize: 'FinalAuthorizeTo',
    }[kind];
    const fromTo = r.chance(0.2);
    if (fromTo) this.feat('fromto');
    const keyForm = r.wpick([
      [3, 'literal'],
      [3, 'union-var'],
      [4, 'factory-union'],
      [k.startsWith('flag_') ? 6 : 1, 'template'],
      [1, 'string-key'],
    ]);
    this.feat(`to-${keyForm}`);
    // the projector: reads nothing (or the inputs, for FromTo) and returns
    // the value (an authorizer's: the value, or false to deny)
    const pv = AUTH.has(kind) && r.chance(0.5) ? T.or(vt, T.FALSE) : vt;
    // (a *FromTo projector's parameter is typed unknown on every target, as
    // tsc can't infer the context from TContextIn[TWhereToLook]: an
    // annotated one is a known refusal, kept rare)
    const fromToAnnotated = fromTo && r.chance(0.1);
    if (fromToAnnotated) this.feat('fromto-annotated');
    const projParams = fromTo
      ? [{ name: 'x', decl: fromToAnnotated ? T.obj([['id', T.S]]) : T.UNK }]
      : [{ name: 'c', decl: T.obj([['inputs', T.obj([['id', T.S]])]]) }];
    const proj = this.fn({
      kind: `${kind}:projector`,
      async: kind !== 'preAuthorize' && r.chance(0.3),
      params: projParams,
      body: [v(pv)],
    });
    const call = (keyParts) =>
      fromTo
        ? [
            `${helper.replace('To', 'FromTo')}('inputs', `,
            proj,
            ', ',
            ...keyParts,
            ')',
          ]
        : [`${helper}(`, proj, ', ', ...keyParts, ')'];
    let frag;
    let storedKeys;
    switch (keyForm) {
      case 'literal':
        frag = call([`'${k}'`]);
        storedKeys = [k];
        break;
      case 'union-var': {
        const n = this.name('which');
        this.decls.push({
          name: n,
          parts: [`const ${n} = `, v(T.or(T.lit(k), T.lit('other'))), ';'],
        });
        frag = call([n]);
        storedKeys = [k, 'other'];
        break;
      }
      case 'factory-union':
      case 'template':
      case 'string-key': {
        const n = this.name('mk');
        const kt =
          keyForm === 'factory-union'
            ? T.or(T.lit(k), T.lit('other'))
            : keyForm === 'template'
              ? T.tpl(
                  k.includes('_') ? k.slice(0, k.indexOf('_') + 1) : 'flag_'
                )
              : T.S;
        const arg =
          keyForm === 'factory-union'
            ? this.r.chance(0.6)
              ? 'other'
              : k
            : keyForm === 'template'
              ? this.r.chance(0.7)
                ? `${kt.pre}zz`
                : k.startsWith(kt.pre)
                  ? k
                  : `${kt.pre}zz`
              : this.r.chance(0.5)
                ? 'zz'
                : k;
        this.decls.push({
          name: n,
          parts: [
            `const ${n} = (key: `,
            ty(kt),
            ') => ',
            ...call(['key']),
            ';',
          ],
        });
        if (keyForm === 'factory-union') {
          // called with a value of the union type (the oracle tries each
          // member), so a reader the types refuse for its absence can get
          // it absent
          const w = this.name('which');
          this.decls.push({ name: w, parts: [`const ${w} = `, v(kt), ';'] });
          frag = [`${n}(${w})`];
          storedKeys = [k, 'other'];
        } else {
          frag = [`${n}('${arg}')`];
          storedKeys = [arg];
        }
        break;
      }
    }
    const t = T.obj([[k, vt]]);
    return {
      t,
      storedKeys,
      stage: { kind, helperFrag: frag, tags: [`to:${keyForm}`] },
    };
  }

  // The reader stage for a reader spec (a plain stage, or a *From helper,
  // or a responseMeta).
  makeReader(kind, rd, k) {
    const auth = AUTH.has(kind);
    if (rd.from) {
      const helper = `${kind[0].toUpperCase()}${kind.slice(1)}From`;
      const f = this.fn({
        kind: `${kind}:projector`,
        params: [
          {
            name: 'x',
            decl: rd.decl,
            reader: { slot: 'value', auth, presence: false },
          },
        ],
        body: auth ? [rd.d] : [v(T.obj([['seen', T.B]]))],
      });
      return {
        kind,
        helperFrag: [`${helper}('${k}', `, f, ')'],
        tags: ['from'],
      };
    }
    let ret = null;
    if (kind === 'loadResources') ret = [v(T.obj([['seen', T.B]]))];
    if (kind === 'etag') ret = [v(T.or(T.lit('v1'), T.U))];
    if (kind === 'execute') ret = [v(T.obj([['ok', T.B]]))];
    if (kind === 'redactResponse') ret = [v(T.obj([['ok', T.B]]))];
    if (kind === 'responseMeta') ret = ['({ status: 200 })'];
    if (auth && this.r.chance(0.2)) ret = [v(T.obj([['seenBy', T.S]]))];
    if (kind === 'etag') this.feat('etag');
    if (kind === 'responseMeta') this.feat('responseMeta');
    const f = this.readerStage(kind, rd, ret);
    return this.stage(kind, f);
  }

  stage(kind, f) {
    return { kind, value: [f] };
  }

  // ---- ctx.ambient -------------------------------------------------------------
  ambientScenario() {
    const r = this.r;
    const k = this.pickKey('ambient');
    const vt = this.pickValue();
    const prov = this.extractorProvider('extractAmbient', k, vt);
    const composed = r.chance(0.6);
    const other = this.fn({
      kind: 'extractAmbient',
      params: [{ name: 'raw', decl: T.UNK }],
      body: [v(T.obj([['reqId', T.S]]))],
    });
    const stages = [prov.stage];
    if (composed) {
      this.feat('composed-extractor', 'same-kind');
      const os = this.stage('extractAmbient', other);
      if (r.chance(0.5)) stages.push(os);
      else stages.unshift(os);
    }
    const rkind = r.wpick([
      [5, 'preAuthorize'],
      [2, 'loadResources'],
      [4, 'finalAuthorize'],
      [1, 'execute'],
      [1, 'etag'],
    ]);
    this.feat('cross-kind');
    const rd = this.readerFor(rkind, 'ambient', k, vt, prov.t);
    stages.push(this.makeReader(rkind, rd, k));
    this.stages.push(...stages);
  }

  // extractAmbient / extractInputs returning a result with k
  extractorProvider(kind, k, vt) {
    const r = this.r;
    if (
      kind === 'extractAmbient' &&
      ['obj', 'arr'].includes(vt.t) &&
      r.chance(0.3)
    ) {
      // ExtractAmbientTo(projector, 'k'): ambient.k is the projector's value
      this.feat('to-literal');
      const f = this.fn({
        kind: `${kind}:projector`,
        params: [{ name: 'raw', decl: T.UNK }],
        body: [v(vt)],
      });
      return {
        t: T.obj([[k, vt]]),
        stage: { kind, helperFrag: ['ExtractAmbientTo(', f, `, '${k}')`] },
      };
    }
    const res = this.resultFor(kind, k, vt, { slot: 'ambient' });
    const f = this.fn({
      kind,
      params: [{ name: 'raw', decl: T.UNK }],
      ret: !res.parts && r.chance(0.5) ? res.t : null,
      body: res.parts ? res.parts : [v(res.t)],
    });
    return { t: res.t, stage: this.stage(kind, f) };
  }

  // ---- ctx.inputs --------------------------------------------------------------
  inputsScenario() {
    const r = this.r;
    const k = this.pickKey('inputs');
    const vt = this.pickValue();
    const useZod = r.chance(0.6);
    let prov;
    if (useZod) prov = this.zodSanitizer(k, vt);
    else if (['obj', 'arr'].includes(vt.t) && r.chance(0.3)) {
      this.feat('to-literal');
      const f = this.fn({
        kind: 'sanitizeInputs:projector',
        params: [{ name: 'u', decl: T.UNK }],
        body: [v(vt)],
      });
      prov = {
        t: T.obj([[k, vt]]),
        stage: {
          kind: 'sanitizeInputs',
          helperFrag: ['SanitizeInputsTo(', f, `, '${k}')`],
        },
      };
    } else {
      const res = this.resultFor('sanitizeInputs', k, vt, { slot: 'inputs' });
      const f = this.fn({
        kind: 'sanitizeInputs',
        params: [{ name: 'u', decl: T.UNK }],
        ret: !res.parts && r.chance(0.6) ? res.t : null,
        body: res.parts ? res.parts : [v(res.t)],
      });
      prov = { t: res.t, stage: this.stage('sanitizeInputs', f) };
    }
    const stages = [prov.stage];
    if (r.chance(0.15)) {
      // a pass-through sanitizer chained after it (the inputs are its output)
      this.feat('composed-sanitizer');
      const f = this.fn({
        kind: 'sanitizeInputs',
        params: [
          { name: 'u', decl: prov.t, reader: { slot: 'u', auth: false } },
        ],
        body: ['u'],
      });
      stages.push(this.stage('sanitizeInputs', f));
    }
    const rkind = r.wpick([
      [5, 'preAuthorize'],
      [2, 'loadResources'],
      [4, 'finalAuthorize'],
      [2, 'execute'],
    ]);
    const rd = this.readerFor(rkind, 'inputs', k, vt, prov.t);
    stages.push(this.makeReader(rkind, rd, k));
    if (r.chance(0.15)) {
      // PojoToValidated over the inputs, stored under a key
      this.feat('zod-pojo');
      const sn = this.name('Pojo');
      this.decls.push({
        name: sn,
        parts: [`const ${sn} = z.object({ ${k}: z.unknown() }).passthrough();`],
      });
      const kk = r.chance(0.5)
        ? `'validated'`
        : (() => {
            const n = this.name('which');
            this.decls.push({
              name: n,
              parts: [
                `const ${n} = `,
                v(T.or(T.lit('validated'), T.lit('other'))),
                ';',
              ],
            });
            return n;
          })();
      stages.push({
        kind: 'loadResources',
        helperFrag: [`PojoToValidated('inputs', ${sn}, ${kk})`],
      });
      const rd2 = {
        decl: T.obj([['validated', T.obj([[k, T.UNK]])]]),
        d: `!c.validated.${k}`,
      };
      stages.push(this.makeReader('finalAuthorize', rd2, 'validated'));
    }
    this.stages.push(...stages);
  }

  zodSanitizer(k, vt) {
    const r = this.r;
    const zvt = zodable(vt) ? vt : T.B;
    const form = r.wpick([
      [3, 'object'],
      [4, 'du'],
      [3, 'union'],
      [2, 'or'],
      [3, 'optional'],
      [3, 'loose'],
      [2, 'record'],
    ]);
    this.feat(`zod-${form}`);
    let model;
    switch (form) {
      case 'object':
        model = T.obj([
          ['id', T.S],
          [k, zvt],
        ]);
        break;
      case 'du':
        model = T.or(
          T.obj([
            ['kind', T.lit('card')],
            ['last4', T.S],
            [k, zvt, r.chance(0.5)],
          ]),
          T.obj([
            ['kind', T.lit('bank')],
            ['iban', T.S],
          ])
        );
        model.zod = 'du';
        break;
      case 'union':
      case 'or':
        model = T.or(
          T.obj([
            ['email', T.S],
            [k, zvt],
          ]),
          T.obj([['phone', T.S]])
        );
        model.zod = form === 'or' ? 'or' : 'union';
        break;
      case 'optional':
        model = T.obj([
          ['id', T.S],
          [k, zvt, true],
        ]);
        break;
      case 'loose':
        model = T.obj([
          ['id', T.S],
          [k, zvt],
        ]);
        model.loose = r.chance(0.5) ? 'looseObject' : 'passthrough';
        break;
      case 'record':
        model = r.chance(0.5)
          ? T.rec([k, 'other'], zvt)
          : T.obj([], { key: 'string', v: zvt, form: 'record' });
        break;
    }
    const sn = this.name('Body');
    this.decls.push({ name: sn, parts: [`const ${sn} = ${T.zod(model)};`] });
    const out = T.zinf(sn, T.zodOut(model));
    return {
      t: out,
      stage: {
        kind: 'sanitizeInputs',
        helperFrag: [{ zin: { schema: sn, model: T.zodOut(model) } }],
      },
    };
  }

  // ---- extractor and sanitizer inputs ---------------------------------------------
  // extract-chain: a later extractAmbient reads raw.k from an earlier one;
  // xinputs: the first sanitizer reads u.k from extractInputs.
  chainScenario(slot) {
    const r = this.r;
    const k = this.pickKey('chain');
    const vt = this.pickValue();
    const pkind =
      slot === 'xinputs'
        ? 'extractInputs'
        : r.pick(['extractAmbient', 'extractInputs']);
    const prov = this.extractorProvider(pkind, k, vt);
    const rkind = slot === 'xinputs' ? 'sanitizeInputs' : pkind;
    if (rkind === pkind) this.feat('composed-extractor', 'same-kind');
    const pname0 = rkind === 'sanitizeInputs' ? 'u' : 'raw';
    const rd = this.chainReader(k, vt, prov.t, pname0);
    const pname = rkind === 'sanitizeInputs' ? 'u' : 'raw';
    const ret =
      rkind === 'sanitizeInputs'
        ? [v(T.obj([['id', T.S]]))]
        : [v(T.obj([['seen', T.S]]))];
    const f = this.fn({
      kind: rkind,
      params: [
        rd.decl
          ? { name: pname, decl: rd.decl, reader: { slot: pname, auth: false } }
          : {
              name: pname,
              decl: null,
              pins: rd.pins,
              reader: { slot: pname, auth: false },
            },
      ],
      body: ret,
    });
    const rs = this.stage(rkind, f);
    const before = r.chance(0.15);
    if (before) this.feat('reader-before-provider');
    this.stages.push(
      ...(before && rkind === pkind ? [rs, prov.stage] : [prov.stage, rs])
    );
  }

  // A reader of an input (u / raw / unsafe): declared, optional or inline.
  chainReader(k, vt, provided, base = 'u') {
    const r = this.r;
    const form = r.wpick([
      [5, 'required'],
      [3, 'optional'],
      [2, 'same-type'],
      [2, 'inline'],
      [1, 'index'],
    ]);
    this.feat(form === 'optional' ? 'reader-optional-safe' : `reader-${form}`);
    switch (form) {
      case 'required':
        return { decl: T.obj([[k, vt]]) };
      case 'optional':
        return { decl: T.obj([[k, vt, true]]) };
      case 'same-type':
        return { decl: provided };
      case 'index':
        return { decl: T.obj([], { key: 'string', v: vt, form: 'record' }) };
      case 'inline':
        return {
          decl: null,
          pins: [
            {
              path: `${base}.${k}`,
              t: r.chance(0.5) ? T.or(vt, T.U) : vt,
              rel: [k],
            },
          ],
        };
    }
  }

  sanChainScenario() {
    const r = this.r;
    const k = this.pickKey('inputs');
    const vt = this.pickValue();
    const res = this.resultFor('sanitizeInputs', k, vt, { slot: 'inputs' });
    const left = this.fn({
      kind: 'sanitizeInputs',
      params: [{ name: 'u', decl: T.UNK }],
      ret: !res.parts && r.chance(0.5) ? res.t : null,
      body: res.parts ? res.parts : [v(res.t)],
    });
    const rd = this.chainReader(k, vt, res.t);
    const right = this.fn({
      kind: 'sanitizeInputs',
      params: [
        rd.decl
          ? { name: 'u', decl: rd.decl, reader: { slot: 'u', auth: false } }
          : {
              name: 'u',
              decl: null,
              pins: rd.pins,
              reader: { slot: 'u', auth: false },
            },
      ],
      body: [v(T.obj([['id', T.S]]))],
    });
    this.feat('composed-sanitizer', 'same-kind');
    this.stages.push(
      this.stage('sanitizeInputs', left),
      this.stage('sanitizeInputs', right)
    );
  }

  // exec: the first redactor reads unsafe.k from execute (or responseMeta
  // reads ctx.k, execute's output keys); response: responseMeta reads
  // ctx.response.k (the redactor's output).
  execScenario(slot) {
    const r = this.r;
    const k = this.pickKey('exec');
    const vt = this.pickValue();
    if (slot === 'response') {
      const res = {
        t: r.chance(0.5) ? T.obj([[k, vt]]) : T.or(T.obj([[k, vt]]), T.obj([])),
      };
      const red = this.fn({
        kind: 'redactResponse',
        params: [{ name: 'u', decl: T.UNK }],
        body: [v(res.t)],
      });
      const rd = r.chance(0.5)
        ? { decl: T.obj([['response', T.obj([[k, vt]])]]) }
        : { decl: T.obj([['response', T.obj([[k, vt, true]])]]) };
      this.feat(
        'responseMeta',
        rd.decl.p[0].t.p[0].o ? 'reader-optional-safe' : 'reader-required'
      );
      const meta = this.fn({
        kind: 'responseMeta',
        params: [
          {
            name: 'c',
            decl: rd.decl,
            reader: { slot: 'ctx', auth: false, presence: false },
          },
        ],
        body: ['({ status: 200 })'],
      });
      this.stages.push(
        this.stage('redactResponse', red),
        this.stage('responseMeta', meta)
      );
      return;
    }
    const res = this.resultFor('execute', k, vt, {
      slot: 'exec',
      allowIndex: r.chance(0.3),
    });
    const ex = this.fn({
      kind: 'execute',
      async: r.chance(0.3) && !res.parts,
      params: [],
      body: res.parts ? res.parts : [v(res.t)],
    });
    const stages = [this.stage('execute', ex)];
    const where = r.wpick([
      [5, 'redactor'],
      [2, 'responseMeta'],
      [1, 'second-execute'],
    ]);
    if (where === 'redactor') {
      const rd = this.chainReader(k, vt, res.t, 'u');
      const red = this.fn({
        kind: 'redactResponse',
        params: [
          rd.decl
            ? {
                name: 'u',
                decl: rd.decl,
                reader: { slot: 'unsafe', auth: false },
              }
            : {
                name: 'u',
                decl: null,
                pins: rd.pins,
                reader: { slot: 'unsafe', auth: false },
              },
        ],
        body: [v(T.obj([['ok', T.B]]))],
      });
      stages.push(this.stage('redactResponse', red));
    } else if (where === 'responseMeta') {
      this.feat('responseMeta');
      const opt = r.chance(0.5);
      this.feat(opt ? 'reader-optional-safe' : 'reader-required');
      const meta = this.fn({
        kind: 'responseMeta',
        params: [
          {
            name: 'c',
            decl: T.obj([[k, vt, opt]]),
            reader: { slot: 'ctx', auth: false, presence: false },
          },
        ],
        body: ['({ status: 200 })'],
      });
      stages.push(this.stage('responseMeta', meta));
    } else {
      this.feat('same-kind');
      const rd = this.readerFor('execute', 'ctx', k, vt, res.t);
      stages.push(this.makeReader('execute', rd, k));
    }
    this.stages.push(...stages);
  }

  redChainScenario() {
    const k = this.pickKey('exec');
    const vt = this.pickValue();
    const res = this.resultFor('redactResponse', k, vt, {
      slot: 'exec',
      allowIndex: false,
    });
    const left = this.fn({
      kind: 'redactResponse',
      params: [{ name: 'u', decl: T.UNK }],
      body: res.parts ? res.parts : [v(res.t)],
    });
    const rd = this.chainReader(k, vt, res.t, 'u');
    const right = this.fn({
      kind: 'redactResponse',
      params: [
        rd.decl
          ? {
              name: 'u',
              decl: rd.decl,
              reader: { slot: 'unsafe', auth: false },
            }
          : {
              name: 'u',
              decl: null,
              pins: rd.pins,
              reader: { slot: 'unsafe', auth: false },
            },
      ],
      body: [v(T.obj([['ok', T.B]]))],
    });
    this.feat('composed-redactor', 'same-kind');
    this.stages.push(
      this.stage('redactResponse', left),
      this.stage('redactResponse', right)
    );
  }

  // ---- filler: the stages a handler needs ------------------------------------------
  fill() {
    const have = new Set(this.stages.map((s) => s.kind));
    const front = [];
    const back = [];
    if (!have.has('sanitizeInputs'))
      front.push(
        this.stage(
          'sanitizeInputs',
          this.fn({
            kind: 'sanitizeInputs',
            params: [{ name: 'u', decl: T.UNK }],
            body: [v(T.obj([['id', T.S]]))],
          })
        )
      );
    if (!have.has('preAuthorize'))
      front.push(
        this.stage(
          'preAuthorize',
          this.fn({ kind: 'preAuthorize', params: [], body: ['true'] })
        )
      );
    if (!have.has('finalAuthorize'))
      back.push(
        this.stage(
          'finalAuthorize',
          this.fn({ kind: 'finalAuthorize', params: [], body: ['true'] })
        )
      );
    if (!have.has('execute'))
      back.push(
        this.stage(
          'execute',
          this.fn({
            kind: 'execute',
            params: [],
            body: [v(T.obj([['ok', T.B]]))],
          })
        )
      );
    if (!have.has('redactResponse'))
      back.push(
        this.stage(
          'redactResponse',
          this.fn({
            kind: 'redactResponse',
            params: [{ name: 'u', decl: T.UNK }],
            body: [v(T.obj([['ok', T.B]]))],
          })
        )
      );
    for (const s of front) s.filler = true;
    for (const s of back) s.filler = true;
    // the front fillers go first, the back ones last (each where its kind
    // runs relative to the scenario's same-kind stages doesn't matter: a
    // filler reads nothing and its contribution is fixed)
    this.stages = [...front, ...this.stages, ...back];
  }

  // ---- fragments ---------------------------------------------------------------------
  assemble() {
    const r = this.r;
    // stages that may become a trailing handler: the last ones, of the kinds
    // a trailing handler takes
    let trailing = null;
    const stages = this.stages;
    if (r.chance(0.3)) {
      let i = stages.length;
      const kinds = new Set();
      while (
        i > 0 &&
        stages.length - i < 3 &&
        TRAILING_KINDS.has(stages[i - 1].kind) &&
        stages[i - 1].value &&
        !kinds.has(stages[i - 1].kind)
      ) {
        kinds.add(stages[i - 1].kind);
        i--;
      }
      if (i < stages.length && i > 0) {
        const n = r.int(1, stages.length - i);
        trailing = stages.slice(stages.length - n);
        this.stages = stages.slice(0, stages.length - n);
        this.feat('trailing');
      }
    }
    // hand-written: every kind once, plain stage values, no trailing
    const kinds = this.stages.map((s) => s.kind);
    if (
      !trailing &&
      r.chance(0.06) &&
      new Set(kinds).size === kinds.length &&
      this.stages.every((s) => s.value && !hasInline(s.value))
    ) {
      this.feat('handwritten');
      return this.result({
        handwritten: true,
        frags: [{ f: 'obj', stages: this.stages }],
      });
    }
    // partition into fragments, in author order
    let frags = [];
    let cur = null;
    for (const s of this.stages) {
      if (s.helperFrag) {
        frags.push({ f: 'helper', stage: s });
        cur = null;
        continue;
      }
      if (!cur || cur.stages.some((x) => x.kind === s.kind) || r.chance(0.45)) {
        cur = { f: 'obj', stages: [] };
        frags.push(cur);
      }
      cur.stages.push(s);
    }
    // more than 6 fragments: nest runs of them
    while (frags.length > 6) {
      const i = r.int(0, frags.length - 2);
      frags.splice(i, 2, { f: 'nest', frags: [frags[i], frags[i + 1]] });
      this.feat('nested-htpipe');
    }
    if (frags.length >= 3 && r.chance(0.2)) {
      const i = r.int(0, frags.length - 2);
      frags.splice(i, 2, { f: 'nest', frags: [frags[i], frags[i + 1]] });
      this.feat('nested-htpipe');
    }
    // a pre-built fragment (a const, declared before the call)
    for (const f of frags)
      if (
        f.f === 'obj' &&
        !f.stages.some((s) => hasInline(s.value)) &&
        r.chance(0.2)
      ) {
        f.asConst = this.name('Frag');
        this.feat('const-fragment');
      }
    // a conditional fragment: `flag ? F : {}` over a fragment whose stages
    // all have another definite stage of their kind, or are optional kinds
    for (const f of frags) {
      if (f.f !== 'obj' || !r.chance(0.12)) continue;
      const ok = f.stages.every(
        (s) =>
          !REQUIRED.includes(s.kind) ||
          this.stages.filter((x) => x.kind === s.kind).length > 1
      );
      if (ok) {
        f.cond = this.flag();
        this.feat('cond-fragment');
      }
    }
    // a stage that may be undefined, or a union of functions
    for (const f of frags) {
      if (f.f !== 'obj') continue;
      for (const s of f.stages) {
        if (s.filler || !r.chance(0.08) || hasInline(s.value)) continue;
        const definiteElsewhere =
          !REQUIRED.includes(s.kind) ||
          this.stages.filter((x) => x.kind === s.kind).length > 1;
        if (r.chance(0.5) && definiteElsewhere) {
          s.maybe = this.flag();
          this.feat('maybe-stage');
        } else if (
          ['loadResources', 'preAuthorize', 'finalAuthorize'].includes(s.kind)
        ) {
          s.unionWith = this.flag(false);
          this.feat('union-fn');
        }
      }
    }
    // a stage typed any (from its own stream, so that adding the shape
    // left every other case of a seed as it was)
    const ra = rngFor(`any:${this.id}`, 0);
    if (ra.chance(0.04)) {
      const cands = frags
        .filter((f) => f.f === 'obj')
        .flatMap((f) => f.stages)
        .filter((s) => !s.filler && !s.maybe && !s.unionWith);
      if (cands.length) {
        ra.pick(cands).anyStage = true;
        this.feat('any-stage');
      }
    }
    // a spread override of one stage of the pipe
    let override = null;
    if (!trailing && r.chance(0.08)) {
      const cands = this.stages.filter(
        (s) =>
          [
            'loadResources',
            'preAuthorize',
            'finalAuthorize',
            'execute',
          ].includes(s.kind) && !s.filler
      );
      if (cands.length) {
        const s = r.pick(cands);
        const body =
          s.kind === 'execute'
            ? [v(T.obj([['ok', T.B]]))]
            : s.kind === 'loadResources'
              ? [v(T.obj([]))]
              : ['true'];
        override = this.stage(
          s.kind,
          this.fn({ kind: s.kind, params: [], body })
        );
        this.feat('spread-override');
      }
    }
    return this.result({ frags, trailing, override });
  }

  result(x) {
    return {
      id: this.id,
      feats: [...this.feats].sort(),
      decls: this.decls,
      frags: x.frags,
      trailing: x.trailing || null,
      override: x.override || null,
      handwritten: !!x.handwritten,
    };
  }
}

function zodable(t) {
  return ['bool', 'str', 'num', 'or', 'obj', 'arr', 'lit'].includes(t.t);
}

export function hasInline(parts) {
  return (parts || []).some(
    (p) =>
      p &&
      typeof p === 'object' &&
      p.fn &&
      p.fn.params.some((x) => x.decl === null)
  );
}

// The case a case id names (`<seed>-<index>`, or `<seed>-<index>.<attempt>`
// for one --only picked).
export function caseById(id) {
  const m = /^(-?\d+)-(\d+)(?:\.(\d+))?$/.exec(id);
  if (!m) throw new Error(`not a case id: ${id}`);
  const [, seed, index, attempt] = m;
  const r = rngFor(
    Number(seed),
    attempt ? `${index}/${attempt}` : Number(index)
  );
  return new Gen(r, id).build({});
}
