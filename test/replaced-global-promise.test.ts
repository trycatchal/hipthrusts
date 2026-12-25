// The stored-value check of the sync stage helpers in a process whose global
// `Promise` was replaced: zone.js (the standard polyfill of an Angular SSR
// server) or Bluebird (`global.Promise = require('bluebird')`). Each case
// runs test/fixtures/replaced-global-promise.ts in a child process, so the
// replaced global never reaches the other tests.
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

const fixture = fileURLToPath(
  new URL('./fixtures/replaced-global-promise.ts', import.meta.url)
);
const root = fileURLToPath(new URL('..', import.meta.url));

type Scenario = {
  global: 'zone' | 'bluebird';
  order: 'before' | 'after';
  check: 'brand' | 'fallback';
};
type Report = {
  storedPromiseCheck: string;
  globalIsNative: boolean;
  asyncProjectors: Array<{ site: string; result: string }>;
  asyncUnhandled: string[];
  globalPromiseProjectors: Array<{ site: string; result: string }>;
  globalPromiseUnhandled: string[];
  principal: { result: string; constructions: number };
  underscoreThen: { result: string; calls: number };
  proxy: { result: string; traps: string[] };
  lazy: { result: string; started: number };
  unhandled: string[];
};

async function runFixture(scenario: Scenario): Promise<Report> {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    ['--import', 'tsx', fixture],
    {
      cwd: root,
      env: {
        ...process.env,
        GLOBAL_PROMISE: scenario.global,
        LOAD_ORDER: scenario.order,
        STORED_CHECK: scenario.check,
      },
    }
  );
  return JSON.parse(stdout.trim().split('\n').pop()!);
}

// Node 20.16+ and 22.3+ have process.getBuiltinModule; on older ones the
// brand scenarios use the fallback too.
const expectedCheck = (scenario: Scenario) =>
  typeof process.getBuiltinModule === 'function' ? scenario.check : 'fallback';

const scenarios: Scenario[] = (['zone', 'bluebird'] as const).flatMap(
  (global) =>
    (['before', 'after'] as const).flatMap((order) =>
      (['brand', 'fallback'] as const).map((check) => ({
        global,
        order,
        check,
      }))
    )
);

describe.each(scenarios)(
  '$global as the global Promise, installed $order the library loads ($check check)',
  (scenario) => {
    let report: Report;
    beforeAll(async () => {
      report = await runFixture(scenario);
    }, 60_000);

    it('an async projector at each helper is a 500 and leaves no unhandled rejection', () => {
      expect(report.globalIsNative).toBe(false);
      expect(report.asyncProjectors).toHaveLength(20);
      for (const { site, result } of report.asyncProjectors) {
        expect(result, site).toMatch(/^500: .* returned a Promise/);
      }
      expect(report.asyncUnhandled).toEqual([]);
      expect(report.unhandled).toEqual([]);
      expect(report.storedPromiseCheck).toBe(expectedCheck(scenario));
    });

    it('a rejecting instance of the replaced global at each helper is a 500 and is marked handled', () => {
      // zone.js and Bluebird report an unhandled rejection of their own
      // instances through process 'unhandledRejection' (the fixture
      // records it; an app may log and exit there).
      expect(report.globalPromiseProjectors).toHaveLength(10);
      for (const { site, result } of report.globalPromiseProjectors) {
        expect(result, site).toMatch(/^500: .* returned a Promise/);
      }
      expect(report.globalPromiseUnhandled).toEqual([]);
      expect(report.storedPromiseCheck).toBe(expectedCheck(scenario));
    });

    it("stored non-Promises run none of the replacement's code, and a lazy Promise subclass isn't started", () => {
      // zone.js's `then` re-runs the constructor of the object it is
      // called on; Bluebird's calls its `_then`.
      expect(report.principal).toEqual({
        result: 'stored unchanged',
        constructions: 1,
      });
      expect(report.underscoreThen).toEqual({
        result: 'stored unchanged',
        calls: 0,
      });
      // Only the reads of the prototype chain and the tag that tell whether
      // it presents as a Promise (made with either check, since the brand
      // check says it isn't a native one).
      expect(report.proxy.result).toBe('stored unchanged');
      expect(
        report.proxy.traps.filter(
          (trap) =>
            trap !== 'getPrototypeOf' && trap !== 'Symbol(Symbol.toStringTag)'
        )
      ).toEqual([]);
      expect(report.lazy).toEqual({
        result: expect.stringMatching(/^500: /),
        started: 0,
      });
      expect(report.storedPromiseCheck).toBe(expectedCheck(scenario));
    });
  }
);
