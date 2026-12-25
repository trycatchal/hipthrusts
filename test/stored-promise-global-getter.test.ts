// A global `Promise` whose getter throws (an odd sandbox or polyfill) must
// not turn the stored-value check, or the marking of what `onError` returns,
// into a raw error: the value still presents as a Promise, so the check
// fails with the usual 500 and the marking returns normally.
import { describe, expect, it } from 'vitest';
import { HipInternal } from '../src/index.js';
import {
  assertStoredValueNotPromise,
  markPromiseRejectionHandled,
} from '../src/stage-results.js';

function withThrowingGlobalPromise<T>(run: () => T): T {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'Promise')!;
  Object.defineProperty(globalThis, 'Promise', {
    configurable: true,
    get() {
      throw new Error('global Promise getter');
    },
  });
  try {
    return run();
  } finally {
    Object.defineProperty(globalThis, 'Promise', descriptor);
  }
}

describe('a global Promise getter that throws', () => {
  const presentsAsPromise = { [Symbol.toStringTag]: 'Promise' };

  it('still fails the stored-value check with HipInternal', () => {
    let thrown: unknown;
    withThrowingGlobalPromise(() => {
      try {
        assertStoredValueNotPromise(presentsAsPromise, {
          stage: 'preAuthorize',
          helper: 'PreAuthorizeTo',
        });
      } catch (error) {
        thrown = error;
      }
    });
    expect(thrown).toBeInstanceOf(HipInternal);
  });

  it('lets the onError marking return normally', () => {
    const result = withThrowingGlobalPromise(() =>
      markPromiseRejectionHandled(presentsAsPromise)
    );
    expect(result).toBe(true);
  });
});
