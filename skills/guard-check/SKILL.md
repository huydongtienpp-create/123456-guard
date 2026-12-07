---
name: guard-check
description: Run the 123456 Guard project health check or pre-launch checklist and act on the plan. Use when the user asks to clean up the codebase, find duplicate or unused code, check security before launch, or asks "is this ready to ship?".
---

Run the guard bundled with this plugin from the project root and read its JSON:

- Health check (score A–F, duplicates, unused files and packages, security holes, missing tests):
  `node "${CLAUDE_PLUGIN_ROOT}/dist/guard.mjs" check --json`
- Pre-launch checklist (secrets in git, Supabase RLS, payment webhook signatures, rate limits, error tracking, backups):
  `node "${CLAUDE_PLUGIN_ROOT}/dist/guard.mjs" prelaunch --json`
- Leaked credentials in the workspace: `node "${CLAUDE_PLUGIN_ROOT}/dist/guard.mjs" credentials --json`

How to act on the result:

1. Tell the user the grade or readiness in one line, then the few items that matter most (errors before warnings).
2. Each `plan` item carries a ready-made `prompt`. Work through them one at a time, smallest safe change first, running the project's tests after each.
3. Items marked "possibly unused" are candidates, not facts: search for dynamic imports, config references and framework entry files before deleting anything, and ask the user before removing files.
4. `self_confirm` items cannot be checked from code (backups, dashboard settings): list them for the user instead of claiming they pass.
5. Never paste secret values into the chat. If a real key was committed, tell the user to rotate it.
