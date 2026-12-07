# Gotchas (verified 2026-11-28)

The Gotchas of `CLAUDE.md`, in a file of their own since 2026-12-03: the list as it stood there, bullet for bullet (BACKLOG P2-38; a human's
decision of 2026-11-30). `CLAUDE.md` imports this file under its heading "Gotchas", so it is loaded as that file is; a gotcha new or newly read
is written here, and not under that heading. "CLAUDE.md, Gotchas" — in a comment of a source, in a row of `CLAUDE.md`, in a record of BACKLOG
written before that day — is this list.

- `tsconfig.json` needs `"include": ["src"]`, otherwise root `*.mts` configs break `compile` (TS6059).
- Install order: `@types/node@^22` before vitest (vite 8 peer range), else npm ERESOLVE. The major follows CI's oldest Node (22):
  `manifest.test.ts` pins it and Dependabot ignores its majors (INFRA-11), after a pull request for 26.
- `.vscodeignore` (P2-1): `out/**` then `!out/extension.js` — the bundle is the one script that ships, and `node_modules/**`
  is ignored (axios is inside the bundle). Root files ship by default — loop/dev files must be listed. A line without a slash names
  the root's files alone to vsce, unlike git [executed 2026-12-02, vsce 4.1.1: with `*.log` alone it listed `media/run.log`], so
  `.vscodeignore` has `**/*.log` beside it (INFRA-14) — and since INFRA-145 a `**/` twin under every line of its own without a
  slash, `*.vsix` excepted, which vsce's own defaults hold at every depth (`**/*.vsix`, `defaultIgnore` in its `out/package.js`).
  [executed 2026-12-03, vsce 4.1.1] With the line alone a file under a folder shipped for eleven of the thirteen such lines
  (`sub/bun.lock`, `sub/package-lock.json`, `sub/tsconfigx.json`, `sub/CLAUDE.md`, `sub/handoff`, …) and for neither `*.log` nor
  `*.vsix`. `manifest.test.ts` reads those lines from the file and lists a folder of its own with vsce for each, a file of the
  line's name at the root and ones one and two folders below it: a line added without its twin is red by name, and so is a
  twin removed, a twin written `*/` and a vsce that drops `**/*.vsix` [executed: the line out of the installed copy, put back].
- The bundle holds its own copy of every module [executed 2026-11-30, P2-1]: state that `activate()` keeps in a module other
  than `src/extension.ts` is not seen through that module's `out/*.js` — the suite's `favouritesStore()` from
  `out/pickProblem.js` answered `undefined`. The suite reads such state through an export of `src/extension.ts` (it re-exports
  `favouritesStore`). Seams the suite drives with deps of its own (`fetchAndInsert`, `pickProblem`, a crawler) are unaffected.
  Since P2-152 `src/test/unit/suiteImports.test.ts` fails on a suite import of an exported function that names a module's
  top-level state — a `let`; since P2-321b a `var`, a `let` bound by a pattern, a top-level `const` something is written through (an
  assignment to its property or element, `++`/`--` of one, a `delete` of one; what a call, a destructuring assignment, a `for` head or a
  parameter writes is not counted — by a human's decision, P2-382)
  and a `let` or `var` exported under its own name —, from any module but `extension` (by name or default, `import * as`, a
  re-export, `require` or `import()`; calls are followed since P2-321a, in a module and across `src/` modules — through a
  function of its module, or an import, that reaches it —, and `export * from` and `export * as ns from` since P2-321b; a function that is no
  activation's state — the suite reaches that state through its own copy alone — is named as it is declared, with why, in its
  `NOT_ACTIVATION_STATE`, which names declared functions — a class it may name —, never a `let` or a `var`: a name there must be declared, must reach the state
  but for the table, must still be taken by the suite under a name it is exported as, and covers no other function
  (`registerFetchProblem` and `registerNewProblemFile` are accessors since P2-321a; `LeetCodeCrawler` was in the table from P2-321b to
  P2-383 for two cursors of `src/text/examples.ts`: since P2-383 every pattern of that module that keeps a cursor — `g` or `y` — is made
  where it is read, so the class reaches no top-level state, the table names functions alone, and the reading of a top-level `const`
  written through is held on text of the spec's own).
- `@vscode/vsce` is on 4.x (4.1.1 since P2-40; it needs Node 22 or later). It finds the files by walking the folder and
  filtering with `.vscodeignore` and its own defaults — nothing reads `.gitignore` [read, its `out/package.js`] — and counts
  a folder that is a symlink as one file. `scripts/lanes.sh` makes `.vscode-test` and `handoff` symlinks in every lane
  worktree, so `.vscodeignore` names each beside its `/**` line (pinned by `manifest.test.ts`): without those lines `npx vsce ls`
  lists both entries and `npm run package` fails before writing anything, in vsce 4's scan of the package for secrets (P2-40).
- `out/` keeps the output of a source that was removed or parked, and no allowlisted command deletes a file (`npx tsc -b --clean` left
  it; observed 2026-11-29 with `out/newFile.js` after the P1-9c step parked the source of P1-9d, `src/newFile.ts`). Since P2-1 nothing of
  `out/` ships but `out/extension.js`, which every `npm run compile` writes anew; `manifest.test.ts` compares vsce's own listing with
  the six files. `npm run watch` (VS Code's default build task, F5's `preLaunchTask`) is `scripts/watch.js` since P2-153: tsc's watch,
  with `npm run bundle` run when a compilation is done and before TypeScript's "Found N errors. Watching for file changes." is printed
  — the line the task's `$tsc-watch` matcher ends on —, so the bundle is over tsc's unbundled `out/extension.js` after every save
  [executed 2026-12-02, macOS: an edit of `src/extension.ts` under the watch left the bundle; `npx tsc -p ./` alone left none].
  `npx tsc -p ./` or a plain `tsc -watch` still writes the unbundled file, and the suite's bundle spec fails on it until `npm run compile`.
- LeetCode API: `limit` silently capped at **100**; `total` ≈ 4124 with ids > 4100; paid-only
  problems return `content: null, codeSnippets: null`; SQL problems have no python3 snippet;
  malformed queries get HTTP 499 + an HTML "CSRF verification failed" page; a query for an unknown
  field got HTTP 400 + JSON `errors` (200 + `errors` was never observed); daily problem query uses
  `questionId` (not `frontendQuestionId`).
- LeetCode's starters come with LF line endings, and a Python starter leaves a body empty in one way [read 2026-12-03 from the captures under `src/test/unit/responses/` by `src/test/unit/text/capturedStarters.test.ts`; BACKLOG P2-63]: none of the 201 starters of thirteen captured answers — ten problems in nineteen languages, two database problems in five, Bash alone — holds a carriage return. In the twelve Python starters the extension offers (`python3`, `pythondata`; LeetCode's `python` slug is of no row of the table, and was not read) an empty body is a line of spaces alone under a one-line `def` — no `def` runs over two lines, no body holds a comment, no definition block holds an empty comment line —, and a design problem's `class` line is followed by an empty line, which `withPassBodies` fills with `pass` too (BACKLOG P2-403). So the rules of P1-5a are not widened, and with `leetcode.makeRunnable` off the starter is not made LF: `runnableStarter` makes it so with the setting on alone.
- `nameToSlug` mangles apostrophes (`Pascal's Triangle` → wrong slug): always prefer the API's `titleSlug`.
- The first key of a contributed chord must be one VS Code binds to nothing: VS Code gives an extension's chord priority
  over its own single-key binding for that key. `cmd+d cmd+l` (up to 1.0.4) so took Cmd+D (Add Selection To Next Find
  Match) away from every editor; the default is now `alt+cmd+j cmd+l` / `ctrl+alt+j ctrl+l` (P0-11b), measured in VS Code
  1.148.0 on macOS — where else it was measured, and with what result, the row of the probe says (INFRA-63). [executed
  2026-11-29, macOS] With the extension installed, the log counts one entry for
  `ctrl+alt+j`, as without it: the `key` half adds none where VS Code reads `mac`, and that one is VS Code's own, with a
  `when` a focused editor does not meet (INFRA-3). Observed once in a throwaway profile (the code was not kept): a user
  `keybindings.json` took the old chord from `key`; the same entry with the chord only in `mac` did not take effect.
  Keybindings are invisible to the extension API and to unit tests — only `scripts/test/keybinding.test.js` checks them.
- `package-lock.json` is written by npm with tabs (P0-1's installs rewrote it once from 2-space). npm writes `resolved` and `integrity` for a package it resolves itself and for none it keeps: the first commit's file described a `node_modules` that bun had installed, and those entries stayed bare through five installs (`npm install --package-lock-only` completes none — inferred, never run). They were completed by hand from `d826494:bun.lock`'s hashes, which `npm ci` verifies (INFRA-6); `src/test/unit/manifest.test.ts` turns `npm run check` red on an entry without both.
  Since INFRA-33 it is red there too on an entry whose `resolved` is not the registry's URL derived from the entry,
  `https://registry.npmjs.org/<name>/-/<basename>-<version>.tgz` — `<name>` is the entry's `name` where it has one, as an alias's is its real
  package's (`node16-types` is `@types/node`), else the last of its path, or the whole path of an entry filed outside `node_modules/`, which has
  no last one — until INFRA-219 the name was read after the twelfth character of the path: `f`, of `packages/leaf` —; `<basename>` is that without
  its scope —, and on a link, a bundled dependency and a dependency from git, of which it allows none until the tree says what one should vouch
  for. The address names the npm registry alone: what a lockfile npm writes under another registry — a mirror in a user's `.npmrc` — holds in
  `resolved` was not read and is a known limit — the loop's `npm ci` names `registry.npmjs.org` alone; a mirror's address in `resolved` would
  turn the spec red on every entry — (BACKLOG INFRA-219, a human's decision of 2026-12-04).
  [executed 2026-12-03, macOS arm64, on the tracked lockfile] axios's URL with one character changed and the alias's with `@types/` cut out were
  each named, with the address wanted; a derivation by the path's last segment alone named `node_modules/node16-types`. No lockfile at hand holds
  one of the three kinds, and their rows in the spec are written from arborist's `shrinkwrap.js` as read through a throwaway spec — the Read of a
  file outside the worktree is refused in the loop —, and copied from nowhere; compared with no lockfile npm wrote, a known limit by a human's
  decision of 2026-12-04 (BACKLOG INFRA-217): the spec refuses the three kinds by what npm writes of each — `link: true`, `inBundle: true`, an
  address that is no registry URL —, and a link or a bundled dependency that comes without its mark by its address and hash all the same — a
  link's address is a folder's path —, save a bundled dependency written with an address and a hash of its own, which the spec names by
  nothing: its mark alone names it. [executed 2026-12-04, macOS arm64, throwaway rows of the spec since removed] So came the shapes: the link by
  two lines, the dependency from git, with a hash, by one, a bundled dependency with another's address by one, and one with an address and a
  hash of its own by none. What `npm ci` makes of a bundled dependency written without its mark was not run.
- The extension suite cannot load on the floor with mocha 12 [executed 2026-11-29]. mocha 12.0.3 is an ES module
  (`"type": "module"`, `engines.node` `^20.19.0 || >=22.12.0`), and the extension host of VS Code 1.74.0 (Node
  v16.14.2) cannot `require()` one: `npm run test:ext:floor` failed in `out/test/suite/index.js` before a test ran
  (`ERR_REQUIRE_ESM`) while `npm run test:ext` on the newest VS Code stayed green. `mocha` stays on 10.x (10.8.2: the
  suite passes on 1.74.0 and on 1.148.0); that line depends on the deprecated `glob@8` (dev-only, not in the VSIX).
  The pin keeps `npm audit`'s finding for `mocha` 10.x through `serialize-javascript` 6.0.2 in the development tree; it is
  accepted as dev-only (P2-40): neither is in the VSIX, and mocha 10.8.2 loads `serialize-javascript` only in its worker pool
  for `--parallel`, which the suite does not use [read]. Accepted the same way (INFRA-13): vsce 4.1.1's `minimatch` 10.2.6, the newest
  10.x, which reads only our `.vscodeignore`. `npm audit` then names these two alone, each counted twice, and `--omit=dev` none.
- Never pipe an extension test run through `head` [executed 2026-11-29]. `head` exits first and the launcher dies of the
  broken pipe. Observed next: the two floor runs that followed (2 s and 35 s on) failed with "Running extension tests
  from the command line is currently only supported if no other instance of Code is running", `npm run test:ext` on the
  same shared profile passed throughout, and the floor run passed again as soon as it had a profile of its own.
  Inferred, not seen (`ps` is not allowlisted): the VS Code of the piped run stayed behind and kept what VS Code 1.74.0
  uses as the profile's lock. Profiles of their own keep the two versions from reading each other's profile and from
  blocking each other; they do not help against a leftover of the same version, which only a human can end (INFRA-10).
  `tail` reads to the end and is safe. Seen again on 2026-11-29 (lane core, P0-8b): one floor run piped through `head`,
  then five floor runs in a row failed that way, twelve minutes on, while `npm run test:ext` passed — so it is not a
  one-off. Seen on 2026-12-02 (INFRA-10, VS Code 1.148.0, macOS): the launcher died of `EPIPE` (status 1) and 9 processes
  of its VS Code were left on its profile. Since INFRA-10 the launcher takes a failed output as an interrupt
  (`src/test/brokenOutput.ts`): the same run left none, status 1. The rule stands — the output of such a run is lost; the keybinding
  probe takes a failed output as an interrupt as well, since INFRA-150, and ends with 130 — [executed 2026-12-02, Node v24.22.3]
  before it, under `| head -3` the probe ended 2 s after `head`, and its profile `vsc-kb-*` stayed in the temporary folder (its
  instance is ended): a `console` write on a closed pipe fails with `EPIPE` and Node does not drop it [executed, a Node of its own]
  (INFRA-146, INFRA-150). To find a leftover by hand, take the profile the launcher printed (`[test:ext] VS Code
  …, profile <dir>`): `ps -ax -o pid,command | grep -- "--user-data-dir=<dir>"`, and end it with
  `pkill -f "user-data-dir=<dir>"` (on Windows, Task Manager: the `Code.exe` whose command line names the profile).
  A red run is read whole too (BACKLOG P2-187): a filter written around the title of one failure (`grep -E -A<n>
  "<title>"`) keeps n lines of that failure and nothing of the next — the message of a second red spec was lost twice so
  —, and a `tail -N` too small for the output loses titles to long lines before them. End the pipe in `tail -N` with N
  large for a red run, or grep every failing title (`"^ *[0-9]+\) [A-Za-z]"`) with lines enough after each.
- A listener of a signal alone does not keep the launcher's event loop alive [executed 2026-12-03, macOS arm64, Node v24.18.0: a Node of its own
  with a listener of SIGTERM — alone, or beside one of SIGHUP — and nothing else ended by itself, its `exit` listeners
  running — with 0, 23 ms after it was started, in one run; killed by the signal on its way out, 41 ms in, in another]. While a launch runs, VS Code's process and the pipes to it keep the launcher up. So a stand-in of the launcher in a spec
  keeps itself up by a timer as long as its launch runs (`src/test/unit/brokenOutput.test.ts`, INFRA-152): without one, a signal sent to it lands on a
  process leaving — the listener does not run —, and what comes back is the natural exit's, or the signal's if it lands before that began.
- An untitled document opened empty reads `isDirty === true` while it is empty — three runs — and `false` once text is in it — two
  runs, one reading it so a second later [executed 2026-12-02, macOS, VS Code 1.149.0, in the second launch's window with
  `files.hotExit` set to `off`, after `executeCommand('type', …)` put `x` in it: `dirty=false text="x"`; a file of the folder read
  `dirty === true`; not read why, nor whether the setting makes the difference]. So a spec that must prove a document dirty reads
  its text as well as `isDirty`. And with `files.hotExit` `off` and a dirty file no path kept VS Code up — not SIGINT, which the
  launcher's interrupt sends, not the suite's end, not `workbench.action.quit` run by a spec: 1.149.0 closed in 1.1 to 1.6 s in
  seven runs, 1.74.0 on the signal alone in 1.0 s in one, the launcher held by none; that no prompt was shown is read from the exit,
  not seen (INFRA-151).
- VS Code gives a new untitled document the name of the one just closed: `Untitled-1` again, in 3999 of 4000 opens that
  followed `closeAllEditors` [executed 2026-12-01, VS Code 1.74.0; 1999 of 2000 on 1.148.0]. In 4000 such opens in a loop no
  close event came after the next had begun; with `showTextDocument` on the new document right after, twice in 5300 opens
  [1.74.0; 1500 on 1.148.0, none] a close event for that name came 0.2 ms after the new one had opened, no editor was
  visible after it, an empty document of that name opened in place of the first 3 ms later, and what a seam put in went into
  that — read as the old document's closing taking the new one, which was not looked for in VS Code. Without that call:
  none in 8700 opens — nor is showing it what brings it on: of 10527 opens on 1.74.0 with nothing shown before the helper below
  had answered, 5 had their document closed 0.1 to 0.3 ms after it opened, and none of 9958 on 1.148.0 did [executed
  2026-12-02] — (BACKLOG P2-201a). So the suite's `openDocument` helpers (`fetchAndInsert.test.ts`, `daily.test.ts`) open an
  untitled document through `openUntitled(language, content)` (`src/test/suite/untitled.ts`, a module and no spec file): 2 ms after
  `openTextDocument` answered it reads the document back, and while that is not as asked — empty, closed, gone, or in another language than
  the one asked for, read back with the text since P2-342: asked for an empty content, as `acceptance.test.ts` and `defaultMessages.test.ts`
  ask, the text alone takes any open empty document for the one asked for, and the empty `Untitled-1` is in `plaintext` [executed
  2026-12-03, 1.74.0: 4 of 4 where a document with content was asked; asked for an empty document, none of 28,071 openings was taken] —, it
  opens again, twice at most, then an error names what VS Code gave (`src/test/unit/untitled.test.ts` holds it, `vscode` mocked); and the editor
  of a document it gave up that is open is closed first, after the last opening (`showAndClose`, BACKLOG P2-304; the Gotcha below). Since P2-201b six more spec files open their untitled documents through the helper as well —
  `fetchAndInsert.test.ts`, `pickProblem.test.ts`, `problemLink.test.ts`, `showHints.test.ts`, `defaultMessages.test.ts` and
  `daily.test.ts` —, and since P2-201c the last three, `extension.test.ts`, `newFile.test.ts` and `acceptance.test.ts`: no spec file
  opens an untitled document with `openTextDocument`; a file on disk is still opened by `openTextDocument(vscode.Uri.file(…))`.
  `src/test/unit/suiteUntitled.test.ts` reads the suite as TypeScript and is red on a call of `openTextDocument` handed an object
  literal or nothing — in any TypeScript file of `src/test/suite`, one added since too, the helper's own alone excepted —, holds the
  table of the files that ask the helper to be exactly those that do, and is red on a call of `openUntitled` whose first
  argument names no language — a literal of `LANGUAGES`, or a name starting with `language`; `plaintext`, which `LANGUAGES` does not
  hold, goes by such a name — or whose second does: so no call passes with its arguments swapped. A spec that fails on a document
  that is empty or as it was, right after editors were closed, may have met this and not a cursor.
- An untitled document no editor shows gets a tab of its own — by its text where the API opened it [executed 2026-12-03, macOS arm64, VS Code
  1.74.0 and 1.149.0; the same on both; BACKLOG P2-304's record has the runs]: one opened by the API with text — python, plaintext, markdown
  and java — gets a tab 0.26 to 0.88 s after its making, with no diff editor open and nothing else done, and an empty one opened by the API
  gets none in 6.5 s. What opens it is VS Code's own `TextFileEditorTracker` (its id `workbench.contrib.textFileEditorTracker`), and no diff
  [read 2026-12-03 in each version's `workbench.desktop.main.js`; BACKLOG P2-199]: an untitled working copy made with text is dirty from its
  making — the untitled service fires `onDidChangeDirty` as it registers it, when it `isDirty()` —, the tracker hands each such resource to a
  `RunOnceWorker`, which runs once 800 ms after the first of them with every one handed to it by then, and each that is dirty still and that
  no text editor holds is opened by the editor service's `openEditors`, inactive, pinned and without the focus. [executed the same day, macOS
  arm64, both versions; BACKLOG P2-199's record has the runs; a hook in the page — read through DevTools as the bullet on reading it says —
  on `appendChild` of a tab and on `setTimeout(…, 800)`, each keeping the stack of its moment] The timer is asked for by the tracker's
  listener from the message of the extension host's `$tryCreateDocument`, and the stack at the tab's insertion ends in that `openEditors`. So:
  made with text, the tab 806 to 829 ms after `openTextDocument` was asked, in six readings on the two versions, an edit 400 ms after the
  making moving nothing; made empty, none in 5 s; made with text and emptied 100 ms after, none in 3 s, the worker reading `isDirty` when it
  runs; made empty and given text by an edit, a tab 0.8 s after the edit (806 to 811 ms on 1.149.0, 830 and 854 ms on 1.74.0); two made 357
  and 383 ms apart (1.149.0 and 1.74.0) had their tabs at one moment, the second 518 and 524 ms after its own making — which is the 0.26 to
  0.88 s above. [executed 2026-12-03, macOS arm64, both versions, by the session that committed the item — the same throwaway with the page
  asked its `document.visibilityState`, kept on the branch `wip/P2-199-probe2` with the loop off; the loop of `wip/P2-199-probe`, 12000 openings
  on 1.74.0, ran in one floor run] How soon the tab comes is the page's state's, and the readings above asked for none. A page that reads
  `hidden` — by what, not read: another window over it may be one way — fires its timers late, by what rule not read: three asked at one
  moment, for 800, 1050 and 1300 ms, fired at 1012, 2011 and 2011 ms on 1.149.0 and at 1008, 1933 and 1934 ms on 1.74.0, none within the
  delay asked and the two longer ones at one tick; a page that reads `visible`, with the desktop's focus in the window, at 803, 1052 and
  1302 ms and at 801, 1055 and 1301. So in a visible page — one run on each version — the tab of one made with text came 812 and 835 ms
  after its making, and of two made 413 and 416 ms apart, within 11 ms of one another, 921 and 942 ms after the first's, the second's 520
  and 526 ms after its own; on 1.74.0 an edit 400 ms after the making was followed by the tab 351 ms after, and an edit that put text
  into an empty one by its tab 829 ms after. In a hidden page — two runs on 1.149.0 and two on 1.74.0, the window without the desktop's
  focus in each, and a third on 1.149.0 whose state was not asked; on 1.74.0 one run's lines were cut from its kept output save its
  last steps', so the tab of one made with text, of two made and the timers are the other run's readings alone (BACKLOG P2-199's record
  names each) — the tab of one made with text came 894 to 1716 ms after its making, of two made 377 to 476 ms apart the second's 531 to
  1290 ms after its own, and an edit that put text into an empty one was followed by its tab 1255 to 1697 ms after: the same timer of
  800 ms, fired late as the page's timers are. So "about 0.8 s" and a wait of 1.5 s hold for a page that is shown; a hidden page's tab
  came 1.7 s after the making, and a leftover's 2.2 s after its give-up (below). In a group left empty the tab is the group's active one
  and `activeTextEditor` names it, at once to 11 ms after the tab; in a group with an editor the tab is inactive and `activeTextEditor`
  goes on naming the shown one until it is closed alone — then the last of them is the group's active tab at once on 1.74.0 and
  `activeTextEditor` names it, where 1.149.0 read `undefined` at once and named it 1.5 s later —; in a window of two groups, one with
  an editor and one empty and active — made by a split, the editors of the new group then closed with `workbench.editor.closeEmptyGroups`
  off —, the tab went to the empty active group, where it is the active tab, on both [executed 2026-12-03, both versions; BACKLOG
  P2-199's record: P2-304's record says the group with the editor, for groups it made another way and does not name] — in the seven
  later runs the active tab at its arrival, save in one, where it was not at the arrival and was not read later —: on 1.149.0
  `activeTextEditor` named it at once, on 1.74.0 it went on naming the editor of the other group for the 3 s read — in those two runs
  the window's state was not asked [executed the same day, both versions, the session that committed the item]: with the page `visible`
  and the desktop's focus in the window, `activeTextEditor` named the tab at once on both (one run on each); in a hidden window without
  the focus, it went on naming the editor of the other group for the 3 s read on both — two runs on each version with the state read,
  and one on 1.149.0 not asked —, as it named that editor after the editors of the active group were closed, where the focused window
  named none: the version decides nothing here, and the window's state told the readings apart as far as it was read; that those two runs
  were of the two states is a deduction. So the tabs seen with a diff open (the diff editor's Gotcha below) need no diff: each document
  opens its own as it turns dirty.
  `closeAllEditors` closes such a tab and the document is gone. The leftover `openUntitled` gives up gets its tab too, though it read
  empty as the helper gave it up — by the same rule: on 1.74.0, two give-ups in 15000 openings of a loop (P2-304), the tab 811 and 818
  ms after the helper resolved, the group left empty, and the active editor from then on; [executed 2026-12-03, 1.74.0; BACKLOG P2-199]
  in one give-up of 12000 openings, the loop standing still, the leftover — `untitled:Untitled-4`, empty, in `plaintext`, not closed —
  read so for 801 ms and had the tab of its own resource between 801 and 900 ms after the opening, inserted by the same stack; [executed
  the same day, 1.74.0, a hidden window; the session that committed the item] in four give-ups of one loop of 12000 openings, each leftover —
  the same, `dirty` at its first reading — had its tab, its group's active tab and the active editor, between 1.0 and 1.5 s after the give-up
  in three and between 1.8 and 2.2 s in the fourth, each inserted by the same stack after one timer of 800 ms. What the working copy
  VS Code made from that opening holds, the asked text or nothing, was not read. So the helper closes its editor instead (`showAndClose`): shown
  pinned and without the focus, then `workbench.action.closeActiveEditor`. Shown and closed alone a document is gone — with text on both
  versions, empty on 1.74.0; on 1.149.0 an empty one opened by the API stays open and gets no tab —; in a group with an editor shown that one
  is the active editor again at once, its tab the only one, and a key typed after goes into it, on both versions; and with the helper's closing
  three give-ups of a loop left no tab and no active editor 1.5 s on [executed 2026-12-03, 1.74.0, 9053 openings]. A show VS Code refuses, a
  close VS Code refuses, and another editor's being the active one after the show — then no editor is closed —, is said on a line of the run
  (`[UNTITLED] …`) and not thrown: the document is then left shown where the show was done, and the active editor where the close was
  refused. A spec's stand-in for a document given up is an unshown one with text (`src/test/suite/extension.test.ts`). Not run on Linux or
  Windows.
- Text inserted through `TextEditor.edit` takes the document's line ending [executed 2026-11-30, VS Code 1.148.0 and 1.74.0]: a document opened
  from content with CRLF (`openTextDocument({ content: 'a\r\nb\r\nc\r\n' })`) has `eol` CRLF and `getText()` gives its text with `\r\n`;
  the seam's text, which ends its lines with `\n`, came back with `\r\n` (`src/test/suite/fetchAndInsert.test.ts`, its CRLF rows). So the
  text needs no `document.eol`, and a spec that reads a document's lines splits on `/\r?\n/`. In the same run: the text of
  `formatProblemContent` ends with one line break, so split it leaves an empty string behind that is not a line of the problem.
- A `WorkspaceConfiguration` object does not see a change made after it was obtained [executed 2026-11-29, VS Code 1.148.0]:
  after `await configuration.update('leetcode.keepExamples', true, Global)`, `configuration.get(…)` on the object obtained
  before answered `false`, and a fresh `vscode.workspace.getConfiguration('leetcode').get(…)` answered `true` (the old
  object's `inspect()` showed the stored value). Read a setting through an object obtained at the read — `keepExamples()` in
  `src/extension.ts` does — and read a setting that a test has just changed from a fresh object. `update()` stores a value
  of another type as written (`'true'` for a boolean), which is why that reader accepts only a boolean `true`. Not measured
  on the floor.
- `TextEditor.edit` [executed 2026-11-29, VS Code 1.74.0 and 1.148.0]: of two edits issued back to back on a document the second
  resolves `false` and inserts nothing — how a spec gets a `false` (`typedMeanwhile`, `src/test/suite/fetchAndInsert.test.ts`).
  [executed 2026-12-01, both versions, 200 times on each] Every time. The specs of the refused edit send such a pair — the
  competing edit from `deps.beforeEdit`, the seam's step between the read of the document and the edit, where nothing awaits (P2-181);
  up to P2-181 they started it from the progress report, before an `await` — and rest on no timing: [executed 2026-12-01] the seam's
  edit was refused every time in 200 runs on each version, the competing edit's change event reaching the extension host 1.0 ms after
  it at the earliest. Since P2-188 the seam tries a refused edit once more on the document as it is then, and its five specs of that
  each send a pair before the first attempt — two of them one before each attempt, reading the message of a second refusal —:
  [executed 2026-12-01, both versions, four of the five in a loop of 200 runs each] the first edit refused every time, and at the step
  before the second the document as the extension host reads it holding what was typed, the problem in on that attempt every time. The cursor
  after an edit that inserted a line at (0,0), where it was: (1,0) at that step, 200 of 200 on each version — VS Code moved it with the
  inserted line. [executed 2026-12-01, 1.148.0 unless a version is named, `src/fetchAndInsert.ts` changed by hand, 200 runs a
  fact] With 25 ms put before the read, the specs as they were then saw the seam's edit applied every time and went red; as they are
  now, refused every time and green [with the specs of P2-188 too: 1.148.0, one run, the first edit refused and all five green]. With one
  macrotask's hop before the read (`setImmediate`), as they were then: refused every time.
  Of a wait put between the step and the edit they saw 25 ms — applied every time, the two specs red — and not one macrotask's hop
  [both versions] — refused every time and green. [executed 2026-12-01, 1.148.0, one run, with the specs of P2-188] The same 25 ms there
  turns three red now: the two of a second refusal, and the one of the cursor, whose text then went by the cursor as it was. [executed
  2026-12-01, 1.148.0, one extension run under a mutant] One macrotask's hop there left the whole suite green — 235 passing and 4 pending, as
  on the clean tree. No run has shown a hop. So since P2-189 a unit spec parses `src/fetchAndInsert.ts` and fails on an `await` between the
  step's call and the edit's, the step awaited included (`src/test/unit/fetchAndInsert.source.test.ts`; a reading of no call is not green
  either). Since P2-205 the reading counts a `for await` statement there too, by its `await` modifier: put between the two calls, with the edit
  in its body too; with the step in its iterable, or in its body and the edit after the loop. It counts nothing when the edit is in its
  iterable — called as the iterable is made, before the loop's first wait —, nor when it is the loop around the two, as the seam's own `for`
  is. Since P2-297 it counts an `await using` declaration by the end of the block that holds it, which waits there [executed 2026-12-02,
  TypeScript 5.9.3's emit run on Node v24.18.0] — of the whole `switch` for one in a `case` clause —: when that end lies between the two
  calls; not a block around the edit, nor the seam's loop body. Since P2-311 it counts a loop whose head declares an `await using`
  resource — the declaration list is the loop's initializer —, both forms accepted by TypeScript 5.9.3's checker [executed 2026-12-02, its
  emit to ES2022 run on Node v24.18.0]: `for (await using held of helds)`, which gives its resource up — awaited — at the end of each
  iteration and reads its iterable as a plain `for…of` does (`Symbol.iterator` asked, no answer awaited before the body), is counted as a
  `for await` is — put between, around the step with the edit after the loop, with the step in its iterable —, what may wait being
  counted: with the edit reached in the first iteration's body it waits for nothing between. `for (await using held = open(); ;)`, which
  waits once where the loop ends, when that end lies between the two calls. Neither as the loop around the two. `for await (await using
  … of …)` is one statement, counted as the `for await` it also is. Since P2-371 a `continue` put between the two is read for the loops it
  passes — those it leaves, and the one it goes on with: the innermost loop, or the one its label names —, and each of them that waits is
  counted: a `for await` asked for its `return` as a `continue outer` leaves it for a plain loop around it, and a `for`
  whose head declares `await using`, left — its resource given up — [executed 2026-12-03, Node v24.18.0: the edit of the next
  iteration comes after the step's microtask — before it in a plain loop, in a `for` with `await using` in its head
  under an unlabeled `continue`, and under a `continue` before the step]; a plain loop among them, a `continue` before the step
  and one after the edit count nothing. Since P2-404 it counts what such a `continue` passes on its way out besides loops: each `await
  using` declared before it in a scope it closes — a block, a `switch`, the body of the loop it goes on with —, and what waits in the
  `finally` of each `try` it leaves from its `try` block or its `catch` clause, save where the edit is called in that `finally`
  [executed 2026-12-03, Node v24.18.0: step, disposal start, the step's microtask, disposal end, edit; step, finally, the step's
  microtask, edit — and the edit before the microtask with a `finally` that awaits nothing, or the `await using` after the
  `continue`]. Since P2-432 it counts too what the next iteration of the loop such a `continue` goes on with evaluates before the edit,
  wherever it stands — before the step in the text too: what of the loop's body stands before the edit, a `finally`'s among it and an
  `await using` by where its scope ends, and what the loop's head evaluates anew, the condition and the incrementor of a `for` and the
  condition of a `while` or a `do` — that of a `do` after the edit too —; not the initializer of a `for` nor the iterable of a `for…of`,
  evaluated once —, save where that iteration calls the step again before the edit, the step a statement of the loop's body in blocks
  alone: the edit follows the step called last, in its turn, and the reading measures from it [executed 2026-12-03, Node v24.18.0,
  TypeScript 5.9.3's emit to ES2022: the step under an `if`, an `await` before it — await, step, await, the step's microtask, edit —, and
  the same in a `finally`, in a head's condition or incrementor and of an `await using` block or loop before the step; the edit before the
  microtask with the `await` in the initializer or the iterable, or after the edit; the step a statement of the body — await, step, await,
  the first step's microtask, step, edit, the second's]. Since P2-438 that rule holds for what the `continue` passes on its way too: where
  the loop it goes on with calls the step again so, a waiting loop it goes on with or leaves, an `await using` of a scope it closes and a
  `finally` it runs are not counted [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022: step, the wait, the first
  step's microtask, step, edit, the second's — with the step under an `if` the next iteration skips: the wait, the microtask, edit]. Since
  P2-437 it reads a later iteration with no `continue` too: a loop around the step whose iteration may not call the edit after it — the
  edit after the loop, or in it outside the run of blocks, and of a `switch`'s clauses falling through, that holds the step, or past a
  `break` between that leaves what holds the edit — has what it may evaluate
  before the edit counted, by the same rules, a wait after the edit there among it save one that follows the edit surely; and a head's
  `await` read as the loop ends, the edit after it, is counted though the step is called again, for it comes after the step called last
  [executed 2026-12-03, Node v24.18.0, TypeScript 5.9.3's emit to ES2022: the edit after the loop, an `await` before the step under an `if`
  — settle, step, settle, the step's microtask, edit —; the two under branches, an `await` after the `if` — step, after, the microtask,
  edit, after —; a `for`'s condition, the step a statement — more, step, more, the first's microtask, step, more, the second's, edit]. Three
  shapes it over-counts so, kept by a human's decision as false positives that make it stricter and pinned as KNOWN QUIRK rows (BACKLOG
  P2-453) [executed 2026-12-04, Node v24.18.0, the same emit]: a `break` right after the step, the edit after the loop — more, step, edit,
  the microtask: the head not evaluated again —; the step a statement of a labeled block in the body — settle, step, settle, the first's
  microtask, step, edit —; a `break` right after the step of the loop around both calls — settle, step, the microtask, no edit at all. A
  source that does not parse is refused since
  P2-372: the parser still gives nodes of such a source, and [executed 2026-12-03, TypeScript 5.9.3] a brace too many and a keyword misplaced
  were each read as `{ awaited: [] }` before. The reading names the parser's first diagnostic by its line and its message —
  `parseDiagnostics`, which a `SourceFile` has at run time and its public type does not say, read through one cast in
  `parseDiagnosticsOf`, which throws naming the property were a file to lack it. The two rows pin the wording of TypeScript's messages, so
  a `typescript` minor that rewords one turns them red. Not refused: a source that parses but the checker refuses for a grammar error
  alone — `await` outside an `async` function, a modifier misplaced —, a semantic diagnostic and `tsc`'s to report, `npm run check`'s
  compile failing on it before the spec runs: kept so, a known limit by a human's decision of 2026-12-04 (BACKLOG P2-401). [executed
  2026-12-06, TypeScript 5.9.3, a throwaway in the spec since removed] Two seams in little with `async` taken off their function — one with
  nothing between the calls, one with `await pause(25)` there — had no parse diagnostic, and the reading read each as it reads the `async`
  one, `{ awaited: [] }` and that `await` counted; a program of each gave one TS1308 per `await` — `'await' expressions are only allowed
  within async functions…` —, from `getSemanticDiagnostics` alone, `getSyntacticDiagnostics` none.
  A spec cannot wrap a `TextEditor`'s `edit` [1.148.0]: `Object.defineProperty` on the
  instance answers `TypeError: Cannot redefine property: edit`. A closed
  editor makes it reject with `Error: TextEditor#edit not possible on closed editors`, and so does one hidden by another file shown in
  its group: a `TextEditor` is editable only while it is among `visibleTextEditors`, whatever group. A file with mode 0o444
  takes the edit. `workbench.action.closeAllEditors` closes dirty untitled and file documents without a prompt, so a spec can
  reach "no active editor". The text of a closed document reads as `''` on 1.148.0, where a closed editor's selection reads as the
  document's start too, and as it was on 1.74.0 [executed 2026-11-30; `src/test/suite/fetchAndInsert.test.ts`, its spec of a closed
  editor at `cursor`]. Since P0-9c the pick command opens no list without
  an editor: both suites of `src/test/suite/pickProblem.test.ts` show an untitled document before each spec.
- An Output channel shown is the active editor where the focus is, and it cannot hold the problem; a file that is read-only on disk takes the
  problem as typed text does [executed 2026-12-04, macOS arm64, VS Code 1.149.0 and 1.74.0, in windows that read `state.focused` `true` where it
  was read; BACKLOG P2-42's record; a throwaway spec of the suite, since removed, and the two specs it left in
  `src/test/suite/fetchAndInsert.test.ts`]. A channel of the extension's own, shown by `channel.show()`: its editor is `activeTextEditor` and
  among `visibleTextEditors`, its `viewColumn` `undefined`; its document is of the scheme `output` —
  `output:extension-output-<publisher>.<extension>-%23<n>-<channel>` —, in the language `Log`, not untitled; no tab of `tabGroups` names it. Given
  to the seam, it took the problem as VS Code resolves an edit of it, `true`, and its text stayed as it was — an `edit` on the editor alone
  likewise —: the message said `Successfully fetched problem`, the document not dirty. Which editor is the active one follows the focus [executed
  the same day, both versions]: with no file shown the channel's is; a file shown without the focus asked for (`preserveFocus`) leaves it so, the
  file among the visible editors; shown with the focus the file is, the channel's still among the visible. A file the suite's `setup` showed right
  before `channel.show()` was the active editor 2 s later, the channel's among the visible [executed the same day, 1.149.0, three runs; not run so
  on the floor]. Since BACKLOG P2-42 the seam and the two commands report an Output channel as the active editor before anything is fetched
  (`outputPanelMessage`, told by the scheme). For a spec that shows one: `workbench.action.closeAllEditors` leaves the editor of a channel that
  lives the active one; a channel disposed of with the panel open has the Tasks output (`output:tasks`) shown in its place, as the active editor,
  within 300 ms — after a file was shown beside it too, and when the editors were closed right after the disposal —; with the panel closed first
  (`workbench.action.closePanel`), then the channel disposed of and the editors closed, nothing stays [executed the same day, both versions, a
  throwaway since removed]: `src/test/suite/outputPanel.ts` does so. In windows that read `state.focused` `false` [executed 2026-12-04, macOS
  arm64, both versions, by the second of P2-42's three sessions: a throwaway spec at the head of `fetchAndInsert.test.ts`, since removed, and the helper's
  lines of the suite's runs] 1.74.0 did not make every channel the active editor: the first shown in the window was made it, 42 ms after
  `channel.show()`; a later one stayed among the visible editors, none active with no file shown and the file active with one shown — the same channel
  after `workbench.action.closePanel` likewise —, and `channel.show()` again, `workbench.action.focusPanel`, a pause of 1 s after the editors were
  closed and a file shown 300 ms before changed nothing; a file shown and the channel right after it made it active once, and four of six channels of
  a later part of the same probe were active 700 ms after `show()`: why was not read. 1.149.0 made every channel shown the active editor, three of a
  run. The channel's document shown as a text editor — `vscode.window.showTextDocument` of the URI of its editor's document, in column One —: an
  `edit` of the editor returned resolved `true` and its text stayed, as the panel's did [executed, 1.74.0], and `activeTextEditor` was an editor of
  the channel from then on: the text editor's on 1.149.0, three times, and on 1.74.0 the text editor's once and the panel's, of no column, once, the
  two both among the visible editors each time [executed, the same day: the helper's second way forced for three of the suite's specs on both versions, before
  the fourth was written, and met on 1.74.0 by one of a suite's run; by the seam's spec again in three floor runs of the committing session — 1.49 to 1.50 s
  each, the first wait's second and the second way's, by the helper's pauses — a fourth run's time was not kept —, and not in its last, 0.46 s, where two
  of the helper's four specs went each way]. So `showOutputChannel` shows the channel's document that way where its own `show()` has left
  no editor of it the active one a second on, and hands over the active editor. A file of mode 0o444 [executed the
  same day, both versions]: `edit` resolves `true`, the document is dirty, a key typed goes in, `document.save()` resolves `false` and the
  document stays dirty with its text — VS Code logs `Unable to write file … (EntryWriteLocked (FileSystemError): Error: EACCES: permission
  denied, open …)` on 1.74.0 —; `workspace.fs.stat` reports no `permissions` for it on either version; after `closeAllEditors` the document is
  still open and no longer dirty. Read again by the committing session on both versions, by two throwaway specs of the suite, since removed: on
  the channel's active editor an `edit` resolved `true`, its text `output line 1\n` still, the document not dirty — of no column, in the language
  `Log` —; the read-only file, after the seam's insert: `save()` resolved `false`, the document dirty still, its 14 lines kept. Not read of the
  read-only file: what VS Code shows for the save that fails; not read either: the Tasks output with the focus, Linux, Windows, a window without
  the focus — the paragraph above on windows that read `state.focused` `false` is of the Output channel.
- A file switched away from in the turn of the seam's edit does not have that edit refused [executed 2026-12-01, VS Code 1.74.0 and
  1.148.0; a throwaway spec of the suite since removed: four scenarios, 200 runs of each on each version]: from `deps.beforeEdit`,
  `showTextDocument(other)` started and not waited for, before the first attempt alone — the first edit was applied in 400 of 400 on each
  version, and the other file was shown 2.7 to 51 ms after the step on 1.148.0, after the seam was done, and 3.3 to 29 ms after it on
  1.74.0, before it was done. With a competing edit from the step too — the first edit is then refused, as the specs of P2-188 have it —
  the two versions part. On 1.74.0 the switch lands within the round trip of that refusal: at the step before the second attempt the
  editor is no longer visible (400 of 400), the seam shows the file again in front of its group and the problem goes in. On 1.148.0 the
  second attempt begins before the switch lands (400 of 400): its edit goes to the editor still called visible and is refused as the first
  was, the message is shown, and the other file stays in front. So no spec of the suite holds the seam to looking for the file again on
  its second attempt (`editorShowing`, in the loop), for a spec cannot rest on which version's outcome comes: a unit spec with `vscode`
  mocked holds it (`src/test/unit/fetchAndInsert.test.ts`, P2-204), its fake resolving an edit `false` whose document changed since it
  was read, and rejecting one by an editor not among the visible editors. The promise of that show settles as its editor is shown
  [executed 2026-12-01, both versions; a throwaway spec since removed: BACKLOG P2-206]: with no competing edit 0 to 0.2 ms after the
  event that lists the file on 1.74.0 and 0.3 to 8.1 ms after it on 1.148.0, with a competing edit 0 to 0.8 and 0.7 to 10 ms — 150 runs
  of each on 1.74.0 and 300 on 1.148.0, the promise's handlers attached in the step's turn —; with the promise left alone, the file was
  shown in as many on each and had settled when a handler was attached 2 s later. What P2-204's probe read — unsettled 2 s after its
  editor was shown, on 1.74.0 alone — is not confirmed. A `closeAllEditors` started in the step itself, right after the show, has the
  promise reject on 1.74.0 — `Could NOT open editor for "…" because another editor opened in the meantime.` —, 40 of 40; on 1.148.0 the
  close is done first and the show lands after it and stays open, 40 of 40. Started as the seam is done, the show on its way, the close
  leaves the promise settling in 40 of 40 on each. `editorShowing` maps a rejection to `undefined`, as a closed file. Not measured:
  CI's runner; 1.148.0 with the window focused; a close racing the show of a file on disk.
- The focus is not `activeTextEditor` [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]: `showTextDocument(document, { viewColumn, preserveFocus: true })`
  leaves the focus where it is — a key typed keeps going into the file of another group —, and `activeTextEditor` stays that file; shown over
  the file of its own group that had the focus, no editor has it afterwards: a key typed goes into no file, while `activeTextEditor` names
  the file shown again, exactly as when the focus is taken. Nor does any answer of the API tell a file that has the focus from one that had
  it: with the focus in the terminal or in a QuickPick, `activeTextEditor` still names a file of the own group and `tabGroups.activeTabGroup`
  that group; with the focus on a view that is no text editor (the Settings UI), `activeTextEditor` is `undefined` and `tabGroups.activeTabGroup`
  still that group [executed 2026-12-01, both versions]. So `editorShowing` takes the focus when `tabGroups.activeTabGroup` is the document's
  own group (`isActiveGroup`; P2-185) — from the terminal and from a QuickPick too (P2-190), and over such a view or a notebook since P2-191, a
  human's decision; up to it, read from `activeTextEditor`, it took none there, and no editor had the focus afterwards. So a spec reads where keys go from VS Code's `type` command
  (`executeCommand('type', { text })`: into the editor that has the focus, into none without one — `type` in
  `src/test/suite/fetchAndInsert.test.ts`, whose two specs of the focus skip themselves when a key typed into the file in front does not
  arrive — and since P2-377 when the key typed after the problem is in no file and `vscode.window.state.focused` reads `false` 100 ms after
  it; with the focus the window's that key is red —; `this.skip()` after an `await` is a pending spec to mocha 10). Which focus the seam asks
  for is stated without keys by the unit spec with `vscode` mocked (P2-192, Testing). Not measured: the terminal
  and a QuickPick, where the seam's `preserveFocus` (P2-180) is the API's promise alone.
  [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0, the same on both by the API; BACKLOG P2-191's record; a throwaway
  spec of the suite since removed] The view that is no text editor was read in four kinds, each opened in the fetch's meanwhile by a
  command of the workbench's and then the active tab of the file's group: the Settings UI (`workbench.action.openSettings`; its tab's
  `input` is `undefined`), a Markdown preview (`markdown.showPreview`; a `TabInputWebview`) and an image preview (`vscode.open` on a
  `.png`; a `TabInputCustom`), with which `activeTextEditor` is `undefined`; and a notebook (`vscode.open` on an `.ipynb`; a
  `TabInputNotebook`), with which `activeTextEditor` is a cell's editor — a document of the scheme `vscode-notebook-cell`, among
  `visibleTextEditors`, of no `viewColumn`. In each, the file shown again went in front of its group over the view, the view's tab
  kept behind it. Keys in a window without the desktop's focus (`vscode.window.state.focused` `false`): on 1.74.0 they reach a text
  editor that has the focus, and on 1.149.0 none. By keys on 1.74.0 there: a key typed after the problem went into no file over each
  view as the seam stands, and into the file over the Settings UI and a Markdown preview with `editorShowing` changed by hand to read
  `tabGroups.activeTabGroup` beside `activeTextEditor` where that is `undefined`. A QuickPick of the suite's own and the terminal
  (`workbench.action.terminal.focus`) took the keys from no file in front in that window, so the corner of P2-190 is by keys
  unmeasured on every version: it needs a window with the desktop's focus. [executed 2026-12-03, macOS arm64, VS Code 1.149.0; P2-191's
  build] In a window that read `state.focused` `false`, a key typed into the file in front reached it on 1.149.0 too, so P2-377's skip on
  that reading made P2-191's suite spec pending under the old seam: that spec reads a control instead — the file given the focus by the
  spec, a key typed, the skip only when that key does not arrive —, and was red under the old seam on 1.149.0 and on 1.74.0.
- A diff editor's sides are editors too [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]: with a diff open, both are among `visibleTextEditors`,
  the modified one is `activeTextEditor`, each has `viewColumn` `undefined` — not its group's —, and the tab is a `TabInputTextDiff`, no
  `TabInputText`. So `editorShowing` inserts into that side since P2-180, up to which `hasTab` alone called the document closed: decided by a
  human, and two suite specs put a problem into that side, in another group and over the file's own (`diffInFront`, `src/test/suite/fetchAndInsert.test.ts`;
  BACKLOG P2-186). It takes the original side as well when that holds the file, by a human's decision too, and a third spec puts a
  problem into that side, in another group (BACKLOG P2-198, 2026-12-02). A file whose only tab is a diff's, hidden behind another file of its group, reads as open since P2-197 (a human's decision): the seam shows that diff again
  through VS Code's command `vscode.diff` — the two URIs of its tab's input, the tab's label, `viewColumn` the tab's group's — and inserts into the file's
  side; the diff's one tab is shown in front of its group again, no second one opens, the side was among `visibleTextEditors` at the command's answer in every run so far and is an
  editor of its own, not the one the command read; the focus follows P2-185's rule by that group — by keys on 1.74.0, by the API's answers on both —
  [executed 2026-12-03, VS Code 1.74.0 and 1.149.0]. So with a text tab of the file in the diff's group too, both hidden behind another file
  (BACKLOG P2-433, a human's decision: the diff a command ran in is shown again): the diff came in front, the text tab kept behind it and no
  second diff tab, and `activeTab` of the group named the diff on 1.149.0 and still the text tab on 1.74.0, the visible editors the diff's
  sides [executed 2026-12-03, both versions, a throwaway spec since removed; before the change the text tab came in front]; a
  suite spec states it (`openDiffAlone`, that file), and since BACKLOG P2-197b two more where a key typed afterwards goes — each skipping itself where keys do not
  reach the window (P2-377) —, and a unit describe states the options the seam hands the command (`src/test/unit/fetchAndInsert.test.ts`).
  Of those two, under the seam's two mutants of the focus in its command [executed 2026-12-03, macOS arm64, 1.74.0 and 1.149.0, windows without the desktop's focus, the
  seam changed by hand]: with the diff shown again in the group that is active, `activeTextEditor` is its side whether or not the focus was asked for — 1.74.0 by a
  throwaway line under the mutant that never asks, since removed; 1.149.0 by an assert of the spec since removed, which held under the same mutant —, so there the API
  does not tell the focus. With the focus in another group: kept, `activeTextEditor` stays that group's file (the clean tree, both versions); asked for under the mutant
  that always asks, on 1.149.0 the diff's side is the active editor — the second spec red by that answer —, and on 1.74.0 `activeTextEditor` stayed the other group's
  file while the key typed after the problem went into the diff's side (a throwaway line, since removed): there the API does not tell either. And on 1.74.0 the key
  typed after a re-show that kept the focus reached no file, the one typed before it having reached the other file. So under each mutant a key missed the file it was
  to go into, and P2-377's skip left the specs pending, not red — red only in a window with the focus (BACKLOG P2-197c, a human's run).
  P2-377's skip stays as it is, by a human's decision of 2026-12-04 (BACKLOG P2-428): it does not ask whether the first key arrived, so the
  four specs of the focus skip where the key after the problem reaches no file and the window reads `state.focused` `false`, and no mutant
  of the focus in a diff's command is red on 1.74.0 by the loop's run — a known limit; a window with the desktop's focus is the road to
  those readings (P2-197c). Why P2-180's spec is pending on the floor in such a window was not read.
  A side's `viewColumn` handed on to `showTextDocument` is VS Code's active column [executed 2026-12-03, macOS arm64, 1.74.0 and 1.149.0; a
  throwaway spec, since removed: the command run in the diff's side, the diff closed meanwhile, the file's text tab hidden behind another file]: a tab
  of the file in another group got a second one in the active group, and in one group the file came in front asking no focus, a key typed after it
  going into no file (1.74.0, by keys). So such an editor is shown again in the group of its text tab, the active group's first (`textTabColumn`,
  BACKLOG P2-415): the one tab (both versions), and the key went into the file, or on into the other group's file where that group was the
  active one (1.74.0, by keys).
  The file is one on disk: an untitled document's text tab keeps it alive, and closing that tab with its diff open closes the document, the diff's tab left
  [executed the same day, both versions]. For a spec: whether a diff is in front is read from
  `visibleTextEditors`, not from the tab model — on 1.74.0, right after the file's own tab was shown over the diff, `tab.isActive` still named the
  diff, where the visible editors were that tab's editor alone —; a diff is opened by `vscode.diff` (`executeCommand('vscode.diff', original,
  modified, title)`) in the group that is active, and a spec waits for `diffInFront` after it, not on the command's answer alone; and untitled
  documents left open and never shown — the diff's original side among them when a spec makes it so — get a text tab each, inactive, in the
  active group: none right after the diff opened, all within a wait of 1.5 s [executed 2026-12-01, both versions, in a scenario that calls nothing
  of the seam]. The diff opens none of them: each opens its own, as an untitled working copy made with text does with or without a diff — by
  VS Code's `TextFileEditorTracker`, 800 ms after the first of them turned dirty, later in a page that reads `hidden` — (the Gotcha on
  `openUntitled`, BACKLOG P2-304 and P2-199). So a spec that leaves such documents about does not read a group's tab list for what it holds.
- VS Code filters a QuickPick's rows against the typed text by their `label` (also by `description` and `detail` when
  `matchOnDescription` and `matchOnDetail` are on; this extension's list leaves both off), so a row that matches nothing
  stays listed regardless of what is typed only with `alwaysShow: true` (`failureRow` in `src/pickProblem.ts`) [executed
  2026-11-29, VS Code 1.74.0 and 1.148.0]. The rows of a search typed with a difficulty prefix (`m:`) are marked so, and no others (P1-3):
  [executed 2026-11-30, both versions] marked, they are listed although no line contains the prefix, in the search's order, and Enter on
  one fetches its problem; unmarked, VS Code lists none of them. So a spec can drive VS Code's own QuickPick (`src/test/suite/pickProblem.test.ts`):
  write its `value` to type (that fires `onDidChangeValue`), read whether a row is listed from `activeItems` (the focused
  row) after a pause, and press Enter with `workbench.action.acceptSelectedQuickOpenItem`: `selectedItems` is then the
  active row. The filter tells no case apart — "TWO SUM" typed lists `0001. Two Sum` as "Two Sum" does — and a row the
  search listed in the fallback of "number. title" was hidden unless its line matches what was typed: "41. Keys" listed
  `0841. Keys and Rooms`, "4. Keys" and "7. Keys" hid it (INFRA-34a) [executed 2026-11-30, macOS; 1.148.0 for all of it,
  1.74.0 for the fallback]. The fallback is gone since INFRA-34b (a human's decision of 2026-11-30): "number. title" lists the title
  matches whose number starts with the number and nothing when none does. From INFRA-39 to INFRA-34b four specs of that file asked VS Code
  for "4. Keys", "7. Keys", "41. Keys" and `Keys` — "41. Keys" is the fallback's too — and read the row hidden, hidden, listed, listed
  [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0], a unit spec holding README's examples to their table; since INFRA-34b
  three specs of it type "4. Keys", "7. Keys" and "41. Keys" and read the list empty — the search lists nothing for them — [executed
  2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0; with the fallback put back in the search, each red at its rows]. That a row the
  search lists and VS Code hides is measured still, by P2-399's three.
  With the words apart but in the line's order the filter lists the row: `tree sum`
  lists `0124. Binary Tree Maximum Path Sum`; the other way round, `sum tree`, it hides it [executed 2026-12-02, macOS, VS Code 1.74.0 and
  1.148.0; two specs of that file, BACKLOG P2-56]. Of that row and those two inputs alone it is measured; of any other it is read from
  the filter's rule — and it is why a title is matched by its words in the order typed. A space typed needs a space of the line — a need, and
  not the whole rule: `str str` hides a row whose line has a space between its two "str" —, whatever the search finds without a difficulty
  prefix, whose rows stay listed: `two  sum` (0001, 0167 and 0170), `n queens` (`0051. N-Queens`) and `str str` (`0606. Construct String from
  Binary Tree`) each have the search list its rows and VS Code list none of them, where a text their lines hold lists them, and `m: two  sum`
  lists 0167 [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0; three specs of that file, BACKLOG P2-399]. VS Code's source
  was not read for the rule on a space typed, and by a human's decision of 2026-12-04 the loop reads none of it (BACKLOG P2-417: no source
  reading and no new measuring spec). To ask of one row
  among several: give the
  QuickPick that row alone as its `items`, then read `activeItems`. `workbench.action.focusNextQuickPickItem` is no command of VS Code's:
  "command not found".
- At every value change of a QuickPick VS Code puts the focus on the first listed row, and has done so before the extension's `onDidChangeValue`
  listener runs: in that listener `activeItems[0]` already names the first row [executed 2026-12-02, macOS arm64: read on 1.148.0; on 1.74.0
  first by what a refocus asked from that reading, then read; on 1.149.0 read — the last two in a listener of the change registered before the
  extension's own and in one registered after it, the same each time]. With the focus on the second of two rows that both match the text, the
  focus is on the first after the change. The earlier session's readings, on 1.148.0 and 1.74.0 [throwaway probes since removed]: by a loop,
  read 120 ms later, 30 of 30 on each, with the prefix typed away (P2-295); and once each on each in four other cases — in a QuickPick of VS
  Code's own with no command, with rows left marked and no command, with the command and the prefix kept (its rows untouched), and in an
  ordinary search (`two` to `two s`; the control spec holds it now). The pinned spec reads the first case 200 ms after the keystroke, once a
  run, on 1.74.0, 1.148.0 and 1.149.0; `onDidChangeActive` fires with no row and then with the first. So the unmarking of P2-295 finds the
  focus on the first already and moves it no further, and a command cannot give it back from what `activeItems` holds in that listener: the
  star's three lines — the focused row read before the rows are set and given back after — set there asked for the first row, and the suite
  stayed green [executed, the mutant in `onDidChangeValue`: `311 passing` on 1.148.0; on 1.74.0 the two pinned specs green]. A focus asked for
  by name does land, however it is asked at a value change: in a QuickPick of VS Code's own (rows `xA`, `xB`; `''` to `x`; every listener
  registered before the keystroke; read 250 ms later) the focus ended on the second row when `activeItems` was set in a listener of the
  change in the same turn as `items`, from a timer of 0 ms, from a timer of 50 ms, and in a listener of the active row's change — in its
  first firing with a row and at every firing — 3 of 3 in each way on 1.74.0 and 1.149.0 [executed 2026-12-02, macOS arm64, a throwaway probe
  since removed]; a listener that sets it at every firing loops on 1.74.0 (80 to 83 firings in 250 ms; 2 on 1.149.0). The scroll was not
  measured. Two specs of the suite on VS Code's own QuickPick pin the reading and its control (`src/test/suite/pickProblem.test.ts`; BACKLOG
  P2-340, P2-376).
- With rows that all `alwaysShow`, text typed that some rows contain may move rows — an order of VS Code's, not a filter, and
  not "the rows that match first" [executed 2026-12-01, VS Code 1.74.0 and 1.148.0, the same on both]: in the list of hints
  (`src/showHints.ts`) with every hint of three revealed, `the` typed lists the three rows that contain it first and the two
  that do not after them, and `slow` typed sends its one row to the end; two suite specs pin both on purpose (BACKLOG P2-81),
  so a VS Code that lists these rows in another order turns them red. Which rule of VS Code's gives these orders was not
  read. With the value empty the rows are listed as set — and again so once `value` was set to `''` on a list that stood
  reordered —, so `showHints` clears the value whenever it reveals a hint (P2-81). Not read, and left so by a human's decision of
  2026-12-04 — not measured, recorded as a limit (BACKLOG P2-431): the order of a hint's rows under text typed against a label that
  holds the zero-width space the bullet on `$(name)` in a row speaks of — `$(error)`, `(error)` or `error` typed into the list of hints,
  a row made harmless by `hintRows` (`src/text/hints.ts`) because its hint holds `$(` —, and against such a label as it came, in a
  list of the spec's own. The reading above is of rows whose labels hold neither: the two specs that pin it
  (`src/test/suite/showHints.test.ts`) type `the` and `slow` into the hints of the spec's own — the third typing of `the`, in the
  spec below them, reads an order only after the text was cleared —; and P2-23b's spec reads its row, made harmless, from `items`
  alone: nothing was typed there, nor into the page that P2-23b read (the bullet on `$(name)` in a row). No user is known to meet
  it: LeetCode has not been seen to send `$(` in a hint [read 2026-12-04: the tree keeps three, Two Sum's
  (`src/test/unit/responses/live-hints-two-sum.json`), and none holds one; the other three captures hold `[]`, `[]` and `null`]. Nor is
  anybody held up by it, read from the code: every row always shows, so the text
  hides none; Enter reveals the next hint — or closes the list on the last — whatever row has the focus, for `onDidAccept` reads
  none (`src/showHints.ts`); and each hint is revealed with the text cleared. At most the order of the rows under text standing is
  another than the one read above, which README leaves to VS Code ("may list the rows in an order of its own").
- A QuickPick VS Code makes has `matchOnDescription` and `matchOnDetail` on, and `showHints` turns both off, for the number of a hint is
  not text to match [executed 2026-12-01, VS Code 1.74.0 and 1.148.0; the same on both]: `matchOnDescription` decides which rows are
  listed — on rows without `alwaysShow`, `Hint 2` typed lists none with it off and the row described so alone with it on —, never their
  order, so in the list of hints, whose every row always shows, text that is a hint's number moves no row with it off and on alike. The
  two lines are held by reading them on VS Code's own list, where a fresh one reads `true` for both. A disposed QuickPick takes no
  listener any more: one added after it is never called, not when the spec shows the list again and hides it — adding one and `show()`
  throw nothing —, where a list only hidden calls it. So much is held by two specs of `src/test/suite/showHints.test.ts` (BACKLOG P2-82),
  the second with a list only hidden as its control, asked for at least one call: in throwaway probes of 2026-12-01 a list only hidden
  called a listener added after the hide once in each of thirteen sequences on each version, and more than once at times on 1.148.0;
  the function's own list calls one added before the hide twice for one Escape, thirteen of thirteen on each version.
- A QuickPick of the suite's own, driven by the workbench's commands [executed 2026-11-30, VS Code 1.148.0 and 1.74.0; the same on both]:
  `workbench.action.closeQuickOpen` hides a shown list; `workbench.action.acceptSelectedQuickOpenItem` fires `onDidAccept` on a list
  with no rows too, and another input UI shown hides the list. A move of the focus by `workbench.action.quickOpenSelectNext` is done
  within a few milliseconds, and asked right after the move before it takes too: on a list with `ignoreFocusOut`, 100 of 100 moves in
  each of three runs of 1.148.0 (one with the window focused, two without) and of two of 1.74.0 (both without), none later than 4 ms
  [executed 2026-12-01, macOS arm64, a throwaway spec; BACKLOG INFRA-60]. So the suite's `moveFocus` waits for the change after a move
  and nothing before it; a move that does not take fails its spec at 2 s. A new set of rows undoes a move (20 of 20 on each version):
  asked at once after `items` is set, the move takes, and the new rows arrive and put the focus on their first — within 10 ms on
  1.148.0, within a millisecond on 1.74.0. So a walk waits 150 ms once its rows are set (`listedLabels`, `listedRows`), a fixed wait
  and no condition; after it, a walk's moves asked right after one another all took, 20 of 20 walks on each version, the slowest in 28 ms.
  Asked at once after a list is shown, a move takes too: within 12 ms, save on 1.74.0, where it took over a second once in each of two
  runs of 20 — against the suite's 2 s. `QuickPick.title` is in the typings of 1.74.0.
  `workbench.action.focusActiveEditorGroup` takes the focus from a list only in a window with the desktop's focus
  (`vscode.window.state.focused`) [on 1.148.0: in the run that probed an unfocused one the list stayed, as it did after
  `workbench.action.focusWindow` — no command of 1.74.0: "command not found" [executed 2026-12-01]]; in every other such run the
  spec that needs the focus skipped itself (`src/test/suite/showHints.test.ts`) — at its start, and since P2-377 at its end too: a list
  still shown 2 s after the command is hidden and the spec is pending where the state then reads `false`, red where it reads `true`
  [executed 2026-12-02, 1.149.0: the focus left the window between the two readings]. On 1.148.0, text typed that some rows contain has
  VS Code list those rows first.
- VS Code hides a QuickPick without `ignoreFocusOut` when the window loses the desktop's focus — another window taking it, another VS Code
  starting — and the hidden list then takes no command and no keystroke and fires no event [executed 2026-11-30, VS Code 1.148.0: the list's
  `onDidHide` 3 ms before `onDidChangeWindowState` with `focused: false`] (INFRA-43). So the suite's own lists set `ignoreFocusOut`
  (`ownQuickPick` in `pickProblem.test.ts`, `onVSCode` in `showHints.test.ts`) — except the spec of the focus leaving —, and a spec that runs a
  command's own list starts it again when it returned while the window lost the focus (`waitingForItsList` in `extension.test.ts`).
- `vscode.window` is neither frozen nor sealed, and `showErrorMessage` on it is a writable data property [executed 2026-12-01, VS Code
  1.148.0; the descriptor of `showInformationMessage` was not read — that an assignment to either takes is asserted on 1.148.0 and 1.74.0 by
  the spec below]: a spec that assigns a recorder to it is called by the extension's modules, whose defaults look it up at call time.
  `src/test/suite/defaultMessages.test.ts` does so for the commands' default messages (P2-37) and puts VS Code's own back in `teardown`.
- `WorkspaceConfiguration.update()` writes a contributed setting only [executed 2026-11-29, VS Code 1.148.0]: a key `package.json`
  does not contribute is refused (`CodeExpectedError: … is not a registered configuration.`), so a suite spec that sets a setting
  needs it contributed first; reading an uncontributed key gives `undefined`. Not measured on the floor.
- `README.md` is held to the code by `src/test/unit/readme.test.ts`: every `npm run` script it names must exist, its
  shortcut table and command title must match `package.json` — and its "Keyboard Shortcut" section must name, as chords the
  keybinding probe presses to the end and as chords whose second key it does not press, exactly the commands of the probe's
  `SHOWN` and the rest of the manifest's chords (INFRA-63) —, its VS Code floor must be `engines.vscode`'s, its
  Contributing section must link `BACKLOG.md`, its project tree must list under `src/` every TypeScript file outside the
  two folders of specs and those two folders — each by its path, and nothing else; since INFRA-15 the same reading of the tree holds
  CLAUDE.md's Layout to it, entry under `src/` by entry: one the tree lists and the Layout does not, one the Layout lists and the tree
  does not, and one listed twice are each red by name — an entry of the Layout is a line that starts at the left margin with its path, a
  line that goes on from an entry's is indented, and one so begun at the margin is read as an entry, were it meant to go on; the Layout's
  order is its own, and what it lists outside `src/` is read by nothing —, every piece of an error message its
  Troubleshooting table names must occur in the module that raises or shows it (`src/leetcodeApi.ts`, `src/leetcodeCrawler.ts`,
  `src/fetchAndInsert.ts`, `src/problemFile.ts`, `src/problemLink.ts`, `src/showHints.ts`, `src/text/languages.ts`, `src/runExamples.ts`,
  `src/text/runnerScript.ts`, `src/debugExamples.ts`, `src/pickProblem.ts` — extend that list when messages move; the spec holds this
  list to its own, so the two are changed together), and its two `python` blocks must be the text the extension builds for its fixtures:
  `formatProblemContent` for Two Sum, `uncommentClassDefinitions` for the tree snippet. The failures print the expected
  text. A change to what `htmlToText`, `removeExamples*` or `formatProblemContent` returns, to an error message, or to a
  file the tree lists, or to what `searchProblemList` lists first for an input of "Search Examples" or for the "8" of the
  features row and Quick Start (INFRA-7), turns `npm run check` red until README shows the new text — budget a few README
  lines for it — and so does a change to the third `python` block, the runnable Two Sum file of P1-5c, which the "two" two
  lines above does not count. The spec reads the README with CRLF and trailing whitespace normalized, since a reader sees
  neither. The other way round (INFRA-8, INFRA-36): every message a source under `src/` raises or shows — the sources parsed with the
  TypeScript compiler, the specs left out: each `new LeetCodeError(` and `new Error(`, and the first argument of each call of
  `showErrorMessage`, `showWarningMessage` or `showInformationMessage` — by that name, by the name a module gives it (`const report =
  deps.showErrorMessage ?? …`) or as a default's dependency, and not in the default of a dep — the right side of a `??` whose left side names one of
  the three, where the dep's message is handed on; a call under any other `??` is read — must carry a piece of the table's first column, as its source
  types it, so a new message, in any module, is red until the README has its row; until INFRA-36 a
  command's own message, a plain `Error` and a success message were green. A piece of another row stands for a message no longer where it
  names no failure (`NOT_A_FAILURE`, `namesNoFailure`): `Error:` — the table's piece, its space cut — counts only beginning a message a command
  shows as an error, so a `LeetCodeError` raised with it is red; a tail of advice (`the extension may need an update`, `Try again later.`), a
  piece's remainder (`has no`), the name of a request (`The examples of`, `LeetCode's answer about the hints of`) and a command's title (read
  from `package.json`) count for none [executed 2026-12-03, macOS: four messages, each holding one such piece and no other, were green under
  the old rule and red under the new]. What no user sees — a plain `Error` raised for another part of the extension to read — and a success
  message are named in `WITHOUT_ROW` with why: an information message is asked for a row as an error is. [INFRA-213, 2026-12-05] The reader
  reads besides: an error by any name that starts as a class is named and ends in `Error`, constructed or called — `throw Error('x')` and `throw
  new TypeError('x')` as a plain `Error` is; a default written with `||` as one written with `??`; a destructured name (`const { showErrorMessage:
  say } = deps`) and an alias of an alias; and a constant declared where it is read — a function's own, where its name shadows the module's: before,
  the module's was followed [executed, macOS: a source whose function declared a row-less `unsavedMessage` above its use was green by HEAD's
  spec and red by the tree's]. It reads a call by its shape still, and what it cannot read is no site: `deps['showErrorMessage'](…)`,
  `(deps.show ?? deps.showErrorMessage)(…)`, `.call` / `.bind`, a callee chosen by a conditional, a default written in a parameter, a class's
  property, a function handed to a helper, a property's value under another key (`{ show: deps.showErrorMessage }`, called as `handed.show(…)`).
  So every name of the three a source writes is read for where it stands, and one that no site, no alias's declaration, no property a destructured
  name is given by, no property's value under one of the three names in an object literal handing the call on and no type accounts for is red
  naming the line [executed, macOS: `deps['showErrorMessage'](noEditorMessage)` put for the alias's call in `src/daily.ts`:
  `src/daily.ts:40: deps['showErrorMessage']`; 2026-12-07: `const { showErrorMessage: said } = deps` was red by its property's name, and
  `{ show: deps.showErrorMessage }` was accounted and so green, until the reader was changed]. A message
  of a module that serves commands (`COMMANDS_OF`) is held to a row that names one of them or no command, never to another command's alone
  [executed, macOS: Run Examples' `runs a file on disk` shown in `src/debugExamples.ts`, red by its row naming `LeetCode: Run Examples`]; a module
  that serves none — named in `SERVES_NONE`: the API, the crawler and the disk — is held to any row; every module that raises or shows a message
  is in one table or the other [executed 2026-12-06, macOS: `src/problemFileDisk.ts` left out of both, red by its name], so a module new to the
  tree is red until it is named by one; and a row that names no command — one of the rows of `Error: ` names none — is every command's. A piece of
  `NAMED_BY_HAND` names a failure, or is `Error:` at a site shown as an error or a plain Error. Not held: a
  message handed to a helper of the source's own, and a function handed on inside an object literal under one of the three names; an alias's call in
  an inner block that shadows it — read as the alias's, which asks a row of a message never shown and hides none; a name a `catch` variable or a
  `for` head declares over a constant, under which the constant is followed still; a subclass of `LeetCodeError` by another name, read as a plain
  `Error`, its kind for its message — green again once its kind is in `WITHOUT_ROW`, its own message then asked for no row —; a call of an alias
  written above the alias's declaration, in a closure: no site, while the declaration's name is accounted; a default's right side, trusted to hand
  its message on unchanged (both INFRA-228: read at INFRA-213's review, not run); how many messages a module shows — a site in a shape the reader
  cannot read changes no count, so the count would be red only where the row check is red already (BACKLOG INFRA-213).
  The numbers of the search are held to the code each way (INFRA-35): the digits of the pause after a keystroke, of the most
  problems listed, of how long a fetched problem is kept and of how long the problem list is are read from every place the
  README states them — one number, or the spec fails —, and `pickProblem` under fake timers and a crawler under a faked `Date`
  must do what they say, so a change to one of them in the code alone, or in the README alone, is red (P2-54 shortened the
  pause to 50 ms, README with it). In words the README is read for "a day" alone: while it says it of the list, the hours are 24. A
  fifth number, how long the download of the problem list is given (2 minutes, in four places), is read the same way since
  INFRA-41 — under fake timers, a download LeetCode never answers has not ended one millisecond short of the README's
  minutes and has at them —; and since INFRA-41 every number the README states with one of their units — `ms`, `s`,
  `problems`, `hours`, `minutes` — must lie inside a reader's match or inside a name of the spec's `NO_CODE` table
  ("2-3 minutes per problem": no code's), so a sentence stating one otherwise — "A search waits 0.3 s" — is red, naming
  the line and what to do. Since INFRA-70 `seconds` is one of their units, and a unit is read in any form — singular,
  abbreviated, behind a hyphen or an entity: "1 hour", "5 min", "24-hour", `300&nbsp;ms` —; eight readers more hold the
  README's seconds to the code — the deadline of a request by default (15), the limit of "Run Examples" (10), the
  longest `Retry-After` (30), the wait of an HTTP 429 without one ("five to ten"), and what follows from those (`20`,
  `46 to 48`, "about a minute") —, the download's deadline in seconds (`120`) among them: a reader's groups may hold
  words (`NUMBER_WORDS`), and `unlisted` marks a phrasing the list does not read — no unit, or words —; "5 seconds"
  of "After (With This Extension)" is no code's. Since INFRA-117 the list reads a rate's unit too — behind a slash, after a word or after
  none: "42 requests/second", "42/s" —, and after "per" ("5 per second"); and four readers more hold what the README states of a retry in
  words to the code: the waits before the first retry and before the second ("half a second to a second", then "one to two seconds"; `half`
  is a number word) to `BACKOFF_BASE_MS` through `retryDelayMs`, and how many times a request is sent again ("twice at most", with "the two
  retries", "two times more" and "those two retries" in one reader; "three answers" in another) to `MAX_RETRIES` through the tries of a
  request under the fake clock (`triesOf`). Since INFRA-40 three readers more, each `unlisted`, hold numbers the README states with no
  unit, with a unit the list does not have and in words: the most problems this version reads ("(10000)" in the Troubleshooting row of
  `LeetCode says it lists`; `PROBLEM_LIST_MAX`: a list of exactly that many comes back whole, one LeetCode counts above is refused at
  its first page), the width of a row of a hint ("at most 50 characters", in two places; `ROW_WIDTH` through `hintRows`) and how long
  the download of VS Code is given ("ten minutes"; `downloadDeadlineMs` through `downloadVSCode` under the fake clock, with a folder
  and an emitter of the spec's own — the default folder is the system's temporary folder, where the deadline would remove the archive
  a run beside it has staged; the probe's download is this module's since INFRA-20c, so it states the same time). A reader is
  one thing since INFRA-71 (`READERS` in the spec: its
  pattern and the spec that
  holds the code to what it reads, the specs run from the table), and a number is read only from what a reader's spec
  read in the run — a pattern alone counted before —: a spec deleted, or one that no longer reads its number, leaves
  its reader's numbers red, the reader named; what it asserts is not read — a body that reads and asserts nothing
  passes (INFRA-71's record); since INFRA-115 the catch-all runs itself the body of a reader's spec — found by its title anywhere in the
  file, at run time — that the runner has not run when it runs: alone by its title, under `.only`, in a shuffle or declared after it,
  green on a good tree; a reader with no spec in the file is red by name, and a spec of the file runs the catch-all again with none of
  their specs run; a number with another unit
  — "10 results", "42 requests" — is read by nothing, and one with none only where a spec knows its place — the
  diagram's "8" (the spec of the diagram), the Settings table's `15` (against `package.json`), the `120` (`downloadSeconds`). By choice: a
  number in characters, requests or results — not a rate per second — is read by nothing, `characters` staying out of the list's units (BACKLOG INFRA-188, a human's
  decision of 2026-12-04) — so the width of a row of a hint is held in the one phrasing "at most 50 characters", by `hintWidth`, which is
  `unlisted`, and a second phrasing of it ("rows of 50 characters", "50-character rows") is nobody's —, beside INFRA-176's hole: an
  `unlisted` reader whose spec is emptied leaves nothing red, its number being one the list does not see. The diagram of "How It
  Works" is read box by box (INFRA-42): its four titles in order — `User Input`, `Problem List`, `LeetCode API`, `Format &
  Insert` — and, under each box, the text that starts in its width, in one column and cut from the next box's by more than one
  space; so a box retitled, reordered or moved out from under its text is red until the spec is changed with it. A unit spec imports
  `pickProblem` with `vscode` mocked, as `src/test/unit/keybindingProbe.test.ts` does, and gives the command a list of its own. Another
  mocks `vscode` for `fetchAndInsert` (`src/test/unit/fetchAndInsert.test.ts`, P2-204), so that a state the suite can reach by timing
  alone — a file switched away from between the seam's two attempts — is the spec's to set (Gotchas); since P2-192 the same spec states,
  by the `preserveFocus` of the `showTextDocument` the seam asks for, which focus a re-show asks for — with VS Code's active editor a file
  of the document's group, a file of another group, and none —, what the suite's two specs of keys state only in a window keys reach.
- A spec that reads how long the extension host waited reads `performance.now()`, never `Date.now()` (P2-54): the timers' clock, a global
  since Node 16.0.0 by its types, where the wall clock's granularity — not measured on Windows — could read a wait short. A timer's clock
  starts when the timer is made, not with the turn of the loop it is made in [executed 2026-12-03, Node v24.18.0 under vitest, a throwaway
  spec since removed: a timer of 50 ms, the loop woken every 5 ms, fired 49.6 to 51.8 ms after it was made on `performance.now()`, made
  0, 1, 2, 3 and 5 ms into the turn alike]; and a wait observed as "not done yet" a moment after it began rests on that moment — a host
  that stalls past it fails a correct command — so the suite reads such a claim as a lower bound, and the digit under fake timers
  (`src/test/suite/pickProblem.test.ts`, its spec of the pause after a keystroke).
- Shell is zsh on macOS: no `PIPESTATUS`; `grep` may be ugrep — use `/usr/bin/grep` in scripts.
- `dontAsk` mode denies the `Write` tool (allowlist has `Edit(*)`, no `Write(*)`): create a file with `Edit` and an
  empty `old_string` (missing parent directories are created too); never route other shell commands through `npm run`.
  No shell utilities are allowlisted (`ls`, `cp`, `rm`, `cat`…): copy via Read → `Edit` and prove fidelity with
  `git diff --no-index <src> <dst>`.
- Typed into `Edit`, a `\uXXXX` escape of a character beyond ASCII arrived in the file as the character itself (observed
  2026-11-29 with U+2002, U+200B, U+2329 and U+27E8; `\u0000`, `\n` and `\t` stayed as written), and `Edit` could not
  match a space-like character (U+2002) in `old_string`, so a line holding one could no longer be edited away. Write
  invisible and look-alike characters as `String.fromCharCode(0x…)` (the entity table in `src/text/html.ts` does), in
  comments and throwaway probe lines too; `npm run lint` reports the rest (`no-irregular-whitespace`).
  `&lang;`/`&rang;` are U+27E8/U+27E9; U+2329/U+232A look the same.
  A character outside the BMP is `String.fromCodePoint(0x…)`, never `String.fromCharCode(0x…)`: the latter keeps the low 16 bits — `0x1F600` gave
  U+F600, of one unit —, so a spec that means such a character holds another [executed 2026-11-30, `src/test/unit/text/hints.test.ts`].
- A terminal's accessible buffer, once focused, is the active editor, and stays so [executed 2026-12-03, VS Code 1.149.0]:
  `workbench.action.terminal.focusAccessibleBuffer` makes `vscode.window.activeTextEditor` a document of the scheme `accessible-view`, in the
  language `terminal`, holding what the terminal printed, a blank line left out — up to BACKLOG P2-58 the two link commands acted on the buffer's
  link, Show Hints asked for its problem and the daily command asked LeetCode from it (pinned by P2-70b); since, the insert
  commands refuse it (`isTerminalBuffer`) and the other three read it as no editor (`editorOfAFile`, `src/fetchAndInsert.ts`;
  `src/test/suite/terminalBuffer.test.ts`). It is still the active editor
  after its terminal is disposed, after `workbench.action.closeAllEditors` and with the secondary side bar closed, and it was the active editor
  again in the specs after those that had focused it, in four runs of the suite in seven — 25 failing in one. So the specs that focus it are in
  the file `index.ts` lists last (a unit spec holds the listing, and that nothing is listed below it), and nothing runs after them. On 1.74.0
  the command does not exist, and with a terminal shown and no file open no editor is active; with a file open `activeTextEditor` still names
  it, the focus in the terminal, so the helper's `false` takes the window as the spec files before leave it. Measured on macOS arm64 alone:
  not run on Linux or Windows, and whether the window's desktop focus matters was not read. The terminal is a pseudoterminal of the suite's
  own (`focusTerminalBuffer`): the text is fired from its `open` with CRLF line endings and a line break after — a last line printed with
  none did not stand in the buffer.
- VS Code makes a document of each spelling of a file's path [executed 2026-12-03, macOS arm64, VS Code 1.149.0; BACKLOG P2-331]: an empty file
  opened through its folder with unsaved edits, then shown again through a link to the folder, was two documents in `textDocuments` — the one
  with the edits, and a second, clean —, and `visibleTextEditors` listed the second alone, the active editor. A file with content the same
  way [executed 2026-12-05, macOS arm64, VS Code 1.149.0; BACKLOG P2-423]: one open with unsaved edits through one spelling of its folder
  and shown again through the other, each way round, was two documents — the one with the edits, and a second, clean, holding what is on
  the disk —, `visibleTextEditors` listing the second alone, the active editor [the two documents by their URIs: the suite's specs; what
  each holds and which was in front: a throwaway of a red run, since removed]; one open with no unsaved edit through the folder itself,
  the command's path spelled through the link — one way alone —, was two clean documents, the second visible and the active one [the same
  throwaway]. So `LeetCode: New Problem File`, which compared the
  path with the documents' URIs as spelled and filled the file under the edits, finds the document by the file's real path and shows that
  document by its own URI (`openDocumentAt`, `openDocument`, `src/newFile.ts`) — since P2-423 for a file with content as for an empty
  one, and since P2-464 (a human's decision) a clean document too, each way round: of two open, the one with unsaved edits, else the first
  of `textDocuments`. The real path is Node's `fs.promises.realpath`
  (`realPath`, `src/problemFileDisk.ts`; a path Node cannot read comes back as spelled) [executed, Node v24.18.0, APFS]: a link on the way is
  followed and the name comes back as the disk keeps it — `…/link/leetcode/mixed.py` gave `…/Real/LeetCode/Mixed.py` —, where
  `fs.realpathSync` followed the link and kept the case as typed, `…/mixed.py`. The system's temporary folder is reached through a link itself
  on macOS, `/var` to `/private/var`: a suite spec's `root` is one spelling of it and the path the disk keeps another, so a document opened by
  a path spelled through `root` and the same path as the disk keeps it do not match by string. The suite's specs of it use a link of their
  own, a junction on Windows — two for the empty file, four since P2-423 —; the two for the empty file ran green on the floor's host too
  (v16.14.2, P2-331's run), and the four as they stand on macOS arm64 and VS Code 1.149.0 alone (P2-423's): not the floor, Windows or Linux.
- The page of the workbench can be read from the suite, for what no API tells — the scroll of a QuickPick among it [executed 2026-12-03, macOS
  arm64, VS Code 1.149.0, BACKLOG P2-366; a throwaway since removed]: with `--remote-debugging-port=<port>` among the launcher's `launchArgs` for
  that run (`src/test/runTest.ts`), the suite — on the ext host's Node, 22 or later: a global `fetch` and a global `WebSocket`, neither on the
  floor's v16.14.2 — reads `http://127.0.0.1:<port>/json/list`, takes the target whose `type` is `page` and whose `url` holds `workbench….html`,
  opens its `webSocketDebuggerUrl` and sends `Runtime.evaluate` with `returnByValue`, as the keybinding probe's `connect` does from without. In
  the page: `.quick-input-list .monaco-list-rows` has `style.top` of `-<scrollTop>px`; a `.monaco-list-row` carries `data-index` — its place among
  the rows VS Code lists, not its index in `items` —, `aria-label`, `aria-setsize` and `focused`. Read there: VS Code scrolls a list to the top
  whenever `items` are set, the focus going to the first row as it lists them — in the order set with nothing typed, by its own match score under
  typed text (BACKLOG P2-410) —; `keepScrollPosition` keeps the top, and `activeItems = [row]` scrolls to that row. The suite's window lists 15
  plain rows, 8 with a description and a detail, in a list 321 px high. Measured on 1.149.0 alone.
  Of the order under typed text [executed 2026-12-07, macOS arm64, VS Code 1.149.0, on a list of VS Code's own with no command; a throwaway since
  removed]: the score's is often the order set — three rows of the page of the problems 1 to 100, the longest line set first, were listed as set
  under `s` and `u`, and 0015, 0018, the longest under `0`; the search's ten rows for 8 as set under `8`, its seven for `sum` as set under `sum`.
  With a difficulty prefix typed, rows marked `alwaysShow` were listed as set — three, one of them a title that holds the prefix's letter
  inside a word before a colon, none listed out of turn under `e:`, `m:`, `h:`, `e: e` and `e: heap`. The command's list keeps the order set
  too: with
  `m: 0` typed and three rows answered in the search's order, the search's first row had the focus [executed the same day on 1.149.0 and 1.74.0,
  one run each, by a third reading of the suite's spec of BACKLOG P2-410 since removed]. `sortByLabel` set to `false` through a cast is honoured
  by 1.149.0 for this extension, which declares no proposal [executed under a mutant since restored: that spec waited 2 s for the focus to reach
  the row VS Code lists first under `0`, and it stayed elsewhere — which row had it was not read —, as the item's Why read on a list of VS Code's
  own, the order set under that text]; not run on 1.74.0. It is a proposed API still (`quickPickSortByLabel`), and the decision of BACKLOG P2-410
  leaves it unset.
- A stand-in of VS Code in a spec of the launcher — `vsCode`, in INFRA-159's describe of `src/test/unit/brokenOutput.test.ts` — printed the pid of its
  helper, the line the spec waits for before it sends the launcher's stand-in its SIGTERM (answered at once with a SIGINT to VS Code's), and bound its
  own listener of SIGINT on the next line. With no listener bound a signal is the kernel's default: in the window between the two lines the stand-in
  died of that SIGINT, and the launcher's stand-in printed `Exit code: SIGINT` where the row expects `Exit code: 0` [executed 2026-12-03, macOS arm64,
  Node v24.18.0: the baseline gate of a lane's session, `npm run check` 1 failed and 3652 passed, in `has nothing sent again to a VS Code that closes on
  the first`; the file alone 25 passed at once, the whole unit suite 3653 in each of six runs after — one red in seven, with what else the machine ran
  not read, `ps` being denied]. That the code is the signal names the road: with its listener bound the stand-in leaves by `process.exit(0)`, never by a
  signal. [executed the same day; throwaways in that spec, since removed] The listener bound 50 ms after the line: both rows of the describe red in each
  of two runs, the first by the launcher's ending by itself with status 1 once its VS Code was gone. The line 50 ms after the binding: both green, in
  one run. The two lines swapped: the rows green in one run — the window is between two lines of a script —, and the spec that holds the order, by
  whole lines, red. So a stand-in that is sent a signal prints what the other process waits for only once its listener is bound — as the launcher's
  stand-in there prints its `ready` last —; the real one has the corner and cannot close it (the row of `npm run test:ext`: a VS Code stopped at its
  birth died of the first SIGINT alone, no handler installed yet) (BACKLOG INFRA-191). The two stand-ins of the launcher there are held so by
  whole lines too since INFRA-192 [executed 2026-12-03, macOS arm64, Node v24.18.0, three runs of the file each]: INFRA-152's, its `ready`
  moved above its listeners, had its SIGTERM and SIGHUP rows red in five of six, dead of the signal; INFRA-159's writes its `ready` from a
  `data` callback, a later turn than its script's lines, and its rows stayed green with the line moved up — only the order spec was red.
- A QuickPick's `detail` is one line, cut with an ellipsis at the list's edge, and a line break in it makes no second row [executed 2026-12-03,
  macOS arm64, VS Code 1.149.0 and 1.74.0, BACKLOG P2-22; the page read as the bullet on reading it from the suite says, by a child Node since
  removed]: the row of an item with a label and a detail is two lines, 44 px — the label, then the detail in `.quick-input-list-label-meta`,
  which is `overflow: hidden; text-overflow: ellipsis; white-space: nowrap` —; the list is 600 px wide from a window about 970 px wide up (602 on
  1.149.0) and 62 per cent of the window's width below, and the detail's line — its clip — has 575 px of it at the full width (567 on 1.74.0),
  471 (463) in a window 800 px wide, 347 (339) in 600, 285 (277) in 500 and 223 (215) in 400. Of nine causes — the seven of P2-22's record, and
  the network failure as an extension host makes it, in its two lengths — 82 and 89 characters were whole, 97 to 262 showed 85 to 94 in the
  windows measured, 1200 and 1024 px wide, beside an 11-px ellipsis, and in a window 800, 600, 500 and 400 px wide 67 to 76, 47 to 55, 39 to 45
  and 30 to 35. The width is the text's: 89 characters are 548 px and whole, 97 are 617 px and cut. The whole text is the row's `aria-label`
  (`<label>, <detail>`), and a pointer on the detail's line has it — a hover on 1.149.0 (`.monaco-hover`, 1.5 s after `mouseover`, `mouseenter`
  and `mousemove` dispatched on the line's `.monaco-icon-label`; the hover's delay not measured; of 262 characters it held all, in a box 518 by
  82 px), the element's `title` on 1.74.0 (read from the attribute; the tooltip not seen). A line break in a detail is drawn where it stands on
  1.149.0, 9 px wider than the space it replaces, and on 1.74.0 reads as a space, the text as wide as without it; the row 44 px on both. The
  characters shown, the clip's widths and style, the `aria-label`, the `title` and the hover were read again the same day by the session that
  finished P2-22, each as at first; the list's own width is the first reading's alone, which the clip's widths agree with, 25 px less on 1.149.0
  and 33 px less on 1.74.0. The page on the floor too: its ext host has no global `fetch` nor `WebSocket`, so the spec started `node -e <script>`
  with `execFile` — the `node` of the ext host's `PATH` —, the port in `extensionTestsEnv`; the script's `Runtime.evaluate` took `awaitPromise`.
  `window.resizeTo(500, 600)` in the page resizes the real window (read 1.2 s after; put back after), and
  `Emulation.setDeviceMetricsOverride` lays the page out as a window of the width given, which the workbench follows. A fact comes out through
  `console.log`, one line a call: a string with line breaks is printed as inspected, with `\n`. Not measured: another display's scale (both
  windows read `devicePixelRatio` 1), another zoom level, Linux, Windows. The row of a failed search since BACKLOG P2-424 (a human's decision
  of 2026-12-03): labelled `Search error — press Enter to show the whole cause`, the cause under it as before; Enter on it — the workbench's
  accept, run as `workbench.action.acceptSelectedQuickOpenItem`; a click on a row, which should be the same, was not pressed — closes the
  list and shows the cause through `showErrorMessage`, once the list is disposed, through the default that is `pickProblem`'s own [executed
  2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0, the specs of `pickProblem.test.ts` and the case of `defaultMessages.test.ts` in the
  suite, which reads that the call gives the message alone: no options, so no modal dialog, and no button]. What the call shows a user — VS
  Code's error notification, which stays in the notification centre — is the API's own and was not read here: no spec sees a notification, and
  the notification itself was not looked at, how a long cause wraps in it and its place in the centre. A spec reads the call alone, through the
  recorder of `defaultMessages.test.ts`, as the decision chose that road for. At a hide of VS Code's own QuickPick with the row listed
  [read 2026-12-03, both versions, by a line since removed] `activeItems` holds the row and `selectedItems` is empty; the workbench's accept
  finds the row in `selectedItems`.
- VS Code reads `$(name)` in the three lines of a row of a QuickPick — the label, the description, the detail — as a theme icon, and the name is
  gone from the text [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0; BACKLOG P2-23a; the page read through the launcher's debugging port as
  the bullet above says, by a throwaway spec since removed: `--remote-debugging-port=<port>` among the launcher's `launchArgs` for those runs alone and the
  port in `extensionTestsEnv`; on both versions the suite started `node -e <script>` with `execFile` — the Node of the ext host's `PATH`, v24 here —, which
  took the target whose `type` is `page` and whose `url` holds `workbench`, and sent `Runtime.evaluate` with `returnByValue`]. A `detail` of `$(error) x` drew an
  empty `span.codicon.codicon-error` and ` x`; of `$(no-such-icon) x`, an empty `span.codicon.codicon-no-such-icon` and ` x`; of `cost $(a) and (b) end`, the
  icon `a` and ` and (b) end`: the name runs from the `$(` to the first `)` after it. The label is read so on both (`$(error) L1` drew the icon and ` L1`,
  `$(no-such-icon) L2` the empty element and ` L2`), and so the description, on both (`$(error) one` drew the icon and ` one`; `$(no-such-icon) two` the
  empty element and ` two`). A `$(` with no `)` after it is shown as it came — `$(x` — in the label, in the description and in the
  detail, on both, and nothing is dropped of it. What else the page says of a row: on 1.74.0 the detail's and description's element has
  a `title` with what is drawn, ` x` and ` one`; on 1.149.0 the detail's has an `aria-label` with the text as it came; the row's `aria-label` is `D1, error  x` on
  1.149.0 and `D1, error  one, error  x` on 1.74.0 — the name with a space on either side and no parentheses. Not read as an icon: the title of a list,
  which stands as it came — `Hints for $(error)`, `Hints for $(no-such-icon) x` and `Hints for $(x`, in its `div.quick-input-title` —; and the message of a
  notification: the test host shows toasts, and `showErrorMessage('LeetCode said: $(error) x')` made a `span` holding `LeetCode said: $(error) x`, with
  `$(no-such-icon)` and with `$(x` the same, and `showInformationMessage('Info said: $(error) x')`, shown alone, the same —, on 1.149.0 and on 1.74.0
  alike; a fourth call, an information message beside three error ones, was not among the toasts read, and why was not read. The toasts are hidden and
  cleared by `notifications.hideToasts` and `notifications.clearAll`, commands of both. A zero-width space (U+200B) between the `$` and the `(` gives the
  text back as it came, to the eye: with it there — written `$`, the space, `(` here — a `detail` of `$(error) x` drew no icon and read `$(error) x`, on
  both, as one with a word joiner (U+2060) in that place did; on 1.74.0 the `title` holds the character, and the row's `aria-label` on both. So text from
  without goes into a row through `noIcons` (`src/text/icons.ts`), and into the title of a list or a notification as it came. With that built, the row of a
  failed search on VS Code's own list, for a search failed with a cause holding `$(error) x`: its `detail` held the space between the `$` and the `(`, the
  row drew the cause as it came and no `codicon`, and Enter's message was the cause as it came [executed, the same day and versions, by the throwaway
  running the command]. The space in a label and in a description — the reading above is of a detail — [executed 2026-12-03, macOS arm64, VS Code
  1.149.0 and 1.74.0; BACKLOG P2-23b; a throwaway since removed: the port and the env as above, the page read by a child `node -e <script>` through
  `execFile`, the Node of the ext host's `PATH`, v24 here — the floor's host read `ReferenceError: fetch is not defined` of its own]. The list of hints
  with the fix built, its file's `URL:` line naming `pascals-triangle$(error)`: the title stood as it came, with no `codicon`; the row of `Keep $(error)
  in mind.` held the space between the `$` and the `(` in the label's element (`a.label-name`, inside `.monaco-icon-name-container` on 1.149.0) and
  drew no `codicon`, as wide as its text as it came — 132.78 px, where a `span` of the label's font is 132.78 px for the text as it came, the same
  with the space and 141.53 px with one character more —; the row of `Cost $(no-such-icon) and $(x.` held two, drew none, 184.5 px as its text as it
  came; the row's `aria-label` holds the character, as a detail's does. In the same page, a list of the spec's own as the control: the label `Keep
  $(error) in mind.` as it came drew `span.codicon.codicon-error` and lost its name — `Keep <codicon> in mind.`, 101.52 px, on 1.74.0; one `codicon` in
  the row and `Keep  error  in mind.` in the `aria-label` on both —; the description `Difficulty: Easy $(error)` as it came drew one and read
  `Difficulty: Easy  error`, and with the space drew none and read `Difficulty: Easy $(error)` — 140.95 px each way on 1.74.0, measured in the font
  of the label, the description's element being no `a` there. The font was `13px / 22px -apple-system, "system-ui", sans-serif`, at a device pixel
  ratio of 1. The list of hints was read in two runs on 1.149.0 and one on 1.74.0, the control once on each. A first attempt read `ECONNREFUSED` at
  the port from the extension host's own `fetch`, its cause unread: the three runs after printed `DevTools listening on
  ws://127.0.0.1:9377/devtools/browser/…`, and on 1.149.0 the host's own `fetch` was answered 200. Two more of the page for a spec that
  reads rows: the list draws the rows that fit its height — of 12 rows 9 were in the page on
  1.149.0, of 9 rows 6 on 1.74.0, in the suite's window —, so a row past them is not there to read; and a row of one line keeps the element of the
  detail of a row its element stood for before — on 1.149.0 hidden (`display: none`, its `aria-label` that of the old row, `two-sum` under `$(error) L1`);
  on 1.74.0 in the row's `innerText` as a second line (` L1`, a line break, `cat-and-mouse`), whether drawn or not not read —, so what a row shows is read
  from the text of its label and of its detail, not from a row's `aria-label` or its `innerText` whole. Not read: what text typed
  into a list does to the order of rows whose labels hold the space — a limit recorded, in the bullet on rows that all `alwaysShow`
  (BACKLOG P2-431).
- VS Code shows no dialog in a test host [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0, BACKLOG P2-22; a throwaway spec of the
  suite, since removed, the page read as the bullet on reading it from the suite says]: `vscode.window.showInformationMessage(text, { modal:
  true })` rejects with `DialogService: refused to show dialog in tests. Contents: <text>` on 1.149.0 and with `DialogService: refused to show
  dialog in tests.` on 1.74.0, and no `.monaco-dialog-box` is in the page. So how a modal message lays out a long text cannot be read from the
  suite — for which P2-424 took a notification (BACKLOG P2-22, P2-424) —, and a spec of a command that shows one hands it fake messages, as
  every spec here does; on 1.149.0, in an earlier run,
  a call the spec did not settle at once had VS Code log `rejected promise not handled within 1 second` of it. Not measured: a notification, an
  untitled document, a host that is no test host.
- A proxy written into the extension host's `process.env` while it runs does not make LeetCode unreachable [executed 2026-12-03, macOS arm64,
  VS Code 1.149.0, once; the same throwaway]: with `HTTP_PROXY`, `http_proxy`, `HTTPS_PROXY` and `https_proxy` naming a port of 127.0.0.1 that
  nothing listens on, and `NO_PROXY` and `no_proxy` empty, a crawler's search was answered — so the request left by no proxy —. The probe's
  instance, given the variables before it starts, has every request refused (`refusingProxy`, `scripts/test/keybinding.test.js`). Why the host
  does not read them was not looked for. So a spec hands the command an error of its own, and none sets a proxy in the host. Under vitest,
  Node v24.18.0 and axios 1.21.1, the same four variables made a search reject with the network error, its detail
  `connect ECONNREFUSED 127.0.0.1:<port>` [executed the same day].
- What the first run of the gate on Windows read otherwise than macOS and Linux [read: CI run 47090259084, `windows-latest`, Node 22, its log;
  not run on a Windows machine — the user has none, INFRA-185]. The runner's git checked the tree out with CRLF (`core.autocrlf`): every spec
  that reads a source or a doc line by line, or a line with its `\n`, was red, so `.gitattributes` has `* text=auto eol=lf` first
  (`manifest.test.ts` holds it). `path.join` writes `\`: `'/ws' + 'leetcode'` came back `\ws\leetcode`, so a spec writes a joined path it
  expects as the platform writes it (`native`, `problemFile.test.ts`), and the TypeScript compiler asks a host for `D:/a/…` with `/` where
  `resolve` wrote `\` (`node16.test.ts` serves both). Python's text mode ends a line with `\r\n`, in a report's file and on its output; the
  extension reads either (`/\r?\n/`, `src/runExamples.ts`), and a spec takes `\r\n` as `\n` on Windows alone. Node's report of a write to a
  closed pipe reads `Error: EPIPE: broken pipe, write`, not `Error: write EPIPE`. `realpath` with a regular file on the way answered `ENOENT`,
  not `ENOTDIR`; `stat` of a name of 300 characters `ENOENT`, not `ENAMETOOLONG`; and the create-only flag `wx` did not refuse a link whose
  target is missing, which `writeNewFile` refuses itself since (`src/problemFileDisk.ts`).
- `os.tmpdir()` on Windows reads `TEMP`, then `TMP`, then `%SystemRoot%\temp` — never `TMPDIR` [read in Node's own `lib/os.js`, v24.18.0;
  seen in CI run 47090259084, where the machine's own temporary folder came back] (INFRA-195). So the launcher's `TMPDIR` for the call
  (INFRA-20b) changes nothing there — where the library stages no file either, a zip it reads into memory (INFRA-38) —, and a spec that
  reads `tmpdir()` as the library's folder holds that on macOS and Linux alone: on Windows `vscodeDownload.test.ts` reads the folder the
  helper names in `TMPDIR` (`stagedIn`), and the spec of the premise skips itself there.
- What Windows reads differently in the extension suite [read from CI's first run there, run 47095637443, `windows-latest`, VS Code
  1.149.0: 13 of 333 red; not run on a Windows machine] (INFRA-211). VS Code writes a path's drive letter lower-case — `uri.fsPath`,
  `document.fileName`, a workspace folder, the suite's own `require.resolve` (`d:\…`) — where `path`, `os.tmpdir()` and `extensionPath`
  write it upper-case (`D:\…`), and keeps an 8.3 short name as given (`RUNNER~1`): a spec compares a path of its own with VS Code's
  through `asVSCodeWritesIt` (`src/test/suite/everyOS.ts`, `vscode.Uri.file(p).fsPath`) — a filter `fsPath === file` read `[]` there, and
  a "not shown" check by it is vacuous. A temporary folder whose files VS Code had open answered `EBUSY` to `rm` right after
  `closeAllEditors`: `removeFolder` retries it, up to 5.5 s, and rejects when it never could. An untitled document of one line with no
  line break takes the platform's CRLF, so a spec's expected text goes through `inLineEndingsOf(document, …)`. So do a notebook cell's text (CI run 47730674946, P2-469's spec) and an Output channel's: `appendLine('output line 1')` read back `'output line 1\r\n'` [read from CI run 47677916285,
  `windows-latest`, VS Code 1.149.0: P2-42's spec of the channel red there alone, 383 passing]. Python's text mode writes
  `\r\n`; Run Examples counts a line break as one character since INFRA-211. The runner names the solution as a Python string, with
  its backslashes doubled on Windows: a spec looks for `pythonLiteral` of the path, not the path.
- Where VS Code leaves the cursor after an edit of `TextEditor.edit` [executed 2026-12-03, macOS arm64, VS Code 1.149.0; a throwaway spec of
  the suite since removed; BACKLOG P2-90]: on the line it was on, moved by the lines put in above it — in `a\nb\nc\n`, the cursor at 1:1 and
  twelve lines put in above the first: 13:1 —; where the text goes in exactly at the cursor, after the text — the cursor at the document's
  start with the text above the first line: 12:0, the line after the text; at the start of a line with the text above that line: on that line,
  the first after the text; at the end of a last line with no line break, the text on a new line: 14:0, the new empty last line. A selection
  is not collapsed: selected from 2:0 back to 1:1 with the text below line 1, its anchor 14:0, after the text, and its active end 1:1,
  before it. Of several cursors each stays on its line, moved down. Of a replace above the cursor — comments of eight lines by twelve, the
  cursor at 10:8 —: 14:8. Setting `editor.selection` from the extension host does not scroll the view: a document of 400 lines scrolled to its
  end by `revealRange` (367 to 400) kept it with the cursor set to line 200, and kept it — 367 to 404 — after a fetch put the problem
  above the first line and the seam set the cursor to line 12 (BACKLOG P2-430). The setter on a closed editor throws nothing, and the getter
  reads what was set; on 1.148.0 a closed editor's selection reads as the document's start (the bullet on `TextEditor.edit` above). Not
  measured: the floor (1.74.0), a window with the desktop's focus, Linux, Windows.
- With Quick Open up, its key is not a toggle [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0, without the extension; a throwaway
  since removed, which left Quick Open up by the key alone more than once, in runs of its own]: `cmd+p` pressed into one left up 1.5 s ran
  `workbench.action.quickOpenNavigateNextInFilePicker, when: inFilesPicker && inQuickOpen` — a built-in extension's binding — and the picker
  stayed up; on one left up so, the probe's reach of the notebook typed into it and passed; on another, "Notifications: Clear All
  Notifications" ran from the Command Palette opened over it — F1, the title typed, Enter — and no quick input was open after. Escape closed
  one: 1.149.0 logged `workbench.action.closeQuickOpen, when: inQuickOpen`; 1.74.0 gave the probe no line of that key to read, as it does not
  for the palette's. The page showed Quick Open at its first read after the key, 8 to 14 ms after its press returned, in four presses; a
  Quick Open not shown within a wait was not brought about. So INFRA-143's Why — a retry's key toggles a late Quick Open closed — said more
  than VS Code does: a leftover cost no attempt — and the reach was called by itself there, not through reachAndPress, where `clear` runs the
  palette after a reach that did not get there: in the probe's flow that palette is what meets a leftover first. Since that item the notebook's
  reach presses an Escape after a wait that ran out and waits for the page to read closed (`reachNotebook`); one that comes up later than that
  read is left to the same palette. Not pressed with the extension; not measured on Linux or Windows, nor with a covered window.
- VS Code's log of the extension host names each extension as it activates, at the level VS Code starts with [executed 2026-12-03, macOS
  arm64, VS Code 1.149.0 and 1.74.0; a throwaway in the keybinding probe since removed, which listed a profile's logs and their lines of
  activation at each instance's close]: the file is `<profile>/logs/<session>/window1/exthost/exthost.log` on both, and a line is
  "2026-12-03 23:33:28.975 [info] ExtensionService#_doActivateExtension vscode.ipynb, startup: false, activationEvent:
  'onNotebookSerializer:jupyter-notebook'" — the machine's clock in its own zone, the level, and from the id on what the probe keeps —; an
  extension activated as another's dependency ends ", root cause: <id>". Under the extension host's folder the extensions keep logs of their
  own (`vscode.git/Git.log`, …), and the workbench's own is `window1/renderer.log`; a session's folder is named by the moment it began,
  `20261203T233309`, and the newest session's file is the one read, by its modification time — a window reloaded in the middle of a run would
  write a session of its own, and a miss across that reload would be read from the newer one alone; not come up, the probe reloading no window.
  What activated while the probe ran, in each of the four instances read: the eager ones within two seconds of the
  extension host's start; `vscode.ipynb` once, when the notebook was first opened (`onNotebookSerializer:jupyter-notebook`) — not again for
  the edit mode's state after it —; `vscode.typescript-language-features` when `probe.js` opened for the Problems view
  (`onLanguage:javascript`); on 1.149.0 alone `vscode.terminal-suggest` (`onTerminalShellIntegration:*`) at the terminal's step. [executed
  2026-12-04, macOS arm64, 1.74.0 and 1.149.0, a throwaway forcing one miss in the notebook's command mode] the line was in the file by the
  miss, which is read a second after the key at the soonest: both passes of each run named `vscode.ipynb` in that attempt. So since INFRA-142
  a key the probe pressed again says, for each attempt that missed, what that log names as activated in it (`activationsSince`, read by
  `reachAndPress` from the attempt's start once the miss is known); where the profile holds no log, or it cannot be read, the line says that
  and no verdict is touched. One natural line came in the session's runs — on 1.74.0, with the extension, in the suggest-widget state — and
  the part of it that names the activations was lost to the filter of that run (`cut -c1-600`): read a run's "got there at attempt" lines
  whole (BACKLOG INFRA-221). Not read: Windows — whether its lines end by a carriage return; the reading tolerates one —, Linux, a log at
  another level, and what a provider of the workbench's own does, which no extension's activation logs.
- A listener a unit spec puts on `process` for `unhandledRejection` silences vitest's own report of a rejection nothing handles, for as long
  as it is on [executed 2026-12-03, macOS arm64, Node v24.18.0, vitest 5.1.2; two throwaway specs since removed from
  `src/test/unit/pickProblem.test.ts`, the clock of the fake timers]: with no listener of the spec's, a promise rejected in a spec was no red
  spec — the spec passed, `1 passed` — and ended the run red: `Unhandled Errors`, `Vitest caught 1 unhandled error during the test run.`,
  `Unhandled Rejection` with the error, the line of its making and "The last test to run before this error was <the spec's title>", then
  `Errors  1 error`, and the exit code 1. With a listener of the spec's on — `process.listeners('unhandledRejection')` read 2 —, the listener
  had the rejection by the time `await vi.advanceTimersByTimeAsync(0)` resolved (0 right after `Promise.reject(…)`, 1 after), and the run named
  the rejection no listener of a spec's heard alone: [read, the worker's listener, `listenForErrors` of
  `node_modules/vitest/dist/chunks/init.dGO4K2C0.js`] `catchError` returns where `process.listeners(event).length > 1` — "if there is another
  listener, assume that it's handled by user code" —. The `Logger` of the main process has a listener of its own, which ends the process
  (`registerUnhandledRejection`) [read]. So a spec that hears rejections asserts what it heard and takes its listener off
  (`src/test/unit/pickProblem.test.ts`, BACKLOG P2-367) — in the spec's `finally` and in the `afterEach` of its describe, which alone runs
  where the spec never settles [read: a test's hooks run after its timeout; not run] —: left on, it keeps vitest from naming any rejection
  nothing handles after it. Not measured: whether a listener left on outlives its file, and `uncaughtException` — which the same function
  treats so [read: `catchError` serves both events]. Since INFRA-218 `src/test/unit/unitListeners.test.ts` reads every TypeScript file of the unit
  folder and is red unless each listener of the two events is taken off by name in the `finally` of a `try` and in an `afterEach` — a `finally` inside
  the hook's callback counts for the hook alone —, and red for one bound without a name. A `console.log` of a
  spec printed nothing in the run's output [executed, the first throwaway: two calls of it in a passing spec, under
  `npm test -- <file> -t <title>`, about eight lines of output and neither of them; the cause not read] — a fact comes out of a spec through a
  failing `expect`.
- Quick Open typed a file's absolute path lists that file at once, where typed its name it waits on VS Code's file search [executed
  2026-12-04, macOS arm64, VS Code 1.149.0 and 1.74.0, the keybinding probe with a throwaway since removed; BACKLOG INFRA-223]: by the path,
  `probe.md`, `probe.ipynb` and `probe.js` were each the focused row at the first or second read after the text, 6 to 104 ms on, the row
  `<name> <the folder's real path>, file results` — the folder named whole —, in a window the desktop did not show too. By the name, the search
  listed no row of `probe.md` in 30 s in every run of CI's `windows` job since INFRA-112 (run 47246964922, 1.149.0, the page focused and
  shown: the first row `probe.txt, recently opened`) and in one of four runs on macOS (INFRA-222). Whether VS Code asks its search for a path
  was not read, nor what Windows lists for one: the probe types the folder as `fs.realpathSync.native` names it — links followed, and an 8.3 short name written out on Windows, inferred
  and not read — where the window opened the folder as spelled (on macOS `/var` against `/private/var`, and the reaches passed so).
- A notebook cell's editor stays among `visibleTextEditors` with its notebook hidden [executed 2026-12-06, macOS arm64, VS Code 1.149.0 and 1.74.0;
  BACKLOG P2-434; a throwaway spec of the suite since removed]: a notebook of one code cell opened by `vscode.open` of its `.ipynb` on disk has
  its cell's editor the active one — of no `viewColumn`, its document of the scheme `vscode-notebook-cell`, the group's tab the notebook's —;
  with an untitled file shown over it in its group, that editor was still listed right after the show and for the 5 s polled after it, with
  no visible notebook editor and `activeTextEditor` the untitled file. So the seam, which asked first whether the editor the command read is
  visible, put the problem into the hidden cell, with the success message; afterwards the notebook's tab was inactive on 1.149.0 and the active
  one again on 1.74.0. The seam's report of a closed file for a cell's editor — no text tab, no diff holds its document — is reached only by an
  editor VS Code no longer lists, which no run showed; a unit row pins it as a KNOWN QUIRK (`src/test/unit/fetchAndInsert.test.ts`), and since
  BACKLOG P2-469 (a human's decision) the seam shows the notebook again first — `vscode.open` of its URI in its tab's group (`notebookShownAgain`),
  its tab the active one afterwards in the suite's spec. Not read: Linux, Windows, a notebook in another group or closed meanwhile.
- A line a spec of the suite prints with `console.log` stands in the run's log directly above that spec's title line [executed 2026-12-07,
  macOS arm64, VS Code 1.149.0 and 1.74.0; BACKLOG INFRA-202; the line `[P2-111] …` of `src/test/suite/runExamples.test.ts`, printed after
  the spec's probe of the interpreter and before its first run]: mocha's reporter prints a title when the test ends, so what the test prints
  comes first — between the title line of the spec before and its own; the same place in `npm run test:ext` and in the floor's run. A spec
  that would print after a point where it can skip prints nothing there (this one asks for its `python3` first). Not measured: CI, Linux,
  Windows; a line printed from a hook; whether the launcher's pipes can bring a line and the reporter's own in another order.
