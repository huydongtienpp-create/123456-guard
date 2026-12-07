// Chạy toàn bộ test trên mọi hệ điều hành (kể cả Windows, nơi không đặt được biến môi trường kiểu GUARD_LANG=vi trong script npm).
// Các test cũ kiểm câu chữ tiếng Việt nên chạy với GUARD_LANG=vi; test/guard-english.mjs tự bật tiếng Anh.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (args, env = {}) => spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status;
if (run(['scripts/build.mjs', '--check'])) process.exit(1);
const files = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.mjs')).sort().map((f) => path.join('test', f));
process.exit(run(['--test', '--test-concurrency=1', ...files], { GUARD_LANG: 'vi' }) ?? 1);
