// Type-level checks for the error vocabulary.
import { describe, expectTypeOf, it } from 'vitest';
import {
  HipError,
  HipErrorKind,
  HipTooManyRequests,
  HipTooManyRequestsOptions,
} from '../src/errors.js';

describe('HipErrorKind', () => {
  it("includes 'tooManyRequests'", () => {
    expectTypeOf<'tooManyRequests'>().toExtend<HipErrorKind>();
    expectTypeOf<
      HipTooManyRequests['kind']
    >().toEqualTypeOf<'tooManyRequests'>();
  });

  it('an exhaustive switch needs a tooManyRequests case', () => {
    const exhaustive = (error: HipError): number => {
      switch (error.kind) {
        case 'badInputs':
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
        case 'conflict':
        case 'tooManyRequests':
        case 'internal':
          return error.status;
        default: {
          const unreachable: never = error.kind;
          return unreachable;
        }
      }
    };
    const missingCase = (error: HipError): number => {
      switch (error.kind) {
        case 'badInputs':
        case 'unauthorized':
        case 'forbidden':
        case 'notFound':
        case 'conflict':
        case 'internal':
          return error.status;
        default: {
          // @ts-expect-error -- 'tooManyRequests' is not handled
          const unreachable: never = error.kind;
          return unreachable;
        }
      }
    };
    expectTypeOf(exhaustive).returns.toBeNumber();
    expectTypeOf(missingCase).returns.toBeNumber();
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
    expectTypeOf<HipError['status']>().toBeNumber();
    expectTypeOf<HipError['headers']>().toEqualTypeOf<
      Readonly<Record<string, string>> | undefined
    >();
  });
});
