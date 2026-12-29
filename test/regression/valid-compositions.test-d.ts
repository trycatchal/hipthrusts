// Ordinary valid code that should compile.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
// Ordinary valid code that should compile.
import {
  HTPipe,
  HTPipeWithInfer,
  finishPipe,
  PreAuthorize,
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
  // @ts-expect-error - TS2345 Argument of type '{ loadResources: (context: { inputs: { id: string; }; }) => PromiseOrSync<{ doc: T; }…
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
toExpressHandler(makePipe(1));
// 3. chained redactors
toExpressHandler(
  HTPipe(
    San,
    { preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1 },
    { redactResponse: (x: number) => String(x) },
    { redactResponse: (y: string) => y.length }
  )
);
// 4. a hand-written interface config
interface MyConf {
  sanitizeInputs(): {};
  preAuthorize(): boolean;
  finalAuthorize(): boolean;
  execute(): number;
  redactResponse(x: number): number;
}
declare const conf: MyConf;
toExpressHandler(HTPipe(conf));
toTrpcProcedure(HTPipe(conf));
// 5. optional key provided as optional
toExpressHandler(
  // compiles (main: TS2345 Argument of type '{ sanitizeInputs: () => { id: string; }; } & { preAuthorize: () =…)
  HTPipe(
    San,
    { preAuthorize: (): { tenant?: string } => ({}) },
    {
      finalAuthorize: (c: { tenant?: string }) => c.tenant !== 'x',
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);
// 6. a context typed any, or an index signature with any values (the
// opt-out); an index signature with other values is refused (see
// index-signature-context)
toExpressHandler(
  // compiles (main: compiles; it rejected the Record<string, unknown> form)
  HTPipe(
    San,
    { preAuthorize: () => true },
    {
      finalAuthorize: (c: Record<string, any>) => !!c,
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);
// 7. inline inference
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
// 8. PreAuthorize helper
toExpressHandler(
  HTPipe(
    San,
    PreAuthorize(() => true),
    {
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);
// 9. a stage typed with the full computed ctx incl defer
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
// 10. responseMeta on a fragment
toExpressHandler(
  HTPipe(
    San,
    { preAuthorize: () => true },
    {
      finalAuthorize: () => true,
      execute: () => 1,
      redactResponse: (x: number) => x,
      responseMeta: { status: 201 },
    }
  )
);
// 11. async loadResources returning union with a discriminant, finalAuthorize narrows
toExpressHandler(
  HTPipe(
    San,
    { preAuthorize: () => true },
    { loadResources: async () => ({ doc: { id: 'a' } as User | null }) },
    {
      finalAuthorize: (c: { doc: User | null }) => c.doc !== null,
      execute: () => 1,
      redactResponse: (x: number) => x,
    }
  )
);

describe('valid-compositions', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(0).toBeNumber();
  });
});
