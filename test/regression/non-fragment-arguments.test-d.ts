// HTPipe and finishPipe arguments that aren't fragments: a misspelt stage
// key, a bare stage function, an array, a primitive, a fragment that may
// be missing. The lifecycle would drop each one at run time, the check it
// was meant to add included, so each is refused with a sentence.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe, FinalAuthorize, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

type User = { id: string; role: 'admin' | 'member' };
type Doc = { ownerId: string };
declare const flag: boolean;
const Base = HTPipe(
  { extractAmbient: (raw: { user: User }) => ({ user: raw.user }) },
  {
    preAuthorize: (c: { ambient: { user: User } }) => ({
      principal: c.ambient.user,
    }),
  },
  { sanitizeInputs: (u: { id: string }) => ({ id: u.id }) }
);
const LoadDoc = {
  loadResources: (c: { inputs: { id: string } }) => ({
    doc: { ownerId: c.inputs.id },
  }),
};
const RequireOwner = FinalAuthorize(
  (c: { doc: Doc; principal: User }) => c.doc.ownerId === c.principal.id
);
const AdminOnly = FinalAuthorize(
  (c: { principal: User }) => c.principal.role === 'admin'
);
const Exec = { execute: (c: { doc: Doc }) => ({ ownerId: c.doc.ownerId }) };
const Redact = {
  redactResponse: (u: { ownerId: string }) => ({ id: u.ownerId }),
};
const Full = HTPipe(Base, LoadDoc, RequireOwner, Exec, Redact);

// a misspelt stage key, inline
toExpressHandler(
  // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
  HTPipe(
    Base,
    LoadDoc,
    RequireOwner,
    // main: an error too (TS2561)
    // @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
    {
      finalAuthorise: (c: { principal: User }) => c.principal.role === 'admin',
    },
    Exec,
    Redact
  )
);
// a misspelt stage key, in a named fragment
const AdminCheck = {
  finalAuthorise: (c: { principal: User }) => c.principal.role === 'admin',
};
// main: an error too (TS2559)
// @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler(HTPipe(Full, AdminCheck));
// next to a real stage (main: compiles, and the check never runs)
const AdminExec = {
  finalAuthorise: (c: { principal: User }) => c.principal.role === 'admin',
  execute: (c: { doc: Doc }) => ({ ownerId: c.doc.ownerId }),
};
// @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler(HTPipe(Base, LoadDoc, RequireOwner, AdminExec, Redact));
// other misspellings: case, a dropped letter, a key nothing is close to
// main: an error too (TS2769)
// @ts-expect-error - finalauthorize is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler(HTPipe(Full, { finalauthorize: AdminOnly.finalAuthorize }));
// main: an error too (TS2769)
// @ts-expect-error - execut is not a stage or responseMeta, so it would be ignored; did you mean execute?
toExpressHandler(HTPipe(Full, { execut: (c: { doc: Doc }) => c.doc.ownerId }));
// main: an error too (TS2769)
// @ts-expect-error - extractAmbiant is not a stage or responseMeta, so it would be ignored; did you mean extractAmbient?
toExpressHandler(HTPipe({ extractAmbiant: () => ({}) }, Full));
// main: compiles
// @ts-expect-error - note is not a stage or responseMeta, so it would be ignored; check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse)
toExpressHandler(HTPipe(Full, { ...AdminOnly, note: 'admins only' }));
// a spread of a pipe result with a misspelt key, at the adapter (main:
// compiles, and the check never runs)
// @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler({ ...Full, finalAuthorise: AdminOnly.finalAuthorize });
const Spread = { ...Full, finalAuthorise: AdminOnly.finalAuthorize };
// @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler(Spread);
// in finishPipe's handler (main: an error too, TS2561)
toExpressHandler(
  // @ts-expect-error - this finishPipe call has a type error (reported at the call), so its handler can't be checked here
  finishPipe(HTPipe(Base, LoadDoc, RequireOwner), {
    // @ts-expect-error - TS2561 Object literal may only specify known properties, but 'finalAuthorise' does not exist in type …
    finalAuthorise: (c: { principal: User }) => c.principal.role === 'admin',
    execute: (c) => ({ ownerId: c.doc.ownerId }),
    redactResponse: (u) => ({ id: u.ownerId }),
  })
);
// as finishPipe's pipe
// @ts-expect-error - finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?
toExpressHandler(finishPipe(HTPipe(Full, AdminCheck), Redact));

// a stage function instead of a fragment (main: an error too, TS2769)
// @ts-expect-error - argument 2 is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }
toExpressHandler(HTPipe(Full, AdminOnly.finalAuthorize));
// @ts-expect-error - argument 2 is a function, not a fragment (an object of stages); put it under its stage key, as in { finalAuthorize: check }
toExpressHandler(HTPipe(Full, () => true));
// an array (main: an error too, TS2769)
// @ts-expect-error - argument 2 is an array, not a fragment (an object of stages); pass each fragment as its own argument
toExpressHandler(HTPipe(Full, [AdminOnly]));
// @ts-expect-error - argument 2 is an array, not a fragment (an object of stages); pass each fragment as its own argument
toExpressHandler(HTPipe(Full, [AdminOnly] as const));
// primitives (main: an error too, TS2769)
// @ts-expect-error - argument 2 is 'admin', not a fragment (an object of stages)
toExpressHandler(HTPipe(Full, 'admin'));
// @ts-expect-error - argument 2 is 42, not a fragment (an object of stages)
toExpressHandler(HTPipe(Full, 42));
// a fragment that may be missing (main: an error too, TS2769)
declare const maybeCheck: typeof AdminOnly | undefined;
// @ts-expect-error - argument 2 may be undefined; hipthrusts doesn't compose a fragment that may be missing: make its stages conditional instead, or choose between two whole pipes
toExpressHandler(HTPipe(Full, maybeCheck));

// still compile: responseMeta and etag fragments, a pipe result (its
// type-only marks are not keys the check looks at), a generic wrapper, and
// the rewrite of a conditional check (an empty fragment, HTPipe(Full, {}),
// is refused: see test/refused/empty-fragment.test-d.ts)
toExpressHandler(HTPipe(Full, { responseMeta: { status: 201 } }));
toExpressHandler(
  HTPipe(Base, LoadDoc, RequireOwner, { etag: () => 'v1' }, Exec, Redact)
);
toExpressHandler(HTPipe(HTPipe(Base, LoadDoc), RequireOwner, Exec, Redact));
toExpressHandler({ ...Full, responseMeta: { status: 201 } });
function withBase<T extends object>(frag: T) {
  return HTPipe(Base, frag);
}
toExpressHandler(HTPipe(withBase(LoadDoc), RequireOwner, Exec, Redact));
toExpressHandler(
  HTPipe(Full, {
    finalAuthorize: (c: { principal: User }) =>
      flag ? c.principal.role === 'admin' : true,
  })
);

describe('non-fragment-arguments', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
