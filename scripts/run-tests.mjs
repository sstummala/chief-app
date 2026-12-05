// Runs every src/**/__tests__/*.test.ts file with tsx and reports a summary.
// Tests are plain node:assert/strict scripts — a non-zero exit is a failure.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

function findTests(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findTests(path));
    else if (/\.test\.(ts|tsx|mjs)$/.test(entry.name)) found.push(path);
  }
  return found;
}

const tests = findTests('src').sort();
const failed = [];
for (const file of tests) {
  const run = spawnSync('npx', ['tsx', file], { encoding: 'utf8' });
  if (run.status === 0) {
    console.log(`PASS ${file}`);
  } else {
    failed.push(file);
    console.log(`FAIL ${file}`);
    console.log((run.stdout + run.stderr).trim().split('\n').slice(-25).join('\n'));
  }
}

console.log(`\n${tests.length - failed.length}/${tests.length} test files passed`);
if (failed.length || tests.length === 0) process.exit(1);
