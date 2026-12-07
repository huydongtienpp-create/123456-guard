
// ======================= LUẬT =======================
// Mức: chan = chặn/không cho qua; canh_bao = báo AI sửa ngay; nhac = nhắc nhẹ. Mỗi luật có nguồn trong chú thích.

// ---------- Lệnh nguy hiểm (trước khi AI chạy) ----------
const SAFE_RM = /^(\.\/)?(node_modules|dist|build|out|\.next|\.nuxt|\.svelte-kit|\.output|\.turbo|\.cache|coverage|tmp|temp|\.parcel-cache|\.vite|storybook-static)(\/.*)?$/;
function rmTargetsUnsafe(cmd) {
  for (const seg of cmd.split(/&&|\|\||;|\|/)) {
    const t = seg.trim().split(/\s+/);
    const i = t.findIndex((x) => /(^|\/)rm$/.test(x));
    if (i < 0) continue;
    const flags = t.slice(i + 1).filter((x) => x.startsWith('-')).join('');
    if (!(/r/i.test(flags) && /f/.test(flags))) continue;
    const targets = t.slice(i + 1).filter((x) => !x.startsWith('-')).map((x) => x.replace(/^['"]|['"]$/g, ''));
    if (!targets.length || targets.some((x) => !SAFE_RM.test(x))) return targets.join(' ') || '(không rõ)';
  }
  return '';
}
// Nguồn: sự cố Replit xóa database thật (07/2025); tài liệu Prisma/Supabase về lệnh reset xóa toàn bộ dữ liệu.
const DANGER_CMDS = [
  [/\bgit\s+push\b[^\n]*\s(--force(?!-with-lease)|-f)\b/, 'git push --force ghi đè lịch sử trên máy chủ git, có thể mất code của người khác.'],
  [/\bgit\s+reset\s+--hard\b/, 'git reset --hard xóa mọi thay đổi chưa commit.'],
  [/\bgit\s+clean\s+-[a-z]*f/, 'git clean -f xóa các tệp chưa được git theo dõi.'],
  [/\bgit\s+(checkout|restore)\s+(--\s+)?\.(\s|$)/, 'Lệnh này bỏ toàn bộ thay đổi chưa commit.'],
  [/\b(DROP\s+(TABLE|DATABASE|SCHEMA)|TRUNCATE\s+(TABLE\s+)?[a-z_"])/i, 'Lệnh SQL xóa bảng hoặc toàn bộ dữ liệu.'],
  [/\bDELETE\s+FROM\s+[\w."]+\s*(;|"|'|$)/i, 'DELETE không có WHERE xóa toàn bộ bảng.'],
  [/\bprisma\s+migrate\s+reset\b|\bprisma\s+db\s+push\b[^\n]*(--force-reset|--accept-data-loss)/, 'Lệnh Prisma này xóa dữ liệu trong database.'],
  [/\bsupabase\s+db\s+reset\b[^\n]*(--linked|--db-url)/, 'supabase db reset trên database thật xóa toàn bộ dữ liệu.'],
  [/\b(drizzle-kit\s+drop|sequelize\s+db:drop|rails\s+db:(drop|reset)|artisan\s+migrate:(fresh|reset)|dropdb\s)/, 'Lệnh này xóa database.'],
  [/\b(flushall|flushdb)\b/i, 'Lệnh này xóa toàn bộ dữ liệu Redis.'],
  [/\bdropDatabase\s*\(/, 'Lệnh này xóa database MongoDB.'],
  [/\bfirebase\s+firestore:delete\b/, 'Lệnh này xóa dữ liệu Firestore.'],
  [/\b(vercel\s+(env\s+rm|remove|rm)|supabase\s+projects\s+delete|gh\s+repo\s+delete|heroku\s+apps:destroy|netlify\s+sites:delete)\b/, 'Lệnh này xóa dự án, biến môi trường hoặc kho code trên dịch vụ.'],
];
export function checkCommand(cmd, cfg) {
  const found = [];
  if (!cmd || !cfg.chan_lenh_nguy_hiem) return found;
  if ((cfg.cho_phep_lenh || []).some((re) => { try { return new RegExp(re).test(cmd); } catch { return false; } })) return found;
  const rm = rmTargetsUnsafe(cmd);
  if (rm) found.push({ id: 'rm-rf', sev: 'chan', msg: `rm -rf xóa vĩnh viễn: ${clip(rm, 80)}.` });
  for (const [re, why] of DANGER_CMDS) if (re.test(cmd)) found.push({ id: 'lenh-nguy-hiem', sev: 'chan', msg: why });
  return found;
}
export const blockCommandText = (f) => `123456 chặn lệnh này: ${f.map((x) => x.msg).join(' ')} Không tự chạy lại. Nói rõ cho người dùng lệnh gì và vì sao; nếu họ đồng ý, họ tự chạy trong terminal (nên sao lưu trước).`;

// ---------- Đọc tệp thừa hoặc bí mật ----------
const SECRET_FILE = /(^|\/)(\.env(\.(?!example$|sample$|template$|defaults$)[\w.-]+)?|[^/]+\.(pem|key|p12|pfx)|id_(rsa|ed25519|ecdsa)|credentials\.json|service-account[^/]*\.json|\.npmrc|\.netrc)$/i;
const JUNK_PATH = /(^|\/)(dist|build|out|\.next|\.nuxt|\.svelte-kit|\.output|coverage|\.turbo|\.git)\/|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|poetry\.lock|Cargo\.lock)$|\.(log|map)$|\.min\.(js|css)$/i;
export function checkRead(rel, size, cfg) {
  if (!cfg.chan_doc_thua || !rel) return null;
  if (SECRET_FILE.test(rel)) return { id: 'doc-bi-mat', sev: 'chan', msg: `123456 chặn đọc ${rel}: tệp chứa khóa bí mật không nên vào ngữ cảnh AI. Cần tên biến thì đọc .env.example hoặc hỏi người dùng.` };
  if (JUNK_PATH.test(rel)) return { id: 'doc-thua', sev: 'chan', msg: `123456 chặn đọc ${rel}: tệp sinh tự động hoặc lockfile, đọc tốn token mà không giúp sửa. Dùng tìm kiếm (grep) theo từ khóa nếu cần.` };
  if (size > 1_000_000) return { id: 'doc-tep-lon', sev: 'chan', msg: `123456 chặn đọc ${rel} (${Math.round(size / 1024)} KB): tệp quá lớn. Tìm kiếm theo từ khóa hoặc đọc theo đoạn.` };
  return null;
}
// Lệnh shell đọc tệp bí mật (Codex, Gemini… đọc tệp qua shell).
export function shellReadsSecret(cmd) {
  const m = cmd.match(/\b(cat|less|more|head|tail|type|bat|nl|Get-Content)\s+([^|;&]+)/i);
  if (!m) return null;
  const file = m[2].trim().split(/\s+/).find((x) => !x.startsWith('-')) || '';
  return SECRET_FILE.test(file.replace(/^['"]|['"]$/g, '')) ? file : null;
}

// ---------- Soi phần vừa sửa ----------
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
    // Khóa mặc định của Supabase chạy trên máy (supabase start) là công khai, không phải khóa thật.
    return p.iss === 'supabase-demo' ? 'demo' : p.role || '';
  } catch { return ''; }
}
// Mẫu khóa: định dạng công khai của nhà cung cấp (OpenAI, Anthropic, Stripe, AWS, GitHub, Slack, khóa riêng PEM).
const SECRET_PATTERNS = [
  [/\bsk-(proj-|ant-)?[A-Za-z0-9_-]{24,}/, 'khóa API (OpenAI/Anthropic)'],
  [/\b(sk|rk)_live_[0-9a-zA-Z]{16,}/, 'khóa bí mật Stripe'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'khóa AWS'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'token GitHub'],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}/, 'token Slack'],
  [/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, 'khóa riêng'],
];
const PROTECT_TOKENS = [
  [/constructEvent\s*\(|webhooks\.verify|verifyWebhook|verifySignature|timingSafeEqual|vnp_SecureHash|verifyPaymentWebhookData/g, 'kiểm chữ ký webhook/thanh toán'],
  [/auth\.getUser\s*\(|getServerSession\s*\(|requireAuth|currentUser\s*\(|verifyIdToken|jwt\.verify\s*\(/g, 'kiểm đăng nhập'],
  [/enable row level security/gi, 'bật RLS'],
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
    if (base && isTest(rel)) add('xoa-test', 'canh_bao', 0, `Đã xóa tệp test ${rel}. Không xóa test để cho qua; sửa mã cho test qua.`);
    return f;
  }
  const lines = added.filter((l) => !/123456-bo-qua/.test(l.text));
  const client = isClientFile(rel, cur);

  // 1) Khóa bí mật trong mã (không tính tệp .env, tệp mẫu).
  if (!isEnvFile(rel) && !/\.(example|sample|md)$/i.test(rel)) {
    for (const l of lines) {
      for (const [re, what] of SECRET_PATTERNS) if (re.test(l.text)) { add('lo-khoa', 'chan', l.no, `Dòng ${l.no} có ${what} viết thẳng trong mã. Chuyển vào biến môi trường (.env, đã có trong .gitignore) và đổi khóa này nếu đã commit.`); break; }
      for (const tok of l.text.match(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g) || []) {
        if (jwtRole(tok) === 'service_role') add('lo-service-role', 'chan', l.no, `Dòng ${l.no} có khóa Supabase service_role: khóa này bỏ qua mọi RLS. Chỉ dùng ở máy chủ, đọc từ biến môi trường.`);
      }
    }
  }
  // 2) Khóa bí mật ở phía trình duyệt. Nguồn: tài liệu Next.js/Vite (biến NEXT_PUBLIC_/VITE_ được nhúng vào mã trình duyệt), Supabase (service_role bỏ qua RLS).
  for (const l of lines) {
    if (/\b(NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP|PUBLIC)_[A-Z0-9_]*(SECRET|SERVICE_ROLE|PRIVATE|OPENAI|ANTHROPIC|GEMINI|STRIPE_SECRET|_SK)\b/.test(l.text))
      add('bien-cong-khai-bi-mat', 'chan', l.no, `Dòng ${l.no}: biến tiền tố NEXT_PUBLIC_/VITE_… bị nhúng vào mã trình duyệt, không được chứa khóa bí mật. Bỏ tiền tố, chỉ đọc ở máy chủ.`);
    if (client && /service_role|SERVICE_ROLE/.test(l.text)) add('service-role-client', 'chan', l.no, `Dòng ${l.no}: dùng service_role trong mã chạy ở trình duyệt, ai cũng đọc/xóa được toàn bộ dữ liệu. Chuyển truy vấn sang máy chủ hoặc dùng anon key + RLS.`);
    if (/dangerouslyAllowBrowser\s*:\s*true/.test(l.text)) add('ai-key-trinh-duyet', 'chan', l.no, `Dòng ${l.no}: gọi API AI thẳng từ trình duyệt làm lộ khóa. Gọi qua route phía máy chủ.`);
  }
  // 3) RLS / policy mở. Nguồn: tài liệu Supabase RLS; CVE-2025-48757 (170 app Lovable lộ dữ liệu vì thiếu RLS).
  if (isSql(rel)) {
    // Câu lệnh chứa dòng: từ "create policy" gần nhất phía trên tới dấu chấm phẩy.
    const curLines = cur.split('\n');
    const stmtAt = (no) => { let a = no - 1; while (a > 0 && a > no - 12 && !/create\s+policy/i.test(curLines[a])) a--; let b = no - 1; while (b < curLines.length - 1 && b < no + 12 && !/;/.test(curLines[b])) b++; return curLines.slice(Math.max(0, a), b + 1).join(' '); };
    const supabase = Object.keys(info?.deps || {}).some((d) => /^@supabase\//.test(d) || d === 'supabase') || /(^|\/)supabase\//i.test(rel) || exists(path.join(root || '.', 'supabase'));
    for (const l of lines) {
      if (/disable\s+row\s+level\s+security/i.test(l.text)) add('tat-rls', 'chan', l.no, `Dòng ${l.no} tắt RLS: bảng sẽ mở cho mọi người có anon key. Giữ RLS, thêm policy đúng thao tác theo auth.uid().`);
      // Policy chỉ cho ĐỌC công khai (for select using (true)) là cách làm đúng cho dữ liệu công khai như bảng giá, sản phẩm.
      if (/\b(using|with\s+check)\s*\(\s*true\s*\)/i.test(l.text) && !/\bfor\s+select\b/i.test(stmtAt(l.no))) add('policy-mo', 'canh_bao', l.no, `Dòng ${l.no}: policy (true) cho mọi người đọc/ghi. Giới hạn theo auth.uid() trừ khi dữ liệu thật sự công khai.`);
      if (/grant\s+all\s+on\b[^;]*\bto\s+(anon|public)\b/i.test(l.text)) add('grant-anon', 'canh_bao', l.no, `Dòng ${l.no}: cấp mọi quyền cho anon/public.`);
    }
    const created = [...cur.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?/gi)].map((m) => m[1]);
    if (supabase) for (const t of created) if (!new RegExp(`alter\\s+table\\s+(?:if\\s+exists\\s+)?(?:public\\.)?"?${t}"?\\s+enable\\s+row\\s+level\\s+security`, 'i').test(cur) && lines.some((l) => new RegExp(`create\\s+table[^\\n]*\\b${t}\\b`, 'i').test(l.text)))
      add('bang-chua-rls', 'canh_bao', 0, `Bảng ${t} mới tạo chưa bật RLS. Thêm: alter table ${t} enable row level security; và policy theo auth.uid().`);
  }
  // 4) Gỡ lớp bảo vệ có sẵn (kiểm chữ ký, kiểm đăng nhập, RLS).
  if (base) for (const [re, what] of PROTECT_TOKENS) {
    const before = countRe(re, base), after = countRe(re, cur);
    if (before > 0 && after < before) add('go-bao-ve', 'canh_bao', 0, `Bản sửa bỏ bớt ${what} trong ${rel} (${before} → ${after}). Nếu không cố ý, giữ lại; sửa nguyên nhân thay vì gỡ lớp bảo vệ.`);
  }
  // 5) Mẫu không an toàn hay gặp. Nguồn: OWASP (SQL injection, XSS), Veracode 2025.
  for (const l of lines) {
    const t = l.text;
    if (/\b(query|execute|queryRawUnsafe|executeRawUnsafe|exec)\s*\(\s*`[^`]*\b(SELECT|INSERT|UPDATE|DELETE)\b[^`]*\$\{/i.test(t) || /\b(query|execute)\s*\(\s*['"][^'"]*\b(SELECT|INSERT|UPDATE|DELETE)\b[^'"]*['"]\s*\+/i.test(t))
      add('sql-noi-chuoi', 'canh_bao', l.no, `Dòng ${l.no}: ghép dữ liệu vào câu SQL (dễ bị SQL injection). Dùng tham số ($1, ?) hoặc query builder.`);
    if (/dangerouslySetInnerHTML\s*=\s*\{\{\s*__html\s*:\s*(?!DOMPurify|sanitize|purify)/.test(t)) add('xss-html', 'canh_bao', l.no, `Dòng ${l.no}: chèn HTML thô. Nếu nội dung đến từ người dùng, làm sạch (DOMPurify) trước.`);
    if (/rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/.test(t)) add('tat-tls', 'canh_bao', l.no, `Dòng ${l.no} tắt kiểm chứng chỉ TLS. Sửa chứng chỉ/URL thay vì tắt.`);
    if (/\b(eval|new Function)\s*\(\s*(?!['"`])/.test(t)) add('eval', 'canh_bao', l.no, `Dòng ${l.no}: eval/new Function với dữ liệu động.`);
    if (/constructEvent\s*\(\s*JSON\.stringify/.test(t)) add('webhook-body', 'canh_bao', l.no, `Dòng ${l.no}: chữ ký webhook phải kiểm trên body gốc (req.text()/raw body), không phải JSON.stringify lại.`);
  }
  if (/credentials\s*:\s*true/.test(cur) && /origin\s*:\s*(['"]\*['"]|true)/.test(cur) && lines.some((l) => /credentials|origin/.test(l.text)))
    add('cors-mo', 'canh_bao', 0, `${rel}: CORS cho mọi origin kèm cookie. Liệt kê đúng domain được phép.`);

  // 6) Sửa ẩu: test, @ts-ignore, any, catch rỗng, đổi chữ ký hàm đang được dùng.
  if (isTest(rel)) {
    if (lines.some((l) => /\b(it|test|describe)\.(skip|only)\s*\(|\bx(it|describe)\s*\(/.test(l.text))) add('skip-test', 'canh_bao', 0, `${rel}: thêm .skip/.only làm bỏ qua test. Sửa mã cho test qua thay vì bỏ test.`);
    const bA = countRe(/\b(expect|assert)\s*[.(]/g, base), cA = countRe(/\b(expect|assert)\s*[.(]/g, cur);
    if (base && bA - cA >= 2) add('bot-assert', 'canh_bao', 0, `${rel}: bớt ${bA - cA} kiểm tra (expect/assert). Nếu test đúng yêu cầu, sửa mã chứ không sửa test.`);
    // Đổi giá trị mong đợi (cùng số kiểm tra nhưng nội dung khác): kiểu "sửa test cho xanh" hay gặp nhất.
    else if (base) {
      const asserts = (src) => String(src).split('\n').map((x) => x.trim()).filter((x) => /\b(expect|assert)\s*[.(]/.test(x));
      const now = new Set(asserts(cur));
      const changed = asserts(base).filter((x) => !now.has(x)).length;
      if (changed && bA - cA < 2) add('sua-mong-doi', 'canh_bao', 0, `${rel}: đổi ${changed} dòng kiểm tra (giá trị mong đợi) trong test. Nếu test đúng yêu cầu thì sửa mã cho test qua; chỉ sửa test khi chính test sai, và nói rõ lý do với người dùng.`);
    }
  } else if (!GENERATED.test(rel) && !isConfigFile(rel)) {
    const ign = lines.filter((l) => /@ts-(ignore|nocheck)|eslint-disable(?!-next-line\s+no-console)/.test(l.text)).length;
    const anyN = lines.filter((l) => /(:\s*any\b|\bas\s+any\b)/.test(l.text)).length;
    const tsIgn = lines.filter((l) => /@ts-(ignore|nocheck)/.test(l.text)).length;
    if (ign >= 1) add('ts-ignore', ign >= 3 ? 'canh_bao' : 'nhac', 0, tsIgn ? `${rel}: thêm ${ign} chỗ @ts-ignore/eslint-disable. Sửa kiểu cho đúng thay vì tắt kiểm tra.` : `${rel}: thêm ${ign} chỗ eslint-disable. Sửa đúng điều lint báo thay vì tắt luật (nếu buộc phải tắt, ghi lý do ngay cạnh).`);
    if (anyN >= 3) add('any', 'nhac', 0, `${rel}: thêm ${anyN} chỗ kiểu any. Khai kiểu thật để TypeScript bắt lỗi giúp.`);
    for (const l of lines) if (/catch\s*(\([^)]*\))?\s*\{\s*\}/.test(l.text)) { add('catch-rong', 'nhac', l.no, `Dòng ${l.no}: catch rỗng nuốt lỗi. Ít nhất ghi log hoặc báo người dùng.`); break; }
    if (base && CODE_EXT.test(rel)) {
      const b = exportedSigs(base), c = exportedSigs(cur);
      for (const [name, sig] of b) if (c.has(name) && c.get(name) !== sig) {
        const n = importersOf(root, name, rel);
        if (n > 0) add('doi-chu-ky', 'canh_bao', 0, `Đổi chữ ký hàm ${name} (${clip(sig, 60)} → ${clip(c.get(name), 60)}) trong khi ${n} tệp khác đang dùng. Giữ nguyên kiểu trả về/tham số, hoặc sửa hết nơi gọi.`);
      }
    }
  }
  // 7) Tệp phình to.
  const n = cur.split('\n').length;
  if (cfg.tep_dai && n > cfg.tep_dai && CODE_EXT.test(rel) && !GENERATED.test(rel) && !isTest(rel) && lines.length > 0) add('tep-dai', 'nhac', 0, `${rel} dài ${n} dòng. Khi xong việc, tách theo chức năng để AI đọc ít hơn, sửa ít lỗi hơn.`);
  // 8) Tệp mới trùng tên tệp có sẵn (Button2.tsx, button-copy.tsx…).
  if (!base && CODE_EXT.test(rel)) {
    const m = path.basename(rel).match(/^(.+?)([-_ ]?(copy|new|moi|v?\d+|old|backup|2))\.[^.]+$/i);
    if (m) {
      const stem = m[1].toLowerCase();
      const twin = listFiles(root, { max: 3000, ext: CODE_EXT }).find((r) => r !== rel && path.basename(r).replace(/\.[^.]+$/, '').toLowerCase() === stem);
      if (twin) add('tep-ban-sao', 'canh_bao', 0, `${rel} trông như bản sao của ${twin}. Sửa tệp có sẵn thay vì tạo bản mới.`);
    }
  }
  // 9) API lỗi thời theo phiên bản đang cài.
  if (cfg.api_loi_thoi) f.push(...checkDeprecated(rel, cur, lines, info).map((x) => ({ ...x, file: rel })));
  return f;
}

// ---------- API lỗi thời (theo hướng dẫn nâng cấp chính thức của từng thư viện) ----------
const inAppDir = (rel) => /(^|\/)(src\/)?app\//.test(rel);
const ROUTE_FILE = /(^|\/)(page|layout|route|default|template)\.[jt]sx?$/;
export function checkDeprecated(rel, cur, lines, info) {
  const out = [];
  if (!info) return out;
  const v = info.version;
  const hit = (re) => lines.find((l) => re.test(l.text));
  const add = (id, l, msg) => out.push({ id, sev: 'canh_bao', line: l?.no || 0, msg: `${l ? `Dòng ${l.no}: ` : ''}${msg}` });
  const next = v('next');
  if (atLeast(next, 13) && inAppDir(rel)) {
    // Nguồn: Next.js docs "Migrating from Pages to App Router".
    let l;
    if ((l = hit(/from\s+['"]next\/router['"]/))) add('next-router', l, 'App Router dùng next/navigation (useRouter, usePathname, useSearchParams), không dùng next/router.');
    if ((l = hit(/from\s+['"]next\/head['"]/))) add('next-head', l, 'App Router dùng export metadata / generateMetadata thay cho next/head.');
    if ((l = hit(/export\s+(async\s+)?function\s+(getServerSideProps|getStaticProps|getStaticPaths)\b/))) add('next-gssp', l, 'App Router không chạy getServerSideProps/getStaticProps: lấy dữ liệu trực tiếp trong Server Component.');
  }
  if (atLeast(next, 15)) {
    // Nguồn: Next.js 15 release notes, "Async Request APIs".
    let l;
    if (ROUTE_FILE.test(rel) && (l = hit(/\b(params|searchParams)\s*:\s*\{\s*[\w$]+\s*[?:]/))) add('next15-params', l, `Next ${next.raw}: params/searchParams là Promise. Khai kiểu Promise<{...}> và dùng await.`);
    if ((l = hit(/(?<!await\s)(?<!await\s\()\b(cookies|headers|draftMode)\(\)\.(get|set|has|getAll|delete)\b/))) add('next15-cookies', l, `Next ${next.raw}: cookies()/headers() là hàm async, dùng (await cookies()).get(...).`);
  }
  if (atLeast(v('tailwindcss'), 4) && /\.(css|scss)$/.test(rel)) {
    // Nguồn: Tailwind CSS v4 upgrade guide.
    const l = hit(/@tailwind\s+(base|components|utilities)/);
    if (l) add('tailwind4', l, 'Tailwind v4: thay các dòng @tailwind bằng @import "tailwindcss";');
  }
  {
    // Nguồn: Supabase docs — auth-helpers đã ngừng, chuyển sang @supabase/ssr.
    const l = hit(/from\s+['"]@supabase\/auth-helpers-(nextjs|react|sveltekit|remix)['"]/);
    if (l) add('supabase-auth-helpers', l, 'Gói @supabase/auth-helpers đã ngừng phát triển; dùng @supabase/ssr (createServerClient / createBrowserClient).');
  }
  if (atLeast(v('@supabase/supabase-js'), 2)) {
    // Nguồn: Supabase JS v2 migration guide.
    const l = hit(/\.auth\.(session|user)\(\)|\.auth\.signIn\(/);
    if (l) add('supabase-v2', l, 'supabase-js v2: dùng auth.getSession()/auth.getUser(), signInWithPassword/signInWithOAuth.');
  }
  if (atLeast(v('react-dom') || v('react'), 19)) {
    // Nguồn: React 19 upgrade guide (ReactDOM.render, hydrate đã bị gỡ).
    const l = hit(/\bReactDOM\.(render|hydrate)\s*\(|\bimport\s*\{[^}]*\b(render|hydrate)\b[^}]*\}\s*from\s*['"]react-dom['"]/);
    if (l) add('react19-render', l, 'React 19 đã gỡ ReactDOM.render/hydrate: dùng createRoot/hydrateRoot từ react-dom/client.');
  }
  if (atLeast(v('openai'), 4)) {
    // Nguồn: openai-node v4 migration guide.
    const l = hit(/new\s+(Configuration|OpenAIApi)\s*\(|\.createCompletion\s*\(|\.createChatCompletion\s*\(/);
    if (l) add('openai4', l, 'openai v4+: dùng const client = new OpenAI() và client.chat.completions.create(...).');
  }
  if (atLeast(v('express'), 5)) {
    // Nguồn: Express 5 migration guide.
    let l;
    if ((l = hit(/\bapp\.del\s*\(|\breq\.param\s*\(/))) add('express5', l, 'Express 5 đã gỡ app.del()/req.param(): dùng app.delete() và req.params/req.query/req.body.');
    if ((l = hit(/\.(get|use|all|post|put|delete)\s*\(\s*['"]\*['"]/))) add('express5-wildcard', l, "Express 5: ký tự '*' trong đường dẫn phải có tên, ví dụ '/*splat'.");
  }
  if (atLeast(v('mongoose'), 7)) {
    // Nguồn: Mongoose 7 migration guide (bỏ callback).
    const l = hit(/\.(find|findOne|findById|save|updateOne|deleteOne|create|exec)\([^)]*function\s*\(\s*err/);
    if (l) add('mongoose7', l, 'Mongoose 7+ bỏ callback: dùng await.');
  }
  return out;
}
