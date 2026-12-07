#!/usr/bin/env node
// 123456 guard: supervises AI coding agents (Claude Code, Codex, Cursor, Gemini CLI, Devin/Windsurf) while they work on a project.
// Runs entirely locally: no AI calls, no code leaves the machine (only the npm registry is asked when the agent installs a package). Node 18+, no dependencies.
//   node .123456/guard.mjs install        install hooks for the agents it finds (+ git pre-commit)
//   node .123456/guard.mjs uninstall      remove the hooks
//   node .123456/guard.mjs check          project health check (A–F grade + cleanup plan)  --json --network
//   node .123456/guard.mjs prelaunch      pre-launch checklist                           --json
//   node .123456/guard.mjs context        write a short context block into AGENTS.md
//   node .123456/guard.mjs report         summary of what was blocked/flagged, tokens    --json --days=7
//   node .123456/guard.mjs github         add a GitHub workflow (for Lovable, Bolt… that push to GitHub)
//   node .123456/guard.mjs ci | pre-commit | hook <tool> <event>   (called by hooks/CI)
// The old Vietnamese command names (cai, go, kiem, truoc-ra-mat, ngu-canh, bao-cao) still work.
// To silence a false alarm on one line, add the comment "123456-bo-qua" ("123456 ignore") on that line.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const VERSION = '1.4.0';
const DIR = '.123456';
const SELF = fileURLToPath(import.meta.url);
const IS_MAIN = process.argv[1] && path.resolve(process.argv[1]) === SELF;

// ---------- Utilities ----------
const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const readText = (p, max = 2_000_000) => { try { const st = fs.statSync(p); if (!st.isFile() || st.size > max) return null; const b = fs.readFileSync(p); if (b.includes(0)) return null; return b.toString('utf8'); } catch { return null; } };
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
// JSON with comments and trailing commas (tsconfig.json, jsconfig.json, .vscode/*): strip comments outside strings, then parse.
// Generated code, configs, tests, stories, vendored UI kits (shadcn), icons: duplication or disabled checks are normal there.
export const GENERATED = /\.gen\.|(^|\/)(__generated__|generated|gen)\/|(^|\/)(supabase\/)?types?\/(supabase|database)|database\.types\.|supabase\.ts$|routeTree\.gen|(^|\/)client\/(core|schemas|sdk|types)|\.min\.js$|\.d\.ts$/i;
export const isConfigFile = (rel) => /(^|\/)\.[\w-]+rc(\.[cm]?[jt]s|\.json)?$|(^|\/)[\w.-]+\.config\.[cm]?[jt]s$/i.test(rel);
export const noDupZone = (rel) => GENERATED.test(rel) || isConfigFile(rel) || /(\.|_)(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|e2e|cypress|fixtures?)\/|\.(stories|story)\.|(^|\/)components\/ui\/|(^|\/)icons?\/|Icons?\.[jt]sx$/i.test(rel);
export function readJsonc(p, d = null) {
  let t; try { t = fs.readFileSync(p, 'utf8'); } catch { return d; }
  try { return JSON.parse(t); } catch { /* try JSONC */ }
  let out = '', i = 0, inStr = false;
  while (i < t.length) {
    const c = t[i], n = t[i + 1];
    if (inStr) { out += c; if (c === '\\') { out += n ?? ''; i += 2; continue; } if (c === '"') inStr = false; i++; continue; }
    if (c === '"') { inStr = true; out += c; i++; continue; }
    if (c === '/' && n === '/') { while (i < t.length && t[i] !== '\n') i++; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < t.length && !(t[i] === '*' && t[i + 1] === '/')) i++; i += 2; continue; }
    out += c; i++;
  }
  try { return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1')); } catch { return d; }
}
const writeJson = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); const t = p + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(o, null, 2) + '\n'); fs.renameSync(t, p); };
const sha = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
export const posix = (p) => p.split(path.sep).join('/');
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));

export function findRoot(start = process.cwd()) {
  let d = path.resolve(start);
  for (let i = 0; i < 40; i++) {
    if (exists(path.join(d, DIR)) || exists(path.join(d, '.git')) || exists(path.join(d, 'package.json'))) return d;
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  return path.resolve(start);
}

export const DEFAULT_CONFIG = {
  bat: true,
  chan_lenh_nguy_hiem: true,
  chan_doc_thua: true,
  soi_sau_sua: true,
  nghiem_thu: { bat: true, build: false, lint: true, lenh: [], toi_da_vong: 3, gioi_han_giay: 180 },
  chong_lap: true,
  trung_lap: true,
  goi_npm: true,
  api_loi_thoi: true,
  tep_dai: 400,
  cho_phep_lenh: [],
  bo_qua: [],
};
// .123456/config.json uses English keys; internally the original Vietnamese keys are kept (old config files still load). See CONTRIBUTING.md for the glossary.
export const CONFIG_EN = { enabled: 'bat', block_dangerous_commands: 'chan_lenh_nguy_hiem', block_wasteful_reads: 'chan_doc_thua', check_after_edit: 'soi_sau_sua',
  done_check: 'nghiem_thu', loop_guard: 'chong_lap', duplicates: 'trung_lap', npm_packages: 'goi_npm', deprecated_apis: 'api_loi_thoi', max_file_lines: 'tep_dai',
  allow_commands: 'cho_phep_lenh', ignore: 'bo_qua', ci_block: 'ci_chan' };
export const DONE_EN = { enabled: 'bat', build: 'build', lint: 'lint', commands: 'lenh', max_rounds: 'toi_da_vong', timeout_seconds: 'gioi_han_giay' };
const fromEn = (o, map) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [map[k] || k, v]));
const toEnCfg = (o, map) => { const inv = Object.fromEntries(Object.entries(map).map(([e, v]) => [v, e])); return Object.fromEntries(Object.entries(o).map(([k, v]) => [inv[k] || k, v])); };
export const configForFile = () => ({ ...toEnCfg(DEFAULT_CONFIG, CONFIG_EN), done_check: toEnCfg(DEFAULT_CONFIG.nghiem_thu, DONE_EN) });
export function loadConfig(root) {
  const raw = readJson(path.join(root, DIR, 'config.json'), {}) || {};
  const c = fromEn(raw, CONFIG_EN);
  if (c.nghiem_thu) c.nghiem_thu = fromEn(c.nghiem_thu, DONE_EN);
  return { ...DEFAULT_CONFIG, ...c, nghiem_thu: { ...DEFAULT_CONFIG.nghiem_thu, ...(c.nghiem_thu || {}) } };
}

// ---------- Session state + event log ----------
const statePath = (root) => path.join(root, DIR, 'state.json');
export function loadState(root, sessionId = '') {
  const s = readJson(statePath(root), null);
  const fresh = { session: sessionId, started: Date.now(), editSeq: 0, reported: {}, errors: {}, fileEdits: {}, pending: [], dirty: false, stopRounds: 0, lastScan: Date.now(), blockedReadBytes: 0, counts: {} };
  if (!s || (sessionId && s.session && s.session !== sessionId) || Date.now() - (s.started || 0) > 12 * 3600_000) return fresh;
  return { ...fresh, ...s, session: s.session || sessionId };
}
export const saveState = (root, s) => { try { writeJson(statePath(root), s); } catch { /* never block the agent because state could not be written */ } };
export function logEvent(root, ev) {
  try {
    const f = path.join(root, DIR, 'log.jsonl');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (exists(f) && fs.statSync(f).size > 2_000_000) fs.renameSync(f, f + '.cu');
    fs.appendFileSync(f, JSON.stringify({ t: new Date().toISOString(), ...ev }) + '\n');
  } catch { /* ignore */ }
}
const bump = (st, key, n = 1) => { st.counts[key] = (st.counts[key] || 0) + n; };

// ---------- Git, file snapshots, added lines ----------
export function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', input, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  return r.status === 0 ? r.stdout : null;
}
const snapPath = (root, rel) => path.join(root, DIR, 'snap', sha(rel) + '.txt');
export function baseline(root, rel) {
  const s = readText(snapPath(root, rel));
  if (s !== null) return s;
  const g = git(root, ['show', `HEAD:${rel}`]);
  return g === null ? '' : g;
}
export function saveSnap(root, rel, content) {
  if (SECRET_FILE.test(rel) || credentialKind(content || '')) return;
  try { const p = snapPath(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, content ?? ''); } catch { /* ignore */ }
}
// Lines present in the new version but not the old one (counting repeats). Returns [{ no, text }] (no is 1-based).
export function addedLines(base, cur) {
  const left = new Map();
  for (const l of String(base).split('\n')) left.set(l, (left.get(l) || 0) + 1);
  const out = [];
  String(cur).split('\n').forEach((l, i) => {
    const n = left.get(l) || 0;
    if (n > 0) left.set(l, n - 1); else out.push({ no: i + 1, text: l });
  });
  return out;
}

// ---------- Project file listing ----------
export const IGNORE_DIRS = new Set(['node_modules', '.git', DIR, 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.output', '.vercel', '.turbo', '.cache', 'coverage', '.expo', 'android', 'ios', 'vendor', '.venv', 'venv', '__pycache__', 'target', '.idea', '.vscode']);
export const SRC_EXT = /\.(m?[jt]sx?|cjs|vue|svelte|astro|py|php|rb|go|sql|css|scss)$/i;
export const CODE_EXT = /\.(m?[jt]sx?|cjs|vue|svelte|astro)$/i;
export function listFiles(root, { max = 5000, ext = SRC_EXT } = {}) {
  const out = [];
  const walk = (d, depth) => {
    if (out.length >= max || depth > 12) return;
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (out.length >= max) return;
      if (e.isDirectory()) { if (!IGNORE_DIRS.has(e.name) && !e.name.startsWith('.')) walk(path.join(d, e.name), depth + 1); }
      else if (e.isFile() && ext.test(e.name)) out.push(posix(path.relative(root, path.join(d, e.name))));
    }
  };
  walk(root, 0);
  return out;
}
// Files changed since a timestamp (used when the tool does not say which file it edited).
export function changedSince(root, since) {
  const g = git(root, ['status', '--porcelain', '-uall']);
  const cands = g !== null
    ? g.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, ''))
    : listFiles(root, { max: 3000 });
  return cands.filter((rel) => { try { return fs.statSync(path.join(root, rel)).mtimeMs >= since - 1000; } catch { return false; } }).slice(0, 30);
}

// ---------- Packages and installed versions ----------
export function projectInfo(root) {
  const pkg = readJson(path.join(root, 'package.json'), {}) || {};
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const version = (name) => {
    const inst = readJson(path.join(root, 'node_modules', name, 'package.json'), null);
    const raw = inst?.version || deps[name] || '';
    const m = String(raw).match(/(\d+)(?:\.(\d+))?/);
    return m ? { major: Number(m[1]), minor: Number(m[2] || 0), raw: inst?.version || raw } : null;
  };
  const pm = exists(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : exists(path.join(root, 'yarn.lock')) ? 'yarn' : (exists(path.join(root, 'bun.lockb')) || exists(path.join(root, 'bun.lock'))) ? 'bun' : 'npm';
  return { pkg, deps, version, pm, scripts: pkg.scripts || {} };
}
const atLeast = (v, major) => !!v && v.major >= major;
export { exists, readText, readJson, writeJson, sha, clip, bump, atLeast, DIR, SELF, IS_MAIN };

// ---------- Message language (vi | en) ----------
// Order: GUARD_LANG env var > "language" in .123456/config.json > Vietnamese for older installs without "language" > system locale.
let LANG_CUR = '';
const pickLang = (v) => (/^vi/i.test(String(v || '')) ? 'vi' : /^en/i.test(String(v || '')) ? 'en' : '');
function localeLang() {
  let l = process.env.LC_ALL || process.env.LC_MESSAGES || process.env.LANG || '';
  if (!l || /^(C|POSIX)([._]|$)/.test(l)) { try { l = Intl.DateTimeFormat().resolvedOptions().locale; } catch { l = ''; } }
  return pickLang(l) || 'en';
}
export function setLang(root) {
  const env = pickLang(process.env.GUARD_LANG);
  if (env) return (LANG_CUR = env);
  const f = root ? path.join(root, DIR, 'config.json') : '';
  const raw = f && exists(f) ? readJsonc(f, null) : null;
  LANG_CUR = pickLang(raw?.language) || (raw ? 'vi' : localeLang());
  return LANG_CUR;
}
export const lang = () => LANG_CUR || setLang('');
export const L = (vi, en) => (lang() === 'en' ? en : vi);
export { pickLang };
setLang(findRoot(process.cwd()));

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


// ======================= RULES =======================
// Severity: chan = block; canh_bao = warning the agent must fix now; nhac = gentle note. Each rule cites its source in a comment.

// ---------- Dangerous commands (before the agent runs them) ----------
const SAFE_RM = /^(\.\/)?(node_modules|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.output|\.turbo|\.cache|coverage|tmp|temp|\.parcel-cache|\.vite|storybook-static)(\/.*)?$/;
const safeTarget = (x) => SAFE_RM.test(String(x).replace(/^['"]|['"]$/g, '').replace(/\\/g, '/').replace(/\/+$/, ''));
// Recursive deletes in their common forms: rm -r/-rf, rimraf, find -delete / -exec rm, PowerShell Remove-Item -Recurse,
// cmd rd/rmdir /s, del /s, and one-liners (python -c shutil.rmtree, node -e fs.rmSync recursive, perl rmtree).
// Returns { how, targets } for the first delete whose target is outside the safe list (node_modules, dist, .next…).
function rmTargetsUnsafe(cmd) {
  const unsafe = (how, targets) => (!targets.length || targets.some((x) => !safeTarget(x)) ? { how, targets: targets.join(' ') || L('(không rõ)', '(unknown)') } : null);
  for (const seg of String(cmd).split(/&&|\|\||;|\||\n|\$\(|`/)) {
    const t = seg.trim().split(/\s+/).filter(Boolean);
    const at = (re) => t.findIndex((x) => re.test(x));
    let i;
    if ((i = at(/^find$/)) >= 0 && (t.includes('-delete') || t.some((x, k) => /^-(exec|execdir|ok)$/.test(x) && /^(\\?rm|.*\/rm|rmdir)$/.test(t[k + 1] || '')))) {
      const roots = []; for (const x of t.slice(i + 1)) { if (/^[-(!]/.test(x)) break; roots.push(x); }
      const r = unsafe('find -delete', roots.length ? roots : ['.']); if (r) return r; continue;
    }
    i = at(/^(\\?rm|.*\/rm)$/);
    if (i >= 0 && t[i - 1] !== 'git') {
      const flags = t.slice(i + 1).filter((x) => x.startsWith('-')).join(' ');
      if (/(^|\s)-[a-zA-Z]*[rR]|--recursive/.test(flags)) { const r = unsafe(/(^|\s)-[a-zA-Z]*f|--force/.test(flags) ? 'rm -rf' : 'rm -r', t.slice(i + 1).filter((x) => !x.startsWith('-'))); if (r) return r; }
      continue;
    }
    if ((i = at(/^rimraf$/)) >= 0) { const r = unsafe('rimraf', t.slice(i + 1).filter((x) => !x.startsWith('-'))); if (r) return r; continue; }
    if ((i = at(/^(Remove-Item|ri|rm|rmdir|del|erase|rd)$/i)) >= 0 && t[i - 1] !== 'git' && t.some((x) => /^-r(ecurse)?$/i.test(x))) {
      const r = unsafe('Remove-Item -Recurse', t.slice(i + 1).filter((x) => !/^-/.test(x) && !/^\$true$/i.test(x))); if (r) return r; continue;
    }
    if ((i = at(/^(rd|rmdir|del|erase)$/i)) >= 0 && t.some((x) => /^\/s$/i.test(x))) {
      const r = unsafe('rd /s', t.slice(i + 1).filter((x) => !x.startsWith('/'))); if (r) return r; continue;
    }
  }
  // Inline recursive delete: allowed only when every string literal in the command is a safe folder.
  if (/(\bpython[\d.]*|\bnode|\bperl|\bruby|\bbun|\bdeno)\b[^\n]*\s-[ce]\s/.test(cmd) && /shutil\.rmtree|\brmtree\b|rmSync\s*\([^)]*recursive|fs\.rm\s*\([^)]*recursive|promises\.rm\s*\([^)]*recursive|FileUtils\.rm_r|\brmdirSync\s*\([^)]*recursive/.test(cmd)) {
    const lits = [...cmd.matchAll(/'([^'\n]*)'/g), ...cmd.matchAll(/"([^"\n]*)"/g)].map((m) => m[1]).filter((x) => /^[\w./~\\-]+$/.test(x) && !/^(shutil|fs|os|path|recursive|force|true)$/.test(x));
    return lits.length && lits.every(safeTarget) ? '' : { how: L('mã xóa đệ quy', 'inline recursive delete'), targets: lits.join(' ') || L('(không rõ)', '(unknown)') };
  }
  return '';
}
// Sources: the Replit agent deleting a production database (07/2025); Prisma/Supabase docs on reset commands wiping all data.
const DANGER_CMDS = [
  [/\bgit\s+push\b[^\n]*\s(--force(?!-with-lease)|-f)\b/, L('git push --force ghi đè lịch sử trên máy chủ git, có thể mất code của người khác.', 'git push --force overwrites history on the git server and can wipe out other people\'s work.')],
  [/\bgit\s+reset\s+--hard\b/, L('git reset --hard xóa mọi thay đổi chưa commit.', 'git reset --hard throws away every uncommitted change.')],
  [/\bgit\s+clean\s+-[a-z]*f/, L('git clean -f xóa các tệp chưa được git theo dõi.', 'git clean -f deletes files git is not tracking.')],
  [/\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/, L('Lệnh này bỏ toàn bộ thay đổi chưa commit.', 'This command discards every uncommitted change.')],
  [/\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\s+(TABLE\s+)?[a-z_"])/i, L('Lệnh SQL xóa bảng hoặc toàn bộ dữ liệu.', 'This SQL drops a table or wipes all its data.')],
  [/\bDELETE\s+FROM\s+[\w."]+\s*(;|"|'|$)/i, L('DELETE không có WHERE xóa toàn bộ bảng.', 'DELETE without WHERE wipes the whole table.')],
  [/\bprisma\s+migrate\s+reset\b|\bprisma\s+db\s+push\b[^\n]*(--force-reset|--accept-data-loss)/, L('Lệnh Prisma này xóa dữ liệu trong database.', 'This Prisma command deletes data in the database.')],
  [/\bsupabase\s+db\s+reset\b[^\n]*(--linked|--db-url)/, L('supabase db reset trên database thật xóa toàn bộ dữ liệu.', 'supabase db reset against a real database wipes all data.')],
  [/\b(drizzle-kit\s+drop|sequelize\s+db:drop|rails\s+db:(drop|reset)|artisan\s+migrate:(fresh|reset)|dropdb\s)/, L('Lệnh này xóa database.', 'This command deletes the database.')],
  [/\bmkfs(\.\w+)?\s|\bdd\b[^\n]*\bof=\/dev\/(sd|nvme|hd|disk|xvd|vd)/, L('Lệnh này ghi đè/định dạng cả ổ đĩa.', 'This command overwrites or formats a whole disk.')],
  [/base64\s+(-d|--decode|-D)\b[^\n|]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/, L('Lệnh giải mã base64 rồi chạy luôn bằng shell: không xem được nó làm gì.', 'Decoding base64 straight into a shell hides what the command does.')],
  [/\b(flushall|flushdb)\b/i, L('Lệnh này xóa toàn bộ dữ liệu Redis.', 'This command wipes all Redis data.')],
  [/\bdropDatabase\s*\(/, L('Lệnh này xóa database MongoDB.', 'This command drops the MongoDB database.')],
  [/\bfirebase\s+firestore:delete\b/, L('Lệnh này xóa dữ liệu Firestore.', 'This command deletes Firestore data.')],
  [/\b(vercel\s+(env\s+rm|remove|rm)|supabase\s+projects\s+delete|gh\s+repo\s+delete|heroku\s+apps:destroy|netlify\s+sites:delete)\b/, L('Lệnh này xóa dự án, biến môi trường hoặc kho code trên dịch vụ.', 'This command deletes a hosted project, environment variables or a repository.')],
];
export function checkCommand(cmd, cfg) {
  const found = [];
  if (!cmd || !cfg.chan_lenh_nguy_hiem) return found;
  if ((cfg.cho_phep_lenh || []).some((re) => { try { return new RegExp(re).test(cmd); } catch { return false; } })) return found;
  const rm = rmTargetsUnsafe(cmd);
  if (rm) found.push({ id: 'rm-rf', sev: 'chan', msg: L(`${rm.how} xóa vĩnh viễn: ${clip(rm.targets, 80)}.`, `${rm.how} permanently deletes: ${clip(rm.targets, 80)}.`) });
  for (const [re, why] of DANGER_CMDS) if (re.test(cmd)) found.push({ id: 'lenh-nguy-hiem', sev: 'chan', msg: why });
  return found;
}
export const blockCommandText = (f) => L(`123456 chặn lệnh này: ${f.map((x) => x.msg).join(' ')} Không tự chạy lại. Nói rõ cho người dùng lệnh gì và vì sao; nếu họ đồng ý, họ tự chạy trong terminal (nên sao lưu trước).`, `123456 blocked this command: ${f.map((x) => x.msg).join(' ')} Do not retry it. Tell the user which command and why; if they agree, they run it themselves in a terminal (after a backup).`);

// ---------- Wasteful or secret file reads ----------
const SECRET_FILE = /(^|\/)(\.env(\.(?!example$|sample$|template$|defaults$)[\w.-]+)?|[^/]+\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|credentials\.json|service-account[^/]*\.json|\.npmrc|\.netrc)$/i;
const JUNK_PATH = /(^|\/)(dist|build|out|\.next|\.nuxt|\.svelte-kit|\.output|coverage|\.turbo|\.git)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|poetry\.lock|Cargo\.lock)$|\.(log|map)$|\.min\.(js|css)$/i;
export function checkRead(rel, size, cfg) {
  if (!cfg.chan_doc_thua || !rel) return null;
  if (SECRET_FILE.test(rel)) return { id: 'doc-bi-mat', sev: 'chan', msg: L(`123456 chặn đọc ${rel}: tệp chứa khóa bí mật không nên vào ngữ cảnh AI. Cần tên biến thì đọc .env.example hoặc hỏi người dùng.`, `123456 blocked reading ${rel}: files with secret keys must stay out of the AI context. For variable names read .env.example or ask the user.`) };
  if (JUNK_PATH.test(rel)) return { id: 'doc-thua', sev: 'chan', msg: L(`123456 chặn đọc ${rel}: tệp sinh tự động hoặc lockfile, đọc tốn token mà không giúp sửa. Dùng tìm kiếm (grep) theo từ khóa nếu cần.`, `123456 blocked reading ${rel}: generated file or lockfile, costly in tokens and no help for the fix. Search it (grep) for a keyword if needed.`) };
  if (size > 1_000_000) return { id: 'doc-tep-lon', sev: 'chan', msg: L(`123456 chặn đọc ${rel} (${Math.round(size / 1024)} KB): tệp quá lớn. Tìm kiếm theo từ khóa hoặc đọc theo đoạn.`, `123456 blocked reading ${rel} (${Math.round(size / 1024)} KB): file too large. Search for a keyword or read it in parts.`) };
  return null;
}
// Shell commands that read secret files (Codex, Gemini… read files through the shell).
export function shellReadsSecret(cmd) {
  const m = cmd.match(/\b(cat|less|more|head|tail|type|bat|nl|Get-Content)\s+([^|;&]+)/i);
  if (!m) return null;
  const file = m[2].trim().split(/\s+/).find((x) => !x.startsWith('-')) || '';
  return SECRET_FILE.test(file.replace(/^['"]|['"]$/g, '')) ? file : null;
}

// ---------- Review the lines just edited ----------
const isTest = (rel) => /(\.|_)(test|spec)\.[cm]?[jt]sx?$|(^|\/)(__tests__|tests?|e2e|cypress)\//i.test(rel);
const isSql = (rel) => /\.sql$/i.test(rel);
const isClientFile = (rel, cur) => /^\s*['"]use client['"]/m.test(cur)
  || (/(^|\/)(components|hooks|composables|views|public)\//.test(rel) && !/(^|\/)(server|api)\//.test(rel))
  || (/(^|\/)src\/(main|App)\.[jt]sx?$/.test(rel))
  || (/\.(vue|svelte)$/.test(rel) && !/server/.test(rel));
const isEnvFile = (rel) => /(^|\/)\.env/.test(rel);

function jwtRole(token) {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    // The default keys of a local Supabase (supabase start) are public demo keys, not real secrets.
    return p.iss === 'supabase-demo' ? 'demo' : p.role || '';
  } catch { return ''; }
}
// Key patterns: the providers' published formats (OpenAI, Anthropic, Stripe, AWS, GitHub, Slack, PEM private keys).
const SECRET_PATTERNS = [
  [/\bsk-(proj-|ant-)?[A-Za-z0-9_-]{24,}/, L('khóa API (OpenAI/Anthropic)', 'an API key (OpenAI/Anthropic)')],
  [/\b(sk|rk)_live_[0-9a-zA-Z]{16,}/, L('khóa bí mật Stripe', 'a Stripe secret key')],
  [/\bAKIA[0-9A-Z]{16}\b/, L('khóa AWS', 'an AWS key')],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'token GitHub'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'token Slack'],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, L('khóa riêng', 'a private key')],
];
const PROTECT_TOKENS = [
  [/constructEvent\s*\(|webhooks\.verify|verifyWebhook|verifySignature|timingSafeEqual|vnp_SecureHash|verifyPaymentWebhookData/g, L('kiểm chữ ký webhook/thanh toán', 'webhook/payment signature checks')],
  [/auth\.getUser\s*\(|getServerSession\s*\(|requireAuth|currentUser\s*\(|verifyIdToken|jwt\.verify\s*\(/g, L('kiểm đăng nhập', 'login checks')],
  [/enable row level security/gi, L('bật RLS', 'RLS enablement')],
];
const countRe = (re, s) => (String(s).match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) || []).length;
const SIG_RE = /export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*(\([^)]*\))(\s*:\s*[^{=]+)?|export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s+)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*(:\s*[^=]+)?=>/g;
function exportedSigs(src) {
  const out = new Map();
  for (const m of String(src).matchAll(SIG_RE)) {
    const name = m[1] || m[4];
    const sig = ((m[2] || m[5] || '') + (m[3] || m[6] || '')).replace(/\s+/g, ' ').trim();
    if (name) out.set(name, sig);
  }
  return out;
}
function importersOf(root, name, selfRel) {
  const re = new RegExp(`\\b(import|from|require)\\b[^\\n]*\\b${name.replace(/\$/g, '\\$')}\\b`);
  let n = 0;
  for (const rel of listFiles(root, { max: 3000, ext: CODE_EXT })) {
    if (rel === selfRel) continue;
    const t = readText(path.join(root, rel), 400_000);
    if (t && re.test(t)) n++;
  }
  return n;
}

export function checkEdit({ root, rel, cur, base, added, cfg, info }) {
  const f = [];
  const add = (id, sev, line, msg) => f.push({ id, sev, file: rel, line, msg });
  if (cur === null) {
    if (base && isTest(rel)) add('xoa-test', 'canh_bao', 0, L(`Đã xóa tệp test ${rel}. Không xóa test để cho qua; sửa mã cho test qua.`, `Deleted test file ${rel}. Don't delete tests to get green; fix the code so the tests pass.`));
    return f;
  }
  const lines = added.filter((l) => !/123456-bo-qua/.test(l.text));
  const client = isClientFile(rel, cur);

  // 1) Secrets in code (.env and sample files excluded).
  if (!isEnvFile(rel) && !/\.(example|sample|md)$/i.test(rel)) {
    for (const l of lines) {
      for (const [re, what] of SECRET_PATTERNS) if (re.test(l.text)) { add('lo-khoa', 'chan', l.no, L(`Dòng ${l.no} có ${what} viết thẳng trong mã. Chuyển vào biến môi trường (.env, đã có trong .gitignore) và đổi khóa này nếu đã commit.`, `Line ${l.no} has ${what} hard-coded. Move it to an environment variable (.env, git-ignored) and rotate the key if it was ever committed.`)); break; }
      for (const tok of l.text.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g) || []) {
        if (jwtRole(tok) === 'service_role') add('lo-service-role', 'chan', l.no, L(`Dòng ${l.no} có khóa Supabase service_role: khóa này bỏ qua mọi RLS. Chỉ dùng ở máy chủ, đọc từ biến môi trường.`, `Line ${l.no} has a Supabase service_role key: it bypasses every RLS policy. Use it on the server only, read from an environment variable.`));
      }
    }
  }
  // 2) Secrets on the browser side. Sources: Next.js/Vite docs (NEXT_PUBLIC_/VITE_ variables are bundled into browser code), Supabase (service_role bypasses RLS).
  for (const l of lines) {
    if (/\b(NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP|PUBLIC)_[A-Z0-9_]*(SECRET|SERVICE_ROLE|PRIVATE|OPENAI|ANTHROPIC|GEMINI|STRIPE_SECRET|_SK)\b/.test(l.text))
      add('bien-cong-khai-bi-mat', 'chan', l.no, L(`Dòng ${l.no}: biến tiền tố NEXT_PUBLIC_/VITE_… bị nhúng vào mã trình duyệt, không được chứa khóa bí mật. Bỏ tiền tố, chỉ đọc ở máy chủ.`, `Line ${l.no}: NEXT_PUBLIC_/VITE_… variables are bundled into browser code and must not hold secrets. Drop the prefix and read it on the server only.`));
    if (client && /service_role|SERVICE_ROLE/.test(l.text)) add('service-role-client', 'chan', l.no, L(`Dòng ${l.no}: dùng service_role trong mã chạy ở trình duyệt, ai cũng đọc/xóa được toàn bộ dữ liệu. Chuyển truy vấn sang máy chủ hoặc dùng anon key + RLS.`, `Line ${l.no}: service_role in browser code lets anyone read or delete all data. Move the query to the server or use the anon key + RLS.`));
    if (/dangerouslyAllowBrowser\s*:\s*true/.test(l.text)) add('ai-key-trinh-duyet', 'chan', l.no, L(`Dòng ${l.no}: gọi API AI thẳng từ trình duyệt làm lộ khóa. Gọi qua route phía máy chủ.`, `Line ${l.no}: calling the AI API from the browser leaks the key. Call it through a server route.`));
  }
  // 3) RLS / open policies. Sources: Supabase RLS docs; CVE-2025-48757 (170 Lovable apps exposed data through missing RLS).
  if (isSql(rel)) {
    // The statement containing a line: from the nearest "create policy" above it to the semicolon.
    const curLines = cur.split('\n');
    const stmtAt = (no) => { let a = no - 1; while (a > 0 && a > no - 12 && !/create\s+policy/i.test(curLines[a])) a--; let b = no - 1; while (b < curLines.length - 1 && b < no + 12 && !/;/.test(curLines[b])) b++; return curLines.slice(Math.max(0, a), b + 1).join(' '); };
    const supabase = Object.keys(info?.deps || {}).some((d) => /^@supabase\//.test(d) || d === 'supabase') || /(^|\/)supabase\//i.test(rel) || exists(path.join(root || '.', 'supabase'));
    for (const l of lines) {
      if (/disable\s+row\s+level\s+security/i.test(l.text)) add('tat-rls', 'chan', l.no, L(`Dòng ${l.no} tắt RLS: bảng sẽ mở cho mọi người có anon key. Giữ RLS, thêm policy đúng thao tác theo auth.uid().`, `Line ${l.no} disables RLS: the table opens up to anyone with the anon key. Keep RLS on and add per-operation policies on auth.uid().`));
      // A public READ-only policy (for select using (true)) is correct for public data such as prices or products.
      if (/\b(using|with\s+check)\s*\(\s*true\s*\)/i.test(l.text) && !/\bfor\s+select\b/i.test(stmtAt(l.no))) add('policy-mo', 'canh_bao', l.no, L(`Dòng ${l.no}: policy (true) cho mọi người đọc/ghi. Giới hạn theo auth.uid() trừ khi dữ liệu thật sự công khai.`, `Line ${l.no}: a (true) policy lets everyone read/write. Restrict it by auth.uid() unless the data is truly public.`));
      if (/grant\s+all\s+on\b[^;]*\bto\s+(anon|public)\b/i.test(l.text)) add('grant-anon', 'canh_bao', l.no, L(`Dòng ${l.no}: cấp mọi quyền cho anon/public.`, `Line ${l.no}: grants every privilege to anon/public.`));
    }
    const created = [...cur.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?/gi)].map((m) => m[1]);
    if (supabase) for (const t of created) if (!new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:public\\.)?"?${t}"?\\s+enable\\s+row\\s+level\\s+security`, 'i').test(cur) && lines.some((l) => new RegExp(`create\\s+table[^\\n]*\\b${t}\\b`, 'i').test(l.text)))
      add('bang-chua-rls', 'canh_bao', 0, L(`Bảng ${t} mới tạo chưa bật RLS. Thêm: alter table ${t} enable row level security; và policy theo auth.uid().`, `New table ${t} has no RLS. Add: alter table ${t} enable row level security; plus policies on auth.uid().`));
  }
  // 4) Removing existing protection (signature checks, auth checks, RLS).
  if (base) for (const [re, what] of PROTECT_TOKENS) {
    const before = countRe(re, base), after = countRe(re, cur);
    if (before > 0 && after < before) add('go-bao-ve', 'canh_bao', 0, L(`Bản sửa bỏ bớt ${what} trong ${rel} (${before} → ${after}). Nếu không cố ý, giữ lại; sửa nguyên nhân thay vì gỡ lớp bảo vệ.`, `This edit removes ${what} in ${rel} (${before} → ${after}). Unless intended, keep them; fix the cause instead of removing the protection.`));
  }
  // 5) Common unsafe patterns. Sources: OWASP (SQL injection, XSS), Veracode 2025.
  for (const l of lines) {
    const t = l.text;
    if (/\b(query|execute|queryRawUnsafe|executeRawUnsafe|exec)\s*\(\s*`[^`]*\b(SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{/i.test(t) || /\b(query|execute)\s*\(\s*['"][^'"]*\b(SELECT|INSERT|UPDATE|DELETE)\b[^'"]*['"]\s*\+/i.test(t))
      add('sql-noi-chuoi', 'canh_bao', l.no, L(`Dòng ${l.no}: ghép dữ liệu vào câu SQL (dễ bị SQL injection). Dùng tham số ($1, ?) hoặc query builder.`, `Line ${l.no}: values concatenated into SQL (SQL injection risk). Use parameters ($1, ?) or a query builder.`));
    if (/dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*(?!DOMPurify|sanitize|purify)/.test(t)) add('xss-html', 'canh_bao', l.no, L(`Dòng ${l.no}: chèn HTML thô. Nếu nội dung đến từ người dùng, làm sạch (DOMPurify) trước.`, `Line ${l.no}: raw HTML injection. If the content comes from users, sanitize it (DOMPurify) first.`));
    if (/rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/.test(t)) add('tat-tls', 'canh_bao', l.no, L(`Dòng ${l.no} tắt kiểm chứng chỉ TLS. Sửa chứng chỉ/URL thay vì tắt.`, `Line ${l.no} disables TLS certificate checks. Fix the certificate/URL instead.`));
    if (/\b(eval|new Function)\s*\(\s*(?!['"`])/.test(t)) add('eval', 'canh_bao', l.no, L(`Dòng ${l.no}: eval/new Function với dữ liệu động.`, `Line ${l.no}: eval/new Function on dynamic data.`));
    if (/constructEvent\s*\(\s*JSON\.stringify/.test(t)) add('webhook-body', 'canh_bao', l.no, L(`Dòng ${l.no}: chữ ký webhook phải kiểm trên body gốc (req.text()/raw body), không phải JSON.stringify lại.`, `Line ${l.no}: verify the webhook signature on the raw body (req.text()/raw body), not on re-stringified JSON.`));
  }
  if (/credentials\s*:\s*true/.test(cur) && /origin\s*:\s*(['"]\*['"]|true)/.test(cur) && lines.some((l) => /credentials|origin/.test(l.text)))
    add('cors-mo', 'canh_bao', 0, L(`${rel}: CORS cho mọi origin kèm cookie. Liệt kê đúng domain được phép.`, `${rel}: CORS allows any origin with cookies. List the allowed domains explicitly.`));

  // 6) Sloppy fixes: tests, @ts-ignore, any, empty catch, changing the signature of a function in use.
  if (isTest(rel)) {
    if (lines.some((l) => /\b(it|test|describe)\.(skip|only)\s*\(|\bx(it|describe)\s*\(/.test(l.text))) add('skip-test', 'canh_bao', 0, L(`${rel}: thêm .skip/.only làm bỏ qua test. Sửa mã cho test qua thay vì bỏ test.`, `${rel}: .skip/.only added, tests get skipped. Fix the code so the tests pass instead.`));
    const bA = countRe(/\b(expect|assert)\s*[.(]/g, base), cA = countRe(/\b(expect|assert)\s*[.(]/g, cur);
    if (base && bA - cA >= 2) add('bot-assert', 'canh_bao', 0, L(`${rel}: bớt ${bA - cA} kiểm tra (expect/assert). Nếu test đúng yêu cầu, sửa mã chứ không sửa test.`, `${rel}: ${bA - cA} assertions (expect/assert) removed. If the test matches the requirement, fix the code, not the test.`));
    // Changed expected values (same number of assertions, different content): the most common "make the test green" trick.
    else if (base) {
      const asserts = (src) => String(src).split('\n').map((x) => x.trim()).filter((x) => /\b(expect|assert)\s*[.(]/.test(x));
      const now = new Set(asserts(cur));
      const changed = asserts(base).filter((x) => !now.has(x)).length;
      if (changed && bA - cA < 2) add('sua-mong-doi', 'canh_bao', 0, L(`${rel}: đổi ${changed} dòng kiểm tra (giá trị mong đợi) trong test. Nếu test đúng yêu cầu thì sửa mã cho test qua; chỉ sửa test khi chính test sai, và nói rõ lý do với người dùng.`, `${rel}: ${changed} assertion lines (expected values) changed. If the test matches the requirement, fix the code; only change a test when the test itself is wrong, and tell the user why.`));
    }
  } else if (!GENERATED.test(rel) && !isConfigFile(rel)) {
    const ign = lines.filter((l) => /@ts-(ignore|nocheck)|eslint-disable(?!-next-line\s+no-console)/.test(l.text)).length;
    const anyN = lines.filter((l) => /(:\s*any\b|\bas\s+any\b)/.test(l.text)).length;
    const tsIgn = lines.filter((l) => /@ts-(ignore|nocheck)/.test(l.text)).length;
    if (ign >= 1) add('ts-ignore', ign >= 3 ? 'canh_bao' : 'nhac', 0, tsIgn ? L(`${rel}: thêm ${ign} chỗ @ts-ignore/eslint-disable. Sửa kiểu cho đúng thay vì tắt kiểm tra.`, `${rel}: ${ign} @ts-ignore/eslint-disable added. Fix the types instead of switching checks off.`) : L(`${rel}: thêm ${ign} chỗ eslint-disable. Sửa đúng điều lint báo thay vì tắt luật (nếu buộc phải tắt, ghi lý do ngay cạnh).`, `${rel}: ${ign} eslint-disable added. Fix what the linter reports instead of disabling the rule (if you must, write the reason next to it).`));
    if (anyN >= 3) add('any', 'nhac', 0, L(`${rel}: thêm ${anyN} chỗ kiểu any. Khai kiểu thật để TypeScript bắt lỗi giúp.`, `${rel}: ${anyN} any types added. Declare real types so TypeScript can catch bugs.`));
    for (const l of lines) if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(l.text)) { add('catch-rong', 'nhac', l.no, L(`Dòng ${l.no}: catch rỗng nuốt lỗi. Ít nhất ghi log hoặc báo người dùng.`, `Line ${l.no}: empty catch swallows errors. At least log it or tell the user.`)); break; }
    if (base && CODE_EXT.test(rel)) {
      const b = exportedSigs(base), c = exportedSigs(cur);
      for (const [name, sig] of b) if (c.has(name) && c.get(name) !== sig) {
        const n = importersOf(root, name, rel);
        if (n > 0) add('doi-chu-ky', 'canh_bao', 0, L(`Đổi chữ ký hàm ${name} (${clip(sig, 60)} → ${clip(c.get(name), 60)}) trong khi ${n} tệp khác đang dùng. Giữ nguyên kiểu trả về/tham số, hoặc sửa hết nơi gọi.`, `Signature of ${name} changed (${clip(sig, 60)} → ${clip(c.get(name), 60)}) while ${n} other files use it. Keep the parameters/return type, or update every caller.`));
      }
    }
  }
  // 7) Files growing too long.
  const n = cur.split('\n').length;
  if (cfg.tep_dai && n > cfg.tep_dai && CODE_EXT.test(rel) && !GENERATED.test(rel) && !isTest(rel) && lines.length > 0) add('tep-dai', 'nhac', 0, L(`${rel} dài ${n} dòng. Khi xong việc, tách theo chức năng để AI đọc ít hơn, sửa ít lỗi hơn.`, `${rel} is ${n} lines long. When done, split it by feature so the AI reads less and breaks less.`));
  // 8) New files that copy an existing name (Button2.tsx, button-copy.tsx…).
  if (!base && CODE_EXT.test(rel)) {
    const m = path.basename(rel).match(/^(.+?)([-_ ]?(copy|new|moi|v?\d+|old|backup|2))\.[^.]+$/i);
    if (m) {
      const stem = m[1].toLowerCase();
      const twin = listFiles(root, { max: 3000, ext: CODE_EXT }).find((r) => r !== rel && path.basename(r).replace(/\.[^.]+$/, '').toLowerCase() === stem);
      if (twin) add('tep-ban-sao', 'canh_bao', 0, L(`${rel} trông như bản sao của ${twin}. Sửa tệp có sẵn thay vì tạo bản mới.`, `${rel} looks like a copy of ${twin}. Edit the existing file instead of creating a new one.`));
    }
  }
  // 9) Deprecated APIs for the installed versions.
  if (cfg.api_loi_thoi) f.push(...checkDeprecated(rel, cur, lines, info).map((x) => ({ ...x, file: rel })));
  return f;
}

// ---------- Deprecated APIs (from each library's official upgrade guide) ----------
const inAppDir = (rel) => /(^|\/)(src\/)?app\//.test(rel);
const ROUTE_FILE = /(^|\/)(page|layout|route|default|template)\.[jt]sx?$/;
export function checkDeprecated(rel, cur, lines, info) {
  const out = [];
  if (!info) return out;
  const v = info.version;
  const hit = (re) => lines.find((l) => re.test(l.text));
  const add = (id, l, msg) => out.push({ id, sev: 'canh_bao', line: l?.no || 0, msg: `${l ? L(`Dòng ${l.no}: `, `Line ${l.no}: `) : ''}${msg}` });
  const next = v('next');
  if (atLeast(next, 13) && inAppDir(rel)) {
    // Source: Next.js docs "Migrating from Pages to App Router".
    let l;
    if ((l = hit(/from\s+['"]next\/router['"]/))) add('next-router', l, L('App Router dùng next/navigation (useRouter, usePathname, useSearchParams), không dùng next/router.', 'App Router uses next/navigation (useRouter, usePathname, useSearchParams), not next/router.'));
    if ((l = hit(/from\s+['"]next\/head['"]/))) add('next-head', l, L('App Router dùng export metadata / generateMetadata thay cho next/head.', 'App Router uses export metadata / generateMetadata instead of next/head.'));
    if ((l = hit(/export\s+(async\s+)?function\s+(getServerSideProps|getStaticProps|getStaticPaths)\b/))) add('next-gssp', l, L('App Router không chạy getServerSideProps/getStaticProps: lấy dữ liệu trực tiếp trong Server Component.', 'App Router never runs getServerSideProps/getStaticProps: fetch data directly in a Server Component.'));
  }
  if (atLeast(next, 15)) {
    // Source: Next.js 15 release notes, "Async Request APIs".
    let l;
    if (ROUTE_FILE.test(rel) && (l = hit(/\b(params|searchParams)\s*:\s*\{\s*[\w$]+\s*[?:]/))) add('next15-params', l, L(`Next ${next.raw}: params/searchParams là Promise. Khai kiểu Promise<{...}> và dùng await.`, `Next ${next.raw}: params/searchParams are Promises. Type them as Promise<{...}> and await them.`));
    if ((l = hit(/(?<!await\s)(?<!await\s\()\b(cookies|headers|draftMode)\(\)\.(get|set|has|getAll|delete)\b/))) add('next15-cookies', l, L(`Next ${next.raw}: cookies()/headers() là hàm async, dùng (await cookies()).get(...).`, `Next ${next.raw}: cookies()/headers() are async, use (await cookies()).get(...).`));
  }
  if (atLeast(v('tailwindcss'), 4) && /\.(css|scss)$/.test(rel)) {
    // Source: Tailwind CSS v4 upgrade guide.
    const l = hit(/@tailwind\s+(base|components|utilities)/);
    if (l) add('tailwind4', l, L('Tailwind v4: thay các dòng @tailwind bằng @import "tailwindcss";', 'Tailwind v4: replace the @tailwind lines with @import "tailwindcss";'));
  }
  {
    // Source: Supabase docs — auth-helpers is deprecated in favor of @supabase/ssr.
    const l = hit(/from\s+['"]@supabase\/auth-helpers-(nextjs|react|sveltekit|remix)['"]/);
    if (l) add('supabase-auth-helpers', l, L('Gói @supabase/auth-helpers đã ngừng phát triển; dùng @supabase/ssr (createServerClient / createBrowserClient).', '@supabase/auth-helpers is deprecated; use @supabase/ssr (createServerClient / createBrowserClient).'));
  }
  if (atLeast(v('@supabase/supabase-js'), 2)) {
    // Source: Supabase JS v2 migration guide.
    const l = hit(/\.auth\.(session|user)\(\)|\.auth\.signIn\(/);
    if (l) add('supabase-v2', l, L('supabase-js v2: dùng auth.getSession()/auth.getUser(), signInWithPassword/signInWithOAuth.', 'supabase-js v2: use auth.getSession()/auth.getUser(), signInWithPassword/signInWithOAuth.'));
  }
  if (atLeast(v('react-dom') || v('react'), 19)) {
    // Source: React 19 upgrade guide (ReactDOM.render and hydrate were removed).
    const l = hit(/\bReactDOM\.(render|hydrate)\s*\(|\bimport\s*\{[^}]*\b(render|hydrate)\b[^}]*\}\s*from\s*['"]react-dom['"]/);
    if (l) add('react19-render', l, L('React 19 đã gỡ ReactDOM.render/hydrate: dùng createRoot/hydrateRoot từ react-dom/client.', 'React 19 removed ReactDOM.render/hydrate: use createRoot/hydrateRoot from react-dom/client.'));
  }
  if (atLeast(v('openai'), 4)) {
    // Source: openai-node v4 migration guide.
    const l = hit(/new\s+(Configuration|OpenAIApi)\s*\(|\.createCompletion\s*\(|\.createChatCompletion\s*\(/);
    if (l) add('openai4', l, L('openai v4+: dùng const client = new OpenAI() và client.chat.completions.create(...).', 'openai v4+: use const client = new OpenAI() and client.chat.completions.create(...).'));
  }
  if (atLeast(v('express'), 5)) {
    // Source: Express 5 migration guide.
    let l;
    if ((l = hit(/\bapp\.del\s*\(|\breq\.param\s*\(/))) add('express5', l, L('Express 5 đã gỡ app.del()/req.param(): dùng app.delete() và req.params/req.query/req.body.', 'Express 5 removed app.del()/req.param(): use app.delete() and req.params/req.query/req.body.'));
    if ((l = hit(/\.(get|use|all|post|put|delete)\s*\(\s*['"]\*['"]/))) add('express5-wildcard', l, L("Express 5: ký tự '*' trong đường dẫn phải có tên, ví dụ '/*splat'.", "Express 5: a '*' in a route path needs a name, e.g. '/*splat'."));
  }
  if (atLeast(v('mongoose'), 7)) {
    // Source: Mongoose 7 migration guide (callbacks dropped).
    const l = hit(/\.(find|findOne|findById|save|updateOne|deleteOne|create|exec)\([^)]*function\s*\(\s*err/);
    if (l) add('mongoose7', l, L('Mongoose 7+ bỏ callback: dùng await.', 'Mongoose 7+ dropped callbacks: use await.'));
  }
  return out;
}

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

// Compare the commit the deployment publishes on the live website with the expected one.
const BUILD_RECEIPT = '/.well-known/123456-build.json';
const RECEIPT_LIMIT = 4096;
const fullCommit = (value) => typeof value === 'string' && [40, 64].includes(value.length) && !/[^a-f0-9]/i.test(value);

function releaseOrigin(input) {
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  const name = typeof input === 'string' && input.match(new RegExp('^https://((?:' + label + '\\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?)/?$', 'i'));
  if (!name || name[1].length > 253 || /\.(?:localhost|local|internal|arpa)$/i.test(name[1])) return null;
  return 'https://' + name[1].toLowerCase();
}

export async function verifyDeployment(origin, expected, fetchReceipt = fetch) {
  const site = releaseOrigin(origin);
  if (!site || !fullCommit(expected)) return { status: 'invalid_arguments' };
  const deadline = AbortSignal.timeout(5000);
  let response;
  try {
    response = await fetchReceipt(site + BUILD_RECEIPT, {
      method: 'GET', redirect: 'error', credentials: 'omit', cache: 'no-store',
      headers: { Accept: 'application/json' }, signal: deadline,
    });
    if (response.status !== 200) return { status: 'unavailable', http_status: response.status };
    if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '') ||
        Number(response.headers.get('content-length')) > RECEIPT_LIMIT || !response.body) {
      return { status: 'invalid_receipt' };
    }
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > RECEIPT_LIMIT) return { status: 'invalid_receipt' };
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    let receipt;
    try { receipt = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return { status: 'invalid_receipt' }; }
    if (!fullCommit(receipt?.revision)) return { status: 'invalid_receipt' };
    const revision = receipt.revision.toLowerCase();
    return { status: revision === expected.toLowerCase() ? 'matched' : 'mismatch', revision, expected: expected.toLowerCase() };
  } catch {
    return { status: 'unavailable' };
  } finally {
    if (response?.body) await response.body.cancel().catch(() => {});
  }
}

async function deploymentCommand(args) {
  const positional = args.filter((x) => x !== '--json');
  const result = positional.length === 2 ? await verifyDeployment(...positional) : { status: 'invalid_arguments' };
  const messages = {
    matched: L('Mã commit website công bố khớp với mã cần đối chiếu.', 'The commit published by the website matches the expected commit.'),
    mismatch: L('Website đang công bố một mã commit khác.', 'The website publishes a different commit.'),
    unavailable: L('Chưa đọc được tệp phiên bản trên website.', 'Could not read the version file on the website.'),
    invalid_receipt: L('Tệp phiên bản phải là JSON tối đa 4 KiB, có trường revision là mã commit đầy đủ.', 'The version file must be JSON of at most 4 KiB with a revision field holding the full commit hash.'),
    invalid_arguments: L('Cách dùng: deployment https://ten-mien-cua-ban <ma-commit-40-hoac-64-ky-tu-hex> [--json]', 'Usage: deployment https://your-domain <40-or-64-hex-commit> [--json]'),
  };
  if (args.includes('--json')) say(JSON.stringify(result));
  else say([messages[result.status], result.revision, result.http_status].filter(Boolean).join(' '));
  if (result.status !== 'matched') process.exitCode = 1;
}


// ======================= DUPLICATE CODE =======================
// Hash every window of 5 "meaningful" lines (comments dropped, strings → S, numbers → N). A matching window elsewhere = copied code.
const WIN = 5;
function normLine(l) {
  let t = l.replace(/\/\/.*$/, '').replace(/\/\*.*?\*\//g, '').trim();
  if (!t || t.length < 8 || /^(import|export\s+\{|export\s+\*|module\.exports\s*=\s*\{|[{}()[\];,]+|<\/?[A-Za-z.]*>?|\*|#)/.test(t) || /^[\w$.]+,?$/.test(t)) return '';
  t = t.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, 'S').replace(/\b\d+(\.\d+)?\b/g, 'N').replace(/\s+/g, ' ');
  return t;
}
const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); };
export function windows(src) {
  const sig = [];
  String(src).split('\n').forEach((l, i) => { const n = normLine(l); if (n) sig.push({ n, no: i + 1 }); });
  const out = [];
  for (let i = 0; i + WIN <= sig.length; i++) {
    const chunk = sig.slice(i, i + WIN);
    // Data tables and repetitive case/declaration lists look identical once strings/numbers are replaced; that is not copy-paste.
    if (new Set(chunk.map((x) => x.n)).size < 3) continue;
    out.push({ h: fnv(chunk.map((x) => x.n).join('\n')), from: chunk[0].no, to: chunk[WIN - 1].no, lines: chunk.map((x) => x.no) });
  }
  return out;
}
const indexPath = (root) => path.join(root, DIR, 'index.json');
export function loadIndex(root, { refresh = true } = {}) {
  const idx = readJson(indexPath(root), null) || { v: 1, files: {} };
  if (!refresh) return idx;
  const files = listFiles(root, { max: 5000, ext: CODE_EXT });
  const seen = new Set(files);
  let changed = false;
  for (const rel of files) {
    let st; try { st = fs.statSync(path.join(root, rel)); } catch { continue; }
    const e = idx.files[rel];
    if (e && e.m === Math.round(st.mtimeMs) && e.s === st.size) continue;
    const t = st.size < 400_000 ? readText(path.join(root, rel)) : null;
    idx.files[rel] = { m: Math.round(st.mtimeMs), s: st.size, w: t ? windows(t).map((w) => `${w.h}:${w.from}`) : [] };
    changed = true;
  }
  for (const rel of Object.keys(idx.files)) if (!seen.has(rel)) { delete idx.files[rel]; changed = true; }
  if (changed) { try { writeJson(indexPath(root), idx); } catch { /* ignore */ } }
  return idx;
}
// Newly added code in rel that duplicates existing code in another file (or elsewhere in the same file).
export function findDuplicates(root, rel, cur, added, idx) {
  if (noDupZone(rel)) return [];
  const addedNos = new Set(added.map((l) => l.no));
  const mine = windows(cur).filter((w) => { let k = 0; for (let n = w.from; n <= w.to; n++) if (addedNos.has(n)) k++; return k >= 3; });
  if (!mine.length) return [];
  const where = new Map();
  for (const [file, e] of Object.entries(idx.files)) if (!noDupZone(file)) for (const s of e.w) {
    const [h, line] = s.split(':');
    if (!where.has(h)) where.set(h, []);
    where.get(h).push({ file, line: Number(line) });
  }
  const hits = [];
  for (const w of mine) {
    // Same file: only count it when the two blocks don't overlap and the other block is not part of the newly added region.
    const other = (where.get(w.h) || []).find((o) => o.file !== rel || ((o.line > w.to || o.line < w.from - (w.to - w.from)) && !addedNos.has(o.line)));
    if (other) hits.push({ from: w.from, to: w.to, other });
  }
  // Merge adjacent windows into runs and take the longest. A single matching 5-line window can be coincidence:
  // require at least 2 adjacent windows (≥ 6 meaningful lines) before reporting.
  let best = [], run = [];
  for (const x of hits) { if (run.length && x.from > run[run.length - 1].to) run = []; run.push(x); if (run.length > best.length) best = run.slice(); }
  if (best.length < 2) return [];
  const h = best[0];
  const span = `${best[0].from}–${best[best.length - 1].to}`;
  return [{ id: 'code-trung', sev: 'canh_bao', file: rel, line: h.from, msg: L(`Đoạn mới (dòng ${span}) trùng với ${h.other.file}:${h.other.line}. Dùng lại hoặc tách thành hàm chung thay vì chép.`, `New code (lines ${span}) duplicates ${h.other.file}:${h.other.line}. Reuse it or extract a shared function instead of copying.`) }];
}

// ======================= NPM PACKAGES =======================
// Libraries that do the same job: if the project already has one, don't add another.
const SAME_JOB = [
  [L('xử lý ngày giờ', 'dates and times'), ['moment', 'dayjs', 'date-fns', 'luxon']],
  [L('gọi HTTP', 'HTTP requests'), ['axios', 'got', 'node-fetch', 'ky', 'superagent', 'cross-fetch']],
  [L('tiện ích mảng/đối tượng', 'array/object utilities'), ['lodash', 'underscore', 'ramda', 'lodash-es']],
  [L('tạo mã ngẫu nhiên', 'random IDs'), ['uuid', 'nanoid', 'cuid', 'shortid']],
  [L('quản lý state', 'state management'), ['redux', '@reduxjs/toolkit', 'zustand', 'jotai', 'recoil', 'mobx', 'valtio']],
  ['form', ['react-hook-form', 'formik', 'react-final-form']],
  [L('kiểm dữ liệu', 'validation'), ['zod', 'yup', 'joi', 'valibot', 'superstruct']],
  ['icon', ['react-icons', 'lucide-react', '@heroicons/react', '@tabler/icons-react', 'react-feather']],
  [L('thông báo toast', 'toasts'), ['react-hot-toast', 'react-toastify', 'sonner', 'notistack']],
  [L('biểu đồ', 'charts'), ['chart.js', 'recharts', '@nivo/core', 'apexcharts', 'echarts', 'victory']],
  [L('ghép className', 'className joining'), ['classnames', 'clsx']],
  [L('lấy dữ liệu phía client', 'client-side data fetching'), ['@tanstack/react-query', 'swr', 'react-query']],
  [L('hiệu ứng', 'animation'), ['framer-motion', 'motion', 'react-spring', 'gsap']],
  ['test', ['jest', 'vitest', 'mocha', 'ava']],
  ['ORM', ['prisma', '@prisma/client', 'drizzle-orm', 'typeorm', 'sequelize', 'mongoose', 'knex']],
  [L('băm mật khẩu', 'password hashing'), ['bcrypt', 'bcryptjs', 'argon2']],
  ['CSS-in-JS', ['styled-components', '@emotion/react', '@emotion/styled', '@stitches/react']],
];
const POPULAR = ['react', 'react-dom', 'next', 'vue', 'nuxt', 'svelte', 'vite', 'express', 'axios', 'lodash', 'moment', 'dayjs', 'zod', 'prisma', '@prisma/client', 'tailwindcss', 'typescript', 'eslint', 'prettier', 'jest', 'vitest', 'dotenv', 'cors', 'helmet', 'mongoose', 'stripe', 'openai', 'uuid', 'nanoid', 'bcrypt', 'bcryptjs', 'jsonwebtoken', 'nodemailer', 'socket.io', 'redux', 'zustand', 'swr', 'react-router', 'react-router-dom', 'framer-motion', 'clsx', 'classnames', 'sharp', 'multer', 'pg', 'mysql2', 'sqlite3', 'better-sqlite3', 'redis', 'ioredis', 'firebase', 'firebase-admin', '@supabase/supabase-js', '@supabase/ssr', 'date-fns', 'chart.js', 'recharts', 'react-hook-form', 'yup', 'formik', 'sass', 'postcss', 'autoprefixer', 'webpack', 'babel', 'commander', 'chalk', 'inquirer', 'yargs', 'cheerio', 'puppeteer', 'playwright', 'drizzle-orm', 'next-auth', 'lucide-react', 'react-icons', 'sonner', 'react-hot-toast', 'react-toastify', 'node-fetch', 'got', 'ws', 'body-parser', 'cookie-parser', 'express-session', 'passport', 'morgan', 'winston', 'pino', 'luxon', 'ramda', 'immer', 'graphql', 'apollo-server', '@apollo/client', 'three', 'gsap', 'expo', 'react-native'];
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function parseInstall(cmd) {
  const out = [];
  for (const seg of String(cmd).split(/&&|\|\||;/)) {
    const t = seg.trim().split(/\s+/);
    const i = t.findIndex((x, k) => /^(npm|pnpm|yarn|bun)$/.test(x) && /^(i|install|add)$/.test(t[k + 1] || ''));
    if (i < 0) continue;
    for (const x of t.slice(i + 2)) {
      if (!x || x.startsWith('-') || /^(\.|\/|file:|git\+|https?:|github:|workspace:)/.test(x)) continue;
      const name = x.startsWith('@') ? x.split('@').slice(0, 2).join('@') : x.split('@')[0];
      if (/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(name)) out.push(name.toLowerCase());
    }
  }
  return [...new Set(out)].slice(0, 6);
}
async function getJson(url, ms = 2500) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json' } }); return { status: r.status, data: r.ok ? await r.json() : null }; }
  catch { return { status: 0, data: null }; }
  finally { clearTimeout(timer); }
}
// Returns { deny: [...], notes: [...] }. Network errors never block.
export async function checkPackages(cmd, info, cfg, fetcher = getJson) {
  const res = { deny: [], notes: [] };
  if (!cfg.goi_npm) return res;
  const names = parseInstall(cmd);
  for (const name of names) {
    if (info.deps[name]) continue;
    const meta = await fetcher(`https://registry.npmjs.org/${name.replace('/', '%2f')}`);
    if (meta.status === 404) { res.deny.push(L(`Gói "${name}" không có trên npm: nhiều khả năng AI bịa tên. Tìm đúng tên trong tài liệu chính thức rồi cài.`, `Package "${name}" does not exist on npm: the name is most likely hallucinated. Find the right name in the official docs, then install.`)); continue; }
    if (meta.status !== 200 || !meta.data) continue;
    const near = POPULAR.find((p) => p !== name && name.length >= 4 && lev(p, name) <= 2 && !name.startsWith(p + '-'));
    if (near) {
      const dl = await fetcher(`https://api.npmjs.org/downloads/point/last-week/${name.replace('/', '%2f')}`);
      const weekly = dl.data?.downloads;
      if (typeof weekly === 'number' && weekly < 1000) { res.deny.push(L(`Gói "${name}" tên gần giống "${near}" nhưng chỉ ${weekly} lượt tải/tuần: dễ là gói giả mạo. Có phải ý là "${near}"?`, `Package "${name}" looks like "${near}" but has only ${weekly} downloads/week: likely a typosquat. Did you mean "${near}"?`)); continue; }
    }
    const latest = meta.data['dist-tags']?.latest;
    const dep = latest && meta.data.versions?.[latest]?.deprecated;
    if (dep) res.notes.push(L(`Gói "${name}" đã bị tác giả đánh dấu ngừng dùng: ${clip(dep, 140)}`, `Package "${name}" is deprecated by its author: ${clip(dep, 140)}`));
    const grp = SAME_JOB.find(([, list]) => list.includes(name));
    const have = grp && grp[1].filter((x) => x !== name && info.deps[x]);
    if (have && have.length) res.notes.push(L(`Dự án đã có ${have.join(', ')} để ${grp[0]}; cài thêm "${name}" là thừa. Dùng thư viện có sẵn, rồi gỡ "${name}".`, `The project already uses ${have.join(', ')} for ${grp[0]}; "${name}" is redundant. Use the existing library and uninstall "${name}".`));
  }
  return res;
}

// ======================= LOOP GUARD =======================
export function errorSignature(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const l = lines.find((x) => /(error|exception|failed|cannot|not found|undefined is not|is not a function|ERR!|FAIL\b|✗|×)/i.test(x));
  if (!l) return '';
  return l.replace(/(['"`]).*?\1/g, 'S').replace(/(\/|\\)[^\s:]+/g, 'P').replace(/\d+/g, 'N').replace(/\s+/g, ' ').slice(0, 140);
}
const responseText = (r) => (typeof r === 'string' ? r : JSON.stringify(r ?? '')).slice(-6000);
function failedResponse(r) {
  if (r && typeof r === 'object') {
    for (const k of ['exit_code', 'exitCode', 'returncode', 'status']) if (typeof r[k] === 'number') return r[k] !== 0;
    if (r.interrupted) return false;
  }
  return /(\bERR!|\bFAIL\b|Error:|failed|Traceback|exit code [1-9])/i.test(responseText(r));
}
export function trackShellResult(st, cmd, response) {
  if (!failedResponse(response)) return null;
  const sig = errorSignature(responseText(response));
  if (!sig) return null;
  const e = st.errors[sig] || { count: 0, lastSeq: -1, told: 0 };
  if (st.editSeq !== e.lastSeq) { e.count++; e.lastSeq = st.editSeq; }
  st.errors[sig] = e;
  if (e.count >= 3 && e.told < e.count && (e.count === 3 || e.count % 3 === 0)) {
    e.told = e.count;
    return { id: 'lap-loi', sev: 'canh_bao', msg: L(`Lỗi này lặp lại lần thứ ${e.count} sau các lần sửa: «${clip(sig, 90)}». Dừng sửa mò: tóm tắt các cách đã thử, gọi kham_loi (MCP 123456) để lấy hướng khác, hoặc hỏi người dùng.`, `The same error is back after ${e.count} rounds of edits: «${clip(sig, 90)}». Stop guessing: summarize what you tried, call diagnose_error (123456 MCP) for another angle, or ask the user.`) };
  }
  return null;
}

// ======================= TOKEN =======================
// Sum usage from the tool's session transcript (Claude Code and Codex write JSONL). Each message counts once.
export function transcriptTokens(file) {
  const txt = file ? readText(file, 200_000_000) : null;
  if (!txt) return null;
  const seen = new Set();
  const sum = { vao: 0, ra: 0, cache_doc: 0, cache_ghi: 0, tin: 0 };
  for (const line of txt.split('\n')) {
    if (!line.includes('tokens')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const msg = o.message || o.payload || o;
    const u = msg?.usage || o.usage || msg?.info?.total_token_usage;
    if (!u || typeof u !== 'object') continue;
    const id = msg?.id || o.uuid || line.length + ':' + (u.output_tokens || 0);
    if (seen.has(id)) continue;
    seen.add(id);
    sum.vao += u.input_tokens || 0; sum.ra += u.output_tokens || 0;
    sum.cache_doc += u.cache_read_input_tokens || u.cached_input_tokens || 0; sum.cache_ghi += u.cache_creation_input_tokens || 0;
    sum.tin++;
  }
  return sum.tin ? sum : null;
}


// ======================= HOOKS: normalize events from each tool =======================
const SHELL_TOOLS = /^(bash|exec|exec_command|shell|shell_command|run_shell_command|run_terminal_cmd|terminal)$/i;
const READ_TOOLS = /^(read|read_file|view|open_file|cat)$/i;
const EDIT_TOOLS = /^(edit|write|multiedit|notebookedit|apply_patch|write_file|replace|create_file|str_replace|str_replace_editor|edit_file|search_replace)$/i;
function patchPaths(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm)) out.push((m[1] || m[2]).trim());
  return out;
}
export function normalize(tool, event, inp) {
  const ev = String(event || inp.hook_event_name || '').toLowerCase();
  const name = String(inp.tool_name || '');
  const ti = inp.tool_input && typeof inp.tool_input === 'object' ? inp.tool_input : {};
  const kind = /^(pretooluse|beforetool|beforeshellexecution|beforereadfile)$/.test(ev) ? 'pre'
    : /^(posttooluse|aftertool|afterfileedit)$/.test(ev) ? 'post'
      : /^(stop|subagentstop|afteragent)$/.test(ev) ? 'stop' : 'other';
  const n = { tool, kind, ev, name, sessionId: inp.session_id || inp.conversation_id || '', transcript: inp.transcript_path || '', cwd: inp.cwd || (inp.workspace_roots || [])[0] || '',
    stopActive: !!inp.stop_hook_active || (inp.loop_count || 0) > 0, command: '', readPath: '', editPaths: [], response: inp.tool_response ?? inp.tool_output,
    isEdit: ev === 'afterfileedit' || /patch/i.test(name) || EDIT_TOOLS.test(name) };
  if (ev === 'beforeshellexecution') n.command = inp.command || '';
  else if (ev === 'beforereadfile') n.readPath = inp.file_path || '';
  else if (ev === 'afterfileedit') n.editPaths = [inp.file_path].filter(Boolean);
  else if (/patch/i.test(name)) n.editPaths = patchPaths(ti.command || ti.patch || ti.input || '');
  else if (SHELL_TOOLS.test(name) || (typeof ti.command === 'string' && !EDIT_TOOLS.test(name) && !READ_TOOLS.test(name))) n.command = ti.command || ti.cmd || '';
  else if (READ_TOOLS.test(name)) n.readPath = ti.file_path || ti.path || ti.absolute_path || '';
  else if (EDIT_TOOLS.test(name) || /^write$/i.test(name)) n.editPaths = [ti.file_path || ti.path || ti.target_file || ti.notebook_path].filter(Boolean);
  return n;
}
const relOf = (root, p) => { if (!p) return ''; const abs = path.isAbsolute(p) ? p : path.join(root, p); const r = posix(path.relative(root, abs)); return r.startsWith('..') ? '' : r; };

// ---------- Done check when the agent wants to stop ----------
export function detectChecks(root, cfg, info) {
  if (cfg.nghiem_thu.lenh?.length) return cfg.nghiem_thu.lenh.map((c) => ({ label: c, cmd: c }));
  const s = info.scripts;
  const run = (k) => ({ label: `${info.pm} run ${k}`, cmd: `${info.pm} run ${k}` });
  const out = [];
  const tc = s.typecheck ? 'typecheck' : s['type-check'] ? 'type-check' : s.tsc ? 'tsc' : '';
  if (tc) out.push(run(tc));
  else if (exists(path.join(root, 'tsconfig.json')) && exists(path.join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc'))) out.push({ label: 'tsc --noEmit', cmd: 'npx --no-install tsc --noEmit' });
  if (cfg.nghiem_thu.lint && s.lint) out.push(run('lint'));
  if (s.test && !/no test specified/i.test(s.test)) out.push({ label: `${info.pm} test`, cmd: `${info.pm} test` });
  if (cfg.nghiem_thu.build && s.build) out.push(run('build'));
  return out;
}
export function runChecks(root, checks, cfg) {
  const deadline = Date.now() + cfg.nghiem_thu.gioi_han_giay * 1000;
  for (const c of checks) {
    const left = deadline - Date.now();
    if (left <= 0) return { ok: false, status: 'unmeasured', label: c.label, tail: L('Đã hết thời gian trước khi chạy phép kiểm.', 'Ran out of time before the check could run.') };
    const r = spawnSync(c.cmd, { cwd: root, shell: true, encoding: 'utf8', timeout: left, env: { ...process.env, CI: '1', FORCE_COLOR: '0' }, maxBuffer: 16 * 1024 * 1024, windowsHide: true });
    if (r.error?.code === 'ETIMEDOUT') return { ok: false, status: 'unmeasured', label: c.label, tail: L('Lệnh kiểm tra hết thời gian, chưa có kết quả.', 'The check command timed out without a result.') };
    if (r.status !== 0) {
      const out = `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '');
      const lines = out.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
      const firstErr = Math.max(0, lines.findIndex((l) => /(error|fail|✗|×|expected|TS\d{4})/i.test(l)));
      return { ok: false, label: c.label, tail: lines.slice(firstErr, firstErr + 12).join('\n') };
    }
  }
  return { ok: true };
}

// Follows the owner's config: build only runs when done_check.build = true,
// and declared commands (done_check.commands) replace the auto-detected ones.
const requiredChecks = (root, cfg, info) => detectChecks(root, cfg, info);
function projectSource(rel) {
  if (/(^|\/)(?:\.[^/]+|node_modules|vendor|dist|build|coverage|docs?)\//.test(rel)) return false;
  return /\.(?:[cm]?[jt]sx?|[sp]?css|vue|svelte|astro|html?|py|php|go|rb|rs|sql|java|kt|swift|dart|cs|cpp|c)$/i.test(rel)
    || /(^|\/)package\.json$|^(?:src|app|lib|routes|public)\/.*\.json$/.test(rel);
}
function projectFileKey(root, files) {
  const hash = crypto.createHash('sha256');
  // Fingerprint changed bytes before reusing a successful local Stop. CI always reruns.
  for (const rel of [...new Set(files)].sort()) {
    const file = path.join(root, rel);
    hash.update(rel + '\0');
    if (!exists(file)) { hash.update('deleted\0'); continue; }
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.size <= 2_000_000) hash.update(fs.readFileSync(file));
    else hash.update([stat.size, stat.ctimeMs, stat.mtimeMs].join('/'));
    hash.update('\0');
  }
  return hash.digest('hex');
}
function checkProject(root, cfg, info, withProof = false) {
  const checks = requiredChecks(root, cfg, info);
  if (checks.length && Object.keys(info.deps).length && !exists(path.join(root, 'node_modules')) && !exists(path.join(root, '.pnp.cjs')))
    return { ok: false, status: 'unmeasured', label: 'dependencies', tail: L('Thiếu dependency của dự án để chạy build/test.', 'Project dependencies are missing, so build/test cannot run.') };
  const result = runChecks(root, checks, cfg);
  if (!result.ok) return { status: 'failed', ...result };
  if (!withProof && !cfg.nghiem_thu.lenh?.length && (!info.scripts.test || /no test specified/i.test(info.scripts.test)))
    return { ok: false, status: 'unmeasured', label: 'test', tail: L('Chưa có lệnh kiểm thử hành vi. Khai báo script test hoặc done_check.commands phù hợp với dự án.', 'No behavior test command yet. Add a test script or done_check.commands for this project.') };
  return { ok: true, status: 'passed', commands: checks.map((c) => c.label) };
}

// ---------- Handle one event ----------
// Returns { deny?, feedback?, block?, note? } — not yet formatted for a specific tool.
export async function handle(n, root, opts = {}) {
  const cfg = loadConfig(root);
  if (!cfg.bat) return {};
  const st = loadState(root, n.sessionId);
  const info = projectInfo(root);
  const out = {};
  const report = (f) => {
    // Each issue is reported once per session (saves tokens).
    const fresh = f.filter((x) => { const k = `${x.id}|${x.file || ''}|${x.line || 0}|${clip(x.msg, 50)}`; if (st.reported[k]) return false; st.reported[k] = 1; return true; });
    for (const x of fresh) { bump(st, x.id); logEvent(root, { su_kien: 'bao', id: x.id, muc: x.sev, tep: x.file || '' }); }
    return fresh;
  };
  try {
    if (n.kind === 'pre' && n.editPaths.length) {
      const hit = proofProtectedHit(root, n.editPaths.map((p) => relOf(root, p)).filter(Boolean));
      if (hit) {
        bump(st, 'chan-bo-cham'); logEvent(root, { su_kien: 'chan-bo-cham', tep: hit });
        out.deny = L(`123456 chặn sửa ${hit}: tệp này thuộc bộ chấm hoặc chính công cụ giám sát. AI không tự sửa để cho qua. Nếu thật sự cần đổi, nói rõ với người dùng; họ tự sửa rồi chạy node .123456/guard.mjs proof approve.`, `123456 blocked editing ${hit}: it belongs to the grader or to the guard itself. The AI must not edit it to pass. If it really needs to change, tell the user; they edit it and run node .123456/guard.mjs proof approve.`);
        return out;
      }
    }
    if (n.kind === 'pre' && n.command) {
      const guarded = proofProtectedCommand(root, n.command);
      if (guarded) {
        bump(st, 'chan-bo-cham'); logEvent(root, { su_kien: 'chan-bo-cham', lenh: clip(n.command, 200) });
        out.deny = guarded === 'proof approve'
          ? L('123456: chỉ chủ dự án được duyệt bộ chấm (proof approve), trong terminal của họ. Nhờ người dùng xem lại adapter/test rồi tự chạy lệnh này.', '123456: only the project owner may approve the grader (proof approve), in their own terminal. Ask the user to review the adapter/tests and run it themselves.')
          : L(`123456 chặn lệnh ghi vào ${guarded}: tệp thuộc bộ chấm đã khóa hoặc công cụ giám sát. Nếu cần đổi, để người dùng tự làm rồi chạy node .123456/guard.mjs proof approve.`, `123456 blocked a command writing to ${guarded}: it belongs to the locked grader or the guard. If it must change, the user does it and runs node .123456/guard.mjs proof approve.`);
        return out;
      }
      const bad = checkCommand(n.command, cfg);
      if (bad.length) { bump(st, 'chan-lenh'); logEvent(root, { su_kien: 'chan-lenh', lenh: clip(n.command, 200) }); out.deny = blockCommandText(bad); return out; }
      const sec = cfg.chan_doc_thua && shellReadsSecret(n.command);
      if (sec) { bump(st, 'chan-doc'); out.deny = L(`123456 chặn đọc ${sec}: tệp chứa khóa bí mật không nên vào ngữ cảnh AI.`, `123456 blocked reading ${sec}: files with secret keys must stay out of the AI context.`); return out; }
      if (parseInstall(n.command).length) {
        const pk = await checkPackages(n.command, info, cfg, opts.fetcher);
        if (pk.deny.length) { bump(st, 'chan-goi'); logEvent(root, { su_kien: 'chan-goi', lenh: clip(n.command, 200) }); out.deny = '123456: ' + pk.deny.join(' '); return out; }
        if (pk.notes.length) st.pending.push(...pk.notes);
      }
      return out;
    }
    if (n.kind === 'pre' && n.readPath) {
      const rel = relOf(root, n.readPath) || n.readPath;
      let size = 0; try { size = fs.statSync(path.isAbsolute(n.readPath) ? n.readPath : path.join(root, n.readPath)).size; } catch { /* no such file */ }
      const r = checkRead(rel, size, cfg);
      if (r) { bump(st, r.id); st.blockedReadBytes += size; logEvent(root, { su_kien: r.id, tep: rel, byte: size }); out.deny = r.msg; }
      return out;
    }
    if (n.kind === 'post') {
      const findings = [];
      if (n.command) {
        if (cfg.chong_lap) { const loop = trackShellResult(st, n.command, n.response); if (loop) findings.push(loop); }
      } else {
        let rels = n.editPaths.map((p) => relOf(root, p)).filter(Boolean);
        if (!n.isEdit) return out;
        if (!rels.length) rels = changedSince(root, st.lastScan);
        if (rels.length) { st.editSeq++; st.dirty = true; }
        const idx = cfg.trung_lap && rels.length ? loadIndex(root) : null;
        for (const rel of rels) {
          if (rel.startsWith(DIR + '/') || cfg.bo_qua.some((g) => rel.includes(g.replace(/\*+/g, '')))) continue;
          st.fileEdits[rel] = (st.fileEdits[rel] || 0) + 1;
          const abs = path.join(root, rel);
          const cur = exists(abs) ? readText(abs) : null;
          if (exists(abs) && cur === null) continue;
          const base = baseline(root, rel);
          const added = cur === null ? [] : addedLines(base, cur);
          if (cfg.soi_sau_sua) findings.push(...checkEdit({ root, rel, cur, base, added, cfg, info }));
          if (idx && cur !== null && added.length >= 3) findings.push(...findDuplicates(root, rel, cur, added, idx));
          if (st.fileEdits[rel] === 8) findings.push({ id: 'sua-mai-mot-tep', sev: 'nhac', file: rel, msg: L(`${rel} đã bị sửa 8 lần trong phiên này. Nếu đang sửa mò, dừng lại xác định nguyên nhân trước (kham_loi có thể giúp).`, `${rel} has been edited 8 times this session. If you are guessing, stop and find the cause first (diagnose_error can help).`) });
          if (cur !== null) saveSnap(root, rel, cur);
        }
        st.lastScan = Date.now();
      }
      const fresh = report(findings);
      const msgs = [...st.pending.splice(0), ...fresh.sort((a, b) => sevRank(b.sev) - sevRank(a.sev)).map((x) => x.msg)];
      if (msgs.length) out.feedback = formatFeedback(msgs);
      return out;
    }
    if (n.kind === 'stop') {
      const tk = transcriptTokens(n.transcript);
      if (tk) st.tokens = tk;
      if (!cfg.nghiem_thu.bat) return out;
      const recent = changedSince(root, st.lastScan);
      if (!st.dirty && recent.some((r) => !r.startsWith(DIR + '/'))) st.dirty = true;
      st.lastScan = Date.now();
      const localFiles = [...Object.keys(st.fileEdits), ...recent];
      // Policy: only block the agent from stopping on evidence of breakage (a failed check, broken tests/build)
      // or a changed locked grader. Missing tests or dependencies, timeouts and declaration tips
      // become a note for the user once per session, never an extra agent turn.
      const notes = [];
      const noteOnce = (key, text) => { const k = 'note|' + key; if (!st.reported[k]) { st.reported[k] = 1; notes.push(text); } };
      const finish = () => { if (notes.length && !out.block) out.note = notes.join('\n'); return out; };
      const blockOrNote = (signature, reason) => {
        const rounds = st.proofPending?.signature === signature ? st.proofPending.rounds + 1 : 1;
        st.proofPending = { signature, rounds };
        if (rounds > cfg.nghiem_thu.toi_da_vong) {
          out.note = L('123456: vẫn chưa qua sau ' + (rounds - 1) + ' lượt sửa, cho dừng để bạn xem lại. ', '123456: still failing after ' + (rounds - 1) + ' fix rounds, letting the agent stop so you can review. ') + reason;
          st.proofPending = null; st.dirty = false;
        } else out.block = L('123456: chưa xong — ', '123456: not done — ') + reason + L('\nSửa cho qua rồi mới báo xong (không sửa test hay bộ chấm để cho qua).', '\nMake it pass before reporting done (do not edit tests or the grader to get there).');
      };
      const useGit = git(root, ['rev-parse', '--is-inside-work-tree'])?.trim() === 'true';
      const proof = (useGit || st.dirty) ? proofReport(root, { touched: useGit ? [] : localFiles }) : { status: 'not_required', jobs: [], suggestions: [] };
      for (const sg of proof.suggestions || []) noteOnce('goi-y|' + sg.kind + '|' + sg.path,
        L(`123456 (gợi ý): ${sg.path} có vẻ là logic ${sg.kind === 'price' ? 'tính tiền' : 'đọc dữ liệu theo người dùng'}. Muốn guard kiểm bằng hành vi thật, khai báo trong .123456/proofs.json (lệnh proof).`, `123456 (tip): ${sg.path} looks like ${sg.kind === 'price' ? 'pricing' : 'per-user data access'} logic. To have the guard test its real behavior, declare it in .123456/proofs.json (proof command).`));
      if (proof.locked === false && proof.status !== 'not_required') noteOnce('chua-khoa', L('123456: bộ chấm chưa khóa — bạn chạy node .123456/guard.mjs proof approve để AI không tự sửa được adapter và test chuẩn.', '123456: the grader is not locked — run node .123456/guard.mjs proof approve so the AI cannot edit the adapter and reference tests.'));
      if (proof.status !== 'not_required') {
        const verified = proof.status === 'passed';
        const project = verified ? checkProject(root, cfg, info, true) : null;
        const ok = verified && project.ok;
        const status = ok ? 'passed' : verified ? project.status : proof.status;
        logEvent(root, { su_kien: 'proof', status });
        st.lastProof = { status, at: new Date().toISOString() };
        if (ok) {
          st.proofPending = null; st.stopRounds = 0; st.dirty = false;
          bump(st, 'nghiem-thu-qua');
          return finish();
        }
        if (proof.status === 'failed' || proof.integrity || project?.status === 'failed') {
          st.dirty = true;
          bump(st, 'nghiem-thu-hong');
          const reason = verified ? project.label + ': ' + clip(project.tail, 1200) : describeProof(proof, { suggestions: false });
          blockOrNote(sha(reason), reason);
          return finish();
        }
        st.dirty = false; st.proofPending = null;
        const why = verified ? project.label + ': ' + project.tail : describeProof(proof, { suggestions: false });
        noteOnce('chua-do|' + sha(why), L('123456: chưa đủ bằng chứng (không chặn) — ', '123456: not enough evidence (not blocking) — ') + clip(why, 600));
        return finish();
      }
      const tracked = useGit ? proofPaths(root, git(root, ['rev-parse', '--verify', 'HEAD']) ? 'HEAD' : emptyTree, false) : null;
      const files = (tracked || localFiles).filter(projectSource);
      if (!files.length) { st.dirty = false; return finish(); }
      const key = projectFileKey(root, [...files, 'package.json', DIR + '/config.json', 'node_modules', '.pnp.cjs', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock', 'bun.lockb']);
      if (st.lastProject?.key === key && st.lastProject.status !== 'failed') { st.dirty = false; return finish(); }
      const r = checkProject(root, cfg, info);
      st.lastProject = { key, status: r.status, at: new Date().toISOString(), ...(r.ok ? { commands: r.commands } : { label: r.label }) };
      logEvent(root, { su_kien: 'nghiem-thu', ok: r.ok, status: r.status, lenh: r.label || '' });
      if (r.ok) { st.dirty = false; st.stopRounds = 0; st.proofPending = null; bump(st, 'nghiem-thu-qua'); return finish(); }
      if (r.status !== 'failed') {
        st.dirty = false; st.proofPending = null;
        const ran = (requiredChecks(root, cfg, info).map((c) => c.label)).join(', ');
        noteOnce('chua-do|' + r.label, r.label === 'test'
          ? L('123456: dự án chưa có test tự động nên chưa kiểm được hành vi' + (ran ? ' (đã chạy: ' + ran + ')' : '') + '. Thêm script test để AI phải qua test trước khi báo xong.',
            '123456: the project has no automated tests, so behavior was not checked' + (ran ? ' (ran: ' + ran + ')' : '') + '. Add a test script so the AI must pass tests before reporting done.')
          : L('123456: chưa kiểm được (' + r.label + ') — ', '123456: could not check (' + r.label + ') — ') + clip(r.tail, 300));
        return finish();
      }
      st.dirty = true;
      bump(st, 'nghiem-thu-hong');
      const reason = '`' + r.label + '`' + L(' đang hỏng sau các thay đổi vừa rồi:\n', ' is failing after the latest changes:\n') + clip(r.tail, 1200);
      blockOrNote(sha(r.label + r.tail), reason);
      st.stopRounds = st.proofPending?.rounds || 0;
      return finish();
    }
    return out;
  } finally {
    saveState(root, st);
  }
}
const sevRank = (s) => ({ chan: 3, canh_bao: 2, nhac: 1 })[s] || 0;
function formatFeedback(msgs) {
  const top = msgs.slice(0, 3);
  return `${L('123456 soi bản sửa', '123456 edit review')}:\n- ${top.join('\n- ')}${msgs.length > 3 ? L(`\n(+${msgs.length - 3} điểm khác, xem: node .123456/guard.mjs report)`, `\n(+${msgs.length - 3} more, see: node .123456/guard.mjs report)`) : ''}`;
}

// ---------- Format the response for each tool ----------
export function respond(tool, n, r) {
  const ev = n.ev;
  const json = (o) => ({ stdout: JSON.stringify(o), code: 0 });
  if (tool === 'cursor') {
    if (ev === 'beforeshellexecution') return json(r.deny ? { permission: 'deny', user_message: r.deny, agent_message: r.deny } : { permission: 'allow' });
    if (ev === 'beforereadfile') return json(r.deny ? { permission: 'deny', user_message: r.deny } : { permission: 'allow' });
    if (ev === 'pretooluse') return json(r.deny ? { permission: 'deny', user_message: r.deny, agent_message: r.deny } : { permission: 'allow' });
    if (ev === 'posttooluse') return json(r.feedback ? { additional_context: r.feedback } : {});
    if (ev === 'stop') return json(r.block ? { followup_message: r.block } : {});
    return json({});
  }
  if (r.deny) return { stderr: r.deny, code: 2 };
  if (tool === 'codex') {
    if (r.feedback) return json({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: r.feedback } });
    if (r.block) return json({ decision: 'block', reason: r.block });
    if (r.note) return json({ systemMessage: r.note });
    return { code: 0 };
  }
  if (tool === 'gemini') {
    if (r.feedback) return json({ hookSpecificOutput: { hookEventName: 'AfterTool', additionalContext: r.feedback } });
    if (r.block) return json({ decision: 'deny', reason: r.block });
    if (r.note) return json({ systemMessage: r.note });
    return { code: 0 };
  }
  // claude (Devin/Windsurf read .claude/settings.json in the same format)
  if (r.feedback) return json({ decision: 'block', reason: r.feedback });
  if (r.block) return json({ decision: 'block', reason: r.block });
  if (r.note) return json({ systemMessage: r.note });
  return { code: 0 };
}

export async function hookMain(tool, event, raw, opts = {}) {
  let inp = {};
  try { inp = raw ? JSON.parse(raw) : {}; } catch { inp = {}; }
  const n = normalize(tool, event, inp);
  const root = findRoot(opts.root || n.cwd || process.cwd());
  setLang(root);
  // Running from the Claude Code plugin: only act inside a project (git/package.json/.123456) and step aside
  // when the project has its own install, so nothing runs twice.
  if (opts.plugin) {
    const isProject = [DIR, '.git', 'package.json'].some((x) => exists(path.join(root, x)));
    const local = readText(path.join(root, '.claude', 'settings.json')) || '';
    if (!isProject || /\.123456[\\/](guard|giam-sat)\.mjs/.test(local)) return respond(tool, n, {});
  }
  let r = {};
  try { r = await handle(n, root, opts); } catch (e) { logEvent(root, { su_kien: 'loi-giam-sat', loi: clip(e.message, 200) }); r = n.kind === 'stop' ? { note: L('123456: công cụ giám sát gặp lỗi khi kiểm tra nên đã cho dừng. Chạy node .123456/guard.mjs proof --json để xem lại.', '123456: the guard hit an error while checking, so it let the agent stop. Run node .123456/guard.mjs proof --json to review.') } : {}; }
  return respond(tool, n, r);
}


// ======================= INSTALL / UNINSTALL HOOKS =======================
const MARK = /\.123456[\\/](guard|giam-sat)\.mjs/; // giam-sat.mjs: old file name (v128), replaced on reinstall
const nodeCmd = (prefix, tool, ev) => `node "${prefix}/.123456/guard.mjs" hook ${tool} ${ev}`;
const TOOL_SPECS = {
  claude: {
    file: '.claude/settings.json', label: L('Claude Code (và Devin/Windsurf đọc chung tệp này)', 'Claude Code (Devin/Windsurf read the same file)'),
    entries: () => {
      const c = (ev) => nodeCmd('${CLAUDE_PROJECT_DIR:-.}', 'claude', ev);
      return { PreToolUse: [{ matcher: '', hooks: [{ type: 'command', command: c('PreToolUse'), timeout: 30 }] }],
        PostToolUse: [{ matcher: '', hooks: [{ type: 'command', command: c('PostToolUse'), timeout: 60 }] }],
        Stop: [{ hooks: [{ type: 'command', command: c('Stop'), timeout: 600 }] }] };
    },
  },
  codex: {
    file: '.codex/hooks.json', label: 'Codex',
    entries: () => {
      const h = (ev, timeout, statusMessage) => ({ type: 'command', command: nodeCmd('$(git rev-parse --show-toplevel 2>/dev/null || pwd)', 'codex', ev), commandWindows: `node .123456\\guard.mjs hook codex ${ev}`, timeout, statusMessage });
      return { PreToolUse: [{ matcher: 'Bash|apply_patch|Edit|Write', hooks: [h('PreToolUse', 30, L('123456 kiểm lệnh', '123456 command check'))] }],
        PostToolUse: [{ matcher: 'Bash|apply_patch|Edit|Write', hooks: [h('PostToolUse', 60, L('123456 soi bản sửa', '123456 edit review'))] }],
        Stop: [{ hooks: [h('Stop', 600, L('123456 nghiệm thu', '123456 done check'))] }] };
    },
  },
  cursor: {
    file: '.cursor/hooks.json', label: 'Cursor', flat: true,
    entries: () => {
      const c = (ev) => `node .123456/guard.mjs hook cursor ${ev}`;
      return { beforeShellExecution: [{ command: c('beforeShellExecution'), timeout: 30 }],
        beforeReadFile: [{ command: c('beforeReadFile'), timeout: 10 }],
        postToolUse: [{ command: c('postToolUse'), matcher: 'Write|Shell', timeout: 60 }],
        stop: [{ command: c('stop'), timeout: 600, loop_limit: 3 }] };
    },
  },
  gemini: {
    file: '.gemini/settings.json', label: 'Gemini CLI',
    entries: () => {
      const h = (ev, name, timeout) => ({ name, type: 'command', command: nodeCmd('${GEMINI_PROJECT_DIR:-.}', 'gemini', ev), timeout });
      return { BeforeTool: [{ matcher: 'run_shell_command|read_file', hooks: [h('BeforeTool', '123456-truoc', 30000)] }],
        AfterTool: [{ matcher: 'write_file|replace|run_shell_command', hooks: [h('AfterTool', '123456-sau', 60000)] }],
        AfterAgent: [{ matcher: '*', hooks: [h('AfterAgent', '123456-nghiem-thu', 600000)] }] };
    },
  },
};
function stripOurs(hooks, flat) {
  for (const ev of Object.keys(hooks || {})) {
    if (!Array.isArray(hooks[ev])) continue;
    if (flat) hooks[ev] = hooks[ev].filter((e) => !MARK.test(e.command || ''));
    else hooks[ev] = hooks[ev].map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !MARK.test(h.command || '')) })).filter((g) => (g.hooks || []).length);
    if (!hooks[ev].length) delete hooks[ev];
  }
  return hooks;
}
function editHookFile(root, spec, install) {
  const f = path.join(root, spec.file);
  const cur = exists(f) ? readJson(f, undefined) : {};
  if (cur === undefined) return L(`bỏ qua ${spec.file} (tệp JSON đang lỗi cú pháp, không dám sửa)`, `skipped ${spec.file} (invalid JSON, left untouched)`);
  const o = cur || {};
  o.hooks = stripOurs(o.hooks || {}, spec.flat);
  if (install) {
    if (spec.flat && !o.version) o.version = 1;
    for (const [ev, arr] of Object.entries(spec.entries())) o.hooks[ev] = [...(o.hooks[ev] || []), ...arr];
  }
  if (!install && !Object.keys(o.hooks).length) delete o.hooks;
  writeJson(f, o);
  return spec.file;
}
function onPath(bin) {
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.ps1', ''] : [''];
  return String(process.env.PATH || '').split(path.delimiter).some((d) => d && exts.some((e) => exists(path.join(d, bin + e))));
}
export function detectTools(root) {
  const t = [];
  if (exists(path.join(root, '.claude')) || exists(path.join(root, 'CLAUDE.md')) || onPath('claude')) t.push('claude');
  if (exists(path.join(root, '.codex')) || onPath('codex')) t.push('codex');
  if (exists(path.join(root, '.cursor')) || onPath('cursor') || onPath('cursor-agent')) t.push('cursor');
  if (exists(path.join(root, '.gemini')) || exists(path.join(root, 'GEMINI.md')) || onPath('gemini')) t.push('gemini');
  return t.length ? t : ['claude', 'codex', 'cursor'];
}
const PRE_LINE = 'node .123456/guard.mjs pre-commit || exit 1';
function preCommitFile(root) {
  if (exists(path.join(root, '.husky'))) return path.join(root, '.husky', 'pre-commit');
  const hp = (git(root, ['config', '--get', 'core.hooksPath']) || '').trim();
  if (hp) return path.join(root, hp, 'pre-commit');
  return exists(path.join(root, '.git')) ? path.join(root, '.git', 'hooks', 'pre-commit') : '';
}
function editPreCommit(root, install) {
  const f = preCommitFile(root);
  if (!f) return '';
  let t = exists(f) ? fs.readFileSync(f, 'utf8') : '';
  t = t.split('\n').filter((l) => !MARK.test(l)).join('\n');
  if (install) {
    if (!t.trim()) t = '#!/bin/sh\n';
    const lines = t.split('\n');
    const at = lines[0].startsWith('#!') ? 1 : 0;
    lines.splice(at, 0, PRE_LINE);
    t = lines.join('\n');
  }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, t.endsWith('\n') ? t : t + '\n');
  try { fs.chmodSync(f, 0o755); } catch { /* Windows */ }
  return posix(path.relative(root, f));
}
const GI_BLOCK = ['# 123456 guard (dữ liệu cục bộ)', '.123456/state.json', '.123456/log.jsonl*', '.123456/index.json', '.123456/snap/', '.123456/*.tmp', '.123456/health.json'];
function editGitignore(root) {
  const f = path.join(root, '.gitignore');
  const t = exists(f) ? fs.readFileSync(f, 'utf8') : '';
  const have = new Set(t.split(/\r?\n/).map((l) => l.trim()));
  const miss = GI_BLOCK.slice(1).filter((l) => !have.has(l));
  if (!miss.length) return;
  fs.writeFileSync(f, (t && !t.endsWith('\n') ? t + '\n' : t) + (have.has(GI_BLOCK[0]) ? miss : [GI_BLOCK[0], ...miss]).join('\n') + '\n');
}
export function install(root, tools, language = '') {
  const dest = path.join(root, DIR, 'guard.mjs');
  try { fs.rmSync(path.join(root, DIR, 'giam-sat.mjs'), { force: true }); } catch { /* old name */ }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (path.resolve(SELF) !== path.resolve(dest)) fs.copyFileSync(SELF, dest);
  const cfgFile = path.join(root, DIR, 'config.json');
  // Message language: --lang=en|vi, otherwise the current one (GUARD_LANG, existing config or system locale).
  if (!exists(cfgFile)) writeJson(cfgFile, { language: language || lang(), ...configForFile() });
  else if (language) { const c = readJsonc(cfgFile, null); if (c) writeJson(cfgFile, { ...c, language }); }
  const done = tools.map((t) => `${TOOL_SPECS[t].label}: ${editHookFile(root, TOOL_SPECS[t], true)}`);
  const pc = editPreCommit(root, true);
  editGitignore(root);
  return { tools, files: done, preCommit: pc };
}
export function uninstall(root) {
  const done = Object.values(TOOL_SPECS).filter((s) => exists(path.join(root, s.file))).map((s) => editHookFile(root, s, false));
  const pc = exists(preCommitFile(root) || '\0') ? editPreCommit(root, false) : '';
  return { files: done, preCommit: pc };
}

// ======================= PRE-COMMIT AND CI =======================
const SECURITY_IDS = new Set(['lo-khoa', 'lo-service-role', 'bien-cong-khai-bi-mat', 'service-role-client', 'ai-key-trinh-duyet', 'tat-rls', 'policy-mo', 'grant-anon', 'bang-chua-rls', 'sql-noi-chuoi', 'xss-html', 'tat-tls', 'eval', 'webhook-body', 'cors-mo']);
function reviewChanges(root, items) {
  const cfg = loadConfig(root);
  const info = projectInfo(root);
  const all = [];
  for (const { rel, cur, base } of items) {
    if (rel.startsWith(DIR + '/') || !SRC_EXT.test(rel) && !isEnvFile(rel)) continue;
    const added = cur === null ? [] : addedLines(base, cur);
    all.push(...checkEdit({ root, rel, cur, base, added, cfg, info }));
  }
  return all;
}
export function preCommit(root) {
  const names = (git(root, ['diff', '--cached', '--name-only', '--diff-filter=ACMRD']) || '').split('\n').filter(Boolean);
  const items = names.map((rel) => ({ rel, cur: git(root, ['show', `:${rel}`]), base: git(root, ['show', `HEAD:${rel}`]) || '' }));
  const f = reviewChanges(root, items);
  const stop = f.filter((x) => x.sev === 'chan');
  return { findings: f, blocked: stop.length > 0 };
}
function ciProofBase(root) {
  const provided = process.env.GUARD_BASE_SHA;
  if (provided) {
    if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(provided)) throw new Error(L('GUARD_BASE_SHA không hợp lệ.', 'Invalid GUARD_BASE_SHA.'));
    return provided;
  }
  if (process.env.GITHUB_BASE_REF) {
    const base = git(root, ['merge-base', 'HEAD', 'refs/remotes/origin/' + process.env.GITHUB_BASE_REF]);
    if (!base) throw new Error(L('Thiếu mốc nhánh đích trong checkout CI.', 'The CI checkout has no base branch commit.'));
    return base.trim();
  }
  return git(root, ['rev-parse', '--verify', 'HEAD~1']) ? 'HEAD~1' : emptyTree;
}
export function ciReview(root) {
  const baseRef = ciProofBase(root);
  const names = proofPaths(root, baseRef, true);
  if (!names) throw new Error(L('Không đọc được mốc so sánh Git của CI.', 'Cannot read the CI Git comparison base.'));
  const items = names.map((rel) => ({ rel, cur: exists(path.join(root, rel)) ? readText(path.join(root, rel)) : null, base: baseRef ? git(root, ['show', `${baseRef}:${rel}`]) || '' : '' }));
  return reviewChanges(root, items);
}

// ======================= HEALTH CHECK =======================
// Files the framework loads by itself (nobody imports them): Next.js app router and metadata routes, Remix/React Router, TanStack Router, configs.
const ENTRY = /(^|\/)(page|layout|route|loading|error|not-found|template|default|middleware|instrumentation|global-error|robots|sitemap|manifest|opengraph-image|twitter-image|icon|apple-icon)\.[jt]sx?$|(^|\/)(entry\.(client|server)|root)\.[jt]sx?$|(^|\/)(app\/)?routes\/|(^|\/)\.[\w-]*rc\.[cm]?js$|\.(stories|story)\.[jt]sx?$|(^|\/)components\/ui\/|(^|\/)pages\/|(^|\/)(src\/)?(main|index|App|app|server)\.[cm]?[jt]sx?$|\.config\.[cm]?[jt]s$|\.d\.ts$|(^|\/)(scripts|public|supabase\/functions|api)\//;
const IMPLICIT_DEP = /^(@types\/|typescript$|eslint|@eslint\/|prettier|tailwindcss$|@tailwindcss\/|postcss|autoprefixer$|next$|react-dom$|vite$|@vitejs\/|sass$|husky$|lint-staged$|ts-node$|tsx$|nodemon$|concurrently$|cross-env$|rimraf$|@next\/|vitest$|jest$|@testing-library\/|jsdom$|supabase$|prisma$|drizzle-kit$|wrangler$|vercel$|dotenv-cli$|@playwright\/test$|playwright$|cypress$|tsup$|esbuild$|turbo$|@biomejs\/)/;
// Import aliases (@/…, ~/…) from the NEAREST tsconfig/jsconfig of each file (multi-folder projects such as frontend/, apps/web/).
// tsconfig often has comments (JSONC) and "extends": both are handled.
const aliasCache = new Map();
function aliasesAt(root, dirRel) {
  if (aliasCache.has(root + '|' + dirRel)) return aliasCache.get(root + '|' + dirRel);
  let out = null;
  for (const name of ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json']) {
    const file = path.join(root, dirRel, name);
    let ts = readJsonc(file, null);
    if (!ts) continue;
    for (let i = 0; i < 3 && ts && !ts.compilerOptions?.paths && typeof ts.extends === 'string' && ts.extends.startsWith('.'); i++) {
      const up = readJsonc(path.join(path.dirname(file), ts.extends.endsWith('.json') ? ts.extends : ts.extends + '.json'), null);
      if (!up) break; ts = { ...up, ...ts, compilerOptions: { ...(up.compilerOptions || {}), ...(ts.compilerOptions || {}) } };
    }
    if (!ts?.compilerOptions?.paths && name === 'tsconfig.json') {
      const refs = (ts?.references || []).map((r) => readJsonc(path.join(root, dirRel, r.path?.endsWith('.json') ? r.path : (r.path || '') + '/tsconfig.json'), null)).filter(Boolean);
      const withPaths = refs.find((r) => r.compilerOptions?.paths); if (withPaths) ts = withPaths;
    }
    const base = path.join(dirRel, ts?.compilerOptions?.baseUrl || '.');
    out = Object.entries(ts?.compilerOptions?.paths || {}).map(([k, v]) => [k.replace(/\*$/, ''), path.join(base, String(v[0] || '').replace(/\*$/, ''))]);
    if (out.length) break;
  }
  if (!out?.length) out = dirRel && dirRel !== '.' ? aliasesAt(root, path.dirname(dirRel) === dirRel ? '.' : path.dirname(dirRel)) : [];
  aliasCache.set(root + '|' + dirRel, out);
  return out;
}
const tsAliases = (root) => ({ root, at: (from) => aliasesAt(root, path.dirname(from)) });
function resolveImport(root, from, spec, aliases) {
  let p = null;
  if (spec.startsWith('.')) p = path.join(path.dirname(from), spec);
  else for (const [k, v] of (aliases?.at ? aliases.at(from) : aliases || [])) if (k && spec.startsWith(k)) { p = path.join(v, spec.slice(k.length)); break; }
  if (!p) return null;
  for (const e of ['', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']) {
    const cand = posix(path.normalize(p + e));
    if (exists(path.join(root, cand)) && fs.statSync(path.join(root, cand)).isFile()) return cand;
  }
  return null;
}
const IMPORT_RE = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|require\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
async function registryAudit(info, max = 40) {
  const names = Object.keys(info.deps).slice(0, max);
  const out = { ngung: [], cu_major: [] };
  let i = 0;
  const worker = async () => {
    while (i < names.length) {
      const name = names[i++];
      const r = await getJson(`https://registry.npmjs.org/${name.replace('/', '%2f')}`, 4000);
      if (!r.data) continue;
      const v = info.version(name);
      const latest = r.data['dist-tags']?.latest;
      const inst = v?.raw && r.data.versions?.[v.raw] ? v.raw : latest;
      const dep = r.data.versions?.[inst]?.deprecated;
      if (dep) out.ngung.push({ goi: name, ly_do: clip(dep, 120) });
      const lm = Number(String(latest || '').split('.')[0]);
      if (v && lm && lm - v.major >= 1) out.cu_major.push({ goi: name, dang_dung: v.raw, moi_nhat: latest });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return out;
}
export async function healthCheck(root, { network = false } = {}) {
  const cfg = loadConfig(root);
  const info = projectInfo(root);
  const files = listFiles(root, { max: 5000 });
  const code = files.filter((f) => CODE_EXT.test(f));
  const texts = new Map();
  for (const f of files) { const t = readText(path.join(root, f), 600_000); if (t !== null) texts.set(f, t); }
  let lines = 0; const big = [];
  for (const f of code) { const n = (texts.get(f) || '').split('\n').length; lines += n; if (n > cfg.tep_dai) big.push({ tep: f, dong: n }); }
  big.sort((a, b) => b.dong - a.dong);
  // Duplication
  const where = new Map(); let sigLines = 0; const dupLines = new Set();
  // Generated code (Supabase types, OpenAPI clients, *.gen.*), tests and stories are excluded: duplication there is normal.
  const dupCode = code.filter((f) => !noDupZone(f));
  for (const f of dupCode) for (const w of windows(texts.get(f) || '')) { if (!where.has(w.h)) where.set(w.h, []); where.get(w.h).push({ f, w }); }
  const pairs = new Map();
  // Drop "duplicates" caused by overlapping windows in one file (repetitive case lists/arrays).
  const realDup = (arr) => arr.some((a, i) => arr.some((b, j) => j > i && (a.f !== b.f || b.w.from > a.w.to || a.w.from > b.w.to)));
  for (const [h, arr] of where) if (arr.length > 1 && !realDup(arr)) where.delete(h);
  for (const arr of where.values()) if (arr.length > 1) for (const { f, w } of arr) for (const n of w.lines) dupLines.add(f + ':' + n);
  for (const arr of where.values()) if (arr.length > 1) { const k = [arr[0].f + ':' + arr[0].w.from, arr[1].f + ':' + arr[1].w.from].join(' ↔ '); const key = arr[0].f + '|' + arr[1].f; if (!pairs.has(key)) pairs.set(key, k); }
  for (const f of dupCode) sigLines += (texts.get(f) || '').split('\n').filter((l) => normLine(l)).length;
  const dupPct = sigLines ? Math.round((dupLines.size / sigLines) * 1000) / 10 : 0;
  // Unused files and packages
  const aliases = tsAliases(root);
  const used = new Set(); const usedSpecs = new Set();
  for (const f of code) for (const m of (texts.get(f) || '').matchAll(IMPORT_RE)) {
    const spec = m[1] || m[2] || m[3] || m[4];
    usedSpecs.add(spec);
    const r = resolveImport(root, f, spec, aliases);
    if (r) used.add(r);
  }
  const pkgStrings = JSON.stringify(info.pkg.scripts || {}) + JSON.stringify(info.pkg.main || '') + JSON.stringify(info.pkg.bin || '');
  const unusedFiles = code.filter((f) => !used.has(f) && !ENTRY.test(f) && !isTest(f) && !pkgStrings.includes(path.basename(f)));
  // Packages loaded only from CSS (@import "tw-animate-css", @plugin) or config files count as used.
  const styleText = files.filter((f) => /\.(css|scss|sass|less|pcss)$/.test(f) && !f.includes('node_modules')).slice(0, 200).map((f) => readText(path.join(root, f), 300_000) || '').join('\n');
  const configText = files.filter((f) => /config|\.eslintrc|babel/.test(f)).map((f) => texts.get(f) || readText(path.join(root, f), 300_000) || '').join('\n') + styleText + pkgStrings;
  const unusedDeps = Object.keys(info.pkg.dependencies || {}).filter((d) => !IMPLICIT_DEP.test(d) && ![...usedSpecs].some((s) => s === d || s.startsWith(d + '/')) && !configText.includes(d));
  // Tests and main flows
  const tests = files.filter(isTest);
  const testText = tests.map((f) => texts.get(f) || '').join('\n');
  const flows = [[L('đăng nhập', 'login'), /(login|signin|sign-in|dang-nhap|auth)/i], [L('thanh toán', 'payment'), /(checkout|payment|stripe|vnpay|momo|payos|thanh-toan)/i]]
    .filter(([, re]) => code.some((f) => re.test(f) || re.test((texts.get(f) || '').slice(0, 4000))))
    .map(([name, re]) => ({ luong: name, co_test: re.test(testText) }));
  // Security + deprecated APIs
  const sec = []; const old = []; let ignores = 0; let anys = 0;
  for (const [f, t] of texts) {
    if (!SRC_EXT.test(f) || isTest(f)) continue;
    const added = t.split('\n').map((text, i) => ({ no: i + 1, text }));
    for (const x of checkEdit({ root, rel: f, cur: t, base: '', added, cfg: { ...cfg, tep_dai: 0 }, info })) {
      if (SECURITY_IDS.has(x.id)) sec.push(x);
      else if (/^(next|tailwind|supabase|react19|openai|express|mongoose)/.test(x.id)) old.push(x);
    }
    ignores += (t.match(/@ts-(ignore|nocheck)/g) || []).length;
    anys += (t.match(/(:\s*any\b|\bas\s+any\b)/g) || []).length;
  }
  const reg = network ? await registryAudit(info) : null;
  // Score
  let score = 100;
  const crit = sec.filter((x) => x.sev === 'chan').length;
  score -= Math.min(50, crit * 25) + Math.min(20, sec.length - crit) * 2;
  score -= Math.min(15, Math.max(0, dupPct - 10) * 1.5);
  score -= Math.min(10, big.length * 2);
  if (!tests.length && code.length > 5) score -= 15;
  score -= flows.filter((x) => !x.co_test).length * 5;
  score -= Math.min(5, unusedDeps.length);
  score -= Math.min(10, old.length * 2);
  if (reg) score -= Math.min(9, reg.ngung.length * 3);
  score = Math.max(0, Math.round(score));
  const grade = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : 'F';
  const checks = detectChecks(root, cfg, info).map((c) => c.label).join(', ') || L('build/test của dự án', 'the project build/tests');
  const plan = [];
  for (const x of sec.slice(0, 5)) plan.push({ viec: 'bao_mat', muc: x.sev, mo_ta: `${x.file}${x.line ? ':' + x.line : ''} — ${x.msg}`, prompt: L(`Sửa lỗ hổng sau, giữ nguyên tính năng: ${x.msg} (tệp ${x.file}). Sau đó chạy ${checks}.`, `Fix this vulnerability without changing features: ${x.msg} (file ${x.file}). Then run ${checks}.`) });
  for (const fl of flows.filter((x) => !x.co_test)) plan.push({ viec: 'luoi_test', mo_ta: L(`Luồng ${fl.luong} chưa có test`, `No tests for the ${fl.luong} flow`), prompt: L(`Viết 2–3 test khói cho luồng ${fl.luong} (trường hợp đúng và một trường hợp lỗi) trước khi dọn code. Không sửa mã ứng dụng ở bước này.`, `Write 2–3 smoke tests for the ${fl.luong} flow (a happy path and one failure case) before cleaning up. Do not change app code in this step.`) });
  for (const x of old.slice(0, 5)) plan.push({ viec: 'api_loi_thoi', mo_ta: `${x.file}:${x.line} — ${x.msg}`, prompt: L(`${x.msg} Sửa ở ${x.file}, rồi chạy ${checks}.`, `${x.msg} Fix it in ${x.file}, then run ${checks}.`) });
  for (const p of [...pairs.values()].slice(0, 5)) plan.push({ viec: 'code_trung', mo_ta: L(`Đoạn trùng: ${p}`, `Duplicate: ${p}`), prompt: L(`Hai đoạn ${p} gần như giống nhau. Gom thành một hàm dùng chung, thay hai chỗ bằng lời gọi hàm đó, không đổi hành vi. Chạy ${checks}.`, `The blocks ${p} are nearly identical. Extract one shared function, call it from both places, keep behavior unchanged. Run ${checks}.`) });
  for (const b of big.slice(0, 3)) plan.push({ viec: 'tach_tep', mo_ta: L(`${b.tep} dài ${b.dong} dòng`, `${b.tep} is ${b.dong} lines long`), prompt: L(`Tách ${b.tep} thành các tệp nhỏ theo chức năng, giữ nguyên export công khai để nơi khác không phải sửa. Chạy ${checks}.`, `Split ${b.tep} into smaller files by feature, keeping the public exports so other files need no changes. Run ${checks}.`) });
  if (unusedDeps.length) plan.push({ viec: 'goi_thua', mo_ta: L(`Có thể không dùng: ${unusedDeps.slice(0, 8).join(', ')}`, `Possibly unused: ${unusedDeps.slice(0, 8).join(', ')}`), prompt: L(`Kiểm các gói sau có còn dùng không (tìm trong mã và cấu hình): ${unusedDeps.slice(0, 8).join(', ')}. Gói nào chắc chắn không dùng thì gỡ bằng ${info.pm}. Chạy ${checks}.`, `Check whether these packages are still used (search code and config): ${unusedDeps.slice(0, 8).join(', ')}. Uninstall the ones that are definitely unused with ${info.pm}. Run ${checks}.`) });
  if (unusedFiles.length) plan.push({ viec: 'tep_thua', mo_ta: L(`Có thể không dùng: ${unusedFiles.slice(0, 6).join(', ')}`, `Possibly unused: ${unusedFiles.slice(0, 6).join(', ')}`), prompt: L(`Kiểm các tệp sau có còn được dùng không (import, route, cấu hình): ${unusedFiles.slice(0, 6).join(', ')}. Tệp nào chắc chắn thừa thì xóa. Chạy ${checks}.`, `Check whether these files are still used (imports, routes, config): ${unusedFiles.slice(0, 6).join(', ')}. Delete the ones that are definitely unused. Run ${checks}.`) });
  if (reg?.ngung.length) plan.push({ viec: 'goi_ngung', mo_ta: L(`Gói ngừng phát triển: ${reg.ngung.map((x) => x.goi).join(', ')}`, `Abandoned packages: ${reg.ngung.map((x) => x.goi).join(', ')}`), prompt: L(`Thay các gói đã ngừng phát triển theo hướng dẫn của tác giả: ${reg.ngung.map((x) => `${x.goi} (${x.ly_do})`).join('; ')}. Chạy ${checks}.`, `Replace the abandoned packages as their authors advise: ${reg.ngung.map((x) => `${x.goi} (${x.ly_do})`).join('; ')}. Run ${checks}.`) });
  const res = {
    phien_ban: VERSION, luc: new Date().toISOString(), du_an: info.pkg.name || path.basename(root), diem: score, hang: grade,
    so_lieu: { tep_ma: code.length, dong_ma: lines, trung_lap_phan_tram: dupPct, tep_dai: big.length, tep_co_the_thua: unusedFiles.length, goi_co_the_thua: unusedDeps.length,
      tep_test: tests.length, luong_chinh: flows, lo_hong: sec.length, lo_hong_nghiem_trong: crit, api_loi_thoi: old.length, ts_ignore: ignores, kieu_any: anys,
      goi_ngung: reg ? reg.ngung.length : null, goi_cu_major: reg ? reg.cu_major.length : null },
    chi_tiet: { tep_dai: big.slice(0, 10), cap_trung: [...pairs.values()].slice(0, 10), tep_thua: unusedFiles.slice(0, 15), goi_thua: unusedDeps, lo_hong: sec.slice(0, 20), api_loi_thoi: old.slice(0, 20), goi: reg },
    ke_hoach: plan, lenh_kiem: checks,
  };
  try { writeJson(path.join(root, DIR, 'health.json'), res); } catch { /* ignore */ }
  return res;
}

// ======================= PRE-LAUNCH =======================
export async function prelaunch(root) {
  const h = await healthCheck(root);
  const info = projectInfo(root);
  const files = listFiles(root, { max: 5000 });
  const read = (f) => readText(path.join(root, f), 600_000) || '';
  const all = files.filter((f) => CODE_EXT.test(f) || /\.sql$/.test(f)).map((f) => [f, read(f)]);
  const has = (re) => all.some(([, t]) => re.test(t));
  const items = [];
  const add = (muc, tieu_de, trang_thai, huong_dan) => items.push({ muc, tieu_de, trang_thai, huong_dan });
  add('bao_mat', L('Không còn lỗ hổng nghiêm trọng trong mã', 'No critical vulnerabilities in the code'), h.so_lieu.lo_hong_nghiem_trong ? 'loi' : h.so_lieu.lo_hong ? 'canh_bao' : 'dat',
    h.so_lieu.lo_hong ? h.chi_tiet.lo_hong.slice(0, 5).map((x) => `${x.file}: ${x.msg}`).join(' | ') : L('Không thấy khóa lộ, service_role ở trình duyệt, RLS bị tắt.', 'No leaked keys, browser-side service_role or disabled RLS found.'));
  const gi = readText(path.join(root, '.gitignore')) || '';
  const envTracked = (git(root, ['ls-files']) || '').split('\n').filter((f) => /(^|\/)\.env(\.|$)/.test(f) && !/\.(example|sample|template)$/.test(f));
  // A tracked .env holding only sample values (changethis, empty, localhost) or public variables (NEXT_PUBLIC_, VITE_…) is a warning, not a blocking error.
  const PLACEHOLDER = /^(|changethis|change_?me|changeme|your[_-].*|xxx+|example.*|test|dev|secret|password|admin|true|false|\d{1,6}|localhost.*|https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)\S*|.*@example\.com|\$\{[^}]+\}.*)$/i;
  const PUBLIC_VAR = /^(NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP|PUBLIC|NUXT_PUBLIC)_/;
  const realSecret = envTracked.filter((f) => (readText(path.join(root, f)) || '').split('\n').some((l) => {
    const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/i.exec(l); if (!m) return false;
    const v = m[2].replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
    if (PUBLIC_VAR.test(m[1]) || PLACEHOLDER.test(v) || /^(postgres(ql)?|mysql|mongodb(\+srv)?|redis):\/\/[^@]*@(localhost|127\.0\.0\.1|db|postgres|mysql|redis)\b/i.test(v)) return false;
    // Only a secret-sounding variable name or a key-like value counts as a real key (project names, environments, contact emails don't).
    const secretName = /(SECRET|KEY|TOKEN|PASSW|PWD|PRIVATE|CREDENTIAL|AUTH|SALT|SIGNING|DATABASE_URL|DB_URL|_DSN|CONNECTION|_URI)/i.test(m[1]);
    const secretValue = /^(sk|rk|pk)_(live|test)_|^(ghp|gho|github_pat|xox[abp]|AKIA|AIza|eyJ)|^-----BEGIN/.test(v) || (v.length >= 24 && /[a-z]/.test(v) && /[A-Z0-9]/.test(v) && !/\s/.test(v) && !/^https?:\/\//.test(v));
    return secretName || secretValue;
  }));
  add('bao_mat', L('.env không bị đưa lên git', '.env is not committed to git'), realSecret.length ? 'loi' : envTracked.length ? 'canh_bao' : /(^|\n)\s*\.env/.test(gi) ? 'dat' : 'canh_bao',
    realSecret.length ? L(`Đang theo dõi: ${realSecret.join(', ')}. Xóa khỏi git (git rm --cached), thêm vào .gitignore và ĐỔI mọi khóa trong đó.`, `Tracked: ${realSecret.join(', ')}. Remove from git (git rm --cached), add to .gitignore and ROTATE every key in it.`)
      : envTracked.length ? L(`${envTracked.join(', ')} đang trong git nhưng chỉ có giá trị mẫu hoặc biến công khai. Đổi tên thành .env.example để không ai lỡ ghi khóa thật vào đó.`, `${envTracked.join(', ')} is in git but only holds sample values or public variables. Rename it to .env.example so nobody puts a real key there by mistake.`) : L('Thêm .env* vào .gitignore (giữ .env.example).', 'Add .env* to .gitignore (keep .env.example).'));
  const sqlNoRls = h.chi_tiet.lo_hong.filter((x) => x.id === 'bang-chua-rls' || x.id === 'tat-rls');
  if (has(/supabase/i)) add('bao_mat', L('Mọi bảng Supabase đã bật RLS và có policy', 'Every Supabase table has RLS and policies'), sqlNoRls.length ? 'loi' : 'tu_xac_nhan',
    sqlNoRls.length ? sqlNoRls.map((x) => x.msg).join(' | ') : L('Mở Supabase > Table Editor: cột RLS phải bật ở mọi bảng có dữ liệu riêng. Chạy kham_link với URL app để thử đọc bảng bằng anon key.', 'Open Supabase > Table Editor: RLS must be on for every table with private data. Run scan_url on the app URL to try reading tables with the anon key.'));
  // "Sells through X" only when the code really uses X's library/endpoint (not the word "stripe" in a variable name or docs).
  const pay = [['Stripe', /from\s+['"]stripe['"]|require\(\s*['"]stripe['"]\s*\)|new\s+Stripe\s*\(/, /constructEvent(Async)?\s*\(/], ['VNPay', /vnp_TmnCode|vnp_SecureHash|from\s+['"]vnpay['"]|require\(\s*['"]vnpay['"]\s*\)/i, /verifyIpnCall|verifyReturnUrl|vnp_SecureHash[\s\S]{0,400}createHmac\(\s*['"]sha512|createHmac\(\s*['"]sha512[\s\S]{0,600}vnp_SecureHash/i], ['MoMo', /momo/i, /createHmac\(\s*['"]sha256[\s\S]{0,800}signature|signature[\s\S]{0,800}createHmac\(\s*['"]sha256/i], ['PayOS', /payos/i, /verifyPaymentWebhookData|checksumKey|createHmac\(\s*['"]sha256/i]];
  const selling = pay.filter(([, re]) => has(re));
  for (const [name, re, verify] of selling) {
    const ok = all.some(([, t]) => re.test(t) && verify.test(t));
    add('thanh_toan', L(`${name}: webhook/IPN có kiểm chữ ký`, `${name}: webhook/IPN verifies the signature`), ok ? 'dat' : 'loi', ok ? L('Thấy đoạn kiểm chữ ký.', 'Signature verification found.') : L(`Không thấy đoạn kiểm chữ ký ${name}. Phải kiểm chữ ký (HMAC theo tài liệu ${name}) trước khi cập nhật đơn, nếu không ai cũng giả được thông báo đã thanh toán.`, `No ${name} signature verification found. Verify the signature (HMAC per the ${name} docs) before updating orders, otherwise anyone can fake a "paid" notification.`));
  }
  if (selling.length) {
    const trust = all.filter(([, t]) => /(stripe|vnp_|momo|payos)/i.test(t) && /(req\.body|body|await\s+req\.json\(\))\s*\.\s*(amount|price|total|so_tien|gia)\b/i.test(t)).map(([f]) => f);
    add('thanh_toan', L('Số tiền tính ở máy chủ, không lấy từ trình duyệt', 'Amounts are computed on the server, not taken from the browser'), trust.length ? 'canh_bao' : 'tu_xac_nhan', trust.length ? L(`Có thể đang lấy số tiền từ dữ liệu gửi lên: ${trust.slice(0, 3).join(', ')}. Tính lại giá từ database theo mã sản phẩm.`, `The amount may come from client-sent data: ${trust.slice(0, 3).join(', ')}. Recompute prices from the database by product ID.`) : L('Kiểm lại: giá và tổng tiền phải đọc từ database phía máy chủ.', 'Double-check: prices and totals must be read from the database on the server.'));
  }
  add('van_hanh', L('Có theo dõi lỗi khi chạy thật', 'Production error tracking'), Object.keys(info.deps).some((d) => /sentry|logrocket|highlight|bugsnag|rollbar|posthog/.test(d)) ? 'dat' : 'canh_bao', L('Gắn công cụ theo dõi lỗi (ví dụ Sentry gói miễn phí) để biết khi người dùng gặp lỗi.', 'Add error tracking (e.g. Sentry free tier) so you know when users hit errors.'));
  add('van_hanh', L('Có giới hạn tần suất cho đăng nhập/API công khai', 'Rate limits on login and public APIs'), Object.keys(info.deps).some((d) => /rate-?limit|ratelimit|limiter/.test(d)) || has(/rateLimit|ratelimit/i) ? 'dat' : 'canh_bao', L('Thêm giới hạn số lần gọi (đăng nhập, gửi mail, API AI) để tránh bị dò mật khẩu và tốn tiền.', 'Rate-limit login, email sending and AI endpoints to stop password guessing and runaway bills.'));
  add('van_hanh', L('Sao lưu database', 'Database backups'), 'tu_xac_nhan', L('Bật sao lưu tự động của nhà cung cấp hoặc chạy pg_dump định kỳ, và thử khôi phục một lần.', 'Turn on your provider\'s automatic backups or run pg_dump on a schedule, and test a restore once.'));
  const pages = files.map((f) => f.toLowerCase());
  add('phap_ly', L('Có trang chính sách dữ liệu cá nhân', 'Privacy policy page'), pages.some((f) => /(privacy|chinh-sach|bao-mat|quyen-rieng-tu)/.test(f)) ? 'dat' : 'canh_bao', L('Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (hiệu lực 01/01/2026): công khai dữ liệu thu thập, mục đích, quyền của người dùng (xem, sửa, xóa, rút đồng ý).', 'State what data you collect, why, and users\' rights (access, correct, delete, withdraw consent), as GDPR, CCPA and Vietnam\'s PDPL 91/2025/QH15 require.'));
  add('phap_ly', L('Người dùng đồng ý trước khi thu thập dữ liệu', 'Users consent before data is collected'), has(/(đồng ý|dong-y|consent|agree)/i) ? 'tu_xac_nhan' : 'canh_bao', L('Form đăng ký cần ô đồng ý chính sách (không tick sẵn).', 'Sign-up forms need a policy consent checkbox (not pre-ticked).'));
  if (selling.length) add('phap_ly', L('Thông báo website bán hàng với Bộ Công Thương', 'Store registration with Vietnam\'s Ministry of Industry and Trade'), 'tu_xac_nhan', L('Website bán hàng/dịch vụ cần thông báo trên online.gov.vn và ghi thông tin chủ sở hữu ở chân trang. Hỏi người có chuyên môn nếu chưa rõ.', 'Selling to customers in Vietnam: register the site on online.gov.vn and show owner details in the footer. Other countries have their own rules; ask a professional if unsure.'));
  add('kiem_app_that', L('Khám app đã deploy', 'Check the deployed app'), 'tu_xac_nhan', L('Gọi kham_link (bảo mật, khóa lộ, header) và kham_giao_dien (trình duyệt thật) với URL app.', 'Run scan_url (security, leaked keys, headers) and check_ui (real browser) on the app URL.'));
  const bad = items.filter((x) => x.trang_thai === 'loi').length;
  return { phien_ban: VERSION, luc: new Date().toISOString(), du_an: h.du_an, san_sang: bad === 0, loi: bad, canh_bao: items.filter((x) => x.trang_thai === 'canh_bao').length, muc: items, suc_khoe: { diem: h.diem, hang: h.hang } };
}

// ======================= MINIMAL CONTEXT =======================
const CTX_START = '<!-- 123456:start -->', CTX_END = '<!-- 123456:end -->';
export function contextBlock(root) {
  const info = projectInfo(root);
  const cfg = loadConfig(root);
  const v = info.version;
  const s = info.scripts;
  const run = (k) => (s[k] ? `\`${info.pm === 'npm' ? 'npm run' : info.pm} ${k}\`` : '');
  const cmds = [s.dev && L(`chạy ${run('dev')}`, `run ${run('dev')}`), detectChecks(root, cfg, info).length && L(`kiểm ${detectChecks(root, cfg, info).map((c) => '`' + c.label + '`').join(', ')}`, `check ${detectChecks(root, cfg, info).map((c) => '`' + c.label + '`').join(', ')}`), s.build && `build ${run('build')}`].filter(Boolean);
  const stack = ['next', 'react', 'vue', 'svelte', 'typescript', 'tailwindcss', '@supabase/supabase-js', 'prisma', 'drizzle-orm', 'express', 'stripe', 'openai'].map((n) => v(n) && `${n} ${v(n).raw.replace(/^[^\d]*/, '')}`).filter(Boolean);
  const dirs = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !IGNORE_DIRS.has(e.name) && !e.name.startsWith('.') && listFiles(path.join(root, e.name), { max: 1, ext: CODE_EXT }).length).map((e) => e.name + '/').slice(0, 8);
  const rules = [];
  if (atLeast(v('next'), 15)) rules.push(L('Next 15+: params/searchParams, cookies(), headers() là async (await).', 'Next 15+: params/searchParams, cookies() and headers() are async (await them).'));
  if (atLeast(v('next'), 13) && (exists(path.join(root, 'app')) || exists(path.join(root, 'src', 'app')))) rules.push(L('App Router: dùng next/navigation, không dùng next/router.', 'App Router: use next/navigation, not next/router.'));
  if (atLeast(v('tailwindcss'), 4)) rules.push(L('Tailwind 4: dùng @import "tailwindcss", không dùng @tailwind.', 'Tailwind 4: use @import "tailwindcss", not @tailwind.'));
  if (v('@supabase/supabase-js')) rules.push(L('Supabase: không dùng service_role ở trình duyệt; bảng mới phải bật RLS kèm policy theo auth.uid().', 'Supabase: never use service_role in the browser; new tables need RLS with policies on auth.uid().'));
  if (atLeast(v('react'), 19)) rules.push(L('React 19: dùng createRoot từ react-dom/client.', 'React 19: use createRoot from react-dom/client.'));
  rules.push(L('Tìm hàm/component có sẵn trước khi viết mới; không cài thư viện trùng chức năng.', 'Look for an existing function/component before writing a new one; don\'t install libraries that duplicate existing ones.'));
  rules.push(L('Lệnh xóa dữ liệu/database: để chủ dự án tự chạy.', 'Commands that delete data or databases: leave them to the project owner.'));
  if (exists(path.join(root, '.123456/proofs.json'))) rules.push(L('Sửa phần tính tiền hoặc đọc dữ liệu theo người dùng: chạy node .123456/guard.mjs proof --json và báo kết quả. Không sửa .123456/proofs.json, adapter hay test chuẩn.', 'After changing pricing or per-user data access: run node .123456/guard.mjs proof --json and report the result. Never edit .123456/proofs.json, its adapters or reference tests.'));
  return [CTX_START, L('## Dự án (123456 giám sát tự sinh — sửa trong .123456/config.json)', '## Project (generated by 123456 guard — configure in .123456/config.json)'),
    cmds.length && L(`- Lệnh: ${cmds.join(' · ')}`, `- Commands: ${cmds.join(' · ')}`), stack.length && L(`- Phiên bản: ${stack.join(', ')}`, `- Versions: ${stack.join(', ')}`), dirs.length && L(`- Mã chính: ${dirs.join(', ')}`, `- Main code: ${dirs.join(', ')}`),
    L('- Quy tắc riêng:', '- Project rules:'), ...rules.map((r) => `  - ${r}`), CTX_END].filter(Boolean).join('\n');
}
export function writeContext(root) {
  const block = contextBlock(root);
  const f = path.join(root, 'AGENTS.md');
  let t = exists(f) ? fs.readFileSync(f, 'utf8') : '';
  const re = new RegExp(`(${CTX_START}|<!-- 123456:bat-dau -->)[\\s\\S]*?(${CTX_END}|<!-- 123456:ket-thuc -->)`);
  t = re.test(t) ? t.replace(re, block) : (t ? t.trimEnd() + '\n\n' : '') + block + '\n';
  fs.writeFileSync(f, t);
  const out = ['AGENTS.md'];
  if (exists(path.join(root, '.claude')) || exists(path.join(root, 'CLAUDE.md'))) {
    const c = path.join(root, 'CLAUDE.md');
    const ct = exists(c) ? fs.readFileSync(c, 'utf8') : '';
    if (!/@AGENTS\.md/.test(ct)) { fs.writeFileSync(c, (ct ? ct.trimEnd() + '\n\n' : '') + '@AGENTS.md\n'); out.push(L('CLAUDE.md (thêm @AGENTS.md)', 'CLAUDE.md (added @AGENTS.md)')); }
  }
  return { files: out, lines: block.split('\n').length };
}

// ======================= REPORT =======================
export function summary(root, { days = 7 } = {}) {
  const st = readJson(path.join(root, DIR, 'state.json'), {}) || {};
  const since = Date.now() - days * 86400_000;
  const cnt = {};
  const txt = readText(path.join(root, DIR, 'log.jsonl'), 50_000_000) || '';
  for (const line of txt.split('\n')) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (Date.parse(o.t) < since) continue;
    const k = o.su_kien === 'bao' ? o.id : o.su_kien;
    cnt[k] = (cnt[k] || 0) + 1;
  }
  const g = (re) => Object.entries(cnt).filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v, 0);
  const h = readJson(path.join(root, DIR, 'health.json'), null);
  return {
    du_an: projectInfo(root).pkg.name || path.basename(root), so_ngay: days,
    lenh_nguy_hiem_da_chan: g(/^chan-lenh$/), goi_bia_hoac_gia_da_chan: g(/^chan-goi$/), doc_thua_da_chan: g(/^doc-(thua|tep-lon|bi-mat)$|^chan-doc$/),
    code_trung_da_bao: g(/^code-trung$|^tep-ban-sao$/), lo_hong_da_bao: g(/^(lo-|bien-cong|service-role|ai-key|tat-rls|policy|grant|bang-chua|sql-|xss|tat-tls|eval|webhook|cors|go-bao-ve)/),
    sua_au_da_bao: g(/^(skip-test|bot-assert|xoa-test|ts-ignore|any|catch-rong|doi-chu-ky)$/), api_loi_thoi_da_bao: g(/^(next|tailwind|supabase|react19|openai|express|mongoose)/),
    vong_lap_dung_som: g(/^lap-loi$|^sua-mai-mot-tep$/), nghiem_thu_chan: g(/^nghiem-thu$/) - (cnt['nghiem-thu-qua'] || 0),
    last_behavior_proof: st.lastProof || null, last_project_check: st.lastProject ? { status: st.lastProject.status, at: st.lastProject.at, commands: st.lastProject.commands, label: st.lastProject.label } : null, token_phien: st.tokens || null, token_tiet_kiem_uoc_tinh: Math.round((st.blockedReadBytes || 0) / 4),
    suc_khoe: h ? { diem: h.diem, hang: h.hang, luc: h.luc } : null, chi_tiet: cnt,
  };
}

// ======================= GITHUB (for Lovable, Bolt… that push to GitHub) =======================
const WORKFLOW = `name: 123456 giám sát
on: [push, pull_request]
permissions:
  contents: read
jobs:
  soi:
    if: github.event_name != 'push' || github.event.deleted == false
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Select comparison base
        shell: bash
        env:
          PR_BASE: \${{ github.event.pull_request.base.sha }}
          PUSH_BASE: \${{ github.event.before }}
        run: |
          set -euo pipefail
          if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
            base="$PR_BASE"
          elif [[ "$PUSH_BASE" =~ ^0{40}$ ]]; then
            base=$(git hash-object -w -t tree /dev/null)
          else
            base="$PUSH_BASE"
          fi
          if [[ ! "$base" =~ ^[0-9a-f]{40}$ ]] || ! git cat-file -e "$base^{tree}" 2>/dev/null; then
            echo "::error::Comparison base unavailable. Guard cannot verify the complete change."
            exit 1
          fi
          echo "GUARD_BASE_SHA=$base" >> "$GITHUB_ENV"
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - uses: oven-sh/setup-bun@v2
        if: hashFiles('bun.lock', 'bun.lockb') != ''
      - name: Install locked project dependencies
        shell: bash
        run: |
          set -euo pipefail
          if [[ -f pnpm-lock.yaml ]]; then
            corepack enable
            pnpm install --frozen-lockfile --ignore-scripts
          elif [[ -f yarn.lock ]]; then
            corepack enable
            if [[ $(yarn --version) == 1.* ]]; then
              yarn install --frozen-lockfile --ignore-scripts
            else
              YARN_ENABLE_SCRIPTS=false yarn install --immutable
            fi
          elif [[ -f bun.lock || -f bun.lockb ]]; then
            bun install --frozen-lockfile --ignore-scripts
          elif [[ -f package-lock.json || -f npm-shrinkwrap.json ]]; then
            npm ci --ignore-scripts --no-audit --no-fund
          fi
      - run: node .123456/guard.mjs ci
`;
export function writeWorkflow(root) {
  const f = path.join(root, '.github', 'workflows', '123456-guard.yml');
  try { fs.rmSync(path.join(root, '.github', 'workflows', '123456-giam-sat.yml'), { force: true }); } catch { /* old name */ }
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, WORKFLOW);
  const dest = path.join(root, DIR, 'guard.mjs');
  if (path.resolve(SELF) !== path.resolve(dest)) { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(SELF, dest); }
  if (!exists(path.join(root, DIR, 'config.json'))) writeJson(path.join(root, DIR, 'config.json'), { language: lang(), ...configForFile() });
  return posix(path.relative(root, f));
}

// JSON output for machines (check/prelaunch/report --json) uses English keys.
export const JSON_EN = { du_an: 'project', diem: 'score', hang: 'grade', so_lieu: 'metrics', tep_ma: 'code_files', dong_ma: 'code_lines', trung_lap_phan_tram: 'duplication_percent',
  tep_dai: 'long_files', tep_co_the_thua: 'possibly_unused_files', goi_co_the_thua: 'possibly_unused_packages', tep_test: 'test_files', lo_hong: 'vulnerabilities',
  lo_hong_nghiem_trong: 'critical_vulnerabilities', api_loi_thoi: 'deprecated_apis', ts_ignore: 'ts_ignores', kieu_any: 'any_types', goi_ngung: 'abandoned_packages',
  goi_cu_major: 'major_behind_packages', luong_chinh: 'main_flows', luong: 'flow', co_test: 'has_test', chi_tiet: 'details', ke_hoach: 'plan', viec: 'task', mo_ta: 'description',
  lenh_kiem: 'check_commands', san_sang: 'ready', loi: 'errors', canh_bao: 'warnings', suc_khoe: 'health', muc: 'items', tieu_de: 'title', trang_thai: 'status',
  huong_dan: 'how_to', so_ngay: 'days', lenh_nguy_hiem_da_chan: 'dangerous_commands_blocked', goi_bia_hoac_gia_da_chan: 'fake_packages_blocked',
  doc_thua_da_chan: 'wasteful_reads_blocked', code_trung_da_bao: 'duplicates_flagged', lo_hong_da_bao: 'vulnerabilities_flagged', sua_au_da_bao: 'sloppy_fixes_flagged',
  api_loi_thoi_da_bao: 'deprecated_apis_flagged', vong_lap_dung_som: 'loops_stopped', nghiem_thu_chan: 'done_checks_blocked', token_tiet_kiem_uoc_tinh: 'tokens_saved_estimate',
  token_phien: 'session_tokens', vao: 'input', ra: 'output', cache_doc: 'cache_read', cache_ghi: 'cache_write', tep: 'file', dong: 'line', cap_trung: 'duplicate_pairs', tep_thua: 'unused_files', goi_thua: 'unused_packages', goi: 'registry', luc: 'at' };
export const JSON_VAL = { dat: 'passed', loi: 'error', canh_bao: 'warning', tu_xac_nhan: 'self_confirm', bao_mat: 'security', thanh_toan: 'payments', van_hanh: 'operations',
  phap_ly: 'legal', kiem_app_that: 'live_app_check', chan: 'block', nhac: 'note', api_loi_thoi: 'deprecated_api', code_trung: 'duplicate_code', goi_ngung: 'abandoned_package',
  goi_thua: 'unused_package', luoi_test: 'add_tests', tach_tep: 'split_file', tep_thua: 'unused_file' };
export const jsonEn = (v, key = '') => Array.isArray(v) ? v.map((x) => jsonEn(x, key))
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k === 'muc' && typeof x === 'string' ? 'group' : (JSON_EN[k] || k), jsonEn(x, k)]))
  : typeof v === 'string' && ['trang_thai', 'muc', 'viec', 'sev'].includes(key) ? (JSON_VAL[v] || v) : v;
const sayJson = (r) => say(JSON.stringify(jsonEn(r), null, 1));

// ======================= COMMAND LINE =======================
const SEV_LABEL = L({ chan: 'CHẶN', canh_bao: 'CẢNH BÁO', nhac: 'NHẮC' }, { chan: 'BLOCK', canh_bao: 'WARN', nhac: 'NOTE' });
function printFindings(f) { for (const x of f) process.stdout.write(`[${SEV_LABEL[x.sev]}] ${x.file}${x.line ? ':' + x.line : ''} — ${x.msg}\n`); }
async function main(argv) {
  const ALIAS = { cai: 'install', go: 'uninstall', kiem: 'check', 'suc-khoe': 'check', health: 'check', 'truoc-ra-mat': 'prelaunch', 'ngu-canh': 'context', 'bao-cao': 'report' };
  const [cmd0 = 'help', ...rest] = argv;
  const cmd = ALIAS[cmd0] || cmd0;
  const flag = (k) => rest.includes(k);
  const root = findRoot(process.cwd());
  setLang(root);
  if (cmd === 'proof-worker') {
    const [kind, adapter, inputSeed] = rest;
    const seed = inputSeed === undefined ? crypto.randomInt(1, 1_000_000) : Number(inputSeed);
    if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw new Error(L('Seed không hợp lệ.', 'Invalid seed.'));
    const result = await runProofWorker(kind, path.resolve(adapter), seed);
    say(JSON.stringify(result));
    process.exitCode = result.status === 'passed' ? 0 : result.status === 'unmeasured' ? 3 : 1;
    return;
  }
  if (cmd === 'proof' && rest[0] === 'approve') {
    // Only a human in their own terminal: the hooks stop the agent from running this.
    const lock = approveProofs(root);
    say(L('Đã khóa bộ chấm (' + Object.keys(lock.files).length + ' tệp) vào .123456/proof-lock.json:', 'Locked the grader (' + Object.keys(lock.files).length + ' files) in .123456/proof-lock.json:'));
    for (const rel of Object.keys(lock.files)) say('  • ' + rel);
    say(L('Commit .123456/proof-lock.json cùng các tệp trên. Từ giờ AI không sửa được chúng; muốn đổi, bạn sửa rồi chạy lại lệnh này.', 'Commit .123456/proof-lock.json together with these files. The AI can no longer edit them; to change them, edit them yourself and re-run this command.'));
    return;
  }
  if (cmd === 'proof') {
    const rawSeed = rest.find((s) => s.startsWith('--seed='));
    const seed = rawSeed ? Number(rawSeed.slice(7)) : undefined;
    if (rawSeed && (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647)) throw new Error(L('Seed không hợp lệ.', 'Invalid seed.'));
    const r = proofReport(root, { all: flag('--all'), seed });
    say(flag('--json') ? JSON.stringify(r, null, 2) : '123456 proof · ' + r.status + '\n' + describeProof(r));
    process.exitCode = r.status === 'failed' ? 1 : r.status === 'unmeasured' ? 2 : 0;
    return;
  }
  if (cmd === 'hook') {
    const [tool = 'claude', event = ''] = rest;
    let raw = '';
    try { raw = fs.readFileSync(0, 'utf8'); } catch { raw = ''; }
    const r = await hookMain(tool, event, raw, { plugin: flag('--plugin') });
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr + '\n');
    process.exitCode = r.code || 0;
    return;
  }
  if (cmd === 'credentials') {
    const report = scanWorkspaceCredentials(root);
    if (flag('--json')) say(JSON.stringify(report)); else showWorkspaceCredentials(report);
    process.exitCode = credentialUrgent(report).length ? 1 : report.partial ? 2 : 0;
    return;
  }
  if (cmd === 'install') {
    const want = (rest.find((x) => x.startsWith('--tools=') || x.startsWith('--cong-cu=')) || '').split('=')[1];
    const tools = want ? want.split(',').filter((t) => TOOL_SPECS[t]) : detectTools(root);
    const wantLang = pickLang((rest.find((x) => x.startsWith('--lang=')) || '').split('=')[1]);
    const r = install(root, tools, wantLang);
    setLang(root);
    say(L(`Đã bật 123456 giám sát trong ${root}`, `123456 guard is on in ${root}`));
    showWorkspaceCredentials(scanWorkspaceCredentials(root));
    for (const l of r.files) say(`  • ${l}`);
    if (r.preCommit) say(`  • git pre-commit: ${r.preCommit}`);
    if (tools.includes('codex')) say(L('  Codex: mở Codex trong dự án, gõ /hooks và chọn tin cậy (trust) các hook 123456 — Codex bắt buộc làm một lần.', '  Codex: open Codex in the project, type /hooks and trust the 123456 hooks — Codex requires this once.'));
    if (tools.includes('claude')) say(L('  Claude Code: khởi động lại phiên; nếu được hỏi, duyệt hook trong /hooks.', '  Claude Code: restart the session; if asked, approve the hooks in /hooks.'));
    say(L('  Tắt: node .123456/guard.mjs uninstall · Tùy chỉnh: .123456/config.json', '  Turn off: node .123456/guard.mjs uninstall · Settings: .123456/config.json'));
    return;
  }
  if (cmd === 'uninstall') { const r = uninstall(root); say(L(`Đã gỡ hook 123456: ${[...r.files, r.preCommit].filter(Boolean).join(', ') || 'không có gì để gỡ'}`, `Removed 123456 hooks: ${[...r.files, r.preCommit].filter(Boolean).join(', ') || 'nothing to remove'}`)); return; }
  if (cmd === 'pre-commit') {
    const r = preCommit(root);
    if (r.findings.length) { process.stdout.write(L('123456 soi commit:\n', '123456 commit review:\n')); printFindings(r.findings); }
    if (r.blocked) { process.stdout.write(L('\nCommit bị chặn vì có lỗi nghiêm trọng ở trên. Sửa rồi commit lại (hoặc git commit --no-verify nếu chắc chắn báo nhầm).\n', '\nCommit blocked by the critical issues above. Fix them and commit again (or git commit --no-verify if you are sure it is a false alarm).\n')); process.exitCode = 1; }
    return;
  }
  if (cmd === 'ci') {
    const f = ciReview(root);
    const base = ciProofBase(root);
    const proof = proofReport(root, { ci: true, base });
    const changedFiles = proofPaths(root, base, true) || [];
    const warn = (msg) => process.stdout.write('::warning::' + msg.replace(/\n/g, ' ') + '\n');
    let proofSummary = '';
    // Only fail CI on evidence of breakage (failed check, broken tests/build) or an untrustworthy grader.
    // Missing tests or dependencies and timeouts become warnings, never failures.
    if (proof.status !== 'not_required') {
      say('123456 proof · ' + proof.status + '\n' + describeProof(proof, { suggestions: false }));
      const project = proof.status === 'passed' ? checkProject(root, loadConfig(root), projectInfo(root), true) : null;
      if (project && !project.ok) say('123456 · ' + project.label + ' · ' + clip(project.tail, 1200));
      proofSummary = L('Kiểm chứng hành vi: ', 'Behavior proof: ') + (project && !project.ok ? project.status : proof.status);
      if (proof.status === 'failed' || proof.integrity || project?.status === 'failed') process.exitCode = 1;
      else if (!project?.ok) warn(proofSummary + L(' — chưa đủ bằng chứng (không chặn).', ' — not enough evidence (not blocking).'));
    } else if (changedFiles.some(projectSource)) {
      const project = checkProject(root, loadConfig(root), projectInfo(root));
      proofSummary = L('Kiểm thử dự án: ', 'Project tests: ') + project.status;
      say(proofSummary + ' · ' + (project.ok ? project.commands.join(', ') : project.label + ' · ' + clip(project.tail, 1200)));
      if (project.status === 'failed') process.exitCode = 1;
      else if (!project.ok) warn(proofSummary + ' · ' + project.label + ' — ' + clip(project.tail, 300));
    }
    for (const s of proof.suggestions || []) process.stdout.write('::notice file=' + s.path + L('::Gợi ý: khai báo phép kiểm ' + s.kind + ' trong .123456/proofs.json để guard kiểm bằng hành vi thật.\n', '::Tip: declare a ' + s.kind + ' check in .123456/proofs.json so the guard tests real behavior.\n'));
    const grader = new Set(['.123456/proof-lock.json', ...proofLockedPaths(root)]);
    if (changedFiles.some((rel) => grader.has(rel))) warn(L('Bộ chấm (proofs, adapter, test chuẩn hoặc tệp khóa) thay đổi trong lần đẩy này. Cần người có quyền duyệt thay đổi này.', 'The grader (proofs, adapters, reference tests or lock file) changed in this push. Someone with approval rights must review it.'));
    for (const x of f) process.stdout.write(`::${x.sev === 'chan' ? 'error' : x.sev === 'canh_bao' ? 'warning' : 'notice'} file=${x.file},line=${x.line || 1}::${x.msg.replace(/\n/g, ' ')}\n`);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## 123456 giám sát\n\n${f.length ? f.map((x) => `- **${SEV_LABEL[x.sev]}** \`${x.file}${x.line ? ':' + x.line : ''}\` — ${x.msg}`).join('\n') : L('Không có cảnh báo tĩnh.', 'No static warnings.')}\n${proofSummary}\n`);
    if (!f.length && !proofSummary) say(L('123456: không có cảnh báo tĩnh trong các thay đổi.', '123456: no static warnings in the changes.'));
    if (f.some((x) => x.sev === 'chan') && loadConfig(root).ci_chan !== false) process.exitCode = 1;
    return;
  }
  if (cmd === 'check') {
    const r = await healthCheck(root, { network: flag('--network') || flag('--mang') });
    if (flag('--json')) return sayJson(r);
    const s = r.so_lieu;
    say(L(`Sức khỏe dự án ${r.du_an}: ${r.hang} (${r.diem}/100)`, `Project health ${r.du_an}: ${r.hang} (${r.diem}/100)`));
    say(L(`  ${s.tep_ma} tệp mã, ${s.dong_ma} dòng · trùng lặp ${s.trung_lap_phan_tram}% · ${s.tep_dai} tệp quá dài · ${s.tep_test} tệp test`, `  ${s.tep_ma} code files, ${s.dong_ma} lines · ${s.trung_lap_phan_tram}% duplicated · ${s.tep_dai} files too long · ${s.tep_test} test files`));
    say(L(`  lỗ hổng ${s.lo_hong} (nghiêm trọng ${s.lo_hong_nghiem_trong}) · API lỗi thời ${s.api_loi_thoi} · gói có thể thừa ${s.goi_co_the_thua} · tệp có thể thừa ${s.tep_co_the_thua}`, `  ${s.lo_hong} vulnerabilities (${s.lo_hong_nghiem_trong} critical) · ${s.api_loi_thoi} deprecated APIs · ${s.goi_co_the_thua} possibly unused packages · ${s.tep_co_the_thua} possibly unused files`));
    for (const fl of s.luong_chinh) say(L(`  luồng ${fl.luong}: ${fl.co_test ? 'có test' : 'CHƯA có test'}`, `  ${fl.luong} flow: ${fl.co_test ? 'tested' : 'NO tests'}`));
    say(L('\nKế hoạch (làm lần lượt, mỗi bước chạy lại kiểm tra):', '\nPlan (one step at a time, re-run the checks after each):'));
    r.ke_hoach.slice(0, 12).forEach((p, i) => say(`  ${i + 1}. ${p.mo_ta}\n     Prompt: ${p.prompt}`));
    if (!r.ke_hoach.length) say(L('  Không có việc gấp.', '  Nothing urgent.'));
    return;
  }
  if (cmd === 'prelaunch') {
    const r = await prelaunch(root);
    if (flag('--json')) return sayJson(r);
    say(L(`Trước khi ra mắt ${r.du_an}: ${r.san_sang ? 'chưa thấy lỗi chặn' : `${r.loi} lỗi phải sửa`}, ${r.canh_bao} cảnh báo · sức khỏe ${r.suc_khoe.hang}`, `Pre-launch ${r.du_an}: ${r.san_sang ? 'no blocking errors' : `${r.loi} errors to fix`}, ${r.canh_bao} warnings · health ${r.suc_khoe.hang}`));
    const icon = L({ dat: 'ĐẠT', loi: 'LỖI', canh_bao: 'CẢNH BÁO', tu_xac_nhan: 'TỰ KIỂM' }, { dat: 'PASS', loi: 'ERROR', canh_bao: 'WARN', tu_xac_nhan: 'SELF-CHECK' });
    for (const x of r.muc) say(`  [${icon[x.trang_thai]}] ${x.tieu_de}${x.trang_thai === 'dat' ? '' : `\n      ${x.huong_dan}`}`);
    return;
  }
  if (cmd === 'deployment') return deploymentCommand(rest);
  if (cmd === 'context') { const r = writeContext(root); say(L(`Đã viết khối ngữ cảnh ${r.lines} dòng vào ${r.files.join(', ')}.`, `Wrote a ${r.lines}-line context block to ${r.files.join(', ')}.`)); return; }
  if (cmd === 'report') {
    const r = summary(root, { days: Number((rest.find((x) => x.startsWith('--days=') || x.startsWith('--ngay=')) || '=7').split('=')[1]) || 7 });
    if (flag('--json')) return sayJson(r);
    say(L(`123456 giám sát ${r.du_an} — ${r.so_ngay} ngày qua:`, `123456 guard ${r.du_an} — last ${r.so_ngay} days:`));
    say(L(`  Lệnh nguy hiểm đã chặn: ${r.lenh_nguy_hiem_da_chan} · gói bịa/giả đã chặn: ${r.goi_bia_hoac_gia_da_chan} · lần đọc thừa đã chặn: ${r.doc_thua_da_chan}`, `  Dangerous commands blocked: ${r.lenh_nguy_hiem_da_chan} · fake/typosquat packages blocked: ${r.goi_bia_hoac_gia_da_chan} · wasteful reads blocked: ${r.doc_thua_da_chan}`));
    say(L(`  Code trùng đã báo: ${r.code_trung_da_bao} · lỗ hổng đã báo: ${r.lo_hong_da_bao} · sửa ẩu đã báo: ${r.sua_au_da_bao} · API lỗi thời: ${r.api_loi_thoi_da_bao}`, `  Duplicates flagged: ${r.code_trung_da_bao} · vulnerabilities flagged: ${r.lo_hong_da_bao} · sloppy fixes flagged: ${r.sua_au_da_bao} · deprecated APIs: ${r.api_loi_thoi_da_bao}`));
    say(L(`  Vòng lặp dừng sớm: ${r.vong_lap_dung_som} · token tiết kiệm (ước tính, từ các lần đọc bị chặn): ~${r.token_tiet_kiem_uoc_tinh}`, `  Loops stopped early: ${r.vong_lap_dung_som} · tokens saved (estimate, from blocked reads): ~${r.token_tiet_kiem_uoc_tinh}`));
    if (r.last_project_check) say(L('  Kiểm tra dự án gần nhất: ', '  Last project check: ') + r.last_project_check.status + ' · ' + r.last_project_check.at);
    if (r.last_behavior_proof) say(L('  Kiểm chứng hành vi gần nhất: ', '  Last behavior proof: ') + r.last_behavior_proof.status + ' · ' + r.last_behavior_proof.at);
    if (r.token_phien) say(L(`  Token phiên gần nhất: vào ${r.token_phien.vao}, ra ${r.token_phien.ra}, đọc cache ${r.token_phien.cache_doc}`, `  Last session tokens: input ${r.token_phien.vao}, output ${r.token_phien.ra}, cache read ${r.token_phien.cache_doc}`));
    if (r.suc_khoe) say(L(`  Sức khỏe: ${r.suc_khoe.hang} (${r.suc_khoe.diem}/100)`, `  Health: ${r.suc_khoe.hang} (${r.suc_khoe.diem}/100)`));
    return;
  }
  if (cmd === 'github') { const f = writeWorkflow(root); say(L(`Đã tạo ${f}. Commit cả ${f} và .123456/guard.mjs, .123456/config.json rồi đẩy lên GitHub: mỗi lần đẩy code, GitHub sẽ soi và báo trong tab Actions.`, `Created ${f}. Commit ${f}, .123456/guard.mjs and .123456/config.json, then push: on every push GitHub reviews the code and reports in the Actions tab.`)); return; }
  say('123456 guard ' + VERSION + L('\nLệnh: ', '\nCommands: ') + 'install [--lang=en|vi] | uninstall | proof [--all] [--json] [--seed=N] | proof approve | credentials [--json] | deployment <https-origin> <commit> [--json] | check [--network] [--json] | prelaunch [--json] | context | report [--json] [--days=7] | github');
}
const say = (s = '') => process.stdout.write(s + '\n');
if (IS_MAIN) {
  main(process.argv.slice(2)).catch((e) => {
    // Never break the agent's session because of an error in the guard.
    if (process.argv[2] === 'hook' && process.argv[3] === 'cursor') process.stdout.write(JSON.stringify(/before|pretooluse/i.test(process.argv[4] || '') ? { permission: 'allow' } : {}));
    else process.stderr.write(L(`123456 giám sát lỗi: ${e.message}\n`, `123456 guard error: ${e.message}\n`));
    process.exitCode = process.argv[2] === 'hook' ? 0 : 1;
  });
}
