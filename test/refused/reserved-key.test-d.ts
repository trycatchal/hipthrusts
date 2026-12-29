// Refused: a preAuthorize, loadResources or finalAuthorize result with an
// `inputs` or `ambient` key. Before, the lifecycle spread it over the
// context, so it REPLACED ctx.inputs / ctx.ambient for every later stage,
// and the types modelled that (a reader of a key the replacement lacked got
// a sentence naming the replacing stage). The cases below are valid code:
// each replacement keeps what the later stages read. But the same form
// fails open when the value isn't the stage's own (a loader that spreads a
// stored record with a field named `inputs` hands that data to later stages
// as sanitized input), so the lifecycle now reserves both keys, as it does
// `defer`, and refuses them with "<stage> contributes ctx.inputs, but that
// key is reserved by the lifecycle; rename it" (and a HipInternal at run
// time). The rewrite: return what the stage adds under a key of its own
// (`{ requestedBy }`, not `{ inputs: { ...ctx.inputs, requestedBy } }`).
//
// Each line the refusal rejects ends with `// refused: reserved-key`.
// pnpm check:refused checks that each fails with that sentence and that
// nothing else fails. Reviving support should make the marked lines
// compile.

import { describe, expectTypeOf, it } from 'vitest';
import {
  HTPipe,
  HTPipeWithInfer,
  withDefaultImplementations,
} from '../../src/index.js';
import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
import { defineTrpcProcedure } from '../../src/trpc.js';

type User = { id: string; org: string; banned: boolean };
type Doc = { org: string; title: string };
declare const find: (f: { org?: string }) => Promise<Doc[]>;

const Front = HTPipe(
  { extractAmbient: (): { user: User } => ({ user: null! }) },
  {
    sanitizeInputs: (u: { query: { org?: string } }) => ({
      org: String(u.query.org),
    }),
  }
);
const Tail = {
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};

describe('a preAuthorize that returns inputs, keeping what is read', () => {
  it('with the spread the replacement sentence named', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: {
          ambient: { user: User };
          inputs: { org: string };
        }) =>
          c.ambient.user.org === c.inputs.org && {
            inputs: { ...c.inputs, requestedBy: c.ambient.user.id },
          },
      },
      {
        loadResources: async (c: {
          inputs: { org: string; requestedBy: string };
        }) => ({ list: await find({ org: c.inputs.org }) }),
      },
      Tail
    );
    toExpressHandler(p); // refused: reserved-key
  });
  it('read by an inline stage', () => {
    const p = HTPipeWithInfer(
      Front,
      { preAuthorize: () => ({ inputs: { ownerId: 'u' } }) },
      {
        loadResources: (c) => {
          expectTypeOf(c.inputs).toEqualTypeOf<{ ownerId: string }>();
          return { owner: c.inputs.ownerId };
        },
      },
      Tail
    );
    toExpressHandler(p); // refused: reserved-key
  });
});

describe('a preAuthorize that returns ambient, keeping what is read', () => {
  it('compiles with the spread', () => {
    const p = HTPipe(
      Front,
      {
        preAuthorize: (c: { ambient: { user: User } }) => ({
          ambient: { ...c.ambient, reqId: 'r1' },
        }),
      },
      {
        finalAuthorize: (c: { ambient: { user: User; reqId: string } }) =>
          !c.ambient.user.banned && c.ambient.reqId !== '',
        execute: () => ({ ok: true }),
        redactResponse: (u: { ok: boolean }) => u,
      }
    );
    toExpressHandler(p); // refused: reserved-key
  });
});

describe('a define*Handler stage', () => {
  it('reads the replacing inputs', () => {
    // prettier-ignore
    defineExpressHandler({ // refused: reserved-key
      sanitizeInputs: (u: { query: { org?: string } }) => ({
        org: String(u.query.org),
      }),
      preAuthorize: () => ({ inputs: { requestedBy: 'u' } }),
      loadResources: (c: { inputs: { requestedBy: string } }) => ({
        doc: { title: c.inputs.requestedBy },
      }),
      finalAuthorize: () => true,
      execute: (c: { doc: { title: string } }) => ({ ok: c.doc.title }),
      redactResponse: (u: { ok: string }) => u,
    });
  });
  it('defineTrpcProcedure, too', () => {
    // prettier-ignore
    defineTrpcProcedure({ // refused: reserved-key
      sanitizeInputs: (u: { org: string }) => u,
      preAuthorize: () => ({ inputs: { requestedBy: 'u' } }),
      finalAuthorize: (c: { inputs: { requestedBy: string } }) =>
        c.inputs.requestedBy !== '',
      execute: () => 1,
      redactResponse: (u: number) => u,
    });
  });
});

describe('a config whose state the types cannot read (an index signature)', () => {
  type Cfg<Pre> = { [k: string]: unknown } & {
    sanitizeInputs: (u: unknown) => { org: string };
    preAuthorize: () => Pre;
    loadResources: (c: { inputs: { org: string } }) => { list: string[] };
    finalAuthorize: () => boolean;
    execute: (c: { list: string[] }) => string[];
    redactResponse: (u: string[]) => string[];
  };
  it('a replacement that keeps org', () => {
    withDefaultImplementations(
      null! as Cfg<{ inputs: { org: string; by: string } }> // refused: reserved-key
    );
  });
});
