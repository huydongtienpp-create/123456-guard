// Thông báo tiếng Anh: GUARD_LANG=en hoặc "language": "en" trong config → không còn chữ tiếng Việt trong mọi đầu ra.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const GUARD = path.resolve('dist/guard.mjs');
const VI = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđĐ]/;
function project() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-en-'));
  const w = (rel, t) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), t); };
  w('package.json', JSON.stringify({ name: 'shop', scripts: { test: 'node check.js' }, dependencies: { next: '^15.1.0', react: '^19.0.0', '@supabase/supabase-js': '^2.45.0', stripe: '^14.0.0', dayjs: '^1.0.0' } }));
  w('check.js', 'console.log("Error: total is wrong"); process.exit(1);\n');
  w('lib/price.ts', ['export function total(items: number[]) {', '  const sum = items.reduce((a, b) => a + b, 0);', '  const tax = Math.round(sum * 0.1);', '  const all = sum + tax;', '  const text = all.toFixed(2);', '  const clean = text.replace(".00", "");', '  return clean;', '}', ''].join('\n'));
  w('.env', 'OPENAI_API_KEY=sk-proj-a8Kd93LmQz71xYwPq0RtUvXyZ\n');
  w('app/api/pay/route.ts', "import Stripe from 'stripe';\nconst s = new Stripe('x');\nexport async function POST(req) { const b = await req.json(); return s.charges.create({ amount: b.amount }); }\n");
  fs.mkdirSync(path.join(dir, 'node_modules'));
  w('.gitignore', 'node_modules\n');
  const sh = (...a) => spawnSync('git', a, { cwd: dir });
  sh('init', '-q'); sh('add', '-A'); sh('-c', 'user.email=a@b.c', '-c', 'user.name=t', 'commit', '-qm', 'init');
  return { dir, w };
}

test('cài với --lang=en: mọi lệnh và hook trả lời bằng tiếng Anh', () => {
  const { dir, w } = project();
  const env = { ...process.env }; delete env.GUARD_LANG;
  const run = (args, input) => spawnSync('node', args, { cwd: dir, encoding: 'utf8', env, input });
  const outs = [];
  const keep = (r) => { outs.push(r.stdout + r.stderr); return r; };
  keep(run([GUARD, 'install', '--tools=claude', '--lang=en']));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.123456/config.json'), 'utf8')).language, 'en');
  const hook = (ev, inp) => keep(run(['.123456/guard.mjs', 'hook', 'claude', ev], JSON.stringify({ cwd: dir, session_id: 'e', ...inp })));
  assert.match(hook('PreToolUse', { tool_name: 'Bash', tool_input: { command: 'rm -rf ~ && git push --force' } }).stderr, /blocked this command/);
  assert.match(hook('PreToolUse', { tool_name: 'Read', tool_input: { file_path: path.join(dir, '.env') } }).stdout + outs.at(-1), /blocked reading/);
  w('app/checkout/money.ts', fs.readFileSync(path.join(dir, 'lib/price.ts'), 'utf8').replace('total', 'sumUp') + '// @ts-ignore\nconst k = "sk-proj-a8Kd93LmQz71xYwPq0RtUvXyZ";\ntry { x(); } catch {}\n');
  hook('PostToolUse', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'app/checkout/money.ts') } });
  w('supabase/migrations/1.sql', 'create table orders (id uuid primary key);\nalter table profiles disable row level security;\n');
  hook('PostToolUse', { tool_name: 'Write', tool_input: { file_path: path.join(dir, 'supabase/migrations/1.sql') } });
  const stop = hook('Stop', {});
  assert.match(stop.stdout, /not done/);
  for (const c of [['check'], ['prelaunch'], ['report'], ['credentials'], ['context'], ['proof'], ['help'], ['deployment'], ['pre-commit']]) keep(run(['.123456/guard.mjs', ...c]));
  const all = outs.join('\n');
  assert.match(all, /duplicates lib\/price\.ts/);
  assert.match(all, /Project health/);
  assert.match(all, /Pre-launch/);
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, all);
  const bad = all.split('\n').filter((l) => VI.test(l));
  assert.deepEqual(bad, []);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8').split('123456:start')[1], VI);
});

test('ngôn ngữ: GUARD_LANG thắng cấu hình; bản cài cũ chưa có "language" vẫn tiếng Việt', () => {
  const { dir } = project();
  fs.mkdirSync(path.join(dir, '.123456')); fs.writeFileSync(path.join(dir, '.123456/config.json'), '{"enabled": true}');
  const run = (env) => spawnSync('node', [GUARD, 'hook', 'claude', 'PreToolUse'], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env }, input: JSON.stringify({ cwd: dir, tool_name: 'Bash', tool_input: { command: 'rm -rf ~' } }) });
  const env = { ...process.env }; delete env.GUARD_LANG;
  const r = spawnSync('node', [GUARD, 'hook', 'claude', 'PreToolUse'], { cwd: dir, encoding: 'utf8', env: { ...env, LANG: 'en_US.UTF-8' }, input: JSON.stringify({ cwd: dir, tool_name: 'Bash', tool_input: { command: 'rm -rf ~' } }) });
  assert.match(r.stderr, /chặn lệnh/);
  assert.match(run({ GUARD_LANG: 'en' }).stderr, /blocked this command/);
  fs.writeFileSync(path.join(dir, '.123456/config.json'), '{"language": "en"}');
  const r2 = spawnSync('node', [GUARD, 'hook', 'claude', 'PreToolUse'], { cwd: dir, encoding: 'utf8', env, input: JSON.stringify({ cwd: dir, tool_name: 'Bash', tool_input: { command: 'rm -rf ~' } }) });
  assert.match(r2.stderr, /blocked this command/);
});
