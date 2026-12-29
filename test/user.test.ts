import { describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import mongoose from 'mongoose';
import { HTPipeWithInfer } from '../src';
import { executeHipthrustable, withDefaultImplementations } from '../src/core';
import { HipForbidden, HipInternal, HipUnauthorized } from '../src/errors';
import { INTERNAL_ERROR_BODY } from '../src/http-adapter';
import { toHonoHandler } from '../src/hono';
import { ctxRef, LoadDocByIdRequiredTo } from '../src/mongoose';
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

  it('reads an id key from the object or its class, not a shared prototype', () => {
    expect(
      checker.call(Object.create({ ownerId: 'abc' }), principal('abc'))
    ).toBe(true);
    expect(checker.call(owner('abc'), Object.create({ userId: 'abc' }))).toBe(
      true
    );
    const getter = {
      get userId() {
        return 'abc';
      },
    };
    expect(checker.call(owner('abc'), getter as any)).toBe(true);
    const proto = Object.prototype as any;
    proto.userId = 'abc';
    proto.ownerId = 'abc';
    try {
      expect(checker.call({} as any, {} as any)).toBe(false);
      expect(checker.call([] as any, [] as any)).toBe(false);
      expect(checker.call((() => 0) as any, (() => 0) as any)).toBe(false);
      expect(
        checker.call(Object.create(Object.create(null)), principal('abc'))
      ).toBe(false);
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

  it('reads the role key from the object or its class, not a shared prototype', () => {
    expect(
      oneOfRolesIsOneOf(['admin'])(Object.create({ role: ['admin'] }))
    ).toBe(true);
    expect(roleIsOneOf(['admin'])(Object.create({ role: 'admin' }))).toBe(true);
    const getter = {
      get role() {
        return ['admin'];
      },
    };
    expect(oneOfRolesIsOneOf(['admin'])(getter as any)).toBe(true);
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

// Fields of a hydrated mongoose document are getters on its model's
// prototype, as are a class instance's accessors: both are read (once).
// What prototype pollution reaches (Object.prototype, Array.prototype,
// Function.prototype) is not.
describe('the user checkers read class and model prototypes, once', () => {
  const OwnedThing = mongoose.model(
    'HtUserCheckersOwnedThing',
    new mongoose.Schema({
      ownerId: mongoose.Schema.Types.ObjectId,
      name: String,
    })
  );
  const Member = mongoose.model(
    'HtUserCheckersMember',
    new mongoose.Schema({ role: String, roles: [String] })
  );
  const { idOnKeyIs } = assigneeCheckersOnIdKey('_id');
  const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');
  const rolesCheckers = roleCheckersOnRoleKey('roles');

  it('matches a hydrated document as `this` and as the principal', () => {
    const user = Member.hydrate({
      _id: new ObjectId(),
      role: 'admin',
      roles: ['editor', 'admin'],
    });
    const thing = OwnedThing.hydrate({
      _id: new ObjectId(),
      ownerId: user._id,
      name: 'x',
    });
    expect(Object.hasOwn(thing, 'ownerId')).toBe(false);
    expect(idOnKeyIs('ownerId').call(thing as any, user as any)).toBe(true);
    expect(
      idOnKeyIs('ownerId').call(thing as any, { _id: user._id.toHexString() })
    ).toBe(true);
    const other = Member.hydrate({ _id: new ObjectId() });
    expect(idOnKeyIs('ownerId').call(thing as any, other as any)).toBe(false);
    expect(roleIsOneOf(['admin'])(user as any)).toBe(true);
    expect(roleIsOneOf(['viewer'])(user as any)).toBe(false);
    expect(rolesCheckers.oneOfRolesIsOneOf(['admin'])(user as any)).toBe(true);
    expect(rolesCheckers.oneOfRolesIsOneOf(['viewer'])(user as any)).toBe(
      false
    );
  });

  it('runs the LoadDocByIdRequiredTo + idOnKeyIs sample end to end', async () => {
    const userId = new ObjectId();
    const thing = OwnedThing.hydrate({
      _id: new ObjectId(),
      ownerId: userId,
      name: 'x',
    });
    const findById = vi
      .spyOn(OwnedThing, 'findById')
      .mockImplementation(() => ({ exec: async () => thing }) as any);
    const { idOnKeyIs: ownedBy } = assigneeCheckersOnIdKey('userId');
    try {
      const handler = HTPipeWithInfer(
        {
          extractAmbient: (raw: { headers: { user: string } }) => ({
            user: { userId: raw.headers.user },
          }),
        },
        { sanitizeInputs: (i: { params: { id: string } }) => i },
        { preAuthorize: () => true },
        LoadDocByIdRequiredTo(OwnedThing, 'doc', ctxRef('inputs.params.id')),
        {
          finalAuthorize: (ctx) =>
            ownedBy('ownerId').call(ctx.doc, ctx.ambient.user),
        },
        { execute: (ctx: { doc: { name?: string | null } }) => ctx.doc },
        {
          redactResponse: (doc: { name?: string | null }) => ({
            name: doc.name,
          }),
        }
      );
      const run = (user: string) =>
        executeHipthrustable(withDefaultImplementations(handler as any), {
          params: { id: String(thing._id) },
          query: {},
          body: {},
          headers: { user },
        });
      await expect(run(userId.toHexString())).resolves.toMatchObject({
        response: { name: 'x' },
      });
      await expect(run(new ObjectId().toHexString())).rejects.toBeInstanceOf(
        HipForbidden
      );
    } finally {
      findById.mockRestore();
    }
  });

  it('matches a class instance whose id and roles are prototype getters', () => {
    let reads = 0;
    class Session {
      get _id() {
        reads++;
        return 'u1';
      }
      get role() {
        reads++;
        return 'admin';
      }
      get roles() {
        reads++;
        return ['admin'];
      }
    }
    const session = new Session();
    expect(idOnKeyIs('ownerId').call({ ownerId: 'u1' }, session as any)).toBe(
      true
    );
    expect(roleIsOneOf(['admin'])(session as any)).toBe(true);
    expect(rolesCheckers.oneOfRolesIsOneOf(['admin'])(session as any)).toBe(
      true
    );
    expect(reads).toBe(3);
    expect(
      idOnKeyIs('ownerId').call(
        new (class {
          ownerId = 'u1';
        })(),
        {
          _id: 'u1',
        }
      )
    ).toBe(true);
  });

  it('reads each key exactly once', () => {
    let calls = 0;
    const flipping = {
      get role() {
        calls++;
        return calls === 1 ? ['admin'] : 'admin';
      },
    };
    expect(oneOfRolesIsOneOf(['admin'])(flipping as any)).toBe(true);
    expect(calls).toBe(1);
  });

  it('does not read a key found on Object.prototype, Array.prototype or Function.prototype', () => {
    const pollute = (target: any, key: string, value: unknown) => {
      target[key] = value;
      return () => delete target[key];
    };
    for (const [target, make] of [
      [Object.prototype, () => ({})],
      [Array.prototype, () => []],
      [Function.prototype, () => () => 0],
    ] as const) {
      const undo = [
        pollute(target, 'role', 'admin'),
        pollute(target, '_id', 'u1'),
      ];
      try {
        expect(roleIsOneOf(['admin'])(make() as any)).toBe(false);
        expect(
          idOnKeyIs('ownerId').call({ ownerId: 'u1' }, make() as any)
        ).toBe(false);
      } finally {
        undo.forEach((u) => u());
      }
      const undoRoles = pollute(target, 'role', ['admin']);
      try {
        expect(oneOfRolesIsOneOf(['admin'])(make() as any)).toBe(false);
        // An instance of a class (whose prototype is not shared) still
        // stops at the shared prototype under it.
        expect(oneOfRolesIsOneOf(['admin'])(new (class {})() as any)).toBe(
          false
        );
      } finally {
        undoRoles();
      }
    }
  });

  it('ignores a polluted Object.prototype.value or .get on an accessor', () => {
    const proto = Object.prototype as any;
    const principal = {
      get role() {
        return undefined;
      },
    };
    const plain = { role: 'viewer' };
    // Assert after restoring: the test runner's own code breaks while
    // Object.prototype has these keys.
    proto.value = 'admin';
    let accessorPasses: boolean;
    try {
      accessorPasses = roleIsOneOf(['admin'])(principal as any);
    } finally {
      delete proto.value;
    }
    proto.get = () => 'admin';
    let polluted: boolean, viewer: boolean;
    try {
      polluted = roleIsOneOf(['admin'])(plain as any);
      viewer = roleIsOneOf(['viewer'])(plain as any);
    } finally {
      delete proto.get;
    }
    expect(accessorPasses).toBe(false);
    expect(polluted).toBe(false);
    expect(viewer).toBe(true);
  });
});

describe('the role checkers skip holes in role arrays', () => {
  const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');

  it('does not fill a hole from Object.prototype[0] or Array.prototype[0]', () => {
    for (const target of [Object.prototype, Array.prototype] as any[]) {
      target[0] = 'admin';
      try {
        expect(oneOfRolesIsOneOf(['admin'])({ role: new Array(1) })).toBe(
          false
        );
        expect(oneOfRolesIsOneOf(new Array(1))({ role: ['admin'] })).toBe(
          false
        );
        expect(roleIsOneOf(new Array(1))({ role: 'admin' })).toBe(false);
        expect(
          oneOfRolesIsOneOf(['viewer', 'admin'])({ role: ['viewer'] })
        ).toBe(true);
      } finally {
        delete target[0];
      }
    }
  });
});

describe('the user checkers let a throw inside a read propagate', () => {
  const { roleIsOneOf, oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');
  const checker = assigneeCheckersOnIdKey('userId').idOnKeyIs('ownerId');
  const throwing = (key: string) =>
    Object.defineProperty({}, key, {
      get() {
        throw new Error('boom');
      },
    });

  it('throws when a getter or proxy trap throws', () => {
    expect(() => roleIsOneOf(['admin'])(throwing('role') as any)).toThrow(
      'boom'
    );
    expect(() => oneOfRolesIsOneOf(['admin'])(throwing('role') as any)).toThrow(
      'boom'
    );
    expect(() =>
      checker.call({ ownerId: 'u1' }, throwing('userId') as any)
    ).toThrow('boom');
    expect(() =>
      checker.call(throwing('ownerId') as any, { userId: 'u1' })
    ).toThrow('boom');
    const trap = new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw new Error('boom');
        },
      }
    );
    expect(() => roleIsOneOf(['admin'])(trap as any)).toThrow('boom');
  });

  it('fails the request with the thrown error during finalAuthorize', async () => {
    const run = (error: Error) => {
      const owner = Object.defineProperty({}, 'ownerId', {
        get() {
          throw error;
        },
      });
      const handler = HTPipeWithInfer(
        {
          extractAmbient: () => ({ user: { userId: 'u1' } }),
        },
        { sanitizeInputs: () => ({}) },
        { preAuthorize: () => true },
        {
          finalAuthorize: (ctx) => checker.call(owner as any, ctx.ambient.user),
        },
        { execute: () => ({ name: 'x' }) },
        { redactResponse: (r: { name: string }) => ({ name: r.name }) }
      );
      const app = new Hono();
      const onError = vi.fn();
      app.get('/', toHonoHandler(handler, { onError }));
      return { response: app.request('/'), onError };
    };

    const unauthorized = new HipUnauthorized('who are you');
    const first = run(unauthorized);
    const res401 = await first.response;
    expect(res401.status).toBe(401);
    await expect(res401.json()).resolves.toEqual({ error: 'who are you' });
    expect(first.onError).toHaveBeenCalledWith(unauthorized, expect.anything());

    const plain = new Error('boom');
    const second = run(plain);
    const res500 = await second.response;
    expect(res500.status).toBe(500);
    await expect(res500.json()).resolves.toEqual(INTERNAL_ERROR_BODY);
    const [reported] = second.onError.mock.calls[0]!;
    expect(reported).toBeInstanceOf(HipInternal);
    expect(reported).toMatchObject({ kind: 'internal', cause: plain });
  });

  it('compares a UUID by its dashed form', () => {
    const uuid = new UUID();
    const dashed = uuid.toHexString();
    expect(dashed).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(checker.call({ ownerId: uuid } as any, { userId: dashed })).toBe(
      true
    );
    expect(
      checker.call({ ownerId: uuid } as any, {
        userId: dashed.replaceAll('-', ''),
      })
    ).toBe(false);
  });

  it('throws when an ObjectId toHexString throws', () => {
    const id = new ObjectId();
    const broken = new ObjectId(id.toHexString());
    Object.defineProperty(broken, 'toHexString', {
      value() {
        throw new Error('boom');
      },
    });
    expect(() =>
      checker.call({ ownerId: broken } as any, { userId: id.toHexString() })
    ).toThrow('boom');
  });
});

describe('idOnKeyIs reads _bsontype and toHexString with readKey', () => {
  const checker = assigneeCheckersOnIdKey('userId').idOnKeyIs('ownerId');

  it('does not take _bsontype from a polluted Object.prototype', () => {
    class Forged {
      toHexString() {
        return 'abc';
      }
    }
    const proto = Object.prototype as any;
    proto._bsontype = 'ObjectId';
    try {
      expect(
        checker.call({ ownerId: new Forged() } as any, { userId: 'abc' })
      ).toBe(false);
      const id = new ObjectId();
      expect(
        checker.call({ ownerId: id } as any, { userId: id.toHexString() })
      ).toBe(true);
    } finally {
      delete proto._bsontype;
    }
  });

  it('does not take toHexString from a polluted Object.prototype', () => {
    class Forged {
      get _bsontype() {
        return 'ObjectId';
      }
    }
    const proto = Object.prototype as any;
    proto.toHexString = () => 'abc';
    try {
      expect(
        checker.call({ ownerId: new Forged() } as any, { userId: 'abc' })
      ).toBe(false);
    } finally {
      delete proto.toHexString;
    }
  });

  it('still matches real bson ObjectIds and UUIDs', () => {
    const id = new ObjectId();
    expect(
      checker.call({ ownerId: id } as any, { userId: id.toHexString() })
    ).toBe(true);
    expect(
      checker.call(
        { ownerId: id } as any,
        {
          userId: new ObjectId(id.toHexString()),
        } as any
      )
    ).toBe(true);
    const uuid = new UUID();
    expect(
      checker.call({ ownerId: uuid } as any, { userId: uuid.toHexString() })
    ).toBe(true);
    expect(
      checker.call(
        { ownerId: uuid } as any,
        {
          userId: new UUID(uuid.toHexString()),
        } as any
      )
    ).toBe(true);
  });
});

describe('readKey bounds the prototype walk', () => {
  it('treats a key past a Proxy that returns fresh prototypes forever as missing', () => {
    let calls = 0;
    const endless = (): object =>
      new Proxy(
        {},
        {
          getPrototypeOf() {
            calls++;
            return endless();
          },
        }
      );
    const principal = endless();
    const { roleIsOneOf } = roleCheckersOnRoleKey('role');
    expect(roleIsOneOf(['admin'])(principal as any)).toBe(false);
    expect(calls).toBeLessThanOrEqual(65);
    const checker = assigneeCheckersOnIdKey('userId').idOnKeyIs('ownerId');
    expect(checker.call({ ownerId: 'u1' }, principal as any)).toBe(false);
  });

  it('still finds a key 64 prototypes down, not 65', () => {
    const chain = (depth: number) => {
      let obj: object = { role: 'admin' };
      for (let i = 0; i < depth; i++) {
        obj = Object.create(obj);
      }
      return obj;
    };
    const { roleIsOneOf } = roleCheckersOnRoleKey('role');
    expect(roleIsOneOf(['admin'])(chain(64) as any)).toBe(true);
    expect(roleIsOneOf(['admin'])(chain(65) as any)).toBe(false);
  });
});

describe('the user checkers call a getter or toHexString without reading its .call', () => {
  // A function with a null prototype has no `.call`; ordinary property
  // access still runs it as a getter, so the checkers must too.
  const bare = <F extends (...args: any[]) => unknown>(fn: F): F =>
    Object.setPrototypeOf(fn, null) as F;

  it('runs a getter that has no .call, with the object as receiver', () => {
    const { roleIsOneOf } = roleCheckersOnRoleKey('role');
    const principal = Object.defineProperty({ name: 'admin' }, 'role', {
      get: bare(function (this: { name: string }) {
        return this.name;
      }),
    });
    expect(roleIsOneOf(['admin'])(principal as any)).toBe(true);
  });

  it('runs a toHexString that has no .call, with the id as receiver', () => {
    const { idOnKeyIs } = assigneeCheckersOnIdKey('userId');
    class FakeId {
      _bsontype = 'ObjectId';
      hex = 'abc';
      toHexString = bare(function (this: FakeId) {
        return this.hex;
      });
    }
    expect(
      idOnKeyIs('ownerId').call({ ownerId: new FakeId() }, { userId: 'abc' })
    ).toBe(true);
  });
});

describe('oneOfRolesIsOneOf reads the allowed roles by index', () => {
  const { oneOfRolesIsOneOf } = roleCheckersOnRoleKey('role');

  it('ignores an extra key on the allowed-roles array', () => {
    const allowed = Object.assign(['viewer'], { extra: 'admin' });
    expect(oneOfRolesIsOneOf(allowed)({ role: ['admin'] })).toBe(false);
  });

  it('ignores an allowed role inherited from a polluted Object.prototype', () => {
    const proto = Object.prototype as Record<string, unknown>;
    proto.polluted = 'admin';
    try {
      expect(oneOfRolesIsOneOf(['viewer'])({ role: ['admin'] })).toBe(false);
    } finally {
      delete proto.polluted;
    }
  });
});
