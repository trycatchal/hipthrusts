// Runtime checks on what a stage returned. Internal: not an entry point.
import { HipBadInputs, HipInternal, INTERNAL_ERROR_MESSAGE } from './errors.js';
import type { AllStageKeys, ReservedContextKey } from './types.js';

// The stages the lifecycle calls WITHOUT awaiting them.
export type SyncStageName =
  | 'extractAmbient'
  | 'extractInputs'
  | 'sanitizeInputs'
  | 'preAuthorize'
  | 'redactResponse';

// Returns the `then` method when `value` is a thenable (a Promise or any
// Promise-like), else undefined.
function thenOf(value: unknown): ((...args: any[]) => unknown) | undefined {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    return undefined;
  }
  const then = (value as { then?: unknown }).then;
  return typeof then === 'function'
    ? (then as (...args: any[]) => unknown)
    : undefined;
}

// A sync stage that returned a thenable is a bug the lifecycle can't recover
// from: the value would be used as if it were the stage's result (a Promise is
// an object, so an authorization stage would PASS), and a later rejection
// would be unhandled, which terminates a Node process by default. So: mark
// the rejection handled, then fail the request with a 500.
// Only a real Promise gets a rejection handler: it is already running, so
// attaching one changes nothing else. Calling `then` on a LAZY thenable (a
// Mongoose Query, a Knex builder) would start it, e.g. run a write the stage
// returned by mistake, so a lazy thenable just gets the 500. (A lazy Promise
// SUBCLASS, e.g. p-lazy, reports as a Promise and would still be started.)
export function assertNotThenable(
  value: unknown,
  stage: SyncStageName | undefined
): void {
  const then = thenOf(value);
  if (!then) {
    return;
  }
  if (Object.prototype.toString.call(value) === '[object Promise]') {
    try {
      then.call(value, undefined, () => {});
    } catch {
      // A broken `then` is still a thenable; the 500 below covers it.
    }
  }
  throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
    reason: stage
      ? `${stage} returned a Promise; ${stage} must be synchronous`
      : 'an authorization stage returned a Promise; preAuthorize must be synchronous',
  });
}

// Where a sync stage helper got a value it stores under a key: a `*To` /
// `*FromTo` helper's projector, or one slice sanitizer of
// SanitizeInputsSlices. Named in the 500's reason.
export type StoredValueSource =
  | { stage: SyncStageName; helper: string }
  | { stage: 'sanitizeInputs'; slice: string };

// The sync stage helpers store a projector's (or a slice sanitizer's) result
// under a key, where assertNotThenable on the stage's own result can't see
// it. A native Promise there is an `async` projector or slice: it would be
// stored as the value, and a rejecting one would go unhandled, which
// terminates a Node process by default. So a native Promise (a subclass, one
// from another realm, and with the brand check below one with a replaced
// prototype) has its rejection marked handled and fails the request with a
// 500.
// Unlike a stage's result, a value stored under a key can be a legitimate
// thenable that isn't a Promise: Fastify's `reply` (its `then` resolves when
// the response finishes), a Mongoose `Query`. Telling one from a mistake
// would mean calling `then`, which starts a lazy one, so any non-Promise
// thenable is stored unchanged and its `then` is never read.
// An object that presents itself as a Promise without being one (see
// presentsAsPromise) fails the request too, failing closed. Telling that it
// presents as one reads its prototype chain and Symbol.toStringTag, which
// runs a tag getter or Proxy trap it defines, but none of its methods is
// called (`then`, its `constructor`), so a rejection it may carry isn't
// marked handled; the one exception is an instance of a replaced global
// `Promise` (see markGlobalPromiseInstance).
export function assertStoredValueNotPromise(
  value: unknown,
  source: StoredValueSource
): void {
  if (!markPromiseRejectionHandled(value)) {
    return;
  }
  throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
    reason:
      'slice' in source
        ? `${source.stage} slice ${JSON.stringify(source.slice)} returned a Promise; slices must be synchronous`
        : `${source.stage} projector returned a Promise (${source.helper}); projectors must be synchronous`,
  });
}

// Whether `value` is a native Promise or presents itself as one (see
// assertStoredValueNotPromise); if so, its rejection is marked handled
// where that can be done without calling any of its own methods: a native
// Promise through %Promise.prototype%.then (see markRejectionHandled), an
// instance of a replaced global `Promise` through that global's `then` (see
// markGlobalPromiseInstance). Any other value is left alone, and its `then`
// is never read, so a lazy thenable (a Mongoose `Query`, a Knex builder) is
// not started. Never throws. Used for what assertStoredValueNotPromise
// checks, and by the HTTP adapters for what `onError` returns.
export function markPromiseRejectionHandled(value: unknown): boolean {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    return false;
  }
  const isNative = isPromiseBrand ? isPromiseBrand(value) : false;
  if (!isNative && !presentsAsPromise(value)) {
    return false;
  }
  // Without the brand check a value that presents as a Promise may be a
  // native one, so it is marked too, where %Promise.prototype% is known. On
  // one that isn't, the built-in `then` throws its brand check before
  // running any of the value's code.
  if (isNative || !isPromiseBrand) {
    markRejectionHandled(value);
  }
  if (!isNative) {
    markGlobalPromiseInstance(value);
  }
  return true;
}

// %Promise.prototype%, the prototype of the engine's own Promises, whose
// `then` marks a rejection handled (see markRejectionHandled). It is never
// taken from the global `Promise`, which an app may have replaced (zone.js,
// `global.Promise = require('bluebird')`), and never from syntax alone:
// a bundler can compile `async` functions to a generator helper that calls
// `new Promise(...)` on the global (esbuild's `supported: { 'async-await':
// false }`, Babel's transform-async-to-generator, TypeScript below ES2017;
// Angular's build does this for zone.js apps). It comes from, in order:
// - a Promise made by Node's own code (a promisified no-op from node:util,
//   built on the Promise Node captured before any app code ran), where
//   the brand check below loads and confirms it is a Promise;
// - what an `async` function of this module returns, where that function
//   is the engine's own (an AsyncFunction, not compiled to a generator).
// Where neither holds (a build that compiles `async` away, on a runtime
// without process.getBuiltinModule) it is undefined, and no value is passed
// to any `then` but an instance of the global `Promise`, now or as it was
// when this module loaded (see markGlobalPromiseInstance).
type PromisePrototype = { then: unknown; constructor: unknown };

const asyncArrow = async () => {};

// An AsyncFunction's prototype is %AsyncFunction.prototype%, whose own
// Symbol.toStringTag is 'AsyncFunction'; a compiled one is a plain
// function. Reads only this module's own function and the engine's
// prototypes, through descriptors, so no getter runs.
function isEngineAsyncFunction(fn: () => unknown): boolean {
  const proto: unknown = Object.getPrototypeOf(fn);
  return (
    proto !== Function.prototype &&
    proto !== null &&
    typeof proto === 'object' &&
    Object.getOwnPropertyDescriptor(proto, Symbol.toStringTag)?.value ===
      'AsyncFunction'
  );
}

const asyncSample: object | undefined = isEngineAsyncFunction(asyncArrow)
  ? asyncArrow()
  : undefined;

// The engine's check for a Promise's internal slot: node:util's
// types.isPromise. It runs none of the value's code (no property read, no
// Proxy trap), never throws, and answers by the slot alone, whatever
// the value's realm or prototype and whatever the global `Promise` is.
// node:util isn't imported: this module runs on edge runtimes too (the Hono
// adapter), so the check is looked up through process.getBuiltinModule
// (Node 20.16+ and 22.3+, Bun, Deno). It is used only if it tells a known
// Promise (from Node's code, else from an engine `async` function) from an
// object that merely inherits that Promise's prototype or has a `then`, so
// a polyfill that guesses isn't taken for it. Anywhere else (Node
// 20.0-20.15, 21, 22.0-22.2, a runtime without Node APIs) it is undefined
// and presentsAsPromise decides alone.
function loadPromiseBrandCheck():
  | { check: (value: unknown) => boolean; prototype: PromisePrototype }
  | undefined {
  try {
    const proc = (globalThis as { process?: { getBuiltinModule?: unknown } })
      .process;
    if (typeof proc?.getBuiltinModule !== 'function') {
      return undefined;
    }
    const util = proc.getBuiltinModule.call(proc, 'node:util') as
      | { types?: { isPromise?: unknown }; promisify?: unknown }
      | null
      | undefined;
    const isPromise = util?.types?.isPromise;
    if (typeof isPromise !== 'function') {
      return undefined;
    }
    const check = isPromise as (value: unknown) => boolean;
    for (const sample of [nodePromiseSample(util!), asyncSample]) {
      if (
        sample === null ||
        typeof sample !== 'object' ||
        check(sample) !== true
      ) {
        continue;
      }
      const prototype = Object.getPrototypeOf(sample) as PromisePrototype;
      if (
        check(Object.create(prototype)) === false &&
        check({ then() {} }) === false
      ) {
        return { check, prototype };
      }
    }
  } catch {
    // no usable node:util; fall back
  }
  return undefined;
}

// A Promise made by node:util's promisify: Node builds it with the Promise
// it captured at startup, whatever the global is now. The no-op calls back
// at once, so the Promise resolves and nothing is scheduled.
function nodePromiseSample(util: { promisify?: unknown }): unknown {
  try {
    if (typeof util.promisify !== 'function') {
      return undefined;
    }
    const promisify = util.promisify as (
      fn: (done: (error: null) => void) => void
    ) => () => unknown;
    return promisify((done) => done(null))();
  } catch {
    return undefined;
  }
}

const brandCheck = loadPromiseBrandCheck();
const isPromiseBrand = brandCheck?.check;
const intrinsicPromisePrototype: PromisePrototype | undefined =
  brandCheck?.prototype ??
  (asyncSample
    ? (Object.getPrototypeOf(asyncSample) as PromisePrototype)
    : undefined);
const intrinsicPromise = intrinsicPromisePrototype?.constructor;

// Where %Promise.prototype% is unknown: the global `Promise` as it was when
// this module loaded. If an app replaces the global only after that, this
// one may be the engine's, and a native Promise (from fs.promises, say) is
// an instance of it; see markGlobalPromiseInstance.
const loadTimeGlobalPromise: unknown = intrinsicPromisePrototype
  ? undefined
  : globalThis.Promise;

// Which check this module uses. For the tests; no entry point exports it.
export const storedPromiseCheck: 'brand' | 'fallback' = isPromiseBrand
  ? 'brand'
  : 'fallback';

// The fallback, and with the brand check, what fails closed: an object that
// presents itself as a Promise. That is an `instanceof` the global `Promise`
// (which includes a Promise library installed as the global, zone.js's
// ZoneAwarePromise or Bluebird) or one whose tag is `[object Promise]`
// (Promise.prototype in its chain, a Promise from another realm). This reads
// the prototype chain and Symbol.toStringTag, so it can run a Proxy trap or
// a getter; a read that throws (a revoked Proxy, a "strict" Proxy whose
// `get` throws on unknown keys, a throwing tag getter) means "not a
// Promise", and the value is stored unchanged as before this check. Letting
// the throw out would turn it into a 422 for the input stages.
function presentsAsPromise(value: object): boolean {
  try {
    if (value instanceof Promise) {
      return true;
    }
  } catch {
    // e.g. a revoked Proxy (its getPrototypeOf throws)
  }
  try {
    return Object.prototype.toString.call(value) === '[object Promise]';
  } catch {
    return false;
  }
}

// Attaches a no-op rejection handler through the built-in
// Promise.prototype.then, not the value's own `then`: a subclass's override
// isn't called, so a lazy Promise subclass (p-lazy, whose `then` starts its
// work) isn't started. Where an app's zone.js has wrapped the built-in
// `then`, the wrapper calls the original on the value inside a Promise of
// its own, which still marks it, and turns a throw into a rejection of that
// Promise, which the no-op handler handles.
// The built-in `then` reads the value's `constructor` and Symbol.species and
// builds the derived Promise with them (one more construction of a
// subclass). If that throws (a broken `constructor`, or a constructor that
// ignores its executor, as p-lazy's does) the rejection can't be marked; on
// a value that isn't a Promise (only reached without the brand check) its
// own brand check throws before anything is read. Either way the 500
// follows. Where %Promise.prototype% is unknown nothing is called here.
function markRejectionHandled(value: object): void {
  if (!intrinsicPromisePrototype) {
    return;
  }
  try {
    (intrinsicPromisePrototype.then as (...args: unknown[]) => unknown).call(
      value,
      undefined,
      () => {}
    );
  } catch {
    // see above
  }
}

// Where an app has replaced the global `Promise` with a Promise library
// (zone.js's ZoneAwarePromise, Bluebird), a projector that returns one of
// its instances (`() => new Promise(...)`, `() => Promise.reject(...)`)
// made the same mistake as an `async` one. Such an instance has no native
// slot, so it is rejected as presenting as a Promise; its rejection is
// marked handled through the library's own Promise.prototype.then, because
// the library reports an unhandled one itself (Bluebird emits
// process 'unhandledRejection', which an app may log and exit on). Only a
// value that is an `instanceof` the replaced global gets that call: the
// global's `then` never runs on anything else, and a fake of the built-in
// Promise stays unmarked.
// Where %Promise.prototype% is unknown, the global `Promise` may be the
// engine's or a replacement, so an instance of it is marked through its
// `then` either way; so is an instance of the global as it was when this
// module loaded (a native Promise, if the app replaced the global only
// after that).
function markGlobalPromiseInstance(value: object): void {
  let GlobalPromise: unknown;
  try {
    GlobalPromise = globalThis.Promise;
  } catch {
    // a getter on globalThis that throws; the value is still a Promise, so
    // the 500 follows, not this error
  }
  if (
    !markInstanceOf(GlobalPromise, value) &&
    loadTimeGlobalPromise !== GlobalPromise
  ) {
    markInstanceOf(loadTimeGlobalPromise, value);
  }
}

// Whether `value` is an instance of `Ctor`, a global `Promise` not known to
// be the engine's; if it is, it is marked through Ctor's own `then`.
function markInstanceOf(Ctor: unknown, value: object): boolean {
  let isInstance = false;
  try {
    isInstance =
      typeof Ctor === 'function' &&
      Ctor !== intrinsicPromise &&
      value instanceof Ctor;
    if (isInstance) {
      (
        (Ctor as { prototype: PromisePrototype }).prototype.then as (
          ...args: unknown[]
        ) => unknown
      ).call(value, undefined, () => {});
    }
  } catch {
    // a broken library or instance; the 500 follows either way
  }
  return isInstance;
}

// What the PreAuthorizeTo / FinalAuthorizeTo helpers (and their From
// variants) decide from a projector's result. The value is stored under a
// key, not spread into the context, so `true` and any object pass as before,
// arrays and other collections included. A Promise (never a pass for a sync
// stage) and a returned Error (a deny that was returned instead of thrown)
// still fail with a 500.
export function projectedAuthorizationPassed(
  value: unknown,
  stage: 'preAuthorize' | 'finalAuthorize'
): boolean {
  assertNotThenable(value, stage === 'preAuthorize' ? stage : undefined);
  if (value !== null && typeof value === 'object') {
    assertNotError(value, stage);
  }
  return value === true || (!!value && typeof value === 'object');
}

function assertNotError(value: object, name: string): void {
  if (
    value instanceof Error ||
    Object.prototype.toString.call(value) === '[object Error]'
  ) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: `${name} returned an Error; throw it to deny the request`,
    });
  }
}

// An authorization stage passes with `true` or an object of context keys. Some
// objects are never a set of context keys, and each of these has reached an
// authorization stage by accident in real code, where it would have passed:
// - an iterable or async iterable: an array (an empty `roles` array passed),
//   a Map or Set, a generator object (a `function*` stage), an effect-library
//   Effect value (returned instead of run);
// - an Error, returned instead of thrown.
// They fail the request with a 500 instead, as does any other object whose
// spread would lose something (a class instance with methods or getters, a
// Date): its keys are spread into the context, which keeps only an
// object's own keys, not its class's getters and methods (see
// spreadKeepsEverything). An instance whose data is all own, enumerable fields passes.
export function assertAuthorizationContribution(
  value: object,
  stage: 'preAuthorize' | 'finalAuthorize' | undefined
): void {
  const name = stage ?? 'an authorization stage';
  if (
    typeof (value as { [Symbol.iterator]?: unknown })[Symbol.iterator] ===
      'function' ||
    typeof (value as { [Symbol.asyncIterator]?: unknown })[
      Symbol.asyncIterator
    ] === 'function'
  ) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: `${name} returned an iterable (an array, Map, Set, generator or effect value); return true, false or an object of context keys`,
    });
  }
  assertNotError(value, name);
  if (!spreadKeepsEverything(value)) {
    throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
      reason: `hipthrusts: ${name} returned ${describeValue(value)}${spreadLoss(value, "an authorization stage's object into the context")}, so return true, false, or a plain object of context keys, such as { key: value }`,
    });
  }
}

// An authorization stage's result that is neither a boolean, a denial
// (null, undefined, '', 0, 0n, NaN) nor an object: a truthy string,
// number, bigint or symbol, or a function. It used to deny, but no
// authorizer means that (the types refuse it), so it fails the request
// with a 500.
export function assertAuthorizationResult(
  value: unknown,
  stage: 'preAuthorize' | 'finalAuthorize' | undefined
): never {
  const name = stage ?? 'an authorization stage';
  throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
    reason: `hipthrusts: ${name} returned ${describeValue(value)}; an authorization stage returns true or a plain object of context keys to allow, and false (or another falsy value) to deny`,
  });
}

// What a value is, for a sentence: "undefined", "a string", "an array",
// "a Date", "an instance of Doc", "an object with a non-enumerable own key
// (doc)". Reads only the value's prototype chain, its tag, its prototype's
// own `constructor` descriptor and, for a plain object, its own keys'
// descriptors, so none of the value's getters or methods runs (a Proxy's
// traps may); never throws.
export function describeValue(value: unknown): string {
  if (value === null) {
    return 'null';
  }
  switch (typeof value) {
    case 'undefined':
      return 'undefined';
    case 'function':
      return 'a function';
    case 'object':
      break;
    default:
      return `a ${typeof value}`;
  }
  try {
    if (Array.isArray(value)) {
      return 'an array';
    }
    const tag = Object.prototype.toString.call(value).slice(8, -1);
    if (tag !== 'Object') {
      return /^[AEIO]/.test(tag) ? `an ${tag}` : `a ${tag}`;
    }
    if (isPlainObject(value)) {
      // (a spread drops a non-enumerable own key, so don't call it plain)
      const hidden = Reflect.ownKeys(value).find(
        (key) => !Object.getOwnPropertyDescriptor(value, key)?.enumerable
      );
      return hidden === undefined
        ? 'a plain object'
        : `an object with a non-enumerable own key (${String(hidden)})`;
    }
    const proto: unknown = Object.getPrototypeOf(value);
    const ctor: unknown = Object.getOwnPropertyDescriptor(
      proto as object,
      'constructor'
    )?.value;
    const name =
      typeof ctor === 'function'
        ? Object.getOwnPropertyDescriptor(ctor, 'name')?.value
        : undefined;
    return typeof name === 'string' && name !== ''
      ? `an instance of ${name}`
      : 'an object whose prototype is not Object.prototype';
  } catch {
    return 'an object that could not be inspected';
  }
}

// A plain object: one whose prototype is null or an Object.prototype (an
// object literal, Object.create(null), JSON.parse's output), of this realm
// or another (a vm context; under Jest's node environment, a value from
// the host realm, such as a structuredClone or fetch().json() result).
// A Proxy's getPrototypeOf trap runs; one that throws means "not plain".
export function isPlainObject(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  try {
    const proto: unknown = Object.getPrototypeOf(value);
    return (
      proto === null ||
      proto === Object.prototype ||
      isRealmObjectPrototype(proto)
    );
  } catch {
    return false;
  }
}

// Whether `proto` is some realm's Object.prototype: tagged Object, with a
// null prototype, and an own `constructor` (a data property) that is a
// function named Object whose own `prototype` is `proto`. Reads
// descriptors, so no getter runs.
function isRealmObjectPrototype(proto: unknown): boolean {
  if (proto === null || typeof proto !== 'object') {
    return false;
  }
  if (
    Object.getPrototypeOf(proto) !== null ||
    Object.prototype.toString.call(proto) !== '[object Object]'
  ) {
    return false;
  }
  const ctor: unknown = Object.getOwnPropertyDescriptor(
    proto,
    'constructor'
  )?.value;
  return (
    typeof ctor === 'function' &&
    Object.getOwnPropertyDescriptor(ctor, 'name')?.value === 'Object' &&
    Object.getOwnPropertyDescriptor(ctor, 'prototype')?.value === proto
  );
}

// Whether spreading `value` keeps everything it holds: a plain object (see
// isPlainObject) or an instance whose data is all own, enumerable fields,
// such as `class Bag { constructor(public post: Post) {} }`: no prototype in its
// chain, below an Object.prototype or null, has an own key other than
// `constructor`, and every own key (a symbol's too) is enumerable. A
// class with methods, getters or other prototype members (an ORM
// document), a Date, a Map, an array or an Error isn't: the spread would
// drop those members (or turn an array's items into "0", "1", … keys).
// Reads only prototypes and own keys' descriptors, so none of the value's
// getters or methods runs (a Proxy's traps may); one that throws means
// "no".
export function spreadKeepsEverything(value: unknown): boolean {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  try {
    if (Array.isArray(value)) {
      return false;
    }
    // A spread copies only enumerable own keys, so a non-enumerable own
    // key (Object.defineProperty(this, 'post', { value }), or the same on
    // a plain object) would be dropped.
    return prototypesHoldOnlyData(value) && hiddenOwnKey(value) === undefined;
  } catch {
    return false;
  }
}

// Whether no prototype in `value`'s chain, below an Object.prototype or
// null, has an own key other than `constructor`. May throw (a Proxy trap).
function prototypesHoldOnlyData(value: object): boolean {
  let proto: unknown = Object.getPrototypeOf(value);
  while (
    proto !== null &&
    proto !== Object.prototype &&
    !isRealmObjectPrototype(proto)
  ) {
    const keys = Reflect.ownKeys(proto as object);
    if (keys.some((key) => key !== 'constructor')) {
      return false;
    }
    proto = Object.getPrototypeOf(proto);
  }
  return true;
}

// The first own key (a symbol's too) of `value` that isn't enumerable, or
// undefined. Reads descriptors only. May throw (a Proxy trap).
function hiddenOwnKey(value: object): PropertyKey | undefined {
  return Reflect.ownKeys(value).find(
    (key) => !Object.getOwnPropertyDescriptor(value, key)?.enumerable
  );
}

// The middle of the sentence for a result spreadKeepsEverything refused:
// what the spread would drop. When the value holds only data and is
// refused for a non-enumerable own key, it names that key; otherwise the
// value isn't a plain object (a class's getters and methods, a Date's
// contents, …). Never throws.
function spreadLoss(value: unknown, spreads: string): string {
  let hidden: PropertyKey | undefined;
  try {
    hidden =
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.prototype.toString.call(value) === '[object Object]' &&
      prototypesHoldOnlyData(value)
        ? hiddenOwnKey(value)
        : undefined;
  } catch {
    hidden = undefined;
  }
  return hidden === undefined
    ? `, not a plain object; the lifecycle spreads ${spreads}, which keeps only an object's own enumerable keys (not a class's getters and methods)`
    : `; the lifecycle spreads ${spreads}, which keeps only an object's own enumerable keys and would drop its non-enumerable own key ${String(hidden)}`;
}

// The stages whose result the lifecycle (or a composed stage) spreads into
// an object: a context, a chained extractor's input, the adapter's
// canonical inputs.
export type SpreadStageName =
  | 'extractAmbient'
  | 'extractInputs'
  | 'sanitizeInputs'
  | 'preAuthorize'
  | 'loadResources'
  | 'finalAuthorize';

// A stage result that is spread must be a plain object whose own keys are
// all enumerable (or an instance whose data is all own, enumerable fields;
// see spreadKeepsEverything), or falsy where the lifecycle takes falsy as
// "nothing" (callers pass only those it does).
// Anything else loses what it holds when spread: a non-enumerable own key,
// a class instance's getters and methods, a Date's or Map's contents, an
// array's shape, a string's characters turned into keys. So it fails the request with a
// 500 instead of running the later stages without what the types say they
// get.
export function assertSpreadContribution(
  value: unknown,
  stage: SpreadStageName
): void {
  if (!value || spreadKeepsEverything(value)) {
    return;
  }
  throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
    reason: `hipthrusts: ${stage} returned ${describeValue(value)}${spreadLoss(value, `${stage}'s result into ${SPREAD_INTO[stage]}`)}, so return a plain object, such as { key: value }, or a falsy value for nothing`,
  });
}
// The keys the lifecycle itself puts on every stage context from
// preAuthorize onward: the sanitized `inputs`, the trusted `ambient` and
// `defer`. Runtime half of ReservedKeysUnshadowed: a preAuthorize,
// loadResources or finalAuthorize contribution (or a part of a composed one)
// may never replace one of them, since every later stage would read the
// replacement as validated input or trusted ambient (an `any`-typed stage
// slips past the type check, so this is not redundant).
const RESERVED_CONTEXT_KEYS: readonly ReservedContextKey[] = [
  'inputs',
  'ambient',
  'defer',
];

export function assertNoReservedKeys(
  stage: 'preAuthorize' | 'loadResources' | 'finalAuthorize',
  contribution: unknown
): void {
  if (contribution === null || typeof contribution !== 'object') {
    return;
  }
  for (const key of RESERVED_CONTEXT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(contribution, key)) {
      throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
        reason: `${stage} returned the reserved context key "${key}"`,
      });
    }
  }
}

// The check for an extractInputs result that is spread into the canonical
// inputs (an adapter's composed extractInputs, or HTPipe's chained one). A
// handler such as `extractInputs: ({ body }) => body` hands the client's
// value through, so the client picks its shape: a JSON array or a string,
// number or boolean is the client's bad input, not an app bug, and fails as
// bad inputs (422, with the same body as a sanitizeInputs failure; the
// reason is kept as the error's cause, server-side). Anything else that a
// spread would lose (a class instance, a Map, a Date, a function) can't come
// from a JSON body, so it stays an app bug (500), as assertSpreadContribution
// has it. A falsy result is "nothing", as before.
export function assertExtractedInputs(value: unknown): void {
  if (
    value &&
    (Array.isArray(value) ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean')
  ) {
    throw new HipBadInputs('User input sanitization failure', undefined, {
      cause: new TypeError(
        `hipthrusts: extractInputs returned ${describeValue(value)}, not a plain object, so the request's inputs are not of the shape the handler takes (a handler that returns the request body as its inputs lets the client pick that shape)`
      ),
    });
  }
  assertSpreadContribution(value, 'extractInputs');
}
const SPREAD_INTO: Record<SpreadStageName, string> = {
  extractAmbient: "the next extractAmbient's input and the merged ambient",
  extractInputs: "the canonical inputs (or the next extractInputs's input)",
  sanitizeInputs: 'the inputs',
  preAuthorize: 'the context',
  loadResources: 'the context',
  finalAuthorize: 'the context',
};

// The lifecycle's stages but etag, in the order they run (index.ts reads
// it, to tell a fragment's stages from what it passes through).
export const ALL_STAGE_KEYS: readonly AllStageKeys[] = [
  'extractAmbient',
  'extractInputs',
  'sanitizeInputs',
  'preAuthorize',
  'loadResources',
  'finalAuthorize',
  'execute',
  'redactResponse',
];

// The keys a fragment (an HTPipe argument, or the handler an adapter gets)
// may have: the stages, etag (which runs before execute), and
// responseMeta, which the HTTP adapters read.
const FRAGMENT_STAGE_KEYS: readonly string[] = ALL_STAGE_KEYS.flatMap((key) =>
  key === 'execute' ? ['etag', key] : [key]
);

// The adapters' options (their second argument), each with an adapter that
// takes it, for the sentence when one is put in a fragment instead.
const ADAPTER_OPTION_KEYS: ReadonlyMap<string, string> = new Map([
  ['onError', 'toExpressHandler'],
  ['afterResponse', 'toExpressHandler'],
  ['finally', 'toExpressHandler'],
  ['scheduleAfterResponse', 'toExpressHandler'],
  ['delegateErrors', 'toExpressHandler'],
  ['allowMalformedBody', 'toHonoHandler'],
  ['gatherContext', 'toNextHandler'],
]);

// The built-ins whose data lives in internal slots, each with a method or
// getter of its own prototype that throws a TypeError for any value
// without that slot (whatever its realm or prototype, a Proxy included) and
// runs none of the value's code.
const SLOT_BRAND_CHECKS: ReadonlyArray<(value: object) => unknown> = [
  (value) => Map.prototype.has.call(value, undefined),
  (value) => Set.prototype.has.call(value, undefined),
  (value) => WeakMap.prototype.has.call(value, {}),
  (value) => WeakSet.prototype.has.call(value, {}),
  (value) => Date.prototype.getTime.call(value),
  (value) =>
    Object.getOwnPropertyDescriptor(RegExp.prototype, 'source')?.get?.call(
      value
    ),
  (value) => Number.prototype.valueOf.call(value),
  (value) => String.prototype.valueOf.call(value),
  (value) => Boolean.prototype.valueOf.call(value),
  (value) => Symbol.prototype.valueOf.call(value),
  (value) => BigInt.prototype.valueOf.call(value),
  (value) =>
    Object.getOwnPropertyDescriptor(
      ArrayBuffer.prototype,
      'byteLength'
    )?.get?.call(value),
];

// Whether a static responseMeta is something the adapters can't read a
// status and headers from, though it is an object: a thenable (a Promise:
// the adapters don't await a static responseMeta), or a built-in whose
// data is in internal slots (a Map, a Set, a WeakMap, a WeakSet, a Date, a
// RegExp, a boxed primitive such as new Number(5), an ArrayBuffer or a view
// of one), whose own properties are empty. Each would be ignored, so a
// header it was meant to carry (a Cache-Control: no-store) would be dropped.
// A plain object, a class instance (its getters included) and an
// Object.create(defaults) are read as before. Reading `then` can run a
// getter or a Proxy trap; one that throws means "not a thenable".
function isUnreadableMeta(value: object): boolean {
  try {
    if (thenOf(value) || isPromiseBrand?.(value) || ArrayBuffer.isView(value)) {
      return true;
    }
  } catch {
    // (a throwing `then` getter: not a thenable; the adapters' read decides)
  }
  return SLOT_BRAND_CHECKS.some((check) => {
    try {
      check(value);
      return true;
    } catch {
      return false;
    }
  });
}

// The run-time half of HTPipe's per-argument check, for plain-JS callers
// and casts the types can't see: `what` (e.g. "HTPipe's argument 2", or
// "toExpressHandler's handler") must be an object whose own keys are
// stages or responseMeta, with each stage a function (or undefined, which
// is no stage, as the types take it) and responseMeta an object that isn't
// an array (nor one isUnreadableMeta refuses), or a function. Anything
// else would be dropped or ignored at run time, the checks it was meant to
// add included, so it throws a TypeError when the pipe is built. `whole`
// is set where `what` is a whole pipe or handler (an adapter's,
// finishPipe's pipe), which is undefined mostly through a missing export
// or an import cycle, not a fragment chosen away.
export function assertFragment(
  value: unknown,
  what: string,
  whole = false
): void {
  if (whole && value === null) {
    throw new TypeError(
      `hipthrusts: ${what} is null, not a pipe (an object of stages)`
    );
  }
  if (value === null || value === undefined) {
    throw new TypeError(
      whole
        ? `hipthrusts: ${what} is undefined: check that the pipe is exported and imported where it is used (an import cycle can leave it undefined)`
        : `hipthrusts: ${what} is ${String(value)}, not a fragment (an object of stages); hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes`
    );
  }
  if (Array.isArray(value)) {
    throw new TypeError(
      `hipthrusts: ${what} is an array, not a fragment (an object of stages); pass each fragment as its own argument`
    );
  }
  if (typeof value === 'function') {
    throw new TypeError(
      `hipthrusts: ${what} is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }`
    );
  }
  if (typeof value !== 'object') {
    throw new TypeError(
      `hipthrusts: ${what} is ${describeValue(value)}, not a fragment (an object of stages)`
    );
  }
  for (const key of Object.keys(value)) {
    const stage = (value as Record<string, unknown>)[key];
    if (key === 'responseMeta') {
      // (the adapters read a static responseMeta's status and headers as
      // properties, never spread it, so a class instance's getters or an
      // Object.create(defaults) serve as well as a plain object)
      if (
        stage !== undefined &&
        typeof stage !== 'function' &&
        (stage === null ||
          typeof stage !== 'object' ||
          Array.isArray(stage) ||
          isUnreadableMeta(stage))
      ) {
        let kind = describeValue(stage);
        try {
          if (thenOf(stage)) {
            kind = 'a Promise or other thenable';
          }
        } catch {
          // (a throwing `then` getter: describe it as it is)
        }
        throw new TypeError(
          `hipthrusts: ${what}'s responseMeta is ${kind}; responseMeta is an object ({ status, headers }) or a function of the final context that returns one`
        );
      }
      continue;
    }
    if (ADAPTER_OPTION_KEYS.has(key)) {
      throw new TypeError(
        `hipthrusts: ${what} has the key ${JSON.stringify(key)}, which is an adapter option, not a stage: pass it as the adapter's second argument, as ${ADAPTER_OPTION_KEYS.get(key)}(pipe, { ${key} })`
      );
    }
    if (!FRAGMENT_STAGE_KEYS.includes(key)) {
      const closest = closestFragmentKey(key);
      throw new TypeError(
        `hipthrusts: ${what} has the key ${JSON.stringify(key)}, which is not a stage or responseMeta, so it would be ignored; ${
          closest
            ? `did you mean ${closest}?`
            : `check its spelling (the stages: ${FRAGMENT_STAGE_KEYS.join(', ')}), or keep other data outside the stages: { note, handler }`
        }`
      );
    }
    if (stage !== undefined && typeof stage !== 'function') {
      throw new TypeError(
        `hipthrusts: ${what}'s ${key} is ${describeValue(stage)}, not a function; a stage is a function (leave the key out, or set it to undefined, for no ${key} stage)`
      );
    }
  }
}

// The stage key (or responseMeta) a misspelt key was most likely meant to
// be, as the types' Closest (src/pipe-state.ts) picks it: the one it
// equals ignoring case, `_`, `-` and s for z (finalAuthorise), else the
// first with the longest shared prefix, of at least 5 letters (execut,
// loadResource); undefined for none.
function closestFragmentKey(key: string): string | undefined {
  const norm = (s: string) =>
    s.replace(/[_-]/g, '').toLowerCase().replace(/s/g, 'z');
  const k = norm(key);
  let best: string | undefined;
  let bestLength = 4;
  for (const candidate of [...FRAGMENT_STAGE_KEYS, 'responseMeta']) {
    const c = norm(candidate);
    if (k === c) {
      return candidate;
    }
    let length = 0;
    while (length < k.length && k[length] === c[length]) {
      length++;
    }
    if (length > bestLength) {
      best = candidate;
      bestLength = length;
    }
  }
  return best;
}
