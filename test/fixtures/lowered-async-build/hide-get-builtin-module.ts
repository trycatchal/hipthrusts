// Imported just before library.ts to force the fallback check: hides
// process.getBuiltinModule (as on Node 20.0-20.15, 21 and 22.0-22.2) until
// the library has loaded.
(globalThis as any)[Symbol.for('hipthrusts.test.getBuiltinModule')] =
  process.getBuiltinModule;
(process as any).getBuiltinModule = undefined;
