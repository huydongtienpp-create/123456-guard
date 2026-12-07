import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { saveSnap, scanWorkspaceCredentials } from '../dist/guard.mjs';

const cli = path.resolve('dist/guard.mjs');
const sample = 'sk_' + 'live_' + 'SyntheticFixtureOnly'.repeat(2);
function temp(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'credential-check-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  return root;
}
function write(root, file, content) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), content);
}
function run(root, ...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
}
test('install checks existing ignored credentials locally; the dedicated command returns only metadata', (t) => {
  const root = temp(t);
  write(root, 'package.json', '{}');
  write(root, '.gitignore', '.env*\n');
  write(root, '.env.production', 'MODE=live\nPAYMENT=' + sample);
  write(root, 'code.ts', 'const k = process.env.PAYMENT;\n');
  const r = run(root, 'install', '--tools=no-hooks');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('.env.production:2'));
  assert.ok(!r.stdout.includes(sample));
  const check = run(root, 'credentials', '--json');
  assert.equal(check.status, 1);
  const report = JSON.parse(check.stdout);
  assert.deepEqual(report.findings, [{ file: '.env.production', line: 2, kind: 'khóa bí mật Stripe', scope: 'unknown' }]);
  assert.ok(!check.stdout.includes(sample));
  assert.ok(!fs.existsSync(path.join(root, '.123456/log.jsonl')));
});
test('public keys and references do not match; dependencies and symlinks are out of scope', (t) => {
  const root = temp(t), elsewhere = temp(t);
  const jwt = (role) => 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.example';
  write(root, '.env.example', ['AWS_ACCESS_KEY_ID=' + 'AKIA' + 'Q'.repeat(16), 'APP_KEY=' + jwt('anon'), 'STRIPE_SECRET_KEY=${STRIPE_SECRET_KEY}', 'PUBLISHABLE_KEY=pk_live_' + 'X'.repeat(20)].join('\n'));
  write(root, 'node_modules/demo/config.ts', sample);
  write(elsewhere, 'private.ts', sample);
  fs.symlinkSync(path.join(elsewhere, 'private.ts'), path.join(root, 'linked.ts'));
  fs.symlinkSync(elsewhere, path.join(root, 'linked-dir'), 'dir');
  const report = scanWorkspaceCredentials(root);
  assert.deepEqual(report.findings, []);
  assert.equal(report.scanned_files, 1);
  assert.equal(report.skipped_links, 2);
  write(root, 'server/config.json', JSON.stringify({ key: jwt('service_role') }));
  assert.equal(scanWorkspaceCredentials(root).findings[0].kind, 'JWT Supabase service_role');
});
test('project/CI Railway tokens assigned literally are flagged, references and placeholders are ignored', (t) => {
  const root = temp(t);
  write(root, '.env.example', 'RAILWAY_TOKEN=your-railway-token-goes-here');
  write(root, 'deploy.yaml', 'RAILWAY_API_TOKEN: ${{ secrets.RAILWAY_API_TOKEN }}');
  write(root, '.env.production', 'RAILWAY_API_TOKEN=' + 'b519c411' + '-0000-4000-8000-000000000000');
  const r = scanWorkspaceCredentials(root);
  assert.deepEqual(r.findings, [{ file: '.env.production', line: 1, kind: 'token Railway', scope: 'unknown' }]);
});
test('in a Git repo, an ignored local .env is informational while a tracked or soon-tracked key needs action', (t) => {
  const root = temp(t);
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: root }).status, 0);
  git('init', '-q');
  write(root, '.gitignore', '.env\n');
  write(root, '.env', 'STRIPE_SECRET_KEY=' + sample);
  let r = run(root, 'credentials', '--json');
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(JSON.parse(r.stdout).findings, [{ file: '.env', line: 1, kind: 'khóa bí mật Stripe', scope: 'local' }]);
  const text = run(root, 'credentials').stdout;
  assert.match(text, /Chỉ có trên máy bạn/); assert.doesNotMatch(text, /Cần xử lý ngay/);
  write(root, 'src/pay.ts', 'const key = "' + sample + '";\n');
  r = run(root, 'credentials', '--json');
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).findings.map((f) => [f.file, f.scope]).sort(), [['.env', 'local'], ['src/pay.ts', 'git']]);
  assert.match(run(root, 'credentials').stdout, /Cần xử lý ngay[\s\S]*src\/pay\.ts:1/);
  assert.ok(!r.stdout.includes(sample));
});
test('old credential-bearing snapshots are flagged; new snapshots do not copy recognizable credentials', (t) => {
  const root = temp(t);
  saveSnap(root, '.env', 'UNRECOGNIZED=value');
  saveSnap(root, 'code.ts', 'export const key = "' + sample + '"');
  assert.ok(!fs.existsSync(path.join(root, '.123456/snap')));
  saveSnap(root, 'ordinary.ts', 'export const ok = true');
  assert.equal(fs.readdirSync(path.join(root, '.123456/snap')).length, 1);
  write(root, '.123456/snap/old.txt', sample);
  assert.equal(scanWorkspaceCredentials(root).findings[0].file, '.123456/snap/old.txt');
});
test('oversize candidates make the scan partial; recognized credentials in a file name are masked', (t) => {
  const root = temp(t);
  write(root, 'large.ts', ' '.repeat(512 * 1024 + 1));
  const r = run(root, 'credentials', '--json');
  assert.equal(r.status, 2);
  assert.equal(JSON.parse(r.stdout).partial, true);
  write(root, sample + '.ts', sample);
  const report = scanWorkspaceCredentials(root);
  assert.ok(!JSON.stringify(report).includes(sample));
  assert.equal(report.findings[0].file, '[đã ẩn tên tệp]');
});
