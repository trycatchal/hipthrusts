// Writes a case as code, two ways:
//   mode 'ts': what tsc checks, as a user would write it (values are
//     `v<T>()`, a declared function returning a T);
//   mode 'rt': the same code for the runtime, where each value is a site
//     the oracle selects a branch for, each stage function is wrapped so
//     its parameters are checked against their declared (or pinned) types,
//     and the adapter gets the oracle's onError.
// The API a target has decides how a trailing handler is written:
// finishPipe(pipe, handler), extendPipe(pipe, stages) on the split, or
// HTPipeWithInfer(pipe, handler), where HTPipeWithInfer also writes every
// pipe (HTPipe there doesn't type inline stages).
import * as T from './types.mjs';

const AUTH = new Set(['preAuthorize', 'finalAuthorize']);

const trailOf = (api) =>
  api === 'extend'
    ? 'extendPipe'
    : api === 'infer'
      ? 'HTPipeWithInfer'
      : 'finishPipe';
const pipeOf = (api) => (api === 'infer' ? 'HTPipeWithInfer' : 'HTPipe');

export function imports(api, hip) {
  const trail = trailOf(api);
  return `import {
  HTPipe,
  ${trail},
  PreAuthorizeTo,
  LoadResourcesTo,
  FinalAuthorizeTo,
  PreAuthorizeFromTo,
  LoadResourcesFromTo,
  FinalAuthorizeFromTo,
  PreAuthorizeFrom,
  LoadResourcesFrom,
  FinalAuthorizeFrom,
  ExecuteFrom,
  ExtractAmbientTo,
  SanitizeInputsTo,
} from '${hip.index}';
import { toExpressHandler } from '${hip.express}';
import { htZodFactory } from '${hip.zod}';
import { z } from '${hip.zodLib}';
const { SanitizeInputsWithZod, PojoToValidated } = htZodFactory();
`;
}
export const TS_PREAMBLE = `declare function v<T>(): T;
`;

// The parameter of a stage function the lifecycle passes each input in:
// slot names per parameter index.
function slotsOf(kind) {
  const [base, role] = kind.split(':');
  if (role === 'projector') {
    if (base === 'extractAmbient') return ['raw'];
    if (base === 'sanitizeInputs') return ['u'];
    return ['ctx'];
  }
  switch (base) {
    case 'extractAmbient':
    case 'extractInputs':
      return ['raw'];
    case 'sanitizeInputs':
      return ['u'];
    case 'redactResponse':
      return ['unsafe', 'ctx'];
    default:
      return ['ctx'];
  }
}

// The guard shape for a parameter: its declared type, or for an
// unannotated one the objects its pins imply.
function guardOf(param) {
  if (param.decl) return T.schema(param.decl);
  let s = { t: 'obj', p: [] };
  for (const pin of param.pins || []) {
    let cur = s;
    pin.rel.forEach((k, i) => {
      const last = i === pin.rel.length - 1;
      let p = cur.p.find((x) => x.n === k);
      if (!p) {
        p = {
          n: k,
          o: last && T.admitsUndef(pin.t),
          t: last ? T.schema(pin.t) : { t: 'obj', p: [] },
        };
        cur.p.push(p);
      }
      cur = p.t;
    });
  }
  return s;
}

export class Renderer {
  constructor(mode, api) {
    this.mode = mode;
    this.api = api;
    this.sites = []; // [{ id, n }]
    this.readers = {}; // fn id -> { kind, params: [{ idx, slot, schema, auth, presence, reads }] }
    this.nsite = 0;
    this.hasEtag = false;
  }
  site(n) {
    const id = `s${this.nsite++}`;
    this.sites.push({ id, n });
    return id;
  }
  parts(ps) {
    return ps.map((p) => this.part(p)).join('');
  }
  part(p) {
    if (typeof p === 'string') return p;
    if (p.v) {
      if (this.mode === 'ts') return `v<${T.ts(p.v)}>()`;
      const xs = T.inh(p.v);
      return `H.v('${this.site(xs.length)}', () => [${xs.join(', ')}])`;
    }
    if (p.ty) return T.ts(p.ty);
    if (p.fn) return this.fn(p.fn);
    if (p.zin) {
      const call = `SanitizeInputsWithZod(${p.zin.schema})`;
      if (this.mode === 'ts') return call;
      const xs = T.inh(p.zin.model);
      return `H.zin('${this.site(xs.length)}', ${call}, () => [${xs.join(', ')}])`;
    }
    throw new Error(`render: unknown part ${JSON.stringify(p)}`);
  }
  fn(f) {
    const params = f.params
      .map((x) => (x.decl ? `${x.name}: ${T.ts(x.decl)}` : x.name))
      .join(', ');
    const ret = f.ret ? `: ${T.ts(f.ret)}` : '';
    let body = this.parts(f.body);
    const pins = f.params.flatMap((x) => x.pins || []);
    if (pins.length) {
      // (probeAny: a statement that fails when the unannotated parameter
      // is typed any, for the inline-any probe on a finding)
      const probe = f.probeAny
        ? `const __anyProbe: 0 extends 1 & typeof ${f.params.find((x) => !x.decl).name} ? 'any' : 'typed' = 'typed'; `
        : '';
      body = `{ ${probe}${pins.map((pin, i) => `const r${i}: ${T.ts(pin.t)} = ${pin.path};`).join(' ')} return ${body}; }`;
    } else if (body.trimStart().startsWith('{')) body = `(${body})`;
    const code = `${f.async ? 'async ' : ''}(${params})${ret} => ${body}`;
    if (this.mode === 'ts') return code;
    const slots = slotsOf(f.kind);
    const [base, role] = f.kind.split(':');
    const gp = [];
    f.params.forEach((x, idx) => {
      const slot = x.reader?.slot ?? slots[idx] ?? 'ctx';
      if (x.decl && (x.decl.t === 'unknown' || x.decl.t === 'any')) return;
      gp.push({
        idx,
        slot,
        schema: guardOf(x),
        presence: x.reader?.presence ?? slot === 'ctx',
        reads: x.reader?.reads,
        index: !!x.reader?.index,
      });
    });
    this.readers[f.id] = {
      kind: f.kind,
      auth: AUTH.has(base) && (role === 'projector' || !role),
      params: gp,
    };
    return `H.r('${f.id}', ${code})`;
  }

  stageEntry(s) {
    const val = this.parts(s.value);
    if (s.kind === 'etag') this.hasEtag = true;
    if (s.anyStage) return `${s.kind}: (${val}) as any`;
    if (s.maybe) return `${s.kind}: ${s.maybe} ? ${val} : undefined`;
    if (s.unionWith) {
      const alt =
        s.kind === 'loadResources'
          ? '() => ({})'
          : s.kind === 'execute'
            ? '() => ({ ok: true })'
            : '() => true';
      return `${s.kind}: ${s.unionWith} ? ${val} : ${alt}`;
    }
    return `${s.kind}: ${val}`;
  }
  objFrag(stages) {
    return `{ ${stages.map((s) => this.stageEntry(s)).join(', ')} }`;
  }
  frag(f, constDecls) {
    let code;
    if (f.f === 'helper') code = this.parts(f.stage.helperFrag);
    else if (f.f === 'nest')
      code = `${pipeOf(this.api)}(${f.frags.map((x) => this.frag(x, constDecls)).join(', ')})`;
    else {
      code = this.objFrag(f.stages);
      if (f.asConst) {
        constDecls.push(`const ${f.asConst} = ${code};`);
        code = f.asConst;
      }
    }
    if (f.cond) code = `(${f.cond} ? ${code} : {})`;
    return code;
  }

  // The case as the body of a function (statements), and the expression
  // the adapter is given.
  caseBody(c) {
    const decls = c.decls.map((d) => {
      const before = this.sites.length;
      const code = this.parts(d.parts);
      if (d.structural)
        for (const x of this.sites.slice(before)) x.structural = true;
      return code;
    });
    const consts = [];
    let pipe;
    if (c.handwritten) pipe = this.objFrag(c.frags[0].stages);
    else {
      pipe = `${pipeOf(this.api)}(${c.frags.map((f) => this.frag(f, consts)).join(', ')})`;
      if (c.trailing) {
        const trail = trailOf(this.api);
        pipe = `${trail}(${pipe}, ${this.objFrag(c.trailing)})`;
      }
      if (c.override) pipe = `{ ...${pipe}, ${this.stageEntry(c.override)} }`;
    }
    const opts = this.mode === 'rt' ? ', H.opts' : '';
    return [...decls, ...consts, `return toExpressHandler(${pipe}${opts});`];
  }
}

export const fnName = (id) => `case_${id.replace(/[^\w]/g, '_')}`;

// One case, rendered for tsc: { code, sites... } (sites/readers are only
// meaningful for mode 'rt').
export function renderTs(c, api) {
  const r = new Renderer('ts', api);
  const body = r.caseBody(c);
  return `function ${fnName(c.id)}() {\n  ${body.join('\n  ')}\n}\n`;
}

export function renderRt(c, api) {
  const r = new Renderer('rt', api);
  const body = r.caseBody(c);
  return {
    code: `export function ${fnName(c.id)}(H) {\n  ${body.join('\n  ')}\n}\n`,
    sites: r.sites,
    readers: r.readers,
    hasEtag: r.hasEtag,
  };
}
