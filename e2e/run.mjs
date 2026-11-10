// Runs every browser suite in order and fails the process if any suite fails.
//   E2E_BASE_URL=http://localhost:8080 npm test --prefix e2e
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(import.meta.dirname, 'tests');
const only = process.argv[2];
const suites = readdirSync(dir).filter((f) => f.endsWith('.mjs') && (!only || f.includes(only))).sort();

let failed = 0;
for (const file of suites) {
  console.log(`\n━━━ ${file} ━━━`);
  const r = spawnSync(process.execPath, [join(dir, file)], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) {
    failed++;
    console.error(`✗ ${file} FAILED`);
  } else {
    console.log(`✓ ${file} passed`);
  }
}
console.log(`\n${suites.length - failed}/${suites.length} suites passed`);
process.exit(failed ? 1 : 0);
