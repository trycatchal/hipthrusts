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
  isHipError,
} from '../src/errors';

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

  it('reads the status from the class, on the class and on the instance', () => {
    const classes = [
      [HipBadInputs, 422],
      [HipUnauthorized, 401],
      [HipForbidden, 403],
      [HipNotFound, 404],
      [HipConflict, 409],
      [HipTooManyRequests, 429],
      [HipInternal, 500],
    ] as const;
    for (const [ErrorClass, status] of classes) {
      expect(ErrorClass.status).toBe(status);
      expect(new ErrorClass().status).toBe(status);
    }
  });

  it('lets an app subclass pick its own status under an existing kind', () => {
    class HipLocked extends HipError {
      public readonly kind = 'conflict';
      public static readonly status = 423;
    }
    expect(hipErrorToStatus(new HipLocked())).toBe(423);
    // A subclass of a library error can re-declare it too.
    class HipGone extends HipNotFound {
      public static readonly status = 410;
    }
    expect(hipErrorToStatus(new HipGone())).toBe(410);
    expect(new HipGone().kind).toBe('notFound');
  });

  it("falls back to the kind's status for a subclass that declares none", () => {
    class LegacyNotFound extends HipError {
      public readonly kind = 'notFound';
    }
    class LegacyThrottled extends HipError {
      public readonly kind = 'tooManyRequests';
    }
    expect(hipErrorToStatus(new LegacyNotFound())).toBe(404);
    expect(hipErrorToStatus(new LegacyThrottled())).toBe(429);
  });

  it.each([302, 200, 399, 600, 999, 418.5, -1, Number.NaN])(
    'rejects a declared status of %s at construction',
    (status) => {
      class BadStatus extends HipError {
        public readonly kind = 'conflict';
        public static readonly status = status;
      }
      expect(() => new BadStatus()).toThrow(RangeError);
      expect(() => new BadStatus()).toThrow(/BadStatus\.status/);
    }
  );

  it('rejects a non-numeric declared status', () => {
    class StringStatus extends HipError {
      public readonly kind = 'conflict';
      public static readonly status = '429' as unknown as number;
    }
    expect(() => new StringStatus()).toThrow(RangeError);
  });

  it('accepts the edges of the error range', () => {
    class Lowest extends HipError {
      public readonly kind = 'badInputs';
      public static readonly status = 400;
    }
    class Highest extends HipError {
      public readonly kind = 'internal';
      public static readonly status = 599;
    }
    expect(new Lowest().status).toBe(400);
    expect(new Highest().status).toBe(599);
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
    class Opaque extends HipError {
      public readonly kind = 'conflict';
      public static readonly status = 500;
    }
    expect(
      hipErrorToHeaders(new Opaque('x', undefined, { headers: { 'X-A': '1' } }))
    ).toEqual({});
  });

  it('other 5xx statuses may carry headers (e.g. Retry-After on a 503)', () => {
    class HipUnavailable extends HipError {
      public readonly kind = 'conflict';
      public static readonly status = 503;
    }
    const error = new HipUnavailable('down', undefined, {
      headers: { 'Retry-After': '30' },
    });
    expect(hipErrorToHeaders(error)).toEqual({ 'Retry-After': '30' });
  });
});

describe('HipTooManyRequests', () => {
  it('is a 429 with no Retry-After by default', () => {
    const error = new HipTooManyRequests();
    expect(error.status).toBe(429);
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
