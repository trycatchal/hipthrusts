// Generic wrappers: over a document type, a generic stage, a naked fragment.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, HTPipeWithInfer } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
const San = { sanitizeInputs: () => ({ a: 1 }) };
const Pre = { preAuthorize: () => true };
// generic over a document type (not a naked fragment)
function crud<D extends { id: string }>(load: () => Promise<D>) {
  return HTPipeWithInfer(
    San,
    Pre,
    { loadResources: async () => ({ doc: await load() }) },
    {
      finalAuthorize: (c) => !!c.doc.id,
      execute: (c) => c.doc,
      redactResponse: (d) => ({ id: d.id }),
    }
  );
}
// a fragment typed by a generic stage
function withPre<R extends boolean>(f: () => R) {
  return HTPipe(San, { preAuthorize: f });
}
// naked generic fragment
function wrap<T extends { finalAuthorize: () => boolean }>(t: T) {
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { a: number; }; }' is not assignable to p…)
  return HTPipe(San, Pre, t);
}

describe('generic-wrapper-variants', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
