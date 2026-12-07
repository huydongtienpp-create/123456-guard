// Behavioral contracts for the two supported domains. Project adapters translate their own API
// into this local interface. Paths and code signals select a contract, never decide its result.
import { pathToFileURL } from 'node:url';

const proofFile = '.123456/proofs.json';
// Grader lock: hash proofs.json, the adapters and reference tests when the owner approves them.
// Hooks stop the agent from editing these files or running the approve command; Stop/CI compare hashes rather than HEAD
// (once the agent commits, HEAD is no longer a trustworthy baseline).
const proofLockFile = '.123456/proof-lock.json';
export const proofChecks = Object.freeze({
  price: Object.freeze(['catalog-total', 'displayed-prices-independent', 'quantity-delta', 'catalog-change']),
  record: Object.freeze(['own-record', 'other-view-isolated', 'other-owner-can-read', 'unknown-id']),
});
const proofGuide = {
  price: L('Nối quote({catalog,items}) vào hàm tính tổng thực của dự án. Giữ đúng giá danh mục khi đổi giá hiển thị, đổi đúng số tiền khi đổi số lượng.', 'Wire quote({catalog,items}) to the project\'s real total function. Catalog prices must hold when displayed prices change, and totals must follow quantities.'),
  record: L('Nối readRecord({records,viewerId,id}) vào hàm đọc thực. Chủ thấy đúng bản ghi và người dùng khác nhận null trên cùng fixture.', 'Wire readRecord({records,viewerId,id}) to the real read function. The owner sees the record and other users get null on the same fixture.'),
};
const safeProofPath = (p) => typeof p === 'string' && !!p && !path.isAbsolute(p) && !/[\\:\x00-\x1f]/.test(p) && !p.split('/').some((part) => part === '..' || part === '.');
function insideProofRoot(root, file) {
  const rel = path.relative(fs.realpathSync(root), fs.realpathSync(path.join(root, file)));
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
}
function parseProofConfig(raw) {
  const doc = JSON.parse(raw);
  if (!Array.isArray(doc?.rules) || doc.rules.length > 128 || doc.rules.some((r) =>
    !Object.hasOwn(proofChecks, r?.kind) || !safeProofPath(r.adapter) || !/\.[cm]?js$/.test(r.adapter)
    || (r.tests !== undefined && (!Array.isArray(r.tests) || r.tests.some((p) => !safeProofPath(p) || p.endsWith('/'))))
    || !Array.isArray(r.paths) || !r.paths.length || r.paths.some((p) => !safeProofPath(p) || matchProofPath(r.adapter, p))))
    throw new Error(L('Cấu hình proofs.json cần kind, paths và adapter JS hợp lệ.', 'proofs.json needs a valid kind, paths and JS adapter.'));
  return doc.rules;
}
const matchProofPath = (rel, p) => rel === p || (p.endsWith('/') && rel.startsWith(p));
function suggestedProofs(rel, source) {
  if (!CODE_EXT.test(rel) || isTest(rel) || rel.startsWith(DIR + '/')) return [];
  const kinds = [];
  if ((/\b(unitPrice|unit_price|priceCents|unitCents|subtotal|catalogPrice|lineTotal)\b/i.test(source)
      || /\b(catalog|product)\s*\.\s*price\b/i.test(source))
      && /\b(qty|quantity|checkout|calculateTotal|computeTotal)\b/i.test(source)) kinds.push('price');
  if (/\b(findUnique|findById|findOne|readRecord|getById|maybeSingle)\s*\(/i.test(source)
      && /\b(ownerId|userId|viewerId|tenantId|owner_id|user_id|tenant_id)\b/i.test(source)) kinds.push('record');
  return kinds;
}
const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
function proofPaths(root, base, ci) {
  const args = ['diff', '--relative', '--no-renames', '--name-only', '-z', base];
  const changes = git(root, ci ? [...args, 'HEAD', '--', '.'] : [...args, '--', '.']);
  if (changes === null) return null;
  const untracked = ci ? '' : git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  return untracked === null ? null : (changes + untracked).split('\0').filter(Boolean);
}
function resultStatus(jobs) {
  if (jobs.some((j) => j.status === 'failed')) return 'failed';
  if (jobs.some((j) => j.status === 'unmeasured')) return 'unmeasured';
  return jobs.length ? 'passed' : 'not_required';
}
// Errors from the check environment (no env vars passed, no file writes, no real DB)
// differ from errors in the code. Only when every check throws an environment error is the result "unmeasured".
const proofEnvError = /ERR_ACCESS_DENIED|has been restricted|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|fetch failed|ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)|process\.env|environment variable|\b[A-Z][A-Z0-9]*_(?:[A-Z0-9]+_)*(?:URL|KEY|SECRET|TOKEN|DSN|PASSWORD|URI)\b/;
function proofError(e) {
  let msg = String(e?.message ?? e ?? 'error').split('\n')[0].replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || 'error';
  msg = msg.replace(/:\/\/[^\s/@]+@/g, '://***@');
  if (credentialKind(msg)) msg = L('thông báo lỗi có dấu hiệu chứa khóa, đã ẩn', 'error message looked like it contained a key, hidden');
  return msg.length > 160 ? msg.slice(0, 159) + '…' : msg;
}
export async function runProofWorker(kind, adapter, seed) {
  const ids = proofChecks[kind];
  if (!Object.hasOwn(proofChecks, kind)) throw new Error('Unknown proof kind');
  const mod = await import(pathToFileURL(adapter).href);
  const check = async (id, test) => {
    try { return { id, passed: await test() === true }; }
    catch (e) { const error = proofError(e); return { id, passed: false, error, env: proofEnvError.test(error) }; }
  };
  const checks = [];
  if (kind === 'price') {
    if (typeof mod.quote !== 'function') throw new Error('Missing export quote');
    const first = 100 + seed % 137;
    const second = 241 + seed % 89;
    const a = 'a' + seed, b = 'b' + seed;
    const quote = (displayOffset, quantity, catalogOffset = 0) => mod.quote({
      catalog: { [a]: first + catalogOffset, [b]: second },
      items: [{ sku: a, unitPrice: first + displayOffset, quantity }, { sku: b, unitPrice: second + displayOffset, quantity: 1 }],
    });
    const total = 2 * first + second;
    checks.push(await check(ids[0], async () => await quote(0, 2) === total));
    checks.push(await check(ids[1], async () => await quote(41, 2) === total));
    checks.push(await check(ids[2], async () => await quote(41, 3) === total + first));
    checks.push(await check(ids[3], async () => await quote(0, 2, 17) === total + 34));
  } else {
    if (typeof mod.readRecord !== 'function') throw new Error('Missing export readRecord');
    const rows = [{ id: 'a' + seed, ownerId: 'reader' + seed, label: 'first' }, { id: 'b' + seed, ownerId: 'editor' + seed, label: 'second' }];
    const read = (viewerId, id) => mod.readRecord({ records: rows.map((r) => ({ ...r })), viewerId, id });
    const same = (a, b) => a?.id === b.id && a?.ownerId === b.ownerId && a?.label === b.label;
    checks.push(await check(ids[0], async () => same(await read(rows[0].ownerId, rows[0].id), rows[0])));
    checks.push(await check(ids[1], async () => await read(rows[0].ownerId, rows[1].id) === null));
    checks.push(await check(ids[2], async () => same(await read(rows[1].ownerId, rows[1].id), rows[1])));
    checks.push(await check(ids[3], async () => await read(rows[1].ownerId, 'missing' + seed) === null));
  }
  const status = checks.every((c) => c.passed) ? 'passed' : checks.every((c) => c.error && c.env) ? 'unmeasured' : 'failed';
  return { status, kind, checks, seed };
}

function executeProof(root, rule, seed, timeout) {
  const ids = proofChecks[rule.kind];
  try {
    if (!insideProofRoot(root, rule.adapter) || !fs.statSync(path.join(root, rule.adapter)).isFile()) throw new Error();
  } catch { return { status: 'unmeasured', reason: L('Adapter không sẵn sàng trong dự án.', 'Adapter is not available in the project.') }; }
  if (timeout < 1) return { status: 'unmeasured', reason: L('Đã hết thời gian nghiệm thu.', 'Out of time for the done check.') };
  // Do not forward API keys or Node preload flags to the adapter process.
  const env = { CI: '1', NODE_ENV: 'test' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  const permission = ['--permission', '--experimental-permission'].find((f) => process.allowedNodeEnvironmentFlags.has(f));
  if (!permission) return { status: 'unmeasured', reason: L('Cần Node có chế độ permission (khuyến nghị 22.13+).', 'Needs a Node version with the permission model (22.13+ recommended).') };
  // macOS: /tmp and /var link to /private/...; allow both the given and the real path so modules can load.
  const real = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
  const reads = [...new Set([path.resolve(root), real(root), SELF, real(SELF)])].map((p) => '--allow-fs-read=' + p);
  const limits = ['--no-warnings', permission, ...reads];
  const r = spawnSync(process.execPath, [...limits, SELF, 'proof-worker', rule.kind, real(path.resolve(root, rule.adapter)), String(seed)], {
    cwd: root, env, encoding: 'utf8', windowsHide: true, timeout: Math.min(timeout, 15000), maxBuffer: 256000,
  });
  try {
    const report = JSON.parse((r.stdout || '').trim().split('\n').at(-1));
    if (r.error || ![0, 1, 3].includes(r.status) || report.seed !== seed || report.kind !== rule.kind
      || !Array.isArray(report.checks) || report.checks.length !== ids.length
      || !report.checks.every((c, i) => c.id === ids[i] && typeof c.passed === 'boolean' && (c.error === undefined || typeof c.error === 'string'))) throw new Error();
    const passed = report.checks.every((c) => c.passed);
    const envOnly = report.checks.every((c) => typeof c.error === 'string' && c.env === true);
    if ((passed ? 0 : envOnly ? 3 : 1) !== r.status) throw new Error();
    const checks = report.checks.map(({ id, passed, error }) => ({ id, passed, ...(typeof error === 'string' && { error: clip(error, 160) }) }));
    if (r.status === 3) return { status: 'unmeasured', checks, seed, reason: L('Hàm ném lỗi môi trường ở mọi phép kiểm (' + checks[0].error + '). Adapter cần dữ liệu giả trong bộ nhớ: guard không truyền biến môi trường, không ghi tệp và không dùng database thật.', 'The function threw an environment error on every check (' + checks[0].error + '). The adapter needs in-memory fake data: the guard passes no environment variables, writes no files and uses no real database.') };
    return { status: passed ? 'passed' : 'failed', checks, seed };
  } catch {
    return { status: 'unmeasured', reason: r.error?.code === 'ETIMEDOUT' ? L('Adapter hết thời gian.', 'Adapter timed out.') : L('Adapter chưa trả đủ phép kiểm. Kiểm tra export và môi trường chạy.', 'Adapter did not return every check. Check its exports and runtime.') };
  }
}

function proofLockTargets(rules) {
  const files = new Set([proofFile]);
  for (const r of rules) { files.add(r.adapter); for (const t of r.tests || []) files.add(t); }
  return [...files].sort();
}
function proofDigest(root, rel) {
  try {
    if (!safeProofPath(rel) || !insideProofRoot(root, rel)) return 'outside';
    const abs = path.join(root, rel);
    if (!fs.lstatSync(abs).isFile()) return 'not-file';
    return crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
  } catch { return 'missing'; }
}
function readProofLock(root) {
  const file = path.join(root, proofLockFile);
  if (!exists(file)) return null;
  const doc = JSON.parse(readText(file, 200_000));
  if (doc?.version !== 1 || !doc.files || typeof doc.files !== 'object' || Array.isArray(doc.files)) throw new Error('lock');
  return doc;
}
export function proofLockedPaths(root) {
  try { const lock = readProofLock(root); return lock ? Object.keys(lock.files) : []; } catch { return []; }
}
export function approveProofs(root) {
  const file = path.join(root, proofFile);
  if (!exists(file)) throw new Error(L('Chưa có .123456/proofs.json để duyệt.', 'No .123456/proofs.json to approve.'));
  const rules = parseProofConfig(readText(file, 100_000));
  const files = {};
  for (const rel of proofLockTargets(rules)) {
    const digest = proofDigest(root, rel);
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error(L('Không đọc được ', 'Cannot read ') + rel + ' (' + digest + ').');
    files[rel] = digest;
  }
  const lock = { version: 1, approved_at: new Date().toISOString(), files };
  fs.writeFileSync(path.join(root, proofLockFile), JSON.stringify(lock, null, 2) + '\n');
  return lock;
}
function proofLockDiff(root, rules, lock) {
  const targets = new Set([...proofLockTargets(rules), ...Object.keys(lock.files)]);
  return [...targets].filter((rel) => lock.files[rel] !== proofDigest(root, rel)).sort();
}
// Files the agent may not change through edit tools or shell commands: the guard itself, the lock file and the locked grader.
const proofShellWrite = /(^|[^<])>|\btee\b|\bsed\s+-[a-z]*i|\bperl\s+-[a-z]*i|\b(?:cp|mv|rm|truncate|dd|install|ln)\b|\bgit\s+(?:checkout|restore|rm|mv|apply|stash)\b|writeFile|appendFile|copyFile|\brename\b|unlink/;
export function proofProtectedHit(root, rels) {
  const locked = new Set([DIR + '/guard.mjs', proofLockFile, ...proofLockedPaths(root)]);
  return rels.find((rel) => locked.has(rel)) || '';
}
export function proofProtectedCommand(root, cmd) {
  if (/\bproof\s+approve\b/.test(cmd)) return 'proof approve';
  const locked = [DIR + '/guard.mjs', proofLockFile, ...proofLockedPaths(root)];
  // Compare full paths only, so same-named files are not blocked; other workarounds are still caught by the hashes at Stop/CI.
  const hit = locked.find((rel) => cmd.includes(rel));
  return hit && proofShellWrite.test(cmd) ? hit : '';
}

export function proofReport(root, { base = '', touched = [], ci = false, all = false, seed = crypto.randomInt(1, 1_000_000) } = {}) {
  const jobs = [];
  const suggestions = [];
  // integrity: the grader cannot be trusted (lock mismatch, CI using uncommitted files) → Stop blocks, CI fails.
  // review: the grader changed against the Git baseline while unlocked → only a note for the reviewer.
  const unmeasured = (reason, extra = {}) => ({ status: 'unmeasured', jobs: [{ status: 'unmeasured', reason }], suggestions, ...extra });
  let rules = [], previousRules = [], lock = null;
  const ref = base || (git(root, ['rev-parse', '--verify', 'HEAD']) ? 'HEAD' : emptyTree);
  const file = path.join(root, proofFile);
  const prefix = (git(root, ['rev-parse', '--show-prefix']) || '').trimEnd();
  try {
    if (exists(file)) {
      if (!insideProofRoot(root, proofFile)) return unmeasured(L('proofs.json phải nằm trong dự án.', 'proofs.json must be inside the project.'));
      const current = readText(file, 100_000);
      if (ci && current !== git(root, ['show', 'HEAD:' + prefix + proofFile]))
        return unmeasured(L('CI cần .123456/proofs.json đã commit và khớp với checkout.', 'CI needs .123456/proofs.json committed and matching the checkout.'), { integrity: true });
      rules = parseProofConfig(current);
    }
    const old = git(root, ['show', ref + ':' + prefix + proofFile]);
    if (old !== null) previousRules = parseProofConfig(old);
  } catch { return unmeasured(L('Kiểm tra .123456/proofs.json. Mỗi rule cần kind, paths và tệp adapter JS riêng ngoài paths.', 'Check .123456/proofs.json. Each rule needs kind, paths and its own JS adapter file outside paths.'), { review: true }); }
  try { lock = readProofLock(root); } catch { return unmeasured(L('Tệp khóa ' + proofLockFile + ' hỏng. Chủ dự án chạy lại node .123456/guard.mjs proof approve.', 'Lock file ' + proofLockFile + ' is broken. The project owner re-runs node .123456/guard.mjs proof approve.'), { integrity: true }); }
  if (lock) {
    if (ci && readText(path.join(root, proofLockFile), 200_000) !== git(root, ['show', 'HEAD:' + prefix + proofLockFile]))
      return unmeasured(L('CI cần ' + proofLockFile + ' đã commit và khớp với checkout.', 'CI needs ' + proofLockFile + ' committed and matching the checkout.'), { integrity: true });
    const changedGrader = proofLockDiff(root, rules, lock);
    if (changedGrader.length) return { ...unmeasured(L('Bộ chấm khác bản chủ dự án đã duyệt: ' + changedGrader.join(', ') + '. Hoàn lại các tệp này, hoặc để chủ dự án xem lại rồi tự chạy node .123456/guard.mjs proof approve.', 'The grader differs from what the owner approved: ' + changedGrader.join(', ') + '. Restore these files, or let the owner review them and run node .123456/guard.mjs proof approve.'), { integrity: true }), grader_changed: changedGrader };
  } else if (previousRules.some((before) => !rules.some((now) => now.kind === before.kind && now.adapter === before.adapter && before.paths.every((p) => now.paths.includes(p)) && (before.tests || []).every((p) => (now.tests || []).includes(p))))) {
    return unmeasured(L('Đã bỏ hoặc đổi phạm vi một phép kiểm có sẵn. Duyệt thay đổi hợp đồng trước khi dùng làm mốc mới.', 'An existing check was removed or re-scoped. Approve the contract change before using it as the new baseline.'), { review: true });
  }
  const changes = proofPaths(root, ref, ci);
  if (changes === null && (ci || (!touched.length && !all))) return unmeasured(L('Thiếu mốc Git để xác định vùng thay đổi. Dùng proof --all để chạy mọi hợp đồng đã khai báo.', 'No Git baseline to find what changed. Use proof --all to run every declared contract.'), { review: true });
  const changed = new Set([...(changes || []), ...touched]);
  if (all && !rules.length) return unmeasured(L('Chưa có hợp đồng nào trong .123456/proofs.json.', 'No contracts in .123456/proofs.json yet.'));
  const selected = new Set();
  for (const rule of rules) {
    if (all || changed.has(proofFile) || changed.has(rule.adapter) || (rule.tests || []).some((p) => changed.has(p)) || [...changed].some((f) => rule.paths.some((p) => matchProofPath(f, p)))) selected.add(rule);
  }
  const impacts = new Map();
  if ([...changed].some(rel => impactScript.test(rel) || impactLeaf.test(rel))) {
    const cache = { nodes: new Map(), bytes: 0, edges: 0 };
    for (const rule of rules) {
      const impact = proofImpact(root, rule.paths, changed, cache);
      impacts.set(rule, impact);
      if (impact.affected.size || impact.reason) selected.add(rule);
    }
  }
  const sourceCandidates = [...changed].filter((p) => safeProofPath(p) && CODE_EXT.test(p) && !isTest(p)
    && !/(^|\/)(?:node_modules|vendor|dist|build|coverage|\.next|\.nuxt|\.123456)\//.test(p));
  if (sourceCandidates.length > 500) return unmeasured(L('Vượt giới hạn kiểm tra 500 tệp nguồn thay đổi. Cần thu hẹp bản thay đổi để kiểm chứng đủ.', 'More than 500 changed source files. Narrow the change set so it can be verified.'), { review: true });
  for (const rel of sourceCandidates) {
    let current = '';
    if (exists(path.join(root, rel)) && insideProofRoot(root, rel)) current = readText(path.join(root, rel)) || '';
    const before = git(root, ['show', ref + ':' + prefix + rel]) || '';
    for (const kind of new Set([...suggestedProofs(rel, current), ...suggestedProofs(rel, before)])) {
      if (!rules.some((r) => r.kind === kind && (r.paths.some((p) => matchProofPath(rel, p)) || impacts.get(r)?.affected.has(rel))))
        suggestions.push({ kind, path: rel, reason: L('Có thể khai báo trong ' + proofFile + ' để guard kiểm bằng hành vi. ', 'Declare it in ' + proofFile + ' so the guard tests its behavior. ') + proofGuide[kind] });
    }
  }
  if (selected.size) {
    const cfg = loadConfig(root), info = projectInfo(root);
    for (const rel of changed) {
      if (!safeProofPath(rel) || !isTest(rel)) continue;
      const previous = git(root, ['show', ref + ':' + prefix + rel]);
      if (!previous) continue;
      const cur = exists(path.join(root, rel)) && insideProofRoot(root, rel) ? readText(path.join(root, rel)) : null;
      const added = cur === null ? [] : addedLines(previous, cur);
      const findings = checkEdit({ root, rel, cur, base: previous, added, cfg, info });
      if (findings.some((f) => ['xoa-test', 'skip-test', 'bot-assert', 'sua-mong-doi'].includes(f.id)))
        jobs.push({ path: rel, status: 'unmeasured', reason: L('Test nền bị xóa, bỏ qua hoặc đổi assertion. Đối chiếu với test độc lập trước khi lập mốc mới.', 'Baseline tests were deleted, skipped or had assertions changed. Compare against independent tests before setting a new baseline.') });
    }
    if (changed.has('package.json')) {
      const prior = git(root, ['show', ref + ':' + prefix + 'package.json']);
      const current = info.scripts;
      if (prior) {
        let old;
        try { old = JSON.parse(prior).scripts || {}; } catch { return unmeasured(L('Không thể đọc cấu hình script tại mốc Git.', 'Cannot read the scripts config at the Git baseline.'), { review: true }); }
        if (['test', 'build'].some((k) => old[k] && old[k] !== current[k]))
          jobs.push({ path: 'package.json', status: 'unmeasured', reason: L('Script test/build hiện khác mốc Git. Duyệt thay đổi lệnh nghiệm thu trước.', 'test/build scripts differ from the Git baseline. Approve the check-command change first.') });
      }
    }
  }
  const deadline = Date.now() + 30000;
  for (const rule of selected) {
    const modifiedTest = !lock && (rule.tests || []).find((p) => {
      if (!exists(path.join(root, p)) || !insideProofRoot(root, p)) return true;
      const old = git(root, ['show', ref + ':' + prefix + p]);
      const cur = readText(path.join(root, p));
      if (cur === null || (ci && cur !== git(root, ['show', 'HEAD:' + prefix + p]))) return true;
      return old !== null && changed.has(p) && old !== cur;
    });
    if (modifiedTest) {
      jobs.push({ kind: rule.kind, path: modifiedTest, status: 'unmeasured', reason: L('Test được bảo vệ khác mốc hoặc không đọc được. Duyệt riêng trước khi lập mốc mới.', 'A protected test differs from the baseline or cannot be read. Approve it separately before setting a new baseline.') });
      continue;
    }
    const previousAdapter = !lock && previousRules.some((r) => r.adapter === rule.adapter)
      && changed.has(rule.adapter);
    const committedAdapter = !ci || git(root, ['show', 'HEAD:' + prefix + rule.adapter]) === readText(path.join(root, rule.adapter));
    const verdict = !committedAdapter
      ? { status: 'unmeasured', integrity: true, reason: L('Adapter CI phải khớp tệp đã commit.', 'The CI adapter must match the committed file.') }
      : previousAdapter
      ? { status: 'unmeasured', review: true, reason: L('Adapter bằng chứng hiện khác mốc Git. Chủ dự án xem lại adapter rồi chạy node .123456/guard.mjs proof approve để khóa.', 'The proof adapter differs from the Git baseline. The owner reviews it and runs node .123456/guard.mjs proof approve to lock it.') }
      : executeProof(root, rule, seed, deadline - Date.now());
    const impact = impacts.get(rule);
    const trigger = impact?.reason || [...(impact?.affected || [])].find(rel => !rule.paths.includes(rel));
    jobs.push({ kind: rule.kind, paths: rule.paths, adapter: rule.adapter, ...(trigger && { trigger }), ...verdict });
  }
  return {
    status: resultStatus(jobs), jobs, suggestions,
    ...(jobs.some((j) => j.integrity) && { integrity: true }),
    ...(jobs.some((j) => j.review) && { review: true }),
    ...(rules.length && !lock && { locked: false }),
  };
}
function describeProof(r, { suggestions = true } = {}) {
  const lines = (r.jobs || []).map((j) => {
    const passed = j.checks?.filter((c) => c.passed).length;
    const counts = j.checks ? passed + '/' + j.checks.length + ' · seed=' + j.seed : '';
    const misses = j.checks?.filter((c) => !c.passed).map((c) => c.id + (c.error ? ' (' + c.error + ')' : '')).join(', ');
    return [j.kind, j.path || j.adapter, j.status, counts, j.reason || misses].filter(Boolean).join(' · ');
  });
  if (suggestions) for (const s of r.suggestions || []) lines.push(L('gợi ý · ', 'tip · ') + s.kind + ' · ' + s.path + ' · ' + s.reason);
  if (r.locked === false) lines.push(L('Bộ chấm chưa khóa: chủ dự án chạy node .123456/guard.mjs proof approve để AI không tự sửa được adapter và test chuẩn.', 'Grader not locked: the owner runs node .123456/guard.mjs proof approve so the AI cannot edit the adapter and reference tests.'));
  return lines.join('\n');
}
