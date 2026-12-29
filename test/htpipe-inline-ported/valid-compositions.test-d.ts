// Statements with unannotated inline stages, in their supported form:
// through HTPipeWithInfer, which infers those stages. pnpm check:refused
// also type-checks each statement marked `// htpipe-rejects: inline` with
// HTPipe in place of HTPipeWithInfer, and fails unless HTPipe rejects it
// with InlineMsg's sentence (HTPipe infers no stage types). Ported from the
// cases a check-only HTPipe design refused; the ones refused here for
// another reason are left out, with a note.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HTPipe,
  finishPipe,
  PreAuthorize,
  HTPipeWithInfer,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
import { toTrpcProcedure } from '../../src/trpc.js';

type User = { id: string };
const San = { sanitizeInputs: () => ({ id: 'x' }) };
// 1. generic factory handing to an adapter inside the generic
function makeGet<T extends { id: string }>(load: (id: string) => Promise<T>) {
  const h = HTPipe(
    San,
    { preAuthorize: () => ({ principal: { id: 'u' } as User }) },
    {
      loadResources: async (c: { inputs: { id: string } }) => ({
        doc: await load(c.inputs.id),
      }),
    },
    {
      finalAuthorize: (c: { doc: T; principal: User }) =>
        c.doc.id === c.principal.id,
    },
    {
      execute: (c: { doc: T }) => c.doc,
      redactResponse: (d: T) => ({ id: d.id }),
    }
  );
  // main: an error too (TS2345)
  // @ts-expect-error - this handler can't be checked: a fragment's type is any, or a check depends on a type parameter; give the fragment a type, or adapt the pipe where its types are concrete (a generic function can return the pipe instead)
  return toExpressHandler(h);
}
// 2. generic factory returning the pipe, adapter outside
function makePipe<T>(v: T) {
  return HTPipe(San, {
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: () => v,
    redactResponse: (x: T) => ({ x }),
  });
}
// 4. a hand-written interface config
interface MyConf {
  sanitizeInputs(): {};
  preAuthorize(): boolean;
  finalAuthorize(): boolean;
  execute(): number;
  redactResponse(x: number): number;
}
declare const conf: MyConf;
// 7. inline inference
// htpipe-rejects: inline
toExpressHandler(
  HTPipeWithInfer(
    San,
    { preAuthorize: () => ({ principal: { id: 'u' } }) },
    {
      finalAuthorize: (c) => c.principal.id === c.inputs.id,
      execute: (c) => c.principal,
      redactResponse: (u) => ({ id: u.id }),
    }
  )
);
// 9. a stage typed with the full computed ctx incl defer
// htpipe-rejects: inline
toExpressHandler(
  HTPipeWithInfer(
    San,
    { preAuthorize: () => true },
    {
      finalAuthorize: () => true,
      execute: (c) => {
        c.defer(() => {});
        return 1;
      },
      redactResponse: (x: number) => x,
    }
  )
);
describe('valid-compositions', () => {
  it('type-checks as recorded', () => {});
});
