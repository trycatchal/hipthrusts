// These checkers run on principals that are often `any`-typed at the call
// site (decoded JWTs, session blobs), so their parameter types can't be
// trusted: each one checks the runtime shape it relies on, fails closed
// (returns false) on anything else, and returns a boolean, never the falsy
// operand it stopped at. A getter, proxy trap or `toHexString` that throws
// is not caught: the error propagates, so the stage that called the checker
// fails the request closed with that error (its own status for a HipError, a
// 500 otherwise) and the adapter's onError sees it.
//
// They read an id or role key with `readKey` below: an own property, or one
// on a prototype the value's class supplies (a hydrated mongoose
// document's fields are getters on its model's prototype), read exactly
// once, but never one found on `Object.prototype`, `Array.prototype` or
// `Function.prototype`, where prototype pollution puts keys, nor one more
// than MAX_PROTOTYPE_DEPTH prototypes down; such a key, and a hole in a role
// array, reads as missing. They call no method the checked
// value supplies except a getter on its own or its class's prototype and a
// BSON id's `toHexString`.

const arrayIsArray = Array.isArray;
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
const getPrototypeOf = Object.getPrototypeOf;
const hasOwn = Object.hasOwn;

// The prototypes every object, array or function shares, which a
// prototype-pollution bug writes to. A key found there is not read.
const SHARED_PROTOTYPES: readonly object[] = [
  Object.prototype,
  Array.prototype,
  Function.prototype,
];

const MISSING: unique symbol = Symbol('missing');

// How many prototypes `readKey` walks past the object itself before it
// gives up and treats the key as missing: a Proxy's getPrototypeOf can
// return a fresh object forever. Real class and model chains are a few
// levels deep.
const MAX_PROTOTYPE_DEPTH = 64;

// The value a property descriptor gives, read once: its value, or its
// getter called with `receiver`. Only the descriptor's own fields count, so
// a polluted `Object.prototype.value` or `.get` is never used.
function descriptorValue(
  descriptor: PropertyDescriptor,
  receiver: object
): unknown {
  if (hasOwn(descriptor, 'value')) {
    return descriptor.value;
  }
  const get = hasOwn(descriptor, 'get') ? descriptor.get : undefined;
  return typeof get === 'function'
    ? Reflect.apply(get, receiver, [])
    : undefined;
}

// The value of `key` on `obj`, read once, from the first object on its
// prototype chain that has it as an own property, stopping (as missing) at
// a shared prototype or past MAX_PROTOTYPE_DEPTH prototypes.
function readKey(obj: object, key: string): unknown {
  let current: object | null = obj;
  for (
    let depth = 0;
    depth <= MAX_PROTOTYPE_DEPTH &&
    current !== null &&
    !SHARED_PROTOTYPES.includes(current);
    depth++
  ) {
    const descriptor = getOwnPropertyDescriptor(current, key);
    if (descriptor !== undefined) {
      return descriptorValue(descriptor, obj);
    }
    current = getPrototypeOf(current) as object | null;
  }
  return undefined;
}

// Element `i` of `arr`, read once, or MISSING for a hole: a hole is never
// filled from a prototype (`Object.prototype[0]`).
function ownElement(arr: readonly unknown[], i: number): unknown {
  const descriptor = getOwnPropertyDescriptor(arr, i);
  return descriptor === undefined ? MISSING : descriptorValue(descriptor, arr);
}

// Whether some own element of `arr` is `value`, by `===`; holes are
// skipped, and the array's own `includes` is never called.
function ownElementsInclude(arr: readonly unknown[], value: unknown): boolean {
  const length = arr.length;
  for (let i = 0; i < length; i++) {
    if (ownElement(arr, i) === value) {
      return true;
    }
  }
  return false;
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
//   method returning a non-empty string, as that string. Both are read
//   with `readKey`, so a polluted `Object.prototype._bsontype` makes
//   nothing an id.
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
    arrayIsArray(id) ||
    ArrayBuffer.isView(id)
  ) {
    return undefined;
  }
  const proto: unknown = getPrototypeOf(id);
  if (proto === null || proto === Object.prototype) {
    return undefined;
  }
  const bsonType = readKey(id, '_bsontype');
  const toHexString = readKey(id, 'toHexString');
  if (
    typeof bsonType !== 'string' ||
    !BSON_ID_TYPES.has(bsonType) ||
    typeof toHexString !== 'function'
  ) {
    return undefined;
  }
  const hex: unknown = Reflect.apply(toHexString, id, []);
  return typeof hex === 'string' && hex !== '' ? hex : undefined;
}

// The parameter type of a checked value: any value for `TKey`, since the
// checker checks it at run time (a hydrated mongoose document's fields are
// optional and may be null or an ObjectId). All-optional makes it a weak
// type, so a value whose type has no `TKey` at all (a typo) still doesn't
// compile.
type HasOptionalKey<TKey extends string> = { readonly [K in TKey]?: unknown };

function isObject(value: unknown): value is object {
  return value !== null && typeof value === 'object';
}

// A role is a non-empty string; anything else matches nothing.
function isRole(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/**
 * Checkers that compare a principal's id (on `principalIdKey`) with the id
 * on a key of `this`. `idOnKeyIs(idKey)` returns `true` only when both
 * keys hold the same id, compared by string form: a
 * non-empty string, a finite number (`0` included; `7` matches `'7'`), a
 * bigint, or a BSON `ObjectId` or `UUID` (by `toHexString()`). Anything
 * else, and a principal or `this` that is not an object, gives `false`.
 * A key counts when it is an own property or comes from a class or model
 * prototype (a hydrated mongoose document works), not when it is found on
 * `Object.prototype`, `Array.prototype` or `Function.prototype`. A getter,
 * proxy trap or `toHexString` that throws is not caught: the error
 * propagates and fails the request closed.
 */
export function assigneeCheckersOnIdKey<TPrincipalIdKey extends string>(
  principalIdKey: TPrincipalIdKey
) {
  return {
    idOnKeyIs<TIdKey extends string>(idKey: TIdKey) {
      return function <TPrincipal extends HasOptionalKey<TPrincipalIdKey>>(
        this: HasOptionalKey<TIdKey>,
        principal: TPrincipal
      ): boolean {
        if (!isObject(principal) || !isObject(this)) {
          return false;
        }
        const principalId = idAsComparableString(
          readKey(principal, principalIdKey)
        );
        const assigneeId = idAsComparableString(readKey(this, idKey));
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
 * Checkers on the principal's `roleKey`, read as `idOnKeyIs` reads its keys
 * (never from a shared prototype; holes in role arrays are skipped).
 * `roleIsOneOf(roles)` returns `true` only when it holds a non-empty string
 * in `roles`; `oneOfRolesIsOneOf(roles)` only when it holds an array with an
 * element of `roles` (a string there is not a role list and gives `false`).
 * Both give `false` when `roles` is not an array or the principal is not an
 * object. A getter or proxy trap that throws is not caught: the error
 * propagates and fails the request closed.
 */
export function roleCheckersOnRoleKey<TRoleKey extends string>(
  roleKey: TRoleKey
) {
  return {
    roleIsOneOf(roles: string[]) {
      return function checker(principal: HasOptionalKey<TRoleKey>): boolean {
        // A string `roles` would make `includes` a substring match: a role
        // of 'admin' would pass `roleIsOneOf('readonly-admin')`.
        if (!arrayIsArray(roles) || !isObject(principal)) {
          return false;
        }
        const principalRole = readKey(principal, roleKey);
        return (
          isRole(principalRole) && ownElementsInclude(roles, principalRole)
        );
      };
    },
    oneOfRolesIsOneOf(roles: string[]) {
      return function checker(principal: HasOptionalKey<TRoleKey>): boolean {
        if (!arrayIsArray(roles) || !isObject(principal)) {
          return false;
        }
        const principalRoles = readKey(principal, roleKey);
        // A string here would make `includes` a substring match: a role
        // of 'readonly-admin' or 'not-admin' would pass a check for
        // 'admin'. The array's own `includes` is never called: it could
        // be replaced.
        if (!arrayIsArray(principalRoles)) {
          return false;
        }
        const length = roles.length;
        for (let i = 0; i < length; i++) {
          const role = ownElement(roles, i);
          if (isRole(role) && ownElementsInclude(principalRoles, role)) {
            return true;
          }
        }
        return false;
      };
    },
  };
}
