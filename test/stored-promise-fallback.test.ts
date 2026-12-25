// The stored-value check of the sync stage helpers where node:util's
// types.isPromise can't be had: Node 20.0-20.15, 21 and 22.0-22.2 (no
// process.getBuiltinModule), or a runtime without Node APIs. Each test loads
// a fresh copy of the library with process.getBuiltinModule hidden or
// broken, which is how the module decides at load time.
import vm from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  runSite,
  storedValueSites,
  type StoredValueSite,
} from './fixtures/stored-value-sites.js';

async function loadWithGetBuiltinModule(getBuiltinModule: unknown) {
  const original = process.getBuiltinModule;
  (process as any).getBuiltinModule = getBuiltinModule;
  try {
    vi.resetModules();
    const hip = await import('../src/index.js');
    const stageResults: Record<string, unknown> =
      await import('../src/stage-results.js');
    return { hip, check: stageResults.storedPromiseCheck };
  } finally {
    process.getBuiltinModule = original;
  }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
let unhandled: ReturnType<typeof vi.fn<(reason: unknown) => void>>;
beforeEach(() => {
  unhandled = vi.fn<(reason: unknown) => void>();
  process.on('unhandledRejection', unhandled);
});
afterEach(async () => {
  await settle();
  process.off('unhandledRejection', unhandled);
  expect(unhandled).not.toHaveBeenCalled();
});

describe('which check the module picks when it loads', () => {
  const realGetBuiltinModule = process.getBuiltinModule;
  it.each<[string, unknown]>([
    ['process.getBuiltinModule is missing', undefined],
    [
      'process.getBuiltinModule throws',
      () => {
        throw new Error('no builtins here');
      },
    ],
    ['node:util has no types', () => ({})],
    [
      'types.isPromise is a polyfill that guesses',
      () => ({
        types: {
          isPromise: (value: unknown) =>
            value instanceof Promise ||
            Object.prototype.toString.call(value) === '[object Promise]',
        },
      }),
    ],
  ])('the fallback, when %s', async (_label, getBuiltinModule) => {
    expect((await loadWithGetBuiltinModule(getBuiltinModule)).check).toBe(
      'fallback'
    );
  });

  it.skipIf(typeof realGetBuiltinModule !== 'function')(
    "the brand check, with Node's process.getBuiltinModule",
    async () => {
      expect((await loadWithGetBuiltinModule(realGetBuiltinModule)).check).toBe(
        'brand'
      );
    }
  );
});

describe('the fallback check, at each helper', async () => {
  const { hip, check } = await loadWithGetBuiltinModule(undefined);

  class SubPromise<T> extends Promise<T> {}
  class RetaggedPromise<T> extends Promise<T> {
    get [Symbol.toStringTag]() {
      return 'Retagged';
    }
  }

  // A native Promise is a 500, and its rejection is marked handled.
  const promises: Array<[string, () => unknown]> = [
    [
      'a rejecting async result',
      async () => {
        throw new Error('boom');
      },
    ],
    ['a rejecting Promise subclass', () => SubPromise.reject(new Error('sub'))],
    [
      'a rejecting Promise subclass with its own tag',
      () => RetaggedPromise.reject(new Error('retagged')),
    ],
    [
      'a rejecting Promise from another realm',
      () => vm.runInNewContext('Promise.reject(new Error("other realm"))'),
    ],
  ];

  // Not Promises, but presenting as one: a 500 too, and none of their
  // methods is called.
  const fakes: Array<[string, () => unknown, () => void]> = (() => {
    const spies = { tagged: vi.fn(), inherited: vi.fn() };
    return [
      [
        'an object created from Promise.prototype',
        () => Object.create(Promise.prototype),
        () => {},
      ],
      [
        'an object tagged as a Promise, with a then',
        () => ({ [Symbol.toStringTag]: 'Promise', then: spies.tagged }),
        () => expect(spies.tagged).not.toHaveBeenCalled(),
      ],
      [
        'an object inheriting Promise.prototype, with its own then',
        () =>
          Object.setPrototypeOf({ then: spies.inherited }, Promise.prototype),
        () => expect(spies.inherited).not.toHaveBeenCalled(),
      ],
    ];
  })();

  // Stored unchanged, with no error and none of their methods called.
  class Principal {
    static constructions = 0;
    constructor() {
      Principal.constructions++;
    }
  }
  const stored: Array<[string, () => unknown, () => void]> = (() => {
    const lazyThen = vi.fn();
    const constructionsBefore = { count: 0 };
    return [
      ['a plain object', () => ({ ok: true }), () => {}],
      [
        'a class instance',
        () => {
          const principal = new Principal();
          constructionsBefore.count = Principal.constructions;
          return principal;
        },
        () => expect(Principal.constructions).toBe(constructionsBefore.count),
      ],
      [
        'a lazy thenable',
        () => ({ then: lazyThen, exec: lazyThen }),
        () => expect(lazyThen).not.toHaveBeenCalled(),
      ],
      [
        'a revoked Proxy',
        () => {
          const { proxy, revoke } = Proxy.revocable({}, {});
          revoke();
          return proxy;
        },
        () => {},
      ],
      [
        'a Proxy whose get throws',
        () =>
          new Proxy(
            {},
            {
              get() {
                throw new Error('no such key');
              },
            }
          ),
        () => {},
      ],
      [
        'an object whose Symbol.toStringTag getter throws',
        () => ({
          get [Symbol.toStringTag](): string {
            throw new Error('tag');
          },
        }),
        () => {},
      ],
    ];
  })();

  const expect500 = (site: StoredValueSite, error: unknown) => {
    expect(check).toBe('fallback');
    expect(error).toBeInstanceOf(hip.HipInternal);
    expect((error as InstanceType<typeof hip.HipInternal>).detail).toEqual({
      reason: site.reason,
    });
  };

  for (const site of storedValueSites(hip)) {
    for (const [label, make] of promises) {
      it(`${site.name}: ${label} is a 500 and leaves no unhandled rejection`, async () => {
        const run = await runSite(hip, site, make);
        expect500(site, run.error);
        if (site.stage !== 'redactResponse') {
          expect(run.executed).toBe(false);
        }
      });
    }

    for (const [label, make, verify] of fakes) {
      it(`${site.name}: ${label} is a 500 and none of its methods is called`, async () => {
        expect500(site, (await runSite(hip, site, make)).error);
        verify();
      });
    }

    for (const [label, make, verify] of stored) {
      it(`${site.name}: ${label} is stored unchanged`, async () => {
        expect(check).toBe('fallback');
        let value: unknown;
        const run = await runSite(hip, site, () => (value = make()));
        expect(run.error).toBeUndefined();
        expect(run.stored).toBe(value);
        verify();
      });
    }
  }
});
