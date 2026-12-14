// Type-level checks for the error vocabulary and app-declared error kinds.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HipCustomError as HipCustomErrorInstance,
  HipError,
  HipErrorKind,
  HipTooManyRequests,
  HipTooManyRequestsOptions,
  isBuiltInHipError,
  isHipError,
} from '../src/errors.js';
import { makeExpressHandlerFactory } from '../src/express.js';
import { makeFastifyHandlerFactory } from '../src/fastify.js';
import { makeHonoHandlerFactory } from '../src/hono.js';
import { makeNextHandlerFactory, toNextHandler } from '../src/next.js';

describe('HipErrorKind', () => {
  it("includes 'tooManyRequests'", () => {
    expectTypeOf<'tooManyRequests'>().toExtend<HipErrorKind>();
    expectTypeOf<
      HipTooManyRequests['kind']
    >().toEqualTypeOf<'tooManyRequests'>();
  });

  it('stays closed: HipError defaults to the built-in kinds', () => {
    expectTypeOf<HipError['kind']>().toEqualTypeOf<HipErrorKind>();
  });

  it('an exhaustive switch needs a tooManyRequests case', () => {
    const exhaustive = (error: HipError): string => {
      switch (error.kind) {
        case 'badInputs':
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
        case 'conflict':
        case 'tooManyRequests':
        case 'internal':
          return error.kind;
        default: {
          const unreachable: never = error.kind;
          return unreachable;
        }
      }
    };
    const missingCase = (error: HipError): string => {
      switch (error.kind) {
        case 'badInputs':
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
        case 'conflict':
        case 'internal':
          return error.kind;
        default: {
          // @ts-expect-error -- 'tooManyRequests' is not handled
          const unreachable: never = error.kind;
          return unreachable;
        }
      }
    };
    expectTypeOf(exhaustive).returns.toBeString();
    expectTypeOf(missingCase).returns.toBeString();
  });
});

describe('isHipError and isBuiltInHipError', () => {
  it('isHipError narrows kind to string, not the built-in kinds', () => {
    const thing: unknown = undefined;
    if (isHipError(thing)) {
      expectTypeOf(thing.kind).toEqualTypeOf<string>();
    }
  });

  it('isBuiltInHipError narrows to the built-in kinds', () => {
    const thing: unknown = undefined;
    if (isBuiltInHipError(thing)) {
      expectTypeOf(thing.kind).toEqualTypeOf<HipErrorKind>();
    }
  });
});

describe('HipTooManyRequests', () => {
  it('takes a typed retryAfterSeconds option, not a raw header string', () => {
    expectTypeOf<
      HipTooManyRequestsOptions['retryAfterSeconds']
    >().toEqualTypeOf<number | undefined>();
    expectTypeOf<HipTooManyRequests['retryAfterSeconds']>().toEqualTypeOf<
      number | undefined
    >();
    expectTypeOf<HipError['headers']>().toEqualTypeOf<
      Readonly<Record<string, string>> | undefined
    >();
  });
});

describe('errorKinds and HipCustomError', () => {
  const toAppHandler = makeNextHandlerFactory({
    errorKinds: { paymentRequired: 402, locked: 423 },
  });
  const { HipCustomError } = toAppHandler;
  type AppErrorKind =
    | HipErrorKind
    | InstanceType<typeof HipCustomError>['kind'];

  it('types HipCustomError to exactly the declared kinds', () => {
    class HipPaymentRequired extends HipCustomError<'paymentRequired'> {
      static readonly defaultMessage = 'Payment required';
      constructor(message?: string) {
        super('paymentRequired', message);
      }
    }
    expectTypeOf(
      new HipPaymentRequired().kind
    ).toEqualTypeOf<'paymentRequired'>();
    expectTypeOf(
      new HipCustomError('locked', 'Locked').kind
    ).toEqualTypeOf<'locked'>();
    expectTypeOf<InstanceType<typeof HipCustomError>['kind']>().toEqualTypeOf<
      'paymentRequired' | 'locked'
    >();
    expectTypeOf(new HipCustomError('locked')).toExtend<HipError<'locked'>>();
    expectTypeOf(new HipCustomError('locked')).toExtend<
      HipCustomErrorInstance<'locked'>
    >();
  });

  it('narrows with instanceof', () => {
    const kindOf = (error: unknown) =>
      error instanceof HipCustomError ? error.kind : undefined;
    expectTypeOf(kindOf).returns.toEqualTypeOf<
      'paymentRequired' | 'locked' | undefined
    >();
  });

  it('rejects a misspelled kind when throwing', () => {
    // @ts-expect-error -- 'paymentRequird' is not a declared kind
    expectTypeOf(new HipCustomError('paymentRequird')).not.toBeNever();
  });

  it('rejects a subclass of an undeclared kind', () => {
    // @ts-expect-error -- 'lockd' is not a declared kind
    class HipLockd extends HipCustomError<'lockd'> {}
    expectTypeOf(HipLockd).not.toBeNever();
  });

  it('an exhaustive switch over AppErrorKind needs every declared kind', () => {
    const missingLocked = (kind: AppErrorKind): number => {
      switch (kind) {
        case 'badInputs':
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
        case 'conflict':
        case 'tooManyRequests':
        case 'internal':
        case 'paymentRequired':
          return 1;
        default: {
          // @ts-expect-error -- 'locked' is not handled
          const unreachable: never = kind;
          return unreachable;
        }
      }
    };
    expectTypeOf(missingLocked).returns.toBeNumber();
  });

  it('refuses to redeclare a built-in kind in every factory', () => {
    // @ts-expect-error -- notFound is built in
    makeNextHandlerFactory({ errorKinds: { notFound: 410 } });
    // @ts-expect-error -- tooManyRequests is built in
    makeExpressHandlerFactory({ errorKinds: { tooManyRequests: 429 } });
    // @ts-expect-error -- internal is built in
    makeHonoHandlerFactory({ errorKinds: { internal: 503 } });
    // @ts-expect-error -- conflict is built in
    makeFastifyHandlerFactory({ errorKinds: { conflict: 409, locked: 423 } });
  });

  it('keeps existing factory call sites compiling', () => {
    const plain = makeNextHandlerFactory({ onError: () => undefined });
    expectTypeOf(plain).toBeFunction();
    // No errorKinds declared: HipCustomError accepts no kind at all.
    // @ts-expect-error -- nothing is declared
    expectTypeOf(new plain.HipCustomError('locked')).not.toBeNever();
    // A converter's per-call options don't take errorKinds: declare them once.
    plain(
      {} as any,
      // @ts-expect-error -- errorKinds belongs to the factory
      { errorKinds: { locked: 423 } }
    );
    // A plain adapter call does.
    toNextHandler({} as any, { errorKinds: { locked: 423 } });
  });
});
