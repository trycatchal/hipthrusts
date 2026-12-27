// A target's evaluator: type verdicts (Checker) plus the runtime oracle
// (run.mjs), and the classification of each case.
import path from 'node:path';
import { Checker, tsCode } from './check.mjs';
import { runtimeOf } from './target.mjs';
import { loadRuntimeBatch, runCase } from './run.mjs';
import { fnName } from './render.mjs';
import { classify } from './classify.mjs';
import { predictedRefusalOf } from './predict.mjs';
import { hash } from './rng.mjs';

export class Engine {
  constructor(target, { workers, scratch, predict = false }) {
    this.target = target;
    this.predict = predict;
    this.checker = new Checker(target, workers ? { workers } : {});
    this.scratch = scratch;
    this.nb = 0;
    this.time = { check: 0, run: 0, cases: 0 };
  }
  async init() {
    this.rt = await runtimeOf(this.target);
  }
  async verdicts(cases) {
    const t0 = Date.now();
    const out = await this.checker.checkAll(
      cases.map((c) => tsCode(c, this.target.api))
    );
    this.time.check += Date.now() - t0;
    return out;
  }
  async runtime(cases, { cap = 96 } = {}) {
    const t0 = Date.now();
    const out = {};
    for (let i = 0; i < cases.length; i += 150) {
      const part = cases.slice(i, i + 150);
      const { mod, metas } = await loadRuntimeBatch(
        this.target,
        this.rt,
        part,
        path.join(this.scratch, 'rt', this.target.name),
        `b${this.nb++}`
      );
      for (const c of part) {
        try {
          out[c.id] = await runCase(mod[fnName(c.id)], metas[c.id], {
            cap,
            seed: hash(c.id),
          });
        } catch (e) {
          out[c.id] = {
            runs: 0,
            statuses: {},
            violations: [],
            phantoms: [],
            faults: [{ where: 'oracle', reason: String(e?.message ?? e) }],
            threw: [],
            exhaustive: false,
          };
        }
      }
    }
    this.time.run += Date.now() - t0;
    return out;
  }
  // [{ case, verdict, stats, k }]
  async evaluate(cases, opts = {}) {
    if (!cases.length) return [];
    const [vs, ss] = await Promise.all([
      this.verdicts(cases),
      this.runtime(cases, opts),
    ]);
    this.time.cases += cases.length;
    return cases.map((c) => ({
      case: c,
      verdict: vs[c.id],
      stats: ss[c.id],
      k: classify(vs[c.id], ss[c.id], {
        predicted: this.predict ? predictedRefusalOf(c) : null,
      }),
    }));
  }
  async close() {
    await this.checker.close();
  }
}
