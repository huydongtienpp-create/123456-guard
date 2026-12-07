import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { writeWorkflow } from '../dist/guard.mjs';

test('workflow dùng đúng SHA của sự kiện và dừng khi thiếu lịch sử Git', { skip: process.platform === 'win32' }, (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-workflow-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workflow = fs.readFileSync(path.join(root, writeWorkflow(root)), 'utf8');
  assert.match(workflow, /permissions:\n  contents: read/);
  assert.match(workflow, /persist-credentials: false/);
  assert.doesNotMatch(workflow, /pull_request_target|secrets\./);
  const baseScript = workflow.split('        run: |\n')[1].split('\n      - ')[0];
  const run = (cmd, args, extra = {}) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', ...extra });
  const git = (...args) => {
    const result = run('git', args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q');
  const commits = [];
  for (const value of ['initial', 'first change', 'second change']) {
    fs.writeFileSync(path.join(root, 'sample'), value);
    git('add', 'sample');
    if (value === 'first change') {
      fs.writeFileSync(path.join(root, 'checkout.mjs'), 'export function calculateTotal(unitPrice, quantity) { return unitPrice * quantity; }\n');
      git('add', 'checkout.mjs');
    }
    git('-c', 'user.name=Guard', '-c', 'user.email=guard@example.invalid', 'commit', '-qm', value);
    commits.push(git('rev-parse', 'HEAD'));
  }
  const envFile = path.join(root, 'job-env');
  function select(event, push = '', pr = '') {
    fs.writeFileSync(envFile, '');
    const result = run('bash', ['-c', baseScript], { env: {
      ...process.env, GITHUB_EVENT_NAME: event, PUSH_BASE: push, PR_BASE: pr, GITHUB_ENV: envFile,
    } });
    return { exit: result.status, env: fs.readFileSync(envFile, 'utf8').trim() };
  }
  const chosen = (sha) => ({ exit: 0, env: 'GUARD_BASE_SHA=' + sha });
  assert.deepEqual(select('push', commits[0]), chosen(commits[0])); // push chứa hai commit
  assert.deepEqual(select('pull_request', '', commits[1]), chosen(commits[1]));
  const emptyTree = git('hash-object', '-t', 'tree', '/dev/null');
  assert.deepEqual(select('push', '0'.repeat(40)), chosen(emptyTree));
  assert.deepEqual(select('push', 'a'.repeat(40)), { exit: 1, env: '' });
  assert.deepEqual(select('pull_request'), { exit: 1, env: '' });
  const ci = (base) => run(process.execPath, ['.123456/guard.mjs', 'ci'], { env: { ...process.env, GUARD_BASE_SHA: base } });
  const push = ci(commits[0]);
  assert.equal(push.status, 0, push.stderr || push.stdout); // gợi ý khai báo proof không làm đỏ CI
  assert.match(push.stdout, /::notice file=checkout\.mjs::Gợi ý: khai báo phép kiểm price/);
  assert.equal(ci(commits[1]).status, 0); // thay đổi sau cùng chỉ có tệp văn bản
});
