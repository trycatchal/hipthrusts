// Run by lowered-async-build.test.ts as a bundle whose `async` functions
// were compiled to generators, the library's included. At each helper that
// stores a value under a key, stores a rejecting native Promise (from
// fs.promises, from another realm), what a compiled `async` projector
// returns, and an object tagged as a Promise whose `constructor` counts its
// runs, then reports as JSON what the stored-value check did.
import { promises as fsp } from 'node:fs';
import vm from 'node:vm';
import { runSite, storedValueSites } from '../stored-value-sites.js';
import { hip, storedPromiseCheck } from './library.js';
import { counts, unhandled } from './record.js';

let fakeConstructions = 0;
class FakeConstructor {
  constructor() {
    fakeConstructions++;
  }
}

const cases: Array<[string, (site: string) => unknown]> = [
  ['fs.promises', (site) => fsp.readFile(`/nonexistent/${site}`)],
  [
    'another realm',
    (site) =>
      vm.runInNewContext(
        `Promise.reject(new Error(${JSON.stringify(`other realm ${site}`)}))`
      ),
  ],
  [
    'async projector',
    async (site) => {
      throw new Error(`async projector ${site}`);
    },
  ],
  [
    'tagged fake',
    () => ({ [Symbol.toStringTag]: 'Promise', constructor: FakeConstructor }),
  ],
];

// Not top-level await: the bundle compiles `async`, but can't compile that.
async function main(): Promise<void> {
  const results: Array<{ site: string; case: string; result: string }> = [];
  for (const site of storedValueSites(hip)) {
    for (const [label, make] of cases) {
      const run = await runSite(hip, site, () => make(site.name));
      results.push({
        site: site.name,
        case: label,
        result:
          run.error instanceof hip.HipInternal
            ? `500: ${(run.error.detail as { reason?: string }).reason}`
            : run.error
              ? `other error: ${run.error}`
              : 'stored',
      });
    }
  }

  // Lets any pending rejection reach the unhandled-rejection tracking.
  await new Promise((resolve) => setTimeout(resolve, 100));
  console.log(
    JSON.stringify({
      storedPromiseCheck,
      asyncCompiled:
        Object.getPrototypeOf(async () => {}) === Function.prototype,
      results,
      fakeConstructions,
      nonInstanceThenCalls: counts.nonInstanceThenCalls,
      unhandled,
    })
  );
}

void main();
