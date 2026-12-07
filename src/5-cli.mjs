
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
