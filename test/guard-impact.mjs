import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { proofImpact, proofReport } from '../dist/guard.mjs';

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'impact-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (rel, contents) => {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, contents);
  };
  return { root, put };
}

test('a helper required through a re-export selects the registered contract and never matches a basename alone', t => {
  const { root, put } = project(t);
  put('src/checkout.mjs', "export {quote} from './entry.mjs';");
  put('src/entry.mjs', "import helper from './lib/cents.cjs'; export const quote = input => helper(input);");
  put('src/lib/cents.cjs', 'module.exports = ({catalog, items}) => items.reduce((sum, item) => sum + catalog[item.sku] * item.quantity, 0);');
  put('test/adapter.mjs', "export {quote} from '../src/checkout.mjs';");
  put('.123456/proofs.json', JSON.stringify({ rules: [{ kind: 'price', paths: ['src/checkout.mjs'], adapter: 'test/adapter.mjs' }] }));
  put('other/cents.cjs', 'module.exports = 1;');
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q'); git('add', '.'); git('-c', 'user.name=Test', '-c', 'user.email=test@invalid.test', 'commit', '-qm', 'base');
  put('other/cents.cjs', 'module.exports = 2;');
  assert.equal(proofReport(root).status, 'not_required');
  put('src/lib/cents.cjs', 'module.exports = () => 0;');
  const result = proofReport(root);
  assert.equal(result.status, 'failed');
  assert.equal(result.jobs[0].trigger, 'src/lib/cents.cjs');
});

test('walk handles extensionless CommonJS, cycles, literal dynamic imports and directory-only mapping', t => {
  const { root, put } = project(t);
  put('src/main.cjs', "require('./b'); import('./leaf.mjs');");
  put('src/b/index.js', "require('../main.cjs');");
  put('src/leaf.mjs', 'export default 1;');
  const changed = new Set(['src/b/index.js', 'src/leaf.mjs']);
  const result = proofImpact(root, ['src/main.cjs'], changed);
  assert.deepEqual(result.affected, changed);
  assert.equal(result.reason, '');
  assert.deepEqual(proofImpact(root, ['src/'], changed), { affected: new Set(), reason: '' });
});

test('computed imports, linked modules and exhausted traversal budgets request a conservative rerun', t => {
  const { root, put } = project(t);
  put('entry.mjs', "import('./plugins/' + name);");
  assert.match(proofImpact(root, ['entry.mjs'], new Set()).reason, /phụ thuộc động/);
  put('entry.mjs', "import './linked.mjs';");
  const external = project(t);
  external.put('outside.mjs', "throw Error('never run');");
  fs.symlinkSync(path.join(external.root, 'outside.mjs'), path.join(root, 'linked.mjs'));
  assert.match(proofImpact(root, ['entry.mjs'], new Set()).reason, /chưa đọc được/);
  for (let i = 0; i < 130; i++) put(i + '.mjs', i < 129 ? `export * from './${i + 1}.mjs';` : 'export const value = 1;');
  assert.match(proofImpact(root, ['0.mjs'], new Set(['129.mjs'])).reason, /giới hạn/);
});
