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
