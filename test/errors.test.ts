import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  HipBadInputs,
  HipConflict,
  HipError,
  hipErrorToBody,
  hipErrorToHeaders,
  hipErrorToStatus,
  HipForbidden,
  HipInternal,
  HipNotFound,
  HipRedirect,
  HipTooManyRequests,
  HipUnauthorized,
  isBuiltInHipError,
  isHipError,
  HIP_ERROR_STATUS,
  HipCustomError as HipCustomErrorBase,
  defineErrorKinds,
} from '../src/errors';

const { HipCustomError, isAppHipError } = defineErrorKinds({
  paymentRequired: 402,
  locked: 423,
  opaque: 500,
  unavailable: 503,
});

describe('HipError hierarchy', () => {
  it('each subclass carries its semantic kind and extends Error', () => {
    expect(new HipBadInputs().kind).toBe('badInputs');
    expect(new HipUnauthorized().kind).toBe('unauthorized');
    expect(new HipForbidden().kind).toBe('forbidden');
    expect(new HipNotFound().kind).toBe('notFound');
    expect(new HipConflict().kind).toBe('conflict');
    expect(new HipTooManyRequests().kind).toBe('tooManyRequests');
    expect(new HipInternal().kind).toBe('internal');
    expect(new HipBadInputs()).toBeInstanceOf(Error);
    expect(new HipBadInputs()).toBeInstanceOf(HipError);
  });

  it('preserves message, detail and a useful name', () => {
    const err = new HipBadInputs('bad thing', { field: 'email' });
    expect(err.message).toBe('bad thing');
    expect(err.detail).toEqual({ field: 'email' });
    expect(err.name).toBe('HipBadInputs');
  });

  it('falls back to a per-subclass default message', () => {
    expect(new HipBadInputs().message).toBe('Inputs not valid');
    expect(new HipUnauthorized().message).toBe('Unauthorized');
    expect(new HipForbidden().message).toBe('Forbidden');
    expect(new HipNotFound().message).toBe('Resource not found');
    expect(new HipConflict().message).toBe('Conflict');
    expect(new HipTooManyRequests().message).toBe('Too many requests');
    expect(new HipInternal().message).toBe('Internal server error');
  });

  it('lets an explicit message win, including an empty one', () => {
    expect(new HipForbidden('nope').message).toBe('nope');
    expect(new HipForbidden('').message).toBe('');
  });

  it('yields a distinct instance with its own stack per construction', () => {
    const first = new HipForbidden();
    const second = new HipForbidden();
    expect(first).not.toBe(second);
    expect(first.stack).not.toBe(second.stack);
  });

  it('isHipError guards correctly', () => {
    expect(isHipError(new HipForbidden())).toBe(true);
    expect(isHipError(new Error('x'))).toBe(false);
    expect(isHipError(new HipRedirect('/login'))).toBe(false);
    expect(isHipError(null)).toBe(false);
    expect(isHipError('nope')).toBe(false);
  });

  it('isBuiltInHipError checks the kind at runtime', () => {
    class HipLocked extends HipError<'locked'> {
      public readonly kind = 'locked';
    }
    expect(isBuiltInHipError(new HipTooManyRequests())).toBe(true);
    expect(isHipError(new HipLocked())).toBe(true);
    expect(isBuiltInHipError(new HipLocked())).toBe(false);
    expect(isBuiltInHipError(new Error('x'))).toBe(false);
  });
});

describe('hipErrorToStatus', () => {
  it('maps each kind to the right HTTP status', () => {
    expect(hipErrorToStatus(new HipBadInputs())).toBe(422);
    expect(hipErrorToStatus(new HipUnauthorized())).toBe(401);
    expect(hipErrorToStatus(new HipForbidden())).toBe(403);
    expect(hipErrorToStatus(new HipNotFound())).toBe(404);
    expect(hipErrorToStatus(new HipConflict())).toBe(409);
    expect(hipErrorToStatus(new HipTooManyRequests())).toBe(429);
    expect(hipErrorToStatus(new HipInternal())).toBe(500);
  });

  it('exports the built-in statuses as a frozen table', () => {
    expect(HIP_ERROR_STATUS).toEqual({
      badInputs: 422,
      unauthorized: 401,
      forbidden: 403,
      notFound: 404,
      conflict: 409,
      tooManyRequests: 429,
      internal: 500,
    });
    expect(Object.isFrozen(HIP_ERROR_STATUS)).toBe(true);
  });

  it('maps a subclass by its built-in kind', () => {
    class LegacyNotFound extends HipError {
      public readonly kind = 'notFound';
    }
    class HipGone extends HipNotFound {}
    expect(hipErrorToStatus(new LegacyNotFound())).toBe(404);
    expect(hipErrorToStatus(new HipGone())).toBe(404);
  });

  it("maps a HipCustomError by its registry's status", () => {
    expect(hipErrorToStatus(new HipCustomError('locked', 'Locked'))).toBe(423);
  });

  it('answers 500 for a kind with no status', () => {
    class Stray extends HipError<'stray'> {
      public readonly kind = 'stray';
    }
    expect(hipErrorToStatus(new Stray())).toBe(500);
  });
});

describe('defineErrorKinds', () => {
  it('exposes a frozen copy of the kinds without a prototype', () => {
    const declared = { paymentRequired: 402, locked: 423 };
    const { HipCustomError: Registered } = defineErrorKinds(declared);
    declared.locked = 499;
    expect({ ...Registered.errorKinds }).toEqual({
      paymentRequired: 402,
      locked: 423,
    });
    expect(Object.isFrozen(Registered.errorKinds)).toBe(true);
    expect(Object.getPrototypeOf(Registered.errorKinds)).toBeNull();
  });

  it('accepts the edges of the error range', () => {
    expect(() => defineErrorKinds({ a: 400, b: 599 })).not.toThrow();
  });

  it.each([302, 200, 399, 600, 999, 418.5, -1, Number.NaN, '429'])(
    'rejects a status of %j with a RangeError',
    (status) => {
      expect(() =>
        defineErrorKinds({ locked: status as unknown as number })
      ).toThrow(RangeError);
      expect(() =>
        defineErrorKinds({ locked: status as unknown as number })
      ).toThrow(/"locked"/);
    }
  );

  it.each(['notFound', 'tooManyRequests', 'internal'])(
    'refuses to redeclare the built-in kind %s',
    (kind) => {
      expect(() => defineErrorKinds({ [kind]: 410 } as never)).toThrow(
        TypeError
      );
    }
  );

  it('isAppHipError matches built-in kinds and its own, checked at runtime', () => {
    const other = defineErrorKinds({ teapot: 418 });
    expect(isAppHipError(new HipNotFound())).toBe(true);
    expect(isAppHipError(new HipCustomError('locked'))).toBe(true);
    expect(isAppHipError(new other.HipCustomError('teapot'))).toBe(false);
    expect(isAppHipError(new Error('x'))).toBe(false);
    expect(isBuiltInHipError(new HipCustomError('locked'))).toBe(false);
  });
});

describe('HipCustomError', () => {
  it('builds a HipError with its kind, message, detail and options', () => {
    const cause = new Error('billing');
    const error = new HipCustomError(
      'paymentRequired',
      'Pay first',
      { plan: 'pro' },
      {
        cause,
        expose: true,
        headers: { 'X-Upgrade': '/billing' },
      }
    );
    expect(error).toBeInstanceOf(HipError);
    expect(error).toBeInstanceOf(HipCustomError);
    expect(error).toBeInstanceOf(HipCustomErrorBase);
    expect(isHipError(error)).toBe(true);
    expect(error.kind).toBe('paymentRequired');
    expect(error.status).toBe(402);
    expect(error.name).toBe('HipCustomError');
    expect(error.cause).toBe(cause);
    expect(error.headers).toEqual({ 'X-Upgrade': '/billing' });
    expect(hipErrorToBody(error)).toEqual({
      error: 'Pay first',
      detail: { plan: 'pro' },
    });
  });

  it('subclasses keep their name and may declare a default message', () => {
    class HipPaymentRequired extends HipCustomError<'paymentRequired'> {
      public static readonly defaultMessage = 'Payment required';
      constructor(message?: string) {
        super('paymentRequired', message);
      }
    }
    const error = new HipPaymentRequired();
    expect(error.name).toBe('HipPaymentRequired');
    expect(error.message).toBe('Payment required');
    expect(error.status).toBe(402);
    expect(error).toBeInstanceOf(HipCustomError);
  });

  it('refuses an undeclared kind at construction (past the types)', () => {
    expect(() => new HipCustomError('lockd' as 'locked')).toThrow(TypeError);
    expect(() => new HipCustomError('lockd' as 'locked')).toThrow(/"lockd"/);
  });

  it("refuses another registry's kind", () => {
    const other = defineErrorKinds({ teapot: 418 });
    expect(() => new other.HipCustomError('locked' as 'teapot')).toThrow(
      TypeError
    );
  });
});

describe('HipError headers', () => {
  it('has no headers unless given some', () => {
    expect(new HipForbidden().headers).toBeUndefined();
    expect(hipErrorToHeaders(new HipForbidden())).toEqual({});
  });

  it('keeps a frozen copy of the headers it was given', () => {
    const given = { 'WWW-Authenticate': 'Bearer realm="api"' };
    const error = new HipUnauthorized(undefined, undefined, { headers: given });
    given['WWW-Authenticate'] = 'changed';
    expect(error.headers).toEqual({ 'WWW-Authenticate': 'Bearer realm="api"' });
    expect(Object.isFrozen(error.headers)).toBe(true);
    expect(hipErrorToHeaders(error)).toEqual({
      'WWW-Authenticate': 'Bearer realm="api"',
    });
  });

  it.each(['Set-Cookie', 'set-cookie', 'Content-Type', 'CONTENT-TYPE'])(
    'refuses %s at construction',
    (name) => {
      expect(
        () => new HipConflict('x', undefined, { headers: { [name]: 'v' } })
      ).toThrow(TypeError);
    }
  );

  it('leaves name/value checks to the framework, as for success headers', () => {
    // Only the reserved names are checked at construction.
    expect(
      () =>
        new HipConflict('x', undefined, {
          headers: { 'Bad Header': 'a\r\nb' },
        })
    ).not.toThrow();
  });

  it('HipInternal never sends headers', () => {
    const error = new HipInternal('boom', undefined, {
      headers: { 'Retry-After': '5' },
    });
    expect(hipErrorToHeaders(error)).toEqual({});
  });

  it('no error that maps to 500 sends headers', () => {
    const error = new HipCustomError('opaque', 'x', undefined, {
      headers: { 'X-A': '1' },
    });
    expect(hipErrorToHeaders(error)).toEqual({});
  });

  it('other 5xx statuses may carry headers (e.g. Retry-After on a 503)', () => {
    const error = new HipCustomError('unavailable', 'down', undefined, {
      headers: { 'Retry-After': '30' },
    });
    expect(hipErrorToHeaders(error)).toEqual({ 'Retry-After': '30' });
  });
});

describe('HipTooManyRequests', () => {
  it('is a 429 with no Retry-After by default', () => {
    const error = new HipTooManyRequests();
    expect(hipErrorToStatus(error)).toBe(429);
    expect(error.retryAfterSeconds).toBeUndefined();
    expect(hipErrorToHeaders(error)).toEqual({});
    expect(hipErrorToBody(error)).toEqual({ error: 'Too many requests' });
  });

  it.each([
    [120, '120'],
    [59.1, '60'],
    [1, '1'],
    [0.2, '1'],
    [0, '1'],
    [-30, '1'],
  ])('sends retryAfterSeconds %s as Retry-After: %s', (seconds, header) => {
    const error = new HipTooManyRequests(undefined, undefined, {
      retryAfterSeconds: seconds,
    });
    expect(hipErrorToHeaders(error)).toEqual({ 'Retry-After': header });
    expect(error.retryAfterSeconds).toBe(Number(header));
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'sends no Retry-After for a non-finite retryAfterSeconds (%s), still a 429',
    (seconds) => {
      const error = new HipTooManyRequests(undefined, undefined, {
        retryAfterSeconds: seconds,
      });
      expect(hipErrorToStatus(error)).toBe(429);
      expect(error.retryAfterSeconds).toBeUndefined();
      expect(hipErrorToHeaders(error)).toEqual({});
    }
  );

  it('keeps other headers and the base options; retryAfterSeconds sets Retry-After', () => {
    const cause = new Error('limiter');
    const error = new HipTooManyRequests(
      'Slow down',
      { limit: 5 },
      {
        retryAfterSeconds: 90,
        headers: { 'Retry-After': '1', 'RateLimit-Policy': '5;w=60' },
        expose: true,
        cause,
      }
    );
    expect(hipErrorToHeaders(error)).toEqual({
      'RateLimit-Policy': '5;w=60',
      'Retry-After': '90',
    });
    expect(error.cause).toBe(cause);
    expect(hipErrorToBody(error)).toEqual({
      error: 'Slow down',
      detail: { limit: 5 },
    });
  });

  it('still refuses reserved headers', () => {
    expect(
      () =>
        new HipTooManyRequests(undefined, undefined, {
          retryAfterSeconds: 5,
          headers: { 'Set-Cookie': 'a=1' },
        })
    ).toThrow(TypeError);
  });
});

describe('HipRedirect', () => {
  it('defaults to a 302 and keeps the url', () => {
    const r = new HipRedirect('/dashboard');
    expect(r.redirectUrl).toBe('/dashboard');
    expect(r.redirectCode).toBe(302);
    expect(new HipRedirect('/x', 307).redirectCode).toBe(307);
  });

  it('accepts exactly 301, 302, 303, 307 and 308', () => {
    for (const code of [301, 302, 303, 307, 308] as const) {
      expect(new HipRedirect('/x', code).redirectCode).toBe(code);
    }
  });

  it.each([300, 304, 305, 306, 200, 999, 302.5, NaN, '302', null])(
    'throws a RangeError for redirectCode %s',
    (code) => {
      expect(() => new HipRedirect('/x', code as any)).toThrow(RangeError);
    }
  );
});

describe('hipErrorToBody (Finding P0-3)', () => {
  it('puts the subclass default message on the wire when none was given', () => {
    expect(hipErrorToBody(new HipNotFound()).error).toBe('Resource not found');
  });

  it('projects a ZodError detail to issues with paths+messages and no input values', () => {
    const schema = z.object({ name: z.string(), age: z.number() });
    const parsed = schema.safeParse({ name: 42, age: 'secret-value' });
    expect(parsed.success).toBe(false);
    const body = hipErrorToBody(
      new HipBadInputs(
        'body not valid',
        (parsed as { error: z.ZodError }).error
      )
    );
    expect(body.error).toBe('body not valid');
    expect(body.issues!.length).toBeGreaterThan(0);
    for (const issue of body.issues!) {
      expect(Array.isArray(issue.path)).toBe(true);
      expect(typeof issue.message).toBe('string');
      expect(Object.keys(issue).sort()).toEqual(['message', 'path']);
    }
    expect(JSON.stringify(body)).not.toContain('secret-value');
    expect(body.detail).toBeUndefined();
  });

  it('exposes structured detail only with the explicit expose opt-in', () => {
    const payload = { blockedBy: ['x'], blockingItems: ['y'] };
    const optedIn = hipErrorToBody(
      new HipConflict('blocked', payload, { expose: true })
    );
    expect(optedIn.detail).toEqual(payload);
    const notOptedIn = hipErrorToBody(new HipConflict('blocked', payload));
    expect(notOptedIn).toEqual({ error: 'blocked' });
  });

  it('HipInternal never exposes detail or issues, even when opted in', () => {
    const zodError = z.object({ a: z.string() }).safeParse({ a: 1 });
    const body = hipErrorToBody(
      new HipInternal(
        'Internal server error',
        (zodError as { error?: z.ZodError }).error,
        { expose: true }
      )
    );
    expect(body).toEqual({ error: 'Internal server error' });
  });
});
