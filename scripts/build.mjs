// Ghép src/*.mjs thành một tệp duy nhất dist/guard.mjs (tệp này được chép vào dự án của người dùng).
// node scripts/build.mjs          → ghi dist/guard.mjs
// node scripts/build.mjs --check  → báo lỗi nếu dist/guard.mjs khác mã nguồn
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('../src/', import.meta.url));
const parts = fs.readdirSync(dir).filter((f) => /^\d-.*\.mjs$/.test(f)).sort();
const out = parts.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const dest = fileURLToPath(new URL('../dist/guard.mjs', import.meta.url));
if (process.argv.includes('--check')) {
  if (!fs.existsSync(dest) || fs.readFileSync(dest, 'utf8') !== out) { console.error('dist/guard.mjs is out of date. Run: node scripts/build.mjs'); process.exitCode = 1; }
} else {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, out);
  console.log(`Built ${parts.length} parts → dist/guard.mjs (${out.split('\n').length} lines)`);
}
