// The library, bundled from src with the rest of the fixture. Restores
// process.getBuiltinModule once it has loaded, if hide-get-builtin-module.ts
// hid it.
import * as hip from '../../../src/index.js';
import { storedPromiseCheck } from '../../../src/stage-results.js';

const hidden = Symbol.for('hipthrusts.test.getBuiltinModule');
if (hidden in globalThis) {
  process.getBuiltinModule = (globalThis as any)[hidden];
}

export { hip, storedPromiseCheck };
