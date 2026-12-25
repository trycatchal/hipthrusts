// Runs the mongoose tests against mongoose 9; the lockfile pins 8. Installs
// mongoose 9 once, outside the lockfile, into node_modules/.cache, and
// points the tests' `mongoose` import there (see vitest.config.ts). Runtime
// tests only: CI's mongoose-9 job also typechecks against mongoose 9.
// Delete node_modules/.cache/hipthrusts-mongoose9 to pick up a newer 9.x.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'node_modules', '.cache', 'hipthrusts-mongoose9');
const pkg = join(dir, 'node_modules', 'mongoose', 'package.json');
const shell = process.platform === 'win32';

if (!existsSync(pkg)) {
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
      'mongoose@^9',
    ],
    { stdio: 'inherit', shell }
  );
}
const { version } = JSON.parse(readFileSync(pkg, 'utf8'));
if (!version.startsWith('9.')) {
  console.error(`expected mongoose 9 in ${dir}, found ${version}`);
  process.exit(1);
}
console.log(`mongoose tests against mongoose ${version}`);
execFileSync(
  'pnpm',
  [
    'exec',
    'vitest',
    'run',
    'test/mongoose',
    'test/deps-met',
    'test/finish-pipe',
  ],
  {
    cwd: root,
    stdio: 'inherit',
    shell,
    env: {
      ...process.env,
      HIPTHRUSTS_TEST_MONGOOSE: join(
        dir,
        'node_modules',
        'mongoose',
        'index.js'
      ),
    },
  }
);
