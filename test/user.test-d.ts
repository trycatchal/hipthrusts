// The hipthrusts/user checkers accept what they check at run time: a
// hydrated mongoose document (fields optional, ids ObjectIds, roles
// possibly null) as `this` and as the principal. A key missing from a type
// that declares properties is still an error, so a typo doesn't compile
// into a checker that always denies. A type that declares none (`{}`,
// `object`, `Record<string, unknown>`) is accepted, and fails closed at run
// time when the key is missing.
import type { HydratedDocument, Types } from 'mongoose';
import { describe, it } from 'vitest';
import { assigneeCheckersOnIdKey, roleCheckersOnRoleKey } from '../src/user';

type Thing = { ownerId?: Types.ObjectId | null; name?: string | null };
type Member = { role?: string | null; roles: Types.Array<string> };
declare const thing: HydratedDocument<Thing>;
declare const member: HydratedDocument<Member>;
declare const token: { userId: string; role: string; roles: string[] };

describe('hipthrusts/user checker types', () => {
  it('accept hydrated documents and plain principals', () => {
    const { idOnKeyIs } = assigneeCheckersOnIdKey('_id');
    idOnKeyIs('ownerId').call(thing, member);
    assigneeCheckersOnIdKey('userId').idOnKeyIs('ownerId').call(thing, token);
    assigneeCheckersOnIdKey('userId')
      .idOnKeyIs('ownerId')
      .call({ ownerId: 'u1' }, token);
    roleCheckersOnRoleKey('role').roleIsOneOf(['admin'])(member);
    roleCheckersOnRoleKey('roles').oneOfRolesIsOneOf(['admin'])(member);
    roleCheckersOnRoleKey('role').roleIsOneOf(['admin'])(token);
    roleCheckersOnRoleKey('roles').oneOfRolesIsOneOf(['admin'])(token);
  });

  it('reject a key the value does not have', () => {
    const { idOnKeyIs } = assigneeCheckersOnIdKey('userId');
    // @ts-expect-error: `thing` has no `ownrId`
    idOnKeyIs('ownrId').call(thing, token);
    // @ts-expect-error: the principal has no `usrId`
    assigneeCheckersOnIdKey('usrId').idOnKeyIs('ownerId').call(thing, token);
    // @ts-expect-error: `member` has no `rol`
    roleCheckersOnRoleKey('rol').roleIsOneOf(['admin'])(member);
    // @ts-expect-error: `token` has no `rolez`
    roleCheckersOnRoleKey('rolez').oneOfRolesIsOneOf(['admin'])(token);
  });

  it('accept a value typed {}, object or Record<string, unknown>', () => {
    const { roleIsOneOf } = roleCheckersOnRoleKey('role');
    const idOnKeyIs = assigneeCheckersOnIdKey('userId').idOnKeyIs('ownerId');
    const empty: {} = {};
    const obj: object = {};
    const record: Record<string, unknown> = {};
    roleIsOneOf(['admin'])(empty);
    roleIsOneOf(['admin'])(obj);
    roleIsOneOf(['admin'])(record);
    roleIsOneOf(['admin'])({});
    idOnKeyIs.call(empty, record);
    idOnKeyIs.call({}, token);
  });

  it('reject a role list that is not an array of strings', () => {
    // @ts-expect-error: a string is not a role list
    roleCheckersOnRoleKey('role').roleIsOneOf('admin');
  });
});
