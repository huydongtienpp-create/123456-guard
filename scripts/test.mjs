// Run every test on every OS (including Windows, where npm scripts cannot set GUARD_LANG=vi inline).
// Most tests assert the Vietnamese wording, so they run with GUARD_LANG=vi; test/guard-english.mjs switches to English itself.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (args, env = {}) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status;
if (run(['scripts/build.mjs', '--check'])) process.exit(1);
const files = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.mjs')).sort().map((f) => path.join('test', f));
process.exit(run(['--test', '--test-concurrency=1', ...files], { GUARD_LANG: 'vi' }) ?? 1);
