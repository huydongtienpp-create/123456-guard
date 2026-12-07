// Độ chính xác: các ca báo sai đã gặp khi chạy thử trên starter repo phổ biến (Next.js, Supabase, FastAPI, VNPay…).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const gs = await import(pathToFileURL(path.resolve('dist/guard.mjs')).href);
function repo(files, { commit = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-acc-'));
  for (const [rel, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), t); }
  if (commit) {
    const sh = (...a) => spawnSync('git', a, { cwd: dir });
    sh('init', '-q'); sh('add', '-A'); sh('-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'init');
  }
  return dir;
}
const pkg = (deps = {}) => JSON.stringify({ name: 'x', dependencies: { next: '^15.0.0', react: '^19.0.0', ...deps } });
const fn = (name, k) => [`export function ${name}(items: number[]) {`, `  const total = items.reduce((a, b) => a + b, ${k});`, '  const avg = total / Math.max(1, items.length);', '  const rounded = Math.round(avg * 100) / 100;', '  const label = rounded.toFixed(2).replace(".", ",");', '  const result = { total, avg: rounded, label };', '  return result;', '}', ''].join('\n');

test('tsconfig có chú thích, dấu phẩy cuối, extends: alias @/ vẫn giải được, không báo tệp thừa sai', async () => {
  const dir = repo({
    'package.json': pkg(),
    'tsconfig.base.json': '{\n  // gốc\n  "compilerOptions": { "baseUrl": ".", "paths": { "@/*": ["./src/*"], }, },\n}\n',
    'tsconfig.json': '{ "extends": "./tsconfig.base.json", /* kế thừa */ "include": ["src"] }\n',
    'src/app/page.tsx': "import { helper } from '@/lib/helper';\nexport default function P() { return helper(); }\n",
    'src/lib/helper.ts': "export const helper = () => 'ok';\n",
    'src/app/robots.ts': 'export default function robots() { return { rules: [] }; }\n',
  });
  assert.deepEqual(gs.readJsonc(path.join(dir, 'tsconfig.base.json')).compilerOptions.paths, { '@/*': ['./src/*'] });
  const h = await gs.healthCheck(dir);
  assert.deepEqual(h.chi_tiet.tep_thua, []);
});

test('trùng lặp: tỷ lệ ≤ 100%, bỏ mã sinh tự động/test/components/ui, bảng dữ liệu không tính là chép', async () => {
  const table = 'export const MAP = {\n' + Array.from({ length: 60 }, (_, i) => `  code${i}: "Thông báo số ${i}",`).join('\n') + '\n};\n';
  const dir = repo({
    'package.json': pkg(),
    'src/a.ts': fn('sumA', 0), 'src/b.ts': fn('sumB', 0),
    'src/client/sdk.gen.ts': fn('genA', 1) + fn('genB', 1), 'src/components/ui/card.tsx': fn('uiA', 2) + fn('uiB', 2),
    'tests/x.test.ts': fn('tA', 3) + fn('tB', 3), 'src/map.ts': table,
  });
  const h = await gs.healthCheck(dir);
  assert.ok(h.so_lieu.trung_lap_phan_tram > 0 && h.so_lieu.trung_lap_phan_tram <= 100, String(h.so_lieu.trung_lap_phan_tram));
  const pairs = h.chi_tiet.cap_trung.join(' ');
  assert.match(pairs, /src\/a\.ts.*src\/b\.ts|src\/b\.ts.*src\/a\.ts/);
  assert.doesNotMatch(pairs, /gen\.ts|components\/ui|test\.ts|map\.ts/);
});

test('hook trùng code: khớp 1 cửa sổ hay danh sách export không báo; đoạn chép thật thì báo đúng khoảng dòng', () => {
  const dir = repo({ 'package.json': pkg(), 'src/a.ts': fn('sumA', 0) + 'module.exports = {\n  createUser,\n  getUsers,\n  getUser,\n  updateUser,\n  deleteUser,\n};\n' });
  const idx = gs.loadIndex(dir);
  const exportsOnly = 'module.exports = {\n  createUser,\n  getUsers,\n  getUser,\n  updateUser,\n  deleteUser,\n};\n';
  const add = (t) => t.split('\n').map((text, i) => ({ no: i + 1, text }));
  assert.deepEqual(gs.findDuplicates(dir, 'src/c.ts', exportsOnly, add(exportsOnly), idx), []);
  const copy = fn('sumC', 0);
  const r = gs.findDuplicates(dir, 'src/c.ts', copy, add(copy), idx);
  assert.equal(r.length, 1); assert.match(r[0].msg, /trùng với src\/a\.ts:2/);
  const gen = gs.findDuplicates(dir, 'src/client/sdk.gen.ts', copy, add(copy), idx);
  assert.deepEqual(gen, []);
});

test('soi bản sửa: mã sinh tự động/cấu hình không bị nhắc ts-ignore; eslint-disable có lời khuyên riêng', () => {
  const cfg = gs.loadConfig(fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cfg-')));
  const run = (rel, text) => gs.checkEdit({ root: os.tmpdir(), rel, cur: text, base: '', added: text.split('\n').map((t, i) => ({ no: i + 1, text: t })), cfg, info: gs.projectInfo(os.tmpdir()) });
  assert.equal(run('src/client/types.gen.ts', '// @ts-ignore\nexport const a = 1;\n').filter((x) => x.id === 'ts-ignore').length, 0);
  assert.equal(run('.eslintrc.cjs', '/* eslint-disable */\nmodule.exports = {};\n').filter((x) => x.id === 'ts-ignore').length, 0);
  const lint = run('src/x.js', '// eslint-disable-next-line no-undef\nfoo();\n').find((x) => x.id === 'ts-ignore');
  assert.match(lint.msg, /Sửa đúng điều lint báo/);
  assert.match(run('src/y.ts', '// @ts-ignore\nconst a: string = 1;\n').find((x) => x.id === 'ts-ignore').msg, /Sửa kiểu/);
});

test('bảo mật: khóa demo Supabase local, policy SELECT công khai, Drizzle không Supabase không bị báo sai', async () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const demoKey = `eyJhbGciOiJIUzI1NiJ9.${b64({ iss: 'supabase-demo', role: 'service_role' })}.sig`;
  const dir = repo({
    'package.json': pkg({ '@supabase/supabase-js': '^2.0.0' }),
    'src/lib/admin.ts': `export const KEY = "${demoKey}";\n`,
    'supabase/migrations/1.sql': 'create table products (id uuid primary key);\nalter table products enable row level security;\ncreate policy "public read" on products for select using (true);\n',
  });
  const h = await gs.healthCheck(dir);
  assert.equal(h.so_lieu.lo_hong, 0, JSON.stringify(h.chi_tiet.lo_hong));
  const dz = repo({ 'package.json': pkg({ 'drizzle-orm': '^0.30.0', postgres: '^3.0.0' }), 'lib/db/migrations/0000.sql': 'CREATE TABLE "users" ("id" serial PRIMARY KEY);\n' });
  assert.equal((await gs.healthCheck(dz)).so_lieu.lo_hong, 0);
  const real = repo({ 'package.json': pkg({ '@supabase/supabase-js': '^2.0.0' }), 'supabase/migrations/1.sql': 'create table orders (id uuid primary key, user_id uuid);\n' });
  assert.ok((await gs.healthCheck(real)).chi_tiet.lo_hong.some((x) => x.id === 'bang-chua-rls'));
});

test('trước khi ra mắt: .env mẫu trong git chỉ cảnh báo, khóa thật vẫn là lỗi; thanh toán nhận đúng thư viện', async () => {
  const sample = repo({ 'package.json': pkg(), '.env': 'PROJECT_NAME="Shop Demo"\nENVIRONMENT=development\nSECRET_KEY=changethis\nEMAIL=admin@example.com\nNEXT_PUBLIC_URL=https://shop.vn\nDATABASE_URL=postgresql://postgres:pw@localhost:5432/app\n' });
  const envItem = (r) => r.muc.find((x) => /\.env/.test(x.tieu_de));
  assert.equal(envItem(await gs.prelaunch(sample)).trang_thai, 'canh_bao');
  const leaked = repo({ 'package.json': pkg(), '.env': 'OPENAI_API_KEY=sk-proj-a8Kd93LmQz71xYwPq0RtUv\n' });
  assert.equal(envItem(await gs.prelaunch(leaked)).trang_thai, 'loi');
  const gen = repo({ 'package.json': pkg(), 'src/types.ts': '// Types for the stripe webhook payload, no SDK here\nexport type StripeEvent = { id: string };\n' });
  assert.ok(!(await gs.prelaunch(gen)).muc.some((x) => /Stripe/.test(x.tieu_de)));
  const vnp = repo({ 'package.json': pkg({ vnpay: '^2.0.0' }), 'src/ipn.ts': "import { VNPay } from 'vnpay';\nconst v = new VNPay({});\nexport function ipn(q) { return v.verifyIpnCall(q); }\n" });
  const it = (await gs.prelaunch(vnp)).muc.find((x) => /VNPay/.test(x.tieu_de));
  assert.equal(it.trang_thai, 'dat');
});

test('chạy từ plugin: chặn lệnh trong dự án, bỏ qua thư mục không phải dự án, nhường bản cài trong dự án', () => {
  const run = (cwd, inp) => spawnSync('node', [path.resolve('dist/guard.mjs'), 'hook', 'claude', 'PreToolUse', '--plugin'], { cwd, encoding: 'utf8', input: JSON.stringify({ cwd, session_id: 'p', tool_name: 'Bash', tool_input: { command: 'rm -rf ~' }, ...inp }) });
  const proj = repo({ 'package.json': pkg() });
  assert.equal(run(proj).status, 2);
  const loose = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-loose-'));
  const r = run(loose);
  assert.equal(r.status, 0); assert.equal(fs.existsSync(path.join(loose, '.123456')), false);
  const both = repo({ 'package.json': pkg(), '.claude/settings.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: 'node "${CLAUDE_PROJECT_DIR:-.}/.123456/guard.mjs" hook claude PreToolUse' }] }] } }) });
  assert.equal(run(both).status, 0);
  const hj = JSON.parse(fs.readFileSync('hooks/hooks.json', 'utf8'));
  for (const ev of ['PreToolUse', 'PostToolUse', 'Stop']) assert.match(hj.hooks[ev][0].hooks[0].command, new RegExp(`dist/guard\\.mjs" hook claude ${ev} --plugin$`));
  const pj = JSON.parse(fs.readFileSync('.claude-plugin/plugin.json', 'utf8'));
  assert.equal(pj.version, gs.VERSION);
});
