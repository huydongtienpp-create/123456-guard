# 123456 guard

**Make AI coding agents prove their work.** A single-file, zero-dependency guard that runs as hooks inside Claude Code, Codex, Cursor, Gemini CLI (and Devin/Windsurf via `.claude/settings.json`). It runs entirely on your machine: no AI calls, no code upload, no account.

[Tiếng Việt bên dưới](#tiếng-việt)

## Install (60 seconds)

In your project folder:

```sh
# macOS / Linux
curl -fsSL https://123456.vn/guard.sh | sh

# Windows (PowerShell)
irm https://123456.vn/guard.ps1 | iex

# or straight from this repo
npx github:huydongtienpp-create/123456-guard install
```

This copies one file to `.123456/guard.mjs` and writes hooks for the agents it finds. Codex asks you to trust the hooks once (`/hooks`). Remove everything with:

```sh
node .123456/guard.mjs uninstall
```

Requires Node.js 18+.

## What it does

| | What you get | How |
|---|---|---|
| **Blocks destructive actions** | No lost data or leaked keys from a rushed command | Denies unsafe `rm -rf`, `git push --force`, `DROP`/`TRUNCATE`, Prisma/Rails/Drizzle resets, deleting Vercel/Supabase/GitHub projects, reading `.env`, writing secrets into code |
| **Checks every edit** | Fewer duplicates and security slips, fixed while the agent still has context | Flags duplicated code, deprecated APIs, npm packages that don't exist or look like typosquats, tests edited to pass, RLS turned off |
| **Proof before "done"** | The agent can't hand you code that doesn't run | When the agent stops, the guard runs your typecheck, lint and tests; failures send it back to fix (max 3 rounds). No tests → one note, no extra turns |
| **Attacks price and data-access code** | Catches bugs hidden behind green tests: client-sent prices, users reading each other's records | Declare your `quote()` / `readRecord()` in `.123456/proofs.json`; the guard mutates prices, quantities and viewers in a sandbox. Lock the grader with `proof approve` so the agent can't rewrite it |
| **Secret scan on install** | Know which keys must be rotated now, without panicking over a normal `.env` | Separates keys committed to Git from keys that only exist locally (git-ignored) |
| **Pre-launch check** | One list before real users arrive | `prelaunch`: no critical vulns, `.env` not in git, Supabase RLS, payment webhook signatures (Stripe, VNPay, MoMo, payOS), server-side amounts, error tracking, rate limits, backups |

### Commands

```
node .123456/guard.mjs install | uninstall
node .123456/guard.mjs proof [--all] [--json] [--seed=N]
node .123456/guard.mjs proof approve          # only you, never the agent
node .123456/guard.mjs credentials [--json]
node .123456/guard.mjs deployment <https-origin> <commit> [--json]
node .123456/guard.mjs check [--network] [--json]
node .123456/guard.mjs prelaunch [--json]
node .123456/guard.mjs report [--json] [--days=7]
node .123456/guard.mjs github                 # adds a CI workflow
```

### Design rules

- **Evidence over heuristics.** Heuristics only decide *when* to ask for proof; tests and real checks decide *whether* it's safe. No proof, no "vulnerability" claim, so false alarms stay low.
- **Fail open.** If the guard itself errors, the agent continues and you get a note; it never bricks your session.
- **Local only.** The only network call is to the npm registry when the agent installs a package, to catch hallucinated or typosquatted names.

Messages to the agent are currently in Vietnamese (the project started for Vietnamese vibe coders). Modern agents follow them fine; English messages are on the roadmap.

## Optional: 123456.vn

The guard works fully on its own. If you want more, [123456.vn](https://123456.vn) adds an MCP server: `diagnose_error` (root cause + fix for build/runtime errors), `check_ui` (real-browser UI check), `scan_url`, `find_design_reference` (measured design library) and more. Free.

## Development

```sh
npm test             # rebuilds check + 41 tests (node:test)
node scripts/build.mjs   # src/*.mjs → dist/guard.mjs
```

The source lives in `src/` as numbered parts; `dist/guard.mjs` is the single file users get. Always rebuild before committing (CI fails if `dist` is stale).

## License

MIT © 123456.vn

---

## Tiếng Việt

**Bắt AI lập trình chứng minh việc nó làm.** Một tệp duy nhất, không cần thư viện, chạy dưới dạng hook trong Claude Code, Codex, Cursor, Gemini CLI. Chạy hoàn toàn trên máy bạn: không gọi AI, không gửi mã đi đâu, không cần tài khoản.

**Cài:** trong thư mục dự án chạy `curl -fsSL https://123456.vn/guard.sh | sh` (macOS/Linux) hoặc `irm https://123456.vn/guard.ps1 | iex` (Windows). Gỡ: `node .123456/guard.mjs uninstall`.

**Làm gì:**
- **Chặn việc nguy hiểm:** lệnh xóa dữ liệu, ép đẩy git, xóa database, đọc `.env`, ghi khóa bí mật vào code.
- **Soi ngay sau mỗi lần sửa:** code trùng lặp, API lỗi thời, gói npm không tồn tại hoặc giả tên, test bị sửa cho qua, RLS bị tắt.
- **Kiểm tra trước khi AI báo xong:** chạy typecheck, lint, test của dự án; còn lỗi thì AI phải sửa tiếp, tối đa 3 vòng.
- **Kiểm phần tính tiền và quyền xem dữ liệu:** khai báo trong `.123456/proofs.json`, guard đổi giá, số lượng, người xem để thử; khóa bộ chấm bằng `proof approve`.
- **Rà khóa bí mật:** tách khóa đã vào Git (phải đổi ngay) với khóa chỉ nằm trên máy.

Muốn AI tự tìm nguyên nhân lỗi, khám giao diện bằng trình duyệt thật, tìm mẫu giao diện: kết nối thêm [123456.vn](https://123456.vn) (miễn phí).
