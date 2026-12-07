// Read only the local imports reachable from explicitly registered files. The graph selects
// contracts to run. Their observable behavior is still checked by the independent worker.
const impactScript = /\.(?:[cm]?[jt]sx?)$/i;
const impactLeaf = /\.json$/i;
const impactExtensions = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.mts', '.cts', '.json'];
const impactBudget = L('Đã đạt giới hạn đọc đồ thị phụ thuộc. Chạy lại hợp đồng để kiểm chứng.', 'Dependency graph read limit reached. Re-run the contracts to verify.');
const impactResolution = L('Có phụ thuộc động, bí danh hoặc tệp chưa đọc được. Chạy lại hợp đồng để kiểm chứng.', 'Dynamic imports, aliases or unreadable files found. Re-run the contracts to verify.');

function impactTarget(root, from, spec) {
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  if (!safeProofPath(base) || base.split('/').some(p => ['.git', 'node_modules', DIR].includes(p))) return null;
  const variants = path.posix.extname(base) ? [base] :
    [base, ...impactExtensions.map(e => base + e), ...impactExtensions.map(e => base + '/index' + e)];
  for (const rel of variants) {
    if (!impactScript.test(rel) && !impactLeaf.test(rel)) continue;
    const abs = path.join(root, rel);
    const st = fs.lstatSync(abs, { throwIfNoEntry: false });
    // Skip symlinked files and directories. No read outside the canonical workspace.
    if (st?.isFile() && fs.realpathSync(abs) === abs) return rel;
  }
  return null;
}

function impactImports(root, rel, cache) {
  if (cache.nodes.has(rel)) return cache.nodes.get(rel);
  const node = { deps: [], reason: '' };
  if (cache.nodes.size >= 128) return { deps: [], reason: impactBudget };
  cache.nodes.set(rel, node);
  if (impactLeaf.test(rel)) return node;
  const abs = path.join(root, rel);
  try {
    const stat = fs.lstatSync(abs);
    if (!stat.isFile() || fs.realpathSync(abs) !== abs) { node.reason = impactResolution; return node; }
    if (stat.size > 128 * 1024 || cache.bytes + stat.size > 2 * 1024 * 1024) { node.reason = impactBudget; return node; }
    cache.bytes += stat.size;
    const source = readText(abs, 128 * 1024);
    if (source === null) { node.reason = impactResolution; return node; }
    if (/\b(?:import|require)\s*\((?!\s*['"][^'"\r\n]+['"]\s*\))/.test(source)) node.reason = impactResolution;
    for (const match of source.matchAll(IMPORT_RE)) {
      if (++cache.edges > 512) { node.reason = impactBudget; break; }
      const spec = match.slice(1).find(Boolean);
      if (/^(?:@\/|~\/|#)/.test(spec)) { node.reason = impactResolution; continue; }
      if (!spec.startsWith('.')) continue;
      const resolved = impactTarget(root, rel, spec);
      if (resolved) node.deps.push(resolved);
      else node.reason = impactResolution;
    }
  } catch { node.reason = impactResolution; }
  return node;
}

export function proofImpact(root, paths, changed, cache = { nodes: new Map(), bytes: 0, edges: 0 }) {
  const affected = new Set();
  let reason = '';
  const pending = paths.filter(rel => impactScript.test(rel) && safeProofPath(rel));
  if (!pending.length) return { affected, reason };
  const base = fs.realpathSync(root);
  const visited = new Set();
  while (pending.length) {
    const rel = pending.pop();
    if (visited.has(rel)) continue;
    if (visited.size >= 128) { reason = impactBudget; break; }
    visited.add(rel);
    if (changed.has(rel)) affected.add(rel);
    const node = impactImports(base, rel, cache);
    if (node.reason) reason = node.reason;
    for (const dep of node.deps) if (!visited.has(dep)) pending.push(dep);
  }
  return { affected, reason };
}
