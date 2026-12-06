---
description: Run exactly one autonomous development iteration on this repo — pick the next BACKLOG.md item, build it with tests, get it independently reviewed, and commit it on the loop branch. `/iterate status` reports without changing anything.
argument-hint: "[item-id | status]"
disable-model-invocation: true
---

# /iterate — one bounded development iteration

Arguments: `$ARGUMENTS` (empty → next item · an item id such as `P0-4` → that item · `status` → report only).

You run unattended, possibly in `-p` mode with `--permission-mode dontAsk`. Nobody will answer
questions: never ask, decide with the conventions in `CLAUDE.md` and record the decision in the
commit body. State lives **only** in `BACKLOG.md` and git; assume no memory of earlier iterations.

Hard limits: **one item** · ≤ ~400 changed lines · stay well inside the turn budget. If you are
about to exceed a limit → park the work (step 8) and finish with `BLOCKED`.

## 0. Orient

1. Read `BACKLOG.md` and `CLAUDE.md` ("Autonomy rules" are binding).
2. `git status --short`, `git branch --show-current`, `git log --oneline -10`.
   `status` argument → skip straight to item 5 (no branch switch, no edits).
3. Branch: work only on the loop branch (`autonomy` unless `LOOP_BRANCH` names another one in the
   environment). If it is missing, `git switch -c <loop branch>` from the current HEAD; otherwise
   `git switch <loop branch>`. **Never commit on `main`.**
4. Dirty tree: if the changes match the `[~]` item → resume it. Anything else → stop with
   `ITERATION_RESULT: BLOCKED UNKNOWN dirty working tree not created by the loop`.
   Never delete, reset, checkout-over or stash work you did not create.
5. `status` argument → change nothing. Print branch, HEAD, counts of Ready / In Progress /
   Blocked / Done, the next item and the last 5 commits, then the STATUS line (step 9). Stop.

## 1. Baseline gate

`npm ci` if `node_modules/` is missing. Then `npm run check` (or `npm run compile` while `check`
does not exist yet), plus `npm run test:ext` when that script exists.
Red on a clean tree → this iteration's item is "restore green": fix forward. **Never delete,
skip or weaken a test to get green.**

## 2. Select exactly one item

The explicit item id wins; else the first `### [~]`; else the first `### [ ]` in file order.
Skip `[!]` items. None left → `ITERATION_RESULT: NOTHING_TO_DO`.

**Lane mode** (parallel loops, `scripts/lanes.sh`): when the environment variable `LOOP_ITEMS` is set
(space-separated ids), consider **only** items whose id equals one of them or is a slice of one
(`P0-7` covers `P0-7a`, `P0-7b`; it does not cover `P0-70`). No such item Ready or In progress →
`ITERATION_RESULT: NOTHING_TO_DO`, even if other items are Ready. `LOOP_LANE` names your lane.
Other lanes work on the same code base in parallel and are merged after every round, so stay inside
your item's files: no renames, moves or reformatting of files your item does not need.
Too big (size `L`, or you estimate > ~300 changed lines or > ~8 files) → split it **in place** into
ordered slices `P0-7a`, `P0-7b`… each with its own **Done when:**, then take the first slice.

## 3. Claim

Change the item's checkbox to `[~]` in `BACKLOG.md` (it is committed with the work in step 8).

## 4. Build

- Read the item's **Why / Done when / Notes** and the code they point at. Evidence for many items
  lives in `handoff/` (repro scripts, fixtures, live API captures) — use it, cite it.
- Tests first for logic: write the failing unit test in `src/test/unit/`, see it fail, then fix.
- Unit tests never touch the live network: `vi.mock('axios', …)` or the injected transport.
- Smallest clean change. No drive-by refactors, no reformatting of untouched code.
- New devDependencies are fine; **new runtime dependencies are not** (record as a backlog item).
- A `KNOWN QUIRK (pinned, not endorsed)` test is flipped deliberately when its defect is fixed.
- Protected paths (`.vscode/**`, `.claude/**`, `.git/**`) cannot be written in unattended mode:
  write the exact proposed change into the item's Notes and mark it `needs human`.
- Make every edit yourself. Never delegate an edit to a subagent, and never start a subagent in the
  background: in `-p` mode the run ends at your final message and a background subagent is killed
  with its work half-done. Never end your turn waiting for a task — finish it in the foreground.

## 5. Gate

All must hold before review: `npm run check` exits 0 · `npm run test:ext` exits 0 (when present) ·
when `package.json`, `.vscodeignore` or files at the repo root changed: `npx vsce ls` lists no
test/dev/loop files · user-facing behaviour has evidence (a test through the command seam, or the
exact output you observed).

A red extension run is read whole: write it to a file and read it through a pipe that ends in `tail -N` with N large
for a red run, or in a `grep` on every failing title with lines enough after each — never `head`, never a filter
written around the title of one failure (CLAUDE.md, Gotchas).

## 6. Independent review

Launch the `loop-reviewer` subagent in the foreground (`run_in_background: false`; fallback: `general-purpose` with the same brief). Give it the
item id, its **Done when:** text, the list of changed files, and `git diff` of the work (plus the
full text of new files). Ask it to try to break the change. Then:
- fix every confirmed **must-fix** finding and re-run the gate (step 5);
- a disagreement you can justify with evidence → note it in the commit body;
- valid but out-of-scope findings → new backlog items, not more code now.
- **Feature freeze (the user, 2026-12-07: "stop doing new features, focus on completing the project"; lasts while
  `P1-15` is open):** build no new behaviour — fix what the item names, nothing more. A finding that is no defect a user
  meets (a test's reading, a corner not measured, a wording) is written into this item's own record as a known limit,
  never filed as a new item; only a defect a user meets is filed, and it says so in its **Why:**.

## 7. Bookkeeping (same commit)

- `BACKLOG.md`: item → `[x]` and append `**Done:** <short-sha-of-this-commit-or "this commit"> — <summary> (YYYY-MM-DD)`.
  Discoveries → new items (under the feature freeze of step 6: user-visible defects alone) in the right priority section with Why / Done when — in lane mode instead
  directly under the `## Inbox — lane <LOOP_LANE>` heading (avoids merge conflicts between lanes;
  the integrator files them).
  More than 10 `[x]` items → delete the oldest Done items until 5 remain (**not in lane mode** —
  the integrator prunes).
- `CHANGELOG.md` → under `## [Unreleased]` (create it above the newest version if missing).
- `README.md` when user-facing behaviour changed.
- `CLAUDE.md` only when a durable fact changed. **Never weaken or remove "Autonomy rules".**

## 8. Commit or park

**Green + reviewed** → `git add <specific files>` (never `git add -A` here) →
`git commit` with a Conventional Commit subject that names the item, e.g.
`fix(fetch): honest error messages (P0-4)`, and a body:

```
What: …
Verified: <commands run and their results>
Review: <reviewer verdict, what was fixed, what was deferred>
Follow-ups: <new backlog ids or "none">
Next: <next Ready item id>

Co-Authored-By: Claude Code <noreply@anthropic.com>
```

**No push. No tag. No version bump. No publish.**

**Blocked** (2 genuine attempts failed, or the blocker is outside the repo: network, credentials,
a human decision, a protected path):
1. If there is WIP: `git switch -c wip/<item-id>` → `git add -A` → `git commit -m "wip(<item-id>): <state>"`
   → `git switch <loop branch>`. **Never `git stash`** (the stash is shared across worktrees).
2. In `BACKLOG.md` mark the item `[!]`, add `**Blocked:** <reason> — unblocked when <condition>`,
   `**Attempts:** <n>` and the WIP branch name.
3. Commit only `BACKLOG.md`: `chore(loop): block <item-id> — <reason>`.

An item with `**Attempts:** 2` stays Blocked and is skipped by later iterations.

## 9. Finish

Final message ≤ 12 lines. The **last line** is exactly one of:

```
ITERATION_RESULT: DONE <item-id> <commit-sha> <one-line summary>
ITERATION_RESULT: BLOCKED <item-id> <reason>
ITERATION_RESULT: NOTHING_TO_DO
ITERATION_RESULT: STATUS <n> ready, <n> blocked, next <item-id|none>
```
