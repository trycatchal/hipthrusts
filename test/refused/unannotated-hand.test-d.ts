// Refused: an unannotated stage parameter, in a hand-written config given
// to an adapter (a literal, or `{ ...pipe, stage: (c) => … }`), that reads
// a key. Refused since round 18: the adapter's shape typed the parameter
// any, so nothing it read was checked (a read of a key no stage provides
// compiled, and an authorizer reading it passed everyone). It is now typed
// HipUnannotatedContext<"…">, which has no keys.
//
// The cases below are valid code: each reads a key a stage before it
// provides. The refusal rejects them with TS2339, "Property 'inputs' does
// not exist on type 'HipUnannotatedContext<"hipthrusts: execute's
// parameter has no type annotation, …">'". The rewrite: annotate the
// parameter, (c: { inputs: { id: string } }) => …, or wrap the object in
// HTPipeWithInfer({ … }) or the adapter's define*Handler({ … }), which
// infer it. (1.4.0 compiles these.)
//
// Each line the refusal rejects ends with `// refused: unannotated-hand`.

import { describe, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

const Pipe = HTPipe(
  {
    sanitizeInputs: (u: { params: { id?: string } }) => ({
      id: String(u.params.id),
    }),
  },
  { preAuthorize: () => ({ user: { id: 'u' } }), finalAuthorize: () => true },
  { execute: () => ({ ok: 1 }), redactResponse: (u: { ok: number }) => u }
);

describe('an unannotated stage that reads what the stages before it provide', () => {
  it('in a spread override', () => {
    toExpressHandler({
      ...Pipe,
      execute: (c) => ({ id: c.inputs.id }), // refused: unannotated-hand
      redactResponse: (u: { id: string }) => u,
    });
    toExpressHandler({
      ...Pipe,
      finalAuthorize: (c) => c.user.id !== '', // refused: unannotated-hand
    });
  });
  it('in a literal', () => {
    toExpressHandler({
      sanitizeInputs: (u: { query: { o?: string } }) => ({ o: u.query.o }),
      preAuthorize: (c) => c.inputs.o !== 'x', // refused: unannotated-hand
      finalAuthorize: () => true,
      execute: () => ({ ok: 1 }),
      redactResponse: (u) => ({ ok: u?.ok }), // refused: unannotated-hand
    });
  });
});
