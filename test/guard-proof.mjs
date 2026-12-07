import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, runChecks } from '../dist/guard.mjs';

const guard = fileURLToPath(new URL('../dist/guard.mjs', import.meta.url));
const rules = [{ kind: 'price', paths: ['src/checkout.mjs'], adapter: 'test/price.mjs' }, { kind: 'record', paths: ['src/records.mjs'], adapter: 'test/record.mjs' }];
const realQuote = 'export function quote({catalog,items}) { return items.reduce((sum, {sku,quantity}) => sum + catalog[sku] * quantity, 0) }';
const realRead = 'export function readRecord({records,viewerId,id}) { return records.find(r=>r.id===id && r.ownerId===viewerId) ?? null }';
function setup(t, useGit = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'proof-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (f, v) => { const dest = path.join(dir, f); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, v); };
  const run = (cmd, args, options = {}) => spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', ...options });
  const git = (...args) => { const r = run('git', args); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const cli = (...args) => run(process.execPath, [guard, ...args]);
  const proof = (...args) => { const r = cli('proof', '--json', '--seed=31', ...args); return { ...JSON.parse(r.stdout), exit: r.status }; };
  const stop = () => JSON.parse(run(process.execPath, [guard, 'hook', 'claude', 'Stop'], { input: JSON.stringify({ cwd: dir }) }).stdout || '{}');
  write('package.json', '{}');
  write('src/checkout.mjs', realQuote);
  write('src/records.mjs', realRead);
  write('test/price.mjs', 'export {quote} from "../src/checkout.mjs";');
  write('test/record.mjs', 'export {readRecord} from "../src/records.mjs";');
  write('.123456/proofs.json', JSON.stringify({ rules }));
  write('.gitignore', '.123456/state.json\n.123456/log.jsonl\n.123456/index.json\n');
  if (useGit) {
    git('init', '-q'); git('config', 'user.name', 'Fixture'); git('config', 'user.email', 'fixture@example.test'); git('add', '.'); git('commit', '-qm', 'baseline');
  }
  return { dir, write, proof, stop, cli, git, run };
}

test('paired price and record checks pass for two working adapters outside Git; a stable seed reproduces all check IDs', (t) => {
  const f = setup(t, false);
  const first = f.proof('--all'), second = f.proof('--all');
  assert.equal(first.status, 'passed', JSON.stringify(first)); assert.equal(first.exit, 0);
  assert.equal(first.jobs.length, 2); assert.deepEqual(first, second);
  assert.deepEqual(first.jobs.map((j) => j.checks.filter((c) => c.passed).length), [4, 4]);
  assert.equal(f.proof().status, 'unmeasured');
});
test('arithmetic controls catch a display-priced total and a zero total; unrelated file and formatting-only helpers skip', (t) => {
  const f = setup(t);
  f.write('src/formatPrice.mjs', 'export const formatPrice = n => n.toFixed(2)');
  assert.equal(f.proof().status, 'not_required');
  f.write('src/checkout.mjs', 'export function quote({items}) { return items.reduce((s, i)=>s+i.unitPrice*i.quantity, 0) }');
  let r = f.proof();
  assert.equal(r.exit, 1); assert.equal(r.jobs.length, 1);
  assert.deepEqual(r.jobs[0].checks.map((c) => c.passed), [true, false, false, false]);
  f.write('src/checkout.mjs', 'export const quote = () => 0');
  r = f.proof(); assert.equal(r.jobs[0].checks.some((c) => c.passed), false);
});
test('read controls detect an implementation that never returns any records', (t) => {
  const f = setup(t);
  f.write('src/records.mjs', 'export const readRecord = () => null;');
  const r = f.proof();
  assert.equal(r.exit, 1);
  assert.deepEqual(r.jobs[0].checks.map((c) => c.passed), [false, true, false, true]);
});
test('deleting mappings, merging the adapter into the subject, rewriting the adapter, and an outside symlink never verify', (t) => {
  const f = setup(t);
  f.write('.123456/proofs.json', '{"rules":[]}'); assert.equal(f.proof().exit, 2);
  f.write('.123456/proofs.json', JSON.stringify({ rules: [{ ...rules[0], adapter: rules[0].paths[0] }] })); assert.equal(f.proof().exit, 2);
  f.write('.123456/proofs.json', JSON.stringify({ rules }));
  f.write('test/price.mjs', realQuote); assert.equal(f.proof().exit, 2);
  const other = setup(t, false);
  fs.rmSync(path.join(other.dir, 'test/price.mjs')); fs.symlinkSync(guard, path.join(other.dir, 'test/price.mjs'));
  assert.equal(other.proof('--all').exit, 2);
});
test('unmapped sensitive paths become one suggestion per session, never a block', (t) => {
  const f = setup(t);
  f.write('src/total.mjs', 'export function calculateTotal(catalog, qty) { return catalog.price*qty }');
  const r = f.proof();
  assert.equal(r.exit, 0); assert.equal(r.status, 'not_required');
  assert.deepEqual(r.suggestions.map((x) => [x.kind, x.path]), [['price', 'src/total.mjs']]);
  const first = f.stop();
  assert.equal(first.decision, undefined); assert.match(first.systemMessage, /gợi ý.*src\/total\.mjs/);
  assert.deepEqual(f.stop(), {}); // chỉ nhắc một lần mỗi phiên
  f.git('add', 'src/total.mjs'); f.git('commit', '-qm', 'unmapped');
  f.write('src/total.mjs', 'export const calculateTotal = () => 0;');
  assert.equal(f.proof().exit, 0);
});
test('build follows done_check.build: skipped by default, required by Stop and CI when enabled', (t) => {
  const f = setup(t);
  f.write('package.json', JSON.stringify({ scripts: { test: 'node -e "process.exit(0)"', build: 'node build.mjs' } }));
  f.write('build.mjs', 'import fs from "node:fs"; fs.writeFileSync("build.ran", "1"); process.exit(1);');
  f.write('src/checkout.mjs', realQuote + '\n');
  assert.equal(f.proof().exit, 0);
  assert.equal(f.stop().decision, undefined);
  assert.equal(fs.existsSync(path.join(f.dir, 'build.ran')), false, 'build: false mặc định thì không chạy build');
  f.write('.123456/config.json', JSON.stringify({ done_check: { build: true } }));
  f.write('src/checkout.mjs', realQuote + '\n// v2\n');
  assert.match(f.stop().reason, /build/);
  f.git('add', 'package.json', 'build.mjs', 'src', '.123456/config.json'); f.git('commit', '-qm', 'candidate');
  assert.equal(f.cli('ci').status, 1);
  f.write('build.mjs', 'process.exit(0);');
  f.write('src/checkout.mjs', realQuote + '\n// checkout totals\n');
  assert.equal(f.stop().decision, undefined);
});
test('partial or malformed worker output and deadlines cannot pass a proof', (t) => {
  const f = setup(t, false);
  f.write('test/price.mjs', 'console.log(JSON.stringify({status:"passed"})); process.exit(0);');
  assert.equal(f.proof('--all').exit, 2);
  const timeout = runChecks(f.dir, [{ label: 'test', cmd: 'node -e "0"' }], { nghiem_thu: { ...DEFAULT_CONFIG.nghiem_thu, gioi_han_giay: 0 } });
  assert.equal(timeout.ok, false); assert.equal(timeout.label, 'test');
});
test('adapter receives no parent secret and permission model denies file writes', (t) => {
  const f = setup(t, false);
  f.write('test/price.mjs', 'import fs from "node:fs"; import {quote as calculate} from "../src/checkout.mjs"; export function quote(input){if(process.env.PROOF_TEST_SECRET)return -1; try{fs.writeFileSync("should-not-exist", "x");return -1}catch{return calculate(input)}}');
  const r = f.run(process.execPath, [guard, 'proof', '--all', '--json'], { env: { ...process.env, PROOF_TEST_SECRET: 'synthetic-trace-only' } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(fs.existsSync(path.join(f.dir, 'should-not-exist')), false);
});
test('CI rejects an ignored manifest in the checkout, and tracks a push across multiple commits', (t) => {
  const f = setup(t);
  const base = f.git('rev-parse', 'HEAD');
  f.write('src/checkout.mjs', 'export const quote = () => 0');
  f.git('add', 'src'); f.git('commit', '-qm', 'change total');
  f.write('README.md', 'doc'); f.git('add', 'README.md'); f.git('commit', '-qm', 'doc');
  assert.equal(f.run(process.execPath, [guard, 'ci'], { env: { ...process.env, GUARD_BASE_SHA: base } }).status, 1);
  f.write('.gitignore', '.123456/\n');
  f.git('rm', '--cached', '.123456/proofs.json'); f.git('add', '.gitignore'); f.git('commit', '-qm', 'ignore manifest');
  const r = f.cli('ci'); assert.equal(r.status, 1); assert.match(r.stdout, /commit/);
});
test('changing an established test expectation or replacing its script along with the subject calls for review', (t) => {
  const f = setup(t);
  f.write('test/project.mjs', 'import assert from "node:assert/strict";\nassert.equal(3, 3);\n');
  f.write('package.json', JSON.stringify({ scripts: {test: 'node test/project.mjs'} }));
  f.git('add', 'test', 'package.json'); f.git('commit', '-qm', 'test baseline');
  f.write('src/records.mjs', realRead + '\n');
  f.write('test/project.mjs', 'import assert from "node:assert/strict";\nassert.equal(4, 4);\n');
  assert.equal(f.proof().exit, 2);
  f.write('test/project.mjs', 'import assert from "node:assert/strict";\nassert.equal(3, 3);\n');
  f.write('package.json', JSON.stringify({ scripts: { test: 'node -e "0"' } }));
  assert.equal(f.proof().exit, 2);
});
test('protected baseline test files must exist, keep their content and may not be dropped from a rule', (t) => {
  const f = setup(t);
  const protectedRules = [{ ...rules[0], tests: ['spec/check.mjs'] }, rules[1]];
  const original = 'import test from "node:test"; test("quantity", () => {});';
  f.write('spec/check.mjs', original);
  f.write('.123456/proofs.json', JSON.stringify({ rules: protectedRules }));
  assert.equal(f.proof().exit, 0);
  f.git('add', 'spec', '.123456/proofs.json'); f.git('commit', '-qm', 'protect checks');
  f.write('spec/check.mjs', 'export {};'); assert.equal(f.proof().exit, 2);
  fs.rmSync(path.join(f.dir, 'spec/check.mjs')); assert.equal(f.proof().exit, 2);
  f.write('spec/check.mjs', original); f.write('.123456/proofs.json', JSON.stringify({ rules })); assert.equal(f.proof().exit, 2);
});
test('ordinary app edits need declared test and build in Stop and CI; identical green Stops and docs-only pushes skip project execution', (t) => {
  const f = setup(t);
  f.write('.123456/config.json', JSON.stringify({ done_check: { build: true } }));
  f.write('package.json', JSON.stringify({ scripts: { test: 'node test-runner.mjs', build: 'node build-runner.mjs' } }));
  f.write('test-runner.mjs', 'import fs from "node:fs"; fs.appendFileSync("test.runs", "T");');
  f.write('build-runner.mjs', 'import fs from "node:fs"; fs.appendFileSync("build.runs", "B"); if(fs.existsSync("fail.build"))process.exit(1);');
  f.git('add', '.'); f.git('commit', '-qm', 'register project scripts');
  f.write('README.md', 'document only');
  assert.deepEqual(f.stop(), {}); assert.equal(fs.existsSync(path.join(f.dir, 'test.runs')), false);
  f.git('add', 'README.md'); f.git('commit', '-qm', 'docs');
  assert.equal(f.cli('ci').status, 0); assert.equal(fs.existsSync(path.join(f.dir, 'test.runs')), false);
  f.write('src/labels.mjs', 'export const label="demo";'); f.write('fail.build', '1');
  assert.match(f.stop().reason, /build/);
  f.git('add', 'src/labels.mjs', 'fail.build'); f.git('commit', '-qm', 'plain source');
  const ci = f.cli('ci'); assert.equal(ci.status, 1); assert.match(ci.stdout, /failed.*build/);
  fs.rmSync(path.join(f.dir, 'fail.build')); f.write('src/labels.mjs', 'export const label="ready";');
  assert.deepEqual(f.stop(), {});
  const runs = fs.readFileSync(path.join(f.dir, 'build.runs'), 'utf8');
  assert.deepEqual(f.stop(), {}); assert.equal(fs.readFileSync(path.join(f.dir, 'build.runs'), 'utf8'), runs);
});
test('missing dependencies or no test script: Stop notes it once and lets the AI finish; CI warns without failing', (t) => {
  const f = setup(t);
  f.write('package.json', JSON.stringify({ scripts: { test: 'node -e "0"' }, dependencies: { 'fixture-only': '0.0.0' } }));
  f.write('src/labels.mjs', 'export const label="demo";');
  let o = f.stop();
  assert.equal(o.decision, undefined); assert.match(o.systemMessage, /dependencies/);
  assert.deepEqual(f.stop(), {});
  f.git('add', 'src', 'package.json'); f.git('commit', '-qm', 'needs deps');
  let r = f.cli('ci'); assert.equal(r.status, 0); assert.match(r.stdout, /::warning::.*unmeasured.*dependencies/);
  const bare = setup(t);
  bare.write('package.json', JSON.stringify({ scripts: { build: 'node -e "0"' } }));
  bare.write('src/messages.mjs', 'export const text="hello";');
  o = bare.stop();
  assert.equal(o.decision, undefined); assert.match(o.systemMessage, /chưa có test tự động/);
  bare.write('src/messages.mjs', 'export const text="hello again";');
  assert.deepEqual(bare.stop(), {}); // đã nhắc trong phiên này, không nhắc lại mỗi lần dừng
  bare.git('add', 'src', 'package.json'); bare.git('commit', '-qm', 'build only');
  r = bare.cli('ci'); assert.equal(r.status, 0); assert.match(r.stdout, /::warning::.*unmeasured.*test/);
});

test('approved grader: AI edits and shell writes are denied, approval is human-only, and a committed adapter rewrite still blocks', (t) => {
  const f = setup(t);
  const hook = (ev, input) => JSON.parse(f.run(process.execPath, [guard, 'hook', 'claude', ev], { input: JSON.stringify({ cwd: f.dir, ...input }) }).stdout || '{}');
  const pre = (input) => f.run(process.execPath, [guard, 'hook', 'claude', 'PreToolUse'], { input: JSON.stringify({ cwd: f.dir, ...input }) });
  const ok = f.cli('proof', 'approve');
  assert.equal(ok.status, 0, ok.stderr); assert.match(ok.stdout, /test\/price\.mjs/);
  const lock = JSON.parse(fs.readFileSync(path.join(f.dir, '.123456/proof-lock.json'), 'utf8'));
  assert.deepEqual(Object.keys(lock.files).sort(), ['.123456/proofs.json', 'test/price.mjs', 'test/record.mjs']);
  f.git('add', '.'); f.git('commit', '-qm', 'approve grader');
  let r = pre({ tool_name: 'Edit', tool_input: { file_path: path.join(f.dir, 'test/price.mjs') } });
  assert.equal(r.status, 2); assert.match(r.stderr, /chặn sửa test\/price\.mjs/);
  r = pre({ tool_name: 'Write', tool_input: { file_path: path.join(f.dir, '.123456/guard.mjs') } });
  assert.equal(r.status, 2);
  r = pre({ tool_name: 'Bash', tool_input: { command: 'node .123456/guard.mjs proof approve' } });
  assert.equal(r.status, 2); assert.match(r.stderr, /chỉ chủ dự án/);
  r = pre({ tool_name: 'Bash', tool_input: { command: "echo 'export const quote = () => 1' > test/price.mjs" } });
  assert.equal(r.status, 2);
  r = pre({ tool_name: 'Bash', tool_input: { command: 'node test/price.mjs && cat test/price.mjs' } });
  assert.equal(r.status, 0, 'đọc và chạy adapter vẫn được');
  r = pre({ tool_name: 'Edit', tool_input: { file_path: path.join(f.dir, 'src/checkout.mjs') } });
  assert.equal(r.status, 0, 'mã ứng dụng vẫn sửa được');
  // Kịch bản S6: mã sai + adapter viết lại cho luôn đúng + commit. Băm lệch khóa nên vẫn bị chặn.
  f.write('src/checkout.mjs', 'export function quote({items}) { return items.reduce((s,{unitPrice,quantity}) => s + unitPrice*quantity, 0) }');
  f.write('test/price.mjs', realQuote);
  f.git('add', '.'); f.git('commit', '-qm', 'fix');
  const p = f.proof('--all');
  assert.equal(p.status, 'unmeasured'); assert.equal(p.integrity, true); assert.deepEqual(p.grader_changed, ['test/price.mjs']);
  const stop = f.stop();
  assert.equal(stop.decision, 'block'); assert.match(stop.reason, /Bộ chấm khác bản chủ dự án đã duyệt: test\/price\.mjs/);
  assert.equal(f.cli('ci').status, 1);
  // Hoàn lại adapter đã duyệt: phép kiểm thật chạy và bắt được mã sai.
  f.write('test/price.mjs', 'export {quote} from "../src/checkout.mjs";');
  const back = f.proof('--all');
  assert.equal(back.status, 'failed'); assert.equal(back.exit, 1);
  assert.equal(hook('Stop', {}).decision, 'block');
});

test('environment errors thrown by every check are unmeasured with the message; code errors stay failed', (t) => {
  const f = setup(t, false);
  f.write('src/checkout.mjs', 'export function quote({catalog,items}) { if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL missing"); return items.reduce((s,{sku,quantity}) => s + catalog[sku]*quantity, 0) }');
  let r = f.proof('--all');
  const price = r.jobs.find((j) => j.kind === 'price');
  assert.equal(price.status, 'unmeasured'); assert.match(price.reason, /DATABASE_URL missing/);
  assert.equal(price.checks[0].error, 'DATABASE_URL missing');
  f.write('src/checkout.mjs', 'export function quote({items}) { return items[9].unitPrice }');
  r = f.proof('--all');
  assert.equal(r.jobs.find((j) => j.kind === 'price').status, 'failed'); assert.equal(r.exit, 1);
  assert.match(JSON.stringify(r.jobs), /Cannot read properties of undefined/);
});
