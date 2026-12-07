# Contributing

Thanks for helping! Bug reports about **false alarms** are the most valuable thing you can send: the guard is only useful if agents can trust what it says.

## Layout

```
src/            the guard, split into parts (concatenated in file-name order)
  1-core.mjs                 utilities, config, state, git, file listing, message language
  2-credential-preflight.mjs workspace key scan shown on install
  2-rules.mjs                command blocking, secret reads, edit review, deprecated APIs
  3-impact.mjs               dependency graph for proofs
  3-proof.mjs                price / data-access proofs in Node's permission sandbox
  3-release.mjs              deployment commit check
  3-reuse.mjs                duplicate code, npm package checks, loop guard, token usage
  4-hook.mjs                 hook entry point for each agent
  5-cli.mjs                  install, check, prelaunch, report, CI, command line
dist/guard.mjs  the single file users get (generated, committed)
hooks/, .claude-plugin/, skills/   the Claude Code plugin
test/           node:test suites
```

Because the parts are concatenated into one module, helpers defined in an earlier part are visible in later ones without imports.

## Workflow

```sh
node scripts/build.mjs   # after editing src/, regenerate dist/guard.mjs
npm test                 # build check + all tests (Linux, macOS, Windows; Node 20+)
```

- No runtime dependencies, ever. The guard must stay one file that runs on a bare Node.
- Fail open: if the guard itself errors, the agent must be able to continue.
- Every new rule needs a test for what it catches **and** a test for what it must not catch (see `test/guard-commands.mjs`, `test/guard-accuracy.mjs`).
- User-facing text goes through `L('Vietnamese', 'English')`. `test/guard-english.mjs` fails if any Vietnamese text leaks into English mode.
- Before a release, run the guard on a few real starters (Next.js SaaS, Supabase, FastAPI…) and check that the grade and warnings make sense.

## Internal names (glossary)

The project started for Vietnamese vibe coders, so some internal identifiers are Vietnamese. They are kept because they are stored in users' `.123456/state.json`, `log.jsonl` and older config files. Everything users and agents see is translated: the config file uses English keys (`CONFIG_EN`), JSON output uses English keys (`JSON_EN`, `JSON_VAL`), and messages go through `L()`.

| Internal | Meaning | | Internal | Meaning |
|---|---|---|---|---|
| `chan` | block (severity) | | `so_lieu` | metrics |
| `canh_bao` | warning (severity) | | `chi_tiet` | details |
| `nhac` | note (severity) | | `ke_hoach` | plan |
| `nghiem_thu` | done check | | `muc` | item / group |
| `toi_da_vong` | max rounds | | `trang_thai` | status |
| `trung_lap` | duplication | | `dat` / `loi` | passed / error |
| `lo_hong` | vulnerability | | `tu_xac_nhan` | self-check |
| `tep` / `dong` | file / line | | `goi` | package |
| `luong` | user flow | | `viec` / `mo_ta` | task / description |
| `bo_qua` | ignore | | `cho_phep_lenh` | allowed commands |

Finding ids (`rm-rf`, `lo-khoa` = leaked key, `tat-rls` = RLS disabled, `code-trung` = duplicate code, …) are stable and appear in logs; don't rename them.
