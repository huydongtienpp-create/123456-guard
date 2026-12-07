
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
