import { describe, expect, it } from 'vitest';
import { assigneeCheckersOnIdKey, roleCheckersOnRoleKey } from '../src/user';

describe('assigneeCheckersOnIdKey', () => {
  const { idOnKeyIs } = assigneeCheckersOnIdKey('userId');

  it('passes when the principal id matches the id on the bound key', () => {
    const checker = idOnKeyIs('ownerId');
    expect(checker.call({ ownerId: 'abc' }, { userId: 'abc' })).toBeTruthy();
  });

  it('fails when the ids differ', () => {
    const checker = idOnKeyIs('ownerId');
    expect(checker.call({ ownerId: 'abc' }, { userId: 'xyz' })).toBeFalsy();
  });

  it('fails when the principal is missing its id', () => {
    const checker = idOnKeyIs('ownerId');
    expect(checker.call({ ownerId: 'abc' }, {} as any)).toBeFalsy();
  });

  it('fails when the bound context is missing the id key', () => {
    const checker = idOnKeyIs('ownerId');
    expect(checker.call({} as any, { userId: 'abc' })).toBeFalsy();
  });

  it('coerces both sides with toString (ObjectId-style ids)', () => {
    const checker = idOnKeyIs('ownerId');
    const objectIdLike = { toString: () => 'abc' };
    expect(
      checker.call(
        { ownerId: objectIdLike } as any,
        {
          userId: 'abc',
        } as any
      )
    ).toBeTruthy();
  });
});

// With an `any`-typed principal the parameter types say nothing, so the
// checker must check the runtime shape and fail closed.
describe('assigneeCheckersOnIdKey with ids that are not id-shaped', () => {
  const { idOnKeyIs } = assigneeCheckersOnIdKey('userId');
  const checker = idOnKeyIs('ownerId');
  const principal = (userId: unknown): any => ({ userId });
  const owner = (ownerId: unknown): any => ({ ownerId });

  it('fails for two different plain objects (both "[object Object]")', () => {
    expect(checker.call(owner({ a: 1 }), principal({ b: 2 }))).toBe(false);
    expect(checker.call(owner({}), principal({}))).toBe(false);
  });

  it('fails for a plain object against its "[object Object]" string', () => {
    expect(checker.call(owner('[object Object]'), principal({}))).toBe(false);
    expect(checker.call(owner({}), principal('[object Object]'))).toBe(false);
  });

  it('fails for class instances and null-prototype objects', () => {
    class Session {
      id = 'abc';
    }
    expect(checker.call(owner(new Session()), principal(new Session()))).toBe(
      false
    );
    expect(
      checker.call(owner(Object.create(null)), principal(Object.create(null)))
    ).toBe(false);
  });

  it('fails for an array that stringifies to the id', () => {
    expect(checker.call(owner('abc'), principal(['abc']))).toBe(false);
    expect(checker.call(owner(['abc']), principal(['abc']))).toBe(false);
  });

  it('fails for booleans, functions, symbols and NaN', () => {
    expect(checker.call(owner(true), principal(true))).toBe(false);
    const fn = () => 'abc';
    expect(checker.call(owner(fn), principal(fn))).toBe(false);
    const sym = Symbol('abc');
    expect(checker.call(owner(sym), principal(sym))).toBe(false);
    expect(checker.call(owner(NaN), principal(NaN))).toBe(false);
  });

  it('fails for a toString that returns a non-string or an empty string', () => {
    const weird = { toString: () => 42 };
    expect(checker.call(owner(weird), principal(weird))).toBe(false);
    const empty = { toString: () => '' };
    expect(checker.call(owner(empty), principal(empty))).toBe(false);
  });

  it('fails when the principal or the bound context is not an object', () => {
    expect(checker.call(owner('abc'), 'abc' as any)).toBe(false);
    expect(checker.call('abc' as any, principal('abc'))).toBe(false);
    expect(checker.call(undefined as any, principal('abc'))).toBe(false);
  });

  it('still matches string, number and ObjectId-style ids', () => {
    expect(checker.call(owner('abc'), principal('abc'))).toBe(true);
    expect(checker.call(owner(7), principal('7'))).toBe(true);
    class ObjectIdLike {
      constructor(private readonly hex: string) {}
      toString() {
        return this.hex;
      }
    }
    expect(checker.call(owner(new ObjectIdLike('abc')), principal('abc'))).toBe(
      true
    );
    expect(
      checker.call(
        owner(new ObjectIdLike('abc')),
        principal(new ObjectIdLike('xyz'))
      )
    ).toBe(false);
  });
});

describe('roleCheckersOnRoleKey', () => {
  const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');

  it('roleIsOneOf passes when the principal role is in the list', () => {
    expect(roleIsOneOf(['admin', 'editor'])({ role: 'admin' })).toBeTruthy();
  });

  it('roleIsOneOf fails when the principal role is not in the list', () => {
    expect(roleIsOneOf(['admin'])({ role: 'viewer' })).toBeFalsy();
  });

  it('roleIsOneOf fails on an empty allowed-roles list', () => {
    expect(roleIsOneOf([])({ role: 'admin' })).toBeFalsy();
  });

  it('roleIsOneOf fails when the principal has no role', () => {
    expect(roleIsOneOf(['admin'])({} as any)).toBeFalsy();
  });

  it('oneOfRolesIsOneOf passes when any principal role is allowed', () => {
    expect(oneOfRolesIsOneOf(['admin'])({ role: ['viewer', 'admin'] })).toBe(
      true
    );
  });

  it('oneOfRolesIsOneOf fails when no principal role is allowed', () => {
    expect(oneOfRolesIsOneOf(['admin'])({ role: ['viewer'] })).toBe(false);
  });

  it('oneOfRolesIsOneOf fails on empty principal roles', () => {
    expect(oneOfRolesIsOneOf(['admin'])({ role: [] })).toBe(false);
  });

  it('oneOfRolesIsOneOf fails when the principal has no role key', () => {
    expect(oneOfRolesIsOneOf(['admin'])({} as any)).toBe(false);
  });
});

describe('oneOfRolesIsOneOf with roles that are not an array', () => {
  const { oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');
  const principal = (role: unknown): any => ({ role });

  it('fails for a string role instead of substring-matching it', () => {
    expect(oneOfRolesIsOneOf(['admin'])(principal('superadmin'))).toBe(false);
    expect(oneOfRolesIsOneOf(['admin'])(principal('not-admin'))).toBe(false);
    expect(oneOfRolesIsOneOf(['admin'])(principal('admin'))).toBe(false);
  });

  it('fails for an object or other array-likes', () => {
    expect(
      oneOfRolesIsOneOf(['admin'])(principal({ length: 1, 0: 'admin' }))
    ).toBe(false);
    expect(
      oneOfRolesIsOneOf(['admin'])(
        principal({ length: 1, includes: () => true })
      )
    ).toBe(false);
    expect(oneOfRolesIsOneOf(['admin'])(principal(new Set(['admin'])))).toBe(
      false
    );
  });

  it('fails for a missing or non-object principal', () => {
    expect(oneOfRolesIsOneOf(['admin'])(null as any)).toBe(false);
    expect(oneOfRolesIsOneOf(['admin'])('admin' as any)).toBe(false);
  });

  it('fails when the allowed roles are not an array', () => {
    expect(oneOfRolesIsOneOf('admin' as any)(principal(['admin']))).toBe(false);
  });

  it('does not match a role nested in the array', () => {
    expect(oneOfRolesIsOneOf(['admin'])(principal([['admin']]))).toBe(false);
  });
});

describe('roleIsOneOf with roles that are not an array of strings', () => {
  const { roleIsOneOf } = roleCheckersOnRoleKey('role');
  const principal = (role: unknown): any => ({ role });

  it('fails when the allowed roles are a string instead of substring-matching it', () => {
    expect(roleIsOneOf('readonly-admin' as any)(principal('admin'))).toBe(
      false
    );
    expect(roleIsOneOf('admin' as any)(principal('admin'))).toBe(false);
  });

  it('fails when the principal role is not a non-empty string', () => {
    expect(roleIsOneOf(['admin'])(principal(['admin']))).toBe(false);
    expect(roleIsOneOf([''])(principal(''))).toBe(false);
    const role = { toString: () => 'admin' };
    expect(roleIsOneOf([role as any])(principal(role))).toBe(false);
  });

  it('fails for a missing or non-object principal', () => {
    expect(roleIsOneOf(['admin'])(null as any)).toBe(false);
    expect(roleIsOneOf(['admin'])('admin' as any)).toBe(false);
  });
});

describe('the user checkers return booleans', () => {
  const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');
  const checker = assigneeCheckersOnIdKey('userId').idOnKeyIs('ownerId');

  it('returns false, not the falsy operand it stopped at', () => {
    expect(roleIsOneOf([])({ role: 'admin' })).toBe(false);
    expect(roleIsOneOf(['admin'])({ role: '' })).toBe(false);
    expect(roleIsOneOf(['admin'])(undefined as any)).toBe(false);
    expect(oneOfRolesIsOneOf([''])({ role: [''] })).toBe(false);
    expect(checker.call({ ownerId: 'abc' }, { userId: '' })).toBe(false);
    expect(checker.call({ ownerId: 0 } as any, { userId: 0 } as any)).toBe(
      false
    );
    expect(checker.call({ ownerId: 'abc' }, undefined as any)).toBe(false);
  });

  it('returns true on a match', () => {
    expect(roleIsOneOf(['admin'])({ role: 'admin' })).toBe(true);
    expect(checker.call({ ownerId: 'abc' }, { userId: 'abc' })).toBe(true);
  });
});
