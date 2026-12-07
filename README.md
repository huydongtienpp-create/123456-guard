# 123456 guard

**Stop AI coding agents from breaking your app, leaking your keys, or saying "done" when it isn't.**

One file you drop into your project. It watches Claude Code, Codex, Cursor and Gemini CLI (plus Devin/Windsurf via `.claude/settings.json`) while they work. Free, open source, no account, nothing leaves your machine.

![123456 guard blocking rm -rf, flagging SQL injection and copied code, and refusing "done" while tests fail](https://raw.githubusercontent.com/huydongtienpp-create/123456-guard/main/docs/demo.gif)

*Real guard output, recorded from `scripts/demo`.*

[![test](https://github.com/huydongtienpp-create/123456-guard/actions/workflows/test.yml/badge.svg)](https://github.com/huydongtienpp-create/123456-guard/actions/workflows/test.yml) · [Tiếng Việt bên dưới](#tiếng-việt)

## What you get

- **Your data stays safe.** The agent can't run an unsafe `rm -rf`, force-push over your history, drop or reset your database, or delete your Vercel / Supabase / GitHub project in a hurry.
- **Your keys stay secret.** It can't read `.env` or hard-code API keys. On install you see exactly which keys already leaked into Git (rotate those now) versus keys that only live on your machine (fine).
- **"Done" means it actually runs.** Before the agent may finish, your typecheck, lint and tests must pass. If not, it goes back and fixes them (max 3 rounds), while it still remembers what it changed.
- **No fake fixes.** Editing or deleting tests just to turn them green is caught.
- **No hallucinated packages.** npm packages that don't exist, or look like typosquats of real ones, are flagged before they land in your project.
- **Money and privacy bugs caught, even when tests are green.** Prices trusted from the browser, one user reading another user's records: the guard attacks your price and data-access code in a sandbox with changed prices, quantities and viewers.
- **Ready for real users.** One pre-launch checklist: Supabase RLS, payment webhook signatures, server-side amounts, error tracking, rate limits, backups.
- **Zero cost, zero friction.** No dependencies, no AI calls, no extra tokens unless something is actually wrong. If the guard itself fails, your agent keeps working.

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

### Or as a Claude Code plugin (all your projects at once)

```
/plugin marketplace add huydongtienpp-create/123456-guard
/plugin install 123456-guard@guard-123456
```

The plugin runs the same guard in every project you open that has a `.git` folder or `package.json`, and stays quiet everywhere else. If a project already has the per-project install, the plugin steps aside so nothing runs twice. It also adds a `guard-check` skill: ask Claude "is this ready to ship?" or "clean up this codebase" and it runs the health check or pre-launch list and works through the plan.

The per-project install below is still the way to go for Codex, Cursor and Gemini CLI, and when you want the whole team (and CI) on the same rules through Git.

This copies one file to `.123456/guard.mjs` and writes hooks for the agents it finds. Codex asks you to trust the hooks once (`/hooks`). Remove everything with:

```sh
node .123456/guard.mjs uninstall
```

Requires Node.js 18+. The price and data-access proofs run in Node's permission sandbox and need Node 20+ (22.13+ recommended); on Node 18 they report `unmeasured` instead of guessing.

## How it works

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
- **Measured on real projects.** Every release is run against popular starters (Next.js SaaS, Supabase, FastAPI, Firebase, VNPay) to keep false alarms down: generated code, test files, shadcn `components/ui`, data tables, sample `.env` files and local Supabase demo keys are not reported as problems.
- **Local only.** The only network call is to the npm registry when the agent installs a package, to catch hallucinated or typosquatted names.

### Language

Every message (to the agent and to you) comes in English or Vietnamese. The guard picks, in order: the `GUARD_LANG` environment variable (`en` / `vi`), `"language"` in `.123456/config.json`, then your system language. Set it at install time with `install --lang=en` or `--lang=vi`, or edit the config later.

### Limits (read this)

- **An accident guard, not a sandbox.** It stops the destructive commands agents actually reach for (`rm -rf`, `find -delete`, `Remove-Item -Recurse`, `rd /s`, inline `shutil.rmtree`/`fs.rmSync`, force-push, database resets, `base64 | sh`…). A determined attacker can still write a script that deletes files. For untrusted code, run the agent in a container or VM.
- **Pattern checks can be wrong.** Edit review and the health check use patterns, not a full parser. If a warning is wrong, add the comment `123456-bo-qua` on that line and please [report the false alarm](https://github.com/huydongtienpp-create/123456-guard/issues/new?template=false-alarm.yml).
- **"Done" is only as good as your tests.** With no test script the guard can only check typecheck/lint and tells you so once.
- **Proofs need Node 20+.** On Node 18 they report `unmeasured` instead of guessing.

## Optional: 123456.vn

The guard works fully on its own. If you want more, [123456.vn](https://123456.vn) adds an MCP server: `diagnose_error` (root cause + fix for build/runtime errors), `check_ui` (real-browser UI check), `scan_url`, `find_design_reference` (measured design library) and more. Free.

## Development

```sh
node scripts/build.mjs   # src/*.mjs → dist/guard.mjs
npm test                 # build check + all tests (CI: Linux, macOS, Windows · Node 20/22, plus a Node 18 smoke test)
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the layout, rules for new checks and the glossary of internal names.

## License

MIT © 123456.vn

---

## Tiếng Việt

**Không để AI lập trình làm hỏng app, làm lộ khóa bí mật, hay báo "xong" khi chưa chạy được.**

Một tệp duy nhất đặt trong dự án, giám sát Claude Code, Codex, Cursor, Gemini CLI trong lúc chúng làm việc. Miễn phí, mã nguồn mở, không cần tài khoản, không gửi mã đi đâu.

**Bạn được gì:**
- **Không mất dữ liệu:** AI không thể chạy `rm -rf` nguy hiểm, ép đẩy git đè lịch sử, xóa hay reset database, xóa dự án Vercel / Supabase / GitHub.
- **Không lộ khóa:** AI không đọc được `.env`, không ghi khóa vào code. Lúc cài, bạn biết ngay khóa nào đã lộ lên Git (phải đổi) và khóa nào chỉ nằm trên máy (bình thường).
- **"Xong" là chạy được thật:** trước khi AI báo xong, typecheck, lint, test phải qua; còn lỗi thì AI sửa tiếp (tối đa 3 vòng) khi còn nhớ mình vừa sửa gì.
- **Không sửa test cho qua:** AI sửa hay xóa test để test xanh sẽ bị bắt.
- **Không cài gói "ảo":** gói npm không tồn tại hoặc giả tên gói thật bị báo trước khi vào dự án.
- **Bắt lỗi tiền và quyền xem dữ liệu dù test đã xanh:** lấy giá từ trình duyệt, người này xem được dữ liệu người kia. Guard đổi giá, số lượng, người xem để tấn công thử phần tính tiền và đọc dữ liệu.
- **Sẵn sàng cho người dùng thật:** một danh sách trước ra mắt: RLS Supabase, chữ ký webhook thanh toán (Stripe, VNPay, MoMo, payOS), tính tiền ở máy chủ, theo dõi lỗi, giới hạn tần suất, sao lưu.
- **Không tốn gì:** không thư viện, không gọi AI, không tốn thêm token khi mọi thứ ổn. Guard có lỗi thì AI vẫn làm việc bình thường.

**Cài:** trong thư mục dự án chạy `curl -fsSL https://123456.vn/guard.sh | sh` (macOS/Linux), `irm https://123456.vn/guard.ps1 | iex` (Windows) hoặc `npx github:huydongtienpp-create/123456-guard install`. Gỡ: `node .123456/guard.mjs uninstall`. Dùng Claude Code: có thể cài một lần cho mọi dự án bằng plugin: `/plugin marketplace add huydongtienpp-create/123456-guard` rồi `/plugin install 123456-guard@guard-123456` (plugin chỉ chạy trong thư mục có `.git`/`package.json`, và tự nhường nếu dự án đã cài riêng). Thông báo có tiếng Việt và tiếng Anh: cài từ 123456.vn mặc định tiếng Việt; đổi bằng `install --lang=vi|en`, `"language"` trong `.123456/config.json` hoặc biến môi trường `GUARD_LANG`. Cần Node.js 18+; phần kiểm tính tiền và quyền xem dữ liệu cần Node 20+ (khuyến nghị 22.13+), Node 18 sẽ báo "chưa đo được" thay vì đoán.

Muốn AI tự tìm nguyên nhân lỗi, khám giao diện bằng trình duyệt thật, tìm mẫu giao diện: kết nối thêm [123456.vn](https://123456.vn) (miễn phí).
