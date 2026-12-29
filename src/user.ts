// These checkers run on principals that are often `any`-typed at the call
// site (decoded JWTs, session blobs), so their parameter types can't be
// trusted: each one checks the runtime shape it relies on, fails closed
// (returns false) on anything else, and returns a boolean, never the falsy
// operand it stopped at.

// The string an id compares as, or undefined when the value is not
// id-shaped. Strings, finite numbers and bigints compare as themselves; an
// object compares by its own toString (an ObjectId, say) only when that is
// not Object.prototype.toString, which would make every plain object equal
// to every other as '[object Object]'. Arrays are rejected: `['abc']` would
// stringify to 'abc'. Empty strings and 0 are not ids.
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

function isObject(value: unknown): value is Record<PropertyKey, unknown> {
  return value !== null && typeof value === 'object';
}

// A role is a non-empty string; anything else matches nothing.
function isRole(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/**
 * Checkers that compare a principal's id (on `principalIdKey`) with the id
 * on a key of `this`. `idOnKeyIs(idKey)` returns `true` only when both are
 * the same id: a non-empty string, a non-zero finite number, a bigint, or an
 * object with its own `toString` (an `ObjectId`) returning a non-empty
 * string. Anything else, and a principal or `this` that is not an object,
 * gives `false`.
 */
export function assigneeCheckersOnIdKey<TPrincipalIdKey extends string>(
  principalIdKey: TPrincipalIdKey
) {
  return {
    idOnKeyIs<TIdKey extends string>(idKey: TIdKey) {
      return function <TPrincipal extends Record<TPrincipalIdKey, string>>(
        this: Record<TIdKey, string>,
        principal: TPrincipal
      ): boolean {
        if (!isObject(principal) || !isObject(this)) {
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

/**
 * Checkers on the principal's `roleKey`. `roleIsOneOf(roles)` returns `true`
 * only when it holds a non-empty string in `roles`; `oneOfRolesIsOneOf(roles)`
 * only when it holds an array with an element of `roles` (a string there is
 * not a role list and gives `false`). Both give `false` when `roles` is not
 * an array or the principal is not an object.
 */
export function roleCheckersOnRoleKey<TRoleKey extends string>(
  roleKey: TRoleKey
) {
  return {
    roleIsOneOf(roles: string[]) {
      return function checker(principal: Record<TRoleKey, string>): boolean {
        // A string `roles` would make `includes` a substring match: a role
        // of 'admin' would pass `roleIsOneOf('readonly-admin')`.
        if (!Array.isArray(roles) || !isObject(principal)) {
          return false;
        }
        const principalRole: unknown = principal[roleKey];
        return isRole(principalRole) && roles.includes(principalRole);
      };
    },
    oneOfRolesIsOneOf(roles: string[]) {
      return function checker(principal: Record<TRoleKey, string[]>): boolean {
        if (!Array.isArray(roles) || !isObject(principal)) {
          return false;
        }
        const principalRoles: unknown = principal[roleKey];
        // A string here would make `includes` a substring match: a role of
        // 'readonly-admin' or 'not-admin' would pass a check for 'admin'.
        if (!Array.isArray(principalRoles)) {
          return false;
        }
        for (const role of roles) {
          if (isRole(role) && principalRoles.includes(role)) {
            return true;
          }
        }
        return false;
      };
    },
  };
}
