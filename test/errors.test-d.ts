// Type-level checks for the error vocabulary and app-declared error kinds.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HipCustomError as HipCustomErrorInstance,
  HipError,
  HipErrorKind,
  HipRedirect,
  HipRedirectCode,
  HipTooManyRequests,
  HipTooManyRequestsOptions,
  defineErrorKinds,
  isBuiltInHipError,
  isHipError,
} from '../src/errors.js';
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

describe('defineErrorKinds and HipCustomError', () => {
  const { HipCustomError, isAppHipError } = defineErrorKinds({
    paymentRequired: 402,
    locked: 423,
  });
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
    expectTypeOf(new HipCustomError('locked').status).toBeNumber();
    expectTypeOf(HipCustomError.errorKinds).toEqualTypeOf<
      Readonly<Record<'paymentRequired' | 'locked', number>>
    >();
  });

  it('narrows with instanceof', () => {
    const kindOf = (error: unknown) =>
      error instanceof HipCustomError ? error.kind : undefined;
    expectTypeOf(kindOf).returns.toEqualTypeOf<
      'paymentRequired' | 'locked' | undefined
    >();
  });

  it('isAppHipError narrows to the built-in and declared kinds', () => {
    const thing: unknown = undefined;
    if (isAppHipError(thing)) {
      expectTypeOf(thing.kind).toEqualTypeOf<AppErrorKind>();
    }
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

  it('the abstract base cannot be built directly', () => {
    // @ts-expect-error -- abstract: get a concrete class from defineErrorKinds
    expectTypeOf(new HipCustomErrorInstance('locked')).not.toBeNever();
  });

  it('an exhaustive switch after isAppHipError needs every declared kind', () => {
    const missingLocked = (error: unknown): number => {
      if (!isAppHipError(error)) return 0;
      switch (error.kind) {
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
          const unreachable: never = error.kind;
          return unreachable;
        }
      }
    };
    expectTypeOf(missingLocked).returns.toBeNumber();
  });

  it('refuses to redeclare a built-in kind', () => {
    // @ts-expect-error -- notFound is built in
    defineErrorKinds({ notFound: 410 });
    // @ts-expect-error -- conflict is built in
    defineErrorKinds({ conflict: 409, locked: 423 });
  });

  it('adapters take no errorKinds option: existing call sites are unchanged', () => {
    const plain = makeNextHandlerFactory({ onError: () => undefined });
    expectTypeOf(plain).toBeFunction();
    // @ts-expect-error -- kinds are declared with defineErrorKinds
    toNextHandler({} as any, { errorKinds: { locked: 423 } });
  });
});

describe('HipRedirect', () => {
  it('takes only the redirect codes', () => {
    new HipRedirect('/x');
    new HipRedirect('/x', 301);
    new HipRedirect('/x', 302);
    new HipRedirect('/x', 303);
    new HipRedirect('/x', 307);
    new HipRedirect('/x', 308);
    // @ts-expect-error 300 Multiple Choices is no HipRedirectCode
    new HipRedirect('/x', 300);
    // @ts-expect-error nor is 304 Not Modified
    new HipRedirect('/x', 304);
    const code: number = 302;
    // @ts-expect-error a plain number needs narrowing first
    new HipRedirect('/x', code);
    expectTypeOf<
      HipRedirect['redirectCode']
    >().toEqualTypeOf<HipRedirectCode>();
    expectTypeOf<HipRedirectCode>().toEqualTypeOf<
      301 | 302 | 303 | 307 | 308
    >();
  });
});
