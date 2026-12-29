// An extractor typed with an index signature (Record<string, V>): a key a
// stage reads as optional, which the result has only through the index
// signature, must take V (tsc doesn't compare an index signature with an
// optional key, but at run time the key may be there with a V); merged
// with another extractor's result, the index signature keeps that one's
// declared keys; and beside a key of a type V doesn't allow, the merged
// type has no value, so it is refused.
import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../src/index.js';
import type { HipAdapterGate } from '../src/index.js';
import { toExpressHandler } from '../src/express.js';

type Msg<T> =
  HipAdapterGate<T, {}> extends { hipthrusts_error: infer M } ? M : 'ok';

const San = {
  sanitizeInputs: (u: unknown) => ({}),
  preAuthorize: () => true as const,
};
const Flags = {
  extractAmbient: (raw: unknown): Record<string, boolean> => ({ beta: true }),
};
const User = {
  extractAmbient: (raw: unknown) => ({ user: true }) as { user: boolean },
};
const Beta2 = {
  extractAmbient: (raw: unknown) => ({ beta2: true }) as { beta2: boolean },
};
const Req = { extractAmbient: (raw: unknown) => ({ reqId: 'r1' }) };
const Exec = {
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
const RoleReader = {
  finalAuthorize: (c: { ambient: { user?: { role: 'member' } } }) =>
    c.ambient.user?.role !== 'member',
};

type IndexUserMsg =
  "hipthrusts: finalAuthorize reads ctx.ambient.user as an object, but the stages before finalAuthorize provide ctx.ambient with an index signature, so user may be there as boolean; declare user in extractAmbient's result type";
type DeclaredUserMsg =
  'hipthrusts: finalAuthorize reads ctx.ambient.user as an object, but the stages before finalAuthorize provide it as boolean';

describe('an optional key covered only by an index signature', () => {
  it('must take the index signature values', () => {
    const one = HTPipe(San, Flags, RoleReader, Exec);
    expectTypeOf<Msg<typeof one>>().toEqualTypeOf<IndexUserMsg>();
    const after = HTPipe(San, Beta2, Flags, RoleReader, Exec);
    expectTypeOf<Msg<typeof after>>().toEqualTypeOf<IndexUserMsg>();
  });
  it('is accepted when it takes them', () => {
    const ok = HTPipe(
      San,
      Flags,
      {
        finalAuthorize: (c: { ambient: { beta?: boolean; user?: boolean } }) =>
          c.ambient.beta === true,
      },
      Exec
    );
    toExpressHandler(ok);
    // (a required one is refused: the value may not have it)
    const required = HTPipe(
      San,
      Flags,
      { finalAuthorize: (c: { ambient: { beta: boolean } }) => c.ambient.beta },
      Exec
    );
    expectTypeOf<
      Msg<typeof required>
    >().toEqualTypeOf<"hipthrusts: finalAuthorize reads ctx.ambient.beta, but the stages before finalAuthorize provide ctx.ambient as a type with an index signature, which may not have it; declare beta in extractAmbient's result type">();
  });
});

describe('an index-signature result merged with another extractor', () => {
  it("keeps the other's declared keys", () => {
    // (the merged type was the index signature alone, so the reader's
    // optional user, typed an object, met only the index signature)
    const three = HTPipe(San, Flags, User, Beta2, RoleReader, Exec);
    expectTypeOf<Msg<typeof three>>().toEqualTypeOf<DeclaredUserMsg>();
    const ok = HTPipe(
      San,
      Flags,
      User,
      Beta2,
      {
        finalAuthorize: (c: { ambient: { user: boolean; beta2: boolean } }) =>
          c.ambient.user && c.ambient.beta2,
      },
      Exec
    );
    toExpressHandler(ok);
  });
  it("is refused beside a key of a type the index signature doesn't allow", () => {
    const sentence =
      "two extractAmbient stages' results are merged into one object, but one returns a type with an index signature and the other returns reqId with a type that index signature doesn't allow; return the index-signature type under a key (flags: Record<string, …>)";
    // @ts-expect-error - (the sentence above)
    const before = HTPipe(San, Flags, Req);
    // @ts-expect-error - (the sentence above)
    const after = HTPipe(San, Req, Flags);
    expectTypeOf(before).not.toBeNever();
    expectTypeOf(after).not.toBeNever();
    expectTypeOf<
      Msg<typeof before>
    >().toEqualTypeOf<`hipthrusts: ${typeof sentence}`>();
    // (nested under a key, it is fine)
    const nested = HTPipe(
      San,
      {
        extractAmbient: (raw: unknown) => ({
          flags: { beta: true } as Record<string, boolean>,
        }),
      },
      Req,
      {
        finalAuthorize: (c: {
          ambient: { flags: Record<string, boolean>; reqId: string };
        }) => c.ambient.flags.beta === true && c.ambient.reqId !== '',
      },
      Exec
    );
    toExpressHandler(nested);
  });
});
