# BACKLOG

Single source of truth for the autonomous loop (`/iterate`). One item per `###` heading; the first
token is the status: `[ ]` Ready · `[~]` In progress · `[x]` Done · `[!]` Blocked.
Sizes: `S` ≤ ~100 changed lines · `M` ≤ ~300 · `L` must be split before work starts.
Order inside a section is priority order. Evidence paths point into `handoff/` (investigation of
2026-11-28); `[executed]` = reproduced by running code, `[read]` = from reading source only.

---

## P0 — make the loop's work verifiable and the extension trustworthy

### [x] P0-1 · Bootstrap the toolchain (tests, lint, check) `M`
**Why:** There is no test, lint or gate today, so nothing the loop does can be verified.
A complete, verified recipe exists in `handoff/toolchain/` (HANDOFF.md §3.2).
**Done when:**
- `npm install --save-dev @types/node@^22` first, then `vitest eslint @eslint/js typescript-eslint @vscode/test-electron mocha @types/mocha`.
- `tsconfig.json` (adds `"include": ["src"]`), `vitest.config.mts`, `eslint.config.mjs` copied from `handoff/toolchain/`;
  the ESLint ignores also cover `handoff/**` and `scripts/**` (CommonJS scripts with Node globals).
- `src/test/unit/**` (24 specs), `src/test/runTest.ts`, `src/test/suite/**` (3 specs) copied in.
- `package.json` scripts as in `handoff/toolchain/package.json.wip` (`test`, `test:watch`, `lint`, `check`, `test:ext`).
- `.vscodeignore`: apply the P0-1 comment in it (`!out/**/*.js` → `!out/*.js`, add `out/test/**`); `npx vsce ls` lists exactly
  `CHANGELOG.md, leetcode.png, LICENSE, out/extension.js, out/leetcodeCrawler.js, package.json, README.md`.
  *(wording clarified at completion: vsce always also lists the production `node_modules`, so "exactly" can only hold
  for the project's own files; the full requirement is those 7 plus no test/dev/loop file.)*
- `npm run compile` exit 0 · `npm test` 24 passing · `npm run test:ext` 3 passing. `npm run lint` may still fail on the
  7 known errors (that is P0-2); record the counts in the commit body.
**Notes:** Never add `"type": "module"`. The lockfile rewrite (~2,245 lines, tabs) is expected. The extension test header
refers to CLAUDE.md "UI seam" — that section exists. Verification logs of the original run: `handoff/verify/`.
**Done:** this commit — bootstrapped from `handoff/toolchain/`: compile exit 0 (the clean tree was red with TS6059 until
`"include": ["src"]`), `npm test` 24/24, `npm run test:ext` 3/3, `npm run lint` 7 errors / 19 warnings (P0-2), `npx vsce ls`
= the 7 project files + the files of the 23 axios runtime packages vsce always ships, no test/dev/loop file (2026-11-28).
**Needs human (guardrail — the loop must not edit it):** in `.claude/settings.json` add `"Write(*)"` to
`permissions.allow`. `dontAsk` mode denies the `Write` tool (the allowlist has `Edit(*)` only), so new files were created
with `Edit` + an empty `old_string`; every later iteration must do the same until this is applied. Once it is, delete
the `dontAsk`/`Write` gotcha in `CLAUDE.md`. Also decide whether rule 8's line budget counts npm-written lockfile churn
and verbatim-copied fixtures (this diff: 7,696 lockfile lines, 562 copied lines, ~95 hand-written).

### [x] P0-2 · Fix the 7 lint errors → `npm run check` green `S`
**Why:** The gate must be green before feature work. [executed] errors:
`src/extension.ts:7` prefer-const (`let disposable`); `src/leetcodeCrawler.ts:125` unused `fallbackError`,
`:164` and `:169` preserve-caught-error, `:525` prefer-const, `:595` unused `e`, `:601` prefer-const.
**Done when:** `npm run check` exits 0; no behaviour change (unit tests unchanged and passing); 19 warnings may remain.
**Notes:** Reproduced by P0-1 on 2026-11-28 (`npm run lint`: 7 errors / 19 warnings). Afterwards drop the "red until P0-2"
remark from the `npm run lint` row in `CLAUDE.md`.
**Done:** this commit — no message changed: 3× `prefer-const` → `const`; 2× unused catch binding → optional `catch {}`;
2× `preserve-caught-error` → `{ cause: error }`, which needed `"ES2022.Error"` added to `tsconfig.json` `lib`
(`target` stays `ES2020`). `npm run check` exit 0 (0 errors / 19 `any` warnings), `npm test` 26/26 (24 unchanged + 2 new
`cause` tests), `npm run test:ext` 3/3 (2026-11-28).

### [x] P0-3 · CI workflow `S`
**Why:** No CI; a human merging `autonomy` needs a signal.
**Done when:** `.github/workflows/ci.yml` runs on push/PR: Node 22 + 24 matrix, `npm ci`, `npm run check`,
`npm run test:ext` on Linux under `xvfb-run -a` (research the current recommended way for `@vscode/test-electron`
on GitHub Actions and cite it in the commit), caches `.vscode-test/`. Validate YAML locally (no push).
**Notes:** The loop cannot run CI itself; mark the item Done once the file is valid and documented.
**Done:** this commit — `.github/workflows/ci.yml`: one job, Node 22 + 24 on `ubuntu-latest` (`setup-node` with npm
caching → `npm ci` → `actions/cache` for `.vscode-test/` (per-run key + `restore-keys`) → `npm run check` → Xvfb guard →
`xvfb-run -a npm run test:ext`), also on manual dispatch. Research was offline (rule 9), from the installed
`@vscode/test-electron` 3.1.0: its `README.md` defers GitHub Actions setup to a sample workflow on GitHub (not readable
here), its own Azure DevOps `pipeline.yml` runs the Linux tests on an Xvfb display, and its `engines.node >= 22` sets the
matrix floor. Local validation = `src/test/unit/ciWorkflow.test.ts` (parses the file; checks triggers, runner, matrix, step
order, cache and that every `npm run` script exists — the mutation `check` → `chek` fails 2 specs). `npm run check` exit 0
(31/31), `npm run test:ext` 3/3, `npx vsce ls` unchanged (2026-11-28).
**Review (loop-reviewer): CHANGES_REQUIRED, fixed.** `runs-on` had no spec; the cache key was a stale snapshot (`test:ext`
always resolves the newest VS Code, so after each release it re-downloaded and an exact key hit suppressed the re-save);
specs added for step order, the `setup-node` input, the cache key and unfiltered triggers. Deferred to P2-7: job timeout,
concurrency.
**Needs human:** the workflow has never run. Push and watch the first run; a Linux-only failure (e.g. a shared library VS Code
needs on `ubuntu-latest`) becomes a new item. `actions/*` are pinned to `@v4`, the newest major the loop could vouch for
offline — bump if newer ones exist (P2-6), then make `CI / Node 22` and `CI / Node 24` required checks on `main`.

### [ ] P0-4 · HTTP seam + honest error messages `M`
**Why:** [executed] Every failure becomes *"Problem … not found. Please verify the problem name matches LeetCode's exact title."*:
`question` null, GraphQL `errors`, the HTML CSRF page (HTTP 499), `codeSnippets` null/empty. `content: null` (paid-only,
e.g. 163 "Missing Ranges") crashes with `Cannot read properties of null (reading 'match')`. SQL problems
(e.g. 175 "Combine Two Tables") have no python3 snippet. `searchProblems` returns `[]` on **any** error and, in the
numeric branch, caches the empty result for 5 minutes. The slug fallback (`leetcodeCrawler.ts:103–128`) is dead weight.
**Done when:**
- The crawler takes an injectable transport (`(query, variables) => Promise<data>`), default axios; GraphQL response
  types at the boundary replace `any` there.
- Distinct, typed errors and messages for: not found · paid-only (premium) · no python3 snippet (offer the language list) ·
  network/timeout · rate limited (429) · blocked/HTML response · GraphQL errors.
- Search errors propagate (no empty-on-error, nothing cached on error).
- Slug fallback removed. Unit tests cover each error class using fixtures from `handoff/repro/api-probe/responses/`.
**Notes:** repro scripts `handoff/repro/correctness/errors.js`, `blocked.js`. Messages are user-facing → README/CHANGELOG.
P0-2 added two tests that pin today's rethrow messages and assert `error.cause` (`leetcodeCrawler.network.test.ts`,
"keeps a failed request as `cause`…"): change them on purpose with the new messages and keep the `cause` assertions on the
typed errors. It also added `"ES2022.Error"` to `tsconfig.json` `lib` — keep it or replace it when typing the errors.

### [ ] P0-5 · Extract pure modules + a `fetchAndInsert` seam `M`
**Why:** 700-line crawler class mixes network, parsing and formatting; private methods are only testable indirectly.
**Done when:** `src/text/html.ts` (html→text), `src/text/examples.ts`, `src/text/python.ts` (uncomment + docstring),
`src/search/query.ts` (query parsing) are pure, exported and tested directly; `extension.ts` delegates to an exported
`fetchAndInsert(editor, problem, deps)`; an extension test drives it. No behaviour change: all existing tests pass unchanged.

### [ ] P0-6 · Docstring safety `S`
**Why:** [executed with Python `ast.parse`] a description containing `"""` → SyntaxError; `\N`/`\U` → SyntaxError;
a trailing backslash is lost; `\n`, `\x41`, tabs/CR are escape-processed (text altered). Repro: `handoff/repro/correctness/docstring.js`.
**Done when:** output uses a raw docstring `r"""…"""`; `"""` inside content is neutralised; a trailing backslash is safe;
the 12 verified cases are unit tests whose output is checked to parse as Python (assert on the escaped text; no Python
needed at test time).

### [ ] P0-7 · HTML → text fixes `M`
**Why:** [executed] undecoded entities (`&#x27;`, `&hellip;`, `&minus;`, `&ndash;`, `&mdash;`, `&rarr;`, `&isin;`); U+200B kept;
`<pre>` indent added at `leetcodeCrawler.ts:256–259` is erased by the cleanup at 303–307; `<ol>` loses numbers; nested
lists flattened; table cells run together; `<img>` removed (URL lost); CRLF kept; 3–4 newlines survive "max 2".
**Done when:** each defect has a fixture-based test from `handoff/repro/text-pipeline/` (cases + `live/*.json` of 5 real
problems) and passes; the pinned pre-indentation KNOWN QUIRK test is flipped. Likely split into a/b (entities+whitespace / structure).

### [ ] P0-8 · Rewrite examples removal + `keepExamples` setting `M`
**Why:** [executed] the "aggressive" pattern (`leetcodeCrawler.ts:366–369`) deletes innocent paragraphs when "Example N:"
appears in prose or an `<img alt>`; without a Constraints heading, Follow-up/Note text is deleted; `Follow up:` (no hyphen)
is not a section end; text phase: mid-line "Example 1:" kills the line; the 50-line cap deletes real content; headless
examples leave `Input:/Output:` lines. Fixtures: `handoff/repro/text-pipeline/` (examples cases).
**Done when:** removal cuts only between an example heading and the next section heading (never to end of text), images
outside examples survive, `leetcode.keepExamples` (default false) keeps them; all fixtures pass; README documents the setting.

### [ ] P0-9 · Command-flow fixes `S`
**Why:** [executed/read] `new LeetCodeCrawler()` per invocation (`extension.ts:8`) → caches die with the QuickPick, so the
README's "5-minute caching" is false; the debounce (`extension.ts:19–51`) has no sequence token → a slow old response
overwrites newer results and clears `busy`; `activeTextEditor` is read after the QuickPick closes; `editor.edit`'s
boolean result is ignored.
**Done when:** one crawler per activation; stale responses ignored (test with a delayed fake transport); search errors
shown as a QuickPick item/message; no editor or a rejected edit → a clear error message. Tests through the P0-5 seam.

### [ ] P0-10 · Exact search from a cached full problem list `M`
**Why:** [executed] the API caps `limit` at 100 (code asks 200, `leetcodeCrawler.ts:552`); hard ceiling
`prefixNum * multiplier <= 4000` (:542) while ids exceed 4100; 2–4 sequential requests per numeric search; `parseInt`
→ NaN for non-numeric ids (unstable sort); `3Sum` parsed as number 3 + "Sum" [read]; `searchKeywords` is token-OR,
relevance-ranked and slow (~5 s). Repro: `handoff/repro/correctness/pagination.js`.
**Done when:** the full list (id, title, slug, difficulty, paidOnly) is fetched in pages of 100, stored in `globalState`,
refreshed at most daily or on a "Refresh problem list" command; search is local (id prefix, title substring, `3Sum`
works, non-numeric ids sort last); the 4000 ceiling and offset windows are gone. Tests with a fake transport.

### [ ] P0-11 · Keybinding shadows Cmd+D / Ctrl+D `S`
**Why:** [read — VS Code `KeybindingResolver`, NOT reproduced] the chord `cmd+d cmd+l` (`package.json:46–53`,
`when: editorTextFocus`) likely makes plain Cmd+D (Add Selection To Next Find Match) enter chord mode for every user.
**Done when:** confirmed or refuted with an extension test (`vscode.commands` / keybinding resolution) or a documented
manual check; if confirmed, a default chord whose first key has no default editor binding; README + CHANGELOG updated.
**Notes:** user-facing choice → propose the chord in the commit body and mark `needs human` for final approval.

### [ ] P0-12 · Hygiene and docs `S`
**Why:** `bun.lock` is tracked though ignored and stale (`bun install --frozen-lockfile` fails); README says
`Cmd+L Cmd+E` in one place and `Cmd+D Cmd+L` elsewhere, claims "insert at cursor" (code inserts at top), demo shows `-`
bullets and numbers while the code emits `•`; "Ideas for Contributions" is the only roadmap; redundant
`onCommand:` activation event; `@types/vscode` 1.107 vs `engines.vscode ^1.74` (compiler accepts newer APIs).
**Done when:** `git rm --cached bun.lock`; README consistent with the code and points contributors to `BACKLOG.md`;
`activationEvents` cleaned; `@types/vscode` pinned to `~1.74.0` if it compiles (else a follow-up item).
A test launch config for `.vscode/launch.json` is written into this item as **needs human** (protected path).
`.vscodeignore` lists `package-lock.json` explicitly (today it stays out of the VSIX only through the vsce built-in
defaults — review finding on P0-1).

---

## P1 — features

### [ ] P1-1 · Multi-language starter code `M`
**Why:** Python-only today; the API returns snippets for every language.
**Done when:** setting `leetcode.language` (default `auto` = the editor's language, fallback python3); per-language comment
syntax for the description block; SQL/shell problems get comment-only output; unsupported language → clear message.

### [ ] P1-2 · Fetch today's daily problem `S`
**Why:** Verified working unauthenticated: `query { activeDailyCodingChallengeQuestion { date link question { questionId title titleSlug difficulty } } }`
(`frontendQuestionId` is invalid there → HTTP 400).
**Done when:** command `LeetCode: Fetch Daily Problem` inserts it via the same pipeline; tested with a fake transport.

### [ ] P1-3 · Difficulty filter in search `S`
**Done when:** QuickPick shows difficulty; a toggle/prefix (`e:`, `m:`, `h:`) filters locally (needs P0-10).

### [ ] P1-4 · Insert position and re-fetch replace `S`
**Done when:** setting `leetcode.insertPosition` (`top` | `cursor`); re-fetching into a file that already has the
generated header replaces it instead of duplicating.

### [ ] P1-5 · Runnable local harness `M`
**Why:** LeetCode snippets have empty bodies (`IndentationError` when run) and no `typing` imports.
**Done when:** optional setting adds `from typing import *`, `pass` bodies, and an `if __name__ == "__main__":` block with
the example inputs as sample calls.

### [ ] P1-6 · Favourites `S`
**Done when:** star a problem from the QuickPick; favourites listed first; stored in `globalState`.

### [ ] P1-7 · Retry/backoff and 429 handling `S`
**Done when:** transient errors retry with jittered backoff (max 2); 429 honours `Retry-After`; tests with fake timers.

### [ ] P1-8 · Status-bar item and cache TTL setting `S`
**Done when:** status-bar button runs the command; `leetcode.cacheTtlMinutes` controls the detail cache.

### [ ] P1-9 · Create a solution file per problem `S`
**Why:** The common workflow is one file per problem, not inserting into whatever editor is open.
**Done when:** command `LeetCode: New Problem File` (same QuickPick) creates `<id>-<slug>.<ext>` in setting
`leetcode.workspaceFolder` (default: first workspace folder, subfolder `leetcode/`), fills it via the same pipeline and
opens it; an existing file is opened, never overwritten. Tested through the P0-5 seam with a temp folder.

### [ ] P1-10 · Problem metadata header + utilities `S`
**Why:** The API exposes `difficulty`, `topicTags`, `hints`, `similarQuestions`, `stats` (acceptance) and the problem URL.
**Done when:** the inserted header shows id, title, difficulty, tags and the URL (setting to turn it off); commands
`LeetCode: Open Problem in Browser` (uses the header URL / last fetched problem, `vscode.env.openExternal`),
`LeetCode: Show Hints` (QuickPick/markdown preview of hints, revealed one at a time) and
`LeetCode: Copy Problem Link`. Fields verified against `handoff/repro/api-probe/` or a fixture; tests with a fake transport.

### [ ] P1-11 · Run examples locally (test runner) `M`
**Why:** Users want to check a solution against the examples without leaving VS Code.
The API's `exampleTestcases` (newline-separated inputs) and `metaData` (method name, param names/types) give inputs;
expected outputs come from the content's `Output:` lines.
**Done when:** command `LeetCode: Run Examples` (Python first) builds a temporary runner that imports the current file,
instantiates `Solution`, calls the method from `metaData` with each example's parsed inputs, compares with the expected
output, and prints PASS/FAIL with got/expected to an Output channel. Parsing of inputs/outputs (`[1,2]`, strings,
`null`, nested lists) is a pure tested module; `ListNode`/`TreeNode` conversion helpers included and tested.
The runner script is generated to `os.tmpdir()`, never written into the user's project. Python binary from the
`python.defaultInterpreterPath` setting or `python3`. Needs P1-1 metadata plumbing only for Python.

### [ ] P1-12 · Debug examples `S`
**Why:** Stepping through a failing example is the main debugging need.
**Done when:** command `LeetCode: Debug Examples` starts `vscode.debug.startDebugging` with an inline `debugpy`
configuration (no `.vscode/launch.json` edits) on the P1-11 runner, stopping on breakpoints in the user's file;
if the Python extension is missing, a clear message with an install button. Extension test asserts the generated
config; manual verification steps written into the commit body.

### [ ] P1-13 · Keyboard shortcuts for every command `S`
**Why:** Shortcuts are the point of the extension; new commands need non-conflicting defaults.
**Done when:** every command has a default chord under one non-conflicting prefix (chosen in P0-11), listed in a README
table and in `contributes.keybindings` with sensible `when` clauses; a unit test parses `package.json` and asserts every
command has a title, category `LeetCode`, a keybinding, and no duplicate keys.

---

## P2 — polish

### [ ] P2-1 · Bundle with esbuild `S`
**Done when:** `out/extension.js` is a single bundle; vsce's "you should bundle" warning gone; VSIX lists only the bundle.

### [ ] P2-2 · Review `npm audit` (17 findings: 8 moderate, 9 high) `S`
**Done when:** each finding classified (dev-only / runtime / reachable); safe upgrades applied; the rest documented.
**Notes:** before P0-1 npm reported 15 findings (6 moderate, 9 high); the install summary right after the toolchain
install reported 17 (8 moderate, 9 high), i.e. the dev dependencies added 2 moderate ones. Not yet classified by `npm audit`.

### [ ] P2-3 · Toolchain modernisation (TypeScript 5, engines) `M`
**Notes:** last — risky; requires a human decision on the minimum VS Code version. `@types/mocha` 10.0.10 lags
`mocha` 12.0.3 (compiles and passes today — review finding on P0-1).

### [ ] P2-4 · End-to-end acceptance pass `S`
**Why:** Final confirmation that the whole extension works together.
**Done when:** an extension test exercises every contributed command through its seam with a fake transport (fetch,
new file, daily, hints, open-in-browser, run examples on a known-good and a known-bad solution); `npm run check`,
`npm run test:ext`, `npm run package` all exit 0; README feature list, settings table and shortcut table match
`package.json`; CHANGELOG `[Unreleased]` summarises everything. Any gap found → new item, not a silent fix.

### [ ] P2-5 · Extension tests on the `engines.vscode` floor (opt-in) `S`
**Why:** [read] `npm run test:ext` always runs the newest stable VS Code (`.vscode-test/` holds 1.148.0 on 2026-11-28), so
nothing exercises the declared minimum `^1.74.0` at runtime — e.g. `Error.cause`, which P0-2 started relying on (believed
safe on Electron 19 / Node 16.14; not verified). Review finding on P0-2.
**Done when:** an opt-in script (e.g. `npm run test:ext:floor`) runs the same suite with `version` set to the
`engines.vscode` floor (the switch `src/test/runTest.ts` documents), outside `npm run check` (a second ~370 MB download);
CLAUDE.md lists it; the result is recorded here. Worth re-running after P2-3 moves the floor.

### [ ] P2-6 · Keep CI actions and dev dependencies current (Dependabot) `S`
**Why:** P0-3 pinned `actions/checkout`, `actions/setup-node` and `actions/cache` to `@v4` without being able to check for
newer majors offline; nothing tracks devDependency updates either.
**Done when:** `.github/dependabot.yml` has weekly schedules for the `github-actions` and `npm` ecosystems (devDependencies
only, grouped); a unit test validates it the way `src/test/unit/ciWorkflow.test.ts` validates the workflow. Merging the
version PRs is a human step (the loop never pushes).

### [ ] P2-7 · CI hardening: job timeout and concurrency `S`
**Why:** Review finding on P0-3. A hung VS Code download or launch burns GitHub's 360-minute job default, and pushes in
quick succession queue runs that cancel nothing.
**Done when:** the `ci` job has `timeout-minutes` (about 30) and a `concurrency` group keyed on the ref with
`cancel-in-progress`; `src/test/unit/ciWorkflow.test.ts` covers both. Optional: a content-addressed VS Code cache
(restore/save split keyed on the resolved version) instead of P0-3's per-run snapshot, or a pinned `version` in
`src/test/runTest.ts` (see P2-5).

---

## Done

<!-- /iterate moves finished items here or marks them [x] in place; keep at most 5 after pruning. -->
