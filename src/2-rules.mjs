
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
