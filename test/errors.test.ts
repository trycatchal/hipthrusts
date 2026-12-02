import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  HipBadInputs,
  HipConflict,
  HipError,
  hipErrorToBody,
  hipErrorKindIsKnown,
  hipErrorToHeaders,
  hipErrorToStatus,
  HipForbidden,
  HipInternal,
  HipNotFound,
  HipRedirect,
  HipTooManyRequests,
  HipUnauthorized,
  isHipError,
  validateErrorKinds,
} from '../src/errors';
import { makeHipCustomError } from '../src/http-adapter';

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

  it('maps a subclass by its built-in kind', () => {
    class LegacyNotFound extends HipError {
      public readonly kind = 'notFound';
    }
    class HipGone extends HipNotFound {}
    expect(hipErrorToStatus(new LegacyNotFound())).toBe(404);
    expect(hipErrorToStatus(new HipGone())).toBe(404);
  });

  it('maps an app-declared kind through errorKinds', () => {
    const HipCustomError = makeHipCustomError({ locked: 423 });
    const error = new HipCustomError('locked', 'Locked');
    expect(hipErrorToStatus(error, { locked: 423 })).toBe(423);
    expect(hipErrorKindIsKnown(error, { locked: 423 })).toBe(true);
  });

  it('answers 500 for a kind it has no status for', () => {
    const HipCustomError = makeHipCustomError({ locked: 423 });
    const error = new HipCustomError('locked');
    expect(hipErrorToStatus(error)).toBe(500);
    expect(hipErrorToStatus(error, { paymentRequired: 402 })).toBe(500);
    expect(hipErrorKindIsKnown(error)).toBe(false);
    // An inherited key is not a declared kind.
    const inherited = Object.create({ locked: 423 });
    expect(hipErrorToStatus(error, inherited)).toBe(500);
  });

  it('built-in kinds keep their status whatever errorKinds says', () => {
    expect(
      hipErrorToStatus(new HipNotFound(), { notFound: 410 } as never)
    ).toBe(404);
  });
});

describe('validateErrorKinds', () => {
  it('returns a frozen copy without a prototype', () => {
    const kinds = validateErrorKinds({ paymentRequired: 402, locked: 423 });
    expect({ ...kinds }).toEqual({ paymentRequired: 402, locked: 423 });
    expect(Object.isFrozen(kinds)).toBe(true);
    expect(Object.getPrototypeOf(kinds)).toBeNull();
    expect(validateErrorKinds(undefined)).toEqual({});
  });

  it('accepts the edges of the error range', () => {
    expect({ ...validateErrorKinds({ a: 400, b: 599 }) }).toEqual({
      a: 400,
      b: 599,
    });
  });

  it.each([302, 200, 399, 600, 999, 418.5, -1, Number.NaN, '429'])(
    'rejects a status of %j with a RangeError',
    (status) => {
      expect(() =>
        validateErrorKinds({ locked: status as unknown as number })
      ).toThrow(RangeError);
      expect(() =>
        validateErrorKinds({ locked: status as unknown as number })
      ).toThrow(/"locked"/);
    }
  );

  it.each(['notFound', 'tooManyRequests', 'internal'])(
    'refuses to redeclare the built-in kind %s',
    (kind) => {
      expect(() => validateErrorKinds({ [kind]: 410 })).toThrow(TypeError);
    }
  );
});

describe('makeHipCustomError', () => {
  it('builds a HipError with a declared kind, message, detail and options', () => {
    const HipCustomError = makeHipCustomError({ paymentRequired: 402 });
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
    expect(isHipError(error)).toBe(true);
    expect(error.kind).toBe('paymentRequired');
    expect(error.name).toBe('HipCustomError');
    expect(error.cause).toBe(cause);
    expect(error.headers).toEqual({ 'X-Upgrade': '/billing' });
    expect(hipErrorToBody(error)).toEqual({
      error: 'Pay first',
      detail: { plan: 'pro' },
    });
  });

  it('subclasses keep their name and may declare a default message', () => {
    const HipCustomError = makeHipCustomError({ paymentRequired: 402 });
    class HipPaymentRequired extends HipCustomError<'paymentRequired'> {
      public static readonly defaultMessage = 'Payment required';
      constructor(message?: string) {
        super('paymentRequired', message);
      }
    }
    const error = new HipPaymentRequired();
    expect(error.name).toBe('HipPaymentRequired');
    expect(error.message).toBe('Payment required');
    expect(error).toBeInstanceOf(HipCustomError);
  });

  it('refuses an undeclared kind that slips past the types', () => {
    const HipCustomError = makeHipCustomError({ locked: 423 });
    expect(() => new HipCustomError('lockd' as 'locked')).toThrow(TypeError);
    expect(() => new HipCustomError('toString' as 'locked')).toThrow(TypeError);
  });

  it('validates its errorKinds', () => {
    expect(() => makeHipCustomError({ locked: 302 })).toThrow(RangeError);
    expect(() => makeHipCustomError({ notFound: 404 } as never)).toThrow(
      TypeError
    );
  });

  it('each call builds a distinct class', () => {
    const A = makeHipCustomError({ locked: 423 });
    const B = makeHipCustomError({ locked: 423 });
    expect(new A('locked')).not.toBeInstanceOf(B);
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
    'refuses the reserved %s header at construction',
    (name) => {
      expect(
        () => new HipConflict('x', undefined, { headers: { [name]: 'a=1' } })
      ).toThrow(/reserved/);
    }
  );

  it.each([
    ['an invalid name', { 'Bad Header': 'x' }],
    ['an empty name', { '': 'x' }],
    ['a CRLF in the value', { 'X-Note': 'a\r\nSet-Cookie: s=1' }],
    ['a NUL in the value', { 'X-Note': 'a\0b' }],
    ['a non-string value', { 'X-Note': 5 as unknown as string }],
  ])('refuses %s', (_label, headers) => {
    expect(() => new HipConflict('x', undefined, { headers })).toThrow(
      TypeError
    );
  });

  it('hipErrorToHeaders drops reserved headers a subclass smuggles in', () => {
    const error = new HipConflict();
    Object.defineProperty(error, 'headers', {
      value: {
        'Set-Cookie': 'session=stolen',
        'content-type': 'text/html',
        'X-Bad': 'a\r\nb',
        'X-Ok': 'yes',
      },
    });
    expect(hipErrorToHeaders(error)).toEqual({ 'X-Ok': 'yes' });
  });

  it('HipInternal never sends headers', () => {
    const error = new HipInternal('boom', undefined, {
      headers: { 'Retry-After': '5' },
    });
    expect(hipErrorToHeaders(error)).toEqual({});
  });

  it('no error that maps to 500 sends headers', () => {
    const kinds = { opaque: 500 };
    const HipCustomError = makeHipCustomError(kinds);
    const error = new HipCustomError('opaque', 'x', undefined, {
      headers: { 'X-A': '1' },
    });
    expect(hipErrorToHeaders(error, kinds)).toEqual({});
    // Nor does a custom error the caller has no status for (a 500).
    expect(hipErrorToHeaders(error)).toEqual({});
  });

  it('other 5xx statuses may carry headers (e.g. Retry-After on a 503)', () => {
    const kinds = { unavailable: 503 };
    const HipCustomError = makeHipCustomError(kinds);
    const error = new HipCustomError('unavailable', 'down', undefined, {
      headers: { 'Retry-After': '30' },
    });
    expect(hipErrorToHeaders(error, kinds)).toEqual({ 'Retry-After': '30' });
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
    'rejects a non-finite retryAfterSeconds (%s)',
    (seconds) => {
      expect(
        () =>
          new HipTooManyRequests(undefined, undefined, {
            retryAfterSeconds: seconds,
          })
      ).toThrow(RangeError);
    }
  );

  it('keeps other headers and the base options; the typed option wins over a raw Retry-After', () => {
    const cause = new Error('limiter');
    const error = new HipTooManyRequests(
      'Slow down',
      { limit: 5 },
      {
        retryAfterSeconds: 90,
        headers: { 'retry-after': '1', 'RateLimit-Policy': '5;w=60' },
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
    ).toThrow(/reserved/);
  });
});

describe('HipRedirect', () => {
  it('defaults to a 302 and keeps the url', () => {
    const r = new HipRedirect('/dashboard');
    expect(r.redirectUrl).toBe('/dashboard');
    expect(r.redirectCode).toBe(302);
    expect(new HipRedirect('/x', 307).redirectCode).toBe(307);
  });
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
