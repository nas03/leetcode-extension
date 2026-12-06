// What a real VS Code does with the keybindings package.json contributes. Run:
//   node scripts/test/keybinding.test.js
//   node scripts/test/keybinding.test.js --floor    (on the oldest VS Code engines.vscode admits, as npm run test:ext:floor)
//
// A unit test can only read package.json. What VS Code makes of a chord is decided in its
// workbench, which an extension test cannot see: the extension API resolves no key and presses
// none, and the extension host runs outside the workbench window. So this launches the VS Code
// that `npm run test:ext` downloads, with a fresh profile and one open file: once as it comes
// (VS Code's own keybindings) and once with this extension. It opens real windows and takes
// about a minute. It needs Node 22 or later.
//
// How: the instance is driven over the DevTools protocol (a port on 127.0.0.1 that lives as long
// as that instance, whose profile and folders are temporary). After switching on VS Code's own
// "Developer: Toggle Keyboard Shortcuts Troubleshooting" log, each key is sent as a key press and read back
// from that log: the command VS Code matched for it, that it waits for the rest of a chord, or that
// it binds the key to nothing.
//
// A start is not ready until a key has left a line in that log. The toggle is run from the Command Palette, whose Enter runs
// the row it lists first — so the probe waits until that row is the command's —, and until a key pressed after it is logged
// the start is tried again (ready below); one that never gets there is reported as not ready, and no check is read into it.
// For a key the probe reads that key's lines alone: a keystroke from the desktop that lands in the window after it is not its.
// Between the keys of a chord such a keystroke ends the chord: a check that fails with one among its keys prints DISTURBED, not FAIL,
// the key after it is not pressed, and the run exits 1 asking to be run again (INFRA-30).
//
// It exits 0 when, without the extension, VS Code binds the first key of every contributed chord to nothing — in a plain
// editor, in each state of CONTEXTS below and in each place of VIEWS —; when it reaches a terminal, where no chord starts, and
// reports what VS Code did with the first key there; and, with the extension, each chord starts — in a plain editor and in each state of CONTEXTS where it applies —, the first key of each chord that applies outside an editor starts its chord in each place of VIEWS, no chord starts in a terminal,
// each chord whose command the probe can see the effect of runs its command, and Cmd+D / Ctrl+D is still VS Code's own Add
// Selection To Next Find Match. VS Code gives an extension's chord priority over its own binding for the same first key, so a
// first key it binds itself (cmd+d cmd+l up to 1.0.4) switches that command off in every editor while the extension is installed.
//
// VS Code binds most keys by the `when` clause of the binding, in some states of an editor alone. CONTEXTS names the states
// asked for — the suggest widget and the find widget open, snippet mode, a file of another language, a notebook in command mode and
// in edit mode (INFRA-126) —, and without the
// extension each chord's first key is pressed in each, and with it each first key must start its chord in each where a chord on it applies
// (INFRA-27, INFRA-122): there the
// Escape read for the state is the one after another that ends the chord. A state is brought about through keys and commands of VS Code's own.
// Before the key in a list — the notebook's two modes, the Explorer, the Problems view — every toast is closed by a command of VS Code's
// own: with a toast up, Escape hides it and leaves no list (INFRA-127).
// That a widget was open the probe knows from VS Code's log rather than from the page: right after the key, Escape is bound
// to the command that leaves it, whose `when` clause the log prints — a window that is covered renders no edit (INFRA-25).
// Which file is active, and where the focus is, it reads from the page, which sets those attributes covered or not.
//
// Six chords hold `when: !terminalFocus` and apply with the focus outside every editor as well. So without the extension the first
// key is pressed with the file tree of the Explorer and with the Output panel focused, with the Command Palette open on its input and with
// the Problems view focused on a problem (VIEWS), and must be bound to nothing there; with it, the first key of those chords must start a
// chord in each, and nothing more is pressed there (INFRA-68a, INFRA-68b, INFRA-125). The instance opens a folder, which gives the
// Explorer its tree. In a terminal no chord starts: there the first key is pressed once and what VS Code did with it is reported, and
// with the extension it must start no chord.
//
// A chord whose command shows something the probe cannot see (SHOWN below) gets no further than its first key: the last
// key runs the command, which may ask LeetCode, open a browser or write the clipboard, and the log would not say whether
// it ran. The probe reports such a chord as skipped, never as passed, and fails a run in which it can see the effect of none.
// Today those are the chords of Run Examples and of Debug Examples, which need a saved file of a problem.
//
// A command may show what it does in one state of the window alone. With an editor, the daily command asks LeetCode; with a file
// of a problem or a problem fetched in the instance, the two link commands open a browser or write the clipboard and Show Hints
// asks LeetCode. With no editor and no code editor focused, and nothing fetched, each reports that before it does: its chord is
// pressed in that state, and the probe sees of it the message VS Code shows. The state is brought about before the chord and
// undone after it (SHOWN), and the key that runs the command is pressed only once the probe sees the state — pressed
// elsewhere, that key would run a command that asks LeetCode. A when clause that is false in that state keeps the chord from
// starting: the probe fails the chord and says so. Whatever the state, a key of a chord that starts no chord ends it there: the
// keys after it are not pressed — alone, outside a chord, they would run what VS Code binds them to (pressChord).
//
// The refresh command asks LeetCode whenever it runs. So the instance with the extension is started with a proxy that refuses every
// request (refusingProxy): every request the extension makes, HTTP or HTTPS, goes to a port of 127.0.0.1 that nothing listens on, so
// no command in that instance can ask LeetCode, whatever key is pressed. The refresh command reports that LeetCode cannot be reached;
// the probe sees that message and reads the port in it: the request went to the proxy and no further.
//
// The wording of that log and VS Code's internal element names are not a stable interface: when
// a new VS Code changes them, this fails (its controls, with an error message) — it never passes.
//
// A window that stops answering fails the probe after 30 s instead of hanging it, and a download of VS Code that has not
// finished after ten minutes. The download is the launcher's (`src/test/vscodeDownload.ts`, compiled into out/ and required
// by `downloadVSCode` below; INFRA-20c): into a folder of the run's own under .vscode-test, its archive in a temporary
// folder of the run's own. An interrupt (Ctrl+C, a kill) ends the instances and removes their
// profiles, as a failed check does, and so does a failed write of this script's own output: a run piped into `head`, whose
// reader leaves first (INFRA-150). src/test/unit/keybindingProbe.test.ts requires this file to try all of these without a
// VS Code.
'use strict';
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { downloadAndUnzipVSCode } = require('@vscode/test-electron');

const REPO = path.join(__dirname, '..', '..');
const MAC = process.platform === 'darwin';
const MODIFIERS = { alt: 1, ctrl: 2, cmd: 4, shift: 8 }; // DevTools protocol modifier bits
// key name → [key, code, virtual key code]. `space` is pressed with ctrl only: VS Code's own Trigger Suggest; `down` in the file tree of
// the Explorer and in the list of the Problems view, which gives a row the focus (VIEWS).
const KEYS = { escape: ['Escape', 'Escape', 27], f1: ['F1', 'F1', 112], enter: ['Enter', 'Enter', 13], space: [' ', 'Space', 32], down: ['ArrowDown', 'ArrowDown', 40] };
for (let code = 65; code < 91; code++) {
  KEYS[String.fromCharCode(code + 32)] = [String.fromCharCode(code + 32), `Key${String.fromCharCode(code)}`, code];
}
// The command that switches on the log every key is read from — a toggle: run twice, it is off again.
const TOGGLE_LOG = 'Developer: Toggle Keyboard Shortcuts Troubleshooting';
// How often the probe tries to bring a started instance to where it can read it (ready).
const START_ATTEMPTS = 3;
// What VS Code's log says of a key it received — "[KeybindingService]: / Received  keydown event - …", the line every resolution
// is read after —, and where the lines of a key may begin: some keys are logged from a pass that lets an editor claim a key
// first ("Soft dispatching keyboard event"; [executed 2026-11-30, macOS, 1.148.0] Escape right after the log was switched on was,
// the keys after it were not), every key from the pass that resolves it.
const RECEIVED = /Received\s+keydown/;
const KEY_BEGINS = /Soft dispatching keyboard event|Received\s+keydown/;

/** The DevTools key event of a key the probe presses, `parts` naming its modifiers and its key (["cmd", "d"]). */
function keyEvent(parts) {
  const name = parts[parts.length - 1].toLowerCase();
  const mods = parts.slice(0, -1);
  if (!KEYS[name] || mods.some((mod) => !MODIFIERS[mod])) {
    throw new Error(`the probe cannot press "${parts.join('+')}": add it to its key table`);
  }
  return {
    modifiers: mods.reduce((bits, mod) => bits | MODIFIERS[mod], 0),
    key: KEYS[name][0],
    code: KEYS[name][1],
    windowsVirtualKeyCode: KEYS[name][2],
    nativeVirtualKeyCode: KEYS[name][2],
  };
}

/**
 * The line of VS Code's log that says it received the key `parts`: "Received  keydown event - modifiers: [meta], code: KeyD,
 * keyCode: 68, key: d" for cmd+d, "modifiers: [alt,meta], code: KeyJ" for alt+cmd+j. Its modifiers are named in VS Code's order
 * — ctrl, shift, alt, meta —, with a comma and no space between them, and none as "[]"; `cmd` is the meta key.
 * [executed 2026-11-30, macOS, VS Code 1.74.0 and 1.148.0]
 */
const loggedKey = (parts) => {
  const { code } = keyEvent(parts); // refuses a key the probe cannot press
  const mods = parts.slice(0, -1);
  const printed = ['ctrl', 'shift', 'alt', 'cmd'].filter((mod) => mods.includes(mod)).map((mod) => (mod === 'cmd' ? 'meta' : mod));
  return new RegExp(`Received\\s+keydown event - modifiers: \\[${printed.join(',')}\\], code: ${code},`);
};

/**
 * The line of a dispatch that names the key `parts` as VS Code resolves it by its scan code: "| Resolving ctrl+alt+[KeyJ]" for
 * ctrl+alt+j, "alt+meta+[KeyJ]" for alt+cmd+j, "[Escape]" for escape — its modifiers in VS Code's order, each followed by "+", then
 * the code the probe presses the key with, in brackets: `KeyJ`, `Escape`, `Space`, and so a `Digit1` were the key table to hold one.
 * [read 2026-12-02, CI run 46779746558, ubuntu-latest, VS Code 1.148.0: the soft dispatch of ctrl+alt+j and of Escape in a terminal;
 * macOS logs "meta+[KeyD]" after "Received keydown" for cmd+d, executed 2026-11-30] (INFRA-130)
 * In chord mode the line names the keys of the chord so far before the key, each followed by a comma — VS Code logs
 * `| Resolving ${[...chords, key]}` [read 2026-12-02, workbench.desktop.main.js of 1.148.0] —: the key is the last of them. 1.74.0
 * names the key first, the chord after it: `| Resolving ${key} chorded from ${chord}` [read the same day, its own] (INFRA-132).
 */
const dispatchedKey = (parts) => {
  const { code } = keyEvent(parts); // refuses a key the probe cannot press
  const mods = parts.slice(0, -1);
  const printed = ['ctrl', 'shift', 'alt', 'cmd'].filter((mod) => mods.includes(mod)).map((mod) => `${mod === 'cmd' ? 'meta' : mod}+`);
  return new RegExp(`\\| Resolving (?:[^\\s,]+,)*${printed.join('').replace(/\+/g, '\\+')}\\[${code}\\](?=\\s|$)`);
};

/**
 * The index of the last line of `lines` that resolves the key `pressed` in a soft dispatch — a line dispatchedKey names, in a pass
 * that began with "Soft dispatching keyboard event" —, -1 when none does. Such a line after "Received keydown" belongs to that
 * received key's pass, which is read from its first line (loggedKey), and after another key's to that key (INFRA-130).
 */
function softDispatchOf(lines, pressed) {
  const named = dispatchedKey(pressed);
  let soft = false; // whether the pass being read began with "Soft dispatching keyboard event"
  let found = -1;
  lines.forEach((line, index) => {
    if (KEY_BEGINS.test(line)) {
      soft = !RECEIVED.test(line);
    } else if (soft && named.test(line)) {
      found = index;
    }
  });
  return found;
}

/**
 * The key of the control "an unbound key is seen" on `platform`: one VS Code binds to nothing in an editor by default.
 * macOS: alt+l [executed, 1.148.0]. On Linux alt+l runs editor.action.toggleFindInSelection [executed 2026-11-30, CI on
 * ubuntu-latest, 1.148.0], so Linux presses ctrl+shift+alt+x — chosen from the defaults [read 2026-11-30, the macOS builds
 * in .vscode-test, which carry every platform's defaults: no `primary` or `secondary` keybinding of VS Code 1.148.0's or
 * 1.74.0's workbench (workbench.desktop.main.js, any platform's override counted) decodes to it, its code 3638 nowhere in
 * the file, and no `key`, `linux` or `win` of their built-in extensions names it or starts a chord with it] and bound to
 * nothing there [executed 2026-11-30, CI on ubuntu-latest, 1.148.0]. Windows presses alt+y, which has no Ctrl+Alt: on Windows
 * that is AltGr on several keyboard layouts, and a key with it may type a character instead of reaching VS Code's keybinding
 * service (INFRA-52). Chosen from the defaults the same way [read 2026-12-01]: no `primary`, `secondary` or `chord` value
 * of those two workbenches holds its code — 567, Alt and KeyY —, neither registers a binding by scan code, and no built-in
 * extension names it or starts a chord with it; the same reading finds alt+l and ctrl+d bound and ctrl+alt+j free, as CI
 * measured them on Linux. [executed 2026-12-01, macOS, 1.74.0 and 1.148.0] alt+y is bound to nothing in a plain editor; on
 * Windows nothing has pressed it (INFRA-61). Of the alt+<letter> keys that reading leaves free, the letters of the menu bar's
 * titles — alt+e, alt+f, alt+g, alt+s, alt+v: Edit, File, Go, Selection, View — were passed over: on Windows a mnemonic may
 * open its menu and take the focus from the editor for the check after [not measured]. A default that binds the key fails
 * the control as alt+l did on Linux (unboundSeen).
 */
const unboundKey = (platform) => (platform === 'darwin' ? ['alt', 'l'] : platform === 'win32' ? ['alt', 'y'] : ['ctrl', 'shift', 'alt', 'x']);
/** Whether what VS Code did with a key, as `resolve` reports it, is nothing: no command run, no chord started. */
const unboundSeen = (key) => key.command === null && !key.chord;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// ms a DevTools call may take — as long as the slowest wait of the probe, for the file to show while the window starts.
const DEADLINE = 30_000;
// ms a read in `waitFor` gets at the least: one begun just before its wait runs out must still have the time a read takes.
const READ_AT_LEAST = 2000;
// The download of VS Code has a deadline of its own in the launcher's helper, ten minutes (`downloadDeadlineMs`,
// src/test/vscodeDownload.ts), and the probe names none: `downloadVSCode` below.
// The signals that end a run from outside — Ctrl+C, a kill, a closed terminal —: the probe's handler takes these, and its download
// the launcher's list, held to this one by a spec (`endingSignals`, src/test/vscodeDownload.ts). The handler's exit is owed to a
// promise (`endRun`): a signal removes what the download staged before the script ends, whichever of the two the signal reaches
// first (`downloadVSCode`).
const ENDING_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/** `promise` as it settled, or a rejection with `message` when it has not settled after `ms`. */
function within(ms, message, promise) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Calls `read` every 100 ms until it returns something truthy; undefined when that takes longer than `timeout`.
 * A read that never settles fails instead: it is no "not yet" — and waiting for one hung the probe, with only Ctrl+C to end it.
 * It has what is left of the wait, and never less than READ_AT_LEAST ms: with less than a read takes, the last read of a wait
 * that ran out was failed as one that does not settle, and the wait ended in the message meant for a window that hangs.
 */
async function waitFor(read, timeout = 5000) {
  const end = Date.now() + timeout;
  for (;;) {
    const budget = Math.max(end - Date.now(), READ_AT_LEAST);
    const value = await within(budget, `VS Code's window stopped answering: a read did not settle within ${budget} ms`, read());
    if (value) {
      return value;
    }
    if (Date.now() >= end) {
      return undefined;
    }
    await sleep(100);
  }
}

/**
 * A port on 127.0.0.1 that is free as it is read. With `not`, a port the probe named for something else — the proxy of the instance
 * with the extension —, that one is not returned: the system may hand out a port it has just taken back, and the port the instance
 * is asked for must not be the one its requests are sent to.
 */
function freePort(not) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port === not ? freePort(not) : port));
    });
  });
}

/** Minimal DevTools-protocol client: Node >= 22 ships WebSocket and fetch. No call of it can wait for ever. */
async function connect(url, deadline = DEADLINE) {
  const ws = new WebSocket(url);
  const pending = new Map();
  const events = [];
  let nextId = 0;
  try {
    await within(deadline, `cannot connect to ${url} within ${deadline} ms`, new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error(`cannot connect to ${url}`));
    }));
  } catch (error) {
    ws.close();
    throw error;
  }
  // A request whose answer can no longer come fails at once, and none is sent any more: on a closing socket a message is
  // dropped without an answer, and a call would wait out its deadline. Closed by VS Code, or by the probe itself.
  let closed = '';
  const shut = (why) => {
    closed = why;
    pending.forEach(({ reject }) => reject(new Error(why)));
    pending.clear();
  };
  ws.onclose = () => shut('VS Code closed the DevTools connection');
  ws.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    const waiter = pending.get(message.id);
    if (!waiter) {
      events.push(message);
      return;
    }
    pending.delete(message.id);
    if (message.error) {
      waiter.reject(new Error(message.error.message));
    } else {
      waiter.resolve(message.result);
    }
  };
  return {
    send(method, params = {}) {
      if (closed) {
        return Promise.reject(new Error(closed));
      }
      const id = ++nextId;
      return new Promise((resolve, reject) => {
        // Nor one whose answer never comes: a workbench page can stop answering with the socket still open.
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(new Error(`VS Code did not answer DevTools "${method}" within ${deadline} ms: its window has stopped responding`));
        }, deadline);
        pending.set(id, {
          resolve: (value) => { clearTimeout(timer); resolve(value); },
          reject: (error) => { clearTimeout(timer); reject(error); },
        });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    // Everything the workbench page wrote with console.log, oldest first.
    consoleLines: () => events
      .filter((event) => event.method === 'Runtime.consoleAPICalled')
      .map((event) => event.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')),
    close: () => {
      shut('the probe closed the DevTools connection');
      ws.close();
    },
  };
}

// Evaluated in the workbench page.
// The focus a click into the editor gives (VS Code 1.9x keeps it on a native edit context, older versions on a hidden textarea).
const FOCUS_EDITOR = `document.querySelector('.monaco-editor .native-edit-context, .monaco-editor textarea.inputarea')?.focus()`;
const CHORD_MESSAGE = `document.body.innerText.includes('Waiting for second key of chord')`; // the status bar
const QUICK_INPUT_OPEN = `[...document.querySelectorAll('.quick-input-widget')].some((w) => w.getBoundingClientRect().height > 0)`;
/**
 * What the probe types into Quick Open to open one of its files: the file's absolute path, `app.pathOf(name)`, which Quick Open resolves
 * as a path, where the name alone is looked for by VS Code's file search (INFRA-223). By the name, the file search gave no row of the file
 * in 30 s in every run of CI's `windows` job since INFRA-112 — run 47246964922 (1.149.0): the page focused and shown, the input
 * "probe.md", the first row "probe.txt, recently opened" — and in one of four runs on macOS (INFRA-222, a hidden window). [executed
 * 2026-12-04, macOS arm64, 1.149.0 and 1.74.0, a throwaway since removed] By the path each of the three files was the focused row at the
 * first or second read of the page after the text, 6 to 104 ms on, its row "probe.md <the folder's real path>, file results" — the folder
 * named whole, where the search's row of INFRA-222 was "probe.md, file results" —; whether VS Code asks its file search for it then was
 * not read. Not run on Windows.
 */
const quickOpenText = (app, name) => app.pathOf(name);
// The title of the row the Command Palette's Enter would run — its focused row —, and the text typed into the palette. Both as
// VS Code 1.74.0 and 1.148.0 render them [executed 2026-11-30, macOS]; what the row says besides the title is its description.
const PALETTE_ROW = `document.querySelector('.quick-input-widget .monaco-list-row.focused .label-name')?.textContent`;
// The palette's input, as both render it: its value is the text typed, and with the palette open it is where a key is pressed (VIEWS).
const PALETTE_INPUT_ELEMENT = '.quick-input-widget .quick-input-box input, .quick-input-widget input.quick-input';
const PALETTE_INPUT = `document.querySelector(${JSON.stringify(PALETTE_INPUT_ELEMENT)})?.value`;
/** An expression of the page, true while the row the palette's Enter would run is titled `title`: the command the probe means, no other. */
const paletteLists = (title) => `(${PALETTE_ROW}) === ${JSON.stringify(title)}`;
// How many rows of a quick input PAGE_HELD reads, and how much of each row's text it keeps.
const HELD_ROWS = 3;
const HELD_ROW_TEXT = 60;
// What the page holds as a wait of a quick input runs out (INFRA-222): whether the window has the desktop's focus and is shown — which a
// covered or unfocused window may not be, and which no error said before —, the input's text, and the first rows listed, in the list's
// own order (`data-index`; VS Code places its rows absolutely, so the order of the elements is not that; a row without one goes last).
// A row is read by its `aria-label` — its label and what follows it, comma-separated —, where its text runs them together
// ("probe.txtrecently opened" on 1.149.0 [executed 2026-12-04, macOS arm64]); by its text where it has none.
const PAGE_HELD = `(() => {
  const at = (row) => { const index = Number(row.getAttribute('data-index') ?? NaN); return Number.isNaN(index) ? Infinity : index; };
  const rows = [...document.querySelectorAll('.quick-input-widget .monaco-list-row')]
    .sort((a, b) => at(a) - at(b))
    .slice(0, ${HELD_ROWS}).map((row) => (row.getAttribute('aria-label') || row.textContent || '').replace(/\\s+/g, ' ').trim());
  return { focused: document.hasFocus(), visibility: document.visibilityState, input: document.querySelector(${JSON.stringify(PALETTE_INPUT_ELEMENT)})?.value ?? null, rows };
})()`;
/** The words for what PAGE_HELD read — `answer` — said after an error: each row cut to HELD_ROW_TEXT characters; an answer of another shape is given as it came. */
function pageHeld(answer) {
  if (!answer || typeof answer !== 'object' || !Array.isArray(answer.rows)) {
    return `the page as it fired answered no state of its own: ${JSON.stringify(answer)}`;
  }
  const cut = (text) => (text.length > HELD_ROW_TEXT ? `${text.slice(0, HELD_ROW_TEXT)}…` : text);
  const rows = answer.rows.length ? answer.rows.map((row) => JSON.stringify(cut(String(row)))).join(', ') : 'none';
  const input = typeof answer.input === 'string' ? JSON.stringify(answer.input) : 'none';
  return `the page as it fired: document.hasFocus() ${answer.focused}, visibilityState ${answer.visibility}, the input ${input}, the first rows listed ${rows}`;
}
/**
 * The error of a palette whose first row is not `title`, read from the page through `app.inPage` before its Escape: the row and the text
 * typed, as before INFRA-222, then what readPageHeld says of the page — the first row's title read alone is the "nothing" of a list with
 * no row titled, which the rows listed tell apart.
 */
async function paletteRefusal(app, title) {
  let row = 'unread';
  let typed = 'unread';
  try {
    [row, typed] = await app.inPage(`[${PALETTE_ROW} ?? 'nothing', ${PALETTE_INPUT}]`);
  } catch {
    // said by readPageHeld, which reads the same page
  }
  return `the Command Palette lists "${row}" first for the text "${typed}", not "${title}": its Enter would have run another command — ${await readPageHeld(app)}`;
}
/** Reads PAGE_HELD through `app.inPage` and gives pageHeld's words; a page that cannot answer is said so, never thrown over the error this is said with. */
async function readPageHeld(app) {
  try {
    return pageHeld(await app.inPage(PAGE_HELD));
  } catch (error) {
    return `the page as it fired could not be read: ${error?.message ?? error}`;
  }
}
// An editor is open in the editor area: the instance opens one file and nothing else. Read from the editor groups — not from
// the page's code editors, which VS Code 1.148.0 keeps in its panels with no file open, and which show no line of an open
// file while the window is hidden (covered, on a desktop) [executed 2026-11-30, 1.148.0].
const EDITOR_OPEN = `!!document.querySelector('.editor-group-container:not(.empty)')`;
// No editor is open and no code editor of the workbench has the focus. VS Code has no active text editor then, and the daily
// command reports that before it asks LeetCode. With no file open alone it does not: given the focus to a code editor of a
// panel (FOCUS_EDITOR finds one), VS Code 1.148.0 handed that to the command as the active editor, and the problem was
// fetched and inserted there [executed 2026-11-30].
const NO_EDITOR = `!(${EDITOR_OPEN}) && !document.activeElement?.closest('.monaco-editor')`;
// Takes the focus off whatever has it. After "View: Close All Editors" VS Code leaves it on the page's body, where a key
// reaches its keybinding service [executed 2026-11-30, 1.74.0 and 1.148.0].
const NO_EDITOR_FOCUS = `document.activeElement?.blur()`;
// The find widget's own input: opened by cmd+f / ctrl+f, it has the focus, and the key is pressed there with the widget open.
const FOCUS_FIND = `[...document.querySelectorAll('.find-widget input, .find-widget textarea, .find-widget .native-edit-context')][0]?.focus()`;
// True while the active tab is the file `name`: both versions label a tab with its file name [executed 2026-11-30, 1.74.0 and 1.148.0].
const ACTIVE_TAB = (name) => `document.querySelector('.editor-group-container.active .tab.active')?.getAttribute('aria-label') === ${JSON.stringify(name)}`;
// Where the code editor of the active editor group takes the focus of a key — not a code editor of a panel or of the chat, which
// FOCUS_EDITOR may find too —: a native edit context in 1.148.0, a hidden textarea in 1.74.0. Both are in the page while the
// window is covered, when no line of the file is drawn (INFRA-25).
const FILE_FOCUS_TARGET = ['.native-edit-context', 'textarea.inputarea'].map((target) => `.editor-group-container.active .editor-instance .monaco-editor ${target}`).join(', ');
// True once the instance shows the file `name` it was started with: an editor open in the editor area (EDITOR_OPEN), its active tab
// that file, and the file's code editor there to take a key. Not `.monaco-editor .view-line`, which VS Code 1.148.0 has in its panels
// with no file open, and which an open file has none of while the window is covered (INFRA-25).
const LAUNCHED = (name) => `(${EDITOR_OPEN}) && (${ACTIVE_TAB(name)}) && !!document.querySelector(${JSON.stringify(FILE_FOCUS_TARGET)})`;
// True while what has the focus lies inside what `selector` matches.
const FOCUS_IS_INSIDE = (selector) => `!!document.activeElement?.closest(${JSON.stringify(selector)})`;
// Where a key is pressed with the focus outside every editor (VIEWS and TERMINAL below): the list of the Explorer's file tree; the
// read-only editor of the Output panel, which takes the focus on a native edit context in 1.148.0 and on a hidden textarea in
// 1.74.0, as a code editor does; and the element xterm keeps a terminal's keys on, a hidden textarea [executed 2026-12-01, macOS,
// VS Code 1.74.0 and 1.148.0]. That element is there once the terminal has opened, which takes a moment after its command.
const FOCUS_EXPLORER = `[...document.querySelectorAll('.explorer-folders-view .monaco-list')][0]?.focus()`;
const FOCUS_OUTPUT = `document.querySelector('.output-view .monaco-editor .native-edit-context, .output-view .monaco-editor textarea.inputarea')?.focus()`;
// ...and the input of the Command Palette, which has the focus from the moment the palette opens [executed 2026-12-02, macOS, 1.148.0 and 1.74.0].
const FOCUS_PALETTE = `document.querySelector(${JSON.stringify(PALETTE_INPUT_ELEMENT)})?.focus()`;
// ...and the list of the Problems view — the one `monaco-list` of its panel, with a row for the file and one for each of its problems
// [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0].
const FOCUS_PROBLEMS = `document.querySelector('.markers-panel .monaco-list')?.focus()`;
const TERMINAL_KEYS = '.terminal-wrapper .xterm textarea.xterm-helper-textarea';
const FOCUS_TERMINAL = `document.querySelector(${JSON.stringify(TERMINAL_KEYS)})?.focus()`;
// True while VS Code shows a message that holds every text given: in a toast, or in what it announces to assistive technology,
// which is in the page with the window hidden too, when no toast is drawn [executed 2026-11-30, 1.74.0 and 1.148.0].
const MESSAGE_SHOWN = (...texts) => [
  `[...document.querySelectorAll('.notification-list-item, .monaco-alert')]`,
  `.some((item) => ${JSON.stringify(texts)}.every((text) => item.textContent.includes(text)))`,
].join('');
// Empties what VS Code announced to assistive technology. A message stays there until another replaces it — 40 s and more
// (BACKLOG INFRA-24) —, and "Notifications: Clear All Notifications" leaves it [executed 2026-12-01, macOS, 1.74.0 and 1.148.0];
// whether it ever goes by itself was not measured. So it is emptied before a state is reached: the two link commands show the
// same text, and the chord of the second would pass on what the first left.
const CLEAR_ALERTS = `[...document.querySelectorAll('.monaco-alert')].forEach((alert) => { alert.textContent = ''; })`;

// The messages three commands show with no editor and nothing fetched in the instance: `noEditorMessage` of src/fetchAndInsert.ts,
// `noLinkMessage` of src/problemLink.ts and `noProblemMessage` of src/showHints.ts. src/test/unit/keybindingProbe.test.ts holds each
// to its command. [executed 2026-12-01, macOS, 1.74.0 and 1.148.0] The link commands and Show Hints show theirs with the probe's file
// open too; the chord is pressed with no editor, where no file can give them a link or a problem.
const NO_EDITOR_MESSAGE = 'No active editor found. Please open a file first.';
const DAILY_MESSAGE = MESSAGE_SHOWN(NO_EDITOR_MESSAGE);
const LINK_MESSAGE = MESSAGE_SHOWN("No problem link found. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.");
const HINTS_MESSAGE = MESSAGE_SHOWN("No problem found to show hints for. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.");

/**
 * The state in which a command that needs no editor shows its message before LeetCode is asked or anything outside VS Code is
 * touched: no editor open and no code editor focused (NO_EDITOR) — nothing gives the daily command an editor, the link commands a
 * link or Show Hints a problem, as no problem was fetched in the instance. `reach` and `undo` are titles of commands of the
 * Command Palette; `ready` is true once the state is there and false while a message holding `message` is up already — a message
 * left by an earlier chord passes no later one —, and `readyIs` says that in words; `whyNot`, read from the page when the state is not
 * seen, says which part of it was missing. `clear` is run before `reach`: it closes every toast. [read 2026-12-02, 1.74.0's
 * workbench.desktop.main.js] An info toast is purged 15 s after it came, and only while the window has the desktop's focus; in one floor
 * run of eight [executed 2026-12-02, macOS] "Copy Problem Link" never saw its state — the toast of "Open Problem in Browser", which shows
 * the same text, the likely cause: CLEAR_ALERTS empties the announcement, not a toast. A new notification equal to one up closes that
 * one and is shown in its place [read, the same file], so the old toast keeps `ready` false until the key that would raise the new one
 * (INFRA-140).
 */
const noEditorState = (message) => ({
  clear: 'Notifications: Clear All Notifications',
  reach: 'View: Close All Editors',
  ready: `(${NO_EDITOR}) && !(${message})`,
  readyIs: 'a window with no editor and no code editor focused, and no message of an earlier chord',
  whyNot: `[(${NO_EDITOR}) ? '' : 'an editor is open or a code editor has the focus', (${message}) ? 'a message of the command is up already, in a toast or announced' : ''].filter(Boolean).join('; ')`,
  undo: 'View: Reopen Closed Editor',
});

// The palette's title of notifications.clearAllNotifications: it closes every toast, as it does before the state with no editor
// (noEditorState). With a toast up, Escape hides toasts wherever no widget takes the key. [executed 2026-12-02, macOS, VS Code 1.148.0,
// without the extension] With the Explorer's tree focused it ran `notifications.hideToasts`, where the probe reads `list.clear` (INFRA-51's
// mutant; INFRA-127's Why); [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0, without the extension] with the editor of a notebook's
// cell focused and the toast that recommends the Python extension up, it ran `notifications.hideToasts` where the probe reads
// `notebook.cell.quitEdit`, and the state was not got to — passed at a second or a third attempt, after an Escape had hidden the toast
// (INFRA-126). In the notebook's command mode that toast was seen after the key on each version, once, and the check passed; which command
// Escape ran was not read there, nor was it ever in the Problems view — the binding held for both is the Explorer's, by analogy. That
// command is no row of the palette of either version [executed 2026-12-03, macOS, for "Notification"]: 1.149.0 lists Accept Notification
// Primary Action, Clear All Notifications, Show Notifications and the two of Do Not Disturb, and 1.74.0 Clear All Notifications, Show
// Notifications and Toggle Do Not Disturb Mode; "Notifications: Hide Notification Toasts" typed into 1.149.0's lists "similar commands" and
// another first. So each list state names this title in `clear`, and reachAndPress runs it after the state's reach and before each key: a
// toast the reach raised is closed as well, and the attempts of INFRA-111 are not spent on one (INFRA-127). [executed 2026-12-03, macOS,
// both versions, with and without the extension, the page read around the step in one run of each] Without the extension the toast that
// recommends the Python extension was up after the reach of each notebook state — in edit mode again, after the command mode's key and
// undo; what raised it again was not read —; with it the page held none before the step. After the command it held none in either pass,
// the focus was back on the list with its row focused or on the editor of the cell, and no check line that can say it said the state was
// got to at a later attempt: without the extension none of the four list states', with it neither notebook state's — the Explorer's and the
// Problems view's are pressed once in that pass, which retries nothing.
const CLEAR_TOASTS = 'Notifications: Clear All Notifications';

/** The detail of a chord whose last key was not pressed: the state `state` was not seen, `whyNot` (null when not read) saying what was missing. */
const notReadyDetail = (state, whyNot) => `not pressed to the end: after "${state.reach}" the probe does not see ${state.readyIs}${whyNot ? ` (${whyNot})` : ''}. The last key is pressed only once the probe sees that: the one state in which it knows the command reports before it asks LeetCode`;

/**
 * The detail of a chord that ran its command without the probe seeing `what` it shows; `focused`, whether the window had the desktop's
 * focus as the probe looked (null when not read): VS Code hides a QuickPick when the window loses it (INFRA-43). Seen once on 1.74.0
 * [executed 2026-12-02, macOS, one floor run of eight]: "LeetCode: New Problem File" ran and its QuickPick was not seen — cause not
 * known (INFRA-140, INFRA-141).
 */
const notSeenDetail = (what, focused) => `, but the probe does not see ${what}: the build in out/ is stale, the extension did not activate, or the command no longer shows it${focused === false ? "; the window did not have the desktop's focus as the probe looked, and VS Code hides a QuickPick when the window loses it (INFRA-43)" : ''}`;

/**
 * What the probe can see of a command, to tell that its chord ran it: `seen`, an expression of the workbench page that is
 * true while the command shows what it does, and `what` that is — `seen` a function where the expression names the port of
 * `refusingProxy`. The two list commands open the QuickPick. The daily command, the two link commands and Show Hints report
 * with no editor before they ask LeetCode, open a browser or write the clipboard, so their chords are pressed with none. The
 * refresh command always asks LeetCode: in the instance that cannot reach it, its message says so. A command missing here is
 * not judged: its chord is not pressed to the end.
 *
 * `state`, for a command that shows what it does in a state the instance does not start in (noEditorState): what brings it about
 * and undoes it, and the expression that is true once it is there.
 */
const SHOWN = {
  'leetcode.fetchProblem': { seen: QUICK_INPUT_OPEN, what: 'its QuickPick' },
  'leetcode.newProblemFile': { seen: QUICK_INPUT_OPEN, what: 'its QuickPick' },
  'leetcode.fetchDailyProblem': { seen: DAILY_MESSAGE, what: 'its message, shown with no editor', state: noEditorState(DAILY_MESSAGE) },
  // What the refresh command shows when its request is refused: `Error: ` and the `network` error of src/leetcodeApi.ts, whose detail names
  // the proxy. [executed 2026-12-01, macOS] 1.74.0: "connect ECONNREFUSED 127.0.0.1:<port>"; 1.148.0: "Failed to establish a socket
  // connection to proxies: PROXY 127.0.0.1:<port>". The port is read: a message of a request that left the machine passes nothing.
  'leetcode.refreshProblemList': {
    seen: (port) => MESSAGE_SHOWN('Could not reach LeetCode (', `127.0.0.1:${port}`),
    what: 'its message that LeetCode cannot be reached, shown in an instance whose proxy refuses every request',
  },
  'leetcode.openProblemInBrowser': { seen: LINK_MESSAGE, what: 'its message, shown with no editor', state: noEditorState(LINK_MESSAGE) },
  'leetcode.copyProblemLink': { seen: LINK_MESSAGE, what: 'its message, shown with no editor', state: noEditorState(LINK_MESSAGE) },
  'leetcode.showHints': { seen: HINTS_MESSAGE, what: 'its message, shown with no editor', state: noEditorState(HINTS_MESSAGE) },
};

/**
 * What is added to the environment of the instance with the extension: a proxy for HTTP and for HTTPS on `port` of 127.0.0.1 — one
 * that nothing listens on —, in both spellings the bundled axios reads (it takes the lower-case one first), and no host exempt from
 * it. Every request the extension makes is refused there, whatever its scheme. [executed 2026-12-01, macOS, 1.74.0 and 1.148.0: the chord
 * of the refresh command showed `Could not reach LeetCode (… 127.0.0.1:<port>)` — with `https_proxy` and `HTTPS_PROXY` alone, then with all
 * six; the probe's read of the key that ran the command took 2.8 s on each version, 0.8 s of which are its own pauses.]
 * src/test/unit/keybindingProbe.test.ts holds axios to reading the environment, for either scheme.
 */
const refusingProxy = (port) => {
  const proxy = `http://127.0.0.1:${port}`;
  return { HTTP_PROXY: proxy, http_proxy: proxy, HTTPS_PROXY: proxy, https_proxy: proxy, NO_PROXY: '', no_proxy: '' };
};

// The snippet the probe writes into the profile of the run that presses in CONTEXTS: "Snippets: Insert Snippet" lists it,
// its prefix is typed before the suggest widget is opened, and its two tab stops keep the editor in snippet mode once inserted.
const SNIPPET = { prefix: 'probesnip', body: ['alpha ${1:second} beta $2 gamma'] };

// How often ctrl+space is pressed, at most, until the log says a suggestion of the list has the focus (reachFocusedSuggestion).
const SUGGEST_ATTEMPTS = 10;

/**
 * Whether `key` — what `resolve` reports of a ctrl+space — says the suggest widget is open with a suggestion of its list focused:
 * VS Code ran `toggleSuggestionDetails`, which it binds to ctrl+space under `suggestWidgetHasFocusedSuggestion` alone. With the widget
 * open and no suggestion focused, ctrl+space runs `focusSuggestion` (`… && !suggestWidgetHasFocusedSuggestion`); with none open,
 * Trigger Suggest (INFRA-28).
 */
const focusedSuggestion = (key) => key?.command === 'toggleSuggestionDetails' && namesKey(key.when, 'suggestWidgetHasFocusedSuggestion');

/**
 * Brings the suggest widget up with SNIPPET listed and focused, and gives what proved it — the binding the log names, in words —, or
 * null when it never came. SNIPPET's prefix is typed at the end of the file's first line, which is empty (launch), after a space: typed
 * into a word — before "alpha", where the cursor starts in a file that begins with text — the widget said "No suggestions."
 * [executed 2026-12-01, macOS, 1.148.0]. ctrl+space is pressed until the log says a suggestion is focused, SUGGEST_ATTEMPTS times
 * at most: the widget comes some time after the key — none was in the page right after it, the list 1.5 s later —, and a ctrl+space
 * before it is there triggers it again, one while it lists nothing focused focuses the first suggestion. The one that proves it shows
 * the suggestion's details, which stay: a press more to hide them found the widget gone once, on 1.148.0 (INFRA-26's run), and Escape
 * after the key proves the widget is still up (`leftThrough`).
 */
async function reachFocusedSuggestion(app, attempts = SUGGEST_ATTEMPTS) {
  await app.focus(FOCUS_EDITOR);
  await app.text(` ${SNIPPET.prefix}`);
  const tried = []; // what each ctrl+space ran: named in the check's detail when nothing proved the state
  // A ctrl+space the log has no resolution of is one more try, named, not the end of the run (resolve throws for it).
  const press = () => app.resolve(['ctrl', 'space'], { stay: true }).catch(() => ({ command: 'no resolution in the log' }));
  for (let attempt = 0; attempt < attempts; attempt++) {
    const key = await press();
    tried.push(key.command ?? 'nothing');
    if (focusedSuggestion(key)) {
      return { proof: `ctrl+space ran ${key.command}, when: ${key.when}`, tried };
    }
  }
  return { proof: null, tried };
}

// The notebook of the run that presses in CONTEXTS (launch writes it), and where a key is pressed in it: the list of its cells, which
// VS Code's notebook editor draws in an overlay of its own — not under `.editor-instance`, where FOCUS_EDITOR would find a text editor.
const NOTEBOOK = 'probe.ipynb';
const NOTEBOOK_CELLS = { cells: [0, 1].map((n) => ({ cell_type: 'code', metadata: {}, source: [`n${n} = ${n}`], outputs: [], execution_count: null })), metadata: {}, nbformat: 4, nbformat_minor: 5 };
const FOCUS_NOTEBOOK = `document.querySelector('.notebookOverlay .monaco-list')?.focus()`;
/**
 * The key VS Code binds to `notebook.cell.joinBelow` under `notebookEditorFocused` on `platform` — ⌃⌥J on macOS, Win+Alt+J elsewhere
 * (INFRA-26; on Windows and Linux read from the defaults: pressed there, not measured, INFRA-114) —: what proves a notebook editor has the focus.
 */
const notebookKey = (platform) => (platform === 'darwin' ? ['ctrl', 'alt', 'j'] : ['alt', 'cmd', 'j']);
/** Whether `key`, as `resolve` reports it, is VS Code's own binding of a focused notebook editor. */
const joinedBelow = (key) => key?.command === 'notebook.cell.joinBelow' && namesKey(key.when, 'notebookEditorFocused');

/**
 * Opens NOTEBOOK by Quick Open, typed its absolute path (quickOpenText, INFRA-223), and gives { proof, tried } as reachFocusedSuggestion does. Opened from the command line with the window,
 * a notebook came up as JSON in a text editor [executed 2026-12-01, macOS, 1.74.0 and 1.148.0; the notebook editor's contributions are
 * not there yet then]; through Quick Open it came up in the notebook editor with its list of cells focused. The state is proved by
 * notebookKey, which then ran `notebook.cell.joinBelow, when: notebookEditorFocused` on both versions — and joined the two cells, which
 * the context's undo reverts.
 *
 * Quick Open not open within `wait`: the state is given up — "Quick Open did not open", and reachAndPress reaches anew —, and the key was
 * pressed: an Escape follows it and the page is read closed after it, `wait` ms at most (INFRA-143). Before, this branch pressed nothing,
 * and a Quick Open that came up from that key after the wait — shown late, or not at all by a page that does not render it — stayed up.
 * The Escape is pressed though the page never showed the widget: the key was pressed, and what it opened in VS Code is open whether or
 * not the page shows it. With nothing up the Escape goes to what has the focus, as `resolve` presses one where its state is not seen; with
 * the focus in a plain editor it ran nothing [executed, the throwaway below: the Escape pressed after Quick Open had closed resolved to no
 * command on 1.149.0, and 1.74.0's log, for the Escape after it, said that no when clause matched the context]. A page that reads Quick
 * Open open after the Escape is left to the failure, and nothing more is pressed there.
 * [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0, without the extension; a throwaway since removed] The page showed Quick
 * Open at its first read after the key, 8 to 14 ms after its press returned: a Quick Open not shown within the wait was not brought about,
 * and this branch was not entered in an instance. The reach was not run through reachAndPress there. With Quick Open left up 1.5 s by the
 * key alone: Escape closed it — 1.149.0 logged `workbench.action.closeQuickOpen, when: inQuickOpen`; 1.74.0 gave the probe no line of that
 * key to read, as it does not for the palette's —; on another left up so, the key ran `workbench.action.quickOpenNavigateNextInFilePicker,
 * when: inFilesPicker && inQuickOpen`, a built-in extension's binding, the picker stayed up, and the reach pressed into it went on in it
 * and passed; on a third, "Notifications: Clear All Notifications" ran from the palette opened over it, which left no quick input open. So
 * the Why of INFRA-143 said more than VS Code does — with Quick Open up, its key does not toggle it closed —, and in reachAndPress, where
 * `clear` runs after a reach that did not get there, the palette met the leftover first. A Quick Open that comes up later than the page
 * read closed is left to that palette too.
 */
async function reachNotebook(app, wait = 5000) {
  await app.press(MAC ? ['cmd', 'p'] : ['ctrl', 'p']);
  if (!(await waitFor(() => app.inPage(QUICK_INPUT_OPEN), wait))) {
    await app.press(['escape']); // the key was pressed: what it opened is not left up for the next attempt (INFRA-143)
    await waitFor(() => app.inPage(`!(${QUICK_INPUT_OPEN})`), wait);
    return { proof: null, tried: ['Quick Open did not open'] };
  }
  await app.text(quickOpenText(app, NOTEBOOK));
  if (!(await waitFor(() => app.inPage(`!!document.querySelector('.quick-input-widget .monaco-list-row.focused')?.textContent.includes(${JSON.stringify(NOTEBOOK)})`), wait))) {
    const held = await readPageHeld(app); // before the Escape, which closes what it reads (INFRA-222)
    await app.press(['escape']);
    return { proof: null, tried: [`Quick Open did not list ${NOTEBOOK} first — ${held}`] };
  }
  await app.press(['enter']);
  if (!(await waitFor(() => app.inPage(FOCUS_IS_INSIDE('.notebookOverlay')), 10_000))) {
    return { proof: null, tried: [`${NOTEBOOK} opened in no notebook editor that took the focus`] };
  }
  const key = await app.resolve(notebookKey(process.platform), { focus: FOCUS_NOTEBOOK, stay: true });
  return { proof: joinedBelow(key) ? `${key.label} ran ${key.command}, when: ${key.when}` : null, tried: [key.command ?? 'nothing'] };
}

// True while what has the focus lies in the code editor of a cell of the notebook: edit mode, where VS Code puts the focus when a cell is
// edited — on a native edit context in 1.149.0, on a hidden textarea in 1.74.0, each inside the cell's editor container [executed
// 2026-12-03, macOS, right after Enter]. The edit mode state's `focus` as well: its reach leaves the focus there by Enter, a key of VS
// Code's own, and this gives it to nothing — it reads where it is.
const NOTEBOOK_CELL_EDITOR = FOCUS_IS_INSIDE('.notebookOverlay .cell-editor-container .monaco-editor');
/** Whether `key` — what `resolve` reports of an Enter — ran VS Code's own way into edit mode: `notebook.cell.edit`, which gives the editor of the focused cell the focus. The command alone, where joinedBelow asks for the key too: the clauses differ between the versions, and from whichever state it applies in, the command does the same. */
const enteredEdit = (key) => key?.command === 'notebook.cell.edit';
/**
 * Opens NOTEBOOK as reachNotebook does — its list of cells focused, a cell of it: command mode — and enters edit mode by a key of VS Code's
 * own, Enter, which runs `notebook.cell.edit` there and gives the editor of the focused cell the focus. Gives { proof, tried } as
 * reachNotebook does: what the log says of Enter is the proof. [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0] Enter ran
 * `notebook.cell.edit, when: notebookCellListFocused && notebookEditable && !inputFocus` on 1.74.0, and `notebook.cell.edit, when:
 * notebookCellListFocused && !editorHoverFocused && !inputFocus && !notebookOutputInputFocused` on 1.149.0. The focus is left where Enter put
 * it, and the first key is pressed there. Where Quick Open opened the notebook with a cell's editor focused — so once on 1.149.0, reopened
 * after it was closed in edit mode: the focus was read after Quick Open in nine opens there, on the list in eight, and in four on 1.74.0,
 * all on the list —, FOCUS_NOTEBOOK gives the list the focus first: how Quick Open opened the notebook is not held, the state pressed in is.
 */
async function reachNotebookEdit(app, wait) {
  const opened = await reachNotebook(app, wait);
  if (!opened.proof) {
    return opened;
  }
  const key = await app.resolve(['enter'], { focus: FOCUS_NOTEBOOK, stay: true });
  return { proof: enteredEdit(key) ? `${key.label} ran ${key.command}, when: ${key.when}` : null, tried: [...opened.tried, key.command ?? 'nothing'] };
}

/**
 * Leaves a notebook as its reach found it on disk — reverted, for the key that proved command mode joined its cells — and closed: the active
 * file is probe.txt again, as the states before it and the chords after it need. Only with the notebook the active tab: a reach that did
 * not open it leaves another file there, which is not to be reverted.
 */
const closeNotebook = async (app) => {
  if (await app.inPage(ACTIVE_TAB(NOTEBOOK))) {
    await app.runCommand('View: Revert and Close Editor');
  }
};

/**
 * States of an editor in which VS Code binds keys it binds nowhere else: a default binding's `when` clause is at its
 * narrowest there. Without the extension each chord's first key is pressed in each and must be bound to nothing; with it, each first key
 * of the chords that apply in the state must start a chord there — in a state that has the focus in no editor (`noEditor`) a chord that
 * asks for an editor's focus does not apply (`applyingIn`, INFRA-122).
 * `reach(app)` brings the state about, once for every distinct first key, and `undo(app)` leaves it after each key (`reachAndPress`);
 * `focus` is the expression run before the key, as in `resolve`. The state is seen by `leftThrough`, the context key in the `when` clause
 * of the binding Escape resolves to right after the key — one that leaves the state —, by `at`, an expression of the page that is true
 * there, read right after the key, with `atIs`, that in words, or by both; a state may name the command Escape runs too (`leftTo`).
 *
 * [executed 2026-11-30, macOS, VS Code 1.74.0 and 1.148.0, without the extension] Escape after a key pressed in each state:
 * `closeFindWidget, when: editorFocus && findWidgetVisible` (1.74.0 adds `&& !isComposing`), `hideSuggestWidget, when:
 * suggestWidgetVisible && textInputFocus` and `leaveSnippet, when: inSnippetMode && textInputFocus` (1.74.0: `editorTextFocus
 * && inSnippetMode`). The suggest widget opens on ctrl+space with SNIPPET's prefix typed: typing the prefix — key by key or
 * inserted at once — opened no widget on its own, and "Trigger Suggest" from the palette ran "Trigger Inline Suggestion",
 * which the palette lists first — since INFRA-4 the probe presses no Enter on a row that is not the command's. Since INFRA-28 the
 * prefix is typed as a word of its own, and the state is the widget listing SNIPPET with it focused (reachFocusedSuggestion).
 * Since INFRA-26 a notebook too, opened by Quick Open (reachNotebook): a state with a binding of its own next to the chords' first key.
 * Its list of cells focused is the notebook's command mode (INFRA-68b) [executed 2026-12-02, macOS, 1.148.0, without the extension]: opened
 * by Quick Open, the notebook's list had the focus with a cell focused and no editor of it; alt+cmd+j was bound to nothing, and Escape ran
 * `list.clear, when: listFocus && listHasSelectionOrFocus && !inputFocus && !treestickyScrollFocused`. With the focus given to the editor of
 * a cell — edit mode — [executed 2026-12-02, macOS, 1.148.0, without the extension, a throwaway], the key was bound to nothing as well and
 * Escape ran `notebook.cell.quitEdit, when: inputFocus && notebookEditorFocused && !editorHasMultipleSelections && !editorHasSelection &&
 * !editorHoverVisible && !inlineChatFocused`. So since INFRA-68b the page says command mode of the notebook — the list focused, a cell focused
 * and no editor —, where it said the focus was in the notebook, which edit mode satisfies too; and Escape is read there.
 * Since INFRA-126 edit mode is a state of its own, after command mode (reachNotebookEdit): reached from it by Enter, a key of VS Code's own;
 * the page says the editor of a cell has the focus, and Escape is held to its command as well as to the key — `leftTo` beside `leftThrough`,
 * for `notebookEditorFocused` alone would pass for any binding of a focused notebook. [executed 2026-12-03, macOS, VS Code 1.74.0 and
 * 1.149.0, without the extension and with it] Enter ran `notebook.cell.edit`; alt+cmd+j was bound to nothing there and with the extension
 * started a chord; Escape ran `notebook.cell.quitEdit` under the clause above, which 1.74.0 words without `!inlineChatFocused`. An editor
 * has the focus there, so every chord applies in it, as in a plain editor (applyingIn).
 * Since INFRA-127 both notebook states close every toast before each key (`clear`, CLEAR_TOASTS): with the toast that recommends the
 * Python extension up, Escape in edit mode ran `notifications.hideToasts`, where the check reads `notebook.cell.quitEdit` (INFRA-126);
 * in command mode the toast was once seen after the key, and the command was not read — CLEAR_TOASTS has both.
 */
const CONTEXTS = [
  {
    is: 'the suggest widget open with a suggestion focused',
    reach: reachFocusedSuggestion,
    focus: FOCUS_EDITOR,
    leftThrough: 'suggestWidgetVisible',
    // What reach proved: VS Code's log said the list holds a focused suggestion (focusedSuggestion).
    proves: 'a suggestion of the list has the focus',
  },
  {
    is: 'the find widget open',
    reach: async (app) => {
      await app.focus(FOCUS_EDITOR);
      await app.press(MAC ? ['cmd', 'f'] : ['ctrl', 'f']);
      // A round trip to the page, so that what the log says of this key is in before the next key's lines begin: else it could be
      // read there as a key the probe did not press (strayKeys).
      await app.inPage('1');
    },
    focus: FOCUS_FIND,
    leftThrough: 'findWidgetVisible',
    // The log says the widget is open; that its input has the focus — where VS Code binds the widget's own keys — the page says.
    at: FOCUS_IS_INSIDE('.find-widget'),
    atIs: 'the find input has the focus',
    // The focus is in the widget's input, in no editor: a chord that asks for an editor's focus does not apply here (applyingIn, INFRA-122).
    noEditor: true,
  },
  {
    is: 'snippet mode',
    reach: (app) => app.pick('Snippets: Insert Snippet'),
    focus: FOCUS_EDITOR,
    leftThrough: 'inSnippetMode',
  },
  {
    is: 'a Python file open',
    reach: (app) => app.runCommand('View: Open Next Editor'),
    undo: (app) => app.runCommand('View: Open Previous Editor'),
    focus: FOCUS_EDITOR,
    // The log names no file: the active tab, and that the editor of it has the focus of the key, are read from the page.
    at: `(${ACTIVE_TAB('probe.py')}) && (${FOCUS_IS_INSIDE('.editor-group-container.active .editor-instance')})`,
    atIs: 'probe.py is the active tab and its editor has the focus',
  },
  {
    is: 'a notebook open in command mode, a cell focused and its editor not',
    reach: reachNotebook,
    undo: closeNotebook,
    // A toast up while the list has the focus takes Escape from it (CLEAR_TOASTS): every toast is closed before each key.
    clear: CLEAR_TOASTS,
    focus: FOCUS_NOTEBOOK,
    proves: 'a notebook editor has the focus',
    // Command mode (INFRA-68b), by the page right after the key — the list of cells has the focus, a cell of it is focused and no editor in
    // the notebook has it; with a cell's editor focused, edit mode, the focus is in the notebook too —, and by the log: Escape then runs
    // list.clear, as VS Code binds it for a list that has the focus with a row of it focused and no input focused. That clause names no
    // notebook: the proof above and the page say it is the notebook's list.
    leftThrough: 'listFocus',
    at: `(${FOCUS_IS_INSIDE('.notebookOverlay .monaco-list')}) && !!document.querySelector('.notebookOverlay .monaco-list-row.focused') && !(${FOCUS_IS_INSIDE('.notebookOverlay .monaco-editor')})`,
    atIs: "the list of the notebook's cells has the focus, a cell is focused and no editor in the notebook has the focus",
    // Command mode has the focus in no editor, as `at` says: a chord that asks for an editor's focus does not apply here (applyingIn, INFRA-122).
    noEditor: true,
  },
  {
    is: 'a notebook open in edit mode, the editor of a cell focused',
    reach: reachNotebookEdit,
    // Closed as the state before it, which reverts what its reach changed: nothing was typed into the cell, for no chord's first key is
    // a character.
    undo: closeNotebook,
    // With a toast up, Escape hides toasts instead of quitting the cell's editor: every toast is closed before each key (CLEAR_TOASTS).
    clear: CLEAR_TOASTS,
    // The reach leaves the focus in the editor of a cell, by Enter — a key of VS Code's own —: the expression gives it to nothing, it reads
    // where it is.
    focus: NOTEBOOK_CELL_EDITOR,
    // What reach proved: VS Code's log said Enter ran notebook.cell.edit (enteredEdit).
    proves: 'the editor of a cell has the focus',
    // By the log: Escape runs notebook.cell.quitEdit under notebookEditorFocused — the command held too (`leftTo`), for the key alone
    // is every binding of a focused notebook —, and by the page: the focus is in the editor of a cell.
    leftThrough: 'notebookEditorFocused',
    leftTo: 'notebook.cell.quitEdit',
    at: NOTEBOOK_CELL_EDITOR,
    atIs: 'the editor of a cell of the notebook has the focus',
  },
];

// The file with a problem in it, which the Problems view lists (launch writes it; VIEWS): one line that is no JavaScript. Opened in a
// folder with no configuration, VS Code's own TypeScript support reports `Expression expected.` of it — ts1109 — on both versions
// [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0].
const PROBLEM_FILE = 'probe.js';
const PROBLEM_SOURCE = 'const x = ;\n';
const PROBLEM_MESSAGE = 'Expression expected';
// True while the Problems view lists a row holding that message.
const PROBLEM_LISTED = `[...document.querySelectorAll('.markers-panel .monaco-list-row')].some((row) => row.textContent.includes(${JSON.stringify(PROBLEM_MESSAGE)}))`;

/**
 * Gives the Problems view a problem to list — PROBLEM_FILE's — and its list the focus with a row focused, where the first key is pressed
 * (VIEWS). Each wait that runs out — `timeout` ms at most — is an error saying so, as a terminal's is: what the state is held by here is
 * the problem, which is the TypeScript server's — it starts when the file opens. [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0] The
 * view is focused first, while nothing is wrong in the folder: with no problem listed, "Problems: Focus on Problems View" leaves the focus
 * outside the list — on the view's message (1.74.0), on the workbench's own container (1.149.0). Quick Open then opens the file — by its path, quickOpenText —, and the view
 * lists its problem about half a second later. The list takes the focus from the page — on 1.74.0 the file's editor had it —, and `down` gives
 * the file's row the focus, the list's first (read: `monaco-list-row focused selected`, its text `probe.js` and the count; the problem's row
 * follows it):
 * from no row focused, VS Code binds Escape to nothing there (INFRA-110). The palette is not used
 * right after Quick Open:
 * [executed 2026-12-03, macOS, 1.74.0, a throwaway with the command after Quick Open] opened by `runCommand` in the turn Quick Open closed,
 * the palette read ">" in its input 5 s on, its first row another command's (`runFromPalette`'s error); whether Quick Open's widget, still
 * up, answered its wait for a quick input, and where the title went, was not read.
 */
async function reachProblems(app, timeout = DEADLINE) {
  await app.runCommand('Problems: Focus on Problems View');
  await app.press(MAC ? ['cmd', 'p'] : ['ctrl', 'p']);
  if (!(await waitFor(() => app.inPage(QUICK_INPUT_OPEN), timeout))) {
    throw new Error(`Quick Open did not open within ${timeout} ms: ${PROBLEM_FILE}, which gives the Problems view a problem, cannot be opened`);
  }
  await app.text(quickOpenText(app, PROBLEM_FILE));
  const listedFirst = `!!document.querySelector('.quick-input-widget .monaco-list-row.focused')?.textContent.includes(${JSON.stringify(PROBLEM_FILE)})`;
  if (!(await waitFor(() => app.inPage(listedFirst), timeout))) {
    const held = await readPageHeld(app);
    await app.press(['escape']);
    throw new Error(`Quick Open did not list ${PROBLEM_FILE} first within ${timeout} ms: its Enter would open another file, and the Problems view no problem of the probe's — ${held}`);
  }
  await app.press(['enter']);
  if (!(await waitFor(() => app.inPage(ACTIVE_TAB(PROBLEM_FILE)), timeout))) {
    throw new Error(`${PROBLEM_FILE} did not become the active tab within ${timeout} ms after Enter in Quick Open`);
  }
  if (!(await waitFor(() => app.inPage(PROBLEM_LISTED), timeout))) {
    throw new Error(`the Problems view listed no problem of ${PROBLEM_FILE} within ${timeout} ms after it was opened: with no row to focus, the key would be pressed in a list where VS Code binds Escape to nothing`);
  }
  await app.focus(FOCUS_PROBLEMS);
  await app.press(['down']);
}

/**
 * Places of the window with the focus outside every editor, in which six of the chords apply as well: they hold `when: !terminalFocus`,
 * so the first key is the extension's in the Explorer, in a panel and in the Command Palette's input too (the other three hold `editorTextFocus`).
 * Without the extension each chord's first key is pressed in each, as in CONTEXTS, and must be bound to nothing there; with it, the first key
 * of the chords that apply there (outsideEditors) must start a chord in each, and no other key is pressed there (INFRA-68a). `reach` gives
 * the place the focus by a command of the Command Palette, or — the palette itself — by F1, a key of VS Code's own; `focus` keeps it there
 * — not FOCUS_EDITOR, which would hand the key to a code editor —; right after the key the page says it was pressed there (`at`). In the
 * Explorer, Escape is read as well (`leftThrough`): it runs the command that clears a focused list. The instance opens the folder of the
 * probe's files for the Explorer: with no folder it has no file tree, and the command focuses an empty view.
 *
 * [executed 2026-12-01, macOS, VS Code 1.74.0 and 1.148.0, without the extension] alt+cmd+j: `No keybinding entries` in both.
 * After "File: Focus on Files Explorer" the tree's list has the focus, and Escape runs `list.clear, when: listFocus &&
 * listHasSelectionOrFocus && !inputFocus` (1.148.0 adds `&& !treestickyScrollFocused`); after "Output: Focus on Output View" the
 * Output editor has it, and Escape is bound to nothing there. That clearing leaves the list its focus and no row of it focused, and
 * "File: Focus on Files Explorer" again gives no row the focus — nor the focus given to an editor first [executed 2026-12-01, macOS,
 * both versions, a manifest of two first keys] —: for the second key Escape was bound to nothing. So `down` is pressed after the
 * command: from no row focused it gave the first row the focus, and Escape ran `list.clear` again (INFRA-110). Where the command
 * had focused a row itself — the active file's, on the first reach — `down` leaves that row the focus, opens no file and changes
 * none [executed 2026-12-02, macOS, both versions: probe.txt active and no tab changed after each reach].
 *
 * [executed 2026-12-02, macOS, VS Code 1.74.0 and 1.148.0, with and without the extension] After F1 the palette is open, its input — an
 * `input` in `.quick-input-widget` — has the focus, and alt+cmd+j is bound to nothing there without the extension; with it the key starts a
 * chord. Escape is read from the palette by 1.148.0 alone: it ran `workbench.action.closeQuickOpen, when: inQuickOpen`. On 1.74.0 it left
 * the log no line at all, neither after "Received keydown" nor a soft dispatch — with the extension, the Escape that was to end the chord
 * left none either, and the one after it was bound to nothing —; the palette was closed then. So the page alone says the palette was open
 * with its input focused, as it says of the Output panel and of a terminal (INFRA-68b).
 *
 * [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0, with and without the extension] The Problems view (reachProblems): with
 * PROBLEM_FILE open, its list is a `monaco-list` in `.markers-panel` — "Showing 1 problems" —, and the key pressed in it with the file's row
 * focused was bound to nothing without the extension; Escape then ran `list.clear` as in the Explorer, under each version's clause, and with
 * the extension the key started a chord and the Escape after the one that ended it ran `list.clear`. Closed by "View: Revert and Close
 * Editor", the file took its problem from the view — no row was left —, and probe.txt was the active tab again.
 * Since INFRA-127 the Explorer's state and the Problems view's close every toast before each key (`clear`, CLEAR_TOASTS): with a toast up,
 * Escape ran `notifications.hideToasts` with the Explorer's tree focused, where the check reads `list.clear` [executed 2026-12-02, macOS,
 * 1.148.0, INFRA-51's mutant]; in the Problems view not read — the same binding, by analogy.
 */
const VIEWS = [
  {
    is: 'the file tree of the Explorer focused',
    reach: async (app) => {
      await app.runCommand('File: Focus on Files Explorer');
      await app.press(['down']); // a row gets the focus: the command alone gives none once Escape has cleared the list
    },
    // A toast up while the tree has the focus takes Escape from it (CLEAR_TOASTS): every toast is closed before each key.
    clear: CLEAR_TOASTS,
    focus: FOCUS_EXPLORER,
    leftThrough: 'listFocus',
    at: FOCUS_IS_INSIDE('.explorer-folders-view'),
    atIs: 'the Explorer has the focus',
  },
  {
    is: 'the Output panel focused',
    reach: (app) => app.runCommand('Output: Focus on Output View'),
    focus: FOCUS_OUTPUT,
    at: FOCUS_IS_INSIDE('.output-view .monaco-editor'),
    atIs: 'the editor of the Output panel has the focus',
  },
  {
    is: 'the Command Palette open on its input',
    // The palette opens on a key of VS Code's own, its input focused; it takes a moment of its own too, `timeout` ms at most, and one that
    // does not open is an error that says so — as a terminal's is (TERMINAL). Seen by the page alone: on 1.74.0 Escape closed the palette
    // and left no line of the keybinding log (VIEWS).
    reach: async (app, timeout = 5000) => {
      await app.press(['f1']);
      if (!(await waitFor(() => app.inPage(QUICK_INPUT_OPEN), timeout))) {
        throw new Error(`the Command Palette did not open within ${timeout} ms after F1`);
      }
    },
    focus: FOCUS_PALETTE,
    at: `(${QUICK_INPUT_OPEN}) && (${FOCUS_IS_INSIDE('.quick-input-widget input')})`,
    atIs: 'the Command Palette is open and its input has the focus',
  },
  {
    is: 'the Problems view focused on a problem',
    reach: reachProblems,
    // Closes the file, which takes its problem from the view, and leaves the probe's file the active tab again, as the reach found it
    // in the instance without the extension. Only with the file the active tab: a reach that did not open it leaves another file
    // there, which is not to be closed. With the extension the tab before the reach is the one the chords' undo brought back
    // ("View: Reopen Closed Editor"), said there and not held: probe.txt in every run so far [executed 2026-12-03, macOS, both
    // versions] — were it probe.py, this undo would end the run by its error, naming the tab.
    undo: async (app) => {
      if (await app.inPage(ACTIVE_TAB(PROBLEM_FILE))) {
        await app.runCommand('View: Revert and Close Editor');
      }
      if (!(await waitFor(() => app.inPage(ACTIVE_TAB('probe.txt'))))) {
        const tab = await app.inPage(`document.querySelector('.editor-group-container.active .tab.active')?.getAttribute('aria-label') ?? 'none'`);
        throw new Error(`probe.txt is not the active tab after "View: Revert and Close Editor" closed ${PROBLEM_FILE}: the active tab is ${tab}, and the place was not left as it was`);
      }
    },
    // A toast up while the list has the focus takes Escape from it (CLEAR_TOASTS): every toast is closed before each key.
    clear: CLEAR_TOASTS,
    focus: FOCUS_PROBLEMS,
    leftThrough: 'listFocus',
    at: `(${FOCUS_IS_INSIDE('.markers-panel .monaco-list')}) && !!document.querySelector('.markers-panel .monaco-list-row.focused')`,
    atIs: 'the list of the Problems view has the focus, a row of it focused',
  },
];

/**
 * A terminal, where no chord starts: six hold `when: !terminalFocus`. Without the extension the first key is pressed there once and
 * what VS Code resolved it to is reported, not held to nothing: were VS Code to bind the key in a terminal, the extension would not
 * stand in its way. With the extension it is pressed there again and must start no chord. What the terminal then does with the key
 * — whether the shell gets it — is not read: the log tells of VS Code's keybinding service alone.
 * Escape, which `resolve` presses after a key, leaves lines of the log's first pass alone from a terminal ("Soft dispatching keyboard
 * event") and no "Received keydown" line, which is where a key is read from [executed 2026-12-01, macOS, VS Code 1.74.0 and
 * 1.148.0]: so nothing is read of Escape there, and the page alone says that xterm's element of keys had the focus. The terminal
 * opens in a moment of its own after its command: `reach` waits for that element, `timeout` ms at most, and a terminal that does
 * not open is an error that says so — not a check failed for a state the probe "did not get to".
 */
const TERMINAL = {
  is: 'a terminal focused',
  reach: async (app, timeout = DEADLINE) => {
    await app.runCommand('Terminal: Focus on Terminal View');
    if (!(await waitFor(() => app.inPage(`!!document.querySelector(${JSON.stringify(TERMINAL_KEYS)})`), timeout))) {
      throw new Error(`the terminal did not open within ${timeout} ms after "Terminal: Focus on Terminal View"`);
    }
  },
  focus: FOCUS_TERMINAL,
  at: FOCUS_IS_INSIDE('.terminal-wrapper .xterm'),
  atIs: 'the terminal has the focus',
};

/**
 * The chords' first keys, each distinct key once, as the probe presses them: of the chords 'cmd+d cmd+l' and 'cmd+d cmd+d' it keeps
 * [["cmd", "d"]] alone.
 */
const firstKeys = (chords) => [...new Set(chords.map(({ keys }) => keys[0].join('+')))].map((key) => key.split('+'));

/**
 * Presses the chords' distinct first `keys` in the state `context`, each through `press` — which gives what VS Code did with it —,
 * each in the state reached for it alone and, where the state has an `undo`, the state undone after it. Gives what `press` reported
 * of each key, by its label.
 *
 * [executed 2026-12-01, macOS, a manifest with a chord on alt+cmd+u beside those on alt+cmd+j] With one `reach` for every key and
 * one `undo` for the state, "View: Open Next Editor" went back from probe.py to probe.txt on the second reach — the second key was
 * pressed in the probe's own file [1.148.0 in both passes; 1.74.0 without the extension, INFRA-24] —, and that `undo` left probe.py
 * the active tab for the states after [1.148.0 with the extension: INFRA-27's error]. A state that the key's own Escape leaves is
 * reached again as it was; the Explorer's reach and the Problems view's give a row the focus every time (VIEWS).
 *
 * A state may name a command of the palette in `clear`: run after each reach and before each key, at every attempt — a list state, where
 * with a toast up Escape hides toasts instead of clearing the list (CLEAR_TOASTS, INFRA-127). A state that names none runs nothing there.
 *
 * `judge(label, first)`, when given, is called with each key's report as soon as its key was read and the state left, before the next
 * key is pressed (INFRA-76): its check lines print then, so a later key whose read throws — `unresolvedKeyError` — no longer takes
 * those of the keys before it with it. The probe's passes judge through it; the map returned is read by the unit spec alone.
 */
async function reachAndPress(app, context, keys, press, judge, notThere = () => '') {
  const firsts = new Map(); // each key's label → what `press` reported of it
  for (const key of keys) {
    const label = key.join('+');
    let first;
    const missed = []; // why each attempt before the last did not get there: said in the check's detail (attemptsSaid)
    const activated = []; // what VS Code's log of the extension host says was activated in each attempt that missed, the last too where it missed (INFRA-142)
    for (let attempts = 1; attempts <= REACH_ATTEMPTS; attempts++) {
      const began = Date.now(); // where the extension host's log is read from, should this attempt miss (INFRA-142)
      const reached = await context.reach(app); // what proved the state, for a context that proves itself (seenIn)
      // A list state closes every toast before its key (`clear`, CLEAR_TOASTS): with one up, the Escape read for the state hides it instead.
      if (context.clear) {
        await app.runCommand(context.clear);
      }
      first = { ...(await press(key)), reached, attempts, missed: [...missed] };
      if (context.undo) {
        await context.undo(app);
      }
      const why = notThere(first);
      if (!why) {
        break;
      }
      missed.push(why);
      // Read once the miss is known, before the state is reached anew; an `app` that reads no such log keeps an empty entry.
      activated.push(app.activationsSince ? await app.activationsSince(began) : '');
    }
    first = { ...first, activated };
    firsts.set(label, first);
    if (judge) {
      judge(label, first);
    }
  }
  return firsts;
}

/**
 * How often reachAndPress presses a key in its state reached anew when, by `notThere`, the probe did not get there (INFRA-111). [read
 * 2026-12-02, workbench.desktop.main.js of 1.74.0] A change of the completion providers cancels the active suggest session or triggers it
 * again (`completionProvider.onDidChange` in the suggest model): an extension that registers one late — its activation — re-runs the list
 * under the probe, and the state proved before the key is gone after it. [executed 2026-12-02, macOS, 1.74.0 with --floor] Seen in 3 of 11
 * floor runs, never in 18 before: with the extension the Escape that was to end the chord and the one after it bound to nothing, twice;
 * without it, once, Escape bound to nothing after the key. Which provider came then the log does not say. `notThere` gives why a key
 * was pressed outside its state, '' when it was not; the reasons of the attempts before the last are kept for the detail, so a miss
 * passed at a later attempt still says what it was. The last attempt is judged: a key VS Code binds fails all the same, at each attempt
 * where its command also left the state. In ten floor runs after this, one key was pressed again — in the notebook state, at
 * attempt 2 —, and none in the suggest list [executed 2026-12-02, macOS].
 */
const REACH_ATTEMPTS = 3;

/**
 * What a check's detail adds of a key reachAndPress pressed at more than one attempt: why each attempt before the last did not get there
 * (INFRA-111), then what VS Code's log of the extension host says was activated in each attempt that missed — the last included, where it
 * did — (INFRA-142); none for the first, nor of an entry that is empty — an `app` that reads no such log.
 */
const attemptsSaid = ({ attempts, missed = [], activated = [] }) => (attempts > 1
  ? `; got there at attempt ${attempts} of ${REACH_ATTEMPTS}, after ${missed.map((why, index) => `attempt ${index + 1}${why}`).join('; ')} (INFRA-111)`
    + saidActivations(activated)
  : '');

/** The part of a detail that says what the extension host's log names in each attempt that missed: nothing where every entry is empty. */
const saidActivations = (activated) => (activated.some(Boolean)
  ? `${activated.map((said, index) => (said ? `; attempt ${index + 1}: ${said}` : '')).join('')} (INFRA-142)`
  : '');

/**
 * What VS Code's log of the extension host says was activated from the moment `since` to the moment `until` — in milliseconds, as
 * `Date.now()` reads them —, each activation as the log writes it from the extension's id on, oldest first. A retry's line said which
 * attempts missed and why the state was gone, not what came meanwhile: an extension that registers a provider late re-runs the suggest
 * list under the probe [read 2026-12-02, 1.74.0's bundle], and which one is what this names (INFRA-142).
 *
 * [executed 2026-12-03, macOS arm64, VS Code 1.149.0 and 1.74.0] The log is `<profile>/logs/<session>/window1/exthost/exthost.log` on both,
 * and it holds these lines at the level VS Code starts with: "2026-12-03 23:33:28.975 [info] ExtensionService#_doActivateExtension
 * vscode.ipynb, startup: false, activationEvent: 'onNotebookSerializer:jupyter-notebook'" — the time is the machine's clock, in its own
 * zone. An extension activated as another's dependency ends ", root cause: <id>". [executed 2026-12-04, macOS arm64, both versions, a
 * throwaway forcing one miss in the notebook's command mode] the line of an activation was in the file by the miss, which is read a second
 * after the key at the soonest.
 */
const ACTIVATED = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}) \[\w+\] ExtensionService#_doActivateExtension (.+)\r?$/;

function activatedIn(text, since, until) {
  return text.split('\n').flatMap((line) => {
    const found = ACTIVATED.exec(line);
    if (!found) {
      return [];
    }
    const at = new Date(found[1].replace(' ', 'T')).getTime(); // as the log writes it: the clock's local time
    return at >= since && at <= until ? [found[2]] : [];
  });
}

/**
 * VS Code's log of the extension host in the `profile` of an instance the probe started: the file named exthost.log under its logs folder,
 * the newest by its modification time where a window started again and wrote a session of its own; undefined where the profile holds none.
 * A file gone before it is compared, or a link whose target is, throws here — `activationsSince`, its one caller, says so and ends nothing.
 */
function extensionHostLog(profile) {
  const walk = (dir) => {
    try {
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
    } catch {
      return []; // no folder there: the profile's logs are made while the instance starts
    }
  };
  const newest = (a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs;
  return walk(path.join(profile, 'logs')).filter((file) => path.basename(file) === 'exthost.log').sort(newest)[0];
}

/**
 * What the extension host's log in `profile` says was activated from `since` to `until` — now, where `until` is not given —, in words
 * for a check's detail (INFRA-142): the activations, that there are none, or that the log is not there or cannot be read. It throws
 * nothing: what a retry's line says of it is no verdict.
 */
function activationsSince(profile, since, until = Date.now()) {
  const notRead = 'what activated in that attempt is not read';
  try {
    const file = extensionHostLog(profile);
    if (!file) {
      return `VS Code's log of the extension host is not under ${path.join(profile, 'logs')}: ${notRead}`;
    }
    const named = activatedIn(fs.readFileSync(file, 'utf8'), since, until);
    return named.length
      ? `VS Code's log of the extension host says these activated in that attempt: ${named.join('; ')}`
      : "VS Code's log of the extension host says nothing activated in that attempt";
  } catch (error) {
    return `VS Code's log of the extension host could not be read (${error.message}): ${notRead}`;
  }
}

/** Whether a `when` clause has the context key `key` as itself: not negated with `!`, nor as part of a longer name. */
const namesKey = (when, key) => new RegExp(`(?<![\\w!])${key}(?!\\w)`).test(when ?? '');

/**
 * Whether `first` — what `resolve` reports of a key — was pressed while `context` was there, and what says so (`said` goes
 * into the check's detail). A state the probe did not get to is no pass for the key: the check needs both.
 */
function seenIn(context, first) {
  const said = [];
  // A state whose reach proves itself (`proves`) hands on `first.reached`: { proof, tried } — what proved it, or null, and what each
  // key it pressed for that ran.
  if (context.proves) {
    if (!first.reached?.proof) {
      const tried = first.reached?.tried?.length ? ` (it ran ${first.reached.tried.join(', ')})` : '';
      return { there: false, said: ` — the probe did not get there: VS Code's log never said that ${context.proves}${tried}` };
    }
    said.push(`; ${context.proves} (${first.reached.proof})`);
  }
  if (context.leftThrough) {
    if (!first.leftBy) {
      return { there: false, said: ' — the probe did not get there: VS Code logged no resolution of Escape within 2 s' };
    }
    const { command, when } = first.leftBy;
    // A state may name the command Escape runs too (`leftTo`): the key alone is every binding of the state's kind.
    if (!namesKey(when, context.leftThrough) || (context.leftTo && command !== context.leftTo)) {
      return { there: false, said: ` — the probe did not get there: Escape ${outcome(first.leftBy)}` };
    }
    said.push(`; Escape then left through "${command}, when: ${when}"`);
  }
  if (context.at) {
    if (!first.at) {
      return { there: false, said: ' — the probe did not get there' };
    }
    said.push(`; ${context.atIs}`);
  }
  return { there: true, said: said.join('') };
}

/**
 * What the status bar showed of a key that `resolve` reports — `chordMessage`: "Waiting for second key of chord" was in the page —, in
 * words for a check's detail, beside what the log said (`chord`). Said only as far as the probe saw it (INFRA-31): when the log saw a
 * chord and the status bar did not, a keystroke from the desktop may have ended the chord before the page was read — measured with an
 * ArrowRight between the keys (INFRA-4, INFRA-30) —, or the page may not have been drawn yet; the probe cannot tell which, nor that
 * either did. A key that started no chord in the log and none in the status bar gets no word of it.
 */
function statusBarSaid({ chord, chordMessage }) {
  if (chordMessage) {
    return chord ? ', and the status bar says so' : ', although the status bar waits for the second key of a chord';
  }
  return chord
    ? ', but the status bar does not show it: a keystroke from the desktop may have ended the chord, or the page may not have been drawn yet — the probe cannot tell which, nor that either did'
    : '';
}

/**
 * With the extension, whether `first` — what `resolve` reports of a chord's first key pressed in `context` — started the chord there:
 * VS Code's log and its status bar saw the chord, and the probe got to the state (seenIn); and the check's detail (INFRA-27).
 */
function startedIn(context, first) {
  const { there, said } = seenIn(context, first);
  // Not there: what the Escape that ended the chord did tells whether the chord had ended before it (INFRA-28).
  const ended = there || !first.chordEnd ? '' : `; the Escape before, which was to end the chord, ${outcome(first.chordEnd)}`;
  return { ok: !!(first.chord && first.chordMessage && there), detail: `${first.label} ${outcome(first)}${statusBarSaid(first)}${said}${ended}` };
}

/**
 * The error of a key `pressed` — named as the probe presses it, its `label` as the probe prints it — that VS Code `version`'s log gave no
 * resolution of that this probe reads: `since`, the log's lines from the key on, name the key — VS Code's wording has changed —, or none
 * does — the log was on when the instance started (ready), so the key did not reach VS Code's keybinding service, or the log names keys
 * otherwise than this probe reads. The first key of a run ended with the first message, whichever of the two it was (INFRA-4). A line
 * that resolves the key by its scan code in a soft dispatch names it too (softDispatchOf, INFRA-130): read with `soft` — in a terminal,
 * where such a dispatch is read — it is the first message; else a third one says the key was resolved in a soft dispatch alone.
 */
const namedIn = (since, pressed) => since.some((line) => loggedKey(pressed).test(line)) || softDispatchOf(since, pressed) >= 0;
function unresolvedKeyError(version, pressed, since, { soft = false } = {}) {
  const label = pressed.join('+');
  if (!soft && !since.some((line) => loggedKey(pressed).test(line)) && softDispatchOf(since, pressed) >= 0) {
    return `VS Code ${version} resolved the key "${label}" in a soft dispatch alone — the pass that lets an editor or a terminal have a key first — and logged no dispatch of it after, which is what this probe reads outside a terminal.\n${since.join('\n')}`;
  }
  return namedIn(since, pressed)
    ? `VS Code ${version} logged the key "${label}" but no resolution of it that this probe reads: its troubleshooting log has changed.\n${since.join('\n')}`
    : `VS Code ${version} logged no line that names the key "${label}", although a key was logged when the instance started: it did not reach VS Code's keybinding service, or the log names keys otherwise than this probe reads.\n${since.join('\n')}`;
}

/**
 * What `resolve` makes of a key `pressed` it read no resolution of in `since`, the log's lines from the key on (INFRA-130). In a
 * `terminal`, where xterm has a key before VS Code's keybinding service does, a key no line names is reported — not dispatched by
 * that service: the terminal's own — and the run goes on: the terminal's check is a report, not a hold. Anywhere else, and for a key a
 * line names with no resolution read, it is unresolvedKeyError's error, as before.
 */
function unresolvedKey(version, pressed, since, { terminal = false } = {}) {
  if (terminal && !namedIn(since, pressed)) {
    return { chord: false, command: null, when: null, invoked: null, undispatched: true };
  }
  throw new Error(unresolvedKeyError(version, pressed, since, { soft: terminal }));
}

/** Whether a key pressed with `focus` — the expression that gives it its focus — is pressed in a terminal (TERMINAL; INFRA-130). */
const inTerminal = (focus) => focus === FOCUS_TERMINAL;

/**
 * What a key's resolution is once the log is read again after a pause (`resolve`): the read `again` in place of the `first` — a soft
 * dispatch read first is no longer the key's once the pass that acts is logged, and the `soft` of that first read must not stay —,
 * the `first` while the second read has none yet, and nothing when the first read had none (INFRA-130).
 */
const reread = (first, again) => (first ? again ?? first : first);

/**
 * The keys of a chord the probe presses with the extension. All of them for a command of SHOWN, whose effect it waits for
 * on the last. The first key alone for any other command: the last runs the command, which may open a browser, write the
 * clipboard or start a program on the machine, and VS Code's log would not say whether it ran; a key before it would complete a
 * shorter chord that starts the same way. Such a chord is reported as skipped, not passed. (That no command can ask LeetCode
 * in the instance the probe starts — refusingProxy — is what keeps the probe to this machine; it is no reason to press a key.)
 */
function pressedKeys(command, keys) {
  return SHOWN[command] ? keys : keys.slice(0, 1);
}

/**
 * Presses the keys of a chord one after the other — `press(key, last, from)` presses one and gives what `resolve` reports of it, `from`
 * being where the key before it stopped reading the log —, and
 * stops after a key before the last that VS Code's log saw start no chord (INFRA-24): outside a chord the next key is a key of its
 * own, which runs whatever VS Code binds it to where it is pressed — `cmd+o` Open File, `cmd+c` Copy. Gives what each pressed key
 * did, the label of the key that started nothing (null when none did) and the labels of the keys not pressed after it.
 */
async function pressChord(keys, press) {
  const results = [];
  for (const [index, key] of keys.entries()) {
    const last = index === keys.length - 1;
    // From where the key before it stopped reading the log (its `end`), so that nothing logged between the two is read by neither (INFRA-113).
    const result = await press(key, last, results[index - 1]?.end);
    results.push(result);
    // A key from the desktop that came in after it ends the chord too (INFRA-30): the next key would run alone — cmd+r reloaded the window.
    const stray = result.stray ?? [];
    if (!last && (!result.chord || stray.length)) {
      return { results, unstarted: result.label, unpressed: keys.slice(index + 1).map((rest) => rest.join('+')), stray };
    }
  }
  return { results, unstarted: null, unpressed: [], stray: [] };
}

/** The detail of the check "runs" for a chord `pressChord` stopped: the key that started nothing, and what was not pressed after it. */
const unstartedDetail = (unstarted, unpressed, stray = []) => (stray.length
  ? `not pressed to the end: after ${unstarted} a key the probe did not press came in, which ends a chord, so ${unpressed.join(' ')} was not pressed — outside a chord it runs whatever VS Code binds it to there`
  : `not pressed to the end: VS Code's log saw ${unstarted} start no chord, so ${unpressed.join(' ')} was not pressed — outside a chord it runs whatever VS Code binds it to there`);

/** The chords package.json contributes, as VS Code reads them here: 'cmd+d cmd+l' → { command, keys: [['cmd', 'd'], ['cmd', 'l']] }, with the `when` clause of each. */
function contributedChords() {
  const { keybindings } = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).contributes;
  return keybindings
    .map((entry) => ({ command: entry.command, binding: MAC && entry.mac ? entry.mac : entry.key, when: entry.when }))
    .filter((entry) => entry.binding.includes(' '))
    .map((entry) => ({ command: entry.command, keys: entry.binding.split(' ').map((key) => key.split('+')), when: entry.when }));
}

/**
 * Of `chords` — as `contributedChords` reads them —, those that apply with the focus outside every editor: their `when` clause asks for no
 * editor's focus. Today six hold `when: !terminalFocus` and three `editorTextFocus` (src/test/unit/keybindings.test.ts holds each clause). With
 * the extension the first key of these must start a chord in each place of VIEWS (INFRA-68a). Of the other chords nothing is pressed there
 * with the extension: whether a chord that holds `editorTextFocus` starts none outside an editor is not held by the probe.
 */
const outsideEditors = (chords) => chords.filter(({ when }) => !namesKey(when, 'editorTextFocus'));

/**
 * Of `chords`, those that apply in `context` — a state of CONTEXTS, with the extension (INFRA-122). Where the state has the focus in no editor
 * (`noEditor`: the find widget's input has it, or the list of a notebook's cells), it is as outside every editor: a chord that asks for an
 * editor's focus — `when: editorTextFocus` — does not apply there, and the others do, read by `outsideEditors` as in the places of VIEWS
 * (INFRA-68a). In every other state — a snippet, the suggest widget up, a Python file — the editor has the focus, and all of them do, as in a
 * plain editor.
 * [executed 2026-12-02, macOS, 1.148.0 and 1.149.0 — and 1.74.0, where the key was left out of both states —, a manifest with a throwaway
 * `alt+cmd+u cmd+x`, `when: editorTextFocus`, beside the chords on alt+cmd+j, with the extension] With the find input focused and with the
 * notebook's list focused, alt+cmd+u — one chord, asking for an editor's focus — was bound to nothing, where alt+cmd+j, with six chords of
 * `!terminalFocus` among its nine, started a chord in both. So INFRA-27's check, which asked a chord of every first key in every state,
 * passed for the manifest's one first key through those six, and failed for a first key that only such chords have, for what VS Code does
 * by design. With the extension the first key of the chords that apply is pressed in the state, as in VIEWS; a first key that none of them
 * starts is not pressed there, and a line says so (`leftOut`).
 */
const applyingIn = (chords, context) => (context.noEditor ? outsideEditors(chords) : chords);

/** The first keys of `chords` that are none of `applying`'s — of the chords that apply in a state: pressed in none of it with the extension (INFRA-122). */
const leftOut = (chords, applying) => {
  const pressed = firstKeys(applying).map((key) => key.join('+'));
  return firstKeys(chords).filter((key) => !pressed.includes(key.join('+')));
};

/**
 * What VS Code logged for the key the probe pressed — `pressed`, as the probe names it (["cmd", "d"]) —: { chord, command, when,
 * invoked }, or undefined while the log has not caught up, or when no line says VS Code received it. VS Code resolves every key
 * twice, once for the editor and once for the workbench; the second pass acts, and is the one logged after "Received keydown".
 * A key's lines end where those of the next key begin, so a key logged after the probe's is not read for it — a keystroke from
 * the desktop, meant for another app, that lands in the probe's window (INFRA-4) —; the modifiers in that line tell the probe's
 * cmd+d from a d that was typed.
 * [executed 2026-11-30] The summary of a chord's first key: 1.148.0 writes "awaiting 1 more chord(s)", 1.74.0 "matched chord,".
 *
 * With `soft` — a key pressed in a terminal —, a key no "Received keydown" line names is read from its soft dispatch, the first
 * pass, which the terminal asks of the keybinding service before it hands a key to the shell: its lines from the one that resolves
 * the key by its scan code (softDispatchOf), reported with `soft: true`. [read 2026-12-02, CI run 46779746558, ubuntu-latest, VS Code
 * 1.148.0] On Linux ctrl+alt+j in a terminal was logged by that pass alone — "Resolving ctrl+alt+[KeyJ]", "No keybinding entries." —,
 * where macOS and Windows log a dispatch after it (INFRA-130). Anywhere else the soft dispatch is not read: there the pass that acts
 * is the one after "Received keydown".
 */
function keyLog(lines, pressed, { soft = false } = {}) {
  const received = loggedKey(pressed);
  const dispatched = lines.findLastIndex((line) => received.test(line));
  const softly = dispatched < 0 && soft;
  const start = softly ? softDispatchOf(lines, pressed) : dispatched;
  const log = [];
  for (const line of start < 0 ? [] : lines.slice(start + 1)) {
    if (KEY_BEGINS.test(line)) {
      break;
    }
    log.push(line.replace(/^.*\[KeybindingService\]: /, ''));
  }
  const summary = start < 0 ? undefined : log.find((line) => /^\\ (From \d+ keybinding entries|No keybinding entries)/.test(line));
  return { log, summary, softly };
}

function resolution(lines, pressed, { soft = false } = {}) {
  const { log, summary, softly } = keyLog(lines, pressed, { soft });
  if (!summary) {
    return undefined;
  }
  // The first key of a chord: "awaiting 1 more chord(s)" says VS Code 1.148.0, "matched chord," says 1.74.0.
  const chord = /awaiting \d+ more chord|, matched chord,/.test(summary);
  return {
    chord,
    command: chord ? null : /, matched ([^\s,]+)/.exec(summary)?.[1] ?? null,
    // The `when` clause of the binding that matched, as VS Code prints it: null for the first key of a chord and for a key bound to nothing.
    when: chord ? null : /, when: (.+), source: /.exec(summary)?.[1] ?? null,
    invoked: log.reduce((found, line) => /^\+ Invoking command (\S+)\.$/.exec(line)?.[1] ?? found, null),
    ...(softly ? { soft: true } : {}),
  };
}

/**
 * The source VS Code's log names for the binding the key `pressed` matched or whose chord it started — "built-in extension
 * vscode.git", "user extension <id>", "built-in", "user", as both versions print it [read 2026-12-02, workbench.desktop.main.js of 1.74.0
 * and 1.148.0] —, read from the key's own lines as `resolution` reads them; null when the log names none: a key bound to nothing, or
 * no line of the key (INFRA-112).
 */
const bindingSource = (lines, pressed, options) => /, source: (.+)\.$/.exec(keyLog(lines, pressed, options).summary ?? '')?.[1] ?? null;

/**
 * The keys in `lines` of VS Code's log that the probe did not press — none of `pressed` (["cmd", "d"], ["escape"]) —, as the log names
 * them ("modifiers: [], code: ArrowRight"): a keystroke from the desktop, meant for another app, that landed in the probe's window
 * (INFRA-4, INFRA-30). Outside a terminal only the lines that say a key was received count, not a first pass that lets an editor claim it.
 *
 * With `soft` — the keys were pressed in a terminal — a soft dispatch that no "Received keydown" line follows counts too, by the key its
 * "| Resolving" line names — not a key of the chord so far, which the line may name too (dispatchedKey) — ("soft dispatch of [ArrowRight]"): on Linux a key in a terminal is logged by that pass alone [read
 * 2026-12-02, CI run 46779746558, ubuntu-latest, 1.148.0: the probe's ctrl+alt+j and Escape], so a keystroke from the desktop there is
 * too. A soft dispatch a dispatch follows is that key's first pass — macOS and Windows log a key in a terminal so (INFRA-130) — and the
 * key is read from its "Received keydown" line, once. A key named otherwise than by its scan code in brackets — Windows' keyboard
 * mapper names keys by their key code — is not read from a soft dispatch: the probe's keys could not be told from it (INFRA-132).
 */
function strayKeys(lines, pressed, { soft = false } = {}) {
  const stray = [];
  lines.forEach((line, index) => {
    if (RECEIVED.test(line)) {
      if (!pressed.some((key) => loggedKey(key).test(line))) {
        stray.push(/modifiers: \[[^\]]*\], code: [^,\s]+/.exec(line)?.[0] ?? line.replace(/^.*Received\s+keydown event - /, ''));
      }
      return;
    }
    if (!soft || !KEY_BEGINS.test(line)) {
      return;
    }
    const rest = lines.slice(index + 1);
    const ends = rest.findIndex((next) => KEY_BEGINS.test(next));
    if (ends >= 0 && RECEIVED.test(rest[ends])) {
      return; // dispatched after: read from its "Received keydown" line
    }
    const resolving = rest.slice(0, ends < 0 ? undefined : ends).find((next) => /\| Resolving /.test(next));
    const key = /\| Resolving (?:[^\s,]+,)*([^\s,]*\[\w+\])(?=\s|$)/.exec(resolving ?? '')?.[1];
    if (key && !pressed.some((parts) => dispatchedKey(parts).test(resolving))) {
      stray.push(`soft dispatch of ${key}`);
    }
  });
  return stray;
}

/**
 * What a check's line says: PASS when it passed; FAIL when it failed and the keys it read came in alone; DISTURBED when it failed and a key
 * the probe did not press came in among them (`stray` of `resolve`) — between the keys of a chord such a key ends the chord, and the check
 * cannot tell that from a binding VS Code has. A disturbed check is no pass either: the run is to be repeated (INFRA-30).
 */
function verdict(ok, results = []) {
  if (ok) {
    return { status: 'PASS', stray: [] };
  }
  const stray = results.flatMap((result) => result?.stray ?? []);
  return { status: stray.length ? 'DISTURBED' : 'FAIL', stray };
}

/** The run's last line: "all checks passed" only when none failed and none was disturbed — a disturbed one asks for another run. */
const summary = (failures, disturbed, skipped) => [
  failures || disturbed ? [failures && `${failures} check(s) failed`, disturbed && `${disturbed} check(s) disturbed by a key from the desktop: run the probe again`].filter(Boolean).join('; ') : 'all checks passed',
  skipped ? `; ${skipped} chord(s) not pressed to the end` : '',
].join('');

/** What VS Code did with a key, in words: `resolution` of a key the probe pressed, or what Escape resolved to after one. */
const outcome = ({ chord, command, soft, undispatched }) => (undispatched
  ? "reached no line of VS Code's keybinding log: it was not dispatched by VS Code's keybinding service — the terminal's own"
  : `${chord ? 'waits for the rest of the chord' : command ? `runs ${command}` : 'is bound to nothing'}${soft ? ", as the soft dispatch the terminal asks of VS Code's keybinding service resolved it — no dispatch of the key followed" : ''}`);

/**
 * The entry file of the extension when `repo` has none compiled, undefined when it is there. VS Code takes the
 * keybindings from package.json alone, so the run "with the extension" would measure them without the extension.
 */
function missingExtensionEntry(repo) {
  const { main } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  const entry = path.join(repo, main);
  return fs.existsSync(entry) ? undefined : entry;
}

/**
 * The VS Code version the probe is asked for by its arguments `argv`, read as the launcher of the extension tests reads its own:
 * `vscodeVersion` of src/test/vscodeVersion.ts, compiled into `repo`'s out/ (INFRA-23). With `--floor`, the oldest version
 * `engines.vscode` of `repo`'s package.json admits — 1.74.0 today, what `npm run test:ext:floor` runs —; without it undefined, the
 * newest stable release. Any run is refused while that module is not compiled — the launcher's rule is not copied here, and a run on
 * the floor would otherwise run on the newest release. Were `version` not passed on to the download, `versionOf` would fail the run.
 */
function askedVersion(argv, repo = REPO) {
  const compiled = path.join(repo, 'out', 'test', 'vscodeVersion.js');
  if (!fs.existsSync(compiled)) {
    throw new Error(`${path.relative(repo, compiled)} is missing: every run of the probe reads through it which VS Code to run on — with --floor, the oldest engines.vscode admits. Compile first (npm run compile)`);
  }
  const { vscodeVersion } = require(compiled);
  return vscodeVersion(argv, JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')));
}

/**
 * The version of the VS Code at `executable` — the folder @vscode/test-electron unpacks it into names it — and an error when it is
 * not the version `asked` for: a run asked for on the floor must not pass on another VS Code, as the extension tests' suite fails
 * one (src/test/suite/index.ts).
 */
function versionOf(executable, asked) {
  const version = /vscode-[a-z0-9-]+-(\d+\.\d+\.\d+)/.exec(executable)?.[1];
  if (asked !== undefined && version !== asked) {
    throw new Error(`the probe was asked for VS Code ${asked} and got ${version ?? 'a VS Code of no version it reads'} (${executable}): no check was read`);
  }
  return version ?? 'unknown version';
}

/**
 * Removes the profile of an ended instance: true when it is gone. The helper processes of an instance can outlive its
 * main process for a moment — on Windows, where nothing ends them, for longer — and a file one still holds refuses to
 * go. So a few attempts, and a profile that stays is named, not thrown: this runs after the checks too.
 */
async function removeProfile(dir, delays = [0, 500, 2000]) {
  let error;
  for (const delay of delays) {
    await sleep(delay);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      return true;
    } catch (failure) {
      error = failure;
    }
  }
  console.error(`left the temporary profile at ${dir} (${error.message}): remove it by hand`);
  return false;
}

/**
 * The launcher's download of VS Code, for the cache the two share — `<repo>/.vscode-test`, where `npm run test:ext` keeps its
 * build (INFRA-20c). `downloadHelper(repo)` is `src/test/vscodeDownload.ts` as `npm run compile` emits it into out/, beside the
 * vscodeVersion the probe reads (INFRA-23): what it does is the probe's by that one module. Until INFRA-20c the probe had a copy of
 * the helper, written before INFRA-20a, which extracted into the cache the lanes share and swept the temporary folder by name.
 *
 * So the helper's rules hold here, and its doc comments say them in full: the library is asked first for the version it resolved
 * and stopped there, and is handed the cache itself only where the cache holds that install complete — else a folder of the run's
 * own under the cache, from which the install is moved into place by one rename (INFRA-20a); it stages its archive in a temporary
 * folder of the run's own under `tmp`, which goes whole when the call is over; the folders a run that is gone left are removed
 * first, by the pid in their names (INFRA-20b); and all under the deadline — the helper's (`downloadDeadlineMs`) where none is
 * given —, whose message says what is removed (INFRA-18, INFRA-38).
 *
 * `download` — @vscode/test-electron's `downloadAndUnzipVSCode` — is handed a cache path and, on the first call, a reporter of the
 * helper's; the rest of what it is asked for is the caller's (`main`). `signals` — the process, or an emitter of a spec's own — is
 * what the helper listens on, for the signals of its own list, which is this script's (`ENDING_SIGNALS`).
 *
 * A signal while the call runs removes the same as the deadline does (INFRA-21), and `end` — by which the helper would end the
 * process its own way, with status 1 since INFRA-161 — ends nothing here: the probe's handler at the end of the script ends the run then
 * and removes its instances' profiles, and the library's cleanup does not run when the process exits so. The handler's exit is owed
 * to a promise (`endRun`), so a signal removes what the download staged before the script ends, whichever of the two it reaches first.
 * [executed 2026-12-03, macOS, a spec of src/test/unit/keybindingProbe.test.ts] SIGINT sent to the script as its download had staged
 * an archive: it ended with 130, the folder of the run's own gone; with the helper's own `end` instead — then the signal sent again —
 * it ended by the signal alone, where since INFRA-161 that `end` exits 1.
 * A failed write of the output ends the run with no signal (INFRA-150): the helper hears nothing of it, and the temporary folder of
 * the run's own stays until a next run removes it by the pid in its name (INFRA-157).
 *
 * @returns the executable's path, in the cache.
 */
async function downloadVSCode(download, { repo = REPO, tmp, deadline, signals } = {}) {
  return downloadHelper(repo).downloadVSCode(download, { cache: path.join(repo, '.vscode-test'), tmp, deadline, signals, end: () => {} });
}

/**
 * `src/test/vscodeDownload.ts` compiled into `repo`'s out/: the launcher's download of VS Code. Where it is not compiled the run
 * is refused, naming the file, as `askedVersion` refuses: were the probe to download without it, it would do so as before INFRA-20a.
 */
function downloadHelper(repo = REPO) {
  const compiled = path.join(repo, 'out', 'test', 'vscodeDownload.js');
  if (!fs.existsSync(compiled)) {
    throw new Error(`${path.relative(repo, compiled)} is missing: the probe downloads VS Code through the launcher's helper (src/test/vscodeDownload.ts), as npm run compile emits it. Compile first (npm run compile)`);
  }
  return require(compiled);
}

// What the probe reports of the library's progress: nothing — its lines are check lines, one per check —, and an error of the library's
// on stderr.
const QUIET_REPORTER = { report() {}, error: (error) => console.error(error) };

/**
 * What the probe asks @vscode/test-electron's `downloadAndUnzipVSCode` for, given what the helper hands it (`where`): the repository's
 * extension and the version asked for, the cache path, and — on the first call — the reporter of the helper's, which stops the library
 * at the version it resolved: it must reach the library as it is, or the library downloads into the cache itself, as before INFRA-20a.
 * Where the helper gives none the probe's own quiet reporter stands in, as the probe always gave the library: the library's default
 * would spin on this script's output.
 */
function libraryOptions(where, asked) {
  return {
    extensionDevelopmentPath: REPO,
    version: asked, // undefined: the newest stable release, as the launcher's
    ...where,
    reporter: where.reporter ?? QUIET_REPORTER,
  };
}

/**
 * Brings a started instance to where the probe can read it, and proves that before the first check reads anything: VS Code's
 * keybinding log switched on (`toggle` — by a command that switches it off again when it runs twice —), and a key pressed after
 * it in the editor, which must leave a line in the log (`press`: the log's lines since that key, none while it left none).
 * A toggle that does not run and a key that is not logged are each a start that is not ready: the attempt is said (`say`) and
 * the toggle is run again, `attempts` times in all; an instance not ready at the end is an error that names why each attempt
 * failed — no check was read into it.
 *
 * [executed 2026-11-30, macOS, 1.74.0 and 1.148.0] The palette lists the command for the text typed into it within about 30 ms;
 * until then its first row is the first of all its commands. Before this the probe pressed Enter after a fixed pause of 800 ms:
 * on a list not filtered yet that ran that first command, and the log stayed off — the first check then read a key nobody had
 * logged, and its error said the log had changed. Whether this ended the runs in INFRA-4's record was not seen: it is one way
 * to their error. A toggle that ran while its key was not logged switches the log off, and the attempt after it on again: the
 * loop ends on a key that is logged, whatever the toggles before it did.
 */
async function ready({ toggle, press }, { version, attempts = START_ATTEMPTS, say = (line) => console.log(line) } = {}) {
  const whys = []; // why each attempt was not ready: the error names them all, as one attempt's cause can lie in the one before
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let why = await toggle().then(() => '', (error) => error.message);
    if (!why) {
      why = `the key pressed after "${TOGGLE_LOG}" left no line in the log`;
      if ((await press()).some((line) => RECEIVED.test(line))) {
        return;
      }
    }
    whys.push(why);
    if (attempt < attempts) {
      say(`AGAIN  VS Code ${version}'s start is not ready, attempt ${attempt} of ${attempts}: ${why}`);
    }
  }
  throw new Error(`VS Code ${version} did not get ready for the probe in ${attempts} attempt${attempts === 1 ? '' : 's'}: ${whys.join('; ')}. No check was read: run the probe again`);
}

// ms the probe waits, at most, for the extension's keybindings to be registered (registered), and between two presses of the key.
const REGISTER_DEADLINE = DEADLINE;
const REGISTER_INTERVAL = 500;

/**
 * Waits until the instance with the extension has registered its keybindings: `press` presses the first key of a chord — `resolve`,
 * which presses Escape after it, one more after a chord — and gives what VS Code did with it; it is pressed again, every `interval` ms,
 * until VS Code's log says it started a chord. Gives how many presses that took. A key that never starts one within `deadline` ms is a
 * start not ready, an error that says so — not a check that fails "does not start with a chord" (INFRA-29). Until INFRA-29 the probe
 * slept 3 s instead, measured on one machine.
 */
async function registered(press, { label, version, deadline = REGISTER_DEADLINE, interval = REGISTER_INTERVAL, by = (key) => key.chord, whose = "the extension's keybindings" }) {
  const started = Date.now();
  for (let presses = 1; ; presses++) {
    if (by(await press())) {
      return presses;
    }
    if (Date.now() - started >= deadline) {
      throw new Error(`VS Code ${version} did not start a chord on ${label} within ${deadline} ms (${presses} presses): ${whose} were not registered. No check was read: run the probe again`);
    }
    await sleep(interval);
  }
}

// The markdown file of the instance without the extension (launch writes it), where a key of a built-in extension's applies, and that key.
const MARKDOWN = 'probe.md';
const BUILT_IN_CHORD_KEY = MAC ? ['cmd', 'k'] : ['ctrl', 'k'];
/** Whether `key`, as `resolve` reports it, started the chord of a built-in extension's binding: the log names that extension as its source. */
const builtInBinding = (key) => !!key?.chord && /^built-in extension \S/.test(key.source ?? '');

/**
 * Waits until the instance without the extension has registered the keybindings of VS Code's built-in extensions, as `registered` waits
 * for the extension's (INFRA-29), and gives how many presses that took and the source the log named last. Every binding a built-in extension contributes has a `when` that is
 * false in the probe's plain text file [read 2026-12-02, the package.json of each built-in extension of 1.74.0 and 1.148.0]; in a markdown
 * file markdown's `cmd+k v` / `ctrl+k v` applies on both versions (on 1.148.0 git's `cmd+k cmd+alt+s` too, in any file on disk), so
 * BUILT_IN_CHORD_KEY pressed in MARKDOWN starts the chord of a built-in extension's binding, and the log names the extension (bindingSource).
 * Until those are registered it starts one of VS Code's own, `source: built-in` — as cmd+k in the probe's plain text file did on 1.74.0
 * [executed 2026-12-02, macOS; on 1.148.0 git's binding there]. This proves markdown's bindings registered; that every built-in extension's
 * are with them rests on VS Code handing the keybindings extension point all scanned extensions at once [inferred, not read]. On both
 * versions the proof came at the first press [executed 2026-12-02, macOS]: no longer wait has been seen. The chord is ended by `resolve`'s Escape: completing it
 * would open a preview. The file is opened by Quick Open, typed its absolute path as the notebook is (quickOpenText), and closed after: the probe's own file is
 * active again for the checks — by "View: Revert and Close Editor", which the palette lists first for its title, where for "View: Close
 * Editor" it listed "View: Close All Editor Groups" [executed 2026-12-02, macOS, 1.148.0]; the file is never changed. Until INFRA-112 the instance slept 3 s instead. `wait` is each step's wait for the page, the probe's deadline unless
 * another is given (INFRA-214): this is the first Quick Open of its instance, and with 5 s the probe ended on Windows in CI at
 * "did not list probe.md first", before any check (run 47114214272, VS Code 1.149.0) — a first search of the folder on a cold
 * runner taking longer was the guess; with 30 s it ended there all the same (INFRA-222), the name typed and no row of the file
 * search listed, and since INFRA-223 the path is typed (quickOpenText). A wait that the page meets at once costs nothing more; reachProblems
 * waits so too. reachNotebook keeps its 5 s: reachAndPress tries it three times, and the notebook was reached so on Windows
 * (run 46778249713, VS Code 1.148.0) as the first Quick Open of the instance with the extension.
 */
async function builtInsRegistered(app, { version, deadline = REGISTER_DEADLINE, interval = REGISTER_INTERVAL, wait = DEADLINE }) {
  await app.press(MAC ? ['cmd', 'p'] : ['ctrl', 'p']);
  if (!(await waitFor(() => app.inPage(QUICK_INPUT_OPEN), wait))) {
    throw new Error(`Quick Open did not open within ${wait} ms: VS Code ${version} cannot open ${MARKDOWN}, where the probe sees the keybindings of its built-in extensions registered`);
  }
  await app.text(quickOpenText(app, MARKDOWN));
  if (!(await waitFor(() => app.inPage(`!!document.querySelector('.quick-input-widget .monaco-list-row.focused')?.textContent.includes(${JSON.stringify(MARKDOWN)})`), wait))) {
    const held = await readPageHeld(app);
    await app.press(['escape']);
    throw new Error(`Quick Open did not list ${MARKDOWN} first within ${wait} ms: VS Code ${version} cannot open it, where the probe sees the keybindings of its built-in extensions registered — ${held}`);
  }
  await app.press(['enter']);
  if (!(await waitFor(() => app.inPage(ACTIVE_TAB(MARKDOWN)), wait))) {
    throw new Error(`${MARKDOWN} did not become the active tab within ${wait} ms after Enter in Quick Open`);
  }
  const inFile = `document.querySelector(${JSON.stringify(FILE_FOCUS_TARGET)})?.focus()`;
  let source = null; // what the log named last, said when the wait is done
  const presses = await registered(async () => {
    const key = await app.resolve(BUILT_IN_CHORD_KEY, { focus: inFile });
    source = key.source;
    return key;
  }, {
    label: BUILT_IN_CHORD_KEY.join('+'), version, deadline, interval, by: builtInBinding, whose: 'the keybindings of its built-in extensions',
  });
  await app.runCommand('View: Revert and Close Editor');
  if (!(await waitFor(() => app.inPage(ACTIVE_TAB('probe.txt')), wait))) {
    throw new Error(`probe.txt is not the active tab within ${wait} ms after "View: Revert and Close Editor" closed ${MARKDOWN}: the checks would read another file`);
  }
  return { presses, source };
}

// Every instance that is running — launched, and not yet closed and removed — so that the script can end it however it ends.
const live = new Set();
let interrupted = ''; // the signal the run is being ended early by — one sent, or SIGINT for a failed write of the output —, '' while none did

// `env` is added to the environment the instance inherits (refusingProxy, for the one with the extension); `notPort` is the port
// `freePort` must not give the instance (the proxy's).
async function launch(executable, version, extension, { contexts = false, env = {}, notPort, chordKey } = {}) {
  if (interrupted) {
    throw new Error(`interrupted by ${interrupted} before this instance started`);
  }
  // Chosen before the profile exists: from the profile on, a signal finds the instance and its profile.
  const port = await freePort(notPort);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vsc-kb-')); // short: macOS limits socket paths to 103 characters
  // The files of the probe, in a folder of their own apart from the profile: the instance that presses in CONTEXTS opens that
  // folder in its window, which gives the Explorer a file tree to focus (VIEWS).
  const work = path.join(tmp, 'work');
  fs.mkdirSync(work);
  // The folder as the disk names it — links followed (`/var` to `/private/var` on macOS), and on Windows an 8.3 short name (`RUNNER~1`)
  // written out long, inferred from libuv's realpath and not read —, for the paths typed into Quick Open (quickOpenText, INFRA-223). The
  // window opens the folder as `work` spells it: on macOS the two spellings differ and every reach passed so [executed 2026-12-04].
  const realWork = fs.realpathSync.native(work);
  const file = path.join(work, 'probe.txt');
  fs.writeFileSync(file, '\nalpha alpha alpha\nbeta beta\n');
  // What CONTEXTS and VIEWS need in the instance that presses in them: a file of another language, a snippet of the profile's
  // (SNIPPET), a file with a problem in it (PROBLEM_FILE) and the folder of the files, opened in the window.
  const python = path.join(work, 'probe.py');
  if (contexts) {
    fs.writeFileSync(python, 'alpha alpha alpha\nbeta beta\n');
    fs.writeFileSync(path.join(work, NOTEBOOK), JSON.stringify(NOTEBOOK_CELLS));
    fs.writeFileSync(path.join(work, MARKDOWN), '# probe\n');
    fs.writeFileSync(path.join(work, PROBLEM_FILE), PROBLEM_SOURCE);
    const snippets = path.join(tmp, 'user', 'User', 'snippets');
    fs.mkdirSync(snippets, { recursive: true });
    fs.writeFileSync(path.join(snippets, 'plaintext.json'), JSON.stringify({ 'Probe snippet': SNIPPET }));
  }
  const args = [
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-updates',
    '--skip-welcome',
    '--skip-release-notes',
    '--disable-workspace-trust',
    '--no-cached-data',
    '--locale=en', // the status bar text and the log read below are English
    `--user-data-dir=${path.join(tmp, 'user')}`,
    `--extensions-dir=${path.join(tmp, 'extensions')}`,
    `--remote-debugging-port=${port}`,
    ...(contexts ? [work] : []), // the folder opens in the window, the files after it in its editor area
    file,
    ...(contexts ? [python] : []), // beside the first file, which stays the active one
  ];
  if (extension) {
    args.push(`--extensionDevelopmentPath=${extension}`);
  }
  const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  let failure = '';
  const exited = new Promise((resolve) => {
    child.once('exit', resolve);
    child.once('error', (error) => { failure = error.message; resolve(); });
  });
  let cdp;
  // Ends the instance and removes its profile. Whoever asks — a failed step, main's finally, an interrupt — awaits the
  // same attempt; it never rejects.
  const instance = {};
  instance.close = () => instance.closing ??= (async () => {
    cdp?.close();
    child.kill('SIGTERM');
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(force);
    await removeProfile(tmp);
    live.delete(instance);
  })();
  // What the script's `exit` handler can still do, synchronously: end the instance, and name the profile it leaves.
  instance.abandon = () => {
    child.kill('SIGTERM');
    console.error(`left the temporary profile at ${tmp}: remove it by hand`);
  };
  live.add(instance);
  // A step that fails after the start must not leave the instance running.
  const guarded = async (step) => {
    try {
      return await step();
    } catch (error) {
      await instance.close();
      throw error;
    }
  };

  let running = true;
  exited.then(() => { running = false; });
  for (let attempt = 0; attempt < 150 && !cdp && running && !failure; attempt++) {
    await sleep(400);
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(DEADLINE) }).then((r) => r.json()).catch(() => []);
    const page = targets.find((t) => t.type === 'page' && /workbench[^/]*\.html/.test(t.url));
    if (page) {
      cdp = await connect(page.webSocketDebuggerUrl).catch(() => undefined);
    }
  }
  if (!cdp) {
    await instance.close();
    throw new Error(failure ? `cannot start VS Code ${version}: ${failure}` : `VS Code ${version} opened no workbench page.\n${output.slice(-2000)}`);
  }
  await guarded(async () => {
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.bringToFront');
  });

  const evaluate = async (expression) => {
    const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
    if (exceptionDetails) {
      throw new Error(`${exceptionDetails.text} ${exceptionDetails.exception?.description ?? ''}`);
    }
    return result.value;
  };
  if (!(await guarded(() => waitFor(() => evaluate(LAUNCHED(path.basename(file))), 30_000)))) {
    await instance.close();
    throw new Error(`VS Code ${version} did not show the file it was started with.\n${output.slice(-2000)}`);
  }

  const app = {
    async press(parts) {
      const event = keyEvent(parts);
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    },
    /** Gives the focus to what `expression` of the page asks for; `text` goes to what has it, as typed. */
    focus: (expression) => evaluate(expression),
    /** Runs `expression` in the page and gives its value: for what it changes there (CLEAR_ALERTS), or to read one fact of the page. */
    inPage: (expression) => evaluate(expression),
    text: (text) => cdp.send('Input.insertText', { text }),
    /** The absolute path of `name`, one of the probe's files: what Quick Open is typed (quickOpenText, INFRA-223). */
    pathOf: (name) => path.join(realWork, name),
    /**
     * Opens the Command Palette, types `title` and presses Enter on the row it lists first: so only once that row is titled
     * `title`. The list filters once the text is in — within about 30 ms [executed 2026-11-30, macOS, 1.74.0 and 1.148.0] — and
     * until then its first row is the first of every command, which Enter would run: a fixed pause of 800 ms was all that kept it.
     * The palette is left closed when the row is another command's.
     */
    async runFromPalette(title) {
      await app.press(['f1']);
      if (!(await waitFor(() => evaluate(QUICK_INPUT_OPEN)))) throw new Error('VS Code did not open the Command Palette (F1)');
      await cdp.send('Input.insertText', { text: title });
      if (!(await waitFor(() => evaluate(paletteLists(title))))) {
        const refusal = await paletteRefusal(app, title);
        await app.press(['escape']);
        throw new Error(refusal);
      }
      await app.press(['enter']);
    },
    /** Runs a command through the Command Palette, by its title. */
    async runCommand(title) {
      await app.runFromPalette(title);
      const closed = await waitFor(async () => !(await evaluate(QUICK_INPUT_OPEN)));
      if (!closed) {
        await app.press(['escape']);
        throw new Error(`the Command Palette did not close after Enter on "${title}"`);
      }
      await sleep(500); // the palette hands the focus on: back to the editor, or to the view a command focuses
    },
    /**
     * Runs the command `title` through the palette and accepts the first item of the quick input it opens: for "Snippets:
     * Insert Snippet", whose picker lists the profile's snippets, Enter inserts SNIPPET, which leaves the editor in snippet
     * mode. `runCommand` cannot run it — the picker is open by the time the palette has closed — and that the picker lists
     * SNIPPET's prefix is what says the palette ran this command and no other.
     */
    async pick(title) {
      await evaluate(FOCUS_EDITOR);
      await app.runFromPalette(title);
      const listed = `document.querySelector('.quick-input-widget .monaco-list-row.focused')?.textContent.includes(${JSON.stringify(SNIPPET.prefix)})`;
      if (!(await waitFor(() => evaluate(listed)))) throw new Error(`"${title}" opened no picker that lists the probe's snippet`);
      await app.press(['enter']);
      await waitFor(async () => !(await evaluate(QUICK_INPUT_OPEN)));
    },
    /**
     * Presses one key (["cmd", "d"]) where `focus` puts the focus — the editor's by default — and reports what VS Code did with it. Escape then leaves chord mode
     * — a first Escape, when the key started a chord, and one more that closes widgets —, unless `stay` is set (the key starts a
     * chord that is completed next). With `until` set, an
     * expression that is true once the key's command has shown what it does, the probe waits for it and reports it as
     * `shown`: the command's first run is an extension's first activation, which a slow machine takes longer than the pause below.
     * With `onlyIf` set, the key is not pressed until that expression is true, and is reported as `notReady` when it never
     * is — for the key that runs the command: outside a state the probe can see, that command may ask LeetCode. `focus` is
     * the expression run first to give the key its focus: the editor's, unless the chord has a state of its own. With `at`
     * set, an expression of the page, `at` says whether it is true right after the key. `leftBy` is what Escape then
     * resolved to — null when `stay` is set: a binding whose `when` clause names the state the key was pressed in (CONTEXTS).
     */
    async resolve(parts, { stay = false, until, onlyIf, whyNot, focus = FOCUS_EDITOR, at, from } = {}) {
      const label = parts.join('+');
      // From here on — before the focus is given and the state awaited — the log is this key's: a key the probe did not press that comes
      // in meanwhile, between the keys of a chord too, is in `stray` (INFRA-30). With `from`, the line the key before it in a chord stopped
      // reading at (its `end`), from there on: a key that came in between the two is this key's, not in neither (INFRA-113).
      const before = from ?? cdp.consoleLines().length;
      await evaluate(focus);
      if (onlyIf && !(await waitFor(() => evaluate(onlyIf)))) {
        // Not pressed. Escape then leaves the chord the key before started.
        // What was missing, read before the Escape (`whyNot` of the state).
        const missing = whyNot ? await evaluate(whyNot) : null;
        await app.press(['escape']);
        await sleep(400);
        return { label, notReady: true, whyNot: missing };
      }
      await app.press(parts);
      // A key pressed in a terminal (TERMINAL) may be resolved by the terminal's soft dispatch alone, and may reach no line of the log
      // at all: both are read and reported there, and nowhere else (INFRA-130).
      const terminal = inTerminal(focus);
      const lines = () => resolution(cdp.consoleLines().slice(before), parts, { soft: terminal });
      let logged = await waitFor(lines);
      await sleep(400); // the status bar and the command's own widget follow
      // So can the line that names the command, in a message of VS Code's own — and the dispatch after a soft one: the log is read
      // again before it is judged.
      logged = reread(logged, lines());
      if (until) {
        await waitFor(() => evaluate(until), 5000);
      }
      // `shown`: whether `until` is true now; null when nothing was waited for. `at`: whether that expression is true now,
      // with the state the key was pressed in still there — the Escape below leaves it.
      const seen = await evaluate(`({ chordMessage: ${CHORD_MESSAGE}, shown: ${until ? `!!(${until})` : 'null'}, at: ${at ? `!!(${at})` : 'null'}, focused: document.hasFocus() })`);
      let chordEnd = null; // what the Escape that ended a chord the key started resolved to
      let leftBy = null; // what Escape resolved to: a binding whose `when` clause names the state the key was pressed in
      if (!stay) {
        if (logged?.chord) {
          // A key that started a chord: VS Code takes the next key as the chord's second, which it consumes and runs nothing for
          // (INFRA-27). So a first Escape ends the chord, and the one after it is the one read for the state.
          const inChord = cdp.consoleLines().length;
          await app.press(['escape']);
          // Kept for the check's detail (chordEnd); the Escape below is read from its own line, whenever this one's is logged.
          chordEnd = (await waitFor(() => resolution(cdp.consoleLines().slice(inChord), ['escape']), 2000)) ?? null;
          await sleep(400);
        }
        const soFar = cdp.consoleLines().length;
        await app.press(['escape']);
        leftBy = (await waitFor(() => resolution(cdp.consoleLines().slice(soFar), ['escape']), 2000)) ?? null;
        await sleep(400);
      }
      if (!logged) {
        logged = unresolvedKey(version, parts, cdp.consoleLines().slice(before), { terminal });
      }
      // `end`: where this key's reading stopped — the next key of a chord reads on from there (pressChord).
      const read = cdp.consoleLines();
      const stray = strayKeys(read.slice(before), [parts, ['escape']], { soft: terminal });
      return { label, ...logged, source: bindingSource(read.slice(before), parts, { soft: terminal }), ...seen, leftBy, chordEnd, stray, end: read.length };
    },
    /** What VS Code's log of the extension host in this instance's profile says was activated from the moment `since` (ms) to now (INFRA-142). */
    activationsSince: (since) => activationsSince(path.join(tmp, 'user'), since),
    close: instance.close,
    /** Whether an editor is open in the editor area again (EDITOR_OPEN). */
    editorOpen: () => evaluate(EDITOR_OPEN),
  };
  // From here on VS Code writes to the console which command it runs for a key, or that it waits for a chord: the log is
  // switched on, and proven with a key, before the first check reads it.
  await guarded(() => ready({
    toggle: () => app.runCommand(TOGGLE_LOG),
    press: async () => {
      await evaluate(FOCUS_EDITOR);
      const before = cdp.consoleLines().length;
      await app.press(['escape']); // in a plain editor with nothing open, a key VS Code does nothing with
      return (await waitFor(() => cdp.consoleLines().slice(before).filter((line) => RECEIVED.test(line)))) ?? [];
    },
  }, { version }));
  // With the extension: its keybindings are registered while the window starts, some time after the log is on (INFRA-29).
  // Pressed in the file's own editor (FILE_FOCUS_TARGET), where every chord applies: a key that starts none there is no focus elsewhere.
  if (chordKey) {
    const inFile = `document.querySelector(${JSON.stringify(FILE_FOCUS_TARGET)})?.focus()`;
    const presses = await guarded(() => registered(() => app.resolve(chordKey, { focus: inFile }), { label: chordKey.join('+'), version }));
    console.log(`with the extension: ${chordKey.join('+')} started a chord at press ${presses} — the extension's keybindings are registered`);
  } else {
    // Without the extension: VS Code's built-in extensions register their keybindings some time after the log is on too (INFRA-112).
    // The proof is read in MARKDOWN, which only an instance with `contexts` has.
    if (!contexts) {
      throw new Error('an instance without the extension is launched with `contexts`: only there does the probe see the keybindings of the built-in extensions registered');
    }
    const { presses, source } = await guarded(() => builtInsRegistered(app, { version }));
    console.log(`without the extension: ${BUILT_IN_CHORD_KEY.join('+')} in ${MARKDOWN} started the chord of a binding of ${source} at press ${presses} — the keybindings of the built-in extensions are registered`);
  }
  return app;
}

async function main() {
  // Node 22 ships the WebSocket this probe drives VS Code with. An older Node has none, and without this every attempt to
  // connect would fail silently: 60 s later the probe would report that VS Code opened no workbench page.
  if (typeof WebSocket === 'undefined') {
    throw new Error(`this probe needs Node 22 or later, which it drives VS Code with; it runs on ${process.version}`);
  }
  const chords = contributedChords();
  if (!chords.length) {
    // With no chord both runs below check nothing but the controls, and would end with "all checks passed".
    throw new Error('package.json contributes no chord keybinding: nothing to probe');
  }
  // The chords that apply with the focus outside every editor (outsideEditors): with the extension their first keys are pressed in VIEWS.
  const outside = outsideEditors(chords);
  const missing = missingExtensionEntry(REPO);
  if (missing) {
    throw new Error(`${path.relative(REPO, missing)} is missing: the run with the extension would measure its keybindings without it. Compile first (npm run compile)`);
  }
  const asked = askedVersion(process.argv.slice(2));
  // Into the cache `.vscode-test`, where `npm run test:ext` keeps its build — the cache path is the helper's; the library's default
  // depends on the cwd —, through the launcher's helper (`downloadVSCode`).
  const executable = await downloadVSCode((where) => downloadAndUnzipVSCode(libraryOptions(where, asked)));
  const version = versionOf(executable, asked);
  console.log(`VS Code ${version} on ${process.platform}: what VS Code does with a key in an editor, in the Explorer, in a panel and in a terminal`);
  let failures = 0;
  let disturbed = 0;
  // `results`: what `resolve` reported of the keys the check reads — a failed check among whose lines a key came in that the probe did
  // not press is DISTURBED, not FAIL (verdict).
  const check = (ok, name, detail, results = []) => {
    const { status, stray } = verdict(ok, results);
    failures += status === 'FAIL' ? 1 : 0;
    disturbed += status === 'DISTURBED' ? 1 : 0;
    const strayIs = stray.length ? `. A key the probe did not press came in — ${stray.join('; ')} —: a keystroke from the desktop, which ends a chord; run the probe again` : '';
    console.log(`${status.padEnd(4)}  ${name} — ${detail}${strayIs}`);
  };

  let app = await launch(executable, version, null, { contexts: true });
  try {
    // Controls: without them the checks below could pass because the probe sees nothing at all. Each is a key whose
    // outcome does not depend on this extension: it runs a command, it starts a chord, or VS Code binds it to nothing.
    const single = await app.resolve(MAC ? ['cmd', 'd'] : ['ctrl', 'd']);
    check(single.command === 'editor.action.addSelectionToNextFindMatch' && !single.chord, 'control: a single-key binding is seen', `${single.label} ${outcome(single)}`, [single]);
    const chord = await app.resolve(MAC ? ['cmd', 'k'] : ['ctrl', 'k']);
    check(chord.chord && chord.chordMessage, 'control: chord mode is seen', `${chord.label} ${outcome(chord)}${statusBarSaid(chord)}, the log naming the binding's source "${chord.source}"`, [chord]);
    const unbound = await app.resolve(unboundKey(process.platform));
    check(unboundSeen(unbound), 'control: an unbound key is seen', `${unbound.label} ${outcome(unbound)}`, [unbound]);
    for (const { command, keys } of chords) {
      const first = await app.resolve(keys[0]);
      // A first key that VS Code binds itself no longer runs VS Code's command while the extension is installed.
      const free = first.command === null && !first.chord;
      check(free, `${first.label}, the first key of ${command}, is bound to nothing in VS Code`, `${first.label} ${outcome(first)}${free ? '' : ': with the extension installed, that no longer works'}`, [first]);
    }
    // The same keys where VS Code's default bindings are at their narrowest (CONTEXTS), and with the focus outside every editor
    // where the chords apply too (VIEWS): once per distinct first key in each state, which Escape leaves, so the state is reached
    // anew for every key and, where the state has an undo, left after it (`reachAndPress`). A state the probe did not get to fails
    // its check like a key VS Code binds: read in an editor that was not in that state, a key is free for the wrong reason.
    console.log(`without the extension, in ${CONTEXTS.length} more states of the editor and with the focus in ${VIEWS.length} places outside it:`);
    for (const context of [...CONTEXTS, ...VIEWS]) {
      // Each key judged as soon as it was read (INFRA-76): the chords it is the first key of.
      await reachAndPress(app, context, firstKeys(chords), (key) => app.resolve(key, { focus: context.focus, at: context.at }), (label, first) => {
        for (const { command } of chords.filter(({ keys }) => keys[0].join('+') === label)) {
          const { there, said } = seenIn(context, first);
          const free = first.command === null && !first.chord;
          check(free && there, `${label}, the first key of ${command}, is bound to nothing in VS Code with ${context.is}`, `${label} ${outcome(first)}${said}${attemptsSaid(first)}${free ? '' : ': with the extension installed, that no longer works'}`, [first]);
        }
      }, (first) => (seenIn(context, first).there ? '' : seenIn(context, first).said));
    }
    // A terminal is where the chords do not start, so VS Code keeps whatever it binds the key to there: the first key is pressed
    // once per distinct key and what it did is reported. The state must be reached — a key read elsewhere is no report —; its
    // outcome is not held to nothing.
    await TERMINAL.reach(app);
    for (const key of firstKeys(chords)) {
      const first = await app.resolve(key, { focus: TERMINAL.focus, at: TERMINAL.at });
      const { there, said } = seenIn(TERMINAL, first);
      check(there, `${first.label}, the first key of the chords, is pressed in VS Code with ${TERMINAL.is}`, `${first.label} ${outcome(first)}${said}. No chord starts in a terminal, so a binding VS Code has for the key there would not be shadowed: its outcome is reported, not held to nothing`, [first]);
    }
  } finally {
    await app.close();
  }

  // The port of the proxy that refuses the instance's requests (refusingProxy): one that was free as it was taken, so nothing
  // listens on it. The message of the refresh command names it.
  const refusedPort = await freePort();
  // With the files, the snippet and the folder of CONTEXTS too: the first keys are pressed in those states with the extension.
  app = await launch(executable, version, REPO, { chordKey: firstKeys(chords)[0], contexts: true, env: refusingProxy(refusedPort), notPort: refusedPort });
  let skipped = 0; // chords not pressed to the end: the probe cannot see what their commands show
  try {
    // The first key of the chord up to 1.0.4: with the extension installed it must be VS Code's own command again.
    const single = await app.resolve(MAC ? ['cmd', 'd'] : ['ctrl', 'd']);
    check(single.command === 'editor.action.addSelectionToNextFindMatch' && !single.chord, "with the extension: Add Selection To Next Find Match is still VS Code's own", `${single.label} ${outcome(single)}`, [single]);
    // The first keys in the states of CONTEXTS (INFRA-27): VS Code binds keys of its own there, so where a chord on the key applies, the
    // key must start a chord there too. What applies is each chord's `when` clause (INFRA-122): six chords hold `!terminalFocus`, true in
    // every one of these states, and three `editorTextFocus`, false where the focus is in no editor — with the find widget open, in a
    // notebook's command mode —. There a first key that only such chords have starts none, as VS Code means it to: it is not pressed there
    // and is said so; every other first key — the manifest's one among them — is pressed in each state, as before. The state is seen as
    // it is without the extension, by the Escape after the one that ends the chord, and by the page. Each key in the state reached for
    // it alone (`reachAndPress`): where the state has an undo it is left after each key, and the probe's file is the active tab
    // again when the states are done.
    console.log(`with the extension, in ${CONTEXTS.length} more states of the editor:`);
    for (const context of CONTEXTS) {
      const applying = applyingIn(chords, context);
      for (const key of leftOut(chords, applying)) {
        console.log(`not pressed with the extension: ${key.join('+')} with ${context.is} — every chord on it asks for an editor's focus, and no editor has it there (INFRA-122)`);
      }
      // Each key judged as soon as it was read (INFRA-76).
      await reachAndPress(app, context, firstKeys(applying), (key) => app.resolve(key, { focus: context.focus, at: context.at }), (label, first) => {
        const { ok, detail } = startedIn(context, first);
        check(ok, `with the extension: ${first.label}, the first key of the chords, starts a chord with ${context.is}`, `${detail}${attemptsSaid(first)}`, [first]);
      }, (first) => (seenIn(context, first).there ? '' : seenIn(context, first).said));
    }
    // The prefix typed and the snippet inserted left the probe's file changed: "View: Close All Editors", which the chords with a
    // state run, would ask whether to save it and close nothing.
    // Reverted is the active editor's file, so that must be the probe's; and the tab says once it is no longer changed.
    if (!(await app.inPage(ACTIVE_TAB('probe.txt')))) {
      throw new Error('after the states of CONTEXTS probe.txt is not the active tab: "File: Revert File" would revert another file, and "View: Close All Editors" would ask to save probe.txt');
    }
    await app.focus(FOCUS_EDITOR);
    await app.runCommand('File: Revert File');
    if (!(await waitFor(() => app.inPage(`!document.querySelector('.editor-group-container .tab.dirty')`)))) {
      throw new Error('"File: Revert File" left a file changed: "View: Close All Editors" would ask to save it and close nothing');
    }
    // A chord skipped is not failed, so a run in which every chord is would pass on first keys alone.
    const judged = chords.filter(({ command, keys }) => pressedKeys(command, keys).length === keys.length).length;
    check(judged > 0, 'with the extension: at least one chord is pressed to the end', judged ? `the probe sees what the command of ${judged} of ${chords.length} chords shows` : 'the probe sees what the command of none shows: without this check the run would pass on first keys alone. Add what a command shows to SHOWN in this script');
    for (const { command, keys } of chords) {
      const label = keys.map((key) => key.join('+')).join(' ');
      const shown = SHOWN[command];
      const { state } = shown ?? {};
      const seen = typeof shown?.seen === 'function' ? shown.seen(refusedPort) : shown?.seen;
      const pressed = pressedKeys(command, keys);
      // The state the command shows what it does in is brought about before its chord, and undone after it. What VS Code announced
      // of an earlier chord is emptied first (CLEAR_ALERTS): `ready` is false while a message of the command's is up already.
      if (state) {
        await app.inPage(CLEAR_ALERTS);
        await app.runCommand(state.clear);
        await app.runCommand(state.reach);
      }
      // lastKey: for a chord pressed to the end, the key that runs the command. A key before it that starts no chord ends the
      // chord there (pressChord).
      const { results, unstarted, unpressed, stray: strayAfter } = await pressChord(pressed, (key, lastKey, from) => app.resolve(key, {
        from,
        stay: !lastKey,
        until: lastKey ? seen : undefined,
        // The last key only once the state is there: outside it, that key may run a command that asks LeetCode. A chord
        // with a state is pressed with no editor focused: FOCUS_EDITOR would give its keys to a panel's code editor.
        onlyIf: lastKey ? state?.ready : undefined,
        whyNot: lastKey ? state?.whyNot : undefined,
        focus: state ? NO_EDITOR_FOCUS : FOCUS_EDITOR,
      }));
      if (unstarted) {
        await app.press(['escape']); // the key that started nothing was pressed to stay: whatever it opened is closed
        await sleep(400); // as after resolve's own Escape: the palette of state.undo comes next
      }
      const first = results[0];
      // Neither VS Code's log nor its status bar saw the first key start a chord.
      const notStarted = state && !first.chord && !first.chordMessage
        ? `. Pressed after "${state.reach}": a when clause that is false in that state keeps a chord from starting`
        : '';
      check(first.chord && first.chordMessage, `with the extension: ${label} starts with a chord`, `${first.label} ${outcome(first)}${statusBarSaid(first)}${notStarted}`, [first]);
      if (!shown) {
        skipped += 1;
        console.log(`SKIP  with the extension: ${label}, the chord for ${command} — only its first key is pressed: the probe cannot see what that command shows, and the log would not say whether it ran`);
        continue;
      }
      const last = results[results.length - 1];
      // VS Code writes "Invoking command" before it runs the command, as it does for an extension that fails to activate:
      // only what the command shows tells that this build's did.
      const detail = unstarted
        ? unstartedDetail(unstarted, unpressed, strayAfter)
        : last.notReady
          ? notReadyDetail(state, last.whyNot)
          : `${outcome(last)}${last.shown ? `, and the probe sees ${shown.what}` : notSeenDetail(shown.what, last.focused)}`;
      check(!unstarted && !last.notReady && last.invoked === command && last.shown, `with the extension: ${label} runs ${command}`, detail, results);
      if (state) {
        await app.runCommand(state.undo);
        // Every chord after this one is pressed with that file focused.
        const open = await waitFor(app.editorOpen);
        // The instance opened probe.py beside probe.txt (CONTEXTS): which of the two came back is said, not held.
        const tab = await app.inPage(`document.querySelector('.editor-group-container.active .tab.active')?.getAttribute('aria-label') ?? 'none'`);
        check(open, "with the extension: the probe's file is open again", `after "${state.undo}", the active tab ${tab}`);
      }
    }
    // The places outside every editor, as without the extension (VIEWS): the chords that apply there too hold `when: !terminalFocus`, so
    // with the extension the first key of those must start a chord in each — VS Code's log and its status bar see it, the page sees the
    // focus there, and in the Explorer the Escape after the one that ends the chord clears the list (startedIn) —, each key in the place
    // reached for it alone (reachAndPress). Only the first key is pressed (INFRA-68a): each of their last keys runs a command that needs an
    // editor, a problem or LeetCode, and the Escape after the first ends the chord before any other key is pressed. Of the chords that
    // hold `editorTextFocus` nothing is pressed here: whether such a chord starts none outside an editor is not held.
    // A run in which no chord applied outside an editor would press nothing here and pass on that alone.
    check(outside.length > 0, 'with the extension: at least one chord applies outside an editor', outside.length ? `the first key of ${outside.length} of ${chords.length} chords is pressed with the focus outside the editor` : 'no chord of package.json applies with the focus outside an editor: nothing would be pressed there, and the run would pass on that alone');
    console.log(`with the extension, with the focus in ${VIEWS.length} places outside the editor:`);
    for (const context of VIEWS) {
      // Each key judged as soon as it was read (INFRA-76).
      await reachAndPress(app, context, firstKeys(outside), (key) => app.resolve(key, { focus: context.focus, at: context.at }), (label, first) => {
        const { ok, detail } = startedIn(context, first);
        check(ok, `with the extension: ${first.label}, the first key of the chords that apply outside an editor, starts a chord with ${context.is}`, detail, [first]);
      });
    }
    // A terminal, last: no chord starts there — `when: !terminalFocus` on six chords and `editorTextFocus` on the rest. Only the
    // first key is pressed: should a chord start after all, nothing runs. Neither VS Code's log nor its status bar may see a
    // chord, and the page must see the terminal focused: a state not reached is no pass.
    await TERMINAL.reach(app);
    for (const key of firstKeys(chords)) {
      const first = await app.resolve(key, { focus: TERMINAL.focus, at: TERMINAL.at });
      const ok = !first.chord && !first.chordMessage && first.at;
      check(ok, `with the extension: ${first.label}, the first key of the chords, starts no chord in a terminal`, ok
        ? `${first.label} ${outcome(first)}, and ${TERMINAL.atIs}`
        : `${first.label} ${outcome(first)}${first.at ? ' — with the extension installed, a chord starts there instead' : ' — and the probe does not see that the terminal has the focus: a state not reached is no pass'}`, [first]);
    }
  } finally {
    await app.close();
  }
  console.log(summary(failures, disturbed, skipped));
  return failures + disturbed;
}

/**
 * Ends the run early, as a signal does and as a failed write of the output does (INFRA-150): nothing more is started from now on —
 * `launch` refuses while `interrupted` —, every instance that runs is closed, which ends it and removes its profile, and the script
 * exits with 128 and the signal's number once each is. `main()` need not end first: it can sit in a pause, and a step it is in fails
 * on the closed connection. `instances` and `exit` are the script's own; a spec gives fakes.
 */
function endRun(signal, { instances = live, exit = (code) => process.exit(code) } = {}) {
  interrupted = signal;
  const code = 128 + os.constants.signals[signal];
  return Promise.all([...instances].map((instance) => instance.close())).then(() => exit(code));
}

/**
 * Calls `end` on the first error of `streams` — a write to a pipe whose reader has left fails with EPIPE —, once: every write after
 * it fails too, whichever stream it goes to. As the launcher's own (`endRunWhenOutputFails`, src/test/brokenOutput.ts), written here
 * rather than taken from `out/`: a spec starts this script from a repository that has nothing compiled, and the launcher's
 * `interruptRun` acts on the process it runs in, which a spec cannot give.
 */
function endWhenOutputFails(streams, end) {
  let ended = false;
  for (const stream of streams) {
    stream.on('error', () => {
      if (!ended) {
        ended = true;
        end();
      }
    });
  }
}

/**
 * Runs the probe and leaves no instance behind. Exit status 0 when every check passed, 1 when one failed or the probe
 * could not finish, 128 + the signal's number when a signal ended it early or a failed write of the output did, as SIGINT.
 */
async function run() {
  let status = 0;
  try {
    status = (await main()) ? 1 : 0;
  } catch (error) {
    status = 1;
    // After an interrupt the steps in flight fail on the closed connection: that is the interrupt, not an error to report.
    if (!interrupted) {
      console.error(error);
    }
  }
  await Promise.all([...live].map((instance) => instance.close()));
  process.exit(interrupted ? 128 + os.constants.signals[interrupted] : status);
}

if (require.main === module) {
  // Ctrl+C, a kill, a closed terminal: the instances are ended and their profiles removed as after a failed check, and
  // nothing more is started. A second signal ends the script at once.
  for (const signal of ENDING_SIGNALS) {
    process.once(signal, () => {
      endRun(signal);
    });
  }
  // A failed write of the script's stdout or of its stderr is an interrupt as Ctrl+C is (INFRA-150): a run piped into `head`, whose
  // reader leaves while the first instance runs. Nothing more is started, the instances are closed and their profiles removed,
  // and the script exits with 130. [executed 2026-12-02, macOS arm64, Node v24.22.3] Before this the error had no listener: the
  // script died of it, its `exit` handler ended the instance, and the profile stayed in the temporary folder. A run a signal is
  // ending already is ended as that signal, not over again as this one.
  endWhenOutputFails([process.stdout, process.stderr], () => endRun(interrupted || 'SIGINT'));
  // Any other end of the script, an uncaught exception for one: the instance is at least ended, and the profile it leaves is named.
  process.once('exit', () => live.forEach((instance) => instance.abandon()));
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
} else {
  module.exports = { waitFor, connect, quickOpenText, PAGE_HELD, pageHeld, readPageHeld, paletteRefusal, loggedKey, dispatchedKey, resolution, unresolvedKey, outcome, inTerminal, reread, ready, paletteLists, removeProfile, SHOWN, pressedKeys, downloadVSCode, CONTEXTS, VIEWS, TERMINAL, firstKeys, reachAndPress, REACH_ATTEMPTS, attemptsSaid, activatedIn, extensionHostLog, activationsSince, seenIn, unboundKey, unboundSeen, CLEAR_ALERTS, refusingProxy, pressChord, unstartedDetail, EDITOR_OPEN, LAUNCHED, startedIn, statusBarSaid, unresolvedKeyError, askedVersion, versionOf, downloadHelper, libraryOptions, focusedSuggestion, reachFocusedSuggestion, registered, bindingSource, builtInBinding, builtInsRegistered, strayKeys, notReadyDetail, notSeenDetail, verdict, summary, notebookKey, joinedBelow, reachNotebook, reachNotebookEdit, PROBLEM_FILE, PROBLEM_SOURCE, outsideEditors, applyingIn, leftOut, contributedChords, launch, endRun, endWhenOutputFails };
}
