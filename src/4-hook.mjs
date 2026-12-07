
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
