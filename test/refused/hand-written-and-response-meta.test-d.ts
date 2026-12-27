// REFUSED CASES: hand-written configs and responseMeta (round 15).
// Valid, safe code that HTPipe's refusals reject, kept in the form it had
// while it was supported (no @ts-expect-error for the refusals), so that
// support can be revived. Reviving support should make the marked lines
// compile; pnpm check:refused then says to remove their markers.
// Each rejected line ends with `// refused: <id>` (see README.md for the
// refusals, their sentences and the rewrites).
//
// A hand-written config (an object given to an adapter or core entry
// point, not an HTPipe or finishPipe result) gets HTPipe's stage
// refusals: a stage that may be undefined, typed any, typed as a union of
// functions, or with an optional or union context parameter (a union with
// a non-object member included, in a fragment too). And so does
// a functional responseMeta, in a fragment or a config: the adapters call
// it with the final context. (An object responseMeta, optional or not, is
// not a stage; define*Handler's results, already checked, are left alone.)
//
// (Since 1.5.0 an adapter takes only a pipe: the hand-written configs
// below report plain-config-at-adapter first.)

import { HTPipe, finishPipe } from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';
declare const flag: boolean;
type Ctx = { inputs: { id: string } };
const Required = {
  sanitizeInputs: (u: unknown) => ({ id: String(u) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ok: true }),
  redactResponse: (u: { ok: boolean }) => u,
};
declare const maybeLoad: (() => { doc: number }) | undefined;
declare const anyStage: any;
declare const checkA: (c: Ctx) => boolean;
declare const checkB: (c: Ctx) => { role: string };
// hand-written configs
// prettier-ignore
toExpressHandler({ ...Required, loadResources: maybeLoad }); // refused: plain-config-at-adapter
// prettier-ignore
toExpressHandler({ ...Required, etag: flag ? () => 'v1' : undefined }); // refused: plain-config-at-adapter
// prettier-ignore
toExpressHandler({ ...Required, loadResources: anyStage }); // refused: plain-config-at-adapter
// prettier-ignore
toExpressHandler({ ...Required, finalAuthorize: flag ? checkA : checkB }); // refused: plain-config-at-adapter
// prettier-ignore
toExpressHandler({ ...Required, finalAuthorize: (c?: Ctx) => !!c }); // refused: plain-config-at-adapter
// prettier-ignore
toExpressHandler({ // refused: plain-config-at-adapter
  ...Required,
  finalAuthorize: (c: Ctx | { inputs: { id: number } }) => !!c.inputs,
});
// responseMeta, in a fragment and in a config
declare const meta: (c: { response: { ok: boolean } }) => { status: number };
declare const metaB: (c: Ctx) => { status: number };
// prettier-ignore
toExpressHandler(HTPipe(Required, { responseMeta: flag ? meta : undefined })); // refused: maybe-stage
// prettier-ignore
toExpressHandler({ ...Required, responseMeta: flag ? meta : undefined }); // refused: plain-config-at-adapter
// prettier-ignore
toExpressHandler(HTPipe(Required, { responseMeta: anyStage })); // refused: any-stage
// prettier-ignore
toExpressHandler(
  HTPipe(Required, { responseMeta: (c?: { response: { ok: boolean } }) => ({ status: c ? 200 : 500 }) }) // refused: ctx-union
);
// prettier-ignore
toExpressHandler(
  finishPipe(HTPipe(Required), { responseMeta: flag ? meta : metaB }) // refused: union-fn
);
// a context union with a non-object member, in a fragment and a config
// (the context is always an object; a union of non-objects alone, such as
// boolean, gets "… context parameter is not typed as an object")
const Pre = { preAuthorize: () => v<{ doc: boolean } | true>() };
declare function v<T>(): T;
// prettier-ignore
toExpressHandler(HTPipe(Required, Pre, { etag: (c: { doc: boolean } | true) => (c === true ? undefined : 'v1') })); // refused: ctx-union
// prettier-ignore
toExpressHandler({ ...Required, execute: (c: Ctx | number) => ({ ok: typeof c !== 'number' }) }); // refused: plain-config-at-adapter
// a responseMeta context typed with an index signature, as other stages'
// prettier-ignore
toExpressHandler(HTPipe(Required, { responseMeta: (c: Record<string, boolean>) => ({ status: c.created ? 201 : 200 }) })); // refused: index-ctx
