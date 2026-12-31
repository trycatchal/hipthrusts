// Run with: pnpm exec tsx examples/trpc-hello.ts
// A tRPC router whose procedures are HipThrusTS pipes. The procedure's
// output type is the pipe's redacted response (HipResponseBody), so a tRPC
// client infers it: `secret` below never reaches the client's type, or the
// client. (In your own project, import from 'hipthrusts/...' instead of
// '../src/...'.)
import { initTRPC, type inferRouterOutputs } from '@trpc/server';
import {
  HipBadInputs,
  HTPipeWithInfer,
  type HipResponseBody,
} from '../src/index';
import { toTrpcProcedure } from '../src/trpc';

const t = initTRPC.context<{ principal?: string }>().create();

const Greet = HTPipeWithInfer({
  extractAmbient: (raw: { ctx: { principal?: string } }) => ({
    principal: raw.ctx.principal,
  }),
  sanitizeInputs: (input: unknown) => {
    if (typeof input !== 'string' || input === '') {
      throw new HipBadInputs('A name is required');
    }
    return { name: input };
  },
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: (ctx) => ({
    message: `Hello, ${ctx.inputs.name}!`,
    requestedBy: ctx.ambient.principal ?? 'anonymous',
    secret: 'internal note',
  }),
  // an allowlist: name what goes out
  redactResponse: (u) => ({ message: u.message, requestedBy: u.requestedBy }),
});

// The body, for code that shares it with a client without tRPC.
export type GreetBody = HipResponseBody<typeof Greet>;

export const appRouter = t.router({
  greet: t.procedure.input((v) => v).query(toTrpcProcedure(Greet)),
});

// What a tRPC client sees: { message: string; requestedBy: string }
export type GreetOutput = inferRouterOutputs<typeof appRouter>['greet'];

const caller = t.createCallerFactory(appRouter)({ principal: 'alice' });
caller.greet('world').then((out) => {
  // out.secret would be a type error here
  console.log(out.message, `(asked by ${out.requestedBy})`);
});
