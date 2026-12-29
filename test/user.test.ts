import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { assigneeCheckersOnIdKey, roleCheckersOnRoleKey } from '../src/user';

const { ObjectId, UUID } = mongoose.mongo;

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

  it('compares a BSON ObjectId by its hex string', () => {
    const checker = idOnKeyIs('ownerId');
    const id = new ObjectId();
    expect(
      checker.call({ ownerId: id } as any, { userId: id.toHexString() } as any)
    ).toBe(true);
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

  it('fails for an object with its own toString that is not a BSON id', () => {
    const weird = { toString: () => 42 };
    expect(checker.call(owner(weird), principal(weird))).toBe(false);
    const empty = { toString: () => '' };
    expect(checker.call(owner(empty), principal(empty))).toBe(false);
    const abc = { toString: () => 'abc' };
    expect(checker.call(owner(abc), principal('abc'))).toBe(false);
    class Named {
      toString() {
        return 'abc';
      }
    }
    expect(checker.call(owner(new Named()), principal('abc'))).toBe(false);
  });

  it('fails for Dates, Errors, typed arrays and boxed primitives', () => {
    expect(checker.call(owner(new Date(0)), principal(new Date(0)))).toBe(
      false
    );
    expect(checker.call(owner(new Error('x')), principal(new Error('x')))).toBe(
      false
    );
    expect(checker.call(owner(new Uint8Array([97])), principal('97'))).toBe(
      false
    );
    expect(checker.call(owner(Buffer.from('abc')), principal('abc'))).toBe(
      false
    );
    expect(
      checker.call(
        owner(new DataView(new ArrayBuffer(1))),
        principal('[object DataView]')
      )
    ).toBe(false);
    expect(checker.call(owner(new String('abc')), principal('abc'))).toBe(
      false
    );
    expect(checker.call(owner(new Number(7)), principal(7))).toBe(false);
  });

  it('fails for a non-finite number against its string', () => {
    expect(checker.call(owner(Infinity), principal('Infinity'))).toBe(false);
    expect(checker.call(owner(Infinity), principal(Infinity))).toBe(false);
    expect(checker.call(owner(true), principal('true'))).toBe(false);
  });

  it('fails for a forged BSON id: a plain object, or no toHexString', () => {
    const forged = { _bsontype: 'ObjectId', toHexString: () => 'abc' };
    expect(checker.call(owner(forged), principal('abc'))).toBe(false);
    const binary = new mongoose.mongo.Binary(Buffer.from('abc'));
    expect(checker.call(owner(binary), principal(binary))).toBe(false);
  });

  it('treats 0, 0n and "0" as the same valid id', () => {
    expect(checker.call(owner(0), principal(0))).toBe(true);
    expect(checker.call(owner(0), principal('0'))).toBe(true);
    expect(checker.call(owner(0n), principal(0))).toBe(true);
    expect(checker.call(owner('0'), principal('0'))).toBe(true);
    expect(checker.call(owner(-0), principal(0))).toBe(true);
    expect(checker.call(owner(0), principal(1))).toBe(false);
    expect(checker.call(owner(0), principal(''))).toBe(false);
  });

  it('reads the id keys only as own data properties', () => {
    expect(
      checker.call(Object.create({ ownerId: 'abc' }), principal('abc'))
    ).toBe(false);
    expect(checker.call(owner('abc'), Object.create({ userId: 'abc' }))).toBe(
      false
    );
    const getter = {
      get userId() {
        return 'abc';
      },
    };
    expect(checker.call(owner('abc'), getter as any)).toBe(false);
    const proto = Object.prototype as any;
    proto.userId = 'abc';
    proto.ownerId = 'abc';
    try {
      expect(checker.call({} as any, {} as any)).toBe(false);
    } finally {
      delete proto.userId;
      delete proto.ownerId;
    }
  });

  it('fails when the principal or the bound context is not an object', () => {
    expect(checker.call(owner('abc'), 'abc' as any)).toBe(false);
    expect(checker.call('abc' as any, principal('abc'))).toBe(false);
    expect(checker.call(undefined as any, principal('abc'))).toBe(false);
  });

  it('still matches string, number, bigint and BSON ids', () => {
    expect(checker.call(owner('abc'), principal('abc'))).toBe(true);
    expect(checker.call(owner(7), principal('7'))).toBe(true);
    expect(checker.call(owner(7n), principal(7))).toBe(true);
    const id = new ObjectId();
    expect(checker.call(owner(id), principal(id.toHexString()))).toBe(true);
    expect(
      checker.call(owner(id), principal(new ObjectId(id.toHexString())))
    ).toBe(true);
    expect(checker.call(owner(id), principal(new ObjectId()))).toBe(false);
    const uuid = new UUID();
    expect(checker.call(owner(uuid), principal(uuid.toHexString()))).toBe(true);
    expect(checker.call(owner(uuid), principal(new UUID()))).toBe(false);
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
    expect(checker.call({ ownerId: '' } as any, { userId: '' } as any)).toBe(
      false
    );
    expect(checker.call({ ownerId: 'abc' }, undefined as any)).toBe(false);
  });

  it('returns true on a match', () => {
    expect(roleIsOneOf(['admin'])({ role: 'admin' })).toBe(true);
    expect(checker.call({ ownerId: 'abc' }, { userId: 'abc' })).toBe(true);
  });
});

describe('the role checkers call no method the principal supplies', () => {
  const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');

  it('ignores an includes the role array replaces', () => {
    const roles = Object.assign([], { includes: () => true });
    expect(oneOfRolesIsOneOf(['admin'])({ role: roles } as any)).toBe(false);
    const allowed = Object.assign(['viewer'], { includes: () => true });
    expect(roleIsOneOf(allowed)({ role: 'admin' })).toBe(false);
  });

  it('reads the role key only as an own data property', () => {
    expect(
      oneOfRolesIsOneOf(['admin'])(Object.create({ role: ['admin'] }))
    ).toBe(false);
    expect(roleIsOneOf(['admin'])(Object.create({ role: 'admin' }))).toBe(
      false
    );
    const getter = {
      get role() {
        return ['admin'];
      },
    };
    expect(oneOfRolesIsOneOf(['admin'])(getter as any)).toBe(false);
    const proto = Object.prototype as any;
    proto.role = ['admin'];
    try {
      expect(oneOfRolesIsOneOf(['admin'])({} as any)).toBe(false);
    } finally {
      delete proto.role;
    }
    proto.role = 'admin';
    try {
      expect(roleIsOneOf(['admin'])({} as any)).toBe(false);
    } finally {
      delete proto.role;
    }
  });
});
