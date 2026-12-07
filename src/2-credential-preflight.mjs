// Local credential scan, including config files Git does not track.
const credentialTextFile = /(?:^\.env(?:\.|$)|^\.npmrc$|^credentials$|^id_(?:rsa|ed25519|ecdsa)$|^Dockerfile$|\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|php|java|kt|swift|ya?ml|json|toml|ini|conf|sh|ps1|pem|key|txt|tf|tfvars)$)/i;
const credentialExcludedDirs = new Set(['.git', 'node_modules', 'vendor', 'dist', 'build', '.next', 'coverage', '.venv', 'venv', 'target', '.cache', '__pycache__']);
const credentialAdditionalFormats = [
  [/\bsb_secret_[\w-]{20,}/, L('khóa máy chủ Supabase', 'Supabase server key')],
  [/\baws_secret_access_key['"]?\s*[:=]\s*['"]?(?![^\s'"]*EXAMPLE)[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])/i, L('khóa bí mật AWS', 'AWS secret key')],
];
function credentialKind(text) {
  for (const [pattern, kind] of SECRET_PATTERNS) {
    // AKIA… is a public key ID. Only report AWS when the secret part is present.
    if (!/AKIA/.test(pattern.source) && pattern.test(text)) return kind;
  }
  for (const [pattern, kind] of credentialAdditionalFormats) if (pattern.test(text)) return kind;
  const railway = text.match(/\bRAILWAY_(?:API_)?TOKEN['"]?\s*[:=]\s*['"]?([a-z0-9_-]{16,})(?=['"\s,}]|$)/i);
  if (railway && !/example|placeholder|change[-_]?me|your[-_]|dummy/i.test(railway[1])) return 'token Railway';
  for (const jwt of text.matchAll(/\beyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g)) {
    if (jwtRole(jwt[0]) === 'service_role') return 'JWT Supabase service_role';
  }
  return '';
}
function credentialReportPath(rel) {
  return credentialKind(rel) ? L('[đã ẩn tên tệp]', '[file name hidden]') : rel.replace(/[\u0000-\u001f\u007f\u0080-\u009f\u202a-\u202e\u2066-\u2069]/g, '?');
}
export function scanWorkspaceCredentials(root) {
  const result = { scanned_files: 0, skipped_files: 0, skipped_links: 0, partial: false, findings: [] };
  const base = fs.realpathSync(root);
  let bytesLeft = 32 * 1024 * 1024;
  let entriesLeft = 20000;
  function scanFile(file, rel) {
    let fd;
    try {
      if (fs.realpathSync(file) !== file) { result.skipped_links++; return; }
      fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.nlink > 1 || stat.size > 512 * 1024 || stat.size > bytesLeft) {
        result.skipped_files++; result.partial = true; return;
      }
      const buffer = Buffer.alloc(stat.size);
      let read = 0;
      while (read < buffer.length) {
        const count = fs.readSync(fd, buffer, read, buffer.length - read, null);
        if (!count) break;
        read += count;
      }
      bytesLeft -= read;
      if (buffer.subarray(0, read).includes(0)) { result.skipped_files++; return; }
      result.scanned_files++;
      const lines = buffer.toString('utf8', 0, read).split('\n');
      for (let i = 0; i < lines.length; i++) {
        const kind = credentialKind(lines[i]);
        if (kind) {
          result.findings.push({ file: credentialReportPath(rel), line: i + 1, kind, rel });
          break;
        }
      }
    } catch { result.skipped_files++; result.partial = true; }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  function walk(dir) {
    let entries;
    try {
      if (fs.realpathSync(dir) !== dir) { result.skipped_links++; return; }
      entries = fs.opendirSync(dir);
      for (let entry; (entry = entries.readSync());) {
        if (--entriesLeft < 0 || bytesLeft <= 0) { result.partial = true; break; }
        const file = path.join(dir, entry.name);
        const rel = posix(path.relative(base, file));
        if (entry.isSymbolicLink()) { result.skipped_links++; continue; }
        if (rel.startsWith(DIR + '/') && rel !== DIR + '/snap' && !rel.startsWith(DIR + '/snap/')) continue;
        if (entry.isDirectory()) {
          if (!credentialExcludedDirs.has(entry.name)) walk(file);
        } else if (entry.isFile() && credentialTextFile.test(entry.name) && !JUNK_PATH.test(rel)) {
          scanFile(file, rel);
        }
      }
    } catch { result.skipped_files++; result.partial = true; }
    finally { if (entries) entries.closeSync(); }
  }
  if (fs.lstatSync(root).isSymbolicLink()) { result.partial = true; result.skipped_links++; }
  else walk(base);
  credentialScopes(base, result.findings);
  for (const f of result.findings) delete f.rel;
  return result;
}
// Tiers: keys that are (or are about to be) in Git count as leaked; keys only in git-ignored local files (.env for dev) do not.
function credentialScopes(root, findings) {
  if (!findings.length) return;
  const inRepo = git(root, ['rev-parse', '--is-inside-work-tree'])?.trim() === 'true';
  if (!inRepo) { for (const f of findings) f.scope = 'unknown'; return; }
  const rels = findings.map((f) => f.rel);
  const r = spawnSync('git', ['check-ignore', '--stdin', '-z'], { cwd: root, input: rels.join('\0') + '\0', encoding: 'utf8', windowsHide: true });
  const ignored = new Set(r.status === 0 ? r.stdout.split('\0').filter(Boolean) : []);
  for (const f of findings) f.scope = ignored.has(f.rel) ? 'local' : 'git';
}
const credentialUrgent = (r) => r.findings.filter((f) => f.scope !== 'local');
function showWorkspaceCredentials(r) {
  const urgent = credentialUrgent(r), local = r.findings.filter((f) => f.scope === 'local');
  say(L(`Đã kiểm tra dấu hiệu khóa trong ${r.scanned_files} tệp mã và cấu hình.`, `Checked ${r.scanned_files} code and config files for keys.`) + (r.findings.length ? '' : L(' Không thấy khóa nào cần xử lý.', ' No keys need attention.')));
  if (urgent.length) {
    say(urgent.some((f) => f.scope === 'git') ? L('  Cần xử lý ngay — khóa đã hoặc sắp vào Git (coi như đã lộ):', '  Act now — these keys are in Git or about to be (treat them as leaked):') : L('  Cần xem lại (thư mục chưa dùng Git):', '  Review these (folder is not under Git):'));
    for (const f of urgent) say(`    • ${f.file}:${f.line} — ${f.kind}`);
    say(L('    Nếu là khóa thật: thu hồi hoặc tạo khóa mới ở nhà cung cấp, xóa khỏi mã, đọc từ biến môi trường.', '    If a key is real: revoke or rotate it at the provider, remove it from the code, read it from an environment variable.'));
  }
  if (local.length) {
    say(L('  Chỉ có trên máy bạn (Git bỏ qua) — bình thường cho máy dev:', '  Only on your machine (git-ignored) — normal for a dev machine:'));
    for (const f of local) say(`    • ${f.file}:${f.line} — ${f.kind}`);
    say(L('    123456 đã chặn AI đọc các tệp này. Khi làm việc với AI, nên dùng khóa thử/staging thay vì khóa production quyền rộng.', '    123456 blocks the AI from reading these files. When working with AI, prefer test/staging keys over broad production keys.'));
  }
  if (r.partial) say(L('  Chưa quét hết phạm vi vì giới hạn dung lượng, số mục hoặc quyền đọc.', '  Scan incomplete because of size, entry-count or permission limits.'));
}
