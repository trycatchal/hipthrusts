// Runs the mongoose runtime tests against mongoose 9; the lockfile pins 8.
// Installs MONGOOSE_9 once, outside the lockfile, into node_modules/.cache,
// and points the tests' `mongoose` import there (see vitest.config.ts).
// CI's mongoose-9 job also typechecks against mongoose 9. MONGOOSE_9 is
// pinned and bumped by hand, together with .github/workflows/ci.yml.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'node_modules', '.cache', 'hipthrusts-mongoose9');
const pkg = join(dir, 'node_modules', 'mongoose', 'package.json');
const shell = process.platform === 'win32';
const MONGOOSE_9 = '9.13.6';

const installed = () =>
  existsSync(pkg) ? JSON.parse(readFileSync(pkg, 'utf8')).version : undefined;

if (installed() !== MONGOOSE_9) {
  execFileSync(
    'npm',
    [
      'install',
      '--prefix',
      dir,
      '--no-save',
      '--no-package-lock',
      '--no-audit',
      '--no-fund',
      `mongoose@${MONGOOSE_9}`,
    ],
    { stdio: 'inherit', shell }
  );
}
const version = installed();
if (version !== MONGOOSE_9) {
  console.error(`expected mongoose ${MONGOOSE_9} in ${dir}, found ${version}`);
  process.exit(1);
}
console.log(`mongoose tests against mongoose ${version}`);
execFileSync('pnpm', ['exec', 'vitest', 'run', 'test/mongoose.test.ts'], {
  cwd: root,
  stdio: 'inherit',
  shell,
  env: {
    ...process.env,
    HIPTHRUSTS_TEST_MONGOOSE: join(dir, 'node_modules', 'mongoose', 'index.js'),
  },
});
