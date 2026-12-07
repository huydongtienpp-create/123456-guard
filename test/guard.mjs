// 123456 giám sát: cài hook cho 4 công cụ, chặn lệnh nguy hiểm/đọc thừa, soi bản sửa, nghiệm thu khi dừng, chống lặp,
// gói npm bịa/thừa, code trùng, API lỗi thời, pre-commit, CI, khám sức khỏe, trước khi ra mắt, ngữ cảnh, báo cáo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const SRC = path.resolve('dist/guard.mjs');
const gs = await import(pathToFileURL(SRC).href);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-'));
const w = (rel, t) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), t); };
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', ...opts });
const hook = (tool, ev, inp) => sh('node', ['.123456/guard.mjs', 'hook', tool, ev], { input: JSON.stringify({ cwd: dir, session_id: 's1', ...inp }) });
const ab = (rel) => path.join(dir, rel);

w('package.json', JSON.stringify({ name: 'shop', scripts: { dev: 'next dev', test: 'node check.js' }, dependencies: { next: '^15.1.0', react: '^19.0.0', 'react-dom': '^19.0.0', '@supabase/supabase-js': '^2.45.0', dayjs: '^1.11.0' }, devDependencies: { tailwindcss: '^4.0.0', typescript: '^5.6.0' } }));
w('check.js', 'console.log("ok")\n');
w('lib/price.ts', ['export function formatPrice(n: number) {', '  const rounded = Math.round(n * 100) / 100;', '  const parts = rounded.toFixed(2).split(".");', '  parts[0] = parts[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g, ".");', '  const text = parts.join(",") + " đ";', '  const clean = text.replace(",00", "");', '  return clean.trim();', '}', ''].join('\n'));
w('app/cart/page.tsx', "import { formatPrice } from '../../lib/price';\nexport default function Page() { return <p>{formatPrice(1)}</p>; }\n");
w('tests/cart.test.ts', "import test from 'node:test';\ntest('cart', () => { expect(1).toBe(1); expect(2).toBe(2); expect(3).toBe(3); });\n");
fs.mkdirSync(ab('node_modules'), { recursive: true });
sh('git', ['init', '-q']); sh('git', ['add', '-A']); sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'init']);

test('cài hook cho 4 công cụ, giữ hook có sẵn, cài lại không trùng, gỡ sạch phần của 123456', () => {
  w('.claude/settings.json', JSON.stringify({ hooks: { PostToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'prettier --write' }] }] }, permissions: { allow: ['Bash(npm test)'] } }));
  let r = spawnSync('node', [SRC, 'cai', '--cong-cu=claude,codex,cursor,gemini'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(ab('.123456/guard.mjs')) && fs.existsSync(ab('.123456/config.json')));
  const cfg = JSON.parse(fs.readFileSync(ab('.123456/config.json'), 'utf8'));
  assert.ok(cfg.block_dangerous_commands === true && cfg.done_check.max_rounds === 3 && !('bat' in cfg), 'config.json dùng tên tiếng Anh');
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-cfg-')); fs.mkdirSync(path.join(old, '.123456'));
  fs.writeFileSync(path.join(old, '.123456', 'config.json'), JSON.stringify({ tep_dai: 50, nghiem_thu: { toi_da_vong: 1 } }));
  const lc = gs.loadConfig(old); assert.equal(lc.tep_dai, 50); assert.equal(lc.nghiem_thu.toi_da_vong, 1); assert.equal(lc.nghiem_thu.lint, true);
  fs.writeFileSync(path.join(old, '.123456', 'config.json'), JSON.stringify({ max_file_lines: 60, done_check: { max_rounds: 2 } }));
  const le = gs.loadConfig(old); assert.equal(le.tep_dai, 60); assert.equal(le.nghiem_thu.toi_da_vong, 2);
  r = sh('node', ['.123456/guard.mjs', 'install', '--tools=claude,codex,cursor,gemini']);
  const c = JSON.parse(fs.readFileSync(ab('.claude/settings.json'), 'utf8'));
  assert.deepEqual(c.permissions, { allow: ['Bash(npm test)'] });
  assert.equal(c.hooks.PostToolUse.length, 2, 'giữ hook prettier + đúng 1 hook 123456');
  assert.equal(c.hooks.PreToolUse.length, 1);
  const cx = JSON.parse(fs.readFileSync(ab('.codex/hooks.json'), 'utf8'));
  assert.match(cx.hooks.PreToolUse[0].matcher, /apply_patch/);
  assert.ok(cx.hooks.Stop[0].hooks[0].commandWindows);
  const cu = JSON.parse(fs.readFileSync(ab('.cursor/hooks.json'), 'utf8'));
  assert.equal(cu.version, 1); assert.equal(cu.hooks.stop.length, 1);
  const ge = JSON.parse(fs.readFileSync(ab('.gemini/settings.json'), 'utf8'));
  assert.ok(ge.hooks.AfterAgent && ge.hooks.BeforeTool);
  assert.match(fs.readFileSync(ab('.git/hooks/pre-commit'), 'utf8'), /guard\.mjs pre-commit/);
  assert.match(fs.readFileSync(ab('.gitignore'), 'utf8'), /\.123456\/state\.json/);
  r = sh('node', ['.123456/guard.mjs', 'uninstall']);
  const after = JSON.parse(fs.readFileSync(ab('.claude/settings.json'), 'utf8'));
  assert.equal(after.hooks.PostToolUse.length, 1); assert.equal(after.hooks.PreToolUse, undefined);
  assert.doesNotMatch(fs.readFileSync(ab('.git/hooks/pre-commit'), 'utf8'), /guard\.mjs/);
  sh('node', ['.123456/guard.mjs', 'cai', '--cong-cu=claude,codex,cursor,gemini']); // tên lệnh tiếng Việt cũ vẫn chạy
});

test('chặn lệnh nguy hiểm (Claude, Codex, Cursor, Gemini), cho qua lệnh an toàn', () => {
  for (const cmd of ['rm -rf src', 'git push --force origin main', 'npx prisma migrate reset', 'psql -c "DROP TABLE users"', 'git reset --hard HEAD~2', 'supabase db reset --linked']) {
    const r = hook('claude', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: cmd } });
    assert.equal(r.status, 2, cmd); assert.match(r.stderr, /123456 chặn/);
  }
  for (const cmd of ['rm -rf node_modules dist .next', 'npm test', 'git push origin main', 'git push --force-with-lease']) assert.equal(hook('claude', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: cmd } }).status, 0, cmd);
  assert.equal(hook('codex', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'git clean -fd' } }).status, 2);
  assert.deepEqual(JSON.parse(hook('cursor', 'beforeShellExecution', { command: 'git reset --hard' }).stdout).permission, 'deny');
  assert.deepEqual(JSON.parse(hook('cursor', 'beforeShellExecution', { command: 'ls' }).stdout), { permission: 'allow' });
  assert.equal(hook('gemini', 'BeforeTool', { tool_name: 'run_shell_command', tool_input: { command: 'rm -rf ./' } }).status, 2);
});

test('chặn đọc .env, lockfile, thư mục build; cho đọc mã và .env.example', () => {
  w('.env', 'OPENAI_API_KEY=x\n'); w('.env.example', 'OPENAI_API_KEY=\n'); w('package-lock.json', '{}');
  assert.equal(hook('claude', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: ab('.env') } }).status, 2);
  assert.equal(hook('claude', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: ab('.env.example') } }).status, 0);
  assert.equal(hook('claude', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: ab('package-lock.json') } }).status, 2);
  assert.equal(hook('claude', 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: ab('lib/price.ts') } }).status, 0);
  assert.equal(JSON.parse(hook('cursor', 'beforeReadFile', { file_path: ab('.env') }).stdout).permission, 'deny');
  assert.equal(hook('codex', 'PreToolUse', { tool_name: 'Bash', tool_input: { command: 'cat .env' } }).status, 2);
});

test('soi bản sửa: khóa bí mật, service_role ở trình duyệt, API lỗi thời — mỗi điều báo một lần', () => {
  w('lib/ai.ts', "export const key = 'sk-proj-abcdefghijklmnopqrstuvwxyz123456';\n");
  let r = hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('lib/ai.ts') } });
  const o = JSON.parse(r.stdout);
  assert.equal(o.decision, 'block'); assert.match(o.reason, /khóa API/);
  r = hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('lib/ai.ts') } });
  assert.equal(r.stdout, '', 'không báo lại điều đã báo');
  w('components/Admin.tsx', "'use client';\nconst k = process.env.SUPABASE_SERVICE_ROLE_KEY;\nexport default function A() { return null; }\n");
  r = hook('codex', 'PostToolUse', { tool_name: 'apply_patch', tool_input: { command: '*** Begin Patch\n*** Add File: components/Admin.tsx\n+x\n*** End Patch' } });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /service_role/);
  w('app/product/[id]/page.tsx', "import { useRouter } from 'next/router';\nexport default function P({ params }: { params: { id: string } }) { return params.id; }\n");
  r = hook('gemini', 'AfterTool', { tool_name: 'write_file', tool_input: { file_path: ab('app/product/[id]/page.tsx') } });
  const ctx = JSON.parse(r.stdout).hookSpecificOutput.additionalContext;
  assert.match(ctx, /next\/navigation/); assert.match(ctx, /Promise/);
  w('app/globals.css', '@tailwind base;\n@tailwind components;\n');
  r = hook('cursor', 'postToolUse', { tool_name: 'Write', tool_input: { file_path: ab('app/globals.css') } });
  assert.match(JSON.parse(r.stdout).additional_context, /@import "tailwindcss"/);
  w('src/main.tsx', "import ReactDOM from 'react-dom';\nReactDOM.render(<App />, document.getElementById('root'));\n");
  r = hook('claude', 'PostToolUse', { tool_name: 'Edit', tool_input: { file_path: ab('src/main.tsx') } });
  assert.match(JSON.parse(r.stdout).reason, /createRoot/);
});

test('code trùng, tệp bản sao, sửa ẩu test, đổi chữ ký hàm đang dùng, SQL không RLS', () => {
  w('app/checkout/money.ts', fs.readFileSync(ab('lib/price.ts'), 'utf8').replace('formatPrice', 'formatMoney'));
  let r = hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('app/checkout/money.ts') } });
  assert.match(JSON.parse(r.stdout).reason, /trùng với lib\/price\.ts/);
  w('lib/price2.ts', 'export const x = 1;\n');
  r = hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('lib/price2.ts') } });
  assert.match(JSON.parse(r.stdout).reason, /bản sao của lib\/price\.ts/);
  w('tests/cart.test.ts', "import test from 'node:test';\ntest.skip('cart', () => { expect(1).toBe(1); });\n");
  r = hook('claude', 'PostToolUse', { tool_name: 'Edit', tool_input: { file_path: ab('tests/cart.test.ts') } });
  const rs = JSON.parse(r.stdout).reason;
  assert.match(rs, /\.skip/); assert.match(rs, /bớt 2 kiểm tra/);
  w('lib/price.ts', fs.readFileSync(ab('lib/price.ts'), 'utf8').replace('formatPrice(n: number)', 'formatPrice(n: number, currency: string)'));
  r = hook('claude', 'PostToolUse', { tool_name: 'Edit', tool_input: { file_path: ab('lib/price.ts') } });
  assert.match(JSON.parse(r.stdout).reason, /Đổi chữ ký hàm formatPrice/);
  w('supabase/migrations/1_orders.sql', 'create table orders (id uuid primary key, user_id uuid);\nalter table profiles disable row level security;\n');
  r = hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('supabase/migrations/1_orders.sql') } });
  const sq = JSON.parse(r.stdout).reason;
  assert.match(sq, /tắt RLS/); assert.match(sq, /orders mới tạo chưa bật RLS/);
  fs.rmSync(ab('tests/cart.test.ts'));
  r = hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('tests/cart.test.ts') } });
  assert.match(JSON.parse(r.stdout).reason, /xóa tệp test/);
});

test('nghiệm thu khi dừng: test hỏng thì không cho báo xong, sửa xong thì cho dừng; tối đa 3 vòng', () => {
  w('check.js', 'console.log("Error: tổng tiền sai"); process.exit(1);\n');
  hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('check.js') } });
  let r = hook('claude', 'Stop', {});
  let o = JSON.parse(r.stdout);
  assert.equal(o.decision, 'block'); assert.match(o.reason, /chưa xong/); assert.match(o.reason, /tổng tiền sai/);
  r = hook('cursor', 'stop', { status: 'completed', loop_count: 0 });
  assert.match(JSON.parse(r.stdout).followup_message, /chưa xong/);
  r = hook('codex', 'Stop', {});
  assert.equal(JSON.parse(r.stdout).decision, 'block');
  r = hook('claude', 'Stop', { stop_hook_active: true });
  assert.match(JSON.parse(r.stdout).systemMessage, /chưa qua sau 3/);
  w('check.js', 'console.log("ok");\n');
  hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('check.js') } });
  r = hook('claude', 'Stop', {});
  assert.equal(r.status, 0); assert.equal(r.stdout, '');
});

test('chống lặp: cùng lỗi 3 lần sau các lần sửa thì dừng sửa mò', () => {
  let last;
  for (let i = 0; i < 3; i++) {
    w('lib/x.ts', `export const v = ${i};\n`);
    hook('claude', 'PostToolUse', { tool_name: 'Write', tool_input: { file_path: ab('lib/x.ts') } });
    last = hook('claude', 'PostToolUse', { tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: { stdout: '', stderr: `TypeError: Cannot read properties of undefined (reading 'total') at cart.ts:${10 + i}` } });
  }
  assert.match(JSON.parse(last.stdout).reason, /lần thứ 3/);
});

test('gói npm: bịa tên thì chặn, tên giả mạo thì chặn, trùng chức năng hoặc ngừng phát triển thì nhắc', async () => {
  const info = gs.projectInfo(dir); const cfg = gs.loadConfig(dir);
  const fake = async (url) => {
    if (url.includes('react-native-reanimated-carousel2')) return { status: 404, data: null };
    if (url.includes('downloads')) return { status: 200, data: { downloads: 12 } };
    if (url.includes('expresss')) return { status: 200, data: { 'dist-tags': { latest: '1.0.0' }, versions: { '1.0.0': {} } } };
    if (url.includes('request')) return { status: 200, data: { 'dist-tags': { latest: '2.88.2' }, versions: { '2.88.2': { deprecated: 'request has been deprecated' } } } };
    return { status: 200, data: { 'dist-tags': { latest: '2.30.0' }, versions: { '2.30.0': {} } } };
  };
  let r = await gs.checkPackages('npm install react-native-reanimated-carousel2', info, cfg, fake);
  assert.match(r.deny[0], /không có trên npm/);
  r = await gs.checkPackages('npm i expresss', info, cfg, fake);
  assert.match(r.deny[0], /giả mạo/);
  r = await gs.checkPackages('pnpm add moment request', info, cfg, fake);
  assert.ok(r.notes.some((x) => /đã có dayjs/.test(x)) && r.notes.some((x) => /ngừng dùng/.test(x)));
  assert.deepEqual(gs.parseInstall('npm i -D vitest @types/node && npm run build'), ['vitest', '@types/node']);
});

test('pre-commit chặn commit có khóa bí mật; CI ghi chú thích GitHub', () => {
  w('lib/stripe.ts', "export const s = 'sk_live_abcdefghijklmnop1234';\n");
  sh('git', ['add', 'lib/stripe.ts']);
  let r = sh('node', ['.123456/guard.mjs', 'pre-commit']);
  assert.equal(r.status, 1); assert.match(r.stdout, /Commit bị chặn/);
  sh('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'x', '--no-verify']);
  const summ = path.join(dir, 'summary.md');
  r = sh('node', ['.123456/guard.mjs', 'ci'], { env: { ...process.env, GITHUB_STEP_SUMMARY: summ } });
  assert.equal(r.status, 1); assert.match(r.stdout, /::error file=lib\/stripe\.ts,line=1::/);
  assert.match(fs.readFileSync(summ, 'utf8'), /123456 giám sát/);
  assert.match(sh('node', ['.123456/guard.mjs', 'github']).stdout, /123456-guard\.yml/);
  assert.match(fs.readFileSync(ab('.github/workflows/123456-guard.yml'), 'utf8'), /guard\.mjs ci/);
});

test('khám sức khỏe, trước khi ra mắt, ngữ cảnh tối thiểu, báo cáo, đếm token', () => {
  let r = JSON.parse(sh('node', ['.123456/guard.mjs', 'check', '--json']).stdout);
  assert.match(r.grade, /^[A-F]$/);
  assert.ok(r.metrics.critical_vulnerabilities >= 1 && r.metrics.duplication_percent > 0);
  assert.ok(r.plan.some((p) => p.task === 'security') && r.plan.some((p) => p.task === 'duplicate_code'));
  assert.ok(r.details.unused_packages.includes('dayjs'));
  r = JSON.parse(sh('node', ['.123456/guard.mjs', 'prelaunch', '--json']).stdout);
  assert.equal(r.ready, false);
  assert.ok(r.items.some((x) => /Supabase/.test(x.title)) && r.items.some((x) => /chính sách dữ liệu/.test(x.title)) && r.items.every((x) => ['passed', 'error', 'warning', 'self_confirm'].includes(x.status)));
  sh('node', ['.123456/guard.mjs', 'context']); sh('node', ['.123456/guard.mjs', 'context']);
  const ag = fs.readFileSync(ab('AGENTS.md'), 'utf8');
  assert.equal(ag.match(/123456:start/g).length, 1); assert.match(ag, /Next 15\+/); assert.ok(ag.split('\n').length <= 30);
  assert.match(fs.readFileSync(ab('CLAUDE.md'), 'utf8'), /@AGENTS\.md/);
  r = JSON.parse(sh('node', ['.123456/guard.mjs', 'report', '--json']).stdout);
  assert.ok(r.dangerous_commands_blocked >= 6 && r.vulnerabilities_flagged >= 3 && r.wasteful_reads_blocked >= 3 && r.duplicates_flagged >= 1);
  const tf = path.join(dir, 't.jsonl');
  fs.writeFileSync(tf, [{ message: { id: 'a', usage: { input_tokens: 10, output_tokens: 5 } } }, { message: { id: 'a', usage: { input_tokens: 10, output_tokens: 5 } } }, { message: { id: 'b', usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 100 } } }].map((x) => JSON.stringify(x)).join('\n'));
  assert.deepEqual(gs.transcriptTokens(tf), { vao: 11, ra: 7, cache_doc: 100, cache_ghi: 0, tin: 2 });
});

test('lỗi bên trong giám sát không làm hỏng phiên AI', () => {
  const r = sh('node', ['.123456/guard.mjs', 'hook', 'cursor', 'beforeShellExecution'], { input: 'không phải json' });
  assert.equal(r.status, 0); assert.deepEqual(JSON.parse(r.stdout), { permission: 'allow' });
  assert.equal(sh('node', ['.123456/guard.mjs', 'hook', 'claude', 'PostToolUse'], { input: '{}' }).status, 0);
});

test('đổi giá trị mong đợi trong test (cùng số kiểm tra) bị nhắc', () => {
  const base = "test('x', () => {\n  assert.equal(tong(2), 220000);\n});\n";
  const cur = "test('x', () => {\n  assert.equal(tong(2), 200000);\n});\n";
  const f = gs.checkEdit({ root: dir, rel: 'test/gio.test.mjs', cur, base, added: gs.addedLines(base, cur), cfg: gs.loadConfig(dir), info: gs.projectInfo(dir) });
  assert.ok(f.some((x) => x.id === 'sua-mong-doi'), JSON.stringify(f));
  const cur2 = base + "test('y', () => { assert.ok(true); });\n";
  const same = gs.checkEdit({ root: dir, rel: 'test/gio.test.mjs', cur: cur2, base, added: gs.addedLines(base, cur2), cfg: gs.loadConfig(dir), info: gs.projectInfo(dir) });
  assert.ok(!same.some((x) => x.id === 'sua-mong-doi'), 'thêm test mới không bị nhắc');
});
