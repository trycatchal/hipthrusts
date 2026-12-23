// These checkers run on principals that are often `any`-typed at the call
// site (decoded JWTs, session blobs), so their parameter types can't be
// trusted: each one checks the runtime shape it relies on and fails closed
// (returns false) on anything else.

// The string an id compares as, or undefined when the value is not
// id-shaped. Strings, finite numbers and bigints compare as themselves; an
// object compares by its own toString (an ObjectId, say) only when that is
// not Object.prototype.toString, which would make every plain object equal
// to every other as '[object Object]'. Arrays are rejected: `['abc']` would
// stringify to 'abc'.
function idAsComparableString(id: unknown): string | undefined {
  if (typeof id === 'string') {
    return id === '' ? undefined : id;
  }
  if (typeof id === 'number') {
    return Number.isFinite(id) && id !== 0 ? String(id) : undefined;
  }
  if (typeof id === 'bigint') {
    return String(id);
  }
  if (id !== null && typeof id === 'object' && !Array.isArray(id)) {
    const toString: unknown = (id as { toString?: unknown }).toString;
    if (
      typeof toString !== 'function' ||
      toString === Object.prototype.toString
    ) {
      return undefined;
    }
    const asString: unknown = toString.call(id);
    return typeof asString === 'string' &&
      asString !== '' &&
      !asString.startsWith('[object ')
      ? asString
      : undefined;
  }
  return undefined;
}

export function assigneeCheckersOnIdKey<TPrincipalIdKey extends string>(
  principalIdKey: TPrincipalIdKey
) {
  return {
    idOnKeyIs<TIdKey extends string>(idKey: TIdKey) {
      return function <TPrincipal extends Record<TPrincipalIdKey, string>>(
        this: Record<TIdKey, string>,
        principal: TPrincipal
      ): boolean {
        if (
          principal === null ||
          typeof principal !== 'object' ||
          this === null ||
          typeof this !== 'object'
        ) {
          return false;
        }
        const principalId = idAsComparableString(principal[principalIdKey]);
        const assigneeId = idAsComparableString(this[idKey]);
        return (
          principalId !== undefined &&
          assigneeId !== undefined &&
          principalId === assigneeId
        );
      };
    },
  };
}

export function roleCheckersOnRoleKey<TRoleKey extends string>(
  roleKey: TRoleKey
) {
  return {
    roleIsOneOf(roles: string[]) {
      return function checker(principal: Record<TRoleKey, string>) {
        return (
          roles &&
          roles.length &&
          principal &&
          principal[roleKey] &&
          roles.includes(principal[roleKey])
        );
      };
    },
    oneOfRolesIsOneOf(roles: string[]) {
      return function checker(principal: Record<TRoleKey, string[]>) {
        if (
          !Array.isArray(roles) ||
          principal === null ||
          typeof principal !== 'object'
        ) {
          return false;
        }
        const principalRoles: unknown = principal[roleKey];
        // A string here would make `includes` a substring match: a role of
        // 'superadmin' or 'not-admin' would pass a check for 'admin'.
        if (!Array.isArray(principalRoles)) {
          return false;
        }
        for (const role of roles) {
          if (typeof role === 'string' && principalRoles.includes(role)) {
            return true;
          }
        }
        return false;
      };
    },
  };
}
