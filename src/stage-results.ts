// Runtime checks on what a stage returned. Internal: not an entry point.
import { HipInternal, INTERNAL_ERROR_MESSAGE } from './errors.js';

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
// presentsAsPromise) fails the request too, failing closed, but none of its
// code runs, so a rejection it may carry isn't marked handled; the one
// exception is an instance of a replaced global `Promise` (see
// markGlobalPromiseInstance).
export function assertStoredValueNotPromise(
  value: unknown,
  source: StoredValueSource
): void {
  if (
    value === null ||
    (typeof value !== 'object' && typeof value !== 'function')
  ) {
    return;
  }
  const isNative = isPromiseBrand ? isPromiseBrand(value) : false;
  if (!isNative && !presentsAsPromise(value)) {
    return;
  }
  // Without the brand check a value that presents as a Promise may be a
  // native one, so it is marked too. On one that isn't, the built-in `then`
  // throws its brand check before running any of the value's code.
  if (isNative || !isPromiseBrand) {
    markRejectionHandled(value);
  }
  if (!isNative) {
    markGlobalPromiseInstance(value);
  }
  throw new HipInternal(INTERNAL_ERROR_MESSAGE, {
    reason:
      'slice' in source
        ? `${source.stage} slice ${JSON.stringify(source.slice)} returned a Promise; slices must be synchronous`
        : `${source.stage} projector returned a Promise (${source.helper}); projectors must be synchronous`,
  });
}

// %Promise.prototype%: the prototype of what an `async` function returns.
// It is the engine's own even where an app has replaced the global `Promise`
// (zone.js, `global.Promise = require('bluebird')`), so it is taken from
// there and not from the global.
const intrinsicPromisePrototype: { then: unknown; constructor: unknown } =
  Object.getPrototypeOf((async () => {})());
const intrinsicPromise = intrinsicPromisePrototype.constructor;

// The engine's check for a Promise's internal slot: node:util's
// types.isPromise. It runs none of the value's code (no property read, no
// Proxy trap), never throws, and answers by the slot alone, whatever
// the value's realm or prototype and whatever the global `Promise` is.
// node:util isn't imported: this module runs on edge runtimes too (the Hono
// adapter), so the check is looked up through process.getBuiltinModule
// (Node 20.16+ and 22.3+, Bun, Deno). It is used only if it tells a Promise
// from an object that merely inherits Promise.prototype or has a `then`,
// so a polyfill that guesses isn't taken for it. Anywhere else (Node
// 20.0-20.15, 21, 22.0-22.2, a runtime without Node APIs) it is undefined
// and presentsAsPromise decides alone.
function loadPromiseBrandCheck(): ((value: unknown) => boolean) | undefined {
  try {
    const proc = (globalThis as { process?: { getBuiltinModule?: unknown } })
      .process;
    if (typeof proc?.getBuiltinModule !== 'function') {
      return undefined;
    }
    const isPromise: unknown = proc.getBuiltinModule.call(proc, 'node:util')
      ?.types?.isPromise;
    if (typeof isPromise !== 'function') {
      return undefined;
    }
    const check = isPromise as (value: unknown) => boolean;
    if (
      check((async () => {})()) === true &&
      check(Object.create(intrinsicPromisePrototype)) === false &&
      check({ then() {} }) === false
    ) {
      return check;
    }
  } catch {
    // no usable node:util; fall back
  }
  return undefined;
}

const isPromiseBrand = loadPromiseBrandCheck();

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
// follows.
function markRejectionHandled(value: object): void {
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
function markGlobalPromiseInstance(value: object): void {
  try {
    const GlobalPromise = globalThis.Promise;
    if (
      GlobalPromise === intrinsicPromise ||
      !(value instanceof GlobalPromise)
    ) {
      return;
    }
    GlobalPromise.prototype.then.call(value, undefined, () => {});
  } catch {
    // a broken library or instance; the 500 follows either way
  }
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
// They fail the request with a 500 instead. Other objects, class instances
// included, still pass as before.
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
}
