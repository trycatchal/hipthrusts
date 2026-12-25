// Run in a child process by replaced-global-promise.test.ts, so that the
// replaced global `Promise` doesn't reach other tests. Installs zone.js or
// Bluebird as the global `Promise` (before or after loading the library),
// optionally hides process.getBuiltinModule to force the fallback check,
// then reports as JSON what the stored-value check did.
import { createRequire } from 'node:module';
import { runSite, storedValueSites } from './stored-value-sites.js';

const { GLOBAL_PROMISE, LOAD_ORDER, STORED_CHECK } = process.env;
const require = createRequire(import.meta.url);

// Registered once the global is replaced: zone.js reports an unhandled
// rejection of its own Promises only to the 'unhandledRejection' listeners
// added after it loaded. (An app's listener may log and exit.)
const unhandled: string[] = [];
const recordUnhandled = () =>
  process.on('unhandledRejection', (reason: any) => {
    unhandled.push(String(reason?.message ?? reason));
  });

function replaceGlobalPromise() {
  if (GLOBAL_PROMISE === 'zone') {
    require('zone.js/node');
  } else if (GLOBAL_PROMISE === 'bluebird') {
    (globalThis as any).Promise = require('bluebird');
  } else {
    throw new Error(`unknown GLOBAL_PROMISE ${GLOBAL_PROMISE}`);
  }
  recordUnhandled();
}

// What an async function returns, whatever the global is.
const NativePromise = (async () => {})().constructor as PromiseConstructor;

if (LOAD_ORDER === 'before') {
  replaceGlobalPromise();
}
const getBuiltinModule = process.getBuiltinModule;
if (STORED_CHECK === 'fallback') {
  (process as any).getBuiltinModule = undefined;
}
const hip = await import('../../src/index.js');
const stageResults: Record<string, unknown> =
  await import('../../src/stage-results.js');
process.getBuiltinModule = getBuiltinModule;
if (LOAD_ORDER === 'after') {
  replaceGlobalPromise();
}

const describe = (error: any) =>
  error instanceof hip.HipInternal
    ? `500: ${(error.detail as { reason?: string }).reason}`
    : `other error: ${error}`;

// An `async` projector at each site, rejecting and resolving.
const asyncProjectors: Array<{ site: string; result: string }> = [];
for (const site of storedValueSites(hip)) {
  for (const [label, projector] of [
    [
      'rejecting',
      async () => {
        throw new Error(`${site.name} async projector rejected`);
      },
    ],
    ['resolving', async () => ({ ok: true })],
  ] as const) {
    const run = await runSite(hip, site, projector);
    asyncProjectors.push({
      site: `${site.name} (${label})`,
      result: run.error
        ? describe(run.error)
        : `stored; execute ${run.executed ? 'ran' : 'did not run'}`,
    });
  }
}

const settle = () => new NativePromise((resolve) => setTimeout(resolve, 50));
await settle();
const asyncUnhandled = unhandled.splice(0);

// A rejecting instance of the replaced global (a ZoneAwarePromise, a
// Bluebird promise) at each site: what a sync projector returning
// `new Promise(...)` or `Promise.reject(...)` gives under that global.
const globalPromiseProjectors: Array<{ site: string; result: string }> = [];
for (const site of storedValueSites(hip)) {
  const run = await runSite(hip, site, () =>
    GLOBAL_PROMISE === 'zone'
      ? new globalThis.Promise((_resolve, reject) =>
          reject(new Error(`${site.name} zone promise rejected`))
        )
      : globalThis.Promise.reject(
          new Error(`${site.name} bluebird promise rejected`)
        )
  );
  globalPromiseProjectors.push({
    site: site.name,
    result: run.error ? describe(run.error) : 'stored',
  });
}
await settle();
const globalPromiseUnhandled = unhandled.splice(0);

const [extractAmbientTo] = storedValueSites(hip);
const store = async (value: unknown) => {
  const run = await runSite(hip, extractAmbientTo, () => value);
  return run.error
    ? describe(run.error)
    : run.stored === value
      ? 'stored unchanged'
      : 'stored, changed';
};

// A class instance: its constructor must not run again.
let constructions = 0;
class Principal {
  id: string;
  constructor(id: string) {
    constructions++;
    this.id = id;
  }
}
const principal = new Principal('u1');
const principalResult = await store(principal);

// An object with a `_then` method (Bluebird's `then` calls `this._then`).
let underscoreThenCalls = 0;
const underscoreThenResult = await store({
  _then() {
    underscoreThenCalls++;
  },
});

// A Proxy that logs its traps.
const traps: string[] = [];
const proxyResult = await store(
  new Proxy(
    {},
    {
      get(target, key) {
        traps.push(String(key));
        return Reflect.get(target, key);
      },
      getPrototypeOf(target) {
        traps.push('getPrototypeOf');
        return Reflect.getPrototypeOf(target);
      },
    }
  )
);

// A lazy Promise subclass shaped like p-lazy: its `then` starts the work,
// and its constructor ignores the executor it is given.
let lazyStarted = 0;
class LazyPromise<T> extends NativePromise<T> {
  #executor: (resolve: (v: T) => void, reject: (e: unknown) => void) => void;
  #promise?: Promise<T>;
  constructor(
    executor: (resolve: (v: T) => void, reject: (e: unknown) => void) => void
  ) {
    super((resolve) => resolve(undefined as T));
    this.#executor = executor;
  }
  then(onFulfilled?: any, onRejected?: any): any {
    this.#promise ??= new NativePromise<T>(this.#executor);
    return this.#promise.then(onFulfilled, onRejected);
  }
}
const lazyResult = await store(
  new LazyPromise((_resolve, reject) => {
    lazyStarted++;
    reject(new Error('lazy work ran'));
  })
);

// Lets any pending rejection reach the unhandled-rejection tracking.
await settle();

console.log(
  JSON.stringify({
    storedPromiseCheck: stageResults.storedPromiseCheck ?? 'none',
    globalIsNative: globalThis.Promise === NativePromise,
    asyncProjectors,
    asyncUnhandled,
    globalPromiseProjectors,
    globalPromiseUnhandled,
    principal: { result: principalResult, constructions },
    underscoreThen: {
      result: underscoreThenResult,
      calls: underscoreThenCalls,
    },
    proxy: { result: proxyResult, traps },
    lazy: { result: lazyResult, started: lazyStarted },
    unhandled,
  })
);
