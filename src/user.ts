// These checkers run on principals that are often `any`-typed at the call
// site (decoded JWTs, session blobs), so their parameter types can't be
// trusted: each one checks the runtime shape it relies on, fails closed
// (returns false) on anything else, and returns a boolean, never the falsy
// operand it stopped at. They read the id or role key only as an own data
// property (an inherited key, as from a polluted `Object.prototype`, or a
// getter reads as missing), and they call no method the checked value
// supplies except a BSON id's `toHexString`.

const arrayIncludes = Array.prototype.includes;

// The value of `key` when it is an own data property of `obj`, otherwise
// undefined.
function ownDataValue(obj: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(obj, key);
  return descriptor !== undefined && 'value' in descriptor
    ? descriptor.value
    : undefined;
}

// The `_bsontype` names of the BSON ids that compare by their hex string:
// ObjectId ('ObjectID' before bson 5) and UUID ('Binary' from bson 5 on; a
// plain Binary has no `toHexString` and is rejected).
const BSON_ID_TYPES = new Set(['ObjectId', 'ObjectID', 'UUID', 'Binary']);

// The string an id compares as, or undefined when the value is not an id.
// An id is exactly one of:
// - a non-empty string, as itself;
// - a finite number (0 included), as `String(n)`, so `7` matches '7';
// - a bigint (0n included), as `String(n)`;
// - a BSON ObjectId or UUID: an object that is not a plain or
//   null-prototype object, with a `_bsontype` above and a `toHexString`
//   method returning a non-empty string, as that string.
// Everything else is not an id: '', NaN, ±Infinity, booleans, symbols,
// functions, plain and class-instance objects, arrays, typed arrays and
// other ArrayBuffer views, Dates, Errors, boxed primitives.
function idAsComparableString(id: unknown): string | undefined {
  if (typeof id === 'string') {
    return id === '' ? undefined : id;
  }
  if (typeof id === 'number') {
    return Number.isFinite(id) ? String(id) : undefined;
  }
  if (typeof id === 'bigint') {
    return String(id);
  }
  if (
    id === null ||
    typeof id !== 'object' ||
    Array.isArray(id) ||
    ArrayBuffer.isView(id)
  ) {
    return undefined;
  }
  const proto: unknown = Object.getPrototypeOf(id);
  if (proto === null || proto === Object.prototype) {
    return undefined;
  }
  const bsonType: unknown = (id as { _bsontype?: unknown })._bsontype;
  const toHexString: unknown = (id as { toHexString?: unknown }).toHexString;
  if (
    typeof bsonType !== 'string' ||
    !BSON_ID_TYPES.has(bsonType) ||
    typeof toHexString !== 'function'
  ) {
    return undefined;
  }
  const hex: unknown = toHexString.call(id);
  return typeof hex === 'string' && hex !== '' ? hex : undefined;
}

function isObject(value: unknown): value is object {
  return value !== null && typeof value === 'object';
}

// A role is a non-empty string; anything else matches nothing.
function isRole(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/**
 * Checkers that compare a principal's id (on `principalIdKey`) with the id
 * on a key of `this`. `idOnKeyIs(idKey)` returns `true` only when both are
 * own data properties holding the same id, compared by string form: a
 * non-empty string, a finite number (`0` included; `7` matches `'7'`), a
 * bigint, or a BSON `ObjectId` or `UUID` (by `toHexString()`). Anything
 * else, and a principal or `this` that is not an object, gives `false`.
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
        const principalId = idAsComparableString(
          ownDataValue(principal, principalIdKey)
        );
        const assigneeId = idAsComparableString(ownDataValue(this, idKey));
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
 * Checkers on the principal's `roleKey`, read as an own data property.
 * `roleIsOneOf(roles)` returns `true` only when it holds a non-empty string
 * in `roles`; `oneOfRolesIsOneOf(roles)` only when it holds an array with an
 * element of `roles` (a string there is not a role list and gives `false`).
 * Both give `false` when `roles` is not an array or the principal is not an
 * object.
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
        const principalRole = ownDataValue(principal, roleKey);
        return (
          isRole(principalRole) && arrayIncludes.call(roles, principalRole)
        );
      };
    },
    oneOfRolesIsOneOf(roles: string[]) {
      return function checker(principal: Record<TRoleKey, string[]>): boolean {
        if (!Array.isArray(roles) || !isObject(principal)) {
          return false;
        }
        const principalRoles = ownDataValue(principal, roleKey);
        // A string here would make `includes` a substring match: a role of
        // 'readonly-admin' or 'not-admin' would pass a check for 'admin'.
        // The array's own `includes` is never called: it could be replaced.
        if (!Array.isArray(principalRoles)) {
          return false;
        }
        for (let i = 0; i < roles.length; i++) {
          const role: unknown = roles[i];
          if (isRole(role) && arrayIncludes.call(principalRoles, role)) {
            return true;
          }
        }
        return false;
      };
    },
  };
}
