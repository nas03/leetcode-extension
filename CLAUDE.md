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
| `npm run test:ext` | Extension tests in a downloaded VS Code via `@vscode/test-electron`. The download has a deadline of ten minutes, the floor run's too (`src/test/vscodeDownload.ts`): past it the run fails with a message, and the archive the library staged is removed where it stages one — a zip off Windows, on macOS; a `.tar.gz`, on Linux, is streamed into `tar` and a zip on Windows is read into memory, so neither stages a file, and the message says so (INFRA-38). Since INFRA-20b the library stages that archive in a temporary folder of the run's own — `TMPDIR` names it for the call's duration, `os.tmpdir()` reading the variable at each call [executed 2026-12-03, Node v24.18.0, macOS; not run on Linux's Node 22, where the unit spec runs in CI] —, which goes whole when the call is over, so that no run touches another's archive in the temporary folder the runs share, and the sweep by name of INFRA-18 is gone from the launcher; and the folders a run that is gone left — `download-<pid>-…` under the cache and under the temporary folder, behind a SIGKILL or a failed removal — are removed by the next run, by the pid in the name where no process has it [executed 2026-12-03, macOS arm64, the library's own download of 1.74.0 through the helper, by a throwaway spec since removed: the archive was seen growing to 123,893,025 bytes in `<the temporary folder>/download-<pid>-…/vscode-test-<ms>.zip`, and after the call, which answered in 18.7 s, the folder the runs share held no archive and no folder of a run]. A download goes into a folder of the run's own under `.vscode-test` and the install is moved into place by one rename once the library has it complete (INFRA-20a): the lanes share that folder, and the library removes the folder of an install at the start of every attempt and marks it complete when its own ends, so two runs that downloaded one build into it together each removed what the other wrote; the library is now asked first for the version it resolved — stopped by a reporter of the helper's at its first report, before it looks in the cache —, given the cache itself only where the cache holds that install complete, and given a folder of the run's own otherwise, removed with all it holds when the call did not finish — where the library is still writing into it then, that removal can fail, is named as `left …: remove it by hand` and the writing goes on until it ends [executed 2026-12-03, macOS, a stand-in for the library's `unzip`, a child the launcher's exit does not end, writing into the folder while `rmSync` removed it: `ENOTEMPTY`, `unzip` on to its end; the next run's sweep removes what is left, INFRA-20b] — [executed 2026-12-03, macOS arm64, the library's own download of 1.74.0 — 118 MB — by a throwaway spec, since the shared cache was not to be emptied: two calls started together against an empty cache under the temporary folder answered in 64 s with the same executable in the cache, the cache holding the one folder of the install — 1086 files, whose `bin/code --version` printed `1.74.0 / 5235c6bb…` — and none of a run; asked again, both were answered from the cache in 4 ms; `npm run test:ext` and the floor run on the shared cache as it was: `Found existing install`, no download]. Runs that start together on one build download it each — the second road of INFRA-20's Done when, a decision to ratify —, and the keybinding probe's copy of the helper still extracts into the cache (INFRA-20c). So it is when SIGINT, SIGTERM or SIGHUP comes during the download, after which the launcher ends as the signal would have (INFRA-21; [executed 2026-12-02, macOS] a download of 1.74.0 interrupted after 6 s: exit 130, no `vscode-test-*.zip` left — without the listener, the 23 MB it had staged stayed). Its stdout or stderr failing — a pipe into `head` closed — is an interrupt too: the VS Code it started is ended, and it exits 1 — 130 during the download, whose handler takes it (INFRA-10; see Gotchas; [executed 2026-12-02, macOS, VS Code 1.149.0] VS Code took the signal in at once to 1.3 s in four states — a stall was not seen, INFRA-146; nor with `files.hotExit` `off` in the second launch's own profile and a file of its folder typed dirty — and an untitled document typed into, which the API still reads clean (Gotchas) —: VS Code closed in 1.1 to 1.6 s on the signal, on the suite's end and on `workbench.action.quit` alike, that no prompt was shown being read from its exit and not seen [executed 2026-12-02, macOS, VS Code 1.149.0, seven runs, one's time lost; 1.74.0, the signal alone, one run: 1.0 s], so no second emit was built then, INFRA-151). Since INFRA-159 one is: `interruptRun` emits SIGINT again 5 s after its interrupt where the launcher still runs — a main process that does not take the signal held the launcher for ever [executed 2026-12-03, macOS arm64, VS Code 1.149.0, the integrator's run: the main process stopped and the launcher's output closed, the launcher ran 90 s on, VS Code's eight processes with it] —, which is a second Ctrl+C, the library's forceful close. [executed 2026-12-03, macOS arm64, VS Code 1.149.0, a throwaway since removed: the compiled module around the library's own `runTests`, the real VS Code started through a wrapper that named its main process, then stopped] In the first launch, stopped 3 s after the suite's first line and SIGTERM sent to the launcher: `Closing VS Code gracefully. Press Ctrl+C to force close.`, this module's line on stderr 5.0 s on, `Closing VS Code forcefully.`, `Exit code: SIGKILL`, the launcher status 1 at 5.16 s, the main process gone, twice. In the second launch, its main process stopped 600 ms after it started: the same lines, status 1 at 5.08 s, that launch's folder and its profile gone and the first launch's profile kept, as every run keeps it. Stopped at its birth instead, the main process died of the first SIGINT alone — `Exit code: SIGINT`, status 1 in 4 ms —: no handler was installed yet. Left by the forceful close, VS Code's own: `vscode-git-*.sock` in the temporary folder, five after two killed instances. Not counted: the helpers of a killed VS Code, `ps` being none of the loop's — the library's script kills each child first, as its text is read. Not SIGINT alone since INFRA-152: a SIGTERM or SIGHUP while a launch runs is an interrupt too (`interruptWhenSignalled`, around each of the launcher's two `runTests`) — the SIGINT the library answers is emitted, so its VS Code is closed, gracefully and on a second one forcefully, and the launcher exits 1 — [executed 2026-12-03, macOS arm64, VS Code 1.149.0; a throwaway under vitest sending each signal to the launcher once the second launch's suite had printed its line: 1.3 s to status 1, `Closing VS Code gracefully`, VS Code's `Exit code: 0`, that launch's folder and profile gone, one helper process of its VS Code gone within 3.5 s] — each sent to the launcher alone, its output intact. A terminal's closing sends SIGHUP as it takes the output away, and the library's graceful close prints a line: the failed write is INFRA-10's interrupt, a second SIGINT, so at once the forceful close [read, not run] — VS Code killed, not asked; the launch then rejects and the folder, the profile and the status go the same way. Before it, [executed, the same driver] SIGTERM there ended the launcher in 0.1 s with the signal, its folder and its profile stayed, and its VS Code — 9 processes — went on with no one reading it and was gone 4.5 s later. Between the launches the signals are Node's default still: nothing is to remove there. Not run: other platforms, a second SIGTERM or SIGHUP (that the forceful close follows is the library's, read). The floor was run since INFRA-159, with the second signal built: 343 passing, 3 pending, then 1 passing, exit 0. Once the suite passed, the launcher starts the same VS Code a second time, with a temporary folder open and a fresh profile of its own (both removed after — on the launcher's exit too: the test library ends the launcher itself, past the launch's `finally`, once it has handled an interrupt and VS Code has closed with 0, and `removedOnExit` (`src/test/brokenOutput.ts`) removes them there; INFRA-146), for the one spec that needs a folder, `src/test/suite/workspaceFolder.test.ts` (P2-36); the floor run does the same. |
| `npm run test:ext:floor` | The same extension tests on the oldest VS Code `package.json` declares (`engines.vscode`, read from it at run time; 1.74.0 today): `node ./out/test/runTest.js --floor`. Outside `npm run check` — a second download (118 MB for 1.74.0) into `.vscode-test/` — and in CI, in a job of its own on Node 22 (INFRA-9a, INFRA-9b). Its result so far: it passed on macOS arm64 [executed 2026-11-30], and in CI on `ubuntu-latest` (Node 22): run 46397000907, on `autonomy` @ e165ef6 (2026-11-30), printed `Extension tests on VS Code 1.74.0 (v16.14.2).` and `163 passing` (INFRA-9b) — the suite's count on that day, which grows with the suite (INFRA-9a). |
| `npx vsce ls` | Files that would ship in the VSIX: the five root files and `out/extension.js` (P2-1). `package.json`'s `"vsce": { "dependencies": false }` keeps vsce's package command from adding `node_modules`; `vsce ls` does not read it, and `node_modules/**` in `.vscodeignore` keeps its listing the same. |
| `npm run package` | Build a `.vsix` locally (allowed); `-- --out "$TMPDIR/x.vsix"` leaves none in the worktree, which nothing allowlisted cleans. `npm run publish` is **human-only**. |
| `node scripts/test/hook.test.js` | Table test for the push/publish guard hook. |
| `node scripts/test/keybinding.test.js` | With `--floor` it runs on the oldest VS Code `engines.vscode` admits, the launcher's `vscodeVersion` read from `out/test/vscodeVersion.js` (compile first), and fails before any check on another version (INFRA-23); without it on the newest. Starts the downloaded VS Code twice (real windows, about a minute [executed 2026-12-01, macOS arm64: 44 s on 1.148.0, 45 s on 1.74.0, since INFRA-50's four more chords; about 54 s on 1.148.0 and 54 s to 55 s on 1.74.0 since INFRA-51's three more places; 62 s on 1.148.0 with the manifest's one first key since INFRA-110, in a session where the run with its `down` dropped took 61 s — the key is not the difference —; 82 s and 84 s with two first keys, a manifest for those runs alone]) and reads from VS Code's own keybinding log what a focused editor, the Explorer, a panel and a terminal do with each chord in `package.json` — with VS Code's own keybindings and with the extension. It exits 1 when a check fails, controls included — e.g. when VS Code binds a chord's first key itself, when a chord it judges does not run its command, or when, with the extension, `cmd+d` / `ctrl+d` is no longer Add Selection To Next Find Match. Without the extension the first key is also pressed where VS Code's default bindings are at their narrowest — with the suggest widget and the find widget open, in snippet mode, in a Python file, in a notebook in command mode — its list of cells focused, a cell focused and its editor not (`CONTEXTS` in the script; the notebook opened by Quick Open, INFRA-26; the page says command mode since INFRA-68b, where it said the focus was in the notebook, which edit mode, a cell's editor focused, satisfies too, and Escape is read there: `list.clear` under `listFocus`, as in the Explorer) —, and in a notebook in edit mode, the editor of a cell focused (since INFRA-126: reached from command mode by Enter, a key of VS Code's own, which runs `notebook.cell.edit` — `when: notebookCellListFocused && notebookEditable && !inputFocus` on 1.74.0, `notebookCellListFocused && !editorHoverFocused && !inputFocus && !notebookOutputInputFocused` on 1.149.0 —; the page sees the editor of a cell — the focus on a native edit context in 1.149.0 and on a hidden textarea in 1.74.0, inside `.cell-editor-container .monaco-editor` — and Escape runs `notebook.cell.quitEdit` under `notebookEditorFocused`, its command held too (`leftTo`); where Quick Open opened the notebook with a cell's editor focused — once on 1.149.0, reopened after it was closed in edit mode —, `FOCUS_NOTEBOOK` gives the list the focus first, as for command mode) — and must be bound to nothing there; a state the probe does not get to fails the check; with the extension each first key must start its chord in those six states (INFRA-27: the Escape read for the state is the one after another that ends the chord) where a chord on it applies — since INFRA-122 by its `when` clause as the probe reads it, by one key (`applyingIn`, through `outsideEditors`): in the two states that have the focus in no editor, the find widget's input and the notebook's list of cells (`noEditor`), a chord that holds `editorTextFocus` does not apply, so a first key that only such chords have is not pressed there and a line of the run says so for it (`leftOut`), where every other first key — the manifest's one, by its six chords of `!terminalFocus` — is pressed in each state and starts a chord there as before [executed 2026-12-02, macOS, a throwaway chord on `alt+cmd+u` with `when: editorTextFocus`: before, 2 FAIL on 1.149.0, `alt+cmd+u is bound to nothing` with the find widget open and with the notebook in command mode; after, both PASS on 1.149.0 and 1.74.0, the key not pressed in either]. Edit mode [executed 2026-12-03, macOS, 1.149.0 and 1.74.0, both passes, with and without a throwaway second first key on 1.149.0: alt+cmd+j is bound to nothing there and with the extension starts a chord there; in five of eleven runs a toast was up in the pass without the extension — the one that recommends the Python extension, up from the state of the Python file — and the Escape read for the state ran `notifications.hideToasts`: the key passed at the second attempt four times and at the third once (INFRA-111); since INFRA-127 the toasts are closed before the key]. Each distinct first key is pressed in a state reached for it alone and — where the state has an undo, as "a Python file open" has — the state is undone after the key (`reachAndPress`, INFRA-110): reached once per key and undone once per state, a second first key was pressed in the probe's own file. In the Explorer `down` is pressed after "File: Focus on Files Explorer" (it opens no file): the key's Escape clears the list, and the command alone gives no row the focus again, so a second key's Escape was bound to nothing. The manifest's one first key shows neither — only a run with two does, and that passed in every state on both versions; a unit spec holds the order and that both passes go through the helper, and — since INFRA-123, each of the three loops in its slice of the script's text — what its judge reads of a key: with the extension `startedIn` (INFRA-68a's spec for VIEWS, INFRA-122's for CONTEXTS), without it `seenIn` and the log's having the key bound to no command and no chord. Since INFRA-51 also with the file tree of the Explorer and with the Output panel focused (`VIEWS`), where six chords apply as well (`when: !terminalFocus`), and bound to nothing there as above — the instance without the extension opens the folder of the probe's files, since with none the Explorer has no file tree. Since INFRA-68a the same two places are pressed with the extension too, after the chords and before the terminal: the first key of each chord whose `when` clause asks for no editor's focus (`outsideEditors`: the six that hold `!terminalFocus`; of the three that hold `editorTextFocus` nothing is pressed there, and whether such a chord starts none outside an editor is not held) is pressed in each place through `reachAndPress` and must start a chord there — `startedIn`: the log and the status bar see it, the page sees the focus there, and in the Explorer the Escape after the one that ends the chord runs `list.clear` —, and no second key is pressed there [executed 2026-12-02, macOS, 1.148.0 and 1.74.0: both PASS; with a throwaway chord on a second first key, one that holds `editorTextFocus` is not pressed there and one that holds `!terminalFocus` is and starts in both]. Since INFRA-68b `VIEWS` has a third place, the Command Palette open on its input: reached by F1 — one that does not open within 5 s is an error naming the wait —, pressed in both passes, and seen by the page alone, for on 1.74.0 Escape closes the palette and leaves the keybinding log no line, where 1.148.0 ran `workbench.action.closeQuickOpen` under `inQuickOpen` [executed 2026-12-02, macOS, both versions: bound to nothing without the extension, a chord started with it]. Since INFRA-125 `VIEWS` has a fourth place, the Problems view with a problem listed and its row focused (`reachProblems`): `launch` writes `probe.js`, one line that is no JavaScript; "Problems: Focus on Problems View" opens the view first — with no problem listed, that leaves the focus outside the list: on the view's message on 1.74.0, on the workbench's own container on 1.149.0 —, Quick Open opens the file, the view's row of its problem is waited for (30 s at most: the problem is the TypeScript server's), the list takes the focus from the page and `down` gives the file's row it; pressed in both passes and left as it was — the file closed by "View: Revert and Close Editor", which takes its problem from the view, and probe.txt the active tab again, or an error says so —; the page says the list has the focus with a row focused, and Escape runs `list.clear`, as in the Explorer [executed 2026-12-03, macOS, 1.149.0 and 1.74.0, both passes: all checks passed; the problem listed about half a second after the file opened]. Each wait of the reach that runs out is an error naming it. With the extension the tab before the reach is the one the chords' undo brought back, said there and not held — probe.txt in every run so far —; were it another, the undo ends the run by an error that names the tab. The palette is not used right after Quick Open there: [executed 2026-12-03, macOS, 1.74.0, a throwaway with the command after Quick Open] the palette read ">" in its input 5 s on and its first row was another command's — whether Quick Open's widget, still up, answered its wait for a quick input, and where the title went, was not read. A check of its own fails a run in which no chord applies outside an editor, which would press nothing there and pass on that alone. Not run on Linux or Windows. A terminal is where no chord starts: without the extension the first key is pressed there once and what VS Code did with it is reported, not held to nothing — a binding VS Code had for it there would not be shadowed —; with the extension it is pressed there last and must start no chord. The page alone says the terminal had the focus, for from a terminal Escape leaves no line the probe reads; the terminal's own element of keys is waited for, 30 s at most — a terminal that does not open is an error naming the wait, not a check failed for a state not got to. What VS Code resolves the key to is all that is read there: whether the shell gets it is not measured. In a terminal alone (INFRA-130) a key with no "Received keydown" line is read from the soft dispatch the terminal asks of VS Code's keybinding service — on Linux in CI ctrl+alt+j was logged so and no other way, `| Resolving ctrl+alt+[KeyJ]`, `\ No keybinding entries.` (run 46779746558), and the run ended in `resolve`'s error —, its line naming the key by its scan code (`dispatchedKey`, `softDispatchOf`), and its detail says so; a key no line names there is reported as not dispatched by that service, the terminal's own, and the run goes on; anywhere else either stays `resolve`'s error (`unresolvedKey`), which for a key resolved in a soft dispatch alone says so. A key from the desktop in a terminal is read the same way (`strayKeys` with `soft`, INFRA-132): a soft dispatch no "Received keydown" line follows, of a key named by its scan code that the probe did not press, makes a failed check `DISTURBED` — on a fake log alone; and a chord-mode line (`alt+meta+[KeyJ],meta+[KeyL]` on 1.148.0, `meta+[KeyL] chorded from alt+meta+[KeyJ]` on 1.74.0) names the key it resolves. Linux's next CI run is the first to read it (INFRA-131). Measured on macOS with 1.74.0 and 1.148.0: `alt+cmd+j` is bound to nothing in all three and starts no chord in a terminal (INFRA-51). In CI on 1.148.0, `ctrl+alt+j` (INFRA-63; README's "Keyboard Shortcut" says the same): on Windows every check of the probe passed — 104 of 104, 76 without the extension and 28 with it, the run read by a human (INFRA-114's record: run 46778249713) —; on Linux, without the extension, it is bound to nothing in a plain editor, in the five states of `CONTEXTS`, in the Explorer and in the Output panel (INFRA-130's record: run 46779746558, which ended in an error at the terminal, before the pass with the extension), and with the extension — two runs taken before the notebook, the Explorer and the panel were pressed (INFRA-9b's record: run 46393184545, with one chord, its control `alt+l` failing, and run 46397000907, with seven) — it left `ctrl+d` to Add Selection To Next Find Match in both, and in the second started each of the seven chords of the day — six in an editor, the daily one with no editor focused, as its state in `SHOWN` had it —, three of which ran their commands; not measured on Linux: a terminal, the six states with the extension, and six of the nine chords run (INFRA-121). For an open widget the probe knows the state from VS Code's log — after the key, Escape is bound to the command that leaves it — not from the page, which a covered window does not render; which file is active and where the focus is, it reads from the page's attributes. It needs Node 22 or later (a global `WebSocket`), refuses a missing `out/extension.js`, fails after 30 s when a window stops answering instead of hanging and after ten minutes when VS Code's download has not finished (`DOWNLOAD_DEADLINE`; where `@vscode/test-electron` stages an archive — a zip, on macOS — it is removed, and where it stages none, on Linux and on Windows, the message says so: INFRA-38), and on Ctrl+C (SIGINT, SIGTERM, SIGHUP) ends its instances and removes their profiles, and the archive a download in progress staged (INFRA-21); a failed write to its own stdout or stderr — a run piped into `head`, whose reader leaves while the first instance runs its first checks — is taken as Ctrl+C is, through the same `endRun`: nothing more is started, the instances are closed and their profiles removed, and the script ends with 130; the archive a download on its way staged is not removed, as a signal removes it (INFRA-157). (INFRA-150; before, the error had no listener, the script died of it and the profile stayed. [executed 2026-12-02, macOS arm64, VS Code 1.149.0, Node v24.22.3] `node scripts/test/keybinding.test.js 2>&1 | head -3`: `head` left at 5.6 s, the script ended 2.6 s later, and the temporary folder held no new `vsc-kb-*` after either of two runs — that no process stayed was not read, `ps` being denied to the loop; a profile goes only once its instance has exited); before its first check it switches on VS Code's keybinding log from the Command Palette — Enter only once the palette's first row is that command — and proves the log with a key: a start where no key is logged is reported as `AGAIN` and tried again, three attempts in all, and one that never gets there ends the run as not ready, with no check read; for a key it reads that key's own lines of the log, not those of a keystroke from the desktop logged after it; with the extension a chord counts as run only when the probe sees what its command shows (`SHOWN` in the script) — a QuickPick, for the two list commands; the message of the daily command, of the two link commands and of Show Hints, in a window with no editor and no code editor focused, where each reports before it asks LeetCode, opens a browser or writes the clipboard: brought about with `View: Close All Editors`, undone after the chord, and the last key is pressed only once the probe sees that state and no message of the command's up already — what VS Code announced to assistive technology is emptied first, for it stays until another message replaces it and the two link commands show the same text (INFRA-50), and every toast is closed with "Notifications: Clear All Notifications" before the state is reached, as 1.74.0 keeps an info toast up to 15 s (INFRA-140) — a state not seen names what was missing, and a command not seen says when the window lacked the desktop's focus; since INFRA-127 the same command closes every toast before the key in each list state too — the notebook's command mode and edit mode, the Explorer's file tree and the Problems view —, after the state's reach and at every attempt (`clear` of a state of `CONTEXTS` or `VIEWS`, run by `reachAndPress`; a spec holds the order and the four states): with a toast up, Escape ran `notifications.hideToasts` — read with the Explorer's tree focused on 1.148.0 (INFRA-51's mutant) and with the editor of a cell focused on both versions (INFRA-126) — where those checks read `list.clear` or `notebook.cell.quitEdit`, and the state was "not got to" until an attempt's Escape had hidden it; in the notebook's command mode and in the Problems view the command was not read, the binding being the Explorer's. [read 2026-12-03, macOS, the palette of 1.149.0 and 1.74.0 for "Notification"] Neither lists "Hide Notification Toasts", so the palette's command that closes every toast is "Clear All". [executed 2026-12-03, macOS, 1.149.0 and 1.74.0, with and without the extension, the page read around the step in one run of each] Without the extension the toast that recommends the Python extension was up after the reach of each notebook state — in edit mode again —, and with it the page held none before the step; after the command it held none in either pass, the focus was back on the list with its row focused or on the editor of the cell, and no check line that can say it told of a later attempt; the message of `LeetCode: Refresh Problem List` that LeetCode cannot be reached, in the instance the probe starts with `HTTP_PROXY`, `http_proxy`, `HTTPS_PROXY` and `https_proxy` naming a port of 127.0.0.1 that nothing listens on — no command in it can ask LeetCode —, the message naming that port and the probe reading it (INFRA-50; that the bundled axios honours the variable is pinned by the unit spec). A chord for any other command — Run Examples and Debug Examples today — gets no further than its first key — its last key runs a command that may open a browser, write the clipboard or start a program — and is reported as `SKIP`, never `PASS`; a key of a chord that starts no chord ends it there — the keys after it, which alone would run what VS Code binds them to, are not pressed, and the check names that key (`pressChord`, INFRA-24); a run that judges no chord fails. A check that fails while a key the probe did not press came in among the keys it read — a keystroke from the desktop, which ends a chord — prints `DISTURBED` instead of `FAIL`, names that key, and the run exits 1 asking to be run again (INFRA-30) — each key of a chord read from where the key before it stopped (`end`, INFRA-113a); a real keystroke from another app is not measured yet (INFRA-113b, needs a person at an unlocked desktop); with the extension the probe waits, 30 s at most, until a chord's first key starts a chord before its first check (INFRA-29), and without it, 30 s at most too, until `cmd+k` / `ctrl+k` in a markdown file it opens by Quick Open and closes after (`probe.md`) starts the chord of a binding the log names as a built-in extension's (`builtInsRegistered`, INFRA-112; at the first press on both versions, macOS) — the 3 s it slept before are gone. Not part of `npm run check`; CI runs it after the extension tests, the only run it gets on Linux; `src/test/unit/keybindingProbe.test.ts` tries its deadlines, its download's included, its refusals, its start, the palette's row and its reading of the log without a VS Code, holds `SHOWN` to commands the manifest contributes — every chord pressed to the end but those of two, each named —, each message to its command, `CONTEXTS` to its six states — and edit mode's reach in its order, its proof, the page's reading, Escape's command and key, and its undo (INFRA-126) —, `reachAndPress` to its order of reach, key and undo (INFRA-110) and to pressing a key again in its state reached anew, three attempts at most, when the probe did not get there — the last attempt judged, the detail naming each miss (INFRA-111: on 1.74.0 a completion provider registered late re-runs the suggest list) and to judging each key once it was read and its state left, so a later key's read that throws loses no check line of the keys before it (INFRA-76), and `VIEWS` and `TERMINAL` to their places — the commands run, or the key that opens the palette; the elements given the key; the terminal's wait and its error, and the palette's —, the Problems view's file, its reach in its order, the error of each of its waits and its undo —, a state not got to being no pass; and since INFRA-150 a failed write of the probe's output: the script started from a repository where its stand-in for the library writes one line into a pipe nobody reads ends with 130 from either stream though what it waits for never answers, `endRun` closes each instance that runs before it exits and refuses a launch asked for after, and `endWhenOutputFails` ends the run on the first failed write alone. |
| `.github/workflows/ci.yml` | CI on every push, pull request and manual dispatch: Node 22 + 24 on `ubuntu-latest` — `npm ci`, `npm run check`, `xvfb-run -a npm run test:ext`, then `xvfb-run -a node scripts/test/keybinding.test.js` (the keybinding probe, which reuses the VS Code build in `.vscode-test/`; its control key for "unbound" is `alt+l` on macOS, `ctrl+shift+alt+x` on Linux (bound to nothing in CI on `ubuntu-latest`, INFRA-9b) and `alt+y` on Windows — no key with Ctrl+Alt, which is AltGr on several keyboard layouts there; chosen from the defaults (INFRA-52), bound to nothing in CI on `windows-latest` as well (INFRA-114's record)); a job of its own, `floor`, on Node 22 runs `npm ci`, `npm run compile` and `xvfb-run -a npm run test:ext:floor` (the same suite on the oldest VS Code the manifest declares; no failed step of the matrix jobs skips it; its Linux result: green in CI run 46397000907 (`autonomy` @ e165ef6, 2026-11-30), `163 passing` on VS Code 1.74.0 — the suite's count on that day —, INFRA-9b); a job of its own, `windows`, on Node 22 and `windows-latest` runs `npm ci`, `npm run check`, `npm run test:ext` and `node scripts/test/keybinding.test.js` — the gate, the extension tests and the probe, with no virtual display (the probe's step: a human's decision of 2026-12-01, INFRA-61; the two before it: a human's decision of 2026-12-01, INFRA-64 — until then neither had run on Windows, and what they do there is a human's to read from the job's first result, after a push); the probe's first result there was read by a human, into INFRA-114's record — 104 PASS, `all checks passed; 2 chord(s) not pressed to the end`, on VS Code 1.148.0 (run 46778249713); INFRA-61's own record has none of its lines; each caches `.vscode-test/` by the VS Code build it holds (INFRA-12c): after its compile each job runs INFRA-12b's step — `node out/test/ciVersions.js`, with `floor` in the floor job (INFRA-124) —, restores the build with `actions/cache/restore` under the key `vscode-test-<OS>-<version>` and by that key alone, with no `restore-keys`, before its tests, and saves it with `actions/cache/save` under the same key after its last step to need the build — whatever the tests said (`if: always() && !cancelled()`), not for a build it restored (`cache-hit`) and only where the step before, in bash, found `is-complete` in the build's folder, `.vscode-test/vscode-*-<version>/is-complete`, the file @vscode/test-electron writes once a build is whole, so that a download that failed or was cut off is never cached; none of that has run on GitHub, its first run being a human's to read; a job gives up after 30 minutes, and a newer push to the same ref cancels the run in progress. Only a human can push or read a run; `src/test/unit/ciWorkflow.test.ts` checks the file locally, and every workflow file for a job timeout, for the npm scripts it calls and, since INFRA-65, for `actions/checkout` as the first step of each job that runs steps (without it `npm ci` finds no lockfile there, and until INFRA-65 no spec turned red; a job that only calls a reusable workflow is asked none of the three, and one with no step at all is named); since INFRA-66 the jobs `ci`, `floor` and `windows` of `ci.yml` are asked for in a spec of their own — a job renamed or removed is red by name, and each spec that reads it is skipped with that as its reason, never passed (until then the file did not load, `Tests no tests`, one `TypeError` in place of every verdict); since INFRA-64 one of them reads the Windows job's commands in order and alone — five since INFRA-12c, `node out/test/ciVersions.js` among them; no `xvfb-run`; the check of the build's script left out — and that the steps of its gate and of its tests can fail the job; since INFRA-12c three more read each job's cache of the build — the step that names it after the compile and able to fail the job, the key that names it, the restore before the tests and the save after the last step to need it by the key alone, the save's condition whole, and the check's condition, shell, version and folder; since INFRA-12e that spec holds the three jobs to one script and refuses the check a folder of its own to run from too, and two more read it: one runs the `ci` job's script by bash as the step runs it — the runner's options as remembered, offline; in a folder of the spec's own, with `GITHUB_OUTPUT` naming a file and `BUILD` the version — and asks `complete=true` of a complete build and of a build of another platform, `complete=false` of one cut off, one of another version alone and of no folder of builds at all, the spec pending where there is no bash [executed 2026-12-03, macOS alone: not by the bash of Git for Windows, nor the ubuntu runner's — INFRA-172]; the other reads the marker's name, the cache folder's and the build folder's from the library's own `out/download.js`, which the step does not import. Since INFRA-129 every workflow file is read for no `run` step that would run by a `shell` other than the keyword `bash` or from a `working-directory` — said on the step or in the `run` defaults of its job or of its workflow, the nearest alone counting (`anotherShellOrFolder`, two tables in a describe of its own; `env:` and `timeout-minutes` are not refused, the item's decision): a shell of a step's own ends the step as it ends, so a failed command passes where another follows it; the three checks of the build name `bash`. What the runner does with a `shell` is its documentation, as remembered — nothing of it ran. A second spec of the same item fails on a YAML merge key (`<<:`) anywhere in a workflow file (`mergeKeysIn`, a describe of its own): the parser here leaves it a key named `<<`, where an alias alone is resolved, so what it merges would be read by no spec. |

## Layout

```
src/extension.ts        activate(): one crawler for every command; keepExamples() reads `leetcode.keepExamples`, showHeader() `leetcode.showHeader`, makeRunnable() `leetcode.makeRunnable` (P1-5c); cacheTtlMinutes() `leetcode.cacheTtlMinutes` (P1-8a); globalState(): the activation's `globalState`, kept for the suite, which VS Code gives no context (P0-10c)
src/pickProblem.ts      pickProblem(crawler, deps): the list of "LeetCode: Fetch Problem", which New Problem File shows too — the rows of a search
                        typed with a difficulty prefix stay listed whatever is typed (`alwaysShow`, P1-3), until the next search answers
                        or the prefix is typed away, which leaves them to VS Code's filter at once (P2-295) —
                        Enter before that fetches the focused row (P2-86, the loop's decision) —; before anything is typed the
                        favourites are listed with the title, the difficulty and whether LeetCode makes the problem Premium-only that
                        the kept problem list holds for each slug (`favouritesAsListed`, `src/favourites.ts`; the crawler's
                        `keptProblemList()`, P2-122, P2-55), as they were kept where it does not hold it; a row's `description` says
                        `(Premium)` of a Premium-only problem beside the difficulty, in plain text — of a favourite as kept, nothing
                        — (P2-55, a human's decision); while a search waits for LeetCode's problem list — the crawler keeps none
                        (`keepsProblemList()`): the first search of a day downloads it, so does a search once the list is a day old, and a
                        search asked while a refresh with nothing kept is on its way shares that download (P2-369: the row's detail names
                        the first alone, a human's to reword) —, one row under the rows shown,
                        `Downloading LeetCode's problem list`, says so from the moment the search is asked until it answers: the
                        favourites stay above it — those VS Code's filter still lists — and pickable, a failed search's row gives way to
                        it, it stays through a click on a star and while a newer search waits, and Enter on it closes the list (P2-49) — as the
                        command sets them; under typed text that the row's label holds VS Code lists the row among the favourites that match by
                        its own match, above some, and a later keystroke puts the focus on it where it is listed first (BACKLOG P2-368, pinned,
                        a human's decision pending; P2-410);
                        pickAndFetchProblem(crawler, deps): reads the editor first (none: the message, no list), then the language from the
                        setting `leetcode.language` and that document (a value naming none: the message, no list), then fetchAndInsert,
                        which asks for the problem in that language (P1-1d)
src/languageSetting.ts   languageSetting(): the value VS Code holds for `leetcode.language` — the reader a command falls back to
                        (`deps.languageSetting`); the crawler reads no setting of the language: a command chooses and asks (P1-1d)
src/pickedProblem.ts    pickedProblem(entry): what the list hands over on a pick — LeetCode's number, the title and
                        LeetCode's own slug, as the search returned it (pure; P1-9e)
src/insertPosition.ts    insertPosition(setting): the position the setting `leetcode.insertPosition` names — `top` (the default) or `cursor`;
                        documentLines(text): a document's text as VS Code counts its lines (CRLF, CR and LF end one);
                        insertion(position, lines, cursor): where the text goes in a document of `lines` — above the first line, or by
                        the cursor in whole lines: above the cursor's line when the cursor is at its start, otherwise below that line, on
                        a new line when no line follows it (pure; P1-4a); given `replacing` — the lines of the description of the same
                        problem at the start of the document (`problemComments`, `src/text/python.ts`) —, the text takes their place
                        instead: at `top` whatever the cursor, at `cursor` when the cursor is in them or above them (`replacesThrough`; P1-4b)
src/fetchAndInsert.ts   fetchAndInsert(editor, problem, deps): the UI seam — fetch, format, insert where the setting
                        `leetcode.insertPosition` says (`insertion`; `insertPositionSetting` reads the setting and `deps.insertPositionSetting`
                        replaces the reader; it and the cursor are read once LeetCode has answered; P1-4a).
                        Where the rule says so, the lines of the description the extension wrote for that problem are replaced by the
                        new comments (`formatProblemComments`): the code under them stays, the starter is not written again, and the
                        message says so (P1-4b). Of a problem that came in another language than the one asked for (`askedLanguage` beside `language`, P2-301)
                        the message says so too, of an insert and of a replaced description alike — `otherLanguageNote`, `src/text/languages.ts`.
                        The fetch is injected; progress and messages are too (they default to VS Code's). `deps.beforeEdit` is a step between the
                        read of the document and the edit, before each of the seam's two attempts, for the suite alone: nothing awaits from it to the edit (P2-181, P2-188) —
                        read from the source by a unit spec, which fails on an `await` between the two calls — a `for await` statement too, by its `await` modifier (P2-205) —
                        (`src/test/unit/fetchAndInsert.source.test.ts`, P2-189).
                        The editor is given up front: none is reported before anything is fetched, and an
                        edit the editor does not take is an error (P0-9c) — an edit VS Code refuses because the document changed between the read and
                        it is tried once more on the document as it is then, the file looked for again and the place read anew; a second refusal is that error (P2-188), and so is a second attempt that would no longer replace the comments the first would have replaced (P2-203);
                        the file looked for again on the second attempt is held by a unit spec with `vscode` mocked alone (P2-204)
src/daily.ts            fetchDailyProblem(crawler, deps) and its registration: the "Fetch Daily Problem"
                        command — today's challenge through the seam, no QuickPick, in the language the setting
                        `leetcode.language` and the active document choose (`deps.languageSetting`; P1-1e)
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
                        creates nothing (Node's `fs`, no `vscode`; P1-9c, P2-33); beside the type `PathKind` it takes `hasCode` from the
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
                        (`problemSlug` of `problemUrl`, a Python docstring or another language's comments, as the link commands read
                        it since P2-67: Show Hints since P2-290; else of `lastFetchedProblem()`; a `URL:` line whose address names no problem is
                        reported and the remembered one not asked for — a human's decision, as P2-110's (P2-381) —), its hints (`fetchHints`) under a progress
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
                        `keptProblemList()`: that list while it is younger than a day, from memory or the store, else `undefined` —
                        LeetCode asked for nothing, no download started (P2-122);
                        `keepsProblemList()`: whether such a list is kept — what `keptProblemList()` hands out, asked without copying it —;
                        a search answers at once while it is true, and while it is false — nothing kept, a download on its way or not —,
                        the search downloads the list first, and the list says it waits (P2-49): false while a refresh is on its way when
                        nothing is kept and true when a list is; false again once the list is a day old, from memory or from the store;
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
                        every kind of comment (`fieldIn`; P2-390), for the extension reads the header back by its layout. One path for every language of the
                        line-comment kind, which holds as long as each counts no line break the
                        path leaves — their references unread (P2-68; P2-387 needs a human) —, starter code: left out when blank, its shebang kept on the first line, the line breaks at its end left out since P2-66: every file ends with one line break, a line of spaces at a starter's end staying; its line endings made LF since P2-374 — `\r\n`, and a `\r` alone, as `runnableStarter` makes a Python starter's —, the crawler handing the starter on as LeetCode wrote it), docstringUrl (the URL of the header a
                        document's docstring starts with; P1-10c; the examples commands' reader alone, a Python file's being a docstring), problemUrl (the same from the
                        comments a document starts with, in every syntax `LANGUAGES` names — under a line comment's prefix, between a block comment's opener and closer, or in a
                        docstring, asked first; the link commands' reader since P2-67 and Show Hints' since P2-290; both through `commentHeader`, which looks where `problemComments` does), formatProblemComments (the comments alone, no line break after the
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
src/text/hints.ts        hintRows(hint): the rows a hint becomes for a list — at most 50 characters, wrapped at its spaces —;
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
                        Python (`interpreterOf` python.defaultInterpreterPath, else python3) on it with a report file, killed at 10 s; the report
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
                        are in `terminalBuffer.test.js`, which `index.ts` lists last; P2-70b, Gotchas)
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
src/test/vscodeDownload.ts  downloadVSCode: the launcher's download of VS Code under a deadline — ten minutes, as the
                        keybinding probe's —, the library's archive staged for the call in a temporary folder of the run's own (`TMPDIR` names
                        it; the folder goes whole when the call is over, and another run's archive in the folder the runs share is not touched),
                        and the folders of the runs that are gone removed from the cache and from the temporary folder first, by the pid in
                        the name (INFRA-20b); where the library stages none — a `.tar.gz` it streams into `tar` and a zip on Windows it
                        reads into memory — there is no archive (INFRA-38) (pure; INFRA-18b, INFRA-21), and a signal that ends the run
                        during it removes the same, after which the launcher ends as the signal would have; since INFRA-20a a download goes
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
                        the pins from manifest.test.ts and package.json: a pin without its rule and a rule past its pin are red
BACKLOG.md              the only source of "what to do next"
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
front of its own group: with the focus when VS Code's `activeTextEditor` is a file of that group — so from the terminal and from a QuickPick
too, then (P2-190) —, otherwise without taking it (P2-41, P2-180, P2-185); a closed one is reported (P2-41).
With no editor both show `noEditorMessage` before anything else runs — the pick command before its list opens, the daily command before its
fetch —, and with a setting that names no language both show `unsupportedLanguageMessage` there, the missing file first; LeetCode is asked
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
active editor's comments as a link's URL is (`problemSlug` of `problemUrl`: a Python docstring or another language's comments; since P2-290, as the link commands do since P2-67) → `crawler.fetchHints(slug)` under a progress notification — with no problem, on a failed
request and for a problem without hints, a message and no list — and for a `URL:` line whose address names no problem, a message naming the
address and nothing asked, the remembered problem not used (P2-381) — → a QuickPick that reveals one hint at a time (`hintList`, the newest on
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
  script — or the BACKLOG item whose record names it. A body too large to copy is an inlined excerpt that names its source file.
- `fetchProblem`, `fetchDailyProblem`, `fetchHints`, `fetchExamples`, `searchProblems`, `fetchProblemList` and `refreshProblemList` reject with a `LeetCodeError` and nothing else (P0-4b, P0-4c, P0-10b, P1-2, P0-10f, P1-10e, P1-11b),
  cache nothing from a failed request, and report an answer of an unexpected shape as `blocked`: a new
  failure class gets a `kind` in `src/leetcodeApi.ts` and a spec; the crawler throws no plain `Error`.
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
  Troubleshooting table names occurs in the code, and every `new LeetCodeError(` the sources raise — read as TypeScript: a
  string, a template, either branch of a conditional, a constant of the module's top level — carries a piece of the table's
  first column (INFRA-8), so a new message is red until the README has its row. One the spec cannot read (a call, a
  concatenation, one branch of a conditional) is named with its row in the spec's `NAMED_BY_HAND`.
- Every user-visible change → `CHANGELOG.md` `## [Unreleased]`.

## Testing

- Unit: vitest 5, `vitest.config.mts` with `include: ['src/test/unit/**/*.test.ts']` (mandatory —
  the default glob also picks up compiled `out/**/*.test.js`).
- A spec that reads a source parses it as TypeScript: `readme.test.ts` the sources, for the messages they raise (INFRA-8);
  `fetchAndInsert.source.test.ts` `src/fetchAndInsert.ts`, for what the seam awaits between its step and its edit, which a run of the
  suite does not show (P2-189). Such a reading refuses a source it cannot read — a call it looks for, found no times or twice, or the two
  calls no longer in one function; for the seam's, a source that does not parse too (P2-372) — instead of answering "nothing found", which
  would be green; refused, it says which. Then the call is
  renamed in the spec with the seam, or the edit is kept where the step is — or the reading and its table are changed with the code.
  `ts.createSourceFile(file, text, ts.ScriptTarget.Latest)` sets no parent pointer in TypeScript 5.9.3 unless its fourth argument is
  `true` [executed 2026-12-01: an `await` and its operand without one when the argument is left out or `false`, with one when `true`],
  which a walk up from a node needs.
- Extension: mocha 10 (`import Mocha from 'mocha'`, `ui: 'tdd'`, `mocha.addFile`; every spec file is
  listed in `src/test/suite/index.ts`). A run in which the runner counted no test is red with
  `No extension test ran: the runner counted no test.` (P2-79): the count is the runner's `stats.tests`, read in `runMocha`, which
  `src/test/suite/suiteRun.test.ts` hands a runner of its own. A spec file that is not listed, or one listed that holds no spec, runs
  none while the others ran and fails nothing — the first [executed 2026-12-02, VS Code 1.148.0], the second read —; a file of the list
  that is missing fails the run before a test ran (`Cannot find module …`) [executed, the same day and version]. A spec that starts a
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
  A suite's `teardown` in `extension.test.ts` that both closes the editors and checks a setting closes them first (P2-65): a failed check
  would else throw out of the teardown before the editors were closed, and the next suite finds the dirty untitled editor the one before
  typed into; and mocha runs a suite's hooks of one kind in the order they are registered and stops at the first that fails — `teardown` is
  `afterEach` there —, so a hook registered before the closing one throws first [executed 2026-12-03, macOS arm64, VS Code 1.149.0, a mocha
  10.8.2 of the suite's own through `runMocha`, with after-each hooks and with after-all ones: the next suite ran and read `y = 2\nx = 1\n`, and a
  failing hook kept the closing one from running; with the editors closed first, none; the floor suite green on 1.74.0].
  `src/test/unit/suiteTeardown.test.ts` reads the file as TypeScript — that file alone: the suite of `leetcode.workspaceFolder` in
  `newFile.test.ts` closes after its check still (BACKLOG P2-405) —: red where a statement ahead of the closing writes a setting
  (`update('<key>', …)`) or checks one (`assert.…`), where the closing is made under a condition, a loop or a `try` (it reads as none), on any
  such teardown of the file, and on a suite of its table — `leetcode.makeRunnable`, `leetcode.showHeader` — whose teardown stops closing,
  writing or checking or that has a second hook writing or checking without closing; a suite that comes to have such a teardown is red until
  it is added to the table. Not seen: a hook whose function is handed over by name, written elsewhere; whether a statement awaits its call;
  a check that does not go through `assert`; a setting written with a key that is no string literal; a command run through an element
  access; a `return` or a `throw` ahead of the close (BACKLOG P2-406).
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
  CI on Linux has read; the gate of the Windows job is unread (INFRA-128). A red at the status alone is recorded once and unexplained
  (INFRA-166).
- The compiler writes a JSON file into `out/` when a file of the program imports it — on one line, with spaces —, and not otherwise
  [executed 2026-12-02, `npm run compile`: `out/test/unit/responses/` held `live-list-page-skip100.json`, which `local.test.ts` imports, and
  none of the four pages no spec imported; all five once `src/test/unit/capturedList.ts` imported them]. So a module under `src/test/unit/` that
  imports captures loads in the extension suite too, from `out/`: `capturedDifficulties` there does — the difficulties of LeetCode's list as
  five captured pages give them, by id, and `capturedPaidOnly` since P2-379, whether LeetCode makes each Premium-only —, and
  `src/test/suite/pickProblem.test.ts` imports it (P2-298), as `newFile.test.ts` and `acceptance.test.ts` do since P2-380. Reading a capture by
  eye, take one
  problem a command line (`git grep -o`): seventeen entries in one listing were misread once.

## Gotchas (verified 2026-11-28)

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
  gets none in 6.5 s. In a group left empty the tab is the group's active one and `activeTextEditor` names it; in a group with an editor the
  tab is inactive and `activeTextEditor` goes on naming the shown one until it is closed alone — then the last of them is the group's active
  tab at once on 1.74.0 and `activeTextEditor` names it, where 1.149.0 read `undefined` at once and named it 1.5 s later —; in a window of
  two groups, one empty and active, the tab went to the group with the editor (1.74.0 alone). What opens the tab was not looked for: so the
  tabs seen with a diff open (the diff editor's Gotcha below) need no diff. `closeAllEditors` closes such a tab and the document is gone. The
  leftover `openUntitled` gives up gets its tab too, though it read empty as the helper gave it up — by what it was opened, and whether it was
  empty still when the tab came, were not looked for —: on 1.74.0, two give-ups in 15000 openings of a loop, the tab 811 and 818 ms after the
  helper resolved, the group left empty, and the active editor from then on. So the helper closes its editor instead (`showAndClose`): shown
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
  and one after the edit count nothing. Not counted: a `continue` that closes a block holding `await using` on its way out, or passes
  `finally` that awaits (BACKLOG P2-404). A source that does not parse is refused since
  P2-372: the parser still gives nodes of such a source, and [executed 2026-12-03, TypeScript 5.9.3] a brace too many and a keyword misplaced
  were each read as `{ awaited: [] }` before. The reading names the parser's first diagnostic by its line and its message —
  `parseDiagnostics`, which a `SourceFile` has at run time and its public type does not say, read through one cast in
  `parseDiagnosticsOf`, which throws naming the property were a file to lack it. The two rows pin the wording of TypeScript's messages, so
  a `typescript` minor that rewords one turns them red. Not refused: a source that parses but the checker refuses for a grammar error
  alone — `await` outside an `async` function, a modifier misplaced —, a semantic diagnostic and `tsc`'s to report (BACKLOG P2-401).
  A spec cannot wrap a `TextEditor`'s `edit` [1.148.0]: `Object.defineProperty` on the
  instance answers `TypeError: Cannot redefine property: edit`. A closed
  editor makes it reject with `Error: TextEditor#edit not possible on closed editors`, and so does one hidden by another file shown in
  its group: a `TextEditor` is editable only while it is among `visibleTextEditors`, whatever group. A file with mode 0o444
  takes the edit. `workbench.action.closeAllEditors` closes dirty untitled and file documents without a prompt, so a spec can
  reach "no active editor". The text of a closed document reads as `''` on 1.148.0, where a closed editor's selection reads as the
  document's start too, and as it was on 1.74.0 [executed 2026-11-30; `src/test/suite/fetchAndInsert.test.ts`, its spec of a closed
  editor at `cursor`]. Since P0-9c the pick command opens no list without
  an editor: both suites of `src/test/suite/pickProblem.test.ts` show an untitled document before each spec.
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
  still that group [executed 2026-12-01, both versions]. So `editorShowing` takes the focus when `activeTextEditor` is a file of the document's
  own group (P2-185) — from the terminal and from a QuickPick too (P2-190) — and never over such a view, after which no editor has the focus
  (P2-191). So a spec reads where keys go from VS Code's `type` command
  (`executeCommand('type', { text })`: into the editor that has the focus, into none without one — `type` in
  `src/test/suite/fetchAndInsert.test.ts`, whose two specs of the focus skip themselves when a key typed into the file in front does not
  arrive — and since P2-377 when the key typed after the problem is in no file and `vscode.window.state.focused` reads `false` 100 ms after
  it; with the focus the window's that key is red —; `this.skip()` after an `await` is a pending spec to mocha 10). Which focus the seam asks
  for is stated without keys by the unit spec with `vscode` mocked (P2-192, Testing). Not measured: the terminal
  and a QuickPick, where the seam's `preserveFocus` (P2-180) is the API's promise alone.
- A diff editor's sides are editors too [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]: with a diff open, both are among `visibleTextEditors`,
  the modified one is `activeTextEditor`, each has `viewColumn` `undefined` — not its group's —, and the tab is a `TabInputTextDiff`, no
  `TabInputText`. So `editorShowing` inserts into that side since P2-180, up to which `hasTab` alone called the document closed: decided by a
  human, and two suite specs put a problem into that side, in another group and over the file's own (`diffInFront`, `src/test/suite/fetchAndInsert.test.ts`;
  BACKLOG P2-186). It takes the original side as well when that holds the file, by a human's decision too, and a third spec puts a
  problem into that side, in another group (BACKLOG P2-198, 2026-12-02). A file whose only tab is a diff's, hidden behind another file of its group, reads as open since P2-197 (a human's decision): the seam shows that diff again
  through VS Code's command `vscode.diff` — the two URIs of its tab's input, the tab's label, `viewColumn` the tab's group's — and inserts into the file's
  side; the diff's one tab is shown in front of its group again, no second one opens, the side was among `visibleTextEditors` at the command's answer in every run so far and is an
  editor of its own, not the one the command read; the focus follows P2-185's rule by that group — by keys on 1.74.0, by the API's answers on both —
  [executed 2026-12-03, VS Code 1.74.0 and 1.149.0]; a
  suite spec states it (`openDiffAlone`, that file; two of where keys go are BACKLOG P2-197b's), and a unit describe states the options the seam hands the command (`src/test/unit/fetchAndInsert.test.ts`).
  The file is one on disk: an untitled document's text tab keeps it alive, and closing that tab with its diff open closes the document, the diff's tab left
  [executed the same day, both versions]. For a spec: whether a diff is in front is read from
  `visibleTextEditors`, not from the tab model — on 1.74.0, right after the file's own tab was shown over the diff, `tab.isActive` still named the
  diff, where the visible editors were that tab's editor alone —; a diff is opened by `vscode.diff` (`executeCommand('vscode.diff', original,
  modified, title)`) in the group that is active, and a spec waits for `diffInFront` after it, not on the command's answer alone; and untitled
  documents left open and never shown — the diff's original side among them when a spec makes it so — get a text tab each, inactive, in the
  active group: none right after the diff opened, all within a wait of 1.5 s [executed 2026-12-01, both versions, in a scenario that calls nothing
  of the seam; what starts them was not looked for (BACKLOG P2-199), though a tab comes to such a document with no diff open, by its text —
  the Gotcha on `openUntitled`, BACKLOG P2-304]. So a spec that leaves such documents about does not read a group's tab list
  for what it holds.
- VS Code filters a QuickPick's rows against the typed text by their `label` (also by `description` and `detail` when
  `matchOnDescription` and `matchOnDetail` are on; this extension's list leaves both off), so a row that matches nothing
  stays listed regardless of what is typed only with `alwaysShow: true` (`failureRow` in `src/pickProblem.ts`) [executed
  2026-11-29, VS Code 1.74.0 and 1.148.0]. The rows of a search typed with a difficulty prefix (`m:`) are marked so, and no others (P1-3):
  [executed 2026-11-30, both versions] marked, they are listed although no line contains the prefix, in the search's order, and Enter on
  one fetches its problem; unmarked, VS Code lists none of them. So a spec can drive VS Code's own QuickPick (`src/test/suite/pickProblem.test.ts`):
  write its `value` to type (that fires `onDidChangeValue`), read whether a row is listed from `activeItems` (the focused
  row) after a pause, and press Enter with `workbench.action.acceptSelectedQuickOpenItem`: `selectedItems` is then the
  active row. The filter tells no case apart — "TWO SUM" typed lists `0001. Two Sum` as "Two Sum" does — and a row the
  search lists in the fallback of "number. title" is hidden unless its line matches what was typed: "41. Keys" listed
  `0841. Keys and Rooms`, "4. Keys" and "7. Keys" hid it (INFRA-34a) [executed 2026-11-30, macOS; 1.148.0 for all of it,
  1.74.0 for the fallback]. With the words apart but in the line's order the filter lists the row: `tree sum` lists
  `0124. Binary Tree Maximum Path Sum`; the other way round, `sum tree`, it hides it [executed 2026-12-02, macOS, VS Code 1.74.0 and
  1.148.0; two specs of that file, BACKLOG P2-56]. Of that row and those two inputs alone it is measured; of any other it is read from
  the filter's rule — and it is why a title is matched by its words in the order typed. A space typed needs a space of the line — a need, and
  not the whole rule: `str str` hides a row whose line has a space between its two "str" —, whatever the search finds without a difficulty
  prefix, whose rows stay listed: `two  sum` (0001, 0167 and 0170), `n queens` (`0051. N-Queens`) and `str str` (`0606. Construct String from
  Binary Tree`) each have the search list its rows and VS Code list none of them, where a text their lines hold lists them, and `m: two  sum`
  lists 0167 [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0; three specs of that file, BACKLOG P2-399]. To ask of one row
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
  reordered —, so `showHints` clears the value whenever it reveals a hint (P2-81).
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
  two folders of specs and those two folders — each by its path, and nothing else —, every piece of an error message its
  Troubleshooting table names must occur in the module that raises it (`src/leetcodeApi.ts`, `src/leetcodeCrawler.ts`,
  `src/fetchAndInsert.ts`, `src/problemFile.ts`, `src/problemLink.ts`, `src/showHints.ts`, `src/text/languages.ts` — extend that list when messages move), and its two `python` blocks must be the text the extension builds for its fixtures:
  `formatProblemContent` for Two Sum, `uncommentClassDefinitions` for the tree snippet. The failures print the expected
  text. A change to what `htmlToText`, `removeExamples*` or `formatProblemContent` returns, to an error message, or to a
  file the tree lists, or to what `searchProblemList` lists first for an input of "Search Examples" or for the "8" of the
  features row and Quick Start (INFRA-7), turns `npm run check` red until README shows the new text — budget a few README
  lines for it — and so does a change to the third `python` block, the runnable Two Sum file of P1-5c, which the "two" two
  lines above does not count. The spec reads the README with CRLF and trailing whitespace normalized, since a reader sees
  neither. The other way round (INFRA-8): every `LeetCodeError` a source under `src/` raises — the sources parsed with the
  TypeScript compiler, the specs left out — must carry a piece of the table's first column, as its source types it, so a new
  `LeetCodeError` message, in any module, is red until the README has its row. A message that contains a piece of another row
  passes by that row. The messages `fetchAndInsert`, `problemFile` and the commands show themselves are checked one way alone.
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
  a run beside it has staged; the probe's `DOWNLOAD_DEADLINE` is held to the same constant by `vscodeDownload.test.ts`). A reader is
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
  diagram's "8" (the spec of the diagram), the Settings table's `15` (against `package.json`), the `120` (`downloadSeconds`). The diagram of "How It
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
  language `terminal`, holding what the terminal printed, a blank line left out — the two link commands act on the buffer's link and Show Hints
  asks for its problem (the defect of BACKLOG P2-58, pinned in `src/test/suite/terminalBuffer.test.ts`, P2-70b). It is still the active editor
  after its terminal is disposed, after `workbench.action.closeAllEditors` and with the secondary side bar closed, and it was the active editor
  again in the specs after those that had focused it, in four runs of the suite in seven — 25 failing in one. So the specs that focus it are in
  the file `index.ts` lists last (a unit spec holds the listing, and that nothing is listed below it), and nothing runs after them. On 1.74.0
  the command does not exist, and with a terminal shown and no file open no editor is active; with a file open `activeTextEditor` still names
  it, the focus in the terminal, so the helper's `false` takes the window as the spec files before leave it. Measured on macOS arm64 alone:
  not run on Linux or Windows, and whether the window's desktop focus matters was not read. The terminal is a pseudoterminal of the suite's
  own (`focusTerminalBuffer`): the text is fired from its `open` with CRLF line endings and a line break after — a last line printed with
  none did not stand in the buffer.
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
