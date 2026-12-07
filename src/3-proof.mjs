// Behavioral contracts for the two supported domains. Project adapters translate their own API
// into this local interface. Paths and code signals select a contract, never decide its result.
import { pathToFileURL } from 'node:url';

const proofFile = '.123456/proofs.json';
// Khóa bộ chấm: băm proofs.json, adapter và test chuẩn tại lúc chủ dự án duyệt.
// Hook chặn AI sửa các tệp này và chặn AI tự chạy lệnh duyệt; Stop/CI so băm thay vì so với HEAD
// (AI commit xong thì HEAD không còn là mốc đáng tin).
const proofLockFile = '.123456/proof-lock.json';
export const proofChecks = Object.freeze({
  price: Object.freeze(['catalog-total', 'displayed-prices-independent', 'quantity-delta', 'catalog-change']),
  record: Object.freeze(['own-record', 'other-view-isolated', 'other-owner-can-read', 'unknown-id']),
});
const proofGuide = {
  price: 'Nối quote({catalog,items}) vào hàm tính tổng thực của dự án. Giữ đúng giá danh mục khi đổi giá hiển thị, đổi đúng số tiền khi đổi số lượng.',
  record: 'Nối readRecord({records,viewerId,id}) vào hàm đọc thực. Chủ thấy đúng bản ghi và người dùng khác nhận null trên cùng fixture.',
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
    throw new Error('Cấu hình proofs.json cần kind, paths và adapter JS hợp lệ.');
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
// Lỗi do môi trường chạy kiểm (guard không truyền biến môi trường, không cho ghi tệp, không có DB thật)
// khác với lỗi do mã sai. Chỉ khi mọi phép kiểm đều ném lỗi môi trường mới coi là chưa đo được.
const proofEnvError = /ERR_ACCESS_DENIED|has been restricted|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|ETIMEDOUT|fetch failed|ERR_MODULE_NOT_FOUND|Cannot find (?:module|package)|process\.env|environment variable|\b[A-Z][A-Z0-9]*_(?:[A-Z0-9]+_)*(?:URL|KEY|SECRET|TOKEN|DSN|PASSWORD|URI)\b/;
function proofError(e) {
  let msg = String(e?.message ?? e ?? 'error').split('\n')[0].replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || 'error';
  msg = msg.replace(/:\/\/[^\s/@]+@/g, '://***@');
  if (credentialKind(msg)) msg = 'thông báo lỗi có dấu hiệu chứa khóa, đã ẩn';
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
  } catch { return { status: 'unmeasured', reason: 'Adapter không sẵn sàng trong dự án.' }; }
  if (timeout < 1) return { status: 'unmeasured', reason: 'Đã hết thời gian nghiệm thu.' };
  // Do not forward API keys or Node preload flags to the adapter process.
  const env = { CI: '1', NODE_ENV: 'test' };
  if (process.platform === 'win32' && process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  const permission = ['--permission', '--experimental-permission'].find((f) => process.allowedNodeEnvironmentFlags.has(f));
  if (!permission) return { status: 'unmeasured', reason: 'Cần Node có chế độ permission (khuyến nghị 22.13+).' };
  // macOS: /tmp, /var là liên kết tới /private/...; cho đọc cả đường dẫn gốc lẫn đường dẫn thật để module tải được.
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
    if (r.status === 3) return { status: 'unmeasured', checks, seed, reason: 'Hàm ném lỗi môi trường ở mọi phép kiểm (' + checks[0].error + '). Adapter cần dữ liệu giả trong bộ nhớ: guard không truyền biến môi trường, không ghi tệp và không dùng database thật.' };
    return { status: passed ? 'passed' : 'failed', checks, seed };
  } catch {
    return { status: 'unmeasured', reason: r.error?.code === 'ETIMEDOUT' ? 'Adapter hết thời gian.' : 'Adapter chưa trả đủ phép kiểm. Kiểm tra export và môi trường chạy.' };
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
  if (!exists(file)) throw new Error('Chưa có .123456/proofs.json để duyệt.');
  const rules = parseProofConfig(readText(file, 100_000));
  const files = {};
  for (const rel of proofLockTargets(rules)) {
    const digest = proofDigest(root, rel);
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('Không đọc được ' + rel + ' (' + digest + ').');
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
// Tệp AI không được sửa bằng công cụ sửa tệp hay lệnh shell: chính guard, tệp khóa và bộ chấm đã khóa.
const proofShellWrite = /(^|[^<])>|\btee\b|\bsed\s+-[a-z]*i|\bperl\s+-[a-z]*i|\b(?:cp|mv|rm|truncate|dd|install|ln)\b|\bgit\s+(?:checkout|restore|rm|mv|apply|stash)\b|writeFile|appendFile|copyFile|\brename\b|unlink/;
export function proofProtectedHit(root, rels) {
  const locked = new Set([DIR + '/guard.mjs', proofLockFile, ...proofLockedPaths(root)]);
  return rels.find((rel) => locked.has(rel)) || '';
}
export function proofProtectedCommand(root, cmd) {
  if (/\bproof\s+approve\b/.test(cmd)) return 'proof approve';
  const locked = [DIR + '/guard.mjs', proofLockFile, ...proofLockedPaths(root)];
  // Chỉ so đường dẫn đầy đủ để không chặn nhầm tệp trùng tên; lách bằng cách khác vẫn bị băm ở Stop/CI bắt.
  const hit = locked.find((rel) => cmd.includes(rel));
  return hit && proofShellWrite.test(cmd) ? hit : '';
}

export function proofReport(root, { base = '', touched = [], ci = false, all = false, seed = crypto.randomInt(1, 1_000_000) } = {}) {
  const jobs = [];
  const suggestions = [];
  // integrity: bộ chấm không đáng tin (khóa lệch, CI dùng tệp chưa commit) → Stop chặn, CI đỏ.
  // review: bộ chấm đổi so với mốc Git khi chưa khóa → chỉ nhắc người duyệt.
  const unmeasured = (reason, extra = {}) => ({ status: 'unmeasured', jobs: [{ status: 'unmeasured', reason }], suggestions, ...extra });
  let rules = [], previousRules = [], lock = null;
  const ref = base || (git(root, ['rev-parse', '--verify', 'HEAD']) ? 'HEAD' : emptyTree);
  const file = path.join(root, proofFile);
  const prefix = (git(root, ['rev-parse', '--show-prefix']) || '').trimEnd();
  try {
    if (exists(file)) {
      if (!insideProofRoot(root, proofFile)) return unmeasured('proofs.json phải nằm trong dự án.');
      const current = readText(file, 100_000);
      if (ci && current !== git(root, ['show', 'HEAD:' + prefix + proofFile]))
        return unmeasured('CI cần .123456/proofs.json đã commit và khớp với checkout.', { integrity: true });
      rules = parseProofConfig(current);
    }
    const old = git(root, ['show', ref + ':' + prefix + proofFile]);
    if (old !== null) previousRules = parseProofConfig(old);
  } catch { return unmeasured('Kiểm tra .123456/proofs.json. Mỗi rule cần kind, paths và tệp adapter JS riêng ngoài paths.', { review: true }); }
  try { lock = readProofLock(root); } catch { return unmeasured('Tệp khóa ' + proofLockFile + ' hỏng. Chủ dự án chạy lại node .123456/guard.mjs proof approve.', { integrity: true }); }
  if (lock) {
    if (ci && readText(path.join(root, proofLockFile), 200_000) !== git(root, ['show', 'HEAD:' + prefix + proofLockFile]))
      return unmeasured('CI cần ' + proofLockFile + ' đã commit và khớp với checkout.', { integrity: true });
    const changedGrader = proofLockDiff(root, rules, lock);
    if (changedGrader.length) return { ...unmeasured('Bộ chấm khác bản chủ dự án đã duyệt: ' + changedGrader.join(', ') + '. Hoàn lại các tệp này, hoặc để chủ dự án xem lại rồi tự chạy node .123456/guard.mjs proof approve.', { integrity: true }), grader_changed: changedGrader };
  } else if (previousRules.some((before) => !rules.some((now) => now.kind === before.kind && now.adapter === before.adapter && before.paths.every((p) => now.paths.includes(p)) && (before.tests || []).every((p) => (now.tests || []).includes(p))))) {
    return unmeasured('Đã bỏ hoặc đổi phạm vi một phép kiểm có sẵn. Duyệt thay đổi hợp đồng trước khi dùng làm mốc mới.', { review: true });
  }
  const changes = proofPaths(root, ref, ci);
  if (changes === null && (ci || (!touched.length && !all))) return unmeasured('Thiếu mốc Git để xác định vùng thay đổi. Dùng proof --all để chạy mọi hợp đồng đã khai báo.', { review: true });
  const changed = new Set([...(changes || []), ...touched]);
  if (all && !rules.length) return unmeasured('Chưa có hợp đồng nào trong .123456/proofs.json.');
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
  if (sourceCandidates.length > 500) return unmeasured('Vượt giới hạn kiểm tra 500 tệp nguồn thay đổi. Cần thu hẹp bản thay đổi để kiểm chứng đủ.', { review: true });
  for (const rel of sourceCandidates) {
    let current = '';
    if (exists(path.join(root, rel)) && insideProofRoot(root, rel)) current = readText(path.join(root, rel)) || '';
    const before = git(root, ['show', ref + ':' + prefix + rel]) || '';
    for (const kind of new Set([...suggestedProofs(rel, current), ...suggestedProofs(rel, before)])) {
      if (!rules.some((r) => r.kind === kind && (r.paths.some((p) => matchProofPath(rel, p)) || impacts.get(r)?.affected.has(rel))))
        suggestions.push({ kind, path: rel, reason: 'Có thể khai báo trong ' + proofFile + ' để guard kiểm bằng hành vi. ' + proofGuide[kind] });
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
        jobs.push({ path: rel, status: 'unmeasured', reason: 'Test nền bị xóa, bỏ qua hoặc đổi assertion. Đối chiếu với test độc lập trước khi lập mốc mới.' });
    }
    if (changed.has('package.json')) {
      const prior = git(root, ['show', ref + ':' + prefix + 'package.json']);
      const current = info.scripts;
      if (prior) {
        let old;
        try { old = JSON.parse(prior).scripts || {}; } catch { return unmeasured('Không thể đọc cấu hình script tại mốc Git.', { review: true }); }
        if (['test', 'build'].some((k) => old[k] && old[k] !== current[k]))
          jobs.push({ path: 'package.json', status: 'unmeasured', reason: 'Script test/build hiện khác mốc Git. Duyệt thay đổi lệnh nghiệm thu trước.' });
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
      jobs.push({ kind: rule.kind, path: modifiedTest, status: 'unmeasured', reason: 'Test được bảo vệ khác mốc hoặc không đọc được. Duyệt riêng trước khi lập mốc mới.' });
      continue;
    }
    const previousAdapter = !lock && previousRules.some((r) => r.adapter === rule.adapter)
      && changed.has(rule.adapter);
    const committedAdapter = !ci || git(root, ['show', 'HEAD:' + prefix + rule.adapter]) === readText(path.join(root, rule.adapter));
    const verdict = !committedAdapter
      ? { status: 'unmeasured', integrity: true, reason: 'Adapter CI phải khớp tệp đã commit.' }
      : previousAdapter
      ? { status: 'unmeasured', review: true, reason: 'Adapter bằng chứng hiện khác mốc Git. Chủ dự án xem lại adapter rồi chạy node .123456/guard.mjs proof approve để khóa.' }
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
  if (suggestions) for (const s of r.suggestions || []) lines.push('gợi ý · ' + s.kind + ' · ' + s.path + ' · ' + s.reason);
  if (r.locked === false) lines.push('Bộ chấm chưa khóa: chủ dự án chạy node .123456/guard.mjs proof approve để AI không tự sửa được adapter và test chuẩn.');
  return lines.join('\n');
}
