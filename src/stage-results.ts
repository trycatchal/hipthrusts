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
