// The sentences reported AT a call (an HTPipeWithInfer or stagesAfter
// argument), which a type-level test can't read: each snippet is
// type-checked with the TypeScript compiler against src, and the test
// asserts the errors' text. (An @ts-expect-error only says that there is
// an error, not what it says.)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'test', '__call_sentences__');

const header = `
import { HTPipe, HTPipeWithInfer, stagesAfter, finishPipe } from '../../src/index.js';
const Base = HTPipe(
  { sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) },
  { preAuthorize: () => ({ user: { id: 'u' } }) }
);
void finishPipe;
`;

// Each snippet, as its own module (a statement or a few).
const SNIPPETS = {
  typoInferOnly: `HTPipeWithInfer(Base, { exectue: (c) => c.inputs });`,
  typoAfterOnly: `stagesAfter(Base, { loadResource: async (c) => ({ doc: c.inputs.id }) });`,
  typoInferClose: `HTPipeWithInfer(Base, { finalAuthorise: (c) => c.user.id === 'u' });`,
  nonFnInfer: `HTPipeWithInfer(Base, { finalAuthorize: true });`,
  nonFnAfter: `stagesAfter(Base, { finalAuthorize: true });`,
  nonFnFinish: `finishPipe(Base, { finalAuthorize: true });`,
  nonFnHTPipe: `HTPipe(Base, { finalAuthorize: true });`,
  arrayCtx: `HTPipe(Base, { finalAuthorize: (c: string[]) => c.length > 0 });`,
  authString: `HTPipe(Base, { finalAuthorize: () => 'yes' });`,
  authBranded: `type UserId = string & { __brand: 'UserId' };
HTPipe(Base, { finalAuthorize: (c: { user: { id: string } }) => c.user.id as UserId });`,
  authArray: `HTPipe(Base, { finalAuthorize: (c: { user: { id: string } }) => c.user.id !== '' && [c.user.id] });`,
  authMap: `HTPipe(Base, { finalAuthorize: (c: { user: { id: string } }) => new Map([[c.user.id, 1]]) });`,
  authSet: `HTPipe(Base, { finalAuthorize: async () => new Set(['a']) });`,
  authReadonlyMap: `declare const m: ReadonlyMap<string, number>;
HTPipe(Base, { finalAuthorize: () => m });`,
  authSearchParams: `HTPipe(Base, { finalAuthorize: () => new URLSearchParams() });`,
  authError: `HTPipe(Base, { finalAuthorize: () => new Error('no') });`,
  preArray: `HTPipe({ sanitizeInputs: () => ({}) }, { preAuthorize: () => ['a'] as const });`,
  inferAuthAtAdapter: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler(HTPipeWithInfer(Base, { finalAuthorize: (c) => c.user.id }, { execute: () => 1, redactResponse: (u: number) => u }));`,
  handLiteral: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: (c: { doc: { owner: string } }) => c.doc.owner === 'x',
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  defineDefer: `import { defineExpressHandler } from '../../src/express.js';
defineExpressHandler({
  sanitizeInputs: (u: { query: { q?: string } }) => ({ q: String(u.query.q) }),
  preAuthorize: () => true,
  loadResources: async () => ({ defer: 'later', doc: 1 }),
  finalAuthorize: () => true,
  execute: (c) => ({ d: c.doc }),
  redactResponse: (u) => u,
});`,
  defineLiteral: `import { defineExpressHandler } from '../../src/express.js';
defineExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: (c: { doc: { owner: string } }) => c.doc.owner === 'x',
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  handUnannotated: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => ({ id: c.inputs.id }),
  redactResponse: (u: { id: string }) => u,
});`,
  plainExpress: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainExpressFactory: `import { makeExpressHandlerFactory } from '../../src/express.js';
makeExpressHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainHono: `import { toHonoHandler, makeHonoHandlerFactory } from '../../src/hono.js';
toHonoHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
makeHonoHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainFastify: `import { toFastifyHandler, makeFastifyHandlerFactory } from '../../src/fastify.js';
toFastifyHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
makeFastifyHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainNext: `import { toNextHandler, makeNextHandlerFactory } from '../../src/next.js';
toNextHandler({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
makeNextHandlerFactory({})({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  plainTrpc: `import { toTrpcProcedure } from '../../src/trpc.js';
toTrpcProcedure({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });`,
  spreadMetaUnannotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler({ ...P, responseMeta: (ctx) => ({ headers: { 'x-id': ctx.inputs.id } }) });`,
  spreadMetaRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler(HTPipeWithInfer(P, { responseMeta: (ctx) => ({ headers: { 'x-id': ctx.inputs.id } }) }));`,
  spreadExecUnannotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler({ ...P, execute: (c) => c.inputs.id.length });`,
  spreadExecAnnotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler({ ...P, execute: (c: { inputs: { id: string } }) => c.inputs.id.length });`,
  defineFailedAtAdapter: `import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
const P = defineExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => 'yes',
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u) => u,
});
toExpressHandler(P);`,
  defineTypeArgs: `import { defineExpressHandler } from '../../src/express.js';
type In = { params: { id: string } };
type Safe = { id: string };
defineExpressHandler<In, Safe>({
  sanitizeInputs: (u: In) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  defineTypeArgsEmpty: `import { defineHonoHandler } from '../../src/hono.js';
defineHonoHandler<{}>({
  sanitizeInputs: (u: { query: { q: string } }) => ({ q: u.query.q }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  defineTypeArgsUnknown: `import { defineFastifyHandler } from '../../src/fastify.js';
import { defineNextHandler } from '../../src/next.js';
const cfg = {
  sanitizeInputs: (u: { query: { q: string } }) => ({ q: u.query.q }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u: number) => u,
};
defineFastifyHandler<unknown>(cfg);
defineNextHandler<typeof cfg>(cfg);`,
  defineTypeArgsUnannotated: `import { defineExpressHandler } from '../../src/express.js';
type In = { params: { id: string } };
type Safe = { id: string };
defineExpressHandler<In, Safe>({
  sanitizeInputs: (u) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: (c) => c.inputs.id !== '',
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});`,
  defineTypeArgsAdapted: `import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
type In = { params: { id: string } };
toExpressHandler(defineExpressHandler<In>({
  sanitizeInputs: (u) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
}));`,
  defineTypeArgsRemoved: `import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
toExpressHandler(defineExpressHandler({
  sanitizeInputs: (u) => ({ id: String(u.params.id) }),
  preAuthorize: () => true,
  finalAuthorize: (c) => c.inputs.id !== '',
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
}));`,
  defineTypeArgsTrpc: `import { defineTrpcProcedure } from '../../src/trpc.js';
defineTrpcProcedure<{ id: string }>({
  sanitizeInputs: (u: unknown) => ({ id: String(u) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u: number) => u,
});`,
  defineGenericOutput: `import { defineTrpcProcedure } from '../../src/trpc.js';
export function mk<T>(parse: (u: unknown) => T) {
  return defineTrpcProcedure({
    sanitizeInputs: (i) => parse(i),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: (c) => c.inputs,
    redactResponse: (u) => u,
  });
}`,
  defineGenericAnnotated: `import { defineTrpcProcedure, toTrpcProcedure } from '../../src/trpc.js';
export function mk<T>(parse: (u: unknown) => T) {
  return defineTrpcProcedure({
    sanitizeInputs: (i) => parse(i),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: (c: { inputs: T }) => c.inputs,
    redactResponse: (u: T) => u,
  });
}
export const p = toTrpcProcedure(mk((u) => String(u)));`,
  httpHandlerConfig: `import { defineExpressHandler } from '../../src/express.js';
import type { ExpressRaw } from '../../src/express.js';
import type { HttpHandlerConfig } from '../../src/http-adapter.js';
type In = { params: { id: string } };
const cfg: HttpHandlerConfig<ExpressRaw, In, { id: string }> = {
  sanitizeInputs: (u) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
};
defineExpressHandler(cfg);
HTPipe(cfg);`,
  httpHandlerConfigDropped: `import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
type In = { params: { id: string } };
const cfg = defineExpressHandler({
  sanitizeInputs: (u: In) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
export const h = toExpressHandler(cfg);`,
  metaDefineFn: `import { defineExpressHandler } from '../../src/express.js';
defineExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  responseMeta: (ctx) => ({ status: '201' }),
});`,
  metaDefineStatic: `import { defineExpressHandler } from '../../src/express.js';
import { defineHonoHandler } from '../../src/hono.js';
import { defineNextHandler } from '../../src/next.js';
import { defineFastifyHandler } from '../../src/fastify.js';
defineExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  responseMeta: { status: 201, header: { 'cache-control': 'no-store' } },
});
defineHonoHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  responseMeta: { status: 201, header: { 'cache-control': 'no-store' } },
});
defineNextHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  responseMeta: { status: 201, header: { 'cache-control': 'no-store' } },
});
defineFastifyHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  responseMeta: { status: 201, header: { 'cache-control': 'no-store' } },
});`,
  metaInferFn: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipeWithInfer(P, { responseMeta: (ctx) => ({ status: '201' }) });`,
  metaInferFnKey: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipeWithInfer(P, { responseMeta: (ctx) => ({ status: 201, header: { 'x-id': String(ctx.response) } }) });`,
  metaInferAsync: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipeWithInfer(P, { responseMeta: async () => ({ status: 201 }) });`,
  metaHTPipeStatic: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipe(P, { responseMeta: { status: '201' } });`,
  metaHeaderObject: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipe(P, { responseMeta: { headers: { 'x-a': { b: 1 } } } });`,
  metaStagesAfter: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
stagesAfter(P, { responseMeta: { status: 201, header: {} } });`,
  metaFinishPipe: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
finishPipe(P, { responseMeta: { status: '201' } });`,
  metaHonoStatic: `import { toHonoHandler } from '../../src/hono.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toHonoHandler({ ...P, responseMeta: { header: { 'cache-control': 'no-store' } } });`,
  metaHonoAnnotated: `import { toHonoHandler } from '../../src/hono.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toHonoHandler({ ...P, responseMeta: (ctx: { response: number }) => ({ status: '201' }) });`,
  metaValid: `import { toExpressHandler } from '../../src/express.js';
import { toHonoHandler } from '../../src/hono.js';
import type { ResponseMeta } from '../../src/http-adapter.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
declare const flag: boolean;
declare const meta: ResponseMeta;
toExpressHandler(HTPipeWithInfer(P, { responseMeta: (ctx) => ({ status: ctx.response === 1 ? 201 : 200, headers: { 'x-n': String(ctx.response) } }) }));
toExpressHandler(HTPipeWithInfer(P, { responseMeta: () => (flag ? { status: 201 } : {}) }));
toExpressHandler(HTPipe(P, { responseMeta: meta }));
toExpressHandler(HTPipe(P, stagesAfter(P, { responseMeta: { headers: { 'cache-control': 'no-store' } } })));
toHonoHandler({ ...P, responseMeta: { status: 201, headers: { 'cache-control': 'no-store' } } });
toHonoHandler({ ...P, responseMeta: (ctx: { response: number }): ResponseMeta => ({ status: ctx.response }) });
toExpressHandler(finishPipe(P, { responseMeta: { status: 201 } }));
interface Headers1 { 'cache-control': string }
declare const h1: Headers1;
toExpressHandler(HTPipeWithInfer(P, { responseMeta: { headers: h1 } }));
toExpressHandler(HTPipeWithInfer(P, { responseMeta: () => ({ status: 201, headers: h1 }) }));
toExpressHandler(HTPipeWithInfer(P, { responseMeta: flag ? { status: 201 } : (c) => ({ status: c.response === 1 ? 202 : 203 }) }));
toExpressHandler(HTPipeWithInfer(P, { responseMeta: flag ? { status: 201 } : () => ({ status: 202 }) }));`,
  trpcDefineMeta: `import { defineTrpcProcedure } from '../../src/trpc.js';
defineTrpcProcedure({
  sanitizeInputs: (u: { id: string }) => ({ id: u.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  responseMeta: { status: 201 },
});`,
  trpcSharedPipe: `import { toTrpcProcedure } from '../../src/trpc.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toTrpcProcedure({ ...P, responseMeta: { status: 201 } });
toTrpcProcedure(HTPipeWithInfer(P, { responseMeta: (ctx) => ({ headers: { 'x-n': String(ctx.response) } }) }));`,
  trpcSpreadUnannotated: `import { toTrpcProcedure } from '../../src/trpc.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toTrpcProcedure({ ...P, execute: (c) => c.inputs.id });`,
  optionKeys: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipe(P, { onError: () => undefined });
HTPipeWithInfer(P, { finally: () => undefined });
stagesAfter(P, { scheduleAfterResponse: (run: () => Promise<void>) => void run() });
toExpressHandler({ ...P, afterResponse: () => undefined });
defineExpressHandler({
  sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
  delegateErrors: true,
});`,
  optionKeysRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
toExpressHandler(P, { onError: () => undefined, finally: () => undefined, afterResponse: () => undefined, delegateErrors: true });`,
  keptRedactor: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ n: 1, m: 'a' }), redactResponse: (u) => ({ m: u.m }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ m: 'b' }) }));`,
  keptRedactorRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ n: 1, m: 'a' }), redactResponse: (u) => ({ m: u.m }) });
const { execute: _e, redactResponse: _r, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ m: 'b' }), redactResponse: (u) => ({ m: u.m }) }));`,
  keptRedactorAnnotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ n: 1, m: 'a' }), redactResponse: (u: { m: string }) => ({ m: u.m }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ m: 'b' }) }));`,
  twoPipeSpread: `import { toExpressHandler } from '../../src/express.js';
const A = HTPipe({ sanitizeInputs: (u: { params: { id: string } }) => ({ id: u.params.id }) });
const B = HTPipe({ preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u: number) => u });
toExpressHandler({ ...B, ...A });
toExpressHandler(HTPipe(A, B));`,
  early_express: `import { defineExpressHandler as def, toExpressHandler as to } from '../../src/express.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.params.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(rest);`,
  early_express_rewrite: `import { defineExpressHandler as def, toExpressHandler as to } from '../../src/express.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.params.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(def({ ...rest, sanitizeInputs: (i) => ({ id: String(i.params.id) }) }));
to(def({ ...rest, sanitizeInputs: (i) => ({ n: String(i.params.id) }) }));`,
  early_hono: `import { defineHonoHandler as def, toHonoHandler as to } from '../../src/hono.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.query.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(rest);`,
  early_hono_rewrite: `import { defineHonoHandler as def, toHonoHandler as to } from '../../src/hono.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.query.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(def({ ...rest, sanitizeInputs: (i) => ({ id: String(i.query.id) }) }));
to(def({ ...rest, sanitizeInputs: (i) => ({ n: String(i.query.id) }) }));`,
  early_next: `import { defineNextHandler as def, toNextHandler as to } from '../../src/next.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.query.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(rest);`,
  early_next_rewrite: `import { defineNextHandler as def, toNextHandler as to } from '../../src/next.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.query.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(def({ ...rest, sanitizeInputs: (i) => ({ id: String(i.query.id) }) }));
to(def({ ...rest, sanitizeInputs: (i) => ({ n: String(i.query.id) }) }));`,
  early_fastify: `import { defineFastifyHandler as def, toFastifyHandler as to } from '../../src/fastify.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.query.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(rest);`,
  early_fastify_rewrite: `import { defineFastifyHandler as def, toFastifyHandler as to } from '../../src/fastify.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i.query.id) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(def({ ...rest, sanitizeInputs: (i) => ({ id: String(i.query.id) }) }));
to(def({ ...rest, sanitizeInputs: (i) => ({ n: String(i.query.id) }) }));`,
  early_trpc: `import { defineTrpcProcedure as def, toTrpcProcedure as to } from '../../src/trpc.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(rest);`,
  early_trpc_rewrite: `import { defineTrpcProcedure as def, toTrpcProcedure as to } from '../../src/trpc.js';
const d = def({
  sanitizeInputs: (i) => ({ id: String(i) }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
const { sanitizeInputs: _s, ...rest } = d;
to(def({ ...rest, sanitizeInputs: (i: { id: string }) => ({ id: i.id }) }));
to(def({ ...rest, sanitizeInputs: (i: { id: string }) => ({ n: i.id }) }));`,
  early_ambient: `import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
const d = defineExpressHandler({
  extractAmbient: (raw) => ({ ip: String(raw.req.ip) }),
  sanitizeInputs: (i) => ({ id: String(i.params.id) }),
  preAuthorize: (c) => c.ambient.ip !== '',
  finalAuthorize: () => true,
  execute: (c) => c.inputs.id,
  redactResponse: (u) => u,
});
toExpressHandler({ ...d, extractAmbient: (raw: { req: { ip?: string } }) => ({ ip: String(raw.req.ip) }) });
const { extractAmbient: _a, ...rest } = d;
toExpressHandler(defineExpressHandler({ ...rest, extractAmbient: (raw) => ({ ip: String(raw.req.ips[0]) }) }));`,
  defineTypeArgsExtract: `import { defineExpressHandler } from '../../src/express.js';
type In = { params: { id: string } };
defineExpressHandler<In>({
  extractAmbient: (r) => ({ ip: r.ip }),
  extractInputs: (r) => ({ id: r.params.id }),
  sanitizeInputs: (i) => ({ id: i.id }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u) => u,
});`,
  defineTypeArgsAny: `import { defineExpressHandler } from '../../src/express.js';
import { defineHonoHandler } from '../../src/hono.js';
const cfg = {
  sanitizeInputs: (u: { query: { q: string } }) => ({ q: u.query.q }),
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => 1,
  redactResponse: (u: number) => u,
};
defineExpressHandler<any>(cfg);
defineExpressHandler<any, any>(cfg);
defineHonoHandler<never>(cfg);`,
  metaNotObject: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipeWithInfer(P, { responseMeta: 'x' });
HTPipeWithInfer(P, { responseMeta: [201] });
HTPipeWithInfer(P, { responseMeta: () => 201 });
HTPipeWithInfer(P, { responseMeta: () => null });
HTPipeWithInfer(P, { responseMeta: () => [201] });
HTPipe(P, { responseMeta: null });`,
  metaHeaderKey: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
HTPipe(P, { responseMeta: { status: 201, 'cache-control': 'no-store' } });
HTPipeWithInfer(P, { responseMeta: () => ({ Location: '/x' }) });
HTPipe(P, { responseMeta: { statusCode: 201 } });
HTPipe(P, { responseMeta: { status: 201, body: 'x' } });`,
  metaGeneric: `import { defineExpressHandler, toExpressHandler } from '../../src/express.js';
import type { ResponseMeta } from '../../src/http-adapter.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
export function a<T extends number>(s: T) { return HTPipeWithInfer(P, { responseMeta: { status: s } }); }
export function b<H extends Record<string, string>>(h: H) { return HTPipeWithInfer(P, { responseMeta: () => ({ headers: h }) }); }
export function c<M extends ResponseMeta>(m: M) { return HTPipeWithInfer(P, { responseMeta: m }); }
export function d<M extends ResponseMeta>(m: M) { return HTPipeWithInfer(P, { responseMeta: () => m }); }
export function e<T extends number>(s: T) {
  return defineExpressHandler({
    sanitizeInputs: (u) => ({ id: String(u.params.id) }),
    preAuthorize: () => true,
    finalAuthorize: () => true,
    execute: () => 1,
    redactResponse: (u) => u,
    responseMeta: () => ({ status: s }),
  });
}
export const h = toExpressHandler(e(201));`,
  metaIndex: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
const hdrs: Record<string, string> = { 'cache-control': 'no-store' };
declare const mixed: { [k: string]: string | number };
declare const loose: { [k: string]: unknown };
declare const byNumber: { [k: number]: string };
HTPipeWithInfer(P, { responseMeta: hdrs });
HTPipeWithInfer(P, { responseMeta: () => hdrs });
HTPipe(P, { responseMeta: hdrs });
HTPipe(P, { responseMeta: mixed });
HTPipe(P, { responseMeta: loose });
HTPipe(P, { responseMeta: byNumber });
toExpressHandler({ ...P, responseMeta: hdrs });
defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u, responseMeta: hdrs });`,
  metaIndexRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
const hdrs: Record<string, string> = { 'cache-control': 'no-store' };
toExpressHandler(HTPipeWithInfer(P, { responseMeta: { headers: hdrs } }));
toExpressHandler(HTPipeWithInfer(P, { responseMeta: () => ({ headers: hdrs }) }));`,
  metaUndefined: `const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
declare const flag: boolean;
HTPipeWithInfer(P, { responseMeta: () => {} });
HTPipeWithInfer(P, { responseMeta: () => undefined });
HTPipeWithInfer(P, { responseMeta: () => (flag ? { status: 201 } : undefined) });
HTPipe(P, { responseMeta: (): { status: number } | void => undefined });`,
  metaUndefinedRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u });
declare const flag: boolean;
toExpressHandler(HTPipeWithInfer(P, { responseMeta: () => (flag ? { status: 201 } : {}) }));`,
  keptRedactorWider: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _d, ...restD } = D;
toExpressHandler(defineExpressHandler({ ...restD, execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
toExpressHandler(HTPipeWithInfer(rest, { execute: (): { pub: string; secret: string; token?: string } => ({ pub: 'a', secret: 's' }) }));`,
  keptRedactorNested: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ user: { name: 'a' }, list: [{ id: 1 }] }), redactResponse: (u) => ({ ...u }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ user: { name: 'a', password: 'p' }, list: [{ id: 1 }] }) }));
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ user: { name: 'a' }, list: [{ id: 1, hash: 'h' }] }) }));
const O = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: (): { pub?: string } => ({}), redactResponse: (u) => ({ ...u }) });
const { execute: _o, ...restO } = O;
toExpressHandler(HTPipeWithInfer(restO, { execute: (): Record<string, string> => ({}) }));`,
  keptRedactorNarrow: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const found: { pub: string; secret: string } | null;
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => found, redactResponse: (u) => u && { pub: u.pub } });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => found! }));
toExpressHandler(HTPipeWithInfer(P, { execute: () => found! }));
type U = { id: string; name: string };
declare function byId(): Promise<U | undefined>;
declare function orFail(): Promise<U>;
const B = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => byId(), redactResponse: (u) => u && { id: u.id } });
const { execute: _b, ...restB } = B;
toExpressHandler(HTPipeWithInfer(restB, { execute: () => orFail() }));
toExpressHandler(HTPipe(B, { execute: async () => (await byId())! }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => found, redactResponse: (u) => u && { pub: u.pub } });
const { execute: _d, ...restD } = D;
toExpressHandler(defineExpressHandler({ ...restD, execute: () => found! }));`,
  keptRedactorChain: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
type T = { pub: string; secret: string };
declare const found: T | null;
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => found, redactResponse: (u) => { if (!u) return null; const { secret: _s, ...r } = u; return r; } });
const { execute: _1, ...r1 } = P;
const P2 = HTPipeWithInfer(r1, { execute: () => found! });
const { execute: _2, ...r2 } = P2;
toExpressHandler(HTPipeWithInfer(r2, { execute: () => ({ pub: 'a', secret: 's', token: 'TOKEN' }) }));
toExpressHandler(HTPipeWithInfer(P2, { execute: () => ({ pub: 'a', secret: 's', token: 'TOKEN' }) }));
const P3 = HTPipeWithInfer(r2, { execute: () => found! });
const { execute: _3, ...r3 } = P3;
toExpressHandler(HTPipeWithInfer(r3, { execute: () => ({ pub: 'a', secret: 's', token: 'TOKEN' }) }));
const { finalAuthorize: _f, ...rf } = P2;
const PF = HTPipeWithInfer(rf, { finalAuthorize: () => true });
const { execute: _4, ...r4 } = PF;
toExpressHandler(HTPipeWithInfer(r4, { execute: () => ({ pub: 'a', secret: 's', token: 'TOKEN' }) }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => found, redactResponse: (u) => { if (!u) return null; const { secret: _s, ...r } = u; return r; } });
const { execute: _d, ...rd } = D;
const D2 = defineExpressHandler({ ...rd, execute: () => found! });
const { execute: _d2, ...rd2 } = D2;
toExpressHandler(defineExpressHandler({ ...rd2, execute: () => ({ pub: 'a', secret: 's', token: 'TOKEN' }) }));`,
  keptRedactorChainSame: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
type T = { pub: string; secret: string };
declare const found: T | null;
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => found, redactResponse: (u) => { if (!u) return null; const { secret: _s, ...r } = u; return r; } });
const { execute: _1, ...r1 } = P;
const P2 = HTPipeWithInfer(r1, { execute: () => found! });
toExpressHandler(P2);
const { execute: _2, ...r2 } = P2;
const P3 = HTPipeWithInfer(r2, { execute: () => found! });
toExpressHandler(P3);
const { execute: _3, ...r3 } = P3;
toExpressHandler(HTPipeWithInfer(r3, { execute: () => found }));
toExpressHandler(HTPipeWithInfer(P2, { execute: () => found! }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => found, redactResponse: (u) => { if (!u) return null; const { secret: _s, ...r } = u; return r; } });
const { execute: _d, ...rd } = D;
const D2 = defineExpressHandler({ ...rd, execute: () => found! });
toExpressHandler(D2);
const { execute: _d2, ...rd2 } = D2;
toExpressHandler(defineExpressHandler({ ...rd2, execute: () => found! }));
const I = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _i, ...ri } = I;
const I2 = HTPipeWithInfer(ri, { execute: () => ({ pub: 'b', secret: 't' }) });
const { execute: _i2, ...ri2 } = I2;
toExpressHandler(HTPipeWithInfer(ri2, { execute: () => ({ pub: 'c', secret: 'u' }) }));`,
  keptRedactorAnyResult: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const s: string;
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _j, ...rj } = J;
toExpressHandler(HTPipeWithInfer(rj, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
const { finalAuthorize: _f, ...rf } = J;
const JF = HTPipeWithInfer(rf, { finalAuthorize: () => true });
const { execute: _j2, ...rj2 } = JF;
toExpressHandler(HTPipeWithInfer(rj2, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
const JD = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _jd, ...rjd } = JD;
toExpressHandler(defineExpressHandler({ ...rjd, execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));`,
  keptRedactorAnyResultAdded: `import { toExpressHandler } from '../../src/express.js';
declare const s: string;
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
toExpressHandler(HTPipeWithInfer(J, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));`,
  keptRedactorAnyToAny: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const s: string;
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _j, ...rj } = J;
toExpressHandler(HTPipeWithInfer(rj, { execute: () => JSON.parse(s) }));
const JD = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _jd, ...rjd } = JD;
defineExpressHandler({ ...rjd, execute: () => JSON.parse(s) });`,
  keptRedactorAnyToAnyAdded: `import { toExpressHandler } from '../../src/express.js';
declare const s: string;
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
toExpressHandler(HTPipeWithInfer(J, { execute: () => JSON.parse(s) }));`,
  keptRedactorAnySameFnType: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const s: string;
const getA = (_c?: {}): any => JSON.parse(s);
const getB = (_c?: {}): any => ({ ...JSON.parse(s), token: 't' });
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: getA, redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _j, ...rj } = J;
toExpressHandler(HTPipeWithInfer({ ...rj, execute: getB }));
toExpressHandler(HTPipeWithInfer({ ...J, execute: getB }));
const JD = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: getA, redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _jd, ...rjd } = JD;
defineExpressHandler({ ...rjd, execute: getB });
defineExpressHandler({ ...JD, execute: getB });`,
  keptRedactorAnySameFnTypeOk: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const s: string;
const getA = (_c?: {}): any => JSON.parse(s);
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: getA, redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
toExpressHandler(J);
toExpressHandler(HTPipeWithInfer({ ...J, finalAuthorize: () => true }));
toExpressHandler(HTPipeWithInfer({ ...J, responseMeta: { status: 201 } }));
const { execute: _j, ...rj } = J;
toExpressHandler(HTPipeWithInfer({ ...rj, execute: J.execute }));
const JD = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: getA, redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
toExpressHandler(defineExpressHandler({ ...JD, finalAuthorize: () => true }));
toExpressHandler(defineExpressHandler({ ...JD, responseMeta: { status: 201 } }));`,
  keptRedactorAnyOk: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const s: string;
const J = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
toExpressHandler(J);
const { finalAuthorize: _f, ...rf } = J;
toExpressHandler(HTPipeWithInfer(rf, { finalAuthorize: () => true }));
const JD = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => JSON.parse(s), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { finalAuthorize: _jf, ...rjf } = JD;
toExpressHandler(defineExpressHandler({ ...rjf, finalAuthorize: () => true }));
const A = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u: any) => ({ pub: String(u.pub) }) });
const { execute: _a, ...ra } = A;
toExpressHandler(HTPipeWithInfer(ra, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
toExpressHandler(HTPipeWithInfer(A, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));`,
  keptRedactorNewRedactor: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
import { toTrpcProcedure, defineTrpcProcedure } from '../../src/trpc.js';
declare const anyv: any;
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _e, redactResponse: _r, ...rest } = D;
toExpressHandler(defineExpressHandler({ ...rest, execute: () => JSON.parse('{}'), redactResponse: (u) => ({ pub: String(u.pub) }) }));
toExpressHandler(defineExpressHandler({ ...rest, execute: async () => anyv, redactResponse: (u) => ({ pub: String(u.pub) }) }));
toExpressHandler(defineExpressHandler({ ...rest, execute: () => ({ pub: 'a', token: 't' }), redactResponse: (u: any) => ({ pub: String(u.pub) }) }));
toExpressHandler(HTPipeWithInfer(rest, { execute: () => JSON.parse('{}'), redactResponse: (u) => ({ pub: String(u.pub) }) }));
toExpressHandler(HTPipe(rest, stagesAfter(rest, { execute: () => JSON.parse('{}'), redactResponse: (u) => ({ pub: String(u.pub) }) })));
const T = defineTrpcProcedure({ sanitizeInputs: (u) => ({ id: String((u as { id: unknown }).id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _te, redactResponse: _tr, ...trest } = T;
toTrpcProcedure(defineTrpcProcedure({ ...trest, execute: () => JSON.parse('{}'), redactResponse: (u) => ({ pub: String(u.pub) }) }));
toTrpcProcedure(defineTrpcProcedure({ ...trest, execute: async () => anyv, redactResponse: (u) => ({ pub: String(u.pub) }) }));
toTrpcProcedure(defineTrpcProcedure({ ...trest, execute: () => ({ pub: 'a', token: 't' }), redactResponse: (u: any) => ({ pub: String(u.pub) }) }));`,
  keptRedactorNullAndUndefined: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
type U = { id: string; name: string };
declare const nu: U | null | undefined;
declare const un: U | null;
declare const uu: U | undefined;
const N = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => nu, redactResponse: (u) => u && { id: u.id } });
const { execute: _n, ...rn } = N;
declare const t: U;
toExpressHandler(HTPipeWithInfer(rn, { execute: () => t }));
toExpressHandler(HTPipeWithInfer(rn, { execute: async () => t }));
toExpressHandler(HTPipeWithInfer(N, { execute: () => t }));
toExpressHandler(HTPipeWithInfer(rn, { execute: () => un }));
toExpressHandler(HTPipeWithInfer(rn, { execute: () => uu }));
toExpressHandler(HTPipeWithInfer(rn, { execute: async () => un }));
toExpressHandler(HTPipeWithInfer(N, { execute: () => un }));
toExpressHandler(HTPipeWithInfer(N, { execute: () => uu }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => nu, redactResponse: (u) => u && { id: u.id } });
const { execute: _d, ...rd } = D;
toExpressHandler(defineExpressHandler({ ...rd, execute: () => t }));
toExpressHandler(defineExpressHandler({ ...rd, execute: () => un }));
toExpressHandler(defineExpressHandler({ ...rd, execute: () => uu }));`,
  keptRedactorClass: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
class User { private passwordHash = 'h'; constructor(public name: string) {} }
class Member { protected passwordHash = 'h'; constructor(public name: string) {} }
declare const plain: { name: string };
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => plain, redactResponse: (u) => ({ ...u }) });
const { execute: _e, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => new User('a') }));
toExpressHandler(HTPipeWithInfer(rest, { execute: () => new Member('a') }));
toExpressHandler(HTPipeWithInfer(P, { execute: () => new User('a') }));
toExpressHandler(HTPipeWithInfer(P, { execute: () => new Member('a') }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => plain, redactResponse: (u) => ({ ...u }) });
const { execute: _d, ...rd } = D;
defineExpressHandler({ ...rd, execute: () => new User('a') });
declare const dtos: { list: { name: string }[] };
const L = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => dtos, redactResponse: (u) => ({ ...u }) });
const { execute: _l, ...rl } = L;
toExpressHandler(HTPipeWithInfer(rl, { execute: () => ({ list: [new User('a')] }) }));
toExpressHandler(HTPipeWithInfer(L, { execute: () => ({ list: [new User('a')] }) }));`,
  keptRedactorIntersectionMore: `import { toExpressHandler } from '../../src/express.js';
declare const flat: { a: string; secret: string; list: { id: number; b: string }[] } | null;
declare const interTok: { a: string } & { secret: string; token: string; list: ({ id: number } & { b: string })[] };
const X = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => flat, redactResponse: (u) => { if (!u) return null; const { secret: _s, ...r } = u; return r; } });
const { execute: _x, ...rx } = X;
toExpressHandler(HTPipeWithInfer(rx, { execute: () => interTok }));`,
  addedExec: `import { toExpressHandler } from '../../src/express.js';
const Q = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
toExpressHandler(HTPipeWithInfer(Q, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
toExpressHandler(HTPipe(Q, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
toExpressHandler(HTPipeWithInfer(Q, { execute: () => ({ pub: 'a', secret: 's', token: 't' }), redactResponse: (u) => u }));`,
  addedExecRewrite: `import { toExpressHandler } from '../../src/express.js';
const Q = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { redactResponse: _r, ...rest } = Q;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'a', secret: 's', token: 't' }), redactResponse: (u) => ({ pub: u.pub }) }));
toExpressHandler(HTPipeWithInfer(Q, { execute: () => ({ pub: 'b', secret: 't' }) }));`,
  keptRedactorWiderRewrite: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _e, redactResponse: _r, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'a', secret: 's', token: 't' }), redactResponse: (u) => { const { secret: _s, token: _t, ...r } = u; return r; } }));
const { execute: _x, ...same } = P;
toExpressHandler(HTPipeWithInfer(same, { execute: () => ({ pub: 'b', secret: 't' }) }));
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _d, redactResponse: _dr, ...restD } = D;
toExpressHandler(defineExpressHandler({ ...restD, execute: () => ({ pub: 'a', secret: 's', token: 't' }), redactResponse: (u) => ({ pub: u.pub }) }));`,
  keptRedactorArrays: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
const QA = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => [{ pub: 'a', secret: 's' }], redactResponse: (u) => u.map(({ secret: _s, ...r }) => r) });
toExpressHandler(HTPipeWithInfer(QA, { execute: () => [{ pub: 'a', secret: 's', token: 't' }] }));
const { execute: _e, ...restA } = QA;
toExpressHandler(HTPipeWithInfer(restA, { execute: () => [{ pub: 'a', secret: 's', token: 't' }] }));
const P8 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ secret: 's', g: [[{ id: 1 }]] }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _8, ...r8 } = P8;
toExpressHandler(HTPipeWithInfer(r8, { execute: () => ({ secret: 's', g: [[{ id: 1, pw: 'p' }]] }) }));
declare const arr: { pub: string; secret: string }[] | null;
declare const arr2: { pub: string; secret: string; hash: string }[];
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => arr, redactResponse: (u) => u && u.map(({ secret: _s, ...r }) => r) });
const { execute: _d, ...restD } = D;
toExpressHandler(defineExpressHandler({ ...restD, execute: () => arr2 }));
const T = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => [{ a: 1 }, 'x'] as const, redactResponse: (u) => u });
const { execute: _t, ...restT } = T;
toExpressHandler(HTPipeWithInfer(restT, { execute: () => [{ a: 1, key: 'k' }, 'x'] as const }));`,
  keptRedactorArraysSame: `import { toExpressHandler } from '../../src/express.js';
const QA = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => [{ pub: 'a', secret: 's' }], redactResponse: (u) => u.map(({ secret: _s, ...r }) => r) });
toExpressHandler(HTPipeWithInfer(QA, { execute: () => [{ pub: 'b', secret: 't' }] }));
const P8 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ secret: 's', g: [[{ id: 1 }]] }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _8, ...r8 } = P8;
toExpressHandler(HTPipeWithInfer(r8, { execute: () => ({ secret: 't', g: [[{ id: 2 }], []] }) }));
const T = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => [{ a: 1 }, 'x'] as const, redactResponse: (u) => u });
const { execute: _t, ...restT } = T;
toExpressHandler(HTPipeWithInfer(restT, { execute: () => [{ a: 1 }, 'x'] as const }));`,
  keptRedactorDepth: `import { toExpressHandler } from '../../src/express.js';
const P2 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ secret: 's', a: { x: 1 } }), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _2, ...r2 } = P2;
toExpressHandler(HTPipeWithInfer(r2, { execute: () => ({ secret: 's', a: { x: 1, pw: 'p' } }) }));
const P3 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ secret: 's', a: { b: { x: 1 } } }), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _3, ...r3 } = P3;
toExpressHandler(HTPipeWithInfer(r3, { execute: () => ({ secret: 's', a: { b: { x: 1, pw: 'p' } } }) }));
const P4 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ secret: 's', a: { b: { c: { x: 1 } } } }), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _4, ...r4 } = P4;
toExpressHandler(HTPipeWithInfer(r4, { execute: () => ({ secret: 's', a: { b: { c: { x: 1, pw: 'p' } } } }) }));
const P5 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ secret: 's', a: { b: { c: { d: { x: 1 } } } } }), redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _5, ...r5 } = P5;
toExpressHandler(HTPipeWithInfer(r5, { execute: () => ({ secret: 's', a: { b: { c: { d: { x: 1, pw: 'p' } } } } }) }));`,
  keptRedactorDepthSame: `import { toExpressHandler } from '../../src/express.js';
type Deep = { secret: string; a: { b: { c: { d: { e: { x: number } } } } } };
declare const deep: Deep;
declare const deepU: Deep | { secret: string; a: { b: { c: { d: { e: { y: string } } } } } };
const P5 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => deep, redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _5, ...r5 } = P5;
toExpressHandler(HTPipeWithInfer(r5, { execute: () => ({ ...deep, secret: 't' }) }));
toExpressHandler(HTPipeWithInfer(P5, { execute: () => deep }));
const PU = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => deepU, redactResponse: (u) => { const { secret: _s, ...r } = u; return r; } });
const { execute: _u, ...ru } = PU;
toExpressHandler(HTPipeWithInfer(ru, { execute: () => deepU }));`,
  keptRedactorIndex: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: (): { m: {} } => ({ m: {} }), redactResponse: (u) => ({ ...u }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: (): { m: Record<number, string> } => ({ m: {} }) }));`,
  keptRedactorIndexSame: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: (): Record<string, string> => ({}), redactResponse: (u) => ({ ...u }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: (): Record<string, string> => ({ a: 'b' }) }));
toExpressHandler(HTPipeWithInfer(P, { execute: (): Record<string, string> => ({ a: 'b' }) }));`,
  keptRedactorMoreFirst: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's', n: 1 }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));`,
  addedExecNull: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
toExpressHandler(HTPipeWithInfer(P, { execute: () => null }));`,
  keptRedactorUnion: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const disc: { ok: true; user: { name: string; secret: string } } | { ok: false };
declare const disc2: { ok: true; user: { name: string; secret: string; token: string } } | { ok: false };
const E = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => disc, redactResponse: (u) => (u.ok ? { ok: true, user: (({ secret: _s, ...r }) => r)(u.user) } : u) });
const { execute: _x, ...restE } = E;
toExpressHandler(defineExpressHandler({ ...restE, execute: () => disc2 }));
type A = { kind: 'a'; pub: string; secret: string };
type B = { kind: 'b'; secret: string };
declare const ab: A | B;
const P3 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ab, redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _3, ...r3 } = P3;
toExpressHandler(HTPipeWithInfer(r3, { execute: () => ({ kind: 'b' as const, secret: 's', hash: 'h' }) }));
toExpressHandler(HTPipeWithInfer(P3, { execute: () => ({ kind: 'b' as const, secret: 's', key: 'k' }) }));`,
  keptRedactorUnionSame: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
declare const disc: { ok: true; user: { name: string; secret: string } } | { ok: false };
const E = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => disc, redactResponse: (u) => (u.ok ? { ok: true, user: (({ secret: _s, ...r }) => r)(u.user) } : u) });
const { execute: _x, ...restE } = E;
toExpressHandler(defineExpressHandler({ ...restE, execute: () => disc }));
type A = { kind: 'a'; pub: string; secret: string };
type B = { kind: 'b'; secret: string };
declare const ab: A | B;
const P3 = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ab, redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
const { execute: _3, ...r3 } = P3;
toExpressHandler(HTPipeWithInfer(r3, { execute: () => ab }));
toExpressHandler(HTPipeWithInfer(P3, { execute: (): A | B => ({ kind: 'b', secret: 's' }) }));`,
  keptRedactorSame: `import { toExpressHandler, defineExpressHandler } from '../../src/express.js';
type R = { at: Date; tags: string[]; v: { a: 1 } | { b: 2 }; deep: { x: { y: { z: { w: { n: number }[] } } } } };
declare const r: R;
const D = defineExpressHandler({ sanitizeInputs: (u) => ({ id: String(u.params.id) }), preAuthorize: () => true, finalAuthorize: () => true, execute: () => r, redactResponse: (u) => { const { deep: _d, ...rest } = u; return rest; } });
const { execute: _d, ...restD } = D;
toExpressHandler(defineExpressHandler({ ...restD, execute: () => r }));
toExpressHandler(defineExpressHandler({ ...restD, execute: async () => r }));
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => r, redactResponse: (u) => { const { deep: _d, ...rest } = u; return rest; } });
toExpressHandler(HTPipeWithInfer(P, { execute: (): R => r }));`,
  keptRedactorLeaks: `import { toExpressHandler } from '../../src/express.js';
type Acct = { kind: 'admin'; name: string; pw: string } | { kind: 'user'; name: string };
declare const acct: Acct;
const N = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ acct }), redactResponse: (u) => ({ acct: u.acct.kind === 'admin' ? (({ pw: _p, ...r }) => r)(u.acct) : u.acct }) });
const { execute: _n, ...restN } = N;
toExpressHandler(HTPipeWithInfer(restN, { execute: () => ({ acct: { kind: 'user' as const, name: 'b', pw: 'x' } }) }));
toExpressHandler(HTPipeWithInfer(N, { execute: () => ({ acct: { kind: 'user' as const, name: 'b', pw: 'x' } }) }));
declare const tup: [{ pub: string; secret: string }, { id: number }];
declare const tup2: [{ pub: string; secret: string }, { id: number; secret: string }];
const T = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => tup, redactResponse: (u) => [(({ secret: _s, ...r }) => r)(u[0]), u[1]] as const });
const { execute: _t, ...restT } = T;
toExpressHandler(HTPipeWithInfer(restT, { execute: () => tup2 }));
toExpressHandler(HTPipe(T, { execute: () => tup2 }));`,
  keptRedactorLeaksSame: `import { toExpressHandler } from '../../src/express.js';
type Acct = { kind: 'admin'; name: string; pw: string } | { kind: 'user'; name: string };
declare const acct: Acct;
const N = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ acct }), redactResponse: (u) => ({ acct: u.acct.kind === 'admin' ? (({ pw: _p, ...r }) => r)(u.acct) : u.acct }) });
const { execute: _n, ...restN } = N;
toExpressHandler(HTPipeWithInfer(restN, { execute: () => ({ acct }) }));
declare const tup: [{ pub: string; secret: string }, { id: number }];
const T = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => tup, redactResponse: (u) => [(({ secret: _s, ...r }) => r)(u[0]), u[1]] as const });
const { execute: _t, ...restT } = T;
toExpressHandler(HTPipeWithInfer(restT, { execute: () => tup }));`,
  keptRedactorDeepNarrow: `import { toExpressHandler } from '../../src/express.js';
type Page = { page: { items: { id: string; meta: { owner: { name: string; email: string | null } } }[] } };
type Page2 = { page: { items: { id: string; meta: { owner: { name: string; email: string } } }[] } };
declare const page: Page;
declare const page2: Page2;
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => page, redactResponse: (u) => ({ ...u }) });
const { execute: _p, ...restP } = P;
toExpressHandler(HTPipeWithInfer(restP, { execute: () => page2 }));`,
  keptRedactorFindOne: `import { toExpressHandler } from '../../src/express.js';
type U = { id: string; name: string };
declare function findMany(): Promise<U[]>;
declare function findOne(): Promise<U>;
const F = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => findMany(), redactResponse: (u) => u.map((x) => ({ id: x.id })) });
const { execute: _f, ...restF } = F;
toExpressHandler(HTPipeWithInfer(restF, { execute: () => findOne() }));
toExpressHandler(HTPipeWithInfer(F, { execute: () => findOne() }));`,
  keptRedactorNotObject: `import { toExpressHandler } from '../../src/express.js';
declare const s: string;
const S = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => s, redactResponse: (u) => u });
toExpressHandler(HTPipeWithInfer(S, { execute: () => ({ a: 1 }) }));
declare const os: { pub: string; secret: string } | string[];
const O = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => os, redactResponse: (u) => u });
const { execute: _o, ...restO } = O;
toExpressHandler(HTPipeWithInfer(restO, { execute: () => ({ pub: 'a', secret: 's', length: 1 }) }));`,
  keptRedactorAny: `import { toExpressHandler } from '../../src/express.js';
const A = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u: any) => ({ pub: u.pub }) });
const { execute: _a, ...restA } = A;
toExpressHandler(HTPipeWithInfer(restA, { execute: () => ({ pub: 'a', secret: 's' }) }));
toExpressHandler(HTPipeWithInfer(restA, { execute: () => 1 }));
toExpressHandler(HTPipeWithInfer(A, { execute: () => ({ pub: 'a', secret: 's' }) }));
toExpressHandler(HTPipe(A, { execute: () => 'x' }));`,
  annotatedPickOptional: `import { toExpressHandler } from '../../src/express.js';
type Usr = { id: string; name: string; email?: string };
declare const usr: Usr;
const K = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => usr, redactResponse: (u: { id: string; name: string }) => ({ id: u.id, name: u.name }) });
const { execute: _k, ...restK } = K;
toExpressHandler(HTPipeWithInfer(restK, { execute: () => usr }));
toExpressHandler(HTPipeWithInfer(K, { execute: () => usr }));`,
  addedExecDifferent: `import { toExpressHandler } from '../../src/express.js';
const Q = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u) => { const { secret: _s, ...rest } = u; return rest; } });
toExpressHandler(HTPipeWithInfer(Q, { execute: () => ({ pub: 'a' as const, secret: 's' }) }));`,
  annotatedPick: `import { toExpressHandler } from '../../src/express.js';
const Q = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }) });
toExpressHandler(HTPipeWithInfer(Q, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));
const { execute: _e, ...rest } = Q;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'a', secret: 's', token: 't' }) }));`,
  keptMeta: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }), responseMeta: (ctx) => ({ headers: { 'x-p': ctx.pub } }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'b' }) }));`,
  keptMetaRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }), responseMeta: (ctx) => ({ headers: { 'x-p': ctx.pub } }) });
const { execute: _e, responseMeta: _m, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'b' }), responseMeta: (ctx) => ({ headers: { 'x-p': ctx.pub } }) }));`,
  keptMetaAnnotated: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ pub: 'a', secret: 's' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }), responseMeta: (ctx: { pub: string }) => ({ headers: { 'x-p': ctx.pub } }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'b' }) }));`,
  keptMetaAnnotatedLess: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ n: 1, pub: 'a' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }), responseMeta: (ctx: { n: number }) => ({ status: ctx.n }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'b' }) }));`,
  keptMetaType: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ n: 1, pub: 'a' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }), responseMeta: (ctx) => ({ status: ctx.n }) });
const { execute: _, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'b', n: 'x' }) }));`,
  keptMetaTypeRewrite: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => ({ n: 1, pub: 'a' }), redactResponse: (u: { pub: string }) => ({ pub: u.pub }), responseMeta: (ctx) => ({ status: ctx.n }) });
const { execute: _, responseMeta: _m, ...rest } = P;
toExpressHandler(HTPipeWithInfer(rest, { execute: () => ({ pub: 'b', n: 'x' }), responseMeta: (ctx) => ({ headers: { 'x-n': ctx.n } }) }));`,
  metaOverMeta: `import { toExpressHandler } from '../../src/express.js';
import { toHonoHandler } from '../../src/hono.js';
import type { ResponseMeta } from '../../src/http-adapter.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u, responseMeta: { status: 201 } });
const F = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u, responseMeta: (ctx) => ({ status: ctx.response }) });
toExpressHandler({ ...P, responseMeta: { status: 202, headers: { 'cache-control': 'no-store' } } });
toExpressHandler({ ...P, responseMeta: (ctx: { response: number }) => ({ status: ctx.response }) });
toHonoHandler({ ...F, responseMeta: { headers: { 'x-a': 'b' } } });
toHonoHandler({ ...F, responseMeta: (ctx: { response: number }): ResponseMeta => ({ status: ctx.response }) });`,
  metaOverMetaBad: `import { toExpressHandler } from '../../src/express.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u, responseMeta: { status: 201 } });
toExpressHandler({ ...P, responseMeta: (ctx: { doc: string }) => ({ headers: { 'x-d': ctx.doc } }) });
toExpressHandler({ ...P, responseMeta: { status: '202' } });`,
  early_trpc_meta: `import { toTrpcProcedure } from '../../src/trpc.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u, responseMeta: { status: 201 } });
const { sanitizeInputs: _s, ...rest } = P;
toTrpcProcedure(rest);
toTrpcProcedure({ ...P, sanitizeInputs: (i: { id: string }) => ({ id: i.id }) });`,
  early_trpc_meta_rewrite: `import { defineTrpcProcedure, toTrpcProcedure } from '../../src/trpc.js';
const P = HTPipeWithInfer(Base, { finalAuthorize: () => true, execute: () => 1, redactResponse: (u) => u, responseMeta: { status: 201 } });
const { sanitizeInputs: _s, responseMeta: _m, ...rest } = P;
toTrpcProcedure(defineTrpcProcedure({ ...rest, sanitizeInputs: (i: { id: string }) => ({ id: i.id }) }));
const sanitizeInputs = (i: { id: string }) => ({ id: i.id });
toTrpcProcedure(defineTrpcProcedure({ ...rest, sanitizeInputs }));`,
  inferArityAtAdapter: `import { toExpressHandler } from '../../src/express.js';
toExpressHandler(HTPipeWithInfer(Base, { finalAuthorize: (c, x: number) => c.user.id === 'u' && x > 0 }, { execute: () => 1, redactResponse: (u: number) => u }));`,
};
type Name = keyof typeof SNIPPETS;

// The diagnostics of each snippet, flattened to text.
const errors = new Map<Name, string[]>();

beforeAll(() => {
  const cfg = ts.parseJsonConfigFileContent(
    ts.readConfigFile(path.join(root, 'tsconfig.test.json'), ts.sys.readFile)
      .config,
    ts.sys,
    root
  );
  const files = new Map<string, string>();
  for (const [name, code] of Object.entries(SNIPPETS))
    files.set(path.join(dir, `${name}.ts`), `${header}\n${code}\nexport {};\n`);
  const host = ts.createCompilerHost(cfg.options);
  const getSourceFile = host.getSourceFile;
  host.getSourceFile = (f, lang, ...rest) =>
    files.has(path.resolve(f))
      ? ts.createSourceFile(f, files.get(path.resolve(f))!, lang, true)
      : getSourceFile.call(host, f, lang, ...rest);
  const fileExists = host.fileExists;
  host.fileExists = (f) => files.has(path.resolve(f)) || fileExists(f);
  const program = ts.createProgram([...files.keys()], cfg.options, host);
  for (const name of Object.keys(SNIPPETS) as Name[]) {
    const sf = program.getSourceFile(path.join(dir, `${name}.ts`))!;
    errors.set(
      name,
      ts
        .getPreEmitDiagnostics(program, sf)
        .map(
          (d) =>
            `TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`
        )
    );
  }
}, 120_000);

// The hipthrusts sentences among a snippet's errors, and the codes of the
// others.
function report(name: Name) {
  const all = errors.get(name)!;
  return {
    sentences: [
      ...new Set(
        all.flatMap((e) =>
          [...e.matchAll(/hipthrusts: ([^"]*)"/g)].map((m) => m[1])
        )
      ),
    ],
    codes: all
      .filter((e) => !e.includes('hipthrusts: '))
      .map((e) => e.slice(0, 6)),
  };
}

describe('a misspelt stage key in an inferring call', () => {
  const list =
    'check its spelling (the stages: extractAmbient, extractInputs, sanitizeInputs, preAuthorize, loadResources, finalAuthorize, etag, execute, redactResponse), or keep other data outside the stages: { note, handler }';
  it('gets the sentence when it is the only, unannotated stage', () => {
    // (it was TS2561, naming `Uninferred & Tpl<…>`)
    expect(report('typoInferOnly')).toEqual({
      sentences: [
        `exectue is not a stage or responseMeta, so it would be ignored; ${list}`,
      ],
      codes: ['TS7006'],
    });
    expect(report('typoAfterOnly')).toEqual({
      sentences: [
        'loadResource is not a stage or responseMeta, so it would be ignored; did you mean loadResources?',
      ],
      codes: ['TS7006'],
    });
    expect(report('typoInferClose').sentences).toEqual([
      'finalAuthorise is not a stage or responseMeta, so it would be ignored; did you mean finalAuthorize?',
    ]);
  });
});

describe('a stage that is not a function', () => {
  it('gets the sentence in every entry point', () => {
    // (HTPipeWithInfer and stagesAfter gave tsc's TS2322 against the slot)
    const sentence =
      "finalAuthorize's type is not a function type (it is not assignable to (...args: any[]) => any), so it can't be checked as a stage";
    for (const name of ['nonFnHTPipe', 'nonFnInfer', 'nonFnAfter'] as const)
      expect(report(name), name).toEqual({ sentences: [sentence], codes: [] });
    expect(report('nonFnFinish').sentences).toEqual([sentence]);
  });
});

describe("a stage the lifecycle would call with what it can't take", () => {
  it('names an array context parameter as an array', () => {
    // (it got the index-signature sentence, which spoke of zod)
    expect(report('arrayCtx')).toEqual({
      sentences: [
        "finalAuthorize's context parameter is typed as an array, but the lifecycle passes finalAuthorize one context object: type it as an object type with the keys finalAuthorize reads",
      ],
      codes: [],
    });
  });
  it('refuses an authorizer that may return a string or a number', () => {
    // (it compiled, and always denied at run time)
    expect(report('authString')).toEqual({
      sentences: [
        'finalAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      ],
      codes: [],
    });
    // (a branded string compiled: it is an object to Exclude)
    expect(report('authBranded')).toEqual({
      sentences: [
        'finalAuthorize may return a string intersected with an object type (such as a branded string), but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      ],
      codes: [],
    });
  });
});

describe('an authorizer result the lifecycle answers with a 500', () => {
  // (an array, Map, Set or Error compiled as an object, and every request
  // it passed failed with a 500)
  const sentence = (stage: string, what: string) =>
    `${stage} may return ${what}, which the lifecycle refuses from an authorizer (the request fails with a 500); return true, false or a plain object (to pass with what it found, return it in an object: { found })`;
  it('is refused, named', () => {
    for (const [name, stage, what] of [
      ['authArray', 'finalAuthorize', 'an array'],
      ['authMap', 'finalAuthorize', 'a Map'],
      ['authSet', 'finalAuthorize', 'a Set'],
      ['authReadonlyMap', 'finalAuthorize', 'a Map'],
      // (structurally a ReadonlyMap: it was named "a Map")
      ['authSearchParams', 'finalAuthorize', 'an iterable'],
      ['authError', 'finalAuthorize', 'an Error'],
      ['preArray', 'preAuthorize', 'an array'],
    ] as const)
      expect(report(name), name).toEqual({
        sentences: [sentence(stage, what)],
        codes: [],
      });
  });
});

describe('an inline stage refused at an HTPipeWithInfer call, at the adapter', () => {
  // (the adapter said "the handler has no finalAuthorize stage": tsc types
  // a failed call's result without its inline stages)
  const failed =
    "this HTPipeWithInfer call has a type error (reported at the call), so its result can't be checked here";
  it('says the call failed, not that the stage is missing', () => {
    expect(report('inferAuthAtAdapter')).toEqual({
      sentences: [
        failed,
        'finalAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      ],
      codes: [],
    });
    expect(report('inferArityAtAdapter').sentences).toEqual([
      failed,
      'finalAuthorize requires more than one argument, but the lifecycle calls it with one',
    ]);
  });
});

const plain = (define: string) =>
  `pass a pipe to the adapter, not an object: wrap it in ${define}({ … }), or in HTPipe({ … }) if its stages are annotated`;
const PLAIN = plain('defineExpressHandler');
const untyped = (define: string) =>
  `a stage or responseMeta in this adapter call has an unannotated parameter, which an adapter doesn't type: write a config as ${define}({ … }); add a stage or responseMeta to a pipe with HTPipeWithInfer(pipe, { … }) (to replace a stage, leave it out first)`;

describe("each adapter's sentence for a config", () => {
  it('names its own define function (and so does its factory)', () => {
    // (every adapter named defineExpressHandler, which toTrpcProcedure's
    // caller could follow to a handler that compiles and answers a 500)
    for (const [name, define] of [
      ['plainExpress', 'defineExpressHandler'],
      ['plainExpressFactory', 'defineExpressHandler'],
      ['plainHono', 'defineHonoHandler'],
      ['plainFastify', 'defineFastifyHandler'],
      ['plainNext', 'defineNextHandler'],
      ['plainTrpc', 'defineTrpcProcedure'],
    ] as const)
      expect(report(name), name).toEqual({
        sentences: [plain(define)],
        codes: [],
      });
  });
});

describe('a pipe spread in the adapter call', () => {
  it('with an unannotated responseMeta, says the adapter does not type it', () => {
    // (it said "pass a pipe to the adapter, not an object", of a pipe)
    expect(report('spreadMetaUnannotated')).toEqual({
      sentences: [untyped('defineExpressHandler')],
      codes: ['TS7006'],
    });
    // and the rewrite it names compiles, with ctx typed
    expect(errors.get('spreadMetaRewrite')).toEqual([]);
  });
  it('with a stage replaced, says how to replace it', () => {
    expect(report('spreadExecUnannotated')).toEqual({
      sentences: [untyped('defineExpressHandler')],
      codes: [],
    });
    expect(report('spreadExecAnnotated')).toEqual({
      sentences: [
        'a pipe whose execute was replaced by a spread or Object.assign is no longer checked as a pipe: HTPipeWithInfer(pipe, { execute }) would add a second one; leave it out: const { execute: _, ...rest } = pipe; HTPipeWithInfer(rest, { execute })',
      ],
      codes: [],
    });
  });
});

describe('a hand-written literal at an adapter', () => {
  it('is refused at the argument, not as an excess first key', () => {
    // (it was TS2353 at sanitizeInputs: "Object literal may only specify
    // known properties, and 'sanitizeInputs' does not exist in type …",
    // whichever stage was wrong; then the sentence of its first problem)
    const all = errors.get('handLiteral')!;
    expect(all.map((e) => e.slice(0, 6))).toEqual(['TS2345']);
    expect(report('handLiteral').sentences).toEqual([PLAIN]);
  });
  it('wrapped in define*Handler, gets the sentence of its problem', () => {
    const all = errors.get('defineLiteral')!;
    expect(all.map((e) => e.slice(0, 6))).toEqual(['TS2345']);
    expect(report('defineLiteral').sentences).toEqual([
      'finalAuthorize reads ctx.doc, but no stage that runs before finalAuthorize provides it',
    ]);
  });
});

describe('a define*Handler stage that returns the reserved defer', () => {
  it('gets the sentence in the marker', () => {
    // (it was `… is not assignable to type 'HipReservedContextKey<"loadResources", "defer">'`)
    expect(report('defineDefer')).toEqual({
      sentences: [
        'loadResources contributes ctx.defer, but that key is reserved by the lifecycle; rename it',
      ],
      codes: [],
    });
  });
});

describe('an unannotated stage of a hand-written literal', () => {
  it('gets the sentence that says to wrap the object, and no error of its own', () => {
    expect(report('handUnannotated')).toEqual({
      sentences: [untyped('defineExpressHandler')],
      codes: [],
    });
  });
});

describe('a define call that fails', () => {
  it("gives a result that names the define function where it's adapted", () => {
    // (the adapter said "this HTPipeWithInfer call has a type error", and
    // printed the result as `{} & HipPipeState<ProblemState<…>> & …`)
    const all = errors.get('defineFailedAtAdapter')!;
    expect(report('defineFailedAtAdapter').sentences).toEqual([
      'preAuthorize may return string, but an authorizer returns true, false or an object (to pass with what it found, return it in an object; a falsy value denies, as false does)',
      "this defineExpressHandler call has a type error (reported at the call), so its result can't be checked here",
    ]);
    expect(all.join('\n')).not.toMatch(
      /HTPipeWithInfer|HipPipeState|ProblemState/
    );
  });
});

describe('a define call given type arguments (1.4.0 style)', () => {
  const sentence = (fn: string) =>
    fn === 'defineTrpcProcedure'
      ? `hipthrusts: ${fn} takes no type arguments: remove them, and annotate the parameter of the stage that reads the input with the input's type (tRPC's input is unknown)`
      : `hipthrusts: ${fn} takes no type arguments: remove them (the define function types the stages)`;
  it('says so, and nothing else', () => {
    // (it said "params is not a stage …", "argument 1 is typed {} …", or
    // "id is not a stage …", with TS2339s; then, as TS2344, it added a
    // TS7006 per unannotated stage parameter)
    for (const [name, fn] of [
      ['defineTypeArgs', 'defineExpressHandler'],
      ['defineTypeArgsEmpty', 'defineHonoHandler'],
      ['defineTypeArgsTrpc', 'defineTrpcProcedure'],
      ['defineTypeArgsUnannotated', 'defineExpressHandler'],
      // (the first extractor's and sanitizer's parameters were typed as the
      // raw request and canonical inputs: "Property 'id' does not exist on
      // type 'ExpressRawInputs'")
      ['defineTypeArgsExtract', 'defineExpressHandler'],
    ] as const) {
      const all = errors.get(name)!;
      expect(all, name).toHaveLength(1);
      expect(all[0], name).toContain('TS2345');
      expect(all[0], name).toContain(sentence(fn));
    }
    // (its result, adapted, says the call failed)
    expect(report('defineTypeArgsAdapted').sentences).toEqual([
      "this defineExpressHandler call was given type arguments (reported at the call), so its result can't be checked here",
      'defineExpressHandler takes no type arguments: remove them (the define function types the stages)',
    ]);
    // the rewrite compiles
    expect(errors.get('defineTypeArgsRemoved')).toEqual([]);
    const all = errors.get('defineTypeArgsUnknown')!;
    expect(all).toHaveLength(2);
    expect(all[0]).toContain(sentence('defineFastifyHandler'));
    expect(all[1]).toContain(sentence('defineNextHandler'));
  });
  it('says so for <any> and <never> too', () => {
    // (they matched the type parameter's default, and compiled)
    const all = errors.get('defineTypeArgsAny')!;
    expect(all).toHaveLength(3);
    expect(all[0]).toContain(sentence('defineExpressHandler'));
    expect(all[1]).toContain(sentence('defineExpressHandler'));
    expect(all[2]).toContain(sentence('defineHonoHandler'));
  });
});

describe('a define call in a generic function', () => {
  it('says to annotate a stage that reads a value its type parameter types', () => {
    // (it got HTPipe's "a stage in this HTPipe call has an unannotated
    // parameter … call HTPipeWithInfer" sentence)
    expect(report('defineGenericOutput')).toEqual({
      sentences: [
        "a stage of this defineTrpcProcedure call reads a value typed by a type parameter, which defineTrpcProcedure can't infer through: annotate the stages that read it, as execute: (c: { inputs: T }) => …",
      ],
      codes: ['TS2339'],
    });
    // the rewrite compiles, and is adapted where T is concrete
    expect(errors.get('defineGenericAnnotated')).toEqual([]);
  });
});

describe('a config typed with HttpHandlerConfig', () => {
  it('is told to drop the annotation, not about a key it never wrote', () => {
    // (both said "etag may be undefined (an optional key, …)": the type's
    // optional etag?, which the config doesn't have)
    expect(report('httpHandlerConfig')).toEqual({
      sentences: [
        "this config's type makes extractAmbient, extractInputs, loadResources and etag optional, as HttpHandlerConfig does, and hipthrusts doesn't compose a stage that may be missing: drop the HttpHandlerConfig annotation, and let defineExpressHandler type the stages",
        "this config's type makes extractAmbient, extractInputs, loadResources and etag optional, as HttpHandlerConfig does, and hipthrusts doesn't compose a stage that may be missing: drop the HttpHandlerConfig annotation, and annotate the stages",
      ],
      codes: [],
    });
    expect(errors.get('httpHandlerConfig')).toHaveLength(2);
    // the rewrite compiles
    expect(errors.get('httpHandlerConfigDropped')).toEqual([]);
  });
});

describe('a responseMeta that is not response metadata', () => {
  // (main and 1.4.0 refused each with tsc's mismatch against ResponseMeta;
  // 1.5.0 had passed them through: a misspelt `header` was dropped at run
  // time, with the Cache-Control it held)
  const only = (sentence: string) => ({ sentences: [sentence], codes: [] });
  const status = () =>
    "responseMeta's status must be a number (the HTTP status code)";
  const key = (fn: boolean, k: string, hint = '') =>
    `responseMeta ${fn ? 'returns an object with' : 'has'} a key ${k}, which the adapters don't read: they read only status and headers${hint}`;
  const header = (fn: boolean) => key(fn, 'header', '; did you mean headers?');
  const notObject =
    'responseMeta must be an object ({ status, headers }) or a function of the context that returns one';
  it('is refused in a define call, with no follow-on error', () => {
    expect(report('metaDefineFn')).toEqual(only(status()));
    // (one per define function; execute's unannotated context is still
    // typed: no "Property 'inputs' does not exist on type '{ defer }'")
    expect(report('metaDefineStatic')).toEqual(only(header(false)));
    expect(errors.get('metaDefineStatic')).toHaveLength(4);
  });
  it('is refused in HTPipeWithInfer, HTPipe, stagesAfter and finishPipe', () => {
    expect(report('metaInferFn')).toEqual(only(status()));
    expect(report('metaInferFnKey')).toEqual(only(header(true)));
    // (prev's sentence, which 1.5.0's simplification had dropped)
    expect(report('metaInferAsync')).toEqual(
      only(
        "responseMeta returns a Promise, which the adapters don't await; return { status, headers } synchronously (compute what it needs in an earlier stage)"
      )
    );
    expect(report('metaHTPipeStatic')).toEqual(only(status()));
    expect(report('metaHeaderObject')).toEqual(
      only(
        "responseMeta's headers must be a plain object of header names to string values"
      )
    );
    expect(report('metaStagesAfter')).toEqual(only(header(false)));
    expect(report('metaFinishPipe')).toEqual(only(status()));
  });
  it('is refused when spread over a pipe at an adapter', () => {
    expect(report('metaHonoStatic')).toEqual(only(header(false)));
    expect(report('metaHonoAnnotated')).toEqual(only(status()));
  });
  it('says what it must be when it is not an object, or returns none', () => {
    // (a string, an array, null, or a function returning one of them, or a
    // number)
    expect(report('metaNotObject')).toEqual(only(notObject));
    expect(errors.get('metaNotObject')).toHaveLength(6);
  });
  it('says a function returns undefined when it may', () => {
    expect(report('metaUndefined')).toEqual(
      only(
        'responseMeta returns undefined, but it must be an object with an optional status (a number) and optional headers (header names to string values)'
      )
    );
    expect(errors.get('metaUndefined')).toHaveLength(4);
    // returning {} instead compiles
    expect(errors.get('metaUndefinedRewrite')).toEqual([]);
  });
  it('is refused when typed with an index signature', () => {
    // (a Record<string, string> of header names passed the check, and the
    // adapters dropped the headers)
    const index = (fn: boolean) =>
      `responseMeta ${fn ? 'returns an object with' : 'has'} an index signature, so it may hold keys the adapters don't read: they read only status and headers; put header names under headers`;
    expect(report('metaIndex')).toEqual({
      sentences: [index(false), index(true)],
      codes: [],
    });
    // one per call
    expect(errors.get('metaIndex')).toHaveLength(8);
    expect(errors.get('metaIndexRewrite')).toEqual([]);
  });
  it('says to put a header name under headers', () => {
    expect(report('metaHeaderKey')).toEqual({
      sentences: [
        key(false, 'cache-control', '; put header names under headers'),
        key(true, 'Location', '; put header names under headers'),
        key(false, 'statusCode', '; did you mean status?'),
        key(false, 'body'),
      ],
      codes: [],
    });
  });
  it('compiles when it is response metadata, or returns it', () => {
    // (a union of an object and a function said "responseMeta is a
    // function, but it must be an object"; headers typed by an interface
    // said a header's value wasn't a string)
    expect(errors.get('metaValid')).toEqual([]);
  });
  it('compiles when a type parameter types its status or headers', () => {
    expect(errors.get('metaGeneric')).toEqual([]);
  });
});

describe('responseMeta on tRPC', () => {
  it('is refused by defineTrpcProcedure', () => {
    expect(report('trpcDefineMeta')).toEqual({
      sentences: [
        'tRPC has no responseMeta: a procedure returns its value, with no status or headers to set; remove responseMeta from this defineTrpcProcedure call',
      ],
      codes: [],
    });
  });
  it('is ignored on a pipe shared with the HTTP adapters', () => {
    expect(errors.get('trpcSharedPipe')).toEqual([]);
  });
  it("isn't suggested for an unannotated stage spread at toTrpcProcedure", () => {
    expect(report('trpcSpreadUnannotated')).toEqual({
      sentences: [
        "a stage in this adapter call has an unannotated parameter, which an adapter doesn't type: write a config as defineTrpcProcedure({ … }); add a stage to a pipe with HTPipeWithInfer(pipe, { … }) (to replace a stage, leave it out first)",
      ],
      codes: [],
    });
  });
});

describe("an adapter option written as a fragment's key", () => {
  it("says to pass it as the adapter's second argument", () => {
    // (it said "finally is not a stage or responseMeta, so it would be
    // ignored; did you mean finalAuthorize?")
    const option = (k: string) =>
      `${k} is an adapter option, not a stage: pass it as the adapter's second argument, as toExpressHandler(pipe, { ${k} })`;
    expect(report('optionKeys')).toEqual({
      sentences: [
        'onError',
        'finally',
        'scheduleAfterResponse',
        'afterResponse',
        'delegateErrors',
      ].map(option),
      codes: [],
    });
    expect(errors.get('optionKeysRewrite')).toEqual([]);
  });
});

describe('a redactor kept from a pipe whose execute was replaced', () => {
  const more = (k: string) =>
    `redactResponse was composed with the old execute's result, and the new execute returns ${k}; leave it out too and add it again with the new execute`;
  it('says it was composed with the key, and how to retype it', () => {
    // (it said "redactResponse reads unsafe.n", which it never reads)
    expect(report('keptRedactor')).toEqual({
      sentences: [
        // (no "or annotate its parameter with only what it reads": with a
        // new execute that also returned a key the old one lacked, an
        // omit-style redactor annotated with what it removes compiled and
        // passed that key on)
        'redactResponse was composed with unsafe.n, as the old execute returned it, but the execute result has no such key; leave it out too and add it again with the new execute',
      ],
      codes: [],
    });
    // both rewrites compile
    expect(errors.get('keptRedactorRewrite')).toEqual([]);
    expect(errors.get('keptRedactorAnnotated')).toEqual([]);
  });
  it('is refused when the new execute returns more, which it would pass on', () => {
    // (an omit-style redactor, `({ secret, ...rest }) => rest`, typed from
    // the old result: 1.4.0 and 1.5.0 compiled both, and sent the token)
    // (no "or annotate its parameter with only what it reads": an
    // omit-style redactor annotated with what it removes passes the rest on)
    expect(report('keptRedactorWider')).toEqual({
      sentences: [more('more (token)')],
      codes: [],
    });
    // the HTPipeWithInfer one, the define one (at the call and its result),
    // and an optional new key
    expect(errors.get('keptRedactorWider')).toHaveLength(4);
    // leaving it out and adding it again compiles, as does the same type
    expect(errors.get('keptRedactorWiderRewrite')).toEqual([]);
    // a key added below the top level, in an array's elements, or an
    // index signature
    expect(report('keptRedactorNested')).toEqual({
      sentences: [
        more('more (user.password)'),
        more('more (list.hash)'),
        more('an object with an index signature'),
      ],
      codes: [],
    });
  });
  it('names a new key before a key the new execute lacks', () => {
    // (it said "redactResponse was composed with unsafe.n, as the old
    // execute returned it, but …", whose fixes left token passed on)
    expect(report('keptRedactorMoreFirst')).toEqual({
      sentences: [more('more (token)')],
      codes: [],
    });
  });
  it('finds a new key in an array at any level, and in a tuple', () => {
    // (a top-level array result, arrays of arrays and a `T[] | null`
    // result weren't walked: these compiled, and sent the key)
    expect(report('keptRedactorArrays')).toEqual({
      sentences: [
        "redactResponse was composed with an earlier execute's result, and the execute added after it returns more (token); leave redactResponse out and add it again after the new execute",
        more('more (token)'),
        more('more (g.pw)'),
        more('more (hash)'),
        more('more (key)'),
      ],
      codes: [],
    });
    expect(errors.get('keptRedactorArraysSame')).toEqual([]);
  });
  it('finds a new key four levels down, and refuses a change below that', () => {
    // (a key five levels down compiled, and was sent)
    expect(report('keptRedactorDepth')).toEqual({
      sentences: [
        more('more (a.pw)'),
        more('more (a.b.pw)'),
        more('more (a.b.c.pw)'),
        more('a different type'),
      ],
      codes: [],
    });
    // the same type below that (or a member of a union of them) compiles
    expect(errors.get('keptRedactorDepthSame')).toEqual([]);
  });
  it('finds an index signature by number, and accepts one the old result had', () => {
    expect(report('keptRedactorIndex')).toEqual({
      sentences: [more('an object with an index signature')],
      codes: [],
    });
    expect(errors.get('keptRedactorIndexSame')).toEqual([]);
  });
  it('finds a new key in a union result', () => {
    // (the redactor's parameter is the union normalised, not the result's
    // own type, so it wasn't marked: these compiled, and sent the key)
    expect(report('keptRedactorUnion')).toEqual({
      sentences: [
        more('more (user.token)'),
        more('more (hash)'),
        "redactResponse was composed with an earlier execute's result, and the execute added after it returns more (key); leave redactResponse out and add it again after the new execute",
      ],
      codes: [],
    });
    // the same union compiles (one of its members is refused: see
    // test/refused/kept-redactor-narrower.test-d.ts)
    expect(errors.get('keptRedactorUnionSame')).toEqual([]);
  });
  it('is accepted when the new execute returns the same type', () => {
    // (deep, with arrays, a union and a Date; replaced by define, sync or
    // async, and added)
    expect(errors.get('keptRedactorSame')).toEqual([]);
  });
  it('is refused when a union or tuple member changed, though no member has a new key', () => {
    // (round 31: a nested union's member, and a tuple's position, given a
    // key another member had; these compiled, and sent the pw or secret)
    expect(report('keptRedactorLeaks')).toEqual({
      sentences: [
        more('a different type'),
        "redactResponse was composed with an earlier execute's result, and the execute added after it returns a different type; leave redactResponse out and add it again after the new execute",
      ],
      codes: [],
    });
    expect(errors.get('keptRedactorLeaks')).toHaveLength(4);
    expect(errors.get('keptRedactorLeaksSame')).toEqual([]);
  });
  it('is refused when the new execute narrows a type deep down', () => {
    expect(report('keptRedactorDeepNarrow')).toEqual({
      sentences: [more('a different type')],
      codes: [],
    });
  });
  it('says an array the old execute returned is now an object', () => {
    // (findMany made findOne; it said "more (id)", a key the old
    // elements had)
    expect(report('keptRedactorFindOne')).toEqual({
      sentences: [
        'redactResponse was composed with unsafe as an array, as the old execute returned it, but execute returns an object; leave it out too and add it again with the new execute',
        'redactResponse was composed with unsafe as an array, as an earlier execute returned it, but execute returns an object; leave redactResponse out and add it again after the new execute',
      ],
      codes: [],
    });
    // (a string made an object said "more (a)"; a key of a member that
    // isn't an object, such as an array's length, is new)
    expect(report('keptRedactorNotObject')).toEqual({
      sentences: [
        'redactResponse was composed with unsafe as string, as an earlier execute returned it, but execute returns an object; leave redactResponse out and add it again after the new execute',
        more('more (length)'),
      ],
      codes: [],
    });
  });
  it('is not checked when its parameter is typed any', () => {
    // (it was refused with "more (pub)", for the same type too)
    expect(errors.get('keptRedactorAny')).toEqual([]);
  });
  it('is not checked when its parameter is annotated', () => {
    // (an annotated redactor reads what it declares: a pick-style one
    // passes on nothing more; an omit-style one so annotated would, which
    // the docs say)
    expect(errors.get('annotatedPick')).toEqual([]);
    // (one with fewer keys than an optional key's result was taken for an
    // inferred one, and refused with "more (email)")
    expect(errors.get('annotatedPickOptional')).toEqual([]);
  });
  it('is accepted when the new execute returns the old type without null or undefined', () => {
    // (a `T | null` result made `T` by .orFail(), sync and as a Promise,
    // replaced and added; other narrower types are refused: see
    // test/refused/kept-redactor-narrower.test-d.ts)
    expect(errors.get('keptRedactorNarrow')).toEqual([]);
  });
});

describe('an execute added after a redactor composed with an earlier one', () => {
  it('is refused when it returns more, which the redactor would pass on', () => {
    // (the last execute's result is the one redacted: 1.4.0 compiled these,
    // and sent the token)
    expect(report('addedExec')).toEqual({
      sentences: [
        "redactResponse was composed with an earlier execute's result, and the execute added after it returns more (token); leave redactResponse out and add it again after the new execute",
      ],
      codes: [],
    });
    // HTPipeWithInfer, HTPipe, and with a second redactor (which gets the
    // first one's output)
    expect(errors.get('addedExec')).toHaveLength(3);
    // a narrower type (a literal for a string) compiled
    expect(report('addedExecDifferent')).toEqual({
      sentences: [
        "redactResponse was composed with an earlier execute's result, and the execute added after it returns a different type; leave redactResponse out and add it again after the new execute",
      ],
      codes: [],
    });
    // the rewrite compiles, as does an added execute of the same type
    expect(errors.get('addedExecRewrite')).toEqual([]);
  });
  it('says how to fix it when the result changed type', () => {
    // (it said "redactResponse takes unsafe as an object, but execute
    // returns null", with no fix)
    expect(report('addedExecNull')).toEqual({
      sentences: [
        'redactResponse was composed with unsafe as an object, as an earlier execute returned it, but execute returns null; leave redactResponse out and add it again after the new execute',
      ],
      codes: [],
    });
  });
});

describe('a kept or earlier-composed redactor after an accepted step', () => {
  const more = (k: string) =>
    `redactResponse was composed with the old execute's result, and the new execute returns ${k}; leave it out too and add it again with the new execute`;
  const moreAdded = (k: string) =>
    `redactResponse was composed with an earlier execute's result, and the execute added after it returns ${k}; leave redactResponse out and add it again after the new execute`;
  const anyReplaced =
    "redactResponse was composed with the old execute's result, which is typed any, so it can't be checked against the new execute; leave it out too and add it again with the new execute";
  const anyAdded =
    "redactResponse was composed with an earlier execute's result, which is typed any, so it can't be checked against the execute added after it; leave redactResponse out and add it again after the new execute";
  it('stays marked after a step that removed a top-level null', () => {
    // (a second and a third replacement after `execute: () => found!`, a
    // replacement after a spread that kept that execute, and the define
    // route's second replacement: the redactor was typed for `T | null`,
    // and the mark was recomputed from `T` after the first step, so these
    // compiled and sent the token. An execute added after `found!`, checked
    // with them, was refused there already.)
    expect(report('keptRedactorChain')).toEqual({
      sentences: [more('more (token)')],
      codes: [],
    });
    // the four HTPipeWithInfer ones, the define one at the call and its
    // result
    expect(errors.get('keptRedactorChain')).toHaveLength(6);
    // the `found!` steps, a chain of identical results, and an added
    // execute of the stripped type compile
    expect(errors.get('keptRedactorChainSame')).toEqual([]);
  });
  it('is marked when inferred from a result typed any', () => {
    // (a redactor inferred from `JSON.parse(s)` is typed any: it wasn't
    // marked, so after the execute was replaced any execute compiled, and
    // an omit-style redactor passed the new keys on)
    // (its sentence said "the new execute returns a different type",
    // which a new execute typed any too doesn't)
    expect(report('keptRedactorAnyResult')).toEqual({
      sentences: [anyReplaced],
      codes: [],
    });
    expect(errors.get('keptRedactorAnyResult')).toHaveLength(4);
    expect(report('keptRedactorAnyResultAdded')).toEqual({
      sentences: [anyAdded],
      codes: [],
    });
    // any to any: replaced, on the define route, and added
    expect(report('keptRedactorAnyToAny')).toEqual({
      sentences: [anyReplaced],
      codes: [],
    });
    expect(errors.get('keptRedactorAnyToAny')).toHaveLength(2);
    expect(report('keptRedactorAnyToAnyAdded')).toEqual({
      sentences: [anyAdded],
      codes: [],
    });
    // (a new execute of the same function type as the pipe's, `(c?: {}) =>
    // any`, was taken for the pipe's own, kept, so these compiled and sent
    // the token: the pipe's execute is now told apart by a type-only key)
    expect(report('keptRedactorAnySameFnType')).toEqual({
      sentences: [anyReplaced],
      codes: [],
    });
    expect(errors.get('keptRedactorAnySameFnType')).toHaveLength(4);
    // the pipe's own execute, spread or put back, compiles, as does a
    // spread that replaces finalAuthorize or adds responseMeta
    expect(errors.get('keptRedactorAnySameFnTypeOk')).toEqual([]);
    // the pipe itself, a stage other than execute replaced, and a redactor
    // annotated any over a typed result (never taken as the result's type)
    expect(errors.get('keptRedactorAnyOk')).toEqual([]);
  });
  it("isn't the pipe's when a new redactor is typed otherwise", () => {
    // (a new redactor inferred any from a new execute, or annotated any,
    // with the old one left out, was taken for the old one on the define
    // route, as its type is mutually assignable with it)
    expect(errors.get('keptRedactorNewRedactor')).toEqual([]);
  });
  it('accepts the old result without a top-level null, undefined, or both', () => {
    expect(errors.get('keptRedactorNullAndUndefined')).toEqual([]);
  });
  it('refuses a class with the same public keys, whose private or protected members a spread redactor sends', () => {
    // (round 34 counted an intersection and the object it makes as the
    // same type by mapping both over their keys, which drops private and
    // protected members: these compiled and sent passwordHash. That
    // acceptance is refused again: see
    // test/refused/kept-redactor-narrower.test-d.ts)
    expect(report('keptRedactorClass')).toEqual({
      sentences: [more('a different type'), moreAdded('a different type')],
      codes: [],
    });
    // replaced and added, private and protected, the define route, and in
    // an array
    expect(errors.get('keptRedactorClass')).toHaveLength(7);
    expect(report('keptRedactorIntersectionMore')).toEqual({
      sentences: [more('more (token)')],
      codes: [],
    });
  });
});

describe('a functional responseMeta kept from a pipe whose execute was replaced', () => {
  it('says it was composed with the old result, not that it reads the key', () => {
    // (it said "responseMeta reads ctx.secret", which it never reads)
    expect(report('keptMeta')).toEqual({
      sentences: [
        "responseMeta was composed with ctx.secret, as the old execute returned it, but the new execute doesn't return it; leave responseMeta out too and add it again with the new execute, or annotate its parameter with only what it reads",
      ],
      codes: [],
    });
    // both rewrites compile
    expect(errors.get('keptMetaRewrite')).toEqual([]);
    expect(errors.get('keptMetaAnnotated')).toEqual([]);
  });
  it('says an annotated one reads the key', () => {
    // (it said "was composed with ctx.n, as the old execute returned it",
    // though the annotation, not the old execute, says it reads n)
    expect(report('keptMetaAnnotatedLess')).toEqual({
      sentences: [
        'responseMeta reads ctx.n, but no stage that runs before responseMeta provides it',
      ],
      codes: [],
    });
  });
  it('says how to retype it when the key changed type', () => {
    expect(report('keptMetaType')).toEqual({
      sentences: [
        "responseMeta was composed with ctx.n as number, but after the pipe's stages were changed (a spread override, Object.assign, a stage left out), the stages before responseMeta provide it as string; leave responseMeta out too and add it again with the new execute",
      ],
      codes: [],
    });
    expect(errors.get('keptMetaTypeRewrite')).toEqual([]);
  });
});

describe('a responseMeta spread over a pipe that has one', () => {
  it('is a replacement of a non-stage: the pipe, with the new one checked', () => {
    // (it said "pass a pipe to the adapter, not an object")
    expect(errors.get('metaOverMeta')).toEqual([]);
    expect(report('metaOverMetaBad')).toEqual({
      sentences: [
        'responseMeta reads ctx.doc, but no stage that runs before responseMeta provides it',
        "responseMeta's status must be a number (the HTTP status code)",
      ],
      codes: [],
    });
  });
});

describe('two pipes spread into one object', () => {
  it('says to compose them with HTPipe', () => {
    expect(report('twoPipeSpread')).toEqual({
      sentences: [
        'a pipe given redactResponse by a spread is no longer checked as a pipe: add the stage with HTPipeWithInfer(pipe, { redactResponse: … }); if it came from another pipe spread into this one, compose the two with HTPipe(a, b), not a spread',
      ],
      codes: [],
    });
  });
});

describe("a define result's first sanitizer or extractor replaced", () => {
  // (the sentence said HTPipeWithInfer(rest, { sanitizeInputs: … }), whose
  // unannotated parameter is unknown there: TS18046)
  const DEFINE = {
    express: 'defineExpressHandler',
    hono: 'defineHonoHandler',
    next: 'defineNextHandler',
    fastify: 'defineFastifyHandler',
    trpc: 'defineTrpcProcedure',
  } as const;
  it.each(Object.entries(DEFINE))(
    '%s: names the define function, whose rewrite compiles and is checked',
    (adapter, fn) => {
      expect(report(`early_${adapter}` as Name)).toEqual({
        sentences: [
          // (tRPC's input is unknown: its sentence said the define function
          // types the parameter)
          fn === 'defineTrpcProcedure'
            ? "a pipe with its sanitizeInputs stage left out is no longer checked as a pipe: give it a new one with an annotated parameter (tRPC's input is unknown): defineTrpcProcedure({ ...rest, sanitizeInputs: (i: Input) => … })"
            : `a pipe with its sanitizeInputs stage left out is no longer checked as a pipe: pipe the rest again, HTPipeWithInfer(rest), or give it a new sanitizeInputs with ${fn}({ ...rest, sanitizeInputs: (…) => … }), which types its parameter`,
        ],
        codes: [],
      });
      // the rewrite compiles (its first line), and still checks the rest's
      // stages against the new sanitizer (its second; tRPC's, annotated, is
      // typed, so the adapter repeats the call's sentence)
      expect(report(`early_${adapter}_rewrite` as Name)).toEqual({
        sentences: [
          ...(fn === 'defineTrpcProcedure'
            ? []
            : [
                `this ${fn} call has a type error (reported at the call), so its result can't be checked here`,
              ]),
          "execute was composed with ctx.inputs.id in its context, but after the pipe's stages were changed (a spread override, Object.assign, a stage left out), no stage that runs before execute provides it",
        ],
        codes: [],
      });
      expect(errors.get(`early_${adapter}_rewrite` as Name)).toHaveLength(2);
    }
  );
  it('trpc: says to leave out the responseMeta a shared pipe has', () => {
    // (defineTrpcProcedure({ ...rest, sanitizeInputs }) then said "tRPC has
    // no responseMeta")
    expect(report('early_trpc_meta')).toEqual({
      sentences: [
        'a pipe with its sanitizeInputs stage left out is no longer checked as a pipe: leave responseMeta out too and give it a new sanitizeInputs with an annotated parameter: defineTrpcProcedure({ ...rest, sanitizeInputs: (i: Input) => … })',
        'a pipe whose sanitizeInputs was replaced by a spread or Object.assign is no longer checked as a pipe: leave it out, and responseMeta too: const { sanitizeInputs: _, responseMeta: _m, ...rest } = pipe; defineTrpcProcedure({ ...rest, sanitizeInputs })',
      ],
      codes: [],
    });
    expect(errors.get('early_trpc_meta_rewrite')).toEqual([]);
  });
  it('says the same of a replaced extractAmbient', () => {
    expect(report('early_ambient')).toEqual({
      sentences: [
        'a pipe whose extractAmbient was replaced by a spread or Object.assign is no longer checked as a pipe: HTPipeWithInfer(pipe, { extractAmbient }) would add a second one; leave it out: const { extractAmbient: _, ...rest } = pipe; defineExpressHandler({ ...rest, extractAmbient })',
      ],
      codes: [],
    });
    expect(errors.get('early_ambient')).toHaveLength(1);
  });
});
