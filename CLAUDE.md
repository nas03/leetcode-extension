# CLAUDE.md — LeetCode Problem Fetcher (VS Code extension)

<!-- Maintainer note: keep this file under 200 lines. Detail belongs in BACKLOG.md. -->

## What this is

A VS Code extension (`leetcode-problem-fetcher`, publisher `nas03`; its version is `package.json`'s). Command
`leetcode.fetchProblem` opens a QuickPick, searches LeetCode's public GraphQL API
(`POST https://leetcode.com/graphql/`, no auth), and inserts the problem description as a Python
docstring plus the python3 starter code into the active editor — or, by the setting `leetcode.language` (under `auto`: the
active file's language), in the comments of another language plus its starter (P1-1d). Runtime dependency: `axios` only, bundled into `out/extension.js` by esbuild (P2-1).

## Commands

| Command | What it does |
| --- | --- |
| `npm ci` | Install exactly from `package-lock.json` — the only tracked lockfile (`bun.lock` is untracked and ignored). It ends with npm's `allow-scripts` warning, and the warning is expected [executed 2026-11-30, npm 11.16.0, macOS arm64]: `npm warn allow-scripts 3 packages have install scripts not yet covered by allowScripts:`, `@vscode/vsce-sign@2.1.1 (postinstall: node ./src/postinstall.js)`, `esbuild@0.28.2 (postinstall: node install.js)` (since P2-1; [executed 2026-11-30] npm ran it: `node_modules/esbuild/bin/esbuild` is then the native binary — by a human's decision (P2-150): esbuild's postinstall runs, it puts the platform binary in place — dev-only, not in the VSIX —, under "no `allowScripts` entry; the script runs"), `fsevents@2.3.3 (install: (install scripts present))`, then a line to run `npm approve-scripts --allow-scripts-pending` "to review" — npm prints it and goes on; nothing waits for an answer. The three names are the three lockfile entries that carry `hasInstallScript`, npm's mark. A human's decision on it (INFRA-32): "leave both scripts off — neither is needed by `npm run package`; the `npm ci` row of CLAUDE.md says the warning is expected. No `allowScripts` entry." So **do not run `npm approve-scripts`**: `package.json` and `package-lock.json` name no `allowScripts`, and `src/test/unit/manifest.test.ts` fails the gate on an entry in either, and on a fourth package that carries the mark — that package makes this row stale; change it with the spec, and whether its script runs is a human's to decide, as `@vscode/vsce-sign`'s and esbuild's were (INFRA-37, P2-150). That the scripts are off is not what the tree does, and whether they run is decided (a human's decision, INFRA-37): they run — INFRA-32's decision reads "no `allowScripts` entry; the script runs", and esbuild's postinstall is covered by it (P2-150) —. In the one install that was looked at, npm 11.16.0 had run the postinstall of `@vscode/vsce-sign` — it copied the binary of `@vscode/vsce-sign-darwin-arm64` into `node_modules/@vscode/vsce-sign/bin/` [read: the script; its fallbacks are an `npm install` and a download] —, so the warning says "not vouched for", not "skipped"; `fsevents` declares no install script at all (its `package.json` names `clean`, `build`, `test` and `prepublishOnly`; only its lockfile entry says it has one). That neither is needed is [read], not a run without them: vsce 4.1.1 calls the signing module in its `package` command for `--signTool` alone. `npm run check`, `npm run test:ext` and `npm run package` passed after that install, the binary present. Not looked at: whether the npm of Node 22 in CI prints the warning too (there `fsevents`, `os: darwin`, is not installed), what another npm does with a script no entry covers, and where `npm approve-scripts` writes an answer. |
| `npm run compile` | `tsc -p ./` → `out/`, then `npm run bundle`: esbuild writes the bundle (axios inside, `vscode` external, `--target=node16` for the floor's Node) over tsc's `out/extension.js` — the file `main` names and the suite imports (P2-1). |
| `npm run compile:node16` | `tsc -p ./tsconfig.node16.json`, no emit: the extension's own sources — `src/` outside `src/test` — compiled against the types of Node 16, the Node of the floor's extension host (v16.14.2 in VS Code 1.74.0). `tsconfig.json` compiles against `@types/node` 22, the Node of the tooling, and esbuild's `--target=node16` lowers syntax, not APIs: a typed call that exists from Node 17 on so passes `npm run compile` and fails here, naming file and line [executed 2026-12-02, TypeScript 5.9.3, macOS: `import { parseArgs } from 'util'` — in Node from 16.17 and 18.3, so in neither the floor's v16.14.2 nor these types — put in `src/problemFileDisk.ts` left `npm run compile` green and ended `npm run check` at this step with `error TS2305: Module '"util"' has no exported member 'parseArgs'`; the sources as they stood compiled clean]. Typed alone, routes its types do not see pass both compiles [executed 2026-12-03, each through both compiles by a spec of `src/test/unit/node16.test.ts`]: a `require()`, also one made by `createRequire` or reached through `process.mainModule`; a `@ts-ignore` and a `@ts-nocheck`, and a `@ts-expect-error` on a line that has an error under the tooling's types too — on a clean line the main compile refuses the unused directive —; a module declared by a file (`declare module 'util' {…}`, a `.d.ts` or a `.ts`); the global scope augmented (`declare global {…}`); a file that is no module — `declare namespace NodeJS {…}` at the top level of a script merges with the types of Node —; a triple-slash reference — `types="node"` brings the tooling's types in, `path` a file from anywhere —; an import from outside `src/`. None is in the tree, and each has its guard (INFRA-154): ESLint the first two (`npm run lint`), and that spec the rest — the compile reads the extension's own sources and of the tree nothing else (a `.json` under `src/` that a source imports aside), and under `node_modules/@types`, at any depth, VS Code's alone at the top; each own source declares no module, augments no global scope, is a module and carries no triple-slash reference. A package's types that reference Node's bring the tooling's in, and are refused so. Left open on purpose: a cast to `any`; what the types of a package the sources import declare of the global scope (a package is a human's decision); a `.js` file under `src/`, which esbuild bundles and neither compile reads, `allowJs` being off [read, not run: the main compile refuses an import of one that has no `.d.ts` beside it]. The types are `@types/node` at 16 under the alias `node16-types` (package.json), installed outside `node_modules/@types`, which `tsconfig.json` loads whole; [executed 2026-12-02, in a program of the spec's] with both Node type sets in one program `skipLibCheck` reports nothing — 375 diagnostics with library checks on —, so a `types` option dropped from that file hollows the compile out silently: `src/test/unit/node16.test.ts` holds what the program reads (of `node_modules/@types`, the types of VS Code alone) and that a source of its own calling three such APIs is refused there and accepted by `tsconfig.json`. The editor's language service reads `tsconfig.json`, so it shows no such error: the gate does. Under a second; run by `npm run check` alone (INFRA-148). |
| `npm test` | Vitest unit tests (`src/test/unit/**/*.test.ts`). |
| `npm run lint` | ESLint 10 flat config. Exit 0. Since INFRA-154 a block more, on the extension's own sources alone — `src/` outside `src/test`; three specs import `createRequire` —, against what goes around the types of `npm run compile:node16`: `@typescript-eslint/no-require-imports` and `@typescript-eslint/ban-ts-comment`, on for every TypeScript file already through `tseslint.configs.recommended` [executed 2026-12-03: ESLint run from a unit spec on sources of its own] and written out for these files, `@ts-expect-error` refused there too; `no-restricted-imports` on `module` and `node:module` as a whole — a rule on the name `createRequire` alone lets a namespace import through — and `no-restricted-properties` on `process.mainModule`. Not refused, and held so by two rows: a `require` reached under another name (`const p = process; p.mainModule`, `await import('module')`), which with a cast to `any` — `no-explicit-any` warns of it — is the visible way around the types on purpose. `src/test/unit/node16.test.ts` runs the block on sources of its own: one row per route, three for the names a source can have besides `.ts`. |
| `npm run check` | compile + compile:node16 + lint + unit tests. **The gate.** |
| `npm run test:ext` | Extension tests in a downloaded VS Code via `@vscode/test-electron`. The download has a deadline of ten minutes, the floor run's too (`src/test/vscodeDownload.ts`): past it the run fails with a message, and the archive the library staged is removed where it stages one — a zip off Windows, on macOS; a `.tar.gz`, on Linux, is streamed into `tar` and a zip on Windows is read into memory, so neither stages a file, and the message says so (INFRA-38). Since INFRA-20b the library stages that archive in a temporary folder of the run's own — `TMPDIR` names it for the call's duration, `os.tmpdir()` reading the variable at each call [executed 2026-12-03, Node v24.18.0, macOS; not run on Linux's Node 22, where the unit spec runs in CI] —, which goes whole when the call is over, so that no run touches another's archive in the temporary folder the runs share, and the sweep by name of INFRA-18 is gone from the launcher; and the folders a run that is gone left — `download-<pid>-…` under the cache and under the temporary folder, behind a SIGKILL or a failed removal — are removed by the next run, by the pid in the name where no process has it [executed 2026-12-03, macOS arm64, the library's own download of 1.74.0 through the helper, by a throwaway spec since removed: the archive was seen growing to 123,893,025 bytes in `<the temporary folder>/download-<pid>-…/vscode-test-<ms>.zip`, and after the call, which answered in 18.7 s, the folder the runs share held no archive and no folder of a run]. A download goes into a folder of the run's own under `.vscode-test` and the install is moved into place by one rename once the library has it complete (INFRA-20a): the lanes share that folder, and the library removes the folder of an install at the start of every attempt and marks it complete when its own ends, so two runs that downloaded one build into it together each removed what the other wrote; the library is now asked first for the version it resolved — stopped by a reporter of the helper's at its first report, before it looks in the cache —, given the cache itself only where the cache holds that install complete, and given a folder of the run's own otherwise, removed with all it holds when the call did not finish — where the library is still writing into it then, that removal can fail, is named as `left …: remove it by hand` and the writing goes on until it ends [executed 2026-12-03, macOS, a stand-in for the library's `unzip`, a child the launcher's exit does not end, writing into the folder while `rmSync` removed it: `ENOTEMPTY`, `unzip` on to its end; the next run's sweep removes what is left, INFRA-20b] — [executed 2026-12-03, macOS arm64, the library's own download of 1.74.0 — 118 MB — by a throwaway spec, since the shared cache was not to be emptied: two calls started together against an empty cache under the temporary folder answered in 64 s with the same executable in the cache, the cache holding the one folder of the install — 1086 files, whose `bin/code --version` printed `1.74.0 / 5235c6bb…` — and none of a run; asked again, both were answered from the cache in 4 ms; `npm run test:ext` and the floor run on the shared cache as it was: `Found existing install`, no download]. Runs that start together on one build download it each — the second road of INFRA-20's Done when, a decision to ratify —; the keybinding probe downloads through the same helper since INFRA-20c, which it requires compiled, on the cache the two share. So it is when SIGINT, SIGTERM or SIGHUP comes during the download, after which the launcher exits 1, as an interrupt of a launch ends it (INFRA-21; [executed 2026-12-02, macOS] a download of 1.74.0 interrupted after 6 s: exit 130, the signal then sent again, no `vscode-test-*.zip` left — without the listener, the 23 MB it had staged stayed; since INFRA-161, a human's decision of 2026-12-04, status 1 for each of the three, held by `src/test/unit/vscodeDownload.test.ts` with `process.exit` stubbed — not run with a real download since). Its stdout or stderr failing — a pipe into `head` closed — is an interrupt too: the VS Code it started is ended, and it exits 1 — during the download too, whose handler takes it (INFRA-10; see Gotchas; [executed 2026-12-02, macOS, VS Code 1.149.0] VS Code took the signal in at once to 1.3 s in four states — a stall was not seen, INFRA-146; nor with `files.hotExit` `off` in the second launch's own profile and a file of its folder typed dirty — and an untitled document typed into, which the API still reads clean (Gotchas) —: VS Code closed in 1.1 to 1.6 s on the signal, on the suite's end and on `workbench.action.quit` alike, that no prompt was shown being read from its exit and not seen [executed 2026-12-02, macOS, VS Code 1.149.0, seven runs, one's time lost; 1.74.0, the signal alone, one run: 1.0 s], so no second emit was built then, INFRA-151). Since INFRA-159 one is: `interruptRun` emits SIGINT again 5 s after its interrupt where the launcher still runs — a main process that does not take the signal held the launcher for ever [executed 2026-12-03, macOS arm64, VS Code 1.149.0, the integrator's run: the main process stopped and the launcher's output closed, the launcher ran 90 s on, VS Code's eight processes with it] —, which is a second Ctrl+C, the library's forceful close. [executed 2026-12-03, macOS arm64, VS Code 1.149.0, a throwaway since removed: the compiled module around the library's own `runTests`, the real VS Code started through a wrapper that named its main process, then stopped] In the first launch, stopped 3 s after the suite's first line and SIGTERM sent to the launcher: `Closing VS Code gracefully. Press Ctrl+C to force close.`, this module's line on stderr 5.0 s on, `Closing VS Code forcefully.`, `Exit code: SIGKILL`, the launcher status 1 at 5.16 s, the main process gone, twice. In the second launch, its main process stopped 600 ms after it started: the same lines, status 1 at 5.08 s, that launch's folder and its profile gone and the first launch's profile kept, as every run keeps it. Stopped at its birth instead, the main process died of the first SIGINT alone — `Exit code: SIGINT`, status 1 in 4 ms —: no handler was installed yet. Left by the forceful close, VS Code's own: `vscode-git-*.sock` in the temporary folder, five after two killed instances. Not counted: the helpers of a killed VS Code, `ps` being none of the loop's — the library's script kills each child first, as its text is read. Not SIGINT alone since INFRA-152: a SIGTERM or SIGHUP while a launch runs is an interrupt too (`interruptWhenSignalled`, around each of the launcher's two `runTests`) — the SIGINT the library answers is emitted, so its VS Code is closed, gracefully and on a second one forcefully, and the launcher exits 1 — [executed 2026-12-03, macOS arm64, VS Code 1.149.0; a throwaway under vitest sending each signal to the launcher once the second launch's suite had printed its line: 1.3 s to status 1, `Closing VS Code gracefully`, VS Code's `Exit code: 0`, that launch's folder and profile gone, one helper process of its VS Code gone within 3.5 s] — each sent to the launcher alone, its output intact. A terminal's closing sends SIGHUP as it takes the output away, and the library's graceful close prints a line: the failed write is INFRA-10's interrupt, a second SIGINT, so at once the forceful close [read, not run] — VS Code killed, not asked; the launch then rejects and the folder, the profile and the status go the same way. Before it, [executed, the same driver] SIGTERM there ended the launcher in 0.1 s with the signal, its folder and its profile stayed, and its VS Code — 9 processes — went on with no one reading it and was gone 4.5 s later. Between the launches the signals are Node's default still: nothing is to remove there. Not run: other platforms, a second SIGTERM or SIGHUP (that the forceful close follows is the library's, read). The floor was run since INFRA-159, with the second signal built: 343 passing, 3 pending, then 1 passing, exit 0. Once the suite passed, the launcher starts the same VS Code a second time, with a temporary folder open and a fresh profile of its own (both removed after — on the launcher's exit too: the test library ends the launcher itself, past the launch's `finally`, once it has handled an interrupt and VS Code has closed with 0, and `removedOnExit` (`src/test/brokenOutput.ts`) removes them there; INFRA-146), for the one spec that needs a folder, `src/test/suite/workspaceFolder.test.ts` (P2-36); the floor run does the same. |
| `npm run test:ext:floor` | The same extension tests on the oldest VS Code `package.json` declares (`engines.vscode`, read from it at run time; 1.74.0 today): `node ./out/test/runTest.js --floor`. Outside `npm run check` — a second download (118 MB for 1.74.0) into `.vscode-test/` — and in CI, in a job of its own on Node 22 (INFRA-9a, INFRA-9b). Its result so far: it passed on macOS arm64 [executed 2026-11-30], and in CI on `ubuntu-latest` (Node 22): run 46397000907, on `autonomy` @ e165ef6 (2026-11-30), printed `Extension tests on VS Code 1.74.0 (v16.14.2).` and `163 passing` (INFRA-9b) — the suite's count on that day, which grows with the suite (INFRA-9a). |
| `npx vsce ls` | Files that would ship in the VSIX: the five root files and `out/extension.js` (P2-1). `package.json`'s `"vsce": { "dependencies": false }` keeps vsce's package command from adding `node_modules`; `vsce ls` does not read it, and `node_modules/**` in `.vscodeignore` keeps its listing the same. |
| `npm run package` | Build a `.vsix` locally (allowed); `-- --out "$TMPDIR/x.vsix"` leaves none in the worktree, which nothing allowlisted cleans. `npm run publish` is **human-only**. |
| `node scripts/test/hook.test.js` | Table test for the push/publish guard hook. |
| `node scripts/test/keybinding.test.js` | With `--floor` it runs on the oldest VS Code `engines.vscode` admits, the launcher's `vscodeVersion` read from `out/test/vscodeVersion.js` (compile first), and fails before any check on another version (INFRA-23); without it on the newest. Starts the downloaded VS Code twice (real windows, about a minute [executed 2026-12-01, macOS arm64: 44 s on 1.148.0, 45 s on 1.74.0, since INFRA-50's four more chords; about 54 s on 1.148.0 and 54 s to 55 s on 1.74.0 since INFRA-51's three more places; 62 s on 1.148.0 with the manifest's one first key since INFRA-110, in a session where the run with its `down` dropped took 61 s — the key is not the difference —; 82 s and 84 s with two first keys, a manifest for those runs alone; [executed 2026-12-03, macOS arm64, since INFRA-20c — the download through the launcher's helper, on the shared cache as it was, holding both builds and no folder of a run —: 1 min 29 s on 1.149.0 and 1 min 34 s on 1.74.0 with `--floor`, each `all checks passed; 2 chord(s) not pressed to the end`]) and reads from VS Code's own keybinding log what a focused editor, the Explorer, a panel and a terminal do with each chord in `package.json` — with VS Code's own keybindings and with the extension. It exits 1 when a check fails, controls included — e.g. when VS Code binds a chord's first key itself, when a chord it judges does not run its command, or when, with the extension, `cmd+d` / `ctrl+d` is no longer Add Selection To Next Find Match. Without the extension the first key is also pressed where VS Code's default bindings are at their narrowest — with the suggest widget and the find widget open, in snippet mode, in a Python file, in a notebook in command mode — its list of cells focused, a cell focused and its editor not (`CONTEXTS` in the script; the notebook opened by Quick Open, INFRA-26 — typed its absolute path since INFRA-223, as `probe.md` and `probe.js` are (`quickOpenText`: by the name, VS Code's file search listed no row of `probe.md` in 30 s in CI's `windows` job, run 47246964922) —; the page says command mode since INFRA-68b, where it said the focus was in the notebook, which edit mode, a cell's editor focused, satisfies too, and Escape is read there: `list.clear` under `listFocus`, as in the Explorer) —, and in a notebook in edit mode, the editor of a cell focused (since INFRA-126: reached from command mode by Enter, a key of VS Code's own, which runs `notebook.cell.edit` — `when: notebookCellListFocused && notebookEditable && !inputFocus` on 1.74.0, `notebookCellListFocused && !editorHoverFocused && !inputFocus && !notebookOutputInputFocused` on 1.149.0 —; the page sees the editor of a cell — the focus on a native edit context in 1.149.0 and on a hidden textarea in 1.74.0, inside `.cell-editor-container .monaco-editor` — and Escape runs `notebook.cell.quitEdit` under `notebookEditorFocused`, its command held too (`leftTo`); where Quick Open opened the notebook with a cell's editor focused — once on 1.149.0, reopened after it was closed in edit mode —, `FOCUS_NOTEBOOK` gives the list the focus first, as for command mode) — and must be bound to nothing there; a state the probe does not get to fails the check; with the extension each first key must start its chord in those six states (INFRA-27: the Escape read for the state is the one after another that ends the chord) where a chord on it applies — since INFRA-122 by its `when` clause as the probe reads it, by one key (`applyingIn`, through `outsideEditors`): in the two states that have the focus in no editor, the find widget's input and the notebook's list of cells (`noEditor`), a chord that holds `editorTextFocus` does not apply, so a first key that only such chords have is not pressed there and a line of the run says so for it (`leftOut`), where every other first key — the manifest's one, by its six chords of `!terminalFocus` — is pressed in each state and starts a chord there as before [executed 2026-12-02, macOS, a throwaway chord on `alt+cmd+u` with `when: editorTextFocus`: before, 2 FAIL on 1.149.0, `alt+cmd+u is bound to nothing` with the find widget open and with the notebook in command mode; after, both PASS on 1.149.0 and 1.74.0, the key not pressed in either]. Edit mode [executed 2026-12-03, macOS, 1.149.0 and 1.74.0, both passes, with and without a throwaway second first key on 1.149.0: alt+cmd+j is bound to nothing there and with the extension starts a chord there; in five of eleven runs a toast was up in the pass without the extension — the one that recommends the Python extension, up from the state of the Python file — and the Escape read for the state ran `notifications.hideToasts`: the key passed at the second attempt four times and at the third once (INFRA-111); since INFRA-127 the toasts are closed before the key]. Each distinct first key is pressed in a state reached for it alone and — where the state has an undo, as "a Python file open" has — the state is undone after the key (`reachAndPress`, INFRA-110): reached once per key and undone once per state, a second first key was pressed in the probe's own file. In the Explorer `down` is pressed after "File: Focus on Files Explorer" (it opens no file): the key's Escape clears the list, and the command alone gives no row the focus again, so a second key's Escape was bound to nothing. The manifest's one first key shows neither — only a run with two does, and that passed in every state on both versions; a unit spec holds the order and that both passes go through the helper, and — since INFRA-123, each of the three loops in its slice of the script's text — what its judge reads of a key: with the extension `startedIn` (INFRA-68a's spec for VIEWS, INFRA-122's for CONTEXTS), without it `seenIn` and the log's having the key bound to no command and no chord. Since INFRA-51 also with the file tree of the Explorer and with the Output panel focused (`VIEWS`), where six chords apply as well (`when: !terminalFocus`), and bound to nothing there as above — the instance without the extension opens the folder of the probe's files, since with none the Explorer has no file tree. Since INFRA-68a the same two places are pressed with the extension too, after the chords and before the terminal: the first key of each chord whose `when` clause asks for no editor's focus (`outsideEditors`: the six that hold `!terminalFocus`; of the three that hold `editorTextFocus` nothing is pressed there, and whether such a chord starts none outside an editor is not held) is pressed in each place through `reachAndPress` and must start a chord there — `startedIn`: the log and the status bar see it, the page sees the focus there, and in the Explorer the Escape after the one that ends the chord runs `list.clear` —, and no second key is pressed there [executed 2026-12-02, macOS, 1.148.0 and 1.74.0: both PASS; with a throwaway chord on a second first key, one that holds `editorTextFocus` is not pressed there and one that holds `!terminalFocus` is and starts in both]. Since INFRA-68b `VIEWS` has a third place, the Command Palette open on its input: reached by F1 — one that does not open within 5 s is an error naming the wait —, pressed in both passes, and seen by the page alone, for on 1.74.0 Escape closes the palette and leaves the keybinding log no line, where 1.148.0 ran `workbench.action.closeQuickOpen` under `inQuickOpen` [executed 2026-12-02, macOS, both versions: bound to nothing without the extension, a chord started with it]. Since INFRA-125 `VIEWS` has a fourth place, the Problems view with a problem listed and its row focused (`reachProblems`): `launch` writes `probe.js`, one line that is no JavaScript; "Problems: Focus on Problems View" opens the view first — with no problem listed, that leaves the focus outside the list: on the view's message on 1.74.0, on the workbench's own container on 1.149.0 —, Quick Open opens the file by its path, the view's row of its problem is waited for (30 s at most: the problem is the TypeScript server's), the list takes the focus from the page and `down` gives the file's row it; pressed in both passes and left as it was — the file closed by "View: Revert and Close Editor", which takes its problem from the view, and probe.txt the active tab again, or an error says so —; the page says the list has the focus with a row focused, and Escape runs `list.clear`, as in the Explorer [executed 2026-12-03, macOS, 1.149.0 and 1.74.0, both passes: all checks passed; the problem listed about half a second after the file opened]. Each wait of the reach that runs out is an error naming it. With the extension the tab before the reach is the one the chords' undo brought back, said there and not held — probe.txt in every run so far —; were it another, the undo ends the run by an error that names the tab. The palette is not used right after Quick Open there: [executed 2026-12-03, macOS, 1.74.0, a throwaway with the command after Quick Open] the palette read ">" in its input 5 s on and its first row was another command's — whether Quick Open's widget, still up, answered its wait for a quick input, and where the title went, was not read. A check of its own fails a run in which no chord applies outside an editor, which would press nothing there and pass on that alone. Run on Linux in CI in both passes in run 47051737807 — `ctrl+alt+j` bound to nothing in the view without the extension, a chord started with it (INFRA-121's record) —, and on Windows in run 47255356477, where every check of the probe passed (INFRA-223's record). A terminal is where no chord starts: without the extension the first key is pressed there once and what VS Code did with it is reported, not held to nothing — a binding VS Code had for it there would not be shadowed —; with the extension it is pressed there last and must start no chord. The page alone says the terminal had the focus, for from a terminal Escape leaves no line the probe reads; the terminal's own element of keys is waited for, 30 s at most — a terminal that does not open is an error naming the wait, not a check failed for a state not got to. What VS Code resolves the key to is all that is read there: whether the shell gets it is not measured. In a terminal alone (INFRA-130) a key with no "Received keydown" line is read from the soft dispatch the terminal asks of VS Code's keybinding service — on Linux in CI ctrl+alt+j was logged so and no other way, `| Resolving ctrl+alt+[KeyJ]`, `\ No keybinding entries.` (run 46779746558), and the run ended in `resolve`'s error —, its line naming the key by its scan code (`dispatchedKey`, `softDispatchOf`), and its detail says so; a key no line names there is reported as not dispatched by that service, the terminal's own, and the run goes on; anywhere else either stays `resolve`'s error (`unresolvedKey`), which for a key resolved in a soft dispatch alone says so. A key from the desktop in a terminal is read the same way (`strayKeys` with `soft`, INFRA-132): a soft dispatch no "Received keydown" line follows, of a key named by its scan code that the probe did not press, makes a failed check `DISTURBED` — on a fake log alone; and a chord-mode line (`alt+meta+[KeyJ],meta+[KeyL]` on 1.148.0, `meta+[KeyL] chorded from alt+meta+[KeyJ]` on 1.74.0) names the key it resolves. Read in CI on Linux since: run 46783402820 (INFRA-131's record) — "is bound to nothing, as the soft dispatch the terminal asks of VS Code's keybinding service resolved it", without and with the extension — and run 47051737807 (INFRA-121's record), the key read from that dispatch, starting no chord with the extension. Measured on macOS with 1.74.0 and 1.148.0: `alt+cmd+j` is bound to nothing in all three and starts no chord in a terminal (INFRA-51). In CI, `ctrl+alt+j` (INFRA-63; README's "Keyboard Shortcut" says the same): on Windows, on 1.148.0, every check of the probe passed — 104 of 104, 76 without the extension and 28 with it, the run read by a human (INFRA-114's record: run 46778249713) —, and on 1.149.0 every check passed there too — 137 PASS, 2 SKIP, no FAIL or DISTURBED, the count of the Linux run below, so the notebook's edit mode, the Command Palette and the Problems view among them, a state not got to being no pass (INFRA-223's record: run 47255356477; again in run 47691351309, P2-471's Notes) —; on Linux, on 1.149.0, every check passed as well (INFRA-121's record: run 47051737807, `ubuntu-latest`, read by the integrator — 137 PASS, 2 SKIP, no FAIL or DISTURBED, on Node 22 and on Node 24 alike; 103 without the extension and 34 with it, and the 103 are three controls, nine in a plain editor, nine for each of the six states of `CONTEXTS` and the four places of `VIEWS` — where the record says "the five states" —, and one in a terminal): without the extension it is bound to nothing in an editor, in the six states, in the Explorer, the Output panel, the Command Palette and the Problems view, and in a terminal; with the extension `ctrl+d` is still Add Selection To Next Find Match, the first key starts a chord in the six states — a notebook's edit mode among them — and in the Explorer, the Output panel, the Command Palette and the Problems view, each of the nine chords starts, seven run their commands as the probe sees them — `fetchProblem` and `newProblemFile` by their QuickPick, `fetchDailyProblem`, `openProblemInBrowser`, `copyProblemLink`, `showHints` and `refreshProblemList` by their messages —, and no chord starts in a terminal. Before it, on 1.148.0, without the extension, it is bound to nothing in a plain editor, in the five states of `CONTEXTS`, in the Explorer and in the Output panel (INFRA-130's record: run 46779746558, which ended in an error at the terminal, before the pass with the extension), and with the extension — two runs taken before the notebook, the Explorer and the panel were pressed (INFRA-9b's record: run 46393184545, with one chord, its control `alt+l` failing, and run 46397000907, with seven) — it left `ctrl+d` to Add Selection To Next Find Match in both, and in the second started each of the seven chords of the day — six in an editor, the daily one with no editor focused, as its state in `SHOWN` had it —, three of which ran their commands; in run 46783402820 (INFRA-131's record) every check passed — 104 PASS lines —, and the pass with the extension ran whole. For an open widget the probe knows the state from VS Code's log — after the key, Escape is bound to the command that leaves it — not from the page, which a covered window does not render; which file is active and where the focus is, it reads from the page's attributes. It needs Node 22 or later (a global `WebSocket`), refuses a missing `out/extension.js`, fails after 30 s when a window stops answering instead of hanging and after ten minutes when VS Code's download has not finished — the launcher's download since INFRA-20c: the probe requires `src/test/vscodeDownload.ts` compiled, `out/test/vscodeDownload.js` beside the vscodeVersion it reads (refused, naming the file, where it is not), hands it `.vscode-test` — the cache the two share —, the temporary folder, the deadline and the signals where given, and an `end` that ends nothing, and names no time of its own: `downloadDeadlineMs` is the one deadline and the helper's message the one message, saying what is removed (INFRA-38). The probe's copy of the helper and its sweep by name are gone, so the probe's download goes into a folder of the run's own under the cache and is moved into place by one rename (INFRA-20a), stages its archive in a temporary folder of the run's own, and the folders of the runs that are gone are removed first (INFRA-20b) [executed 2026-12-03, macOS arm64, the library's own download of 1.74.0 through the probe's `downloadVSCode`, by a throwaway spec since removed, on a cache of its own: asked twice — the cache with a reporter of the helper's, then `<cache>/download-<pid>-…` —, the archive seen 2.1 s in at `<tmp>/download-<pid>-…/vscode-test-<ms>.zip` and grown to 123,893,025 bytes, the call answering in 15.4 s with the executable under the cache, which held the folder of the install alone, with the library's mark, and `tmp` empty]. On Ctrl+C (SIGINT, SIGTERM, SIGHUP) it ends its instances and removes their profiles, and the archive a download in progress staged (INFRA-21) — removed by the helper's own listener before the script ends, the handler's exit being owed to a promise, whichever listener the signal reaches first: [executed 2026-12-03, macOS, a spec of `keybindingProbe.test.ts` that sends SIGINT to the script as its download has staged an archive in the folder of the run's own] it ended with 130 and the folder was gone; with the helper's own `end` the Node ended by the signal alone; a failed write to its own stdout or stderr — a run piped into `head`, whose reader leaves while the first instance runs its first checks — is taken as Ctrl+C is, through the same `endRun`: nothing more is started, the instances are closed and their profiles removed, and the script ends with 130; what the download staged is not removed then, no signal coming: the temporary folder of the run's own stays until a next run removes it by the pid in its name (INFRA-157). (INFRA-150; before, the error had no listener, the script died of it and the profile stayed. [executed 2026-12-02, macOS arm64, VS Code 1.149.0, Node v24.22.3] `node scripts/test/keybinding.test.js 2>&1 | head -3`: `head` left at 5.6 s, the script ended 2.6 s later, and the temporary folder held no new `vsc-kb-*` after either of two runs — that no process stayed was not read, `ps` being denied to the loop; a profile goes only once its instance has exited); before its first check it switches on VS Code's keybinding log from the Command Palette — Enter only once the palette's first row is that command — and proves the log with a key: a start where no key is logged is reported as `AGAIN` and tried again, three attempts in all, and one that never gets there ends the run as not ready, with no check read; for a key it reads that key's own lines of the log, not those of a keystroke from the desktop logged after it; with the extension a chord counts as run only when the probe sees what its command shows (`SHOWN` in the script) — a QuickPick, for the two list commands; the message of the daily command, of the two link commands and of Show Hints, in a window with no editor and no code editor focused, where each reports before it asks LeetCode, opens a browser or writes the clipboard: brought about with `View: Close All Editors`, undone after the chord, and the last key is pressed only once the probe sees that state and no message of the command's up already — what VS Code announced to assistive technology is emptied first, for it stays until another message replaces it and the two link commands show the same text (INFRA-50), and every toast is closed with "Notifications: Clear All Notifications" before the state is reached, as 1.74.0 keeps an info toast up to 15 s (INFRA-140) — a state not seen names what was missing, and a command not seen says when the window lacked the desktop's focus; since INFRA-127 the same command closes every toast before the key in each list state too — the notebook's command mode and edit mode, the Explorer's file tree and the Problems view —, after the state's reach and at every attempt (`clear` of a state of `CONTEXTS` or `VIEWS`, run by `reachAndPress`; a spec holds the order and the four states): with a toast up, Escape ran `notifications.hideToasts` — read with the Explorer's tree focused on 1.148.0 (INFRA-51's mutant) and with the editor of a cell focused on both versions (INFRA-126) — where those checks read `list.clear` or `notebook.cell.quitEdit`, and the state was "not got to" until an attempt's Escape had hidden it; in the notebook's command mode and in the Problems view the command was not read, the binding being the Explorer's. [read 2026-12-03, macOS, the palette of 1.149.0 and 1.74.0 for "Notification"] Neither lists "Hide Notification Toasts", so the palette's command that closes every toast is "Clear All". [executed 2026-12-03, macOS, 1.149.0 and 1.74.0, with and without the extension, the page read around the step in one run of each] Without the extension the toast that recommends the Python extension was up after the reach of each notebook state — in edit mode again —, and with it the page held none before the step; after the command it held none in either pass, the focus was back on the list with its row focused or on the editor of the cell, and no check line that can say it told of a later attempt; the message of `LeetCode: Refresh Problem List` that LeetCode cannot be reached, in the instance the probe starts with `HTTP_PROXY`, `http_proxy`, `HTTPS_PROXY` and `https_proxy` naming a port of 127.0.0.1 that nothing listens on — no command in it can ask LeetCode —, the message naming that port and the probe reading it (INFRA-50; that the bundled axios honours the variable is pinned by the unit spec). A chord for any other command — Run Examples and Debug Examples today — gets no further than its first key — its last key runs a command that may open a browser, write the clipboard or start a program — and is reported as `SKIP`, never `PASS`; a key of a chord that starts no chord ends it there — the keys after it, which alone would run what VS Code binds them to, are not pressed, and the check names that key (`pressChord`, INFRA-24); a run that judges no chord fails. A check that fails while a key the probe did not press came in among the keys it read — a keystroke from the desktop, which ends a chord — prints `DISTURBED` instead of `FAIL`, names that key, and the run exits 1 asking to be run again (INFRA-30) — each key of a chord read from where the key before it stopped (`end`, INFRA-113a); a real keystroke from another app is not measured yet (INFRA-113b, needs a person at an unlocked desktop); with the extension the probe waits, 30 s at most, until a chord's first key starts a chord before its first check (INFRA-29), and without it, 30 s at most too, until `cmd+k` / `ctrl+k` in a markdown file it opens by Quick Open — by its path — and closes after (`probe.md`) starts the chord of a binding the log names as a built-in extension's (`builtInsRegistered`, INFRA-112; at the first press on both versions, macOS) — the 3 s it slept before are gone. Not part of `npm run check`; CI runs it after the extension tests, the only run it gets on Linux; `src/test/unit/keybindingProbe.test.ts` tries its deadlines, its download's included — since INFRA-20c through the launcher's helper as the probe requires it, compiled: what the probe hands it and what it asks the library, the rules of INFRA-20a and INFRA-20b coming out through the probe's call on a stand-in for the library, and a signal sent to the script itself as its download staged —, its refusals, its start, the palette's row and its reading of the log without a VS Code, holds `SHOWN` to commands the manifest contributes — every chord pressed to the end but those of two, each named —, each message to its command, `CONTEXTS` to its six states — and edit mode's reach in its order, its proof, the page's reading, Escape's command and key, and its undo (INFRA-126) —, `reachAndPress` to its order of reach, key and undo (INFRA-110) and to pressing a key again in its state reached anew, three attempts at most, when the probe did not get there — the last attempt judged, the detail naming each miss (INFRA-111: on 1.74.0 a completion provider registered late re-runs the suggest list) — and since INFRA-142 the detail says too, for each attempt that missed, what VS Code's log of the extension host names as activated in it, read from the attempt's start once the miss is known and before the state is reached anew (`activationsSince`): the file is `<profile>/logs/<session>/window1/exthost/exthost.log` on 1.74.0 and on 1.149.0, and it holds a line per activation at the level VS Code starts with; where the profile holds no such log, or it cannot be read, the detail says that and throws nothing (GOTCHAS.md); a spec holds the reading of the log, its lookup, the wording, the order and the wiring —; since INFRA-143 the notebook's reach, where Quick Open has not opened within its wait, presses an Escape after the key and waits for the page to read it closed, `wait` ms at most, before it gives the state up — so that a Quick Open it opened late is not left up for the next attempt, whose key, with one up, VS Code binds to `quickOpenNavigateNextInFilePicker`, not to a toggle (GOTCHAS.md) — and to judging each key once it was read and its state left, so a later key's read that throws loses no check line of the keys before it (INFRA-76), and `VIEWS` and `TERMINAL` to their places — the commands run, or the key that opens the palette; the elements given the key; the terminal's wait and its error, and the palette's —, the Problems view's file, its reach in its order, the error of each of its waits and its undo —, a state not got to being no pass; and since INFRA-150 a failed write of the probe's output: the script started from a repository where its stand-in for the library writes one line into a pipe nobody reads ends with 130 from either stream though what it waits for never answers, `endRun` closes each instance that runs before it exits and refuses a launch asked for after, and `endWhenOutputFails` ends the run on the first failed write alone. |
| `.github/workflows/ci.yml` | CI on every push, pull request and manual dispatch: Node 22 + 24 on `ubuntu-latest` — `npm ci`, `npm run check`, `xvfb-run -a npm run test:ext`, then `xvfb-run -a node scripts/test/keybinding.test.js` (the keybinding probe, which reuses the VS Code build in `.vscode-test/`; its control key for "unbound" is `alt+l` on macOS, `ctrl+shift+alt+x` on Linux (bound to nothing in CI on `ubuntu-latest`, INFRA-9b) and `alt+y` on Windows — no key with Ctrl+Alt, which is AltGr on several keyboard layouts there; chosen from the defaults (INFRA-52), bound to nothing in CI on `windows-latest` as well (INFRA-114's record)); a job of its own, `floor`, on Node 22 runs `npm ci`, `npm run compile` and `xvfb-run -a npm run test:ext:floor` (the same suite on the oldest VS Code the manifest declares; no failed step of the matrix jobs skips it; its Linux result: green in CI run 46397000907 (`autonomy` @ e165ef6, 2026-11-30), `163 passing` on VS Code 1.74.0 — the suite's count on that day —, INFRA-9b); a job of its own, `windows`, on Node 22 and `windows-latest` runs `npm ci`, `npm run check`, `npm run test:ext` and `node scripts/test/keybinding.test.js` — the gate, the extension tests and the probe, with no virtual display (the probe's step: a human's decision of 2026-12-01, INFRA-61; the two before it: a human's decision of 2026-12-01, INFRA-64 — until then neither had run on Windows, and what they do there is a human's to read from the job's first result, after a push); the probe's first result there was read by a human, into INFRA-114's record — 104 PASS, `all checks passed; 2 chord(s) not pressed to the end`, on VS Code 1.148.0 (run 46778249713); INFRA-61's own record has none of its lines; in each of the three jobs, right after `npm ci`, the step `python3 -m pip install --user sortedcontainers`, then a line naming what that `python3` imports — the package for the two specs of P2-111 that ask a real `python3` whether it can import it: with the package the suite's spec of Run Examples takes the half that imports it, with none the half that says what to install, and the suite's log names the half it took on a line of its own since INFRA-202, and the unit spec of the runner's prelude runs its stand-ins on either machine; the interpreter is the one the two specs name, held by a spec that reads them as text (P2-200, a human's decision of 2026-12-02; what the three runners make of the step is a human's to read from its first run) — each job's step against what they name on that job's runner's system since INFRA-201, a name in quotes or one by `process.platform`, so one step while they name one interpreter and a step by system once they name one by system; each caches `.vscode-test/` by the VS Code build it holds (INFRA-12c): after its compile each job runs INFRA-12b's step — `node out/test/ciVersions.js`, with `floor` in the floor job (INFRA-124) —, restores the build with `actions/cache/restore` under the key `vscode-test-<OS>-<version>` and by that key alone, with no `restore-keys`, before its tests, and saves it with `actions/cache/save` under the same key after its last step to need the build — whatever the tests said (`if: always() && !cancelled()`), not for a build it restored (`cache-hit`) and only where the step before, in bash, found `is-complete` in the build's folder, `.vscode-test/vscode-*-<version>/is-complete`, the file @vscode/test-electron writes once a build is whole, so that a download that failed or was cut off is never cached; none of that has run on GitHub, its first run being a human's to read; a job gives up after 30 minutes, and a newer push to the same ref cancels the run in progress. Only a human can push or read a run; `src/test/unit/ciWorkflow.test.ts` checks the file locally, and every workflow file for a job timeout, for the npm scripts it calls and, since INFRA-65, for `actions/checkout` as the first step of each job that runs steps (without it `npm ci` finds no lockfile there, and until INFRA-65 no spec turned red; a job that only calls a reusable workflow is asked none of the three, and one with no step at all is named); since INFRA-66 the jobs `ci`, `floor` and `windows` of `ci.yml` are asked for in a spec of their own — a job renamed or removed is red by name, and each spec that reads it is skipped with that as its reason, never passed (until then the file did not load, `Tests no tests`, one `TypeError` in place of every verdict); since INFRA-64 one of them reads the Windows job's commands in order and alone — five since INFRA-12c, six since P2-200, `node out/test/ciVersions.js` among them; no `xvfb-run`; the check of the build's script left out — and that the steps of its gate and of its tests can fail the job; since INFRA-12c three more read each job's cache of the build — the step that names it after the compile and able to fail the job, the key that names it, the restore before the tests and the save after the last step to need it by the key alone, the save's condition whole, and the check's condition, shell, version and folder; since INFRA-12e that spec holds the three jobs to one script and refuses the check a folder of its own to run from too, and two more read it: one runs the `ci` job's script by bash as the step runs it — the runner's options as remembered, offline; in a folder of the spec's own, with `GITHUB_OUTPUT` naming a file and `BUILD` the version — and asks `complete=true` of a complete build and of a build of another platform, `complete=false` of one cut off, one of another version alone and of no folder of builds at all, the spec pending where there is no bash [executed 2026-12-03, macOS alone: not by the bash of Git for Windows, nor the ubuntu runner's — INFRA-172]; the other reads the marker's name, the cache folder's and the build folder's from the library's own `out/download.js`, which the step does not import. Since INFRA-129 every workflow file is read for no `run` step that would run by a `shell` other than the keyword `bash` or from a `working-directory` — said on the step or in the `run` defaults of its job or of its workflow, the nearest alone counting (`anotherShellOrFolder`, two tables in a describe of its own; `env:` and `timeout-minutes` are not refused, the item's decision): a shell of a step's own ends the step as it ends, so a failed command passes where another follows it; the three checks of the build name `bash`. What the runner does with a `shell` is its documentation, as remembered — nothing of it ran. A second spec of the same item fails on a YAML merge key (`<<:`) anywhere in a workflow file (`mergeKeysIn`, a describe of its own): the parser here leaves it a key named `<<`, where an alias alone is resolved, so what it merges would be read by no spec. |

## Layout

```
src/extension.ts        activate(): one crawler for every command; keepExamples() reads `leetcode.keepExamples`, showHeader() `leetcode.showHeader`, makeRunnable() `leetcode.makeRunnable` (P1-5c); cacheTtlMinutes() `leetcode.cacheTtlMinutes` (P1-8a); globalState(): the activation's `globalState`, kept for the suite, which VS Code gives no context (P0-10c)
src/pickProblem.ts      pickProblem(crawler, deps): the list of "LeetCode: Fetch Problem", which New Problem File shows too — the rows of a search
                        typed with a difficulty prefix stay listed whatever is typed (`alwaysShow`, P1-3), until the next search answers
                        or the prefix is typed away, which leaves them to VS Code's filter at once (P2-295) —
                        Enter before that fetches the focused row (P2-86, the loop's decision) —; a failed search leaves one row
                        (`failureRow`), labelled `Search error — press Enter to show the whole cause` with the cause under it, that
                        stays listed whatever is typed and is no problem: Enter on it closes the list and shows the cause through
                        `showErrorMessage` — the list's own default, VS Code's error notification —, once the list is disposed
                        (P2-424, a human's decision; CLAUDE.md, Gotchas); before anything is typed the
                        favourites are listed with the title, the difficulty and whether LeetCode makes the problem Premium-only that
                        the kept problem list holds for each slug (`favouritesAsListed`, `src/favourites.ts`; the crawler's
                        `keptProblemList()`, P2-122, P2-55), as they were kept where it does not hold it; a row's `description` says
                        `(Premium)` of a Premium-only problem beside the difficulty, in plain text — of a favourite as kept, nothing
                        — (P2-55, a human's decision); while a search waits for LeetCode's problem list — the crawler keeps none
                        (`keepsProblemList()`): the first search of a day downloads it, so does a search once the list is a day old, and a
                        search asked while a refresh with nothing kept is on its way shares that download (P2-369: the row's detail says each
                        case, a human's decision; P2-367: a crawler whose `keepsProblemList()` throws is one that says nothing of the list — no row, the search awaited as before) —, one row under the rows shown,
                        `Awaiting LeetCode's catalogue`, says so from the moment the search is asked until it answers: the
                        favourites stay above it — those VS Code's filter still lists — and pickable, a failed search's row gives way to
                        it, it stays through a click on a star and while a newer search waits, and Enter on it closes the list (P2-49) — as the
                        command sets them, and under typed text in the suite's seven readings: the label holds no word a search is likely to
                        type, and its first word begins with two letters — `aw` — that no captured title's word begins with, for letters typed
                        that match a label from its first letter put the row above a favourite whose word began with them (P2-368, a human's
                        decision; P2-410); a failed search leaves one row, `Search error — press Enter to show the whole cause`, the cause its
                        `detail`, cut with an ellipsis past about 90 characters (P2-22): Enter on it shows the whole cause through
                        `deps.showErrorMessage` (VS Code's, a notification, by default) and closes the list; nothing while typing (P2-424);
                        pickAndFetchProblem(crawler, deps): reads the editor first (none: the message, no list), then the language from the
                        setting `leetcode.language` and that document (a value naming none: the message, no list), then fetchAndInsert,
                        which asks for the problem in that language (P1-1d); an editor showing an Output channel, which cannot hold the problem, is
                        as none — another message, no list (P2-42)
src/languageSetting.ts   languageSetting(): the value VS Code holds for `leetcode.language` — the reader a command falls back to
                        (`deps.languageSetting`); the crawler reads no setting of the language: a command chooses and asks (P1-1d)
src/pickedProblem.ts    pickedProblem(entry): what the list hands over on a pick — LeetCode's number, the title and
                        LeetCode's own slug, as the search returned it (pure; P1-9e)
src/favourites.ts        the problems starred in the list (P1-6), kept in the activation's `globalState` under `FAVOURITES_STORE_KEY` and
                        carried to the user's other machines by Settings Sync (`syncFavourites`, P2-121): favouritesOf (what the store holds,
                        read back), isStarred, toggledFavourites (starred or unstarred), favouritesFirst (a list's rows with the favourites among
                        them first), favouritesAsListed (the favourites before anything is typed, as the kept problem list lists them now;
                        P2-122, P2-55) (pure: no `vscode` import — the store is the list's, `src/pickProblem.ts`)
src/insertPosition.ts    insertPosition(setting): the position the setting `leetcode.insertPosition` names — `top` (the default) or `cursor`;
                        documentLines(text): a document's text as VS Code counts its lines (CRLF, CR and LF end one);
                        insertion(position, lines, cursor): where the text goes in a document of `lines` — above the first line (below a leading
                        shebang and encoding declaration, `leadingLines`, P2-15), or by
                        the cursor in whole lines: above the cursor's line when the cursor is at its start, otherwise below that line, on
                        a new line when no line follows it (pure; P1-4a); given `replacing` — the lines of the description of the same
                        problem at the start of the document (`problemComments`, `src/text/python.ts`) —, the text takes their place
                        instead: at `top` whatever the cursor, at `cursor` when the cursor is in them or above them (`replacesThrough`; P1-4b);
                        lineAfter(place, text): the line the cursor stands on once the problem's text is in at that place — the line
                        after it (pure; P2-90, a human's decision)
src/fetchAndInsert.ts   fetchAndInsert(editor, problem, deps): the UI seam — fetch, format, insert where the setting
                        `leetcode.insertPosition` says (`insertion`; `insertPositionSetting` reads the setting and `deps.insertPositionSetting`
                        replaces the reader; it and the cursor are read once LeetCode has answered; P1-4a). Once a problem is in whole, the cursor
                        stands on the line after it, at its start, on the editor that took it — one cursor, wherever it was; of a replaced description
                        no cursor is moved (P2-90, a human's decision); the view follows the cursor, as little as VS Code scrolls (`revealRange`, P2-430).
                        Where the rule says so, the lines of the description the extension wrote for that problem are replaced by the
                        new comments (`formatProblemComments`): the code under them stays, the starter is not written again, and the
                        message says so (P1-4b). Of a problem that came in another language than the one asked for (`askedLanguage` beside `language`, P2-301)
                        the message says so too, of an insert and of a replaced description alike — `otherLanguageNote`, `src/text/languages.ts`.
                        The fetch is injected; progress and messages are too (they default to VS Code's). `deps.beforeEdit` is a step between the
                        read of the document and the edit, before each of the seam's two attempts, for the suite alone: nothing awaits from it to the edit (P2-181, P2-188) —
                        read from the source by a unit spec, which fails on an `await` between the two calls — a `for await` statement too, by its `await` modifier (P2-205) —
                        (`src/test/unit/fetchAndInsert.source.test.ts`, P2-189).
                        The editor is given up front: none is reported before anything is fetched, and so is one showing an Output channel — which
                        cannot hold the problem: VS Code resolves an edit of it `true` and writes nothing; `isOutputChannel`, `outputPanelMessage`;
                        a file that is read-only on disk is left as VS Code has it (P2-42, Gotchas) —, and an
                        edit the editor does not take is an error (P0-9c) — an edit VS Code refuses because the document changed between the read and
                        it is tried once more on the document as it is then, the file looked for again and the place read anew; a second refusal is that error (P2-188), and so is a second attempt that would no longer replace the comments the first would have replaced (P2-203);
                        the file looked for again on the second attempt is held by a unit spec with `vscode` mocked alone (P2-204)
src/daily.ts            fetchDailyProblem(crawler, deps) and its registration: the "Fetch Daily Problem"
                        command — today's challenge through the seam, no QuickPick, in the language the setting
                        `leetcode.language` and the active document choose (`deps.languageSetting`; P1-1e); with no editor, or an Output channel as
                        the active one, the message before anything is fetched (P2-42)
src/statusBar.ts        createFetchStatusBarItem(): the status-bar item `$(code) LeetCode` that runs `leetcode.fetchProblem`; `activate`
                        disposes of it with the extension and keeps it for the suite (`statusBarItem()`); shown from start-up, as the
                        extension activates on `onStartupFinished` (P1-8b, a human's decision)
src/problemFile.ts      solutionFileName(number, slug, fileEnding) / solutionFolder / solutionFolderOfSetting: the name (by the
                        language's extension since P1-1f, by `fileEnding` since P2-80) and the folder of a problem's own file;
                        createProblemFile(problem, deps): the seam that opens that file or fetches the problem and
                        writes it — every effect injected, none defaulted, what ends the file's name among them, told no more of the language than that (P1-9; run by New Problem File, P1-9f); its message
                        says when the problem came in another language than the one asked for (`otherLanguageNote`; P2-301); `hasCode(error, code)`: whether an error carries a Node error `code`, read by
                        the seam for `EEXIST` and by `src/problemFileDisk.ts` since P2-34, one helper for both modules (pure)
src/problemFileDisk.ts  whatIsAt / writeNewFile / fillEmptyFile: the disk behind three of the seam's deps — a missing file is no
                        failure, a new file is never written over one that is there, an empty one is filled by an append that
                        creates nothing (Node's `fs`, no `vscode`; P1-9c, P2-33); `realPath`: a file's real path — links followed, the disk's own
                        case —, or the path as spelled where Node cannot read it, by which `newProblemFile` finds the document of the file open with
                        unsaved edits — an empty file's, or one with content (P2-423) — whatever the spelling of the folder (P2-331; CLAUDE.md, Gotchas); beside the type `PathKind` it takes `hasCode` from the
                        seam's module, which reads the code of Node's errors (P2-34)
src/newFile.ts          pickAndNewProblemFile(crawler, deps): the "New Problem File" command — the language of the setting `leetcode.language`
                        reported when it names none, before the list opens; then pickProblem, then newProblemFile —;
                        newProblemFile(crawler, problem, deps): what runs on a pick — the language from `problemLanguage(setting, undefined)`:
                        no editor is read, so `auto` is Python3 (P1-1f) —, createProblemFile with the setting's folder, that language's
                        `fileEnding`, the disk, the editor, VS Code's progress and messages; list, folder, setting, progress, messages injectable
src/refreshList.ts       refreshProblemList(crawler, deps) and its registration: the "Refresh Problem List"
                        command — the list fetched again, whatever memory and the store hold; the count or the cause shown (P0-10f)
src/problemLink.ts      openProblemInBrowser(crawler, deps) and copyProblemLink(crawler, deps), and their registrations: the
                        "Open Problem in Browser" and "Copy Problem Link" commands — the link read from the header of the active
                        file's comments (`problemUrl`: a Python docstring or another language's comments, P2-67), else from
                        `lastFetchedProblem()`; nothing asked of LeetCode;
                        the editor, the browser, the clipboard and the messages injectable (P1-10d)
src/showHints.ts        showHints(crawler, deps): what "LeetCode: Show Hints" does — the problem from the active editor's comments
                        (`problemSlug` of the address on the file's `URL:` line — `urlLine`, a Python docstring or another language's
                        comments, read where the link commands read `problemUrl` since P2-67: Show Hints since P2-290 —; else of
                        `lastFetchedProblem()`; a `URL:` line that names no problem — an address that is no problem's page, or a text that
                        is no address, told from no line by `urlLine` since P2-389 — is reported by what the line holds and the remembered
                        one not asked for — a human's decision, as P2-110's (P2-381) —), its hints (`fetchHints`) under a progress
                        indicator, then a QuickPick that reveals one hint at a time — each with the list's text cleared, for under text standing
                        VS Code orders the rows (P2-81) —, Enter on the last, Escape and the focus leaving
                        closing it; resolves with how many were revealed, and rejects when the progress indicator does; the editor, the
                        list, the progress and the messages injectable (P1-10g); showHintsCommand(crawler, deps), what the Command Palette
                        runs — `showHints`, a rejection of it reported as `Error: …` —, and its registration (P1-10h)
src/search/query.ts     parseSearchQuery: QuickPick input → number prefix + title text (pure)
src/search/local.ts     searchProblemList(problems, query, limit): the search over a list of problems in memory
                        (pure; P0-10a; a title is matched by its words — each somewhere after the one before it, whatever the case and
                        whatever lies between them (`holdsWordsInOrder`; P2-56, a human's decision) —; `searchProblems` answers every
                        form of a query with it, over the kept list (P0-10d, P0-10e);
                        a difficulty prefix — `e:`, `m:`, `h:`, which `parseSearchQuery` reads as `difficulty` before the number
                        and the title (P1-3) — narrows every form to the problems LeetCode gives that difficulty)
src/leetcodeCrawler.ts  LeetCodeCrawler: fetchProblem, fetchDailyProblem, fetchHints, fetchExamples, searchProblems and fetchProblemList
                        (each through the seam), one 5-minute cache, of fetched problems (`leetcode.cacheTtlMinutes`, 5 min by default, P1-8a); `lastFetchedProblem()`: the problem `fetchProblem` last
                        resolved with, from its cache too (P1-10c); `keepExamples`, `showHeader` and `makeRunnable`, readers of
                        `leetcode.keepExamples`, `leetcode.showHeader` and `leetcode.makeRunnable` given at construction, are read at
                        every fetch and key the problem cache, as does the language `fetchProblem(number, name, titleSlug, language)` is
                        asked for (P1-1c: a row of `LANGUAGES` by LeetCode's `langSlug`, Python3 when none is given — its starter is the
                        problem's; `no-snippet` names how to ask for one LeetCode offers, and a slug outside the table is
                        `unsupported-language`, before LeetCode is asked; `fetchDailyProblem(language)` hands it on; with no starter in the language
                        asked for and one in a single language sharing its file, that one is written in instead — Pandas for Python3, a SQL dialect for
                        MySQL, never from a language only the setting names —, by `languageToWrite` since P2-60: the problem's `language` says which, and
                        the cache holds it under the one asked for; the problem's `askedLanguage` says which was asked for, beside `language`, which it was
                        written in, and a command's message reads the two — `otherLanguageNote`, `src/text/languages.ts`; P2-301) — with the last
                        on, a problem whose starter is Python's (Python3, Pandas: `isPython`, as `uncommentClassDefinitions` is) has its
                        `codeSnippet` made runnable by `runnableStarter`, a function of this module over `runnableCode`,
                        `sampleCalls` and `exampleInputs` of `src/text/runnable.ts` (P1-5c); fetchProblemList
                        asks the whole problem list in pages of 100 (P0-10b) and keeps it for 24 hours, in memory and in the store given at construction (P0-10c)
                        — the store is asked at every call, by `fetchProblemList` and `keptProblemList` alike, and its list is taken, and kept in memory, when it was
                        fetched later than the one in memory: another window's refresh, each window having a crawler of its own (P2-57; whether one window
                        sees what another stored was not run — two windows are beyond the suite, which opens one; README says so) —; every search takes it, through `searchProblemList`
                        (by number since P0-10d, every other form since P0-10e): no search asks LeetCode for itself or keeps results
                        — while `refreshProblemList` asks for the list again on purpose, whatever memory and the store hold (P0-10f);
                        a list older than a day is downloaded again by the search that finds it so, and when that download fails the search is answered from
                        the list kept from before, in memory or in the store, whichever LeetCode answered later, however old — the failure is told to nobody,
                        the list stays dated as it was, and the next search asks LeetCode again — from a minute after the failure on: within it
                        no download starts, a search with a list saved being answered from it at once (`LIST_RETRY_PAUSE_MS`, kept in the
                        crawler's memory alone; a cancelled download no failure; the command of the refresh never held back; P2-450, a
                        human's decision of 2026-12-04) —; with none kept the search rejects as before, at each search, and the
                        command of the refresh reports its failure (P2-48, a human's decision of 2026-11-30);
                        `keptProblemList()`: that list while it is younger than a day, from memory or the store; else, since a download
                        of it failed and until one ends well, the list saved, of any age — the list a search is served by in LeetCode's
                        place (P2-451, a human's decision of 2026-12-04); else `undefined` — LeetCode asked for nothing, no
                        download started (P2-122);
                        `keepsProblemList()`: whether a list younger than a day is kept — what `keptProblemList()` hands out while one
                        is, asked without copying it —;
                        a search answers at once while it is true, and while it is false — nothing kept, a download on its way or not,
                        the list saved after a failed download too (P2-451) —, the search downloads the list first — save within the
                        minute after a failure while a list is saved (P2-450) —, and the list says it waits (P2-49): false while a refresh
                        is on its way when nothing is kept and true when a list is; false again once the list is a day old, from memory or
                        from the store;
                        `fetchHints(slug)` asks for a problem's `hints` alone, in a request of their own that keeps nothing (P1-10e) — as
                        captured 2026-11-30, a hint is HTML and is handed over as text (`htmlToText`, its examples kept); `[]` is no hints
                        and `null` a Premium-only problem's, reported `paid-only` (P2-73);
                        `fetchExamples(slug)` asks for a problem's `content`, `exampleTestcases` and `metaData`, in a request of their own that keeps
                        nothing (P1-11b: nothing calls it until P1-11e)
src/text/html.ts        htmlToText(html, { keepExamples }): LeetCode's HTML → plain text; lineBreaksOfPlainText(text): the line breaks and the
                        control characters of a text as P2-16 decided them, with which `decodeEntities` ends and which the texts of a line comment
                        take first (P2-68) (pure)
src/text/examples.ts    removeExamplesFromHtml / removeExamples: the Examples section, before and
                        after htmlToText (pure)
src/text/languages.ts    LANGUAGES: the languages a problem can be written in — LeetCode's slug, the languages VS Code gives its
                        files, the extension of its files, its comment syntax —; problemLanguage(setting, editorLanguage): which
                        one the setting `leetcode.language` and the editor's language choose (pure; P1-1a; each row's comment syntax is `formatProblemContent`'s since P1-1b;
                        `isPython(language)`: Python3's and Pandas' rows alone, whose starter code is Python (P1-1c); `problemLanguage` chooses the language of `LeetCode: Fetch Problem` since P1-1d;
                        `fileEnding(language)`: what ends the name of a problem file written in it — the extension, or, for a language that shares one with another and is not
                        the first of them in the table, LeetCode's slug of the language before it, so that no two languages name one file (P2-80);
                        `languageToWrite(language, offeredSlugs)`: the language a problem is written in — the one asked for when LeetCode offers it; else, from
                        Python3 or MySQL, the rows VS Code names a `.py` and a `.sql` file by, the one language sharing the file that LeetCode offers, and none
                        when LeetCode offers none or two of them (P2-60);
                        `otherLanguageNote(problem)`: what a message says of a problem whose `askedLanguage` is another than its `language` — `LeetCode has no Python3 starter for
                        it, so it came in Pandas` — and an empty string where the two are one or none is said (P2-301))
src/text/python.ts      formatProblemContent (header — title, number, difficulty, topics, URL; none when the problem's
                        `showHeader` is off (`leetcode.showHeader`) — and the description in the comment syntax of `problem.language`:
                        Python3's docstring, a block or a line comment (P1-1b) — in a line comment every text first takes the path of a description's (`plainIn`;
                        `lineBreaksOfPlainText`, `src/text/html.ts`): a line separator, a carriage return, ends a line and a control character but tab is dropped, a NUL
                        kept. The description's lines end there; a field of the header keeps its line, its lines joined by a space, and loses a NUL, in
                        every kind of comment (`fieldIn`; P2-390) — in a docstring and a block comment a line feed or a carriage return ends those lines, as each
                        ends a line of the document (`documentLines`; P2-386), and a line separator stays —, for the extension reads the header back by its layout. One path for every language of the
                        line-comment kind, which holds as long as each counts no line break the
                        path leaves — their references unread (P2-68; P2-387 needs a human) —, starter code: left out when blank, its shebang kept on the first line, the line breaks at its end left out since P2-66: every file ends with one line break, a line of spaces at a starter's end staying; its line endings made LF since P2-374 — `\r\n`, and a `\r` alone, as `runnableStarter` makes a Python starter's —, the crawler handing the starter on as LeetCode wrote it), docstringUrl (the URL of the header a
                        document's docstring starts with; P1-10c; the examples commands' reader alone, a Python file's being a docstring), problemUrl (the same from the
                        comments a document starts with, in every syntax `LANGUAGES` names — under a line comment's prefix, between a block comment's opener and closer, or in a
                        docstring, asked first; the link commands' reader since P2-67 and Show Hints' from P2-290 to P2-389; the address alone, none from a `URL:` line
                        that holds no address as from no line; both through `commentHeader`, which looks where `problemComments` does), urlLine (that line itself: what stands after `URL:` and whether it is an address, told from no line; Show Hints' reader since P2-389), formatProblemComments (the comments alone, no line break after the
                        last: what a re-fetch puts where the old ones were) and problemComments (the lines of the description of a problem
                        at the start of a document, known by the number line of its header; P1-4b; for a line comment, at the extension's last
                        line where the document holds the comments the extension writes for the problem fetched now, line for line, and comment
                        lines under them — a comment of the user's right under the description; P2-91 —, or those of a description of the
                        fetch's `descriptions` — both ways of `leetcode.keepExamples` —, the longest held, a line's trailing whitespace
                        left out; P2-293 — two limits pinned as KNOWN QUIRK rows, a rule to decide for a human, P2-341: a longer description
                        changed in the first line past a shorter one held is ended at the shorter one's last line, its tail staying under the
                        new comments; and a blank comment of the user's right under the shorter one is read as the longer one's blank line
                        there, the user's comments going with the old ones) and uncommentClassDefinitions (pure)
src/text/runnable.ts    runnableCode(code, calls): the text below the docstring of a file made runnable — `from typing import *`,
                        `pass` in every empty body under a one-line `def` or `class`, `if __name__ == "__main__":` with the calls
                        (pure; P1-5a); exampleInputs(text): the input of each example, from the description as htmlToText writes it
                        with its examples kept; sampleCalls(code, inputs): each as a call of the starter's method —
                        `print(Solution().twoSum(nums=[2,7,11,15], target=9))` — or none (P1-5b; an input between the single quotes `htmlToText` writes around inline code is read without them — LeetCode states Two Sum's so —, as `src/test/unit/text/capturedInputs.test.ts` holds on the `Input:` lines of nineteen captured descriptions: P2-62); run by the crawler's fetchProblem when `leetcode.makeRunnable` is on — the setting is P1-5c
src/text/icons.ts       noIcons(text): a text for a row of a list with every `$(` made harmless — VS Code reads `$(name)` in a row's label, description and detail as a
                        theme icon (CLAUDE.md, Gotchas) — by a zero-width space between the `$` and the `(`; text without `$(` as it came. `src/pickProblem.ts` puts through it, since P2-23a,
                        the cause under the row of a failed search and the label, description and detail of a problem row, and `hintRows` (`src/text/hints.ts`) each row of a hint since P2-23b; a notification and a list's title read no icon (pure)
src/text/hints.ts        hintRows(hint): the rows a hint becomes for a list — at most 50 characters, wrapped at its spaces, each row then with its `$(` made harmless by `noIcons` since P2-23b —;
                        hintList(hints, shown): the rows of the hints shown so far, the newest on top, the first row of each
                        tagged with its number; problemSlug(url): the slug in the address of a problem's page — the text after the last `problems/` of the
                        address's path, before a `?` or a `#`, so that an address written by hand with a path before it, a contest page's
                        `https://leetcode.com/contest/<contest>/problems/<slug>/`, names its problem since P2-83: Show Hints asks for that problem's
                        hints where it fell back on the problem fetched last, and Run Examples and Debug Examples run it where they refused the file (pure;
                        P1-10f; used by `src/showHints.ts`, P1-10g, `src/runExamples.ts` and `src/debugExamples.ts`)
src/text/literal.ts      Literal: a value as LeetCode writes it in an example — nothing, a boolean, a number by its text, a string, a list of values —;
                        parseLiteral(text): the whole of `text` read as one, else `undefined`; pythonLiteral(literal): the same value as Python
                        writes it (pure; P1-11a; nothing uses it yet — the script of "LeetCode: Run Examples" is written from it, P1-11c, P1-11d)
src/text/exampleCases.ts  exampleCases(source): what `fetchExamples` resolves with, read into one record per example — the method, each argument as a
                        Python expression by its type in `metaData` (`list_node([…])`, `tree_node([…])` for a node), what it returns, the expected
                        output —, or a refusal by a reason of its own; of a method that returns nothing (`void`), the argument `metaData`'s
                        `output.paramindex` names is what is compared, after the call (`changed`; P2-182; a linked list and a tree as captured, P2-193); of one whose `output` has the size `ret`, the number returned and
                        as many first elements of that argument, sorted where the description's judge sorts them (`sized`; `_` past them not read; P2-194); exampleOutputs(text): the `Output:` lines (pure; P1-11c; used by runnerScript);
                        designCases(source): a design problem's examples as their calls in order, the first the class's, which makes the instance — read from
                        `metaData` as captured (`classname`, `constructor.params`, `methods`) and from the test cases in pairs —, or a refusal (pure;
                        P2-88a; `exampleCases` resolves with it for a design problem since P2-88b); designOutputs(text): the lists under lines `Output`
src/text/runnerScript.ts  runnerScript(cases, solutionPath): the Python of the runner — imports the file as `leetcode_solution`, the node helpers,
                        LeetCode's prelude of names (P2-99: as remembered, not captured — the names of `sortedcontainers` too when the interpreter can
                        import the package, else a `NameError` for one of them ends with `pip install sortedcontainers`, P2-111; `bisect` the module),
                        PASS/FAIL per example and the count to the file of argv[1], else stderr (pure; P1-11d); `load()` sets `sys.dont_write_bytecode` first, so
                        no `__pycache__` folder is left beside the solution where Python writes bytecode (INFRA-72) — measured for Run Examples, whose suite starts
                        a real `python3`; Debug Examples runs the same script, and `pythonReads.test.ts` starts it as its configuration has VS Code start
                        it, under a plain `python3`, with the same result; what a real debugpy session leaves is not measured, for none starts in the
                        suite (INFRA-74);
                        the report's file is opened with `errors="backslashreplace"`: a line holding a lone surrogate — in what came back, in what was
                        expected, in the last line of a traceback — is written by its code and the examples after it run, where before the run's thread
                        ended at it (P2-196, run by `src/test/unit/text/pythonReads.test.ts`);
                        of a design problem: the class each example's first call makes, the rest called on it in order, a failed or raising call
                        named (`FAIL example 1, call 4 (get): …`) and ending its example, a `void` method's return not looked at (P2-88b);
                        of a method that returns nothing and changes an argument: the method called, that argument compared after the call (P2-182)
src/runExamples.ts      runExamples(crawler, deps): the "Run Examples" command — the active saved Python file, the problem of its `URL:` line
                        alone (P2-110), `fetchExamples` → `exampleCases` → `runnerScript` in a `mkdtemp` folder of `os.tmpdir()` (removed after),
                        Python (`interpreterOf` python.defaultInterpreterPath, else python3 — `python` on Windows, INFRA-210) on it with a report file, killed at 10 s; the report
                        in the Output channel "LeetCode: Run Examples"; every effect injectable (P1-11e); runExamplesCommand + registration (P1-11f)
src/debugExamples.ts    debugExamples(crawler, deps): the "Debug Examples" command — the same file checks, the Python extension or a message with an
                        install button, the slug of the file's `URL:` line alone (P2-110), the runner in `<tmp>/leetcode-debug-*` (kept for a restart
                        until the next run or deactivation: `removeDebugFolder`) → `vscode.debug.startDebugging` (P1-12a); command + registration (P1-12b)
src/text/debugConfiguration.ts  pythonDebugger (debugpy, else python of an older Python extension) and debugConfiguration: the inline launch config (pure)
src/leetcodeApi.ts      HTTP seam: Transport (default axios), sendWithTimeout (every request's deadline, P1-14), retryDelayMs (which failure
                        is sent again and after how long, P1-7), LeetCodeError (one `kind` per failure class),
                        GraphQL response types. Used by every request; the crawler never calls axios itself.
src/test/unit/          vitest specs (pure logic, axios mocked); `responses/` holds captured LeetCode bodies
src/test/suite/         mocha 10 (tdd) specs run inside VS Code; index.ts prints the VS Code and Node versions
                        and fails a run on another version than the one the launcher asked for; with `workspaceFolderEnv`
                        set it runs `workspaceFolder.test.js` alone (P2-36). Spec files share helpers through modules that are no spec
                        files, which `index.ts` does not load — a spec file imported by another would have its suites registered
                        twice (P2-44) —: `fakeList.ts`, `untitled.ts` and `captured.ts`, the one reader of LeetCode's captured answers
                        (`captured(file)`, and `capturedCrawler(slug)` on `live-examples-<slug>.json`; P2-195), and `terminalBuffer.ts`
                        (`focusTerminalBuffer(text)`: a terminal of the suite's own, its accessible buffer focused; the specs that call it
                        are in `terminalBuffer.test.js`, which `index.ts` lists last; P2-70b, Gotchas), and `outputPanel.ts`
                        (`withOutputChannel`: an Output channel shown as the active editor for a spec's body, and closed by the panel
                        first once the body is done — Gotchas; P2-42), and `packageHalf.ts` (`lineOfTheHalf(hasPackage)`: the line the suite's
                        spec on the package sortedcontainers prints to the run's log, naming the half it took; INFRA-202), and the entry lists
                        every spec file of the folder and no other file, held each way by `src/test/unit/suiteListing.test.ts` (INFRA-118); no file of the
                        folder but `captured.ts` names the folder of the captures (`unit/responses`) in a string — a literal or a piece of a
                        template, never a comment —, and the files that ask the helper, as those that take `../unit/capturedList`, are exactly
                        a table's, each held by `src/test/unit/suiteCaptures.test.ts` (P2-378)
src/test/runTest.ts     @vscode/test-electron launcher; with --floor, on the oldest VS Code the manifest declares;
                        then `runInFolder`: a second launch with a temporary folder open and a fresh profile (P2-36)
src/test/ciVersions.ts   CI's step before it restores the VS Code build (INFRA-12a, INFRA-12b; `ci.yml` runs it in each of its three jobs since INFRA-12c, after the job's compile):
                        `node out/test/ciVersions.js`, plain Node, after `npm run compile` — prints `stable=<version>` and
                        `floor=<version>` and appends both to the file `GITHUB_OUTPUT` names; an answer it cannot read ends the
                        process with 1 and leaves no line — a run that cannot name its build does not start its tests: INFRA-12b's
                        decision, a human's to ratify —, and so does a file it cannot write, the lines printed and the cause named;
                        it asks the update service as soon as it is loaded, and a unit spec loads it with `https` mocked;
                        with the argument `floor` — the floor job's step since INFRA-12c —, the floor's
                        line alone, printed and appended, and the update service asked nothing: that job runs on a version `package.json`
                        names, so an outage of the service does not fail it (INFRA-124, a human's decision); any other argument ends the
                        process with 1 before anything is asked (`stepAsk`); a spec runs that form compiled, in a plain Node of its own
src/test/stableReleases.ts  the request that step makes (INFRA-12a): `getJson`,
                        over `https` — the update service's address as @vscode/test-electron's out/download.js spells it, a timeout
                        of 15 s, a rejection that says what came back; a spec holds the address and the timeout to the library's module
src/test/vscodeVersion.ts  floorOf (the oldest version a range admits), the version runTest.ts asks for (the newest
                        stable release, or with --floor the oldest one engines.vscode admits) and the profile dir
                        for it; `newestStable` (the release `stable` resolves to for an extension: the first of the update
                        service's list that the range admits, as the library resolves it before it downloads; read through
                        `admits`, semver's rule for ^x.y.z and ~x.y.z; INFRA-12a), `ciVersionLines` (the two lines CI's step
                        outputs; INFRA-12a) and, for the step's arguments (INFRA-124), `floorArgument`, `stepAsk` (all of `process.argv` past
                        the script's name: nothing asks for both builds, `floor` for the floor's line alone, anything else is refused by
                        name) and `floorLine` (pure)
src/test/vscodeDownload.ts  downloadVSCode: the launcher's download of VS Code under a deadline — ten minutes; the keybinding probe's
                        download too since INFRA-20c, which requires this module compiled, `out/test/vscodeDownload.js`, refusing where it
                        is not, and hands it `.vscode-test`, `tmp`, its deadline and signals where given, and an `end` that ends nothing —,
                        the library's archive staged for the call in a temporary folder of the run's own (`TMPDIR` names
                        it; the folder goes whole when the call is over, and another run's archive in the folder the runs share is not touched),
                        and the folders of the runs that are gone removed from the cache and from the temporary folder first, by the pid in
                        the name (INFRA-20b); where the library stages none — a `.tar.gz` it streams into `tar` and a zip on Windows it
                        reads into memory — there is no archive (INFRA-38) (pure; INFRA-18b, INFRA-21), and a signal that ends the run
                        during it removes the same, after which the launcher exits 1, as an interrupt of a launch does (`endAsInterrupted`, INFRA-161); since INFRA-20a a download goes
                        into a folder of the run's own under the cache and the install is moved into place by one rename, the library asked
                        first for the version it resolved and stopped at its first report (`underDeadline` is the deadline, the signals and
                        the folders around it, with the folders of `unmarked` — the folder of the run's own under the cache —, removed when
                        the call did not finish, and named where one cannot be: the library's `unzip` goes on writing into it)
src/test/brokenOutput.ts  endRunWhenOutputFails / interruptRun: the launcher's stdout or stderr failing (a pipe into `head`
                        closed) is an interrupt — runTests' SIGINT handler ends its VS Code; with none listening, exit 1 (INFRA-10); since
                        INFRA-159 SIGINT is emitted again `forcefulCloseMs` (5 s) after that interrupt where the launcher still runs — a
                        main process that does not take the first held it for ever —, which is a second Ctrl+C: the library's forceful close,
                        `killTree` with 9 (its run: the row of `npm run test:ext`);
                        `removedOnExit(paths)`: a listener of `exit` that removes them, each on its own, and what removes at once and unbinds
                        after — runTests ends the launcher with `process.exit(1)` past any `finally` once it has handled a SIGINT and VS Code
                        has closed with 0; `runInFolder` gives it the launch's folder and profile (INFRA-146);
                        `interruptWhenSignalled(signals, interrupt, launch)`: SIGTERM and SIGHUP while `launch` runs are that interrupt too, each
                        answered and the listeners gone once it settles — the launcher wraps each of its two `runTests` with it, `interruptRun`
                        (INFRA-152)
.github/workflows/      CI (ci.yml): the gate + extension tests on Node 22 and 24 — see Commands
.github/dependabot.yml  Dependabot, weekly (P2-6): the actions of ci.yml and the devDependencies — minor and patch
                        updates grouped, each major version a pull request of its own; version updates `allow`ed for the
                        development dependencies alone (INFRA-11; unverified against the reference, INFRA-147), `axios` and what
                        manifest.test.ts pins ignored, the pins as far as it pins them. Checked by src/test/unit/dependabot.test.ts, which reads
                        the pins from manifest.test.ts and package.json: a pin without its rule and a rule past its pin are red. In no rule, by a
                        human's decision (INFRA-116): `@vscode/test-electron`, a development dependency, updated like any other. The test files whose
                        code names a file of the library read its transpiled `out/` folder to hold the tooling to what it does, so a bump of it that
                        recompiles that folder turns `npm run check` red for the reading's sake alone — that red is the signal to read the library again and
                        remake the reading, never a reason for a rule; the file's comment names the library and each such file, held to the tree by the spec
BACKLOG.md              the only source of "what to do next"
GOTCHAS.md              the Gotchas — what was measured in VS Code, in its API and in the tools of this tree, each with how it was
                        read — in a file of their own since P2-38, which "Gotchas" below imports
handoff/                evidence from the 2026-11-28 investigation (repros, fixtures, API captures,
                        verified toolchain files). Delete once BACKLOG has consumed it.
.claude/                loop skill, reviewer agent, guard hook, project settings
scripts/loop.sh         unattended driver for the loop
scripts/test/           hook.test.js and keybinding.test.js (see Commands)
```

## Data flow

QuickPick input → debounce → `searchProblems(query)` (every form — number, title, "number. title", each behind a difficulty prefix `e:`/`m:`/`h:` too since P1-3 — over the problem
list that `fetchProblemList` keeps for 24 h, by `searchProblemList`, which reads the query with `parseSearchQuery`; no request per search) → user picks → `fetchAndInsert` →
`fetchProblem(id, title, slug, language)` — since P1-1d the fourth argument is the language `LeetCode: Fetch Problem` chose when it ran: the one the setting `leetcode.language` names, or under `auto` that of the active document (`problemLanguage`; a value naming none is reported before the list opens); `Fetch Daily Problem` passes the language it chose the same way (P1-1e); `New Problem File` passes the language the setting names since P1-1f — Python3 at `auto`, as it reads no editor —; LeetCode offering no starter in that language and one in a single language sharing its file, the problem comes in that one instead — Pandas for Python3, a SQL dialect for MySQL (P2-60, `languageToWrite`; the problem says both languages, `askedLanguage` beside `language`, and the message of a command that writes it says so, P2-301) — → `question(titleSlug)` → `htmlToText` (removes the Examples on the
way — unless `leetcode.keepExamples` is on: `removeExamplesFromHtml`, `removeExamples`) +
`uncommentClassDefinitions(python3 snippet)` — under `leetcode.makeRunnable` (P1-5c) the starter is then made runnable:
`runnableCode` of it, with LF line endings, and of `sampleCalls` over `exampleInputs` of the description converted with its
examples kept (`src/text/runnable.ts`) →
`formatProblemContent` (header — under `leetcode.showHeader` — + docstring) → `editor.edit` where the setting `leetcode.insertPosition`
says (`insertion`, `src/insertPosition.ts`): at (0,0) by default (`top`), or by the cursor in whole lines (`cursor`) — the setting and the
cursor are read once LeetCode has answered (P1-4a). The same lines are read for the description of that problem (`problemComments`):
where the text would go there, those lines are replaced by the problem's new comments, the code under them stays and the starter
is not written again (P1-4b). An edit VS Code refuses — the document changed between the seam's read and it, by a keystroke — is tried
once more on the document as it is then: the file is looked for again, the place is read anew, and a second refusal is reported (P2-188).
The daily command (`src/daily.ts`) has no QuickPick: it hands `crawler.fetchDailyProblem(language)` to `fetchAndInsert`
as the fetch, in the language the setting and the active document choose — read when the command runs, as the pick
command reads them (P1-1e) —, which asks `activeDailyCodingChallengeQuestion` which problem today's challenge is and then runs
the same path from `fetchProblem(id, title, slug, language)` on.
The pick command and the daily command read `activeTextEditor` when they run and hand it to `fetchAndInsert` (P0-9c): the problem goes into
the file that was active then — shown again first when another file was shown in its place meanwhile: in the editor in another group when
the document is shown there — either side of a diff editor among them, in that group or in front of the file's own (P2-186, P2-198) —, or, a file open in a
  diff editor alone, in the diff shown again by VS Code's own command `vscode.diff`, in front of the group its tab is in (P2-197) —, else in
front of its own group — for a side of a diff closed meanwhile, which has no column, the group of the file's text tab (P2-415) —: with the focus when that group is VS Code's active one (`tabGroups.activeTabGroup`) — so from the terminal, a QuickPick,
a view that is no text editor and a notebook too, then (P2-190, P2-191) —, otherwise without taking it (P2-41, P2-180, P2-185); a closed one is reported (P2-41).
With no editor both show `noEditorMessage` before anything else runs — the pick command before its list opens, the daily command before its
fetch —, with an Output channel as the active editor, which cannot hold the problem, both show `outputPanelMessage` there (`isOutputChannel`;
P2-42), with the terminal's accessible buffer as the active editor both show `terminalBufferMessage` there (`isTerminalBuffer`; P2-58 — the link
commands and Show Hints read that buffer as no editor, `editorOfAFile`), and with a setting that names no language both show `unsupportedLanguageMessage` there, the missing file and the Output panel first; LeetCode is asked
for nothing.
`LeetCode: New Problem File` (`src/newFile.ts`): `pickProblem` → `newProblemFile` → `createProblemFile` → the folder of
`leetcode.workspaceFolder` (`solutionFolderOfSetting`, `src/problemFile.ts`) → `whatIsAt` / `writeNewFile` (an empty file: `fillEmptyFile`; a folder at the path: a message, P2-33) → `showTextDocument`;
the problem comes from the same `fetchProblem` path, in the language the setting `leetcode.language` names — `problemLanguage(setting, undefined)`,
since P1-1f: the file is named with that language's `fileEnding` — its extension, or its slug before that where another language shares the
extension, since P2-80 — and LeetCode is asked for it; a value naming none is reported before the
list opens, and by `newProblemFile` when it is given one. The command needs no editor: it reads none (P1-9f), so `auto` is Python3.
`LeetCode: Refresh Problem List` (`src/refreshList.ts`): `refreshProblemList(crawler, deps)` → the crawler's `refreshProblemList()`,
which asks LeetCode for the whole list again, whatever memory and the store hold (a fetch on its way is shared), keeps it and
resolves with its length → a message with the count, or `Error: …` with the cause. The command reads no editor (P0-10f).
`LeetCode: Open Problem in Browser` and `LeetCode: Copy Problem Link` (`src/problemLink.ts`): the URL of the header of the
active file's comments (`problemUrl`: a Python docstring, or a block or a line comment in another language's syntax — under a line comment's prefix,
or between a block comment's opener and closer; P2-67), else that of the problem `lastFetchedProblem()` hands out — with neither, a message and
nothing asked of LeetCode; the first hands the URL to `vscode.env.openExternal`, the second writes it to `vscode.env.clipboard` and says so.
`LeetCode: Show Hints` (`src/showHints.ts`): `showHintsCommand(crawler)` → `showHints` → the slug of the problem at hand, found from the
active editor's comments as a link's URL is (`problemSlug` of the address on its `URL:` line — read by `urlLine` since P2-389, by `problemUrl` from P2-290 —: a Python docstring or another language's comments, as the link commands read them since P2-67) → `crawler.fetchHints(slug)` under a progress notification — with no problem, on a failed
request and for a problem without hints, a message and no list — and for a `URL:` line that names no problem, a message naming what the line
holds and nothing asked, the remembered problem not used (P2-381 for an address that is no problem's page; P2-389 for a text that is no address,
where the two link commands read no line and fall back) — → a QuickPick that reveals one hint at a time (`hintList`, the newest on
top): Enter reveals the next; Enter on the last, Escape and the focus leaving hide it; the command resolves with how many were revealed.
Nothing is cached: every run asks LeetCode once (P1-10e). No default shortcut (P1-13).
`LeetCode: Run Examples` (`src/runExamples.ts`): `runExamplesCommand(crawler)` → `runExamples` → the active editor's saved Python file → the
slug of its `URL:` line alone (P2-110) → `fetchExamples(slug)` under progress → `exampleCases` (a refusal: a message) → `runnerScript(cases, fileName)` written to
`<tmp>/leetcode-run-*/runner.py` → `<interpreter> runner.py report.txt` (cwd: the file's folder; killed at 10 s) → the report, the prints, or why Python
did not report, in the Output channel; the folder removed (P1-11e, P1-11f).
`LeetCode: Debug Examples` (`src/debugExamples.ts`): `debugExamplesCommand(crawler)` → `debugExamples` → the same file checks → `pythonDebugger`
(none: the install message) → the slug of the file's `URL:` line → `fetchExamples` → `exampleCases` → `runnerScript` → `vscode.debug.startDebugging(undefined,
debugConfiguration(...))`; the report on the Debug Console (P1-12a, P1-12b). The extension neither depends on the Python extension nor needs it to activate.

## Conventions

- TypeScript 5 (5.9 since P2-3; `strict`), CommonJS output. **Never add `"type": "module"`** to `package.json`.
- Tabs in `package.json` (npm rewrites it with tabs); match the surrounding style elsewhere.
- `@types/vscode` stays `~<the `engines.vscode` floor>` (`~1.74.0`), never `^`: a caret range installs the newest types and
  the compiler then accepts APIs that older VS Code lacks. `src/test/unit/manifest.test.ts` checks that, the
  `activationEvents` (exactly `["onStartupFinished"]`, for the status-bar item — P1-8b, a human's decision), the ignore files (P0-12a) and the version of `mocha`, which must keep loading in the oldest
  VS Code's extension host (P2-5, see Gotchas), and `typescript` on `^5.`, below what typescript-eslint supports (P2-170;
  Dependabot ignores its majors). The Node types are two (INFRA-148): `@types/node` on `^22` for the tooling of `src/test`, which
  runs on CI's oldest Node, and Node 16's for the extension's own sources, installed under the alias `node16-types`
  (`npm:@types/node@^16`) and read by `npm run compile:node16` (`tsconfig.node16.json`); `manifest.test.ts` pins both majors and
  Dependabot ignores both. The first moves with CI's oldest Node, the second with the floor (`engines.vscode`).
- Conventional Commits naming the backlog item: `fix(search): … (P0-10)`.
- Keep pure logic (parsing, HTML→text, formatting) out of `vscode` imports so vitest can test it.
- **UI seam:** extension tests drive each command through a function seam (`fetchAndInsert`, `src/fetchAndInsert.ts`; the
  daily command through `fetchDailyProblem`, `src/daily.ts`; the list through `pickAndFetchProblem` / `pickAndNewProblemFile` (`pickProblem`), on
  a list of the test's own; the refresh of the list through `refreshProblemList`, `src/refreshList.ts`; the two link commands
  through `openProblemInBrowser` / `copyProblemLink`, `src/problemLink.ts`; the hints command through `showHintsCommand` / `showHints`,
  `src/showHints.ts`) with fake `deps`, never
  by typing into a QuickPick — where only VS Code's own list can show it, the suite hands that one through the seam and runs the workbench's own
  commands (`pickProblem.test.ts`, `showHints.test.ts`); never block a test on user input.
- Network: unit tests never hit the live API — `vi.mock('axios', () => ({ default: { post: vi.fn() } }))`
  or the injected transport (P0-4a). A captured response a spec uses is copied byte for byte into
  `src/test/unit/responses/`. Those of 2026-11-28 came from that day's investigation (`handoff/repro/`; prove a copy with `git diff --no-index`);
  one made after that day is a human's — the loop is offline (rule 9) —, made with a script of `.claude/loop/live-capture/` (`capture.mjs` on 2026-11-30,
  as the headers of `leetcodeCrawler.network.test.ts` and `languages.test.ts` name it; every batch after the first a script numbered higher — `capture2.mjs` ran
  that day too), and the record under the item that asked for it, in BACKLOG — a `Captured (human, …)` line; two read `Capture (human, …)` — names the day,
  the script and what the capture holds. Each capture's header names its source (P2-299): the path under `handoff/repro/`, or, for a human's, the day and the
  script — or the BACKLOG item whose record names it. `src/test/unit/captureHeaders.test.ts` holds it (P2-398, P2-436): every TypeScript file under
  `src/test` that reads a capture — imports one, hands a reader its name, or calls the suite's `capturedCrawler` — is red where its header (its text up
  to its first statement that is no import, that statement's own comments with it) names no script, `capture<n>.mjs`, for a `live-*.json` it reads — a BACKLOG
  item named alone does not do —, or no `handoff/repro/` for any other; and where it reads a capture by name — a literal slug of `capturedCrawler` names
  one —, red until the header names that capture's own source: the script that made it, from the spec's table `SCRIPT_OF` — a row per human's capture,
  read from BACKLOG's records; a capture new to the folder is red until its row is added from its record —, or, for one of the investigation's that no
  import names, the capture's own name.
  A body too large to copy is an inlined excerpt that names its source file.
- `fetchProblem`, `fetchDailyProblem`, `fetchHints`, `fetchExamples`, `searchProblems`, `fetchProblemList` and `refreshProblemList` reject with a `LeetCodeError` and nothing else (P0-4b, P0-4c, P0-10b, P1-2, P0-10f, P1-10e, P1-11b),
  cache nothing from a failed request, and report an answer of an unexpected shape as `blocked`: a new
  failure class gets a `kind` in `src/leetcodeApi.ts` and a spec; the crawler throws no plain `Error`.
  One exception, a human's decision (P2-48): a search that finds the list older than a day and cannot download it again resolves with the
  list kept from before, however old, instead of rejecting; with none kept it rejects, and `refreshProblemList` always does.
  A body a transport resolves with is **JSON by contract** (P2-74, decided as P2-9's rejection was): what `JSON.parse` makes of LeetCode's
  text — no accessor, no hole in a list —, or that text when it is none, which `responseData` refuses as `blocked`; so the reads past
  `request` are unguarded, and only an injected transport can give a body that makes one throw a plain `Error` or come back with a hole.
  The default transport keeps to it by the defaults of axios — asked for no `responseType`, it parses a string body and keeps the string when
  that fails —, which `src/test/unit/transportBody.test.ts` holds it to, with an adapter of its own put in axios's defaults, one that
  answers in the process and whose single call each spec checks.
- User-facing **contributions** — command titles, keybindings, settings — go through `package.json` `contributes`; settings
  are documented in README. **Runtime messages** are string literals in the TypeScript module that raises them, not
  localized: `contributes` has no place for them, and the modules that raise LeetCode's errors stay free of `vscode`.
  A spec states each `LeetCodeError` message and README Troubleshooting lists them, so a changed message updates its
  spec and the README in the same commit. `src/test/unit/readme.test.ts` checks both ways: every piece of a message its
  Troubleshooting table names occurs in the code, and every message the sources raise or show — each `new LeetCodeError(`,
  each error by another name, constructed or called (`Error(…)`, `new TypeError(…)`; INFRA-213), and what is handed to
  `showErrorMessage`, `showWarningMessage` or `showInformationMessage` (INFRA-8,
  INFRA-36) —, read as TypeScript: a string, a template, either branch of a conditional, a constant declared where it is read — a
  function's own, where its name shadows the module's (INFRA-213) —,
  carries a piece of the table's first column, so a new message is red until the README has its row. Since INFRA-213 a message of
  a module that serves commands is held to a row that names one of them or no command (`COMMANDS_OF`), never to another command's
  alone; every module that raises or shows a message is in that table or among those that serve none (`SERVES_NONE`), so a module new
  to the tree is red until it is named by one; and every name of the three a source writes where the reader accounts for no call — a site's,
  an alias's declaration's, the property a destructured name is given by, a property's value under one of the three names handing the call on's, a
  type's — is red naming the line: a call in a shape the reader cannot read. One the spec
  cannot read (a call, a concatenation, one branch of a conditional) is named with its row in the spec's `NAMED_BY_HAND`, by a
  piece that names a failure; a plain `Error` no
  user sees, or a success message, in `WITHOUT_ROW` with why (CLAUDE.md, Gotchas).
- Every user-visible change → `CHANGELOG.md` `## [Unreleased]`.
- **Two READMEs since 2026-12-07** (the user: "less technical term, only guide"): `README.md` is a short guide for users — what ships
  in the VSIX and shows on the Marketplace —, held to `package.json`'s commands and shortcuts by `readme.test.ts`'s last describe;
  `docs/REFERENCE.md` is the full text the README was, which every other reading of "README" in this file, in GOTCHAS.md, in BACKLOG
  and in the specs means (`.vscodeignore` keeps `docs/` out of the package). A message's Troubleshooting row, a setting's row, a number
  and the project tree go into `docs/REFERENCE.md`; the guide changes only where a user would see the difference.

## Testing

- Unit: vitest 5, `vitest.config.mts` with `include: ['src/test/unit/**/*.test.ts']` (mandatory —
  the default glob also picks up compiled `out/**/*.test.js`).
- A spec that reads a source parses it as TypeScript: `readme.test.ts` the sources, for the messages they raise or show (INFRA-8, INFRA-36);
  `fetchAndInsert.source.test.ts` `src/fetchAndInsert.ts`, for what the seam awaits between its step and its edit, which a run of the
  suite does not show (P2-189). Such a reading refuses a source it cannot read — a call it looks for, found no times or twice, or the two
  calls no longer in one function; for the seam's, a source that does not parse too (P2-372) — instead of answering "nothing found", which
  would be green; refused, it says which. Then the call is
  renamed in the spec with the seam, or the edit is kept where the step is — or the reading and its table are changed with the code.
  `ts.createSourceFile(file, text, ts.ScriptTarget.Latest)` sets no parent pointer in TypeScript 5.9.3 unless its fourth argument is
  `true` [executed 2026-12-01: an `await` and its operand without one when the argument is left out or `false`, with one when `true`],
  which a walk up from a node needs.
- The two download rows of Commands — `npm run test:ext` and the keybinding probe — restate what the deadline's message of
  `src/test/vscodeDownload.ts` says of a staged archive and of none, and `src/test/unit/claudeMd.test.ts` holds each row to the message,
  run (INFRA-120): the launcher's row is read for the kind of archive and the platform of each of the library's ways and for "removed" and
  "stages none"; the probe's row, for saying that the helper's message is its one message, saying what is removed — so it is since INFRA-20c.
  Red here where a fact the rows restate changes in the message without its row, or in a row without the message; a message reworded is red
  in the two specs that pin its sentences (`vscodeDownload.test.ts`, `keybindingProbe.test.ts`), and the row is changed with it.
  Since INFRA-204 the same spec holds the "ten minutes" of each row to the module: the minutes are `downloadDeadlineMs`, and a download
  that never ends is still going one millisecond short of them and has failed at them — `underDeadline` given no deadline, as the launcher
  and the probe give it none, under the fake clock. The minutes are read before "minutes" where the row's words say they are the
  download's — "a deadline of ten minutes", "after ten minutes when VS Code's download has not finished" —, so a row reworded is red until
  the reading is changed with it.
- Extension: mocha 10 (`import Mocha from 'mocha'`, `ui: 'tdd'`, `mocha.addFile`; every spec file is
  listed in `src/test/suite/index.ts`). A run in which the runner counted no test is red with
  `No extension test ran: the runner counted no test.` (P2-79): the count is the runner's `stats.tests`, read in `runMocha`, which
  `src/test/suite/suiteRun.test.ts` hands a runner of its own. A spec file that is not listed, or one listed that holds no spec, runs
  none while the others ran and fails nothing in that run — the first [executed 2026-12-02, VS Code 1.148.0], the second read —. The
  first is red at `npm run check` since INFRA-118: `src/test/unit/suiteListing.test.ts` reads the entry as TypeScript — a call of
  `addFile` it cannot read is refused — and holds it to the folder each way: every `*.test.ts` of `src/test/suite/`, at any depth, named
  under its own name — `addFile(path.resolve(__dirname, '<file>.js'))`, or with a folder of the folder between —, and every file the entry
  loads a spec file of the folder; and since INFRA-199 the entry is read for what a run loads: the body of `run()` is walked path by path,
  and a call of `addFile` that no path reaches — in a branch whose condition is a literal false, after a `return` — or after which no run
  takes the instance it adds to is refused by its line, as a file named twice for one run is by a count; a branch whose condition the
  reading cannot evaluate is taken either way, so one dead by `1 === 2` is not refused (the spec's header names what is not held).
  The second is red in the run since INFRA-198 (a human's decision of 2026-12-04): `runMocha` counts the tests that end by
  the `file` mocha's interface sets on each, and rejects a run in which a file it added ran none — `No extension test ran from <file>,
  which the suite's entry names.` —, per launch over that launch's files, so `workspaceFolder.test.js` is held in the second launch alone
  and every file the entry names over the two; `suiteRun.test.ts` hands it files of its own [executed 2026-12-06, macOS arm64: with
  `errorCause.test.ts`'s `suite` block made a function never called, `npm run test:ext` on 1.149.0 ended `381 passing` and red with that
  message for `errorCause.test.js`; the floor, 1.74.0 on v16.14.2, green with the count built]. A file of the list that is missing fails the run
  before a test ran (`Cannot find module …`) [executed, the same day and version] — red at `npm run check` since INFRA-118 too. A spec
  that starts a
  run of mocha of its own unbinds what the run left: mocha binds a listener to the process for each of `uncaughtException` and
  `unhandledRejection` per run, and a listener of a run that is over throws back what it is given, from inside the process's handler,
  which ends the process where nothing swallows it (a status of 7 in a plain Node). `dispose` removes both in the host of 1.74.0 and only
  the second in that of 1.148.0, which wraps a listener of `uncaughtException` given to `process.on` in one that swallows what it
  throws, so that a removal handed the listener unwrapped removes nothing; the spec removes what is bound after the run and was not
  before, and its last hook holds the process to what it held before its first [executed 2026-12-02, both versions]. `runTests` must
  pass a short `--user-data-dir` under `os.tmpdir()` (macOS 103-char socket limit). First run
  downloads VS Code (~372 MB) into `.vscode-test/`. A `suiteSetup` at the root of a spec file runs before the first test of the run,
  whichever file holds it [executed 2026-11-30, VS Code 1.148.0], and the profile's settings outlive a run: `pickProblem.test.ts`
  and `daily.test.ts` reset `leetcode.language` in one, as their specs read it from VS Code.
  A suite's `teardown` that both closes the editors and checks a setting closes them first (P2-65; in every spec file since P2-405): a failed check
  would else throw out of the teardown before the editors were closed, and the next suite finds the dirty untitled editor the one before
  typed into; and mocha runs a suite's hooks of one kind in the order they are registered and stops at the first that fails — `teardown` is
  `afterEach` there —, so a hook registered before the closing one throws first [executed 2026-12-03, macOS arm64, VS Code 1.149.0, a mocha
  10.8.2 of the suite's own through `runMocha`, with after-each hooks and with after-all ones: the next suite ran and read `y = 2\nx = 1\n`, and a
  failing hook kept the closing one from running; with the editors closed first, none; the floor suite green on 1.74.0].
  `src/test/unit/suiteTeardown.test.ts` reads every spec file of `src/test/suite` as TypeScript, at any depth (since P2-405, whose suite of
  `leetcode.workspaceFolder` in `newFile.test.ts` closed after its check; it now closes first and removes its folder in a `finally`, which a
  spec holds): red where a statement ahead of the closing writes a setting
  (`update('<key>', …)`) or checks one (`assert.…`), where the closing is made under a condition, a loop or a `try` (it reads as none), on any
  such teardown of a file, and on a suite of its table — eight, by file and title; `defaultMessages.test.ts`'s checks VS Code's own functions
  and writes no setting — whose teardown stops closing, writing or checking or that has a second hook writing or checking without closing; a
  suite that comes to have such a teardown is red until it is added to the table. Two suites that close and write and check nothing — of
  `leetcode.keepExamples` in `extension.test.ts` and the root of `acceptance.test.ts` — are not judged, by a human's decision (P2-405). Not seen: a hook whose function is handed over by name, written elsewhere; whether a statement awaits its call;
  a check that does not go through `assert`; a setting written with a key that is no string literal; a command run through an element
  access; a `return` or a `throw` ahead of the close (BACKLOG P2-406).
- A listener a unit spec puts on `process` for `unhandledRejection` or `uncaughtException` comes off by name in the `finally` of a `try` and in an
  `afterEach` (GOTCHAS.md, the bullet on a listener a unit spec puts on `unhandledRejection`): since INFRA-218
  `src/test/unit/unitListeners.test.ts` reads every TypeScript file of `src/test/unit/` — each `.ts`, at any depth — and is red unless the file
  takes it off by that name, `process.off` or `process.removeListener`, in both places, and red for one bound without a name; the files that put one
  on are a table's, `pickProblem.test.ts` alone — a spec that comes to put one on rightly is added to it.
- Floor: `npm run test:ext:floor` is the same suite on the oldest VS Code `engines.vscode` admits, which
  `src/test/vscodeVersion.ts` reads from `package.json`. Opt-in — a second download — in neither
  `npm run check` nor any other script of the package; CI runs it in a job of its own (INFRA-9a, INFRA-9b). Run it again when the floor moves (P2-3) and whenever `mocha` is bumped. A named
  version gets a `--user-data-dir` of its own (the launcher prints it), so it shares no profile — and no
  instance lock — with `npm run test:ext`. The launcher tells the suite the version it asked for
  (`extensionTestsEnv`), and the suite fails a run on any other VS Code.
- A spec that holds what a run of Python left beside a solution starts Python with `PYTHONDONTWRITEBYTECODE` and
  `PYTHONPYCACHEPREFIX` out of its environment, whatever the extension host or the vitest worker was started with (INFRA-72): two of
  `src/test/suite/runExamples.test.ts` (`bytecodeByDefault`, which puts each back as it was) and the two rows of
  `src/test/unit/text/pythonReads.test.ts` — the runner started as each command starts it; under Debug Examples a plain `python3` stands in
  for the debugger's interpreter (INFRA-74) —, which skip themselves where a plain `import` writes no bytecode either. [executed
  2026-12-01, macOS arm64, VS Code 1.148.0] With `PYTHONDONTWRITEBYTECODE=1` before `npm run test:ext` the two of the suite were green on a
  tree whose runner wrote the folder, and red once the wrapper was in.
- `src/test/unit/text/python.test.ts` has a real `python3` read the docstring `formatProblemContent` writes, where the machine has one
  (`describe.skipIf(!hasPython3)`, as `pythonReads.test.ts` asks; BACKLOG P2-13): `ast.parse` accepts the text of every row of its two tables
  (`BACKSLASHES`, `RUNS`), of its 36 generated runs (`generatedRuns()`) and of the header's fields with runs of quotes in them, and the docstring
  Python reads is the lines between `r"""` and `"""` — so the string ends where the extension closes it. The rows are read above the fixture's
  starter as `leetcode.makeRunnable` writes it (`runnableCode(code, [])`), for the starter as the crawler hands it over is refused whatever
  stands above it: its method's body is a line of spaces, `IndentationError: expected an indented block after function definition on line N`
  [executed 2026-12-02, macOS arm64, Python 3.10.20] — so a file over such a starter is Python's no earlier than its body; most captured
  Python3 starters end in that empty body —; the spec's control holds that refusal by the type and the first words of the message. A carriage
  return inside a line Python reads as a line break, in a field of the header as in a description handed on as it is. A NUL in a field of the
  header is dropped before it is written, in every kind of comment (P2-390, a human's decision; `src/test/unit/text/comments.test.ts` has a
  spec per language), and the spec's control is the same text with the NUL put back, which Python refuses (`ValueError: source code string
  cannot contain null bytes`); a description's is dropped by `htmlToText` first. [executed, the same day: `docstringText` returning its
  text — 9 red titles of the file, Python's among them; plain quotes for the raw docstring — 40, Python's three; a NUL dropped from the
  title — that one row alone, over the whole unit suite, the row as it was before P2-390 —. The extension suite: 317 passing, 2 pending, on
  VS Code 1.149.0]
- Tests tagged `KNOWN QUIRK (pinned, not endorsed)` pin current wrong behaviour; flip them on purpose
  when fixing the defect.
- A spec that starts a real child over a pipe and closes the reader's end reads the death and no errno [executed 2026-12-03, macOS arm64,
  Node v24.18.0, INFRA-153: the control of `hears a real pipe closed under a Node writing to it` (`src/test/unit/brokenOutput.test.ts`), its
  child started by a throwaway 54026 times]: with the reader gone, the kernel answered the child's write `EPIPE` in 53546 children and
  `ENOTCONN` (`errno: -57`) in 480 — none of 4938 run one at a time on an idle machine or beside ten busy loops, 175 of 24872 with eight writing
  at once, 305 of 24216 with eight at once and the unit suite running beside; the kernel's window between the two, not read — and every child
  ended alike: status 1, `throw er; // Unhandled 'error' event`, `Error: write E…`. Five red runs of that control are recorded before this,
  the message read twice: `write ENOTCONN` both times. So the control asks for the write's error (`writeErrorOf` in that file: the line
  `Error: write E…` of the report, which a red assertion prints). With another kernel not measured beyond `EPIPE`, which every green gate of
  CI on Linux has read; the job `windows` passed the gate with this control in it in CI runs 47114214272 and 47255356477, Node wording the
  line `Error: EPIPE: broken pipe, write` there (INFRA-185) — red at `writeErrorOf`'s line in three of that job's gates until then, the
  status line unreached. A red at the status alone is recorded once, by P2-383's record, and in no gate since: eleven clean gates of lane
  tooling on 2026-12-05 and ten of CI after the filing, and under a parent that destroyed its end of the pipe 0 to 2000 ms after the
  first chunk 60 children of 60 died with status 1 and `EPIPE` — closed as not seen again (INFRA-166).
- The compiler writes a JSON file into `out/` when a file of the program imports it — on one line, with spaces —, and not otherwise
  [executed 2026-12-02, `npm run compile`: `out/test/unit/responses/` held `live-list-page-skip100.json`, which `local.test.ts` imports, and
  none of the four pages no spec imported; all five once `src/test/unit/capturedList.ts` imported them]. So a module under `src/test/unit/` that
  imports captures loads in the extension suite too, from `out/`: `capturedDifficulties` there does — the difficulties of LeetCode's list as
  five captured pages give them, by id, and `capturedPaidOnly` since P2-379, whether LeetCode makes each Premium-only —, and
  `src/test/suite/pickProblem.test.ts` imports it (P2-298), as `newFile.test.ts` and `acceptance.test.ts` do since P2-380. The difficulty a
  spec writes for a fetched problem — the `question` of an answer to the problem query, a `LeetCodeProblem` — is the fixture's choice, which no
  spec has to hold to a capture (P2-397, a human's decision of 2026-12-04; one does and stays: `src/test/unit/text/comments.test.ts` spells
  the header of the captured problem 175); a list entry's is LeetCode's own wherever the captured pages hold its problem, as the lines naming
  P2-380 in the specs say. Reading a capture by
  eye, take one
  problem a command line (`git grep -o`): seventeen entries in one listing were misread once.

## Gotchas

The list of what was measured — in VS Code, in its extension API, in LeetCode's answers and in the tools the loop runs on, each with how it
was read — is a file of its own since 2026-12-03, moved bullet for bullet: @GOTCHAS.md beside this file (BACKLOG P2-38; a human's decision of
2026-11-30). Claude Code loads it with this one through that import [read 2026-12-03: its documentation, "CLAUDE.md imports"]; where a session
does not have it so, it reads the file before it writes a spec or reads an extension run. To change a bullet, that file is the one to edit —
never this section, which is the pointer alone and is held so by `src/test/unit/claudeMd.test.ts`. "CLAUDE.md, Gotchas", in a comment of a
source or in a record of BACKLOG, names that list, by the heading it had here.

## Autonomy rules (binding for every session, interactive or `/iterate`)

1. **Never push, publish, tag, release, or open PRs.** No `git push`, `vsce publish`,
   `npm publish`, `gh pr create`, `gh release`. A human does these. Enforced by
   `.claude/settings.json` deny rules + `.claude/hooks/block-outward-actions.js`.
2. **Never commit on `main`.** The loop works on branch `autonomy` (parallel lanes on
   `autonomy-<lane>`, merged into `autonomy` by `scripts/lanes.sh`); a human reviews and merges to `main`.
3. **Never bump `version`** in `package.json` and never edit the published CHANGELOG sections —
   only `## [Unreleased]`.
4. **Never delete, skip or weaken a test** to get green. Fix forward or park the item.
5. **No new runtime dependencies** without a human decision (devDependencies are fine).
6. **Never destroy unknown work**: no `git reset --hard`, `git clean`, `git checkout -- .`, or stash
   on a tree you did not dirty. Park your own WIP on `wip/<item-id>`, never in `git stash`.
7. **Do not modify the guardrails**: `.claude/settings.json`, `.claude/hooks/**`, `scripts/loop.sh`,
   `scripts/lanes.sh`, `scripts/lanes.conf`, and this section. Propose changes in `BACKLOG.md` as "needs human".
8. **One backlog item per iteration**, ≤ ~400 changed lines, every change independently reviewed.
9. Unit tests are offline. The only network the loop uses is the npm registry and VS Code download.

## The loop

- One step: `/iterate` · `/iterate P0-4` · `/iterate status` (skill: `.claude/skills/iterate/SKILL.md`).
- Unattended: `scripts/loop.sh` (fresh `claude -p` per iteration, `dontAsk` allowlist, stops on
  `NOTHING_TO_DO`, repeated failures, or the iteration cap). Logs: `.claude/loop/logs/`.
- Parallel: `scripts/lanes.sh run` — one worktree per lane in `../leetcode-extension-lanes/<lane>`, lane
  items in `scripts/lanes.conf`, rounds of `LANE_ROUND_ITERS` iterations, then each lane is merged into
  `autonomy` behind `npm run check` + `npm run test:ext`. `scripts/lanes.sh status` shows open,
  blocked and unassigned items. In lane mode `/iterate` sees `LOOP_ITEMS` / `LOOP_LANE`.
- Reviewer subagent: `.claude/agents/loop-reviewer.md`.
- The records of Done items are history and stay as written: a pointer to an item a later split renamed is not rewritten (P2-78).
- Backlog format: `### [ ] P0-3 · Title \`S\`` + **Why:** / **Done when:** / **Notes:** /
  **Attempts:**. Status `[ ]` Ready · `[~]` In progress · `[x]` Done · `[!]` Blocked.
  Sizes `S` ≤ ~100 lines, `M` ≤ ~300, `L` must be split.
