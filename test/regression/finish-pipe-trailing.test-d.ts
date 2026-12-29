// finishPipe trailing stages, overridden, re-piped and generic.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
type User = { id: string };
const San = { sanitizeInputs: () => ({ q: 'x' }) };
const base = HTPipe(San, {
  preAuthorize: () => ({ principal: { id: 'u' } as User, tenant: 't' }),
});
// annotated trailing stages that read nothing
const finished = finishPipe(base, {
  finalAuthorize: (_c: {}) => true,
  execute: (_c: {}) => 1,
  redactResponse: (x: number) => x,
});
toExpressHandler(finished);
// (its stages declare a context they read nothing from, as in the HTPipe
// form below; before this release, finishPipe composed them with the
// pipe's keys in their context)
// main: TS2345 Argument of type '{ preAuthorize: () => boolean; sanitizeInputs: () => { q: string;…
toExpressHandler(HTPipe({ ...finished, preAuthorize: () => true }));
toExpressHandler(
  HTPipe(base, {
    finalAuthorize: (_c: {}) => true,
    execute: (_c: {}) => 1,
    redactResponse: (x: number) => x,
  })
);
toExpressHandler(
  HTPipe({
    ...HTPipe(base, {
      finalAuthorize: (_c: {}) => true,
      execute: (_c: {}) => 1,
      redactResponse: (x: number) => x,
    }),
    preAuthorize: () => true,
  })
);
// any contribution
const anyPre = HTPipe(San, { preAuthorize: (): any => true });
toExpressHandler(
  finishPipe(anyPre, {
    loadResources: () => ({ d: 1 }),
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// trailing preAuthorize in finishPipe
toExpressHandler(
  finishPipe(base, {
    preAuthorize: (c) => c.principal.id !== '',
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (x) => x,
  })
);
// re-pipe a finished result after an extra earlier-kind stage
toExpressHandler(HTPipe(finished, { preAuthorize: () => ({ extra: 1 }) }));
// override a stage with the same one: execute
toExpressHandler(HTPipe({ ...finished, execute: () => 2 }));
// generic usage
function mk<T extends { id: string }>(load: () => T) {
  return finishPipe(
    HTPipe(
      San,
      { preAuthorize: () => true },
      { loadResources: () => ({ doc: load() }) }
    ),
    {
      finalAuthorize: (c) => !!c.doc.id,
      execute: (c) => c.doc,
      // main: an error (TS2339 Property 'id' does not exist on type '[ExecOut<…)
      redactResponse: (x) => ({ id: x.id }),
    }
  );
}
toExpressHandler(mk(() => ({ id: 'a', secret: 's' })));

describe('finish-pipe-trailing', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
