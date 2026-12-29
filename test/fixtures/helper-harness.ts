// Shared runners for the test/helpers-*.test.ts files: one handler config run
// straight through the lifecycle (executeHipthrustable) and through the
// express adapter, each reduced to a status, a body and (for the lifecycle)
// the final context. The configs are built from lifecycle-stage helpers whose
// projectors are deliberately fed edge inputs, so they are typed `any` here;
// the helpers' types are checked in test/helpers.test-d.ts.
import {
  executeHipthrustable,
  HIP_ERROR_STATUS,
  isHipError,
  withDefaultImplementations,
} from '../../src/index.js';
import { toExpressHandler } from '../../src/express.js';

// The generic 500 an unknown error answers with.
export const INTERNAL = {
  status: 500,
  body: { error: 'Internal server error' },
};

// An execute that answers with the context's inputs.
export const echoInputs = { execute: (ctx: any) => ({ inputs: ctx.inputs }) };

// What each stage returns when a test doesn't replace it.
export const PASSING_STAGES = {
  sanitizeInputs: (unsafe: any) => unsafe,
  preAuthorize: () => true,
  finalAuthorize: () => true,
  execute: () => ({ ran: true }),
  redactResponse: (unsafe: any) => unsafe,
};

export function stages(...fragments: any[]): any {
  return Object.assign({}, PASSING_STAGES, ...fragments);
}

export interface CoreOutcome {
  status: number;
  body: unknown;
  context?: Record<string, any>;
  error?: unknown;
}

export async function runCore(
  config: any,
  raw: any = {}
): Promise<CoreOutcome> {
  try {
    const result = await executeHipthrustable(
      withDefaultImplementations(config) as any,
      raw
    );
    return { status: 200, body: result.response, context: result.context };
  } catch (error) {
    if (isHipError(error)) {
      return {
        status: HIP_ERROR_STATUS[error.kind as keyof typeof HIP_ERROR_STATUS],
        body: { error: error.message },
        error,
      };
    }
    throw error;
  }
}

function fakeRes(): any {
  return {
    statusCode: 200,
    headersSent: false,
    writableFinished: true,
    body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      this.headersSent = true;
      return this;
    },
    setHeader(name: string, value: string) {
      this.headers[name] = value;
    },
    getHeader(name: string) {
      return this.headers[name];
    },
    removeHeader(name: string) {
      delete this.headers[name];
    },
    on() {},
  };
}

export async function runExpress(
  config: any,
  req: Record<string, unknown> = {}
): Promise<{ status: number; body: unknown }> {
  const handler = toExpressHandler(config);
  const res = fakeRes();
  await handler(
    {
      method: 'GET',
      params: {},
      query: {},
      body: {},
      headers: {},
      ...req,
    } as any,
    res,
    (() => undefined) as any
  );
  return { status: res.statusCode, body: res.body };
}
