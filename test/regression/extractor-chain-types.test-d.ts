// A later extractAmbient (or extractInputs) gets the raw input with the
// earlier one's output spread over it, so a key the earlier one returns must
// have the type the later one reads it as.
// Each @ts-expect-error records the error these types report on the
// next line; a `main:` note says what the 1.x types reported there.

import { describe, expectTypeOf, it } from 'vitest';
import { HTPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare function v<T>(): T;
type Headers = Record<string, string | undefined>;
// a shared fragment lifts a header as a string; a route fragment reads it
// as a boolean
const FromHeader = {
  extractAmbient: (raw: { req: { headers: Headers } }) => ({
    isAdmin: raw.req.headers['x-admin'] ?? 'false',
  }),
};
const AdminFlag = {
  extractAmbient: (raw: { isAdmin: boolean }) => ({ admin: raw.isAdmin }),
};
const San = { sanitizeInputs: () => ({}) };
const AdminOnly = {
  preAuthorize: (c: { ambient: { admin: boolean } }) => c.ambient.admin,
};
const Pre = { preAuthorize: () => true };
const Fin = { finalAuthorize: () => true };
const Exec = { execute: () => ({ secret: 'admin data' }) };
const Red = { redactResponse: (u: { secret: string }) => u };

// main: compiles
// @ts-expect-error - extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string
toExpressHandler(HTPipe(FromHeader, AdminFlag, San, AdminOnly, Fin, Exec, Red));
// main: an error too (TS2345)
// prettier-ignore
// @ts-expect-error - extractAmbient reads raw.isAdmin as boolean, but the extractAmbient before it returns it as string
toExpressHandler(HTPipe(HTPipe(FromHeader), HTPipe(AdminFlag, San, AdminOnly, Fin, Exec, Red)));
const Limit = { extractInputs: () => ({ limit: '10' }) };
const ReadsLimit = {
  extractInputs: (raw: { limit: number }) => ({ n: raw.limit }),
};
// main: an error too (TS2345)
// @ts-expect-error - extractInputs reads canonical.limit as number, but the extractInputs before it returns it as string
toExpressHandler(HTPipe(Limit, ReadsLimit, San, AdminOnly, Fin, Exec, Red));
// a later one that may be undefined
declare const maybeFlag: {
  extractAmbient?: (raw: { isAdmin: boolean }) => { admin: boolean };
};
// main: compiles
// @ts-expect-error - extractAmbient may be undefined (an optional key, Partial or | undefined); hipthrusts doesn't compose a stage that may be missing: branch inside it, declaring its result with the keys optional, as TypeScript types flag ? x : {} as {}: (raw): { user?: … } => (flag ? extract(raw) : {}), or choose between two whole pipes
toExpressHandler(HTPipe(FromHeader, maybeFlag, San, Pre, Fin, Exec, Red));

// compiles: the types agree, or the later one reads other keys
const FlagHeader = { extractAmbient: () => ({ isAdmin: v<boolean>() }) };
toExpressHandler(HTPipe(FlagHeader, AdminFlag, San, AdminOnly, Fin, Exec, Red));
const Tenant = { extractAmbient: () => ({ tenant: 't1' }) };
// main: an error (TS2345)
// prettier-ignore
toExpressHandler(HTPipe(Tenant, { extractAmbient: (raw: { req: unknown }) => ({ admin: !!raw.req }) }, San, AdminOnly, Fin, Exec, Red));

describe('extractor-chain-types', () => {
  it('type-checks as recorded', () => {
    expectTypeOf(AdminFlag).not.toBeAny();
  });
});
