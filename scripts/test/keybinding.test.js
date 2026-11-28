// What a real VS Code does with the keybindings package.json contributes. Run:
//   node scripts/test/keybinding.test.js
//
// A unit test can only read package.json. What VS Code makes of a chord is decided in its
// workbench, which an extension test cannot see: the extension API resolves no key and presses
// none, and the extension host runs outside the workbench window. So this launches the VS Code
// that `npm run test:ext` downloads, with a fresh profile and one open file: once as it comes
// (VS Code's own keybindings) and once with this extension. It opens real windows and takes
// about half a minute.
//
// How: the instance is driven over the DevTools protocol (a port on 127.0.0.1 that lives as long
// as that instance, whose profile and folders are temporary). After switching on VS Code's own
// "Toggle Keyboard Shortcuts Troubleshooting" log, each key is sent as a key press and read back
// from that log: the command VS Code matched for it, that it waits for the rest of a chord, or that
// it binds the key to nothing.
//
// It exits 0 when, without the extension, VS Code binds the first key of every contributed chord to nothing, and, with
// the extension, each chord runs its command and Cmd+D / Ctrl+D is still VS Code's own Add Selection To Next Find Match.
// VS Code gives an extension's chord priority over its own binding for the same first key, so a first key it binds
// itself (cmd+d cmd+l up to 1.0.4) switches that command off in every editor while the extension is installed.
//
// The wording of that log and VS Code's internal element names are not a stable interface: when
// a new VS Code changes them, this fails (its controls, with an error message) — it never passes.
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
// key name → [key, code, virtual key code]
const KEYS = { escape: ['Escape', 'Escape', 27], f1: ['F1', 'F1', 112], enter: ['Enter', 'Enter', 13] };
for (let code = 65; code < 91; code++) {
  KEYS[String.fromCharCode(code + 32)] = [String.fromCharCode(code + 32), `Key${String.fromCharCode(code)}`, code];
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Calls `read` every 100 ms until it returns something truthy; undefined when that takes longer than `timeout`. */
async function waitFor(read, timeout = 5000) {
  for (const end = Date.now() + timeout; ; await sleep(100)) {
    const value = await read();
    if (value) {
      return value;
    }
    if (Date.now() > end) {
      return undefined;
    }
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Minimal DevTools-protocol client: Node >= 22 ships WebSocket and fetch. */
async function connect(url) {
  const ws = new WebSocket(url);
  const pending = new Map();
  const events = [];
  let nextId = 0;
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`cannot connect to ${url}`));
  });
  // A request whose answer can no longer come must not hang the probe.
  ws.onclose = () => pending.forEach(({ reject }) => reject(new Error('VS Code closed the DevTools connection')));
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
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    // Everything the workbench page wrote with console.log, oldest first.
    consoleLines: () => events
      .filter((event) => event.method === 'Runtime.consoleAPICalled')
      .map((event) => event.params.args.map((arg) => arg.value ?? arg.description ?? '').join(' ')),
    close: () => ws.close(),
  };
}

// Evaluated in the workbench page.
// The focus a click into the editor gives (VS Code 1.9x keeps it on a native edit context, older versions on a hidden textarea).
const FOCUS_EDITOR = `document.querySelector('.monaco-editor .native-edit-context, .monaco-editor textarea.inputarea')?.focus()`;
const CHORD_MESSAGE = `document.body.innerText.includes('Waiting for second key of chord')`; // the status bar
const QUICK_INPUT_OPEN = `[...document.querySelectorAll('.quick-input-widget')].some((w) => w.getBoundingClientRect().height > 0)`;

/** The chords package.json contributes, as VS Code reads them here: 'cmd+d cmd+l' → { command, keys: [['cmd', 'd'], ['cmd', 'l']] }. */
function contributedChords() {
  const { keybindings } = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).contributes;
  return keybindings
    .map((entry) => ({ command: entry.command, binding: MAC && entry.mac ? entry.mac : entry.key }))
    .filter((entry) => entry.binding.includes(' '))
    .map((entry) => ({ command: entry.command, keys: entry.binding.split(' ').map((key) => key.split('+')) }));
}

/**
 * What VS Code logged for the last key it received — { chord, command, invoked } — or undefined while the log has not
 * caught up. VS Code resolves every key twice, once for the editor and once for the workbench; the second pass acts.
 */
function resolution(lines) {
  const received = lines.reduce((last, line, index) => (/Received\s+keydown/.test(line) ? index : last), -1);
  const log = lines.slice(received + 1).map((line) => line.replace(/^.*\[KeybindingService\]: /, ''));
  const summary = log.find((line) => /^\\ (From \d+ keybinding entries|No keybinding entries)/.test(line));
  if (!summary) {
    return undefined;
  }
  return {
    chord: /awaiting \d+ more chord/.test(summary),
    command: /, matched ([^\s,]+)/.exec(summary)?.[1] ?? null,
    invoked: log.reduce((found, line) => /^\+ Invoking command (\S+)\.$/.exec(line)?.[1] ?? found, null),
  };
}

async function launch(executable, version, extension) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vsc-kb-')); // short: macOS limits socket paths to 103 characters
  const file = path.join(tmp, 'probe.txt');
  fs.writeFileSync(file, 'alpha alpha alpha\nbeta beta\n');
  const port = await freePort();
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
    file,
  ];
  if (extension) {
    args.push(`--extensionDevelopmentPath=${extension}`);
  }
  const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  let failure = '';
  const exited = new Promise((resolve) => {
    child.once('exit', resolve);
    child.once('error', (error) => { failure = error.message; resolve(); });
  });
  let cdp;
  const close = async () => {
    cdp?.close();
    child.kill('SIGTERM');
    const force = setTimeout(() => child.kill('SIGKILL'), 5000);
    await exited;
    clearTimeout(force);
    fs.rmSync(tmp, { recursive: true, force: true });
  };
  // A step that fails after the start must not leave the instance running.
  const guarded = async (step) => {
    try {
      return await step();
    } catch (error) {
      await close();
      throw error;
    }
  };
  // Nor may the script ending for another reason (an error further on, Ctrl+C).
  process.once('exit', () => child.kill('SIGTERM'));

  let running = true;
  exited.then(() => { running = false; });
  for (let attempt = 0; attempt < 150 && !cdp && running && !failure; attempt++) {
    await sleep(400);
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
    const page = targets.find((t) => t.type === 'page' && /workbench[^/]*\.html/.test(t.url));
    if (page) {
      cdp = await connect(page.webSocketDebuggerUrl).catch(() => undefined);
    }
  }
  if (!cdp) {
    await close();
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
  if (!(await guarded(() => waitFor(() => evaluate("!!document.querySelector('.monaco-editor .view-line')"), 30_000)))) {
    await close();
    throw new Error(`VS Code ${version} did not show the file it was started with.\n${output.slice(-2000)}`);
  }
  await sleep(3000); // the keybindings of the extension under development are registered while the window starts

  const app = {
    async press(parts) {
      const name = parts[parts.length - 1].toLowerCase();
      const mods = parts.slice(0, -1);
      if (!KEYS[name] || mods.some((mod) => !MODIFIERS[mod])) {
        throw new Error(`the probe cannot press "${parts.join('+')}": add it to its key table`);
      }
      const event = {
        modifiers: mods.reduce((bits, mod) => bits | MODIFIERS[mod], 0),
        key: KEYS[name][0],
        code: KEYS[name][1],
        windowsVirtualKeyCode: KEYS[name][2],
        nativeVirtualKeyCode: KEYS[name][2],
      };
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...event });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
    },
    /** Runs a command through the Command Palette, by its title. */
    async runCommand(title) {
      await app.press(['f1']);
      if (!(await waitFor(() => evaluate(QUICK_INPUT_OPEN)))) throw new Error('VS Code did not open the Command Palette (F1)');
      await cdp.send('Input.insertText', { text: title });
      await sleep(800); // the list filters while the text arrives
      await app.press(['enter']);
      const closed = await waitFor(async () => !(await evaluate(QUICK_INPUT_OPEN)));
      await sleep(500); // the focus returns to the editor
      if (!closed) throw new Error(`the Command Palette did not run "${title}"`);
    },
    /**
     * Presses one key (["cmd", "d"]) in the editor and reports what VS Code did with it. Escape then leaves chord mode
     * and closes widgets, unless `stay` is set (the key starts a chord that is completed next).
     */
    async resolve(parts, { stay = false } = {}) {
      const label = parts.join('+');
      await evaluate(FOCUS_EDITOR);
      const before = cdp.consoleLines().length;
      await app.press(parts);
      const logged = await waitFor(() => resolution(cdp.consoleLines().slice(before)));
      await sleep(400); // the status bar and the command's own widget follow
      const shown = await evaluate(`({ chordMessage: ${CHORD_MESSAGE}, quickInputOpen: ${QUICK_INPUT_OPEN} })`);
      if (!stay) {
        await app.press(['escape']);
        await sleep(400);
      }
      if (!logged) {
        throw new Error(`VS Code ${version} logged no keybinding resolution for "${label}": its troubleshooting log has changed.\n${cdp.consoleLines().slice(before).join('\n')}`);
      }
      return { label, ...logged, ...shown };
    },
    close,
  };
  // From here on VS Code writes to the console which command it runs for a key, or that it waits for a chord.
  await guarded(() => app.runCommand('Toggle Keyboard Shortcuts Troubleshooting'));
  return app;
}

async function main() {
  const chords = contributedChords();
  if (!chords.length) {
    // With no chord both runs below check nothing but the controls, and would end with "all checks passed".
    throw new Error('package.json contributes no chord keybinding: nothing to probe');
  }
  const executable = await downloadAndUnzipVSCode({
    extensionDevelopmentPath: REPO,
    cachePath: path.join(REPO, '.vscode-test'), // where `npm run test:ext` keeps it; the default depends on the cwd
    reporter: { report() {}, error: (error) => console.error(error) },
  });
  const version = /vscode-[a-z0-9-]+-(\d+\.\d+\.\d+)/.exec(executable)?.[1] ?? 'unknown version';
  console.log(`VS Code ${version} on ${process.platform}: what a focused text editor does with a key`);
  let failures = 0;
  const check = (ok, name, detail) => {
    failures += ok ? 0 : 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
  };
  const outcome = ({ chord, command }) => (chord ? 'waits for the rest of the chord' : command ? `runs ${command}` : 'is bound to nothing');

  let app = await launch(executable, version, null);
  try {
    // Controls: without them the checks below could pass because the probe sees nothing at all. Each is a key whose
    // outcome does not depend on this extension: it runs a command, it starts a chord, or VS Code binds it to nothing.
    const single = await app.resolve(MAC ? ['cmd', 'd'] : ['ctrl', 'd']);
    check(single.command === 'editor.action.addSelectionToNextFindMatch' && !single.chord, 'control: a single-key binding is seen', `${single.label} ${outcome(single)}`);
    const chord = await app.resolve(MAC ? ['cmd', 'k'] : ['ctrl', 'k']);
    check(chord.chord && chord.chordMessage, 'control: chord mode is seen', `${chord.label} ${outcome(chord)}, and the status bar says so`);
    const unbound = await app.resolve(['alt', 'l']); // free on macOS (1.148.0); not yet measured on Windows and Linux
    check(unbound.command === null && !unbound.chord, 'control: an unbound key is seen', `${unbound.label} ${outcome(unbound)}`);
    for (const { command, keys } of chords) {
      const first = await app.resolve(keys[0]);
      // A first key that VS Code binds itself no longer runs VS Code's command while the extension is installed.
      const free = first.command === null && !first.chord;
      check(free, `${first.label}, the first key of ${command}, is bound to nothing in VS Code`, `${first.label} ${outcome(first)}${free ? '' : ': with the extension installed, that no longer works'}`);
    }
  } finally {
    await app.close();
  }

  app = await launch(executable, version, REPO);
  try {
    // The first key of the chord up to 1.0.4: with the extension installed it must be VS Code's own command again.
    const single = await app.resolve(MAC ? ['cmd', 'd'] : ['ctrl', 'd']);
    check(single.command === 'editor.action.addSelectionToNextFindMatch' && !single.chord, "with the extension: Add Selection To Next Find Match is still VS Code's own", `${single.label} ${outcome(single)}`);
    for (const { command, keys } of chords) {
      const label = keys.map((key) => key.join('+')).join(' ');
      const results = [];
      for (const [index, key] of keys.entries()) {
        results.push(await app.resolve(key, { stay: index < keys.length - 1 }));
      }
      const first = results[0];
      const last = results[results.length - 1];
      check(first.chord && first.chordMessage, `with the extension: ${label} starts with a chord`, `${first.label} ${outcome(first)}, and the status bar says so`);
      check(last.invoked === command, `with the extension: ${label} runs ${command}`, `${outcome(last)}${last.quickInputOpen ? ', and its QuickPick is open' : ''}`);
    }
  } finally {
    await app.close();
  }
  console.log(failures ? `${failures} check(s) failed` : 'all checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
