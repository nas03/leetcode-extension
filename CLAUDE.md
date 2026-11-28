# CLAUDE.md — LeetCode Problem Fetcher (VS Code extension)

<!-- Maintainer note: keep this file under 200 lines. Detail belongs in BACKLOG.md. -->

## What this is

A VS Code extension (`leetcode-problem-fetcher`, publisher `nas03`, v1.0.4). Command
`leetcode.fetchProblem` opens a QuickPick, searches LeetCode's public GraphQL API
(`POST https://leetcode.com/graphql/`, no auth), and inserts the problem description as a Python
docstring plus the python3 starter code into the active editor. Runtime dependency: `axios` only.

## Commands

| Command | What it does |
| --- | --- |
| `npm ci` | Install exactly from `package-lock.json` (npm is canonical; ignore `bun.lock`). |
| `npm run compile` | `tsc -p ./` → `out/`. |
| `npm test` | Vitest unit tests (`src/test/unit/**/*.test.ts`) — *after P0-1*. |
| `npm run lint` | ESLint 10 flat config — *after P0-1*. |
| `npm run check` | compile + lint + unit tests. **The gate.** — *after P0-1*. |
| `npm run test:ext` | Extension tests in a downloaded VS Code via `@vscode/test-electron` — *after P0-1*. |
| `npx vsce ls` | Files that would ship in the VSIX. |
| `npm run package` | Build a `.vsix` locally (allowed). `npm run publish` is **human-only**. |
| `node scripts/test/hook.test.js` | Table test for the push/publish guard hook. |

## Layout

```
src/extension.ts        activate(): registers the command, QuickPick + 300 ms debounce, inserts text
src/leetcodeCrawler.ts  LeetCodeCrawler: fetchProblem, searchProblems, HTML→text, examples removal,
                        uncommentClassDefinitions, docstring formatting, 5-min in-memory caches
src/test/unit/          vitest specs (pure logic, axios mocked)            — created by P0-1
src/test/suite/         mocha (tdd) specs run inside VS Code               — created by P0-1
src/test/runTest.ts     @vscode/test-electron launcher                     — created by P0-1
BACKLOG.md              the only source of "what to do next"
handoff/                evidence from the 2026-11-28 investigation (repros, fixtures, API captures,
                        verified toolchain files). Delete once BACKLOG has consumed it.
.claude/                loop skill, reviewer agent, guard hook, project settings
scripts/loop.sh         unattended driver for the loop
```

## Data flow

QuickPick input → debounce → `searchProblems(query)` (numeric prefix → `problemsetQuestionList`
windows; text → `searchKeywords`) → user picks → `fetchProblem(id, title, slug)` →
`question(titleSlug)` → `cleanHtmlContent` → `removeExamplesSection*` → `formatProblemContent`
(docstring) + `uncommentClassDefinitions(python3 snippet)` → `editor.edit` insert at (0,0).

## Conventions

- TypeScript 4.9 (`strict`), CommonJS output. **Never add `"type": "module"`** to `package.json`.
- Tabs in `package.json` (npm rewrites it with tabs); match the surrounding style elsewhere.
- Conventional Commits naming the backlog item: `fix(search): … (P0-10)`.
- Keep pure logic (parsing, HTML→text, formatting) out of `vscode` imports so vitest can test it.
- **UI seam:** extension tests drive the command through a function seam (`fetchAndInsert`, P0-5)
  instead of simulating QuickPick input; never block a test on user input.
- Network: unit tests never hit the live API — `vi.mock('axios', () => ({ default: { post: vi.fn() } }))`
  or the injected transport (P0-4). Fixtures of real responses live in `handoff/repro/api-probe/`.
- User-facing strings and settings go through `package.json` `contributes`; document them in README.
- Every user-visible change → `CHANGELOG.md` `## [Unreleased]`.

## Testing

- Unit: vitest 5, `vitest.config.mts` with `include: ['src/test/unit/**/*.test.ts']` (mandatory —
  the default glob also picks up compiled `out/**/*.test.js`).
- Extension: mocha 12 (`import Mocha from 'mocha'`, `ui: 'tdd'`, `mocha.addFile`). `runTests` must
  pass a short `--user-data-dir` under `os.tmpdir()` (macOS 103-char socket limit). First run
  downloads VS Code (~372 MB) into `.vscode-test/`.
- Tests tagged `KNOWN QUIRK (pinned, not endorsed)` pin current wrong behaviour; flip them on purpose
  when fixing the defect.

## Gotchas (verified 2026-11-28)

- `tsconfig.json` needs `"include": ["src"]`, otherwise root `*.mts` configs break `compile` (TS6059).
- Install order: `@types/node@^22` before vitest (vite 8 peer range), else npm ERESOLVE.
- `.vscodeignore`: `!out/**/*.js` overrides every `out/...` ignore → use `!out/*.js` + `out/test/**`.
  Root files ship by default — loop/dev files must be listed (see `handoff/toolchain/vscodeignore.final`).
- LeetCode API: `limit` silently capped at **100**; `total` ≈ 4124 with ids > 4100; paid-only
  problems return `content: null, codeSnippets: null`; SQL problems have no python3 snippet;
  malformed queries get HTTP 499 + an HTML "CSRF verification failed" page; daily problem query uses
  `questionId` (not `frontendQuestionId`).
- `nameToSlug` mangles apostrophes (`Pascal's Triangle` → wrong slug): always prefer the API's `titleSlug`.
- The default keybinding `cmd+d cmd+l` likely shadows VS Code's Cmd+D (see P0-11).
- `package-lock.json` is 2-space indented; the first `npm install` rewrites it entirely (expected once).
- Shell is zsh on macOS: no `PIPESTATUS`; `grep` may be ugrep — use `/usr/bin/grep` in scripts.

## Autonomy rules (binding for every session, interactive or `/iterate`)

1. **Never push, publish, tag, release, or open PRs.** No `git push`, `vsce publish`,
   `npm publish`, `gh pr create`, `gh release`. A human does these. Enforced by
   `.claude/settings.json` deny rules + `.claude/hooks/block-outward-actions.js`.
2. **Never commit on `main`.** The loop works on branch `autonomy`; a human reviews and merges.
3. **Never bump `version`** in `package.json` and never edit the published CHANGELOG sections —
   only `## [Unreleased]`.
4. **Never delete, skip or weaken a test** to get green. Fix forward or park the item.
5. **No new runtime dependencies** without a human decision (devDependencies are fine).
6. **Never destroy unknown work**: no `git reset --hard`, `git clean`, `git checkout -- .`, or stash
   on a tree you did not dirty. Park your own WIP on `wip/<item-id>`, never in `git stash`.
7. **Do not modify the guardrails**: `.claude/settings.json`, `.claude/hooks/**`, `scripts/loop.sh`,
   and this section. Propose changes in `BACKLOG.md` as "needs human".
8. **One backlog item per iteration**, ≤ ~400 changed lines, every change independently reviewed.
9. Unit tests are offline. The only network the loop uses is the npm registry and VS Code download.

## The loop

- One step: `/iterate` · `/iterate P0-4` · `/iterate status` (skill: `.claude/skills/iterate/SKILL.md`).
- Unattended: `scripts/loop.sh` (fresh `claude -p` per iteration, `dontAsk` allowlist, stops on
  `NOTHING_TO_DO`, repeated failures, or the iteration cap). Logs: `.claude/loop/logs/`.
- Reviewer subagent: `.claude/agents/loop-reviewer.md`.
- Backlog format: `### [ ] P0-3 · Title \`S\`` + **Why:** / **Done when:** / **Notes:** /
  **Attempts:**. Status `[ ]` Ready · `[~]` In progress · `[x]` Done · `[!]` Blocked.
  Sizes `S` ≤ ~100 lines, `M` ≤ ~300, `L` must be split.
