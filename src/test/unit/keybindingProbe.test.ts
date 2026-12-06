import { spawn, spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { EventEmitter } from 'events';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'fs';
import { createServer } from 'http';
import { createRequire } from 'module';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { basename, dirname, join } from 'path';
import { Duplex } from 'stream';
import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noEditorMessage } from '../../fetchAndInsert';
import { transportError } from '../../leetcodeApi';
import { copyProblemLink, openProblemInBrowser } from '../../problemLink';
import { showHintsCommand } from '../../showHints';
import { downloadDeadlineMs, endingSignals } from '../vscodeDownload';
import { floorOf, vscodeVersion } from '../vscodeVersion';

// `fetchAndInsert`, the two link commands and Show Hints take `vscode` for what they show. Nothing is shown here: only the text of
// each message is read.
vi.mock('vscode', () => ({ window: {}, ProgressLocation: {}, Position: class {} }));

/**
 * The parts of `scripts/test/keybinding.test.js` that need no VS Code: its deadlines (a window that stops answering must
 * fail the probe, not hang it), its removal of a profile, its reading of VS Code's log — of the key the probe pressed —, the
 * start it proves before any check and what the Command Palette must list for a command to run, what it sees of a command and
 * where, and its refusals. What the probe does with real windows and real keys is measured by running it.
 */

interface DevTools {
  send(method: string, params?: object): Promise<unknown>;
  close(): void;
}

/** A state the first keys are pressed in without the extension: how it is reached and left, where the key is pressed, and how the
 * probe sees that it was there. */
interface ProbeState {
  is: string;
  /** Brings the state about; the terminal's waits for its element of keys, `timeout` ms at most (the probe's deadline unless given). */
  reach(app: unknown, timeout?: number): Promise<unknown>;
  undo?(app: unknown): Promise<unknown>;
  /** A command of the Command Palette, by its title, run after the state's reach and before each key in it: for a list, where with a toast
   * up Escape hides toasts instead of clearing the list (INFRA-127). */
  clear?: string;
  focus: string;
  leftThrough?: string;
  /** For a state that names the command Escape runs too: no other binding under `leftThrough` is the state's (INFRA-126). */
  leftTo?: string;
  at?: string;
  atIs?: string;
  /** For a state whose reach proves itself: what is proved, in words; reach then gives what proved it, or null. */
  proves?: string;
  /** For a state of CONTEXTS with the focus in no editor: a chord that asks for an editor's focus does not apply there, and with the
   * extension the first key of no such chord is pressed in it (INFRA-122). */
  noEditor?: boolean;
}

interface Probe {
  /** Calls `read` until it gives something truthy; undefined after `timeout` ms; rejects when a read has not settled by then. */
  waitFor<T>(read: () => T | Promise<T>, timeout?: number): Promise<T | undefined>;
  connect(url: string, deadline?: number): Promise<DevTools>;
  /** The line of VS Code's log that says it received the key `parts` — "modifiers: [meta], code: KeyD" for cmd+d —, as a pattern. */
  loggedKey(parts: string[]): RegExp;
  /** What VS Code logged for the key the probe pressed — named as the probe presses it, ["cmd", "d"] —; undefined while the log has not caught up,
   * or when no line says VS Code received it. */
  resolution(lines: string[], pressed: string[], options?: { soft?: boolean }): { chord: boolean; command: string | null; when: string | null; invoked: string | null; soft?: true } | undefined;
  /** The line of a dispatch that names the key `parts` by its scan code: "| Resolving ctrl+alt+[KeyJ]" (INFRA-130). */
  dispatchedKey(parts: string[]): RegExp;
  /** What `resolve` makes of a key it read no resolution of: in a terminal, a key no line names is reported as not dispatched; else the error. */
  unresolvedKey(version: string, pressed: string[], since: string[], options?: { terminal?: boolean }): { chord: false; command: null; when: null; invoked: null; undispatched: true };
  /** Whether a key pressed with `focus` — the expression that gives it its focus — is pressed in a terminal. */
  inTerminal(focus: string | undefined): boolean;
  /** A key's resolution once the log is read again: `again` in place of `first`, `first` while `again` is none, none without `first`. */
  reread<T>(first: T | undefined, again: T | undefined): T | undefined;
  /** What VS Code did with a key, as a check's detail says it. */
  outcome(key: { chord?: boolean; command?: string | null; soft?: boolean; undispatched?: boolean }): string;
  /** Brings a started instance to where the probe can read it — the log on, proven by a key — and tries again while it is not:
   * `toggle` switches the log, `press` presses a key and gives the log's lines since it, `say` hears of each attempt not ready. */
  ready(steps: { toggle(): Promise<void>; press(): Promise<string[]> }, options?: { version?: string; attempts?: number; say?(line: string): void }): Promise<void>;
  /** An expression of the workbench page, true while the row the Command Palette's Enter would run is titled `title`. */
  paletteLists(title: string): string;
  removeProfile(dir: string, delays?: number[]): Promise<boolean>;
  /** What the probe can see of a command, to tell that a chord ran it: an expression of the workbench page that is true while
   * the command shows it — a function of the port of `refusingProxy` where the message names that port —, and what it is. With
   * `state`: the state the command shows it in, how the probe brings it about and undoes it, and the expression that is true once
   * it is there. */
  SHOWN: Record<string, {
    seen: string | ((port: number) => string);
    what: string;
    /** For a command that shows what it does in a state the instance does not start in. */
    state?: { reach: string; ready: string; readyIs: string; undo: string; clear: string; whyNot: string };
  }>;
  /** An expression of the workbench page that empties what VS Code announced to assistive technology: the probe runs it before it
   * reaches a state, as a message of an earlier chord would keep `ready` false. */
  CLEAR_ALERTS: string;
  /** What the probe adds to the environment of the instance with the extension: the proxy that refuses every request, by the port. */
  refusingProxy(port: number): Record<string, string>;
  /** Presses a chord's keys in turn through `press`, and stops after a key before the last that started no chord: what each pressed key
   * did, the label of the key that started nothing (null when none did) and the labels of the keys not pressed after it. */
  pressChord<R extends { label: string; chord?: boolean; stray?: string[] }>(
    keys: string[][],
    press: (key: string[], last: boolean, from?: number) => Promise<R>,
  ): Promise<{ results: R[]; unstarted: string | null; unpressed: string[]; stray: string[] }>;
  /** The detail of the check "runs" for a chord `pressChord` stopped. */
  unstartedDetail(unstarted: string, unpressed: string[], stray?: string[]): string;
  /** With the extension, whether a chord's first key pressed in a context started the chord there — log, status bar and state —, and the detail. */
  startedIn(
    context: { leftThrough?: string; leftTo?: string; atIs?: string; proves?: string },
    first: { label: string; chord: boolean; command: string | null; chordMessage: boolean; leftBy?: { command: string | null; when: string | null } | null; at?: boolean | null; reached?: unknown; chordEnd?: { chord: boolean; command: string | null } | null },
  ): { ok: boolean; detail: string };
  /** Whether a ctrl+space, as `resolve` reports it, says the suggest widget lists a focused suggestion. */
  focusedSuggestion(key: { command: string | null; when: string | null } | undefined): boolean;
  /** Brings the suggest widget up with the probe's snippet focused: what proved it, or null. */
  reachFocusedSuggestion(app: unknown, attempts?: number): Promise<{ proof: string | null; tried: string[] }>;
  /** Presses a chord's first key until it starts a chord — the extension's keybindings registered —: how many presses; rejects after `deadline` ms. */
  registered(press: () => Promise<{ chord: boolean }>, options: { label: string; version: string; deadline?: number; interval?: number; by?: (key: { chord: boolean }) => boolean; whose?: string }): Promise<number>;
  bindingSource(lines: string[], pressed: string[]): string | null;
  builtInBinding(key: { chord: boolean; source: string | null }): boolean;
  /** An expression of the page that reads what it holds as a wait of a quick input runs out (INFRA-222). */
  PAGE_HELD: string;
  /** The words for what PAGE_HELD read. */
  pageHeld(answer: unknown): string;
  /** Reads PAGE_HELD through `app.inPage`: pageHeld's words, or why the page could not be read. */
  readPageHeld(app: { inPage(expression: string): Promise<unknown> }): Promise<string>;
  /** The error of a palette whose first row is not `title`, read from the page. */
  paletteRefusal(app: { inPage(expression: string): Promise<unknown> }, title: string): Promise<string>;
  /** What Quick Open is typed to open one of the probe's files: its absolute path, as `app.pathOf` gives it (INFRA-223). */
  quickOpenText(app: { pathOf(name: string): string }, name: string): string;
  builtInsRegistered(app: unknown, options: { version: string; deadline?: number; interval?: number; wait?: number }): Promise<{ presses: number; source: string | null }>;
  /** The key VS Code binds to notebook.cell.joinBelow under notebookEditorFocused on `platform`. */
  notebookKey(platform: string): string[];
  /** Whether a key, as `resolve` reports it, ran VS Code's binding of a focused notebook editor. */
  joinedBelow(key: { command: string | null; when: string | null } | undefined): boolean;
  /** Opens the notebook as its command mode is reached and enters edit mode by Enter: what proved it — the log's line of Enter —, or null
   * with what each key ran; nothing of Enter when the notebook was not opened. */
  reachNotebookEdit(app: unknown, timeout?: number): Promise<{ proof: string | null; tried: string[] }>;
  /** The keys in the log's lines that the probe did not press, as the log names them. */
  strayKeys(lines: string[], pressed: string[][], options?: { soft?: boolean }): string[];
  notReadyDetail(state: { reach: string; readyIs: string }, whyNot: string | null): string;
  notSeenDetail(what: string, focused: boolean | null): string;
  /** A check's status: PASS, FAIL, or DISTURBED when it failed with a key from the desktop among the keys it read; and those keys. */
  verdict(ok: boolean, results?: ({ stray?: string[] } | undefined)[]): { status: 'PASS' | 'FAIL' | 'DISTURBED'; stray: string[] };
  /** The run's last line. */
  summary(failures: number, disturbed: number, skipped: number): string;
  /** What the status bar showed of a key, beside what the log said, in words for a check's detail. */
  statusBarSaid(key: { chord: boolean; chordMessage: boolean }): string;
  /** The error of a key VS Code `version`'s log gave no resolution of that the probe reads: by whether `since` — the log from the key on — names it. */
  unresolvedKeyError(version: string, pressed: string[], since: string[], options?: { soft?: boolean }): string;
  /** The VS Code version the probe is asked for by `argv`: `vscodeVersion` of `repo`'s compiled src/test/vscodeVersion.ts on its package.json. */
  askedVersion(argv: string[], repo?: string): string | undefined;
  /** The version of the VS Code at `executable`; throws when it is not the version `asked` for. */
  versionOf(executable: string, asked: string | undefined): string;
  /** An expression of the workbench page, true while an editor is open in the editor area. */
  EDITOR_OPEN: string;
  /** An expression of the workbench page, true once the instance shows the file `name` it was started with. */
  LAUNCHED(name: string): string;
  /** The keys of a chord the probe presses with the extension: all of them for a command of SHOWN, the first key alone for any other. */
  pressedKeys(command: string, keys: string[][]): string[][];
  /** The key of the control "an unbound key is seen" on `platform` (`process.platform`): one VS Code binds to nothing by default. */
  unboundKey(platform: string): string[];
  /** Whether what VS Code did with a key is nothing — no command run, no chord started —: what the control requires of its key. */
  unboundSeen(key: { chord: boolean; command: string | null }): boolean;
  /** The launcher's download of VS Code, through `downloadHelper(repo)`, for `<repo>/.vscode-test` — the cache the probe shares with
   * `npm run test:ext` (INFRA-20c): what that module does since INFRA-20a and INFRA-20b is the probe's by it. `tmp`, `deadline` and
   * `signals` are the helper's; none given, its defaults stand. A signal while the call runs removes what the call staged and ends
   * nothing: the probe's own handler ends the run (INFRA-21). */
  downloadVSCode<T extends { cachePath: string; reporter?: { report(event: object): void } }>(
    download: (where: T) => Promise<string>,
    given?: { repo?: string; tmp?: string; deadline?: number; signals?: EventEmitter },
  ): Promise<string>;
  /** src/test/vscodeDownload.ts compiled into `repo`'s out/: the launcher's download of VS Code. Throws, naming the file, where it is
   * not compiled. */
  downloadHelper(repo?: string): { downloadVSCode: unknown; downloadDeadlineMs: number; endingSignals: readonly string[] };
  /** What the probe asks @vscode/test-electron for, given what the helper hands it and the version asked for: the extension's path, the
   * version, the cache path and — where the helper gives one — its reporter; a quiet one of the probe's own where it gives none. */
  libraryOptions(where: { cachePath: string; reporter?: object }, asked: string | undefined): Record<string, unknown>;
  /** The states of an editor the first keys are pressed in without the extension: how each is reached, where the key is
   * pressed, and how the probe sees that it was there. */
  CONTEXTS: ProbeState[];
  /** The places of the window with the focus outside every editor, where the chords apply too: the first keys are pressed there
   * without the extension and must be bound to nothing, as in CONTEXTS. */
  VIEWS: ProbeState[];
  /** The terminal, where no chord starts: the first key is pressed there without the extension to report what VS Code resolved it
   * to, and with it to see that no chord starts. Seen by the page alone. */
  TERMINAL: ProbeState;
  /** The file with a problem in it, which the Problems view lists (launch writes it), and what it holds: no JavaScript. */
  PROBLEM_FILE: string;
  PROBLEM_SOURCE: string;
  /** The chords' first keys, each distinct key once, as the probe presses them. */
  firstKeys(chords: { command: string; keys: string[][] }[]): string[][];
  /** Of chords as the probe reads them from package.json, those that apply with the focus outside every editor: their `when` clause asks for no
   * editor's focus (INFRA-68a). */
  outsideEditors<T extends { when?: string }>(chords: T[]): T[];
  /** Of chords as the probe reads them from package.json, those that apply in `context`, a state of CONTEXTS: where the state has the focus
   * in no editor (`noEditor`), those that ask for no editor's focus, as `outsideEditors`; in every other state all of them (INFRA-122). */
  applyingIn<T extends { when?: string }>(chords: T[], context: { noEditor?: boolean }): T[];
  /** The first keys of `chords` that none of `applying`'s chords starts with: pressed in no state whose applying chords are `applying`. */
  leftOut(chords: { keys: string[][] }[], applying: { keys: string[][] }[]): string[][];
  /** The chords package.json contributes, with the `when` clause of each. */
  contributedChords(): { command: string; keys: string[][]; when?: string }[];
  /** Presses the chords' distinct first `keys` in the state `context` — each through `press` —, each in the state reached for it alone
   * and, where the state has an `undo`, undone after it: what `press` reported of each key, by its label. `judge` is called with each
   * key's label and report as soon as its key was read, before the next key is pressed (INFRA-76). A report carries `missed` — why each
   * attempt before the last did not get there — and `activated` — what VS Code's log of the extension host says of each attempt that
   * missed, the last included where it did (INFRA-142). */
  reachAndPress<R extends { label: string }>(
    app: unknown,
    context: ProbeState,
    keys: string[][],
    press: (key: string[]) => Promise<R>,
    judge?: (label: string, first: R & { attempts: number; missed: string[]; activated: string[] }) => void,
    notThere?: (first: R) => string,
  ): Promise<Map<string, R & { attempts: number; missed: string[]; activated: string[] }>>;
  /** How often a key is pressed in a state reached anew when the probe did not get there (INFRA-111). */
  REACH_ATTEMPTS: number;
  /** What a check's detail adds of a key pressed at more than one attempt: why each attempt before the last did not get there
   * (INFRA-111), and what VS Code's log of the extension host says was activated in each of them (INFRA-142). */
  attemptsSaid(first: { attempts?: number; missed?: string[]; activated?: string[] }): string;
  /** The lines of VS Code's log of the extension host that name an activation from the moment `since` to the moment `until` — in
   * milliseconds —, each as the log writes it from the extension's id on, oldest first. */
  activatedIn(text: string, since: number, until: number): string[];
  /** VS Code's log of the extension host in the `profile` of an instance the probe started: the file named exthost.log under its logs
   * folder, the newest by its modification time where there is more than one; undefined where the profile holds none; a file gone before
   * it is compared throws — `activationsSince` catches that. */
  extensionHostLog(profile: string): string | undefined;
  /** What `activatedIn` reads of that log from `since` to `until` — now, where `until` is not given —, in words for a check's detail: the
   * activations, that there are none, or that the log is not there or cannot be read. Throws nothing: a reading is no verdict. */
  activationsSince(profile: string, since: number, until?: number): string;
  /** Whether a key `resolve` reported was pressed while the context was there, and what says so. */
  seenIn(
    context: { leftThrough?: string; leftTo?: string; atIs?: string; proves?: string },
    first: { leftBy?: { command: string | null; when: string | null } | null; at?: boolean | null; reached?: unknown },
  ): { there: boolean; said: string };
  /** Starts an instance of VS Code at `executable`: refused before anything starts while a signal, or a failed write of the output, is ending the run. */
  launch(executable: string, version: string, extension: string | null): Promise<unknown>;
  /** Ends the run early, as a signal does and as a failed write of the output does (INFRA-150): every instance that runs is closed — which
   * ends it and removes its profile — and only then is `exit` called with 128 and the signal's number. The script's own instances and
   * `process.exit`, unless given. */
  endRun(signal: string, parts?: { instances: { close(): Promise<unknown> }[]; exit(code: number): void }): Promise<void>;
  /** Calls `end` on the first error of `streams` alone (INFRA-150): every write after a failed one fails too, and ends nothing more. */
  endWhenOutputFails(streams: { on(event: 'error', listener: () => void): unknown }[], end: () => void): void;
}

// Loaded by Node itself, not transformed: the script is CommonJS, and it starts VS Code only where it is `require.main`.
// __dirname = <repo>/src/test/unit when vitest runs the TypeScript sources.
const root = join(__dirname, '..', '..', '..');
const script = join(root, 'scripts', 'test', 'keybinding.test.js');
const probe = createRequire(join(__dirname, 'keybindingProbe.test.ts'))(script) as Probe;
// What a stand-in's page answers to PAGE_HELD, and the words the probe says of it (INFRA-222): a window without the desktop's focus,
// covered, with the file's name typed and two rows listed that are not the file's.
const HELD = { focused: false, visibility: 'hidden', input: 'probe', rows: ['probe.txt', 'probe.js'] };
const HELD_SAID = 'the page as it fired: document.hasFocus() false, visibilityState hidden, the input "probe", the first rows listed "probe.txt", "probe.js"';

/** Runs `body` on a fresh folder under the system's temporary folder, which is gone afterwards. */
async function withTempDir(body: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'kb-probe-'));
  try {
    await body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * A DevTools endpoint on 127.0.0.1 that takes the WebSocket handshake and never answers a message: a workbench page that
 * stopped answering with its socket still open. One that is `silent` does not answer the handshake either.
 */
async function deafEndpoint({ silent = false } = {}): Promise<{ url: string; stop(): void }> {
  const sockets = new Set<Duplex>();
  const server = createServer();
  server.on('connection', (socket) => sockets.add(socket));
  server.on('upgrade', (request, socket) => {
    sockets.add(socket);
    if (!silent) {
      const key = String(request.headers['sec-websocket-key']);
      const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
      socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    }
  });
  const { port } = await new Promise<AddressInfo>((done) => server.listen(0, '127.0.0.1', () => done(server.address() as AddressInfo)));
  return { url: `ws://127.0.0.1:${port}/devtools/page/1`, stop: () => { sockets.forEach((socket) => socket.destroy()); server.close(); } };
}

describe('the keybinding probe without a VS Code (scripts/test/keybinding.test.js)', () => {
  it('waitFor: gives what a read gives, undefined when nothing came in time — and fails a read that never settles, where it hung the probe', async () => {
    let reads = 0;
    expect(await probe.waitFor(() => (++reads > 2 ? 'ready' : undefined), 2000)).toBe('ready');
    expect(await probe.waitFor(() => undefined, 100)).toBeUndefined();
    // A read that never settles fails: after the whole of its wait, and never sooner than a slow read needs — 2 s.
    const started = Date.now();
    const stuck = probe.waitFor(() => new Promise<never>(() => {}), 200);
    // A read slower than that, with its wait still before it, is a slow one, not a stuck one.
    const slow = probe.waitFor(() => new Promise<string>((done) => setTimeout(() => done('late'), 2100)), 5000);
    await expect(stuck).rejects.toThrow("VS Code's window stopped answering: a read did not settle within 2000 ms");
    expect(Date.now() - started).toBeGreaterThanOrEqual(2000);
    expect(await slow).toBe('late');
    expect(Date.now() - started).toBeLessThan(4000);
  });

  it('waitFor: a read that takes its time and stays false until the wait runs out gives undefined, not the error meant for a window that hangs', async () => {
    // As the probe reads the workbench page: the answer comes back some milliseconds later. The last read of a wait that
    // ran out was begun just before the deadline, with less time than a read takes, and was failed as one that does not
    // — so the probe reported "stopped answering" for a state that simply was not there. The second wait ends 45 ms after
    // its third read begins (reads at 0, 150 and 300 ms) and the read takes 50: the two pauses before it may run 45 ms
    // late in all before that read has the time it takes.
    const pageRead = async () => {
      await new Promise<void>((done) => setTimeout(done, 50));
      return false;
    };
    for (const timeout of [150, 345]) {
      const started = Date.now();
      expect(await probe.waitFor(pageRead, timeout)).toBeUndefined();
      expect(Date.now() - started).toBeGreaterThanOrEqual(timeout);
    }
  });

  let endpoint: { url: string; stop(): void } | undefined;
  afterEach(() => endpoint?.stop());

  it('connect: gives up on a DevTools call that is never answered, with the socket still open', async () => {
    endpoint = await deafEndpoint();
    const cdp = await probe.connect(endpoint.url, 200); // the handshake is taken: it is the answer that does not come
    await expect(cdp.send('Runtime.evaluate', { expression: '1' })).rejects.toThrow('VS Code did not answer DevTools "Runtime.evaluate" within 200 ms');
    cdp.close();
  });

  it('connect: gives up on a connection that never opens', async () => {
    endpoint = await deafEndpoint({ silent: true });
    await expect(probe.connect(endpoint.url, 200)).rejects.toThrow(`cannot connect to ${endpoint.url} within 200 ms`);
  });

  it('connect: fails a call in flight as soon as the connection is closed, and every call after it', async () => {
    endpoint = await deafEndpoint();
    const cdp = await probe.connect(endpoint.url, 200);
    const inFlight = cdp.send('Runtime.evaluate', { expression: '1' });
    cdp.close();
    // A message sent on a closing socket is dropped without an answer: before, the probe waited out the deadline for it
    // — which would say here that VS Code did not answer within 200 ms.
    await expect(inFlight).rejects.toThrow('the probe closed the DevTools connection');
    await expect(cdp.send('Runtime.evaluate', { expression: '1' })).rejects.toThrow('the probe closed the DevTools connection');
  });

  it('unboundKey: the control presses alt+l on macOS alone — on Linux it runs Toggle Find In Selection —, alt+y on Windows, where no key with Ctrl+Alt is pressed, and a key it binds fails the control', () => {
    // [executed 2026-11-30, CI on ubuntu-latest, VS Code 1.148.0] "FAIL control: an unbound key is seen — alt+l runs
    // toggleFindInSelection": free on macOS, bound on Linux. Linux presses ctrl+shift+alt+x, bound to nothing in CI's next
    // run. Windows presses alt+y: no key with Ctrl+Alt, which is AltGr on several of its keyboard layouts (INFRA-52). Both
    // were chosen from VS Code's defaults; on Windows the key is not measured (the script says how it was chosen, and what is).
    expect(probe.unboundKey('darwin')).toEqual(['alt', 'l']);
    expect(probe.unboundKey('linux')).toEqual(['ctrl', 'shift', 'alt', 'x']);
    expect(probe.unboundKey('win32')).toEqual(['alt', 'y']);
    // The probe can press each and find VS Code's line for it: modifiers in VS Code's order, ctrl, shift, alt.
    expect(probe.loggedKey(probe.unboundKey('darwin')).test('Received  keydown event - modifiers: [alt], code: KeyL, keyCode: 76')).toBe(true);
    expect(probe.loggedKey(probe.unboundKey('linux')).test('Received  keydown event - modifiers: [ctrl,shift,alt], code: KeyX, keyCode: 88')).toBe(true);
    expect(probe.loggedKey(probe.unboundKey('win32')).test('Received  keydown event - modifiers: [alt], code: KeyY, keyCode: 89')).toBe(true);
    // A control on a key of this extension's own chords would measure that key twice and the probe's sight of "nothing" not at all.
    const { contributes } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { contributes: { keybindings: { key?: string; mac?: string }[] } };
    // Compared with their parts sorted: a manifest may name the modifiers in any order.
    const sorted = (parts: string[]) => [...parts].sort().join('+');
    const firstKeys = contributes.keybindings.flatMap(({ key, mac }) => [key, mac]).filter((chord): chord is string => !!chord).map((chord) => sorted(chord.split(' ')[0].split('+')));
    expect(firstKeys.length).toBeGreaterThan(0);
    for (const platform of ['darwin', 'linux', 'win32']) {
      expect(firstKeys).not.toContain(sorted(probe.unboundKey(platform)));
    }
    // On Windows a key with Ctrl+Alt may type a character instead of reaching VS Code's keybinding service: AltGr is
    // Ctrl+Alt on several of its keyboard layouts. The control presses none there, whatever key it is pinned to.
    expect(probe.unboundKey('win32').includes('ctrl') && probe.unboundKey('win32').includes('alt')).toBe(false);
    // The control passes on a key VS Code resolved to nothing alone: one that runs a command, as alt+l did on Linux, or that
    // starts a chord fails it.
    expect(probe.unboundSeen({ chord: false, command: null })).toBe(true);
    expect(probe.unboundSeen({ chord: false, command: 'editor.action.toggleFindInSelection' })).toBe(false);
    expect(probe.unboundSeen({ chord: true, command: null })).toBe(false);
  });

  it('resolution: knows no command from the summary of a key alone, and names it once its own line is there', () => {
    // VS Code's troubleshooting log as the probe reads it, the "[KeybindingService]:" of each line taken off: the line that
    // names the key — cmd+l here, named as VS Code names a key —, then what it resolved to.
    const key = ['cmd', 'l'];
    const received = '| Received keydown event - modifiers: [meta], code: KeyL, keyCode: 76, key: l';
    const summary = '\\ From 1 keybinding entries, no when clauses matched the context.';
    const invoking = '+ Invoking command leetcode.fetchProblem.';
    expect(probe.resolution([received], key)).toBeUndefined();
    // The line can come in a later message than the summary, which is why the probe reads the log again after a pause.
    expect(probe.resolution([received, summary], key)).toEqual({ chord: false, command: null, when: null, invoked: null });
    expect(probe.resolution([received, summary, invoking], key)).toEqual({ chord: false, command: null, when: null, invoked: 'leetcode.fetchProblem' });
    // The first key of a chord, as VS Code 1.74.0 logs it (1.148.0: "awaiting 1 more chord(s)"): a chord, and no command.
    const chordStart = '\\ From 86 keybinding entries, matched chord, when: workbench.explorer.openEditorsView.active, source: built-in.';
    expect(probe.resolution([received, chordStart], key)).toEqual({ chord: true, command: null, when: null, invoked: null });
    // The binding a key matched, with the `when` clause VS Code prints after it: what Escape resolved to with the find widget
    // open, as 1.148.0 logs it and as 1.74.0 does. The clause is how the probe knows which state a key was pressed in.
    for (const when of ['editorFocus && findWidgetVisible', 'editorFocus && findWidgetVisible && !isComposing']) {
      const left = `\\ From 53 keybinding entries, matched closeFindWidget, when: ${when}, source: built-in.`;
      expect(probe.resolution([received, left], key)).toEqual({ chord: false, command: 'closeFindWidget', when, invoked: null });
    }
  });

  it('resolution: reads the lines of the key the probe pressed, not those of a key from the desktop — logged after it, or before it', () => {
    // VS Code 1.148.0's log as the probe gets it [executed 2026-11-30, macOS]: each line starts with the console's formatting
    // and the service's name; a key's modifiers are named — cmd is "meta" —, joined by a comma with no space, and none are "[]".
    const line = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const received = (modifiers: string, code: string) => line(`/ Received  keydown event - modifiers: [${modifiers}], code: ${code},`);
    const cmdD = line('/ Received  keydown event - modifiers: [meta], code: KeyD, keyCode: 68, key: d');
    const typedD = line('/ Received  keydown event - modifiers: [], code: KeyD, keyCode: 68, key: d');
    const right = line('/ Received  keydown event - modifiers: [], code: ArrowRight, keyCode: 39, key: ArrowRight');
    const pressed = ['cmd', 'd'];
    // The line that says VS Code received the key: found by its modifiers and its code, so that no other key's is taken for it.
    // Two red runs got this wrong: the DevTools bits were looked for ("modifiers: 4"), then a space after the comma.
    expect(probe.loggedKey(pressed).test(received('meta', 'KeyD'))).toBe(true);
    for (const [modifiers, code] of [['', 'KeyD'], ['alt,meta', 'KeyD'], ['meta', 'KeyK'], ['ctrl', 'KeyD']]) {
      expect(probe.loggedKey(pressed).test(received(modifiers, code))).toBe(false);
    }
    expect(probe.loggedKey(['alt', 'cmd', 'j']).test(received('alt,meta', 'KeyJ'))).toBe(true);
    ['meta,alt', 'alt', 'alt, shift,meta'].forEach((other) => expect(probe.loggedKey(['alt', 'cmd', 'j']).test(received(other, 'KeyJ'))).toBe(false));
    expect(probe.loggedKey(['escape']).test(received('', 'Escape'))).toBe(true);
    expect(probe.loggedKey(['ctrl', 'space']).test(received('ctrl', 'Space'))).toBe(true);
    expect(() => probe.loggedKey(['cmd', 'arrowright'])).toThrow('the probe cannot press "cmd+arrowright": add it to its key table');

    // The key pressed, cmd+d, as the workbench resolved and ran it.
    const resolvedD = line('\\ From 3 keybinding entries, matched editor.action.addSelectionToNextFindMatch, when: editorFocus, source: built-in.');
    const own = [
      cmdD, line("| Converted keydown event - modifiers: [meta], code: KeyD, keyCode: 34 ('D')"), line('| Resolving meta+[KeyD]'), resolvedD,
      line('+ Invoking command editor.action.addSelectionToNextFindMatch.'),
    ];
    const addSelection = { chord: false, command: 'editor.action.addSelectionToNextFindMatch', when: 'editorFocus', invoked: 'editor.action.addSelectionToNextFindMatch' };
    expect(probe.resolution(own, pressed)).toEqual(addSelection);
    // A first pass that lets an editor claim the key — logged before the line the key is read from, as it was for Escape right
    // after the log was switched on — is not the key's: the second pass acts. Its summary alone is nothing either.
    const soft = line('/ Soft dispatching keyboard event');
    expect(probe.resolution([soft, line('| Resolving [cmd+D]'), resolvedD, ...own], pressed)).toEqual(addSelection);
    expect(probe.resolution([soft, line('| Resolving [cmd+D]'), resolvedD], pressed)).toBeUndefined();

    // A keystroke from the desktop after it — an ArrowRight, which ran cursorRight: its lines, a first pass of its own included,
    // are not read for cmd+d. Before INFRA-4 the last key logged was read, so this one was the probe's.
    const resolvedRight = line('\\ From 84 keybinding entries, matched cursorRight, when: editorTextFocus, source: built-in.');
    const stray = [
      soft, line('| Resolving [Right]'), resolvedRight, right,
      line("| Converted keydown event - modifiers: [], code: ArrowRight, keyCode: 39 ('ArrowRight')"), line('| Resolving [Right]'), resolvedRight,
      line('+ Invoking command cursorRight.'),
    ];
    expect(probe.resolution([...own, ...stray], pressed)).toEqual(addSelection);
    expect(probe.resolution([...stray, ...own], pressed)).toEqual(addSelection);
    // Nor a d someone typed: the same key without cmd, bound to nothing here.
    const unbound = line('\\ From 84 keybinding entries, no when clauses matched the context.');
    const typed = [soft, line('| Resolving [d]'), unbound, typedD, line("| Converted keydown event - modifiers: [], code: KeyD, keyCode: 68 ('d')"), unbound];
    expect(probe.resolution([...own, ...typed], pressed)).toEqual(addSelection);
    expect(probe.resolution(typed, pressed)).toBeUndefined();
  });

  it('ready: the log is proven with a key before any check reads it — a toggle that did not run or a key not logged is a start not ready, said and tried again; one that never is is reported as that', async () => {
    const calls: string[] = [];
    const said: string[] = [];
    const logged = ['%c INFO color: #33f [KeybindingService]: / Received  keydown event - modifiers: [], code: Escape, keyCode: 27, key: Escape'];
    const notLogged = 'the key pressed after "Developer: Toggle Keyboard Shortcuts Troubleshooting" left no line in the log';
    const otherRow = 'the Command Palette lists "Accounts: Manage Accounts" first for the text ">": its Enter would have run another command';
    const again = (attempt: number, why: string) => `AGAIN  VS Code 1.148.0's start is not ready, attempt ${attempt} of 3: ${why}`;
    // What each press gives — the log's lines since the key, nothing when it left none —, and what each toggle did, `undefined`
    // for one that ran. What is left of neither is a key that is logged and a toggle that runs.
    const start = (presses: string[][], toggles: (Error | undefined)[] = []) => {
      calls.length = 0;
      said.length = 0;
      return probe.ready({
        toggle: async () => {
          calls.push('toggle');
          const failure = toggles.shift();
          if (failure) {
            throw failure;
          }
        },
        press: async () => {
          calls.push('press');
          return presses.shift() ?? logged;
        },
      }, { version: '1.148.0', say: (line) => said.push(line) });
    };
    await start([]);
    expect(calls).toEqual(['toggle', 'press']);
    expect(said).toEqual([]);
    // The toggle ran, twice over, and the key was not logged until the third time.
    await start([[], []]);
    expect(calls).toEqual(['toggle', 'press', 'toggle', 'press', 'toggle', 'press']);
    expect(said).toEqual([again(1, notLogged), again(2, notLogged)]);
    // A toggle that did not run — the palette listed another command — presses no key, and is the same to the probe.
    await start([], [new Error(otherRow), undefined]);
    expect(calls).toEqual(['toggle', 'toggle', 'press']);
    expect(said).toEqual([again(1, otherRow)]);
    // Never ready: an error that says so and why each attempt failed — one attempt's cause can lie in the one before —; nothing of a check.
    await expect(start([[], []], [new Error(otherRow), undefined, undefined])).rejects.toThrow(
      `VS Code 1.148.0 did not get ready for the probe in 3 attempts: ${otherRow}; ${notLogged}; ${notLogged}. No check was read: run the probe again`,
    );
    expect(calls).toEqual(['toggle', 'toggle', 'press', 'toggle', 'press']);
    expect(said).toEqual([again(1, otherRow), again(2, notLogged)]);
    // Lines, and none that says VS Code received the key — a first pass alone — are no proof.
    await start([['%c INFO color: #33f [KeybindingService]: / Soft dispatching keyboard event', '%c INFO color: #33f [KeybindingService]: | Resolving [Escape]']]);
    expect(calls).toEqual(['toggle', 'press', 'toggle', 'press']);
    const last: string[] = []; // the attempts are the caller's: with one, nothing is said again
    await expect(probe.ready({ toggle: async () => {}, press: async () => [] }, { version: '1.74.0', attempts: 1, say: (line) => last.push(line) })).rejects.toThrow('VS Code 1.74.0 did not get ready for the probe in 1 attempt');
    expect(last).toEqual([]);
  });

  it('CONTEXTS: the first keys are pressed with the suggest widget and the find widget open, in snippet mode, in a Python file and in a notebook in command mode and in edit mode — and a state the probe did not get to is no pass', () => {
    expect(probe.CONTEXTS.map(({ is }) => is)).toEqual(['the suggest widget open with a suggestion focused', 'the find widget open', 'snippet mode', 'a Python file open', 'a notebook open in command mode, a cell focused and its editor not', 'a notebook open in edit mode, the editor of a cell focused']);
    for (const context of probe.CONTEXTS) {
      expect(typeof context.reach).toBe('function');
      // The state is seen by what VS Code logged of Escape, by the page right after the key, or by both.
      expect(typeof context.leftThrough === 'string' || typeof context.at === 'string').toBe(true);
      // Escape logged nothing and the page said no: not there, whatever the key did.
      expect(probe.seenIn(context, { leftBy: null, at: null }).there).toBe(false);
    }
    const [suggest, find, snippet, python, notebook, edit] = probe.CONTEXTS;
    // The key is pressed where that state has the focus: an expression of the page. Edit mode alone is reached with the focus in
    // place — by Enter, a key of VS Code's own —, and its expression gives the focus to nothing (INFRA-126).
    for (const context of [suggest, find, snippet, python, notebook]) {
      expect(context.focus).toContain('focus()');
    }
    expect(edit.focus).not.toContain('focus()');
    // Each key is the state's own: a clause with only `editorFocus` in it proves no widget, and a context key of another
    // state would pass this one whenever both were open — or the other one alone. One state names the command Escape runs too.
    expect(probe.CONTEXTS.map(({ leftThrough }) => leftThrough)).toEqual(['suggestWidgetVisible', 'findWidgetVisible', 'inSnippetMode', undefined, 'listFocus', 'notebookEditorFocused']);
    expect(probe.CONTEXTS.map(({ leftTo }) => leftTo)).toEqual([undefined, undefined, undefined, undefined, undefined, 'notebook.cell.quitEdit']);
    if (!find.at || !python.at) {
      throw new Error('the find widget and the Python file are seen by the page too: without that, the key is pressed anywhere');
    }
    // The key goes to the find input, and the page says the input had the focus: where VS Code binds the widget's own keys.
    expect(find.focus).toContain('.find-widget');
    expect(find.at).toContain('.find-widget');
    // And to the editor of the active tab, which is the probe's Python file.
    expect(python.at).toContain('probe.py');
    expect(python.at).toContain('activeElement');

    // What `resolve` reports of a key after which Escape matched a binding.
    const left = (command: string | null, when: string | null, at = true) => ({ leftBy: { command, when, chord: false, invoked: command }, at });
    expect(probe.seenIn(find, left('closeFindWidget', 'editorFocus && findWidgetVisible'))).toEqual({
      there: true,
      said: '; Escape then left through "closeFindWidget, when: editorFocus && findWidgetVisible"; the find input has the focus',
    });
    // 1.74.0 words two of the clauses otherwise; the context key is the same.
    expect(probe.seenIn(find, left('closeFindWidget', 'editorFocus && findWidgetVisible && !isComposing')).there).toBe(true);
    expect(probe.seenIn(suggest, { ...left('hideSuggestWidget', 'suggestWidgetVisible && textInputFocus'), reached: { proof: 'ctrl+space ran toggleSuggestionDetails', tried: [] } }).there).toBe(true);
    expect(probe.seenIn(snippet, left('leaveSnippet', 'inSnippetMode && textInputFocus')).there).toBe(true);
    expect(probe.seenIn(snippet, left('leaveSnippet', 'editorTextFocus && inSnippetMode')).there).toBe(true);
    // The widget did not open: Escape matched nothing — the key was pressed in an editor that was not in that state, and
    // bound to nothing there for that reason.
    expect(probe.seenIn(find, left(null, null))).toEqual({ there: false, said: ' — the probe did not get there: Escape is bound to nothing' });
    // Nor is another widget's clause this state's, nor this state's key negated or stretched into a longer name.
    expect(probe.seenIn(find, left('hideSuggestWidget', 'suggestWidgetVisible && textInputFocus'))).toEqual({
      there: false,
      said: ' — the probe did not get there: Escape runs hideSuggestWidget',
    });
    for (const when of ['editorFocus', '!suggestWidgetVisible && textInputFocus', 'suggestWidgetVisibleX']) {
      expect(probe.seenIn(suggest, left('anyCommand', when)).there).toBe(false);
    }
    // The widget was open, but its input had lost the focus, where its own keys are bound: no pass.
    expect(probe.seenIn(find, left('closeFindWidget', 'editorFocus && findWidgetVisible', false))).toEqual({ there: false, said: ' — the probe did not get there' });
    // Nothing was logged of Escape: that is not "Escape is bound to nothing".
    expect(probe.seenIn(find, { leftBy: null, at: true })).toEqual({ there: false, said: ' — the probe did not get there: VS Code logged no resolution of Escape within 2 s' });
    // A file is no widget, which Escape leaves: the page says which tab is active and that its editor has the focus.
    expect(probe.seenIn(python, { leftBy: null, at: true })).toEqual({ there: true, said: '; probe.py is the active tab and its editor has the focus' });
    expect(probe.seenIn(python, { leftBy: null, at: false })).toEqual({ there: false, said: ' — the probe did not get there' });
  });

  it('the suggest widget: reached with a suggestion listed and focused, proven by what ctrl+space runs — and not reached is no pass (INFRA-28)', async () => {
    // [executed 2026-12-01, macOS, 1.148.0 and 1.74.0] ctrl+space with the widget open: toggleSuggestionDetails with a suggestion focused,
    // focusSuggestion with none; with no widget, Trigger Suggest.
    const toggle = { command: 'toggleSuggestionDetails', when: 'suggestWidgetHasFocusedSuggestion && suggestWidgetVisible && textInputFocus' };
    const focus = { command: 'focusSuggestion', when: 'suggestWidgetVisible && textInputFocus && !suggestWidgetHasFocusedSuggestion' };
    const trigger = { command: 'editor.action.triggerSuggest', when: 'editorHasCompletionItemProvider && textInputFocus && !editorReadonly' };
    expect(probe.focusedSuggestion(toggle)).toBe(true);
    for (const key of [focus, trigger, { command: 'toggleSuggestionDetails', when: '!suggestWidgetHasFocusedSuggestion' }, { command: null, when: null }, undefined]) {
      expect(probe.focusedSuggestion(key)).toBe(false);
    }
    // A stand-in for the probe's app: the outcomes of each ctrl+space in turn; what is typed and pressed is recorded.
    const app = (outcomes: object[]) => {
      const done: string[] = [];
      return {
        done,
        focus: async () => { done.push('focus'); },
        text: async (text: string) => { done.push(`text ${JSON.stringify(text)}`); },
        resolve: async (parts: string[], { stay }: { stay?: boolean }) => {
          done.push(`${parts.join('+')}${stay ? ' (stay)' : ''}`);
          return { label: parts.join('+'), chord: false, ...(outcomes.shift() ?? trigger) };
        },
      };
    };
    // The widget comes late, its first row is focused, then the details are shown: that toggle is the proof, and no key follows it.
    const late = app([trigger, focus, toggle, toggle]);
    expect(await probe.reachFocusedSuggestion(late)).toEqual({ proof: `ctrl+space ran toggleSuggestionDetails, when: ${toggle.when}`, tried: [trigger.command, focus.command, toggle.command] });
    // Typed after a space, so the prefix is a word of its own; every key stays: Escape would close the widget.
    expect(late.done).toEqual(['focus', 'text " probesnip"', 'ctrl+space (stay)', 'ctrl+space (stay)', 'ctrl+space (stay)']);
    // Never focused within the attempts: null, after that many keys and no more.
    const never = app([]);
    expect(await probe.reachFocusedSuggestion(never, 3)).toEqual({ proof: null, tried: [trigger.command, trigger.command, trigger.command] });
    expect(never.done.filter((step) => step.startsWith('ctrl+space'))).toHaveLength(3);
    // A ctrl+space the log has no resolution of — resolve throws — is a try that is named, not the end of the run.
    const unlogged = { ...app([]), resolve: async () => { throw new Error('VS Code 1.74.0 logged no line that names the key "ctrl+space"'); } };
    expect(await probe.reachFocusedSuggestion(unlogged, 2)).toEqual({ proof: null, tried: ['no resolution in the log', 'no resolution in the log'] });
    // A first press that proves it ends the reach at once.
    expect(await probe.reachFocusedSuggestion(app([toggle, focus]))).toEqual({ proof: `ctrl+space ran toggleSuggestionDetails, when: ${toggle.when}`, tried: [toggle.command] });
    // The state is seen only with that proof.
    const [suggest] = probe.CONTEXTS;
    expect(suggest.proves).toBe('a suggestion of the list has the focus');
    const hidden = { command: 'hideSuggestWidget', when: 'suggestWidgetVisible && textInputFocus' };
    expect(probe.seenIn(suggest, { leftBy: hidden, reached: { proof: null, tried: ['editor.action.triggerSuggest', 'focusSuggestion'] } })).toEqual({
      there: false,
      said: " — the probe did not get there: VS Code's log never said that a suggestion of the list has the focus (it ran editor.action.triggerSuggest, focusSuggestion)",
    });
    expect(probe.seenIn(suggest, { leftBy: hidden, reached: { proof: 'ctrl+space ran toggleSuggestionDetails, when: w', tried: [] } })).toEqual({
      there: true,
      said: '; a suggestion of the list has the focus (ctrl+space ran toggleSuggestionDetails, when: w); Escape then left through "hideSuggestWidget, when: suggestWidgetVisible && textInputFocus"',
    });
    // With the extension, a state not seen after the chord names what the Escape that was to end the chord did.
    const key = { label: 'alt+cmd+j', chord: true, command: null, chordMessage: true, at: null, reached: { proof: 'r', tried: [] } };
    expect(probe.startedIn(suggest, { ...key, leftBy: { command: null, when: null }, chordEnd: { chord: false, command: 'hideSuggestWidget' } }).detail).toBe(
      'alt+cmd+j waits for the rest of the chord, and the status bar says so — the probe did not get there: Escape is bound to nothing; the Escape before, which was to end the chord, runs hideSuggestWidget',
    );
    expect(probe.startedIn(suggest, { ...key, leftBy: hidden, chordEnd: { chord: false, command: null } }).detail).not.toContain('the Escape before');
  });

  it('the errors of a quick input that did not list the row — the palette\'s, Quick Open\'s of probe.md, the notebook\'s and the Problems view\'s — say what the page held as they fired: the focus, the visibility, the input, the first rows; a page that cannot answer is said so (INFRA-222)', async () => {
    // The expression itself, on a fake document: rows in the list's order by data-index, not the elements', three at most, their text
    // with its runs of whitespace made one space; the input's value; none where there is no input.
    const row = (index: number | null, text: string, label: string | null = null) => ({
      getAttribute: (name: string) => (name === 'data-index' ? (index === null ? null : String(index)) : name === 'aria-label' ? label : null),
      textContent: text,
    });
    const documentOf = (rows: object[], input: { value: string } | null, focused = true, visibility = 'visible') => ({
      hasFocus: () => focused,
      visibilityState: visibility,
      querySelectorAll: (selector: string) => (selector === '.quick-input-widget .monaco-list-row' ? rows : []),
      querySelector: (selector: string) => (selector.includes('quick-input-box input') ? input : null),
    });
    const evaluated = (document: object) => new Function('document', `return ${probe.PAGE_HELD};`)(document);
    expect(evaluated(documentOf([row(2, 'c'), row(0, ' probe.txt\n  probe '), row(3, 'd'), row(1, 'b')], { value: 'probe.md' })))
      .toEqual({ focused: true, visibility: 'visible', input: 'probe.md', rows: ['probe.txt probe', 'b', 'c'] });
    expect(evaluated(documentOf([], null, false, 'hidden'))).toEqual({ focused: false, visibility: 'hidden', input: null, rows: [] });
    // A row's aria-label before its text, which runs the label and the rest together; a row without data-index last, after one with.
    expect(evaluated(documentOf([row(null, 'x'), row(1, 'probe.txtrecently opened', 'probe.txt, recently opened'), row(0, 'a')], null)).rows)
      .toEqual(['a', 'probe.txt, recently opened', 'x']);
    // The words: each row cut at 60 characters; no input and no row said as none; an answer of another shape given as it came.
    expect(probe.pageHeld(HELD)).toBe(HELD_SAID);
    const long = 'x'.repeat(61);
    expect(probe.pageHeld({ focused: true, visibility: 'visible', input: null, rows: [long] }))
      .toBe(`the page as it fired: document.hasFocus() true, visibilityState visible, the input none, the first rows listed "${'x'.repeat(60)}…"`);
    expect(probe.pageHeld({ focused: true, visibility: 'visible', input: '', rows: [] }))
      .toBe('the page as it fired: document.hasFocus() true, visibilityState visible, the input "", the first rows listed none');
    expect(probe.pageHeld(undefined)).toBe('the page as it fired answered no state of its own: undefined');
    expect(probe.pageHeld({ focused: true })).toBe('the page as it fired answered no state of its own: {"focused":true}');
    // A page that cannot answer: said, and not thrown over the error it is said with.
    const gone = { inPage: async () => { throw new Error('the window stopped answering'); } };
    expect(await probe.readPageHeld(gone)).toBe('the page as it fired could not be read: the window stopped answering');
    // The palette's error: the row and the text typed, as before, then the page; with a page that cannot answer, both said so.
    const palette = { inPage: async (expression: string) => (expression === probe.PAGE_HELD ? HELD : ['File: Revert File', '>']) };
    expect(await probe.paletteRefusal(palette, 'Notifications: Clear All Notifications')).toBe(
      `the Command Palette lists "File: Revert File" first for the text ">", not "Notifications: Clear All Notifications": its Enter would have run another command — ${HELD_SAID}`,
    );
    expect(await probe.paletteRefusal(gone, 'Notifications: Clear All Notifications')).toBe(
      'the Command Palette lists "unread" first for the text "unread", not "Notifications: Clear All Notifications": its Enter would have run another command — the page as it fired could not be read: the window stopped answering',
    );
    // Each error reads the page before its Escape, which closes what it reads; and a page that cannot answer leaves the error as it is.
    const steps: string[] = [];
    const standIn = (held: () => Promise<unknown>) => ({
      press: async (parts: string[]) => { steps.push(parts.join('+')); },
      text: async () => {},
      pathOf: (name: string) => `/w/${name}`, // the absolute path quickOpenText types (INFRA-223)
      inPage: async (expression: string) => {
        if (expression === probe.PAGE_HELD) {
          steps.push('read the page');
          return held();
        }
        return !expression.includes('monaco-list-row');
      },
    });
    await expect(probe.builtInsRegistered(standIn(async () => HELD), { version: '1.149.0', wait: 50 })).rejects.toThrow(
      `Quick Open did not list probe.md first within 50 ms: VS Code 1.149.0 cannot open it, where the probe sees the keybindings of its built-in extensions registered — ${HELD_SAID}`,
    );
    expect(steps.slice(-2)).toEqual(['read the page', 'escape']);
    steps.length = 0;
    await expect(probe.builtInsRegistered(standIn(gone.inPage), { version: '1.149.0', wait: 50 })).rejects.toThrow(
      'registered — the page as it fired could not be read: the window stopped answering',
    );
    steps.length = 0;
    expect(await probe.CONTEXTS[4].reach(standIn(async () => HELD), 50)).toEqual({ proof: null, tried: [`Quick Open did not list probe.ipynb first — ${HELD_SAID}`] });
    expect(steps.slice(-2)).toEqual(['read the page', 'escape']);
    // The palette of the probe's app throws paletteRefusal's error, read before its Escape: from the probe's text, the app being launch's.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/const refusal = await paletteRefusal\(app, title\);\n\s*await app\.press\(\['escape'\]\);\n\s*throw new Error\(refusal\);/g)).toHaveLength(1);
  });

  it('registered: with the extension the first check waits, within a deadline, until a chord\'s first key starts a chord — a late registration passes, one that never comes is a start not ready (INFRA-29)', async () => {
    // The extension's keybindings come in at the third press: three presses, two pauses between them.
    const outcomes = [false, false, true, true];
    let presses = 0;
    const started = Date.now();
    expect(await probe.registered(async () => ({ chord: outcomes[presses++] }), { label: 'alt+cmd+j', version: '1.74.0', deadline: 5000, interval: 50 })).toBe(3);
    expect(presses).toBe(3);
    expect(Date.now() - started).toBeGreaterThanOrEqual(100);
    // At once: one press, no pause.
    expect(await probe.registered(async () => ({ chord: true }), { label: 'alt+cmd+j', version: '1.148.0' })).toBe(1);
    // Never: after the deadline, an error that says the start was not ready — and no sooner.
    let tried = 0;
    const before = Date.now();
    await expect(probe.registered(async () => { tried += 1; return { chord: false }; }, { label: 'alt+cmd+j', version: '1.148.0', deadline: 200, interval: 50 })).rejects.toThrow(
      /^VS Code 1\.148\.0 did not start a chord on alt\+cmd\+j within 200 ms \(\d+ presses\): the extension's keybindings were not registered\. No check was read: run the probe again$/,
    );
    expect(Date.now() - before).toBeGreaterThanOrEqual(200);
    expect(tried).toBeGreaterThan(2);
  });

  it('without the extension: the first check waits until a key of a built-in extension starts its chord — the log names that extension as the source —, in a markdown file opened for it and closed after; the 3 s pause is gone (INFRA-112)', async () => {
    const line = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const cmdK = line('/ Received  keydown event - modifiers: [meta], code: KeyK, keyCode: 75, key: k');
    // The source of the binding a key matched or whose chord it started, as each version prints it [read 2026-12-02, both bundles:
    // "built-in extension ${id}", "user extension ${id}", "built-in", "user"]; none for a key that matched nothing.
    expect(probe.bindingSource([cmdK, line('\\ From 32 keybinding entries, awaiting 1 more chord(s), when: editorFocus && editorLangId =~ /^(markdown|prompt)$/, source: built-in extension vscode.markdown-language-features.')], ['cmd', 'k']))
      .toBe('built-in extension vscode.markdown-language-features');
    expect(probe.bindingSource([cmdK, line('\\ From 30 keybinding entries, matched chord, when: undefined, source: built-in.')], ['cmd', 'k'])).toBe('built-in');
    expect(probe.bindingSource([cmdK, line('\\ No keybinding entries.')], ['cmd', 'k'])).toBeNull();
    expect(probe.bindingSource([line('\\ From 30 keybinding entries, matched chord, when: undefined, source: built-in.')], ['cmd', 'k'])).toBeNull();
    // A chord started by a built-in extension's binding is the proof; VS Code's own chords on that key, and a key bound to nothing, are not.
    expect(probe.builtInBinding({ chord: true, source: 'built-in extension vscode.git' })).toBe(true);
    expect(probe.builtInBinding({ chord: true, source: 'built-in' })).toBe(false);
    expect(probe.builtInBinding({ chord: false, source: 'built-in extension vscode.git' })).toBe(false);
    expect(probe.builtInBinding({ chord: true, source: 'user extension nas03.leetcode-problem-fetcher' })).toBe(false);
    expect(probe.builtInBinding({ chord: true, source: null })).toBe(false);

    // The wait itself: Quick Open, the file's name, Enter on the row that lists it, the key pressed in the file until the proof — here
    // at its third press —, then the file closed and the probe's own file active again.
    const steps: string[] = [];
    const sources = ['built-in', 'built-in', 'built-in extension vscode.markdown-language-features'];
    let active = 'probe.txt';
    const app = {
      press: vi.fn(async (parts: string[]) => { steps.push(`press ${parts.join('+')}`); if (parts.join('+') === 'enter') active = 'probe.md'; }),
      text: vi.fn(async (text: string) => { steps.push(`text ${text}`); }),
      pathOf: (name: string) => `/w/${name}`, // the absolute path quickOpenText types (INFRA-223)
      inPage: vi.fn(async (expression: string) => (expression.includes('aria-label') ? expression.includes(JSON.stringify(active)) : true)),
      resolve: vi.fn(async (parts: string[], options: { focus?: string }) => {
        steps.push(`resolve ${parts.join('+')} in ${active}`);
        expect(options.focus).toContain('.editor-group-container.active');
        return { chord: true, source: sources.shift() ?? null };
      }),
      runCommand: vi.fn(async (title: string) => { steps.push(title); active = 'probe.txt'; }),
    };
    const key = process.platform === 'darwin' ? 'cmd+k' : 'ctrl+k';
    const open = process.platform === 'darwin' ? 'cmd+p' : 'ctrl+p';
    expect(await probe.builtInsRegistered(app, { version: '1.74.0', interval: 10 })).toEqual({ presses: 3, source: 'built-in extension vscode.markdown-language-features' });
    expect(steps).toEqual([`press ${open}`, 'text /w/probe.md', 'press enter', ...Array(3).fill(`resolve ${key} in probe.md`), 'View: Revert and Close Editor']);
    // Never: the start is not ready, an error that names the built-in extensions.
    sources.push(...Array(100).fill('built-in'));
    await expect(probe.builtInsRegistered(app, { version: '1.148.0', deadline: 100, interval: 10 })).rejects.toThrow(
      /^VS Code 1\.148\.0 did not start a chord on (cmd|ctrl)\+k within 100 ms \(\d+ presses\): the keybindings of its built-in extensions were not registered\. No check was read: run the probe again$/,
    );
    // A Quick Open that does not list the file is an error that says so; Escape closes it.
    steps.length = 0;
    const unlisted = { ...app, inPage: vi.fn(async (expression: string) => (expression === probe.PAGE_HELD ? HELD : !expression.includes('monaco-list-row'))) };
    await expect(probe.builtInsRegistered(unlisted, { version: '1.74.0', wait: 50 })).rejects.toThrow('Quick Open did not list probe.md first within 50 ms');
    expect(steps).toEqual([`press ${open}`, 'text /w/probe.md', 'press escape']);
    // A Quick Open that does not open, and a file that does not become the active tab, are errors naming the wait too.
    const unopened = { ...app, inPage: vi.fn(async () => false) };
    await expect(probe.builtInsRegistered(unopened, { version: '1.74.0', wait: 50 })).rejects.toThrow('Quick Open did not open within 50 ms: VS Code 1.74.0 cannot open probe.md');
    const unshown = { ...app, inPage: vi.fn(async (expression: string) => !expression.includes('aria-label')) };
    await expect(probe.builtInsRegistered(unshown, { version: '1.74.0', wait: 50 })).rejects.toThrow('probe.md did not become the active tab within 50 ms after Enter in Quick Open');
    // Each wait for the page is the probe's deadline, 30 s, unless another is given (INFRA-214): this is the first Quick Open of its
    // instance, and with 5 s it ended a run on Windows in CI at "did not list probe.md first". A listing that comes 20 s on is waited for;
    // one that never comes is an error at 30 s, and not sooner, naming the wait.
    vi.useFakeTimers();
    try {
      const listedAt = Date.now() + 20_000;
      const late = { ...app, inPage: vi.fn(async (expression: string) => (expression.includes('monaco-list-row') ? Date.now() >= listedAt : app.inPage(expression))) };
      active = 'probe.txt';
      sources.length = 0;
      sources.push('built-in extension vscode.git');
      const reached = probe.builtInsRegistered(late, { version: '1.149.0', interval: 10 }).then((done) => done.presses, (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(25_000);
      expect(await reached).toBe(1);
      steps.length = 0;
      let settled = '';
      void probe.builtInsRegistered(unlisted, { version: '1.149.0' }).then(() => { settled = 'reached'; }, (error: Error) => { settled = error.message; });
      await vi.advanceTimersByTimeAsync(29_000);
      expect(settled).toBe('');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(settled).toBe(`Quick Open did not list probe.md first within 30000 ms: VS Code 1.149.0 cannot open it, where the probe sees the keybindings of its built-in extensions registered — ${HELD_SAID}`);
      expect(steps).toEqual([`press ${open}`, 'text /w/probe.md', 'press escape']);
    } finally {
      vi.useRealTimers();
    }
    // The file did not close back onto the probe's: an error, for the checks after read the probe's file.
    const stuck = { ...app, runCommand: vi.fn(async () => {}) };
    sources.length = 0;
    sources.push('built-in extension vscode.git');
    active = 'probe.txt';
    await expect(probe.builtInsRegistered(stuck, { version: '1.74.0', wait: 50 })).rejects.toThrow('probe.txt is not the active tab within 50 ms after "View: Revert and Close Editor"');

    // The instance without the extension waits so, and sleeps no more: read from the probe's text.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/await guarded\(\(\) => builtInsRegistered\(app, \{ version \}\)\)/g)).toHaveLength(1);
    expect(text).not.toMatch(/sleep\(3000\)/);
    // `resolve` reports the source of each key it read, from the key's own lines as it reads the rest.
    expect(text.match(/source: bindingSource\(read\.slice\(before\), parts, \{ soft: terminal \}\)/g)).toHaveLength(1);
  });

  it('Quick Open is typed the absolute path of the file it opens — its folder as the disk names it —, which it resolves as a path, not the name, which VS Code\'s file search must find: probe.md, the notebook and probe.js alike (INFRA-223)', () => {
    // By the name, the file search listed no row of probe.md in 30 s in every run of CI's `windows` job since INFRA-112 (run 47246964922,
    // VS Code 1.149.0: the page focused and shown, the first row "probe.txt, recently opened") and in one of four on macOS (INFRA-222).
    expect(probe.quickOpenText({ pathOf: (name) => `/w/${name}` }, 'probe.md')).toBe('/w/probe.md');
    const text = readFileSync(script, 'utf8');
    // Each of the three reaches types that, and none the name alone; the stand-ins of their specs read `text /w/<file>`.
    for (const file of ['MARKDOWN', 'NOTEBOOK', 'PROBLEM_FILE']) {
      expect(text.match(new RegExp(`await app\\.text\\(quickOpenText\\(app, ${file}\\)\\);`, 'g'))).toHaveLength(1);
      expect(text).not.toMatch(new RegExp(`app\\.text\\(${file}\\)`));
    }
    // The instance's path is its files' folder as the disk names it: links followed, and on Windows an 8.3 short name (RUNNER~1) written
    // out long, which `realpathSync.native` is for [inferred: libuv's realpath on Windows; not read, not run on Windows].
    expect(text.match(/const realWork = fs\.realpathSync\.native\(work\);/g)).toHaveLength(1);
    expect(text.match(/pathOf: \(name\) => path\.join\(realWork, name\),/g)).toHaveLength(1);
  });

  it('the notebook: opened by Quick Open, proven by the key VS Code binds under notebookEditorFocused, the key pressed in its list of cells — command mode, said by the page and by Escape —, and left as it was (INFRA-26, INFRA-68b)', async () => {
    const notebook = probe.CONTEXTS[4];
    expect(notebook.is).toBe('a notebook open in command mode, a cell focused and its editor not');
    expect(notebook.proves).toBe('a notebook editor has the focus');
    expect(notebook.focus).toBe("document.querySelector('.notebookOverlay .monaco-list')?.focus()");
    if (!notebook.at) {
      throw new Error('command mode is seen by the page: without that, the key is pressed anywhere');
    }
    // The page as the state was found [executed 2026-12-02, macOS, 1.148.0]: which elements the focus lies in, and whether a cell is focused.
    // Until INFRA-68b the page said the focus was in the notebook, which holds in edit mode too — a cell's editor focused.
    const pageOf = (focusIn: string[], cellFocused: boolean) => ({
      activeElement: { closest: (selector: string) => (focusIn.includes(selector) ? {} : null) },
      querySelector: (selector: string) => (selector === '.notebookOverlay .monaco-list-row.focused' && cellFocused ? {} : null),
    });
    const at = (focusIn: string[], cellFocused: boolean) => new Function('document', `return (${notebook.at});`)(pageOf(focusIn, cellFocused));
    // Command mode: the list of cells has the focus, a cell is focused and no editor has it.
    expect(at(['.notebookOverlay .monaco-list'], true)).toBe(true);
    // Edit mode: a cell's editor has the focus — inside the list, and in the notebook.
    expect(at(['.notebookOverlay .monaco-list', '.notebookOverlay .monaco-editor'], true)).toBe(false);
    // No cell focused; the focus in another list.
    expect(at(['.notebookOverlay .monaco-list'], false)).toBe(false);
    expect(at(['.explorer-folders-view .monaco-list'], true)).toBe(false);
    // [executed 2026-12-01, macOS, 1.148.0 and 1.74.0] ctrl+alt+j with the list of cells focused; Win+Alt+J elsewhere, read from the defaults.
    expect(probe.notebookKey('darwin')).toEqual(['ctrl', 'alt', 'j']);
    expect(probe.notebookKey('linux')).toEqual(['alt', 'cmd', 'j']);
    expect(probe.notebookKey('win32')).toEqual(['alt', 'cmd', 'j']);
    const joined = { command: 'notebook.cell.joinBelow', when: 'notebookEditorFocused' };
    expect(probe.joinedBelow(joined)).toBe(true);
    for (const key of [{ command: 'notebook.cell.joinBelow', when: '!notebookEditorFocused' }, { command: 'editor.action.joinLines', when: 'editorTextFocus' }, { command: null, when: null }, undefined]) {
      expect(probe.joinedBelow(key)).toBe(false);
    }
    // A stand-in for the probe's app: what the page answers, what the key resolves to; what is pressed and typed is recorded.
    const app = (page: { open?: boolean; listed?: boolean; focused?: boolean }, key: object = joined) => {
      const done: string[] = [];
      return {
        done,
        press: async (parts: string[]) => { done.push(parts.join('+')); },
        text: async (text: string) => { done.push(`text ${text}`); },
        pathOf: (name: string) => `/w/${name}`, // the absolute path quickOpenText types (INFRA-223)
        inPage: async (expression: string) => (expression === probe.PAGE_HELD ? HELD
          : expression.includes('quick-input-widget .monaco-list-row.focused') ? page.listed ?? true
          : expression.includes('.notebookOverlay') ? page.focused ?? true
            : page.open ?? true),
        resolve: async (parts: string[], options: { focus?: string; stay?: boolean }) => {
          done.push(`resolve ${parts.join('+')} ${options.stay ? 'stay' : ''} ${options.focus === notebook.focus ? 'in the list' : 'elsewhere'}`);
          return { label: parts.join('+'), chord: false, ...key };
        },
      };
    };
    const quickOpen = process.platform === 'darwin' ? 'cmd+p' : 'ctrl+p';
    const keyOf = probe.notebookKey(process.platform).join('+');
    const ok = app({});
    expect(await notebook.reach(ok)).toEqual({ proof: `${keyOf} ran notebook.cell.joinBelow, when: notebookEditorFocused`, tried: ['notebook.cell.joinBelow'] });
    expect(ok.done).toEqual([quickOpen, 'text /w/probe.ipynb', 'enter', `resolve ${keyOf} stay in the list`]);
    // Each step that does not come is said, and no key is pressed after it.
    const unlisted = app({ listed: false });
    expect(await notebook.reach(unlisted, 50)).toEqual({ proof: null, tried: [`Quick Open did not list probe.ipynb first — ${HELD_SAID}`] });
    expect(unlisted.done).toEqual([quickOpen, 'text /w/probe.ipynb', 'escape']);
    expect(await notebook.reach(app({ open: false }), 50)).toEqual({ proof: null, tried: ['Quick Open did not open'] });
    // A text editor of the notebook's JSON: the key is VS Code's join of lines, or nothing — no proof.
    expect(await notebook.reach(app({}, { command: null, when: null }))).toEqual({ proof: null, tried: ['nothing'] });
    // The state is there only with the proof, Escape clearing the list — both versions' clauses —, and the page saying command mode.
    const cleared = 'listFocus && listHasSelectionOrFocus && !inputFocus';
    const proven = { leftBy: { command: 'list.clear', when: cleared }, at: true, reached: { proof: 'p', tried: [] } };
    expect(probe.seenIn(notebook, proven)).toEqual({
      there: true,
      said: `; a notebook editor has the focus (p); Escape then left through "list.clear, when: ${cleared}"; the list of the notebook's cells has the focus, a cell is focused and no editor in the notebook has the focus`,
    });
    expect(probe.seenIn(notebook, { ...proven, leftBy: { command: 'list.clear', when: `${cleared} && !treestickyScrollFocused` } }).there).toBe(true);
    expect(probe.seenIn(notebook, { ...proven, at: false }).there).toBe(false);
    expect(probe.seenIn(notebook, { ...proven, reached: { proof: null, tried: ['nothing'] } }).there).toBe(false);
    // [executed 2026-12-02, macOS, 1.148.0] Escape with a cell's editor focused ran edit mode's command: not command mode. Nor is Escape
    // bound to nothing, nor logged.
    expect(probe.seenIn(notebook, { ...proven, leftBy: { command: 'notebook.cell.quitEdit', when: 'inputFocus && notebookEditorFocused' } }).there).toBe(false);
    expect(probe.seenIn(notebook, { ...proven, leftBy: { command: null, when: null } }).there).toBe(false);
    expect(probe.seenIn(notebook, { ...proven, leftBy: null }).there).toBe(false);
    // Left as it was — the key joined its cells —: reverted and closed in one command, which the palette lists first for its title.
    const titles: string[] = [];
    const window = (active: string) => ({ runCommand: async (title: string) => { titles.push(title); }, inPage: async (expression: string) => expression.includes(JSON.stringify(active)) });
    await notebook.undo?.(window('probe.ipynb'));
    // A reach that did not open it left another file active: nothing is reverted.
    await notebook.undo?.(window('probe.txt'));
    expect(titles).toEqual(['View: Revert and Close Editor']);
  });

  it('the notebook\'s reach where Quick Open has not opened within the wait: an Escape follows the key and the page is read closed after it — a Quick Open the page had not shown is taken down, not left up for the next attempt —, nothing is typed and the failure is as before (INFRA-143)', async () => {
    const notebook = probe.CONTEXTS[4];
    const quickOpen = process.platform === 'darwin' ? 'cmd+p' : 'ctrl+p';
    const keyOf = probe.notebookKey(process.platform).join('+');
    // A stand-in for the probe's app with a page of its own. On that page Quick Open is up from the key that opens it — which, with one up,
    // takes it down —, an Escape takes it down, and what the page says of it is the row's: read as open and as closed. What is pressed,
    // typed and read is recorded.
    const standIn = (says: { open?: (up: boolean) => boolean; closed?: (up: boolean) => boolean } = {}) => {
      const done: string[] = [];
      const page = { up: false };
      const read = (what: 'open' | 'closed') => {
        done.push(`read ${what}`);
        return (says[what] ?? ((up: boolean) => (what === 'open') === up))(page.up);
      };
      return {
        done,
        page,
        press: async (parts: string[]) => {
          const key = parts.join('+');
          done.push(key);
          if (key === quickOpen) {
            page.up = !page.up;
          }
          if (key === 'escape') {
            page.up = false;
          }
        },
        text: async (typed: string) => { done.push(`text ${typed}`); },
        pathOf: (name: string) => `/w/${name}`, // the absolute path quickOpenText types (INFRA-223)
        inPage: async (expression: string) => (expression.startsWith('!(') ? read('closed')
          : expression.includes('quick-input-widget .monaco-list-row.focused') ? true
            : expression.includes('.notebookOverlay') ? true
              : read('open')),
        resolve: async (parts: string[]) => ({ label: parts.join('+'), chord: false, command: 'notebook.cell.joinBelow', when: 'notebookEditorFocused' }),
      };
    };
    // The page of the stand-in: the key opens Quick Open, and pressed again with one up takes it down — the toggle INFRA-143's Why named.
    // VS Code's key leaves the picker up and moves it on, where the reach went on and passed (GOTCHAS.md): either way the next attempt
    // meets a leftover. An Escape takes it down.
    const toggle = standIn();
    await toggle.press(quickOpen.split('+'));
    expect(toggle.page.up).toBe(true);
    await toggle.press(quickOpen.split('+'));
    expect(toggle.page.up).toBe(false);
    await toggle.press(quickOpen.split('+'));
    await toggle.press(['escape']);
    expect(toggle.page.up).toBe(false);
    // Quick Open shown as it opens: typed into, as the reach of the row above goes on — no Escape.
    const shown = standIn();
    expect(await notebook.reach(shown, 50)).toEqual({ proof: `${keyOf} ran notebook.cell.joinBelow, when: notebookEditorFocused`, tried: ['notebook.cell.joinBelow'] });
    expect(shown.done.slice(0, 3)).toEqual([quickOpen, 'read open', 'text /w/probe.ipynb']);
    expect(shown.done).not.toContain('escape');
    // Quick Open up from the key and not shown within the wait — nor after it, by a page that does not render it —: the wait runs out, an
    // Escape follows, which takes it down though the page never said it was up, and the page is read closed after it: once, where it says
    // so at once. Nothing is typed and no other key is pressed, and the failure is as before.
    const unshown = standIn({ open: () => false });
    expect(await notebook.reach(unshown, 300)).toEqual({ proof: null, tried: ['Quick Open did not open'] });
    expect(unshown.done.filter((step) => !step.startsWith('read '))).toEqual([quickOpen, 'escape']);
    expect(unshown.done.slice(-2)).toEqual(['escape', 'read closed']);
    expect(unshown.done.filter((step) => step === 'read open').length).toBeGreaterThan(1);
    // The page as the reach left it: Quick Open down, so that the key of a next attempt opens it and does not meet one left up.
    expect(unshown.page.up).toBe(false);
    await unshown.press(quickOpen.split('+'));
    expect(unshown.page.up).toBe(true);
    // The page says it is closed only at its third read: the reach reads on until it does, and gives the state up after.
    let closedReads = 0;
    const settling = standIn({ open: () => false, closed: (up) => { closedReads += 1; return !up && closedReads >= 3; } });
    expect(await notebook.reach(settling, 600)).toEqual({ proof: null, tried: ['Quick Open did not open'] });
    expect(closedReads).toBe(3);
    expect(settling.done.slice(-1)).toEqual(['read closed']);
    // A page that never says Quick Open is closed: the wait runs out, and the reach gives the state up — one Escape pressed, nothing typed,
    // the failure as before, nothing more pressed. Both waits are the `wait` given, on a clock of the spec's own: the reach has not settled
    // while the clock is a millisecond short of twice 300, and has as it passes it.
    vi.useFakeTimers();
    try {
      const unsaid = standIn({ open: () => false, closed: () => false });
      let settled = false;
      const outcome = notebook.reach(unsaid, 300).then((reached) => { settled = true; return reached; });
      await vi.advanceTimersByTimeAsync(599);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await vi.advanceTimersByTimeAsync(0);
      expect(settled).toBe(true);
      expect(await outcome).toEqual({ proof: null, tried: ['Quick Open did not open'] });
      expect(unsaid.done.filter((step) => !step.startsWith('read '))).toEqual([quickOpen, 'escape']);
      expect(unsaid.done.filter((step) => step === 'read closed').length).toBeGreaterThan(1);
      expect(unsaid.done.slice(-1)).toEqual(['read closed']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('the notebook in edit mode: opened as command mode is and entered by Enter — a key of VS Code\'s own, which the log says ran notebook.cell.edit —, the key pressed in the editor of a cell, said by the page and by Escape running notebook.cell.quitEdit under notebookEditorFocused, and left as it was (INFRA-126)', async () => {
    const notebook = probe.CONTEXTS[4];
    const edit = probe.CONTEXTS[5];
    expect(edit.is).toBe('a notebook open in edit mode, the editor of a cell focused');
    expect(edit.proves).toBe('the editor of a cell has the focus');
    // An editor has the focus there: every chord applies, as in a plain editor, and no first key is left out (applyingIn).
    expect(edit.noEditor).toBeUndefined();
    if (!edit.at) {
      throw new Error('edit mode is seen by the page: without that, the key is pressed anywhere');
    }
    // The reach leaves the focus in the editor of a cell, so `focus` gives it to nothing: it reads where the focus is, by the expression
    // the page answers right after the key. [executed 2026-12-03, macOS, 1.74.0 and 1.149.0] After Enter the focus is on a native edit
    // context in 1.149.0 and on a hidden textarea in 1.74.0, each inside the code editor of the cell.
    expect(edit.focus).toBe(edit.at);
    const cellEditor = '.notebookOverlay .cell-editor-container .monaco-editor';
    const at = (focusIn: string[]) => new Function('document', `return (${edit.at});`)({ activeElement: { closest: (selector: string) => (focusIn.includes(selector) ? {} : null) } });
    expect(at([cellEditor])).toBe(true);
    // Command mode: the list of the cells has the focus. Another code editor of the workbench: the probe's own file. Nothing has it.
    expect(at(['.notebookOverlay .monaco-list'])).toBe(false);
    expect(at(['.editor-group-container.active .editor-instance .monaco-editor'])).toBe(false);
    expect(at([])).toBe(false);
    // The reach, in its order: opened and proven as command mode is, then Enter pressed in the list of cells, which stays — it starts
    // no chord to complete. A stand-in for the probe's app: what the page answers, what each key resolves to; what is pressed, typed
    // and resolved is recorded.
    const joined = { command: 'notebook.cell.joinBelow', when: 'notebookEditorFocused' };
    // [executed 2026-12-03, macOS] Enter in command mode: 1.74.0's clause names notebookEditable, 1.149.0's two keys more.
    const editing = { command: 'notebook.cell.edit', when: 'notebookCellListFocused && !inputFocus' };
    const app = (page: { open?: boolean; listed?: boolean }, { join = joined, enter = editing }: { join?: object; enter?: object } = {}) => {
      const done: string[] = [];
      return {
        done,
        press: async (parts: string[]) => { done.push(parts.join('+')); },
        text: async (text: string) => { done.push(`text ${text}`); },
        pathOf: (name: string) => `/w/${name}`, // the absolute path quickOpenText types (INFRA-223)
        inPage: async (expression: string) => (expression === probe.PAGE_HELD ? HELD
          : expression.includes('quick-input-widget .monaco-list-row.focused') ? page.listed ?? true
          : expression.includes('.notebookOverlay') ? true
            : page.open ?? true),
        resolve: async (parts: string[], options: { focus?: string; stay?: boolean }) => {
          done.push(`resolve ${parts.join('+')} ${options.stay ? 'stay' : 'kept'} ${options.focus === notebook.focus ? 'in the list' : 'elsewhere'}`);
          return { label: parts.join('+'), chord: false, ...(parts[0] === 'enter' ? enter : join) };
        },
      };
    };
    const quickOpen = process.platform === 'darwin' ? 'cmd+p' : 'ctrl+p';
    const keyOf = probe.notebookKey(process.platform).join('+');
    const ok = app({});
    expect(await edit.reach(ok)).toEqual({ proof: 'enter ran notebook.cell.edit, when: notebookCellListFocused && !inputFocus', tried: ['notebook.cell.joinBelow', 'notebook.cell.edit'] });
    expect(ok.done).toEqual([quickOpen, 'text /w/probe.ipynb', 'enter', `resolve ${keyOf} stay in the list`, 'resolve enter stay in the list']);
    // The notebook not opened, or not listed first by Quick Open: said as the reach of command mode says it, and Enter is not pressed.
    const unopened = app({ open: false });
    expect(await edit.reach(unopened, 50)).toEqual({ proof: null, tried: ['Quick Open did not open'] });
    expect(unopened.done).not.toContain('resolve enter');
    expect(await edit.reach(app({ listed: false }), 50)).toEqual({ proof: null, tried: [`Quick Open did not list probe.ipynb first — ${HELD_SAID}`] });
    // The key that proves command mode proved nothing: no proof, and Enter is not pressed on a state that may be no notebook.
    const unproven = app({}, { join: { command: null, when: null } });
    expect(await edit.reach(unproven)).toEqual({ proof: null, tried: ['nothing'] });
    expect(unproven.done).not.toContain('resolve enter');
    // Enter ran something else — in a text editor of the notebook's JSON it breaks a line —, or was bound to nothing: no proof of
    // edit mode, and what it ran is said.
    const line = { command: 'editor.action.insertLineAfter', when: 'editorTextFocus && !suggestWidgetVisible' };
    expect(await edit.reach(app({}, { enter: line }))).toEqual({ proof: null, tried: ['notebook.cell.joinBelow', 'editor.action.insertLineAfter'] });
    // Another command of the notebook's — Enter in the list running the cell, or inserting one —: no proof either.
    expect(await edit.reach(app({}, { enter: { command: 'notebook.cell.execute', when: 'notebookCellListFocused' } }))).toEqual({ proof: null, tried: ['notebook.cell.joinBelow', 'notebook.cell.execute'] });
    expect(await edit.reach(app({}, { enter: { command: null, when: null } }))).toEqual({ proof: null, tried: ['notebook.cell.joinBelow', 'nothing'] });
    // The state is there only with the proof, with Escape running notebook.cell.quitEdit — 1.74.0's clause, and 1.149.0's, which
    // adds !inlineChatFocused — and with the page saying the editor of a cell has the focus.
    const quit = 'inputFocus && notebookEditorFocused && !editorHasMultipleSelections && !editorHasSelection && !editorHoverVisible';
    const proven = (leftBy: { command: string | null; when: string | null }, at = true) => ({ leftBy, at, reached: { proof: 'p', tried: [] } });
    expect(probe.seenIn(edit, proven({ command: 'notebook.cell.quitEdit', when: quit }))).toEqual({
      there: true,
      said: `; the editor of a cell has the focus (p); Escape then left through "notebook.cell.quitEdit, when: ${quit}"; the editor of a cell of the notebook has the focus`,
    });
    expect(probe.seenIn(edit, proven({ command: 'notebook.cell.quitEdit', when: `${quit} && !inlineChatFocused` })).there).toBe(true);
    // Command mode's Escape, clearing the list; Escape bound to nothing, or logged not at all; the page seeing another focus.
    expect(probe.seenIn(edit, proven({ command: 'list.clear', when: 'listFocus && listHasSelectionOrFocus && !inputFocus' }))).toEqual({
      there: false,
      said: ' — the probe did not get there: Escape runs list.clear',
    });
    // The key is right and the command is not: the state names both, for notebookEditorFocused alone is every binding of a focused notebook.
    expect(probe.seenIn(edit, proven({ command: 'notebook.cell.hideOutput', when: 'notebookEditorFocused' }))).toEqual({
      there: false,
      said: ' — the probe did not get there: Escape runs notebook.cell.hideOutput',
    });
    expect(probe.seenIn(edit, proven({ command: 'notebook.cell.quitEdit', when: 'inputFocus && !notebookEditorFocused' })).there).toBe(false);
    expect(probe.seenIn(edit, proven({ command: null, when: null })).there).toBe(false);
    expect(probe.seenIn(edit, proven({ command: 'notebook.cell.quitEdit', when: quit }, false))).toEqual({ there: false, said: ' — the probe did not get there' });
    expect(probe.seenIn(edit, { ...proven({ command: 'notebook.cell.quitEdit', when: quit }), leftBy: null })).toEqual({ there: false, said: ' — the probe did not get there: VS Code logged no resolution of Escape within 2 s' });
    expect(probe.seenIn(edit, { ...proven({ command: 'notebook.cell.quitEdit', when: quit }), reached: { proof: null, tried: ['notebook.cell.joinBelow', 'nothing'] } })).toEqual({
      there: false,
      said: " — the probe did not get there: VS Code's log never said that the editor of a cell has the focus (it ran notebook.cell.joinBelow, nothing)",
    });
    // With the extension: the chord seen by the log and the status bar, the proof, and the Escape after the one that ended the chord.
    const key = { label: 'alt+cmd+j', chord: true, command: null, chordMessage: true };
    expect(probe.startedIn(edit, { ...key, ...proven({ command: 'notebook.cell.quitEdit', when: quit }) })).toEqual({
      ok: true,
      detail: `alt+cmd+j waits for the rest of the chord, and the status bar says so; the editor of a cell has the focus (p); Escape then left through "notebook.cell.quitEdit, when: ${quit}"; the editor of a cell of the notebook has the focus`,
    });
    expect(probe.startedIn(edit, { ...key, ...proven({ command: 'list.clear', when: 'listFocus' }) }).ok).toBe(false);
    expect(probe.startedIn(edit, { ...key, ...proven({ command: 'notebook.cell.quitEdit', when: quit }), at: false }).ok).toBe(false);
    // Left as command mode leaves the notebook: reverted and closed by one command, only with the notebook the active tab.
    expect(edit.undo).toBe(notebook.undo);
  });

  it('a key from the desktop: found among the lines a check reads, and a check that failed with one is DISTURBED, not FAIL — the run asks to be repeated (INFRA-30)', () => {
    const line = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const altCmdJ = line('/ Received  keydown event - modifiers: [alt,meta], code: KeyJ, keyCode: 74, key: j');
    const escape = line('/ Received  keydown event - modifiers: [], code: Escape, keyCode: 27, key: Escape');
    const right = line('/ Received  keydown event - modifiers: [], code: ArrowRight, keyCode: 39, key: ArrowRight');
    const typedJ = line('/ Received  keydown event - modifiers: [], code: KeyJ, keyCode: 74, key: j');
    const soft = line('/ Soft dispatching keyboard event');
    const pressed = [['alt', 'cmd', 'j'], ['escape']];
    // The probe's own keys, and a first pass, are not stray.
    expect(probe.strayKeys([altCmdJ, soft, escape, escape], pressed)).toEqual([]);
    // [executed 2026-11-30, macOS, 1.148.0, INFRA-4's throwaway] an ArrowRight between the keys of a chord ended it; a j typed without
    // its modifiers is not the probe's alt+cmd+j either.
    expect(probe.strayKeys([altCmdJ, soft, right, escape], pressed)).toEqual(['modifiers: [], code: ArrowRight']);
    expect(probe.strayKeys([altCmdJ, typedJ], pressed)).toEqual(['modifiers: [], code: KeyJ']);

    expect(probe.verdict(true, [{ stray: ['modifiers: [], code: ArrowRight'] }])).toEqual({ status: 'PASS', stray: [] });
    expect(probe.verdict(false, [{ stray: [] }, undefined])).toEqual({ status: 'FAIL', stray: [] });
    expect(probe.verdict(false)).toEqual({ status: 'FAIL', stray: [] });
    expect(probe.verdict(false, [{ stray: [] }, { stray: ['modifiers: [], code: ArrowRight'] }])).toEqual({ status: 'DISTURBED', stray: ['modifiers: [], code: ArrowRight'] });

    expect(probe.summary(0, 0, 2)).toBe('all checks passed; 2 chord(s) not pressed to the end');
    expect(probe.summary(1, 0, 0)).toBe('1 check(s) failed');
    expect(probe.summary(0, 2, 2)).toBe('2 check(s) disturbed by a key from the desktop: run the probe again; 2 chord(s) not pressed to the end');
    expect(probe.summary(1, 2, 0)).toBe('1 check(s) failed; 2 check(s) disturbed by a key from the desktop: run the probe again');
  });

  it('a key from the desktop in a terminal: read from a soft dispatch no dispatch follows — Linux logs a key there so alone —, once, and in chord mode by its last key (INFRA-132)', () => {
    const line = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const soft = line('/ Soft dispatching keyboard event');
    const softly = (key: string) => [soft, line(`| Resolving ${key}`), line('\\ No keybinding entries.')];
    const received = (modifiers: string, code: string) => line(`/ Received  keydown event - modifiers: [${modifiers}], code: ${code}, keyCode: 39, key: ${code}`);
    const pressed = [['ctrl', 'alt', 'j'], ['escape']];
    // As CI run 46779746558 logged a key and Escape in a terminal on Linux [read 2026-12-02, ubuntu-latest, 1.148.0]: soft dispatches
    // alone. An ArrowRight from the desktop between them is logged the same way, and is no key of the probe's.
    const linux = [...softly('ctrl+alt+[KeyJ]'), ...softly('[ArrowRight]'), ...softly('[Escape]')];
    expect(probe.strayKeys(linux, pressed, { soft: true })).toEqual(['soft dispatch of [ArrowRight]']);
    // The probe's own keys are not stray, nor anything outside a terminal, where a key the probe did not press is read from its
    // "Received keydown" line alone, as before.
    expect(probe.strayKeys([...softly('ctrl+alt+[KeyJ]'), ...softly('[Escape]')], pressed, { soft: true })).toEqual([]);
    expect(probe.strayKeys(linux, pressed)).toEqual([]);
    // Where a dispatch follows the soft one — macOS and Windows, INFRA-130 —, the key is read from its "Received keydown" line, once.
    const mac = [...softly('[ArrowRight]'), received('', 'ArrowRight'), line('| Resolving [ArrowRight]'), line('\\ No keybinding entries.')];
    expect(probe.strayKeys(mac, pressed, { soft: true })).toEqual(['modifiers: [], code: ArrowRight']);
    // In chord mode VS Code prints the keys of the chord so far before the key ("| Resolving ${[...chords, key]}" [read 2026-12-02,
    // workbench.desktop.main.js of 1.148.0]): the key is the last of them.
    expect(probe.strayKeys(softly('alt+meta+[KeyJ],[ArrowRight]'), [['alt', 'cmd', 'j'], ['escape']], { soft: true })).toEqual(['soft dispatch of [ArrowRight]']);
    expect(probe.strayKeys(softly('alt+meta+[KeyJ],meta+[KeyL]'), [['cmd', 'l'], ['escape']], { soft: true })).toEqual([]);
    expect(probe.dispatchedKey(['cmd', 'l']).test(line('| Resolving alt+meta+[KeyJ],meta+[KeyL]'))).toBe(true);
    expect(probe.dispatchedKey(['alt', 'cmd', 'j']).test(line('| Resolving alt+meta+[KeyJ],meta+[KeyL]'))).toBe(false);
    // 1.74.0 prints the key first and the chord after it ("| Resolving ${key} chorded from ${chord}" [read 2026-12-02, its
    // workbench.desktop.main.js]): the key is the first.
    expect(probe.strayKeys(softly('[ArrowRight] chorded from alt+meta+[KeyJ]'), [['alt', 'cmd', 'j'], ['escape']], { soft: true })).toEqual(['soft dispatch of [ArrowRight]']);
    expect(probe.strayKeys(softly('meta+[KeyL] chorded from alt+meta+[KeyJ]'), [['cmd', 'l'], ['escape']], { soft: true })).toEqual([]);
    expect(probe.dispatchedKey(['alt', 'cmd', 'j']).test(line('| Resolving meta+[KeyL] chorded from alt+meta+[KeyJ]'))).toBe(false);
    // A key named by its key code — as Windows' keyboard mapper names keys, not measured in a soft dispatch alone — is not read: what
    // the probe pressed could not be told from it.
    expect(probe.strayKeys(softly('ArrowRight'), pressed, { soft: true })).toEqual([]);
    // `resolve` reads the soft dispatches for keys pressed in a terminal, and nowhere else: read from the probe's text.
    expect(readFileSync(script, 'utf8').match(/strayKeys\([^;]*\{ soft: terminal \}\)/g)).toHaveLength(1);
  });

  it('startedIn: with the extension a first key pressed in a state of CONTEXTS passes only when the log and the status bar saw the chord and the probe got to the state (INFRA-27)', () => {
    const [, find, , python] = probe.CONTEXTS;
    // [executed 2026-12-01, macOS, 1.74.0 and 1.148.0] alt+cmd+j with the find input focused: a chord; the Escape that ended it was bound to
    // nothing, the one after it closed the widget.
    const key = { label: 'alt+cmd+j', chord: true, command: null, chordMessage: true, at: true };
    const closed = { command: 'closeFindWidget', when: 'editorFocus && findWidgetVisible' };
    expect(probe.startedIn(find, { ...key, leftBy: closed })).toEqual({
      ok: true,
      detail: 'alt+cmd+j waits for the rest of the chord, and the status bar says so; Escape then left through "closeFindWidget, when: editorFocus && findWidgetVisible"; the find input has the focus',
    });
    // No chord in the log, or none in the status bar: no pass, and the detail says which.
    expect(probe.startedIn(find, { ...key, chord: false, leftBy: closed }).ok).toBe(false);
    expect(probe.startedIn(find, { ...key, chordMessage: false, leftBy: closed })).toEqual({
      ok: false,
      detail: 'alt+cmd+j waits for the rest of the chord, but the status bar does not show it: a keystroke from the desktop may have ended the chord, or the page may not have been drawn yet — the probe cannot tell which, nor that either did; Escape then left through "closeFindWidget, when: editorFocus && findWidgetVisible"; the find input has the focus',
    });
    // The Escape read for the state was the one that ended the chord — bound to nothing —: the state is not seen, no pass.
    expect(probe.startedIn(find, { ...key, leftBy: { command: null, when: null } })).toEqual({
      ok: false,
      detail: 'alt+cmd+j waits for the rest of the chord, and the status bar says so — the probe did not get there: Escape is bound to nothing',
    });
    // A file is seen by the page alone.
    expect(probe.startedIn(python, { ...key, leftBy: null }).ok).toBe(true);
    expect(probe.startedIn(python, { ...key, leftBy: null, at: false }).ok).toBe(false);
  });

  it('reachAndPress: each distinct first key is pressed in a state reached for it alone and, where the state has an undo, undone after it — reached once for every key, it is not there for the second (INFRA-110)', async () => {
    const [suggest, , , python] = probe.CONTEXTS;
    const keys = [['alt', 'cmd', 'j'], ['alt', 'cmd', 'u']];
    // [executed 2026-12-01, macOS, a manifest with a chord on alt+cmd+u] With one reach for every key and one undo for the state,
    // "View: Open Next Editor" went back from probe.py to probe.txt on the second reach — the key was pressed in the probe's own file
    // [1.148.0 in both passes; 1.74.0 without the extension, INFRA-24] —, and the undo left probe.py the active tab for the states
    // after [1.148.0 with the extension: INFRA-27's error]. A file is left by a command: reach, key, undo, for each.
    const calls: string[] = [];
    const app = { runCommand: vi.fn(async (title: string) => { calls.push(title); }) };
    const press = async (key: string[]) => {
      const label = key.join('+');
      calls.push(`key ${label}`);
      return { label };
    };
    const firsts = await probe.reachAndPress(app, python, keys, press);
    expect(calls).toEqual([
      'View: Open Next Editor', 'key alt+cmd+j', 'View: Open Previous Editor',
      'View: Open Next Editor', 'key alt+cmd+u', 'View: Open Previous Editor',
    ]);
    // `activated`: what VS Code's log of the extension host says of each attempt before the last (INFRA-142) — nothing for a key pressed at the first.
    expect([...firsts]).toEqual([['alt+cmd+j', { label: 'alt+cmd+j', attempts: 1, missed: [], activated: [] }], ['alt+cmd+u', { label: 'alt+cmd+u', attempts: 1, missed: [], activated: [] }]]);
    // A state the key's own Escape leaves is reached again for the next key, and nothing is undone: reached once for both, the second was
    // pressed in an editor whose widget the first key's Escape had closed.
    calls.length = 0;
    const editor = {
      focus: vi.fn(async () => { calls.push('focus'); }),
      text: vi.fn(async (text: string) => { calls.push(`text ${text}`); }),
      // The state proves itself since INFRA-28: ctrl+space is resolved until the log names a focused suggestion — here at once.
      resolve: vi.fn(async (key: string[]) => {
        calls.push(`resolve ${key.join('+')}`);
        return { command: 'toggleSuggestionDetails', when: 'suggestWidgetVisible && suggestWidgetHasFocusedSuggestion' };
      }),
    };
    const suggested = await probe.reachAndPress(editor, suggest, keys, press);
    expect(calls).toEqual([
      'focus', 'text  probesnip', 'resolve ctrl+space', 'key alt+cmd+j',
      'focus', 'text  probesnip', 'resolve ctrl+space', 'key alt+cmd+u',
    ]);
    // What each reach proved goes with its key's report, for `seenIn` (INFRA-28 met INFRA-110 at the merge).
    expect([...suggested.values()].map((first) => (first as { reached?: { proof: string | null } }).reached?.proof)).toEqual([
      'ctrl+space ran toggleSuggestionDetails, when: suggestWidgetVisible && suggestWidgetHasFocusedSuggestion',
      'ctrl+space ran toggleSuggestionDetails, when: suggestWidgetVisible && suggestWidgetHasFocusedSuggestion',
    ]);
    // With no key to press, the state is neither reached nor undone.
    calls.length = 0;
    expect((await probe.reachAndPress(app, python, [], press)).size).toBe(0);
    expect(calls).toEqual([]);
    // Both passes of the probe go through it, and the places of VIEWS with the extension too (INFRA-68a). Read from its text — the loops of
    // main start a VS Code —: the helper called three times, and nowhere else a state reached for a key or undone. A loop written in
    // other words than these gets past, and the probe with the manifest's one first key cannot tell: only a run with two shows it.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/await reachAndPress\(app, context, firstKeys\((?:chords|applying|outside)\),/g)).toHaveLength(3);
    expect(text.match(/context\.reach\(app\)/g)).toHaveLength(1);
    expect(text.match(/\.undo\(app\)/g)).toHaveLength(1);
  });

  it('reachAndPress: a key pressed where the probe did not get to the state is pressed again in the state reached anew, three attempts at most, and the check says at which it got there and why each attempt before did not — the last attempt is judged (INFRA-111)', async () => {
    const python = probe.CONTEXTS[3];
    const calls: string[] = [];
    const app = { runCommand: vi.fn(async (title: string) => { calls.push(title); }) };
    // The suggest list re-run under the probe [read 2026-12-02, 1.74.0's bundle: a change of the completion providers cancels or triggers
    // the active session again]: the first press finds the state gone, the second has it.
    const there = [false, true];
    const press = async (key: string[]) => { calls.push(`key ${key.join('+')}`); return { label: key.join('+'), there: there.shift() ?? true }; };
    const gone = ' — the probe did not get there: Escape is bound to nothing';
    const judged: string[] = [];
    const firsts = await probe.reachAndPress(app, python, [['alt', 'cmd', 'j']], press, (label, first) => { judged.push(`${label} at ${first.attempts}`); }, (first) => (first.there ? '' : gone));
    expect(calls).toEqual(['View: Open Next Editor', 'key alt+cmd+j', 'View: Open Previous Editor', 'View: Open Next Editor', 'key alt+cmd+j', 'View: Open Previous Editor']);
    expect(judged).toEqual(['alt+cmd+j at 2']);
    expect(firsts.get('alt+cmd+j')?.attempts).toBe(2);
    expect(firsts.get('alt+cmd+j')?.missed).toEqual([gone]);
    // That app reads no log of the extension host: one empty entry per miss, of which the detail says nothing (INFRA-142).
    expect(firsts.get('alt+cmd+j')?.activated).toEqual(['']);
    expect(probe.attemptsSaid(firsts.get('alt+cmd+j') ?? {})).toBe('; got there at attempt 2 of 3, after attempt 1 — the probe did not get there: Escape is bound to nothing (INFRA-111)');
    // Never there: three attempts, then judged on the last, which fails its check as a state not reached.
    calls.length = 0;
    expect(probe.REACH_ATTEMPTS).toBe(3);
    const never = await probe.reachAndPress(app, python, [['alt', 'cmd', 'j']], async (key: string[]) => { calls.push(`key ${key.join('+')}`); return { label: key.join('+'), there: false }; }, undefined, (first) => (first.there ? '' : gone));
    expect(calls.filter((call) => call.startsWith('key'))).toHaveLength(3);
    expect(never.get('alt+cmd+j')?.attempts).toBe(3);
    expect(never.get('alt+cmd+j')?.missed).toEqual([gone, gone]);
    // One entry per attempt that missed — the last too, where it missed as well; `missed` names the attempts before the last alone.
    expect(never.get('alt+cmd+j')?.activated).toEqual(['', '', '']);
    // Without `notThere`, one attempt, as before.
    calls.length = 0;
    await probe.reachAndPress(app, python, [['alt', 'cmd', 'j']], async (key: string[]) => { calls.push(`key ${key.join('+')}`); return { label: key.join('+') }; });
    expect(calls).toEqual(['View: Open Next Editor', 'key alt+cmd+j', 'View: Open Previous Editor']);
    // The detail names an attempt after the first, and nothing for the first.
    expect(probe.attemptsSaid({ attempts: 1 })).toBe('');
    expect(probe.attemptsSaid({})).toBe('');
    expect(probe.attemptsSaid({ attempts: 2, missed: [gone] })).toBe('; got there at attempt 2 of 3, after attempt 1 — the probe did not get there: Escape is bound to nothing (INFRA-111)');
    expect(probe.attemptsSaid({ attempts: 3, missed: ['; a', '; b'] })).toBe('; got there at attempt 3 of 3, after attempt 1; a; attempt 2; b (INFRA-111)');
    // Both passes hand the helper `notThere`, by the state the check reads — seenIn —, and the detail says the attempts: read from the text.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/\}, \(first\) => \(seenIn\(context, first\)\.there \? '' : seenIn\(context, first\)\.said\)\);/g)).toHaveLength(2);
    expect(text.match(/attemptsSaid\(first\)/g)).toHaveLength(2);
  });

  /** A moment as VS Code stamps a line of its logs — the clock's local time, to a millisecond: "2026-12-03 23:33:10.533". */
  const stamped = (at: number) => {
    const date = new Date(at);
    const two = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}.${String(date.getMilliseconds()).padStart(3, '0')}`;
  };

  /**
   * The start of a log of the extension host as 1.149.0 wrote it on 2026-12-03 [executed, macOS arm64: a throwaway in the probe printed it
   * at the instance's close; 1.74.0 stamps and words its lines the same, the eager extensions in another order]: each line as [milliseconds
   * past `ten`, the line without its stamp].
   */
  const exthostLog = () => {
    const ten = new Date(2026, 11, 3, 23, 33, 10, 0).getTime();
    const lines: [number, string][] = [
      [488, '[info] Extension host with pid 43034 started'],
      [533, "[info] ExtensionService#_doActivateExtension vscode.github-authentication, startup: false, activationEvent: 'onAuthenticationRequest:github'"],
      [549, "[info] ExtensionService#_doActivateExtension vscode.git-base, startup: false, activationEvent: '*', root cause: vscode.git"],
      [627, '[info] Eager extensions activated'],
      [18_975, "[info] ExtensionService#_doActivateExtension vscode.ipynb, startup: false, activationEvent: 'onNotebookSerializer:jupyter-notebook'"],
      [29_495, "[info] ExtensionService#_doActivateExtension vscode.typescript-language-features, startup: false, activationEvent: 'onLanguage:javascript'"],
    ];
    return {
      ten,
      text: `${lines.map(([after, line]) => `${stamped(ten + after)} ${line}`).join('\n')}\n`,
    };
  };

  it('activatedIn: the lines of the extension host\'s log that name an activation from `since` to `until`, each as the log writes it from the extension\'s id on — a line stamped before that time or after it, and any other line, is left out (INFRA-142)', () => {
    const { text, ten } = exthostLog();
    const github = "vscode.github-authentication, startup: false, activationEvent: 'onAuthenticationRequest:github'";
    const gitBase = "vscode.git-base, startup: false, activationEvent: '*', root cause: vscode.git";
    expect(probe.activatedIn(text, ten + 533, ten + 549)).toEqual([github, gitBase]);
    // A window further in the run: the two that activated later, and neither of the eager ones before it.
    expect(probe.activatedIn(text, ten + 1000, ten + 30_000)).toEqual([
      "vscode.ipynb, startup: false, activationEvent: 'onNotebookSerializer:jupyter-notebook'",
      "vscode.typescript-language-features, startup: false, activationEvent: 'onLanguage:javascript'",
    ]);
    expect(probe.activatedIn(text, ten + 30_000, ten + 60_000)).toEqual([]);
    expect(probe.activatedIn('', 0, Date.now())).toEqual([]);
    // A line ended by a carriage return too, where a log is so written — neither version was read writing one.
    expect(probe.activatedIn(text.replace(/\n/g, '\r\n'), ten + 533, ten + 549)).toEqual([github, gitBase]);
  });

  it('extensionHostLog: the file named exthost.log under the profile\'s logs folder — logs/<session>/window1/exthost/exthost.log on 1.149.0 and on 1.74.0 —, the newest session\'s where there are two; none where the profile holds none', async () => {
    await withTempDir((profile) => {
      expect(probe.extensionHostLog(profile)).toBeUndefined();
      const older = join(profile, 'logs', '20261203T233309', 'window1', 'exthost', 'exthost.log');
      mkdirSync(dirname(older), { recursive: true });
      writeFileSync(older, '');
      utimesSync(older, new Date('2026-12-03T16:33:45Z'), new Date('2026-12-03T16:33:45Z'));
      expect(probe.extensionHostLog(profile)).toBe(older);
      // A window that started again writes a session of its own: the newest is the one to read.
      const newer = join(profile, 'logs', '20261203T233346', 'window1', 'exthost', 'exthost.log');
      mkdirSync(dirname(newer), { recursive: true });
      writeFileSync(newer, '');
      utimesSync(newer, new Date('2026-12-03T16:34:37Z'), new Date('2026-12-03T16:34:37Z'));
      expect(probe.extensionHostLog(profile)).toBe(newer);
      // The logs the extensions keep in folders of their own under the extension host's are not it.
      const own = join(profile, 'logs', '20261203T233346', 'window1', 'exthost', 'vscode.git', 'Git.log');
      mkdirSync(dirname(own), { recursive: true });
      writeFileSync(own, '');
      rmSync(newer);
      expect(probe.extensionHostLog(profile)).toBe(older);
    });
  });

  it('activationsSince: in words for a check\'s detail — what the log names from `since` to `until`, that it names nothing, and where the profile holds no log that it is not read; never an error (INFRA-142)', async () => {
    await withTempDir((profile) => {
      expect(probe.activationsSince(profile, 0)).toBe(`VS Code's log of the extension host is not under ${join(profile, 'logs')}: what activated in that attempt is not read`);
      const { text, ten } = exthostLog();
      const file = join(profile, 'logs', '20261203T233309', 'window1', 'exthost', 'exthost.log');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, text);
      expect(probe.activationsSince(profile, ten + 533, ten + 549)).toBe(
        `VS Code's log of the extension host says these activated in that attempt: vscode.github-authentication, startup: false, activationEvent: 'onAuthenticationRequest:github'; vscode.git-base, startup: false, activationEvent: '*', root cause: vscode.git`,
      );
      const none = "VS Code's log of the extension host says nothing activated in that attempt";
      expect(probe.activationsSince(profile, ten + 30_000, ten + 60_000)).toBe(none);
      // `until` is now where it is not given.
      expect(probe.activationsSince(profile, ten + 533)).toBe(
        `VS Code's log of the extension host says these activated in that attempt: vscode.github-authentication, startup: false, activationEvent: 'onAuthenticationRequest:github'; vscode.git-base, startup: false, activationEvent: '*', root cause: vscode.git; vscode.ipynb, startup: false, activationEvent: 'onNotebookSerializer:jupyter-notebook'; vscode.typescript-language-features, startup: false, activationEvent: 'onLanguage:javascript'`,
      );
    });
  });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('activationsSince: a log that cannot be read is said so, in the error\'s words, and is no error', async () => {
    await withTempDir((profile) => {
      const file = join(profile, 'logs', '20261203T233309', 'window1', 'exthost', 'exthost.log');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, '');
      chmodSync(file, 0o200); // to write, not to read
      try {
        expect(probe.activationsSince(profile, 0)).toMatch(/^VS Code's log of the extension host could not be read \(EACCES: permission denied, .+\): what activated in that attempt is not read$/);
      } finally {
        chmodSync(file, 0o600);
      }
    });
  });

  it('reachAndPress: after each attempt that did not get there, and before the state is reached anew, VS Code\'s log of the extension host is read from the moment the attempt began — what it says is kept with the miss and said in the check\'s detail; an app that reads no such log says nothing of it (INFRA-142)', async () => {
    vi.useFakeTimers();
    try {
      const calls: string[] = [];
      const reached: number[] = []; // when each attempt's reach began, on a clock the spec moves on at every step
      const state: ProbeState = {
        is: 'a state of the spec\'s own',
        reach: async () => { vi.advanceTimersByTime(10); reached.push(Date.now()); calls.push('reach'); },
        undo: async () => { calls.push('undo'); },
        focus: '.monaco-editor',
      };
      const marks: number[] = []; // the moments the reading was asked from
      const app = {
        activationsSince: vi.fn(async (since: number) => {
          marks.push(since);
          calls.push(`activations ${marks.length}`);
          vi.advanceTimersByTime(10);
          return `activated: reading ${marks.length}`;
        }),
      };
      const there = [false, false, true];
      const press = async (key: string[]) => {
        calls.push(`key ${key.join('+')}`);
        return { label: key.join('+'), there: there.shift() ?? true };
      };
      const details: string[] = [];
      const firsts = await probe.reachAndPress(app, state, [['alt', 'cmd', 'j']], press, (label, first) => { details.push(`${label}${probe.attemptsSaid(first)}`); }, (first) => (first.there ? '' : ': gone'));
      // Read once per miss, after the key and the undo, before the state is reached again; and not after the last attempt, which got there.
      expect(calls).toEqual([
        'reach', 'key alt+cmd+j', 'undo', 'activations 1',
        'reach', 'key alt+cmd+j', 'undo', 'activations 2',
        'reach', 'key alt+cmd+j', 'undo',
      ]);
      expect(firsts.get('alt+cmd+j')?.activated).toEqual(['activated: reading 1', 'activated: reading 2']);
      expect(details).toEqual([
        'alt+cmd+j; got there at attempt 3 of 3, after attempt 1: gone; attempt 2: gone (INFRA-111); attempt 1: activated: reading 1; attempt 2: activated: reading 2 (INFRA-142)',
      ]);
      // Each reading begins before the reach of its attempt, and after the attempt before: T, T+20 against reaches at T+10, T+30 and T+50.
      expect(marks).toHaveLength(2);
      expect(reached).toHaveLength(3);
      expect(marks[1] - marks[0]).toBe(20);
      expect(reached[1] - reached[0]).toBe(20);
      expect(reached[2] - reached[0]).toBe(40);
      expect(marks[0]).toBeLessThan(reached[0]);
      expect(reached[0]).toBeLessThan(marks[1]);
      expect(marks[1]).toBeLessThan(reached[1]);
      // An entry that is empty — as the INFRA-111 row's `app` keeps, reading no such log — says nothing.
      expect(probe.attemptsSaid({ attempts: 3, missed: [': gone', ': gone'], activated: ['', ''] })).toBe('; got there at attempt 3 of 3, after attempt 1: gone; attempt 2: gone (INFRA-111)');
      // Never there: read after the last attempt too, which missed as well — three entries, where `missed` names the two before the last.
      calls.length = 0;
      marks.length = 0;
      details.length = 0;
      there.push(false, false, false);
      const never = await probe.reachAndPress(app, state, [['alt', 'cmd', 'j']], press, (label, first) => { details.push(`${label}${probe.attemptsSaid(first)}`); }, (first) => (first.there ? '' : ': gone'));
      expect(calls.filter((call) => call.startsWith('activations'))).toEqual(['activations 1', 'activations 2', 'activations 3']);
      expect(never.get('alt+cmd+j')?.activated).toEqual(['activated: reading 1', 'activated: reading 2', 'activated: reading 3']);
      expect(details).toEqual([
        'alt+cmd+j; got there at attempt 3 of 3, after attempt 1: gone; attempt 2: gone (INFRA-111); attempt 1: activated: reading 1; attempt 2: activated: reading 2; attempt 3: activated: reading 3 (INFRA-142)',
      ]);
      // `launch` gives the app the reading of its instance's own profile.
      expect(readFileSync(script, 'utf8')).toContain("activationsSince: (since) => activationsSince(path.join(tmp, 'user'), since),");
    } finally {
      vi.useRealTimers();
    }
  });

  it('reachAndPress: each key is judged as soon as it was read — a press that throws on the second key has had the first judged already, and both passes judge through it (INFRA-76)', async () => {
    const python = probe.CONTEXTS[3];
    const keys = [['alt', 'cmd', 'j'], ['alt', 'cmd', 'u']];
    const calls: string[] = [];
    const app = { runCommand: vi.fn(async (title: string) => { calls.push(title); }) };
    const press = async (key: string[]) => {
      const label = key.join('+');
      if (label === 'alt+cmd+u') {
        // As `resolve` does when the log names no line of the key (unresolvedKeyError).
        throw new Error(`${label} was not resolved`);
      }
      calls.push(`key ${label}`);
      return { label };
    };
    const judge = (label: string, first: { label: string }) => { calls.push(`judged ${label} as ${first.label}`); };
    await expect(probe.reachAndPress(app, python, keys, press, judge)).rejects.toThrow('alt+cmd+u was not resolved');
    expect(calls).toEqual([
      'View: Open Next Editor', 'key alt+cmd+j', 'View: Open Previous Editor', 'judged alt+cmd+j as alt+cmd+j',
      'View: Open Next Editor',
    ]);
    // All three passes hand the helper what judges a key, and nothing reads its map afterwards to check: read from the probe's text.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/await reachAndPress\(app, context, firstKeys\((?:chords|applying|outside)\), \(key\) => app\.resolve\(key, \{ focus: context\.focus, at: context\.at \}\), \(label, first\) => \{/g)).toHaveLength(3);
    expect(text).not.toMatch(/const firsts = await reachAndPress/);
  });

  it('reachAndPress: a state that names a command in `clear` has it run after its reach and before its key, at every attempt, and a state that names none runs nothing there (INFRA-127)', async () => {
    const calls: string[] = [];
    // The stand-in yields before it records, as a round trip to the palette does: a step not awaited then lands after the key, and is red.
    const app = { runCommand: vi.fn(async (title: string) => { await Promise.resolve(); calls.push(title); }) };
    const listed: ProbeState = {
      is: 'a list with the focus',
      reach: async () => { calls.push('reach'); },
      undo: async () => { calls.push('undo'); },
      focus: '.monaco-list',
      clear: 'Notifications: Clear All Notifications',
    };
    const press = async (key: string[]) => {
      const label = key.join('+');
      calls.push(`key ${label}`);
      return { label, there: true };
    };
    // Reached, cleared, pressed, undone — for each key, in the state reached for it alone.
    await probe.reachAndPress(app, listed, [['alt', 'cmd', 'j'], ['alt', 'cmd', 'u']], press);
    expect(calls).toEqual([
      'reach', 'Notifications: Clear All Notifications', 'key alt+cmd+j', 'undo',
      'reach', 'Notifications: Clear All Notifications', 'key alt+cmd+u', 'undo',
    ]);
    // At every attempt: a toast that came up after the first clear is closed before the second key is pressed — not left to the first
    // attempt's Escape, which hides the toast and with it the state (seenIn reads the command Escape ran).
    calls.length = 0;
    const there = [false, true];
    const again = async (key: string[]) => {
      calls.push(`key ${key.join('+')}`);
      return { label: key.join('+'), there: there.shift() ?? true };
    };
    await probe.reachAndPress(app, listed, [['alt', 'cmd', 'j']], again, undefined, (first) => (first.there ? '' : 'gone'));
    expect(calls).toEqual([
      'reach', 'Notifications: Clear All Notifications', 'key alt+cmd+j', 'undo',
      'reach', 'Notifications: Clear All Notifications', 'key alt+cmd+j', 'undo',
    ]);
    // A state that names none: nothing is run between its reach and its key, as the specs above read of the Python file's state.
    calls.length = 0;
    const bare: ProbeState = { ...listed };
    delete bare.clear;
    await probe.reachAndPress(app, bare, [['alt', 'cmd', 'j']], press);
    expect(calls).toEqual(['reach', 'key alt+cmd+j', 'undo']);
  });

  it('the lists — the notebook in command mode and in edit mode, the Explorer and the Problems view — close every toast before each key, and no other state of CONTEXTS or VIEWS does: with a toast up, Escape runs notifications.hideToasts where the check reads list.clear (INFRA-127)', () => {
    // [read 2026-12-03, macOS, the palette of VS Code 1.149.0 and 1.74.0 for "Notification"] Neither lists "Hide Notification Toasts",
    // the command Escape runs while a toast is up (notifications.hideToasts): the palette's command that closes every toast is this one.
    // [executed, the same day, both versions, with and without the extension, the page read around the step in one run of each] Without the
    // extension the toast that recommends the Python extension was up after the reach of each notebook state, and with it the page held none
    // before the step; after the command it held none in either pass, and no check line that can say it said the state was got to at a
    // later attempt.
    const hiding = [...probe.CONTEXTS, ...probe.VIEWS].filter((state) => state.clear !== undefined);
    expect(hiding.map((state) => state.is)).toEqual([
      'a notebook open in command mode, a cell focused and its editor not',
      'a notebook open in edit mode, the editor of a cell focused',
      'the file tree of the Explorer focused',
      'the Problems view focused on a problem',
    ]);
    for (const state of hiding) {
      expect(state.clear).toBe('Notifications: Clear All Notifications');
    }
    // The other way: every state whose Escape is read as a list's — through listFocus, or by the cell editor's own command — is among them,
    // so a list state added without the step is red here, whatever the four names above say.
    const lists = [...probe.CONTEXTS, ...probe.VIEWS].filter((state) => state.leftThrough === 'listFocus' || state.leftTo === 'notebook.cell.quitEdit');
    expect(lists).toHaveLength(4);
    for (const state of lists) {
      expect(hiding).toContain(state);
    }
    // The terminal is no list: it names none, and its key is not pressed through reachAndPress.
    expect(probe.TERMINAL.clear).toBeUndefined();
  });

  it('without the extension: each first key, in the states of CONTEXTS and in the places of VIEWS, is judged by what the log says of it — no command and no chord — and by seenIn, the state having been seen; read in the loop\'s slice of the probe\'s text (INFRA-123)', () => {
    // Without the extension a first key passes a state when VS Code's log gives it no command and no chord (`free`) and the probe got
    // to the state (`seenIn`). A judge weakened to the log's chord alone — `check(!first.chord, …)`, the state not asked — passed this
    // file's readings and every real run that passes, as the loop of CONTEXTS with the extension did before INFRA-122 held it; the loop
    // of VIEWS has been held since INFRA-68a's commit. Each reads `check(ok, …)` in its slice, `ok` from `startedIn`. This loop is read
    // where it stands, in the instance without the extension: from its loop over CONTEXTS and VIEWS to the terminal after it.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/for \(const context of \[\.\.\.CONTEXTS, \.\.\.VIEWS\]\) \{/g)).toHaveLength(1);
    const without = text.indexOf('app = await launch(executable, version, null,');
    const states = text.indexOf('for (const context of [...CONTEXTS, ...VIEWS]) {');
    const terminal = text.indexOf('await TERMINAL.reach(app);', states);
    const withExtension = text.indexOf('app = await launch(executable, version, REPO,');
    expect(without).toBeGreaterThan(-1);
    expect(states).toBeGreaterThan(without);
    expect(terminal).toBeGreaterThan(states);
    expect(withExtension).toBeGreaterThan(terminal);
    const pass = text.slice(states, terminal);
    // The judge, whole: one check for each chord the key is the first key of, and no other check in the loop.
    expect(pass.match(/check\(/g)).toHaveLength(1);
    expect(pass).toContain('await reachAndPress(app, context, firstKeys(chords), (key) => app.resolve(key, { focus: context.focus, at: context.at }), (label, first) => {');
    expect(pass).toContain('for (const { command } of chords.filter(({ keys }) => keys[0].join(\'+\') === label)) {');
    expect(pass).toContain('const { there, said } = seenIn(context, first);');
    expect(pass).toContain('const free = first.command === null && !first.chord;');
    expect(pass).toContain('check(free && there, `${label}, the first key of ${command}, is bound to nothing in VS Code with ${context.is}`, `${label} ${outcome(first)}${said}${attemptsSaid(first)}${free ? \'\' : \': with the extension installed, that no longer works\'}`, [first]);');
  });

  it('statusBarSaid: a chord the status bar did not show is said as such, with what may have done it and neither as the cause — never "and the status bar says so" (INFRA-31)', () => {
    expect(probe.statusBarSaid({ chord: true, chordMessage: true })).toBe(', and the status bar says so');
    // [executed 2026-11-30, macOS, 1.148.0, INFRA-4's throwaway] An ArrowRight between the keys ended the chord: the log saw it start, the
    // page did not. The FAIL line then said "and the status bar says so".
    expect(probe.statusBarSaid({ chord: true, chordMessage: false })).toBe(
      ', but the status bar does not show it: a keystroke from the desktop may have ended the chord, or the page may not have been drawn yet — the probe cannot tell which, nor that either did',
    );
    // [executed 2026-12-01, macOS, 1.74.0 and 1.148.0, INFRA-24's throwaway] A first key that started nothing: "alt+cmd+u is bound to
    // nothing, and the status bar says so". Now nothing is said of a status bar that showed nothing of a chord nobody saw.
    expect(probe.statusBarSaid({ chord: false, chordMessage: false })).toBe('');
    expect(probe.statusBarSaid({ chord: false, chordMessage: true })).toBe(', although the status bar waits for the second key of a chord');
  });

  it('unresolvedKeyError: which of its two errors the probe raises for a key it read no resolution of turns on whether the log named the key — each text pinned (INFRA-31)', () => {
    const line = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const cmdD = line('/ Received  keydown event - modifiers: [meta], code: KeyD, keyCode: 68, key: d');
    const typedD = line('/ Received  keydown event - modifiers: [], code: KeyD, keyCode: 68, key: d');
    const resolving = line('| Resolving meta+[KeyD]');
    // The key is in the log, and nothing after it the probe reads as its resolution: the log's wording has changed.
    expect(probe.unresolvedKeyError('1.148.0', ['cmd', 'd'], [cmdD, resolving])).toBe(
      `VS Code 1.148.0 logged the key "cmd+d" but no resolution of it that this probe reads: its troubleshooting log has changed.\n${cmdD}\n${resolving}`,
    );
    // A key of several modifiers is named by its label as the probe prints it, and found by its line as VS Code prints it.
    const altCmdJ = line('/ Received  keydown event - modifiers: [alt,meta], code: KeyJ, keyCode: 74, key: j');
    expect(probe.unresolvedKeyError('1.148.0', ['alt', 'cmd', 'j'], [altCmdJ])).toBe(
      `VS Code 1.148.0 logged the key "alt+cmd+j" but no resolution of it that this probe reads: its troubleshooting log has changed.\n${altCmdJ}`,
    );
    // No line names it — none at all, or only another key's, a d typed without cmd among them.
    for (const since of [[], [typedD, resolving]]) {
      expect(probe.unresolvedKeyError('1.74.0', ['cmd', 'd'], since)).toBe(
        `VS Code 1.74.0 logged no line that names the key "cmd+d", although a key was logged when the instance started: it did not reach VS Code's keybinding service, or the log names keys otherwise than this probe reads.\n${since.join('\n')}`,
      );
    }
    // A soft dispatch that names the key by its scan code names it too (INFRA-130). Where the probe reads such a dispatch — a terminal,
    // `soft` —, one with no summary the probe reads is a log that has changed; anywhere else, the key was resolved in it alone.
    const softCtrlAltJ = [line('/ Soft dispatching keyboard event'), line('| Resolving ctrl+alt+[KeyJ]')];
    expect(probe.unresolvedKeyError('1.148.0', ['ctrl', 'alt', 'j'], softCtrlAltJ, { soft: true })).toBe(
      `VS Code 1.148.0 logged the key "ctrl+alt+j" but no resolution of it that this probe reads: its troubleshooting log has changed.\n${softCtrlAltJ.join('\n')}`,
    );
    const softOnly = `VS Code 1.148.0 resolved the key "ctrl+alt+j" in a soft dispatch alone — the pass that lets an editor or a terminal have a key first — and logged no dispatch of it after, which is what this probe reads outside a terminal.\n${softCtrlAltJ.join('\n')}`;
    expect(probe.unresolvedKeyError('1.148.0', ['ctrl', 'alt', 'j'], softCtrlAltJ)).toBe(softOnly);
    expect(probe.unresolvedKeyError('1.148.0', ['ctrl', 'alt', 'j'], softCtrlAltJ, { soft: false })).toBe(softOnly);
    // With a dispatch of the key logged too, it is the log that has changed, soft or not.
    const both = [...softCtrlAltJ, line('/ Received  keydown event - modifiers: [ctrl,alt], code: KeyJ, keyCode: 74, key: j')];
    expect(probe.unresolvedKeyError('1.148.0', ['ctrl', 'alt', 'j'], both)).toContain('logged the key "ctrl+alt+j" but no resolution of it');
  });

  it('a terminal on Linux: a key VS Code resolves in a soft dispatch alone, named by its scan code, is read as what that dispatch says — in a terminal; a key no line names is reported there as not dispatched, and stays the error everywhere else (INFRA-130)', () => {
    // CI run 46779746558 [read 2026-12-02, ubuntu-latest, VS Code 1.148.0, the lines `since` of the error that ended the run]: ctrl+alt+j
    // pressed in a terminal, then Escape. Each is resolved in a soft dispatch alone — the one the terminal asks of VS Code's keybinding
    // service before it hands a key to the shell —, the key named by its scan code, and no "Received keydown" line follows.
    const line = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const soft = line('/ Soft dispatching keyboard event');
    const resolvingJ = line('| Resolving ctrl+alt+[KeyJ]');
    const noEntries = line('\\ No keybinding entries.');
    const escape = [soft, line('| Resolving [Escape]'), line('\\ From 84 keybinding entries, no when clauses matched the context.')];
    const linux = [soft, resolvingJ, noEntries, soft, resolvingJ, noEntries, ...escape];
    const ctrlAltJ = ['ctrl', 'alt', 'j'];
    const nothing = { chord: false, command: null, when: null, invoked: null, soft: true };
    // In a terminal: bound to nothing there, and said to be read from the soft dispatch.
    expect(probe.resolution(linux, ctrlAltJ, { soft: true })).toEqual(nothing);
    expect(probe.outcome(nothing)).toBe("is bound to nothing, as the soft dispatch the terminal asks of VS Code's keybinding service resolved it — no dispatch of the key followed");
    // Anywhere else the soft dispatch is not read: the pass that acts is the one after "Received keydown", and without it the key
    // stays `resolve`'s error.
    expect(probe.resolution(linux, ctrlAltJ)).toBeUndefined();
    // The key's own soft dispatch alone: the summary of Escape's, after it, is not read for it while its own is not logged yet.
    expect(probe.resolution([soft, resolvingJ, ...escape], ctrlAltJ, { soft: true })).toBeUndefined();
    // Another key's soft dispatch is not the key's: a j typed without modifiers, which a when clause matched.
    const typedJ = [soft, line('| Resolving [KeyJ]'), line('\\ From 3 keybinding entries, matched workbench.action.terminal.sendSequence, when: terminalFocus, source: user.')];
    expect(probe.resolution(typedJ, ctrlAltJ, { soft: true })).toBeUndefined();
    expect(probe.resolution([...linux, ...typedJ], ctrlAltJ, { soft: true })).toEqual(nothing);
    // Nor is a line that resolves the key in the dispatch of a key received — another's, an Escape here —: only a pass that began with
    // "Soft dispatching keyboard event" is read for it. Such a line does not name the key for the error either.
    const inEscape = [line('/ Received  keydown event - modifiers: [], code: Escape, keyCode: 27, key: Escape'), resolvingJ, noEntries];
    expect(probe.resolution(inEscape, ctrlAltJ, { soft: true })).toBeUndefined();
    expect(probe.unresolvedKey('1.148.0', ctrlAltJ, inEscape, { terminal: true })).toEqual({ chord: false, command: null, when: null, invoked: null, undispatched: true });
    // A key that was dispatched after its soft dispatch — a binding VS Code keeps from the shell — is read from the dispatch, not the soft one.
    const dispatched = [
      soft, resolvingJ, line('\\ From 2 keybinding entries, matched workbench.action.terminal.focusNext, when: terminalFocus, source: built-in.'),
      line('/ Received  keydown event - modifiers: [ctrl,alt], code: KeyJ, keyCode: 74, key: j'), resolvingJ,
      line('\\ From 2 keybinding entries, matched workbench.action.terminal.focusNext, when: terminalFocus, source: built-in.'),
      line('+ Invoking command workbench.action.terminal.focusNext.'),
    ];
    const ran = probe.resolution(dispatched, ctrlAltJ, { soft: true });
    expect(ran).toEqual({ chord: false, command: 'workbench.action.terminal.focusNext', when: 'terminalFocus', invoked: 'workbench.action.terminal.focusNext' });
    expect(probe.outcome(ran!)).toBe('runs workbench.action.terminal.focusNext');

    // The scan code's form: VS Code's modifiers in its order — ctrl, shift, alt, meta (cmd) —, each with a "+", then the key's code in
    // brackets, the code the probe presses the key with. Not a prefix of a longer key, nor the key without one of its modifiers.
    const resolving = (key: string) => `%c INFO color: #33f [KeybindingService]: | Resolving ${key}`;
    expect(probe.dispatchedKey(ctrlAltJ).test(resolving('ctrl+alt+[KeyJ]'))).toBe(true);
    for (const other of ['ctrl+alt+j', 'alt+ctrl+[KeyJ]', 'alt+[KeyJ]', '[KeyJ]', 'ctrl+shift+alt+[KeyJ]', 'ctrl+alt+[KeyK]', 'ctrl+alt+[KeyJ]x']) {
      expect(probe.dispatchedKey(ctrlAltJ).test(resolving(other)), other).toBe(false);
    }
    expect(probe.dispatchedKey(['alt', 'cmd', 'j']).test(resolving('alt+meta+[KeyJ]'))).toBe(true);
    expect(probe.dispatchedKey(['escape']).test(resolving('[Escape]'))).toBe(true);
    expect(probe.dispatchedKey(['ctrl', 'space']).test(resolving('ctrl+[Space]'))).toBe(true);
    expect(probe.dispatchedKey(['down']).test(resolving('[ArrowDown]'))).toBe(true);
    // Every key of the manifest's chords, on either platform's binding: its code is Key<letter>, as the probe presses it.
    const manifest = JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')) as { contributes: { keybindings: { key: string; mac?: string }[] } };
    const keys = manifest.contributes.keybindings.flatMap(({ key, mac }) => [key, mac ?? key]).flatMap((binding) => binding.split(' '));
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const parts = key.split('+');
      const named = ['ctrl', 'shift', 'alt', 'cmd'].filter((mod) => parts.includes(mod)).map((mod) => `${mod === 'cmd' ? 'meta' : mod}+`).join('');
      expect(probe.dispatchedKey(parts).test(resolving(`${named}[Key${parts[parts.length - 1].toUpperCase()}]`)), key).toBe(true);
    }

    // No line names the key at all: in a terminal it is reported — not dispatched by VS Code's keybinding service, the terminal's own —
    // and the run goes on; anywhere else it is the error it was. A line that names it with no resolution read is the error in a terminal too.
    const undispatched = { chord: false, command: null, when: null, invoked: null, undispatched: true };
    for (const since of [[], escape]) {
      expect(probe.unresolvedKey('1.148.0', ctrlAltJ, since, { terminal: true })).toEqual(undispatched);
      expect(() => probe.unresolvedKey('1.148.0', ctrlAltJ, since)).toThrow(probe.unresolvedKeyError('1.148.0', ctrlAltJ, since));
      expect(() => probe.unresolvedKey('1.148.0', ctrlAltJ, since, { terminal: false })).toThrow('logged no line that names the key "ctrl+alt+j"');
    }
    expect(() => probe.unresolvedKey('1.148.0', ctrlAltJ, [soft, resolvingJ], { terminal: true })).toThrow('logged the key "ctrl+alt+j" but no resolution of it');
    // Outside a terminal the CI lines themselves are the error, which says the key was resolved in a soft dispatch alone.
    expect(() => probe.unresolvedKey('1.148.0', ctrlAltJ, linux)).toThrow('resolved the key "ctrl+alt+j" in a soft dispatch alone');
    // Which keys are pressed in a terminal: those given the terminal's focus, and no other — the editor's (no `focus`), a state's, a view's.
    expect(probe.inTerminal(probe.TERMINAL.focus)).toBe(true);
    const others = [undefined, ...[...probe.CONTEXTS, ...probe.VIEWS].map(({ focus }) => focus)];
    expect(others.length).toBeGreaterThan(2);
    others.forEach((focus) => expect(probe.inTerminal(focus), String(focus)).toBe(false));
    // Read again after the pause: the dispatch logged after a soft one replaces it, its `soft` gone; a read of nothing yet keeps the first.
    const later = probe.resolution(dispatched, ctrlAltJ, { soft: true });
    const first = probe.resolution(dispatched.slice(0, 3), ctrlAltJ, { soft: true });
    expect(first).toEqual({ chord: false, command: 'workbench.action.terminal.focusNext', when: 'terminalFocus', invoked: null, soft: true });
    expect(probe.reread(first, later)).toEqual(ran);
    expect(probe.reread(first, undefined)).toBe(first);
    expect(probe.reread(undefined, later)).toBeUndefined();
    expect(probe.outcome(undispatched)).toBe("reached no line of VS Code's keybinding log: it was not dispatched by VS Code's keybinding service — the terminal's own");
    expect(probe.outcome({ chord: false, command: null })).toBe('is bound to nothing');
  });

  it('VIEWS and TERMINAL: the first keys are pressed with the file tree of the Explorer and the Output panel focused, with the Command Palette open on its input, in the Problems view and in a terminal — each place seen by the page, and a state not reached is no pass', async () => {
    expect(probe.VIEWS.map(({ is }) => is)).toEqual(['the file tree of the Explorer focused', 'the Output panel focused', 'the Command Palette open on its input', 'the Problems view focused on a problem']);
    expect(probe.TERMINAL.is).toBe('a terminal focused');
    const [explorer, output, palette, problems] = probe.VIEWS;
    if (!explorer.at || !output.at || !palette.at || !problems.at || !probe.TERMINAL.at) {
      throw new Error('each place is seen by the page: without that, the key is pressed anywhere');
    }
    for (const [place, element, seen] of [
      [explorer, '.explorer-folders-view .monaco-list', '.explorer-folders-view'],
      [output, '.output-view .monaco-editor', '.output-view .monaco-editor'],
      [palette, '.quick-input-widget .quick-input-box input', '.quick-input-widget input'],
      [problems, '.markers-panel .monaco-list', '.markers-panel .monaco-list'],
      [probe.TERMINAL, '.terminal-wrapper .xterm textarea.xterm-helper-textarea', '.terminal-wrapper .xterm'],
    ] as const) {
      // The key is pressed where that place keeps it — by an expression of the place's own: FOCUS_EDITOR would hand the key to a
      // code editor, where it is free for the wrong reason —, and right after the key the page says the focus is there.
      expect(place.focus).toContain(element);
      expect(place.focus).toContain('focus()');
      expect(place.at).toContain(seen);
      expect(place.at).toContain('activeElement');
      // Escape logged nothing and the page said no: not there, whatever the key did.
      expect(probe.seenIn(place, { leftBy: null, at: null }).there).toBe(false);
    }
    // Each place is reached by the command that gives it the focus: the titles VS Code's palette lists first for them
    // [executed 2026-12-01, macOS, VS Code 1.74.0 and 1.148.0].
    const app = { runCommand: vi.fn(async (_title: string) => {}), inPage: vi.fn(), press: vi.fn(async () => {}) };
    await explorer.reach(app);
    await output.reach(app);
    expect(app.runCommand.mock.calls.map(([title]) => title)).toEqual(['File: Focus on Files Explorer', 'Output: Focus on Output View']);
    // In the Explorer the command alone leaves no row focused once the first key's Escape has cleared the list (list.clear) — the list
    // keeps the focus, and the command, run again, gives no row the focus [executed 2026-12-01, macOS, both versions] —, so Escape
    // was bound to nothing after the second key. A key of VS Code's own after the command gives a row the focus: from none, `down`
    // focused the first row, and Escape ran list.clear again.
    expect(app.press.mock.calls).toEqual([[['down']]]);
    expect(app.press.mock.invocationCallOrder[0]).toBeGreaterThan(app.runCommand.mock.invocationCallOrder[0]);
    expect(app.press.mock.invocationCallOrder[0]).toBeLessThan(app.runCommand.mock.invocationCallOrder[1]);
    // The terminal opens in a moment of its own. Its reach runs the command first, then asks the page for xterm's element of keys
    // until it is there, and answers only then.
    let there = false;
    const page = { runCommand: app.runCommand, inPage: vi.fn(async () => there) };
    let settled = false;
    const reaching = probe.TERMINAL.reach(page).then(() => { settled = true; });
    await new Promise<void>((done) => setTimeout(done, 350));
    expect(app.runCommand).toHaveBeenLastCalledWith('Terminal: Focus on Terminal View');
    expect(page.inPage).toHaveBeenCalledWith(expect.stringContaining('.terminal-wrapper .xterm textarea.xterm-helper-textarea'));
    expect(app.runCommand.mock.invocationCallOrder[0]).toBeLessThan(page.inPage.mock.invocationCallOrder[0]);
    expect(page.inPage.mock.calls.length).toBeGreaterThan(1);
    expect(settled).toBe(false);
    there = true;
    await reaching;
    expect(settled).toBe(true);
    // A terminal that does not open is an error that says how long was waited — a check failed for a state "not got to" would hide
    // the cause. The wait is the probe's deadline, 30 s, unless `reach` is given another.
    const never = { runCommand: vi.fn(async () => {}), inPage: vi.fn(async () => false) };
    await expect(probe.TERMINAL.reach(never, 300)).rejects.toThrow('the terminal did not open within 300 ms after "Terminal: Focus on Terminal View"');
    expect(never.inPage.mock.calls.length).toBeGreaterThan(1);
    vi.useFakeTimers();
    try {
      const outcome = probe.TERMINAL.reach(never).then(() => 'opened', (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(40_000);
      expect(await outcome).toBe('the terminal did not open within 30000 ms after "Terminal: Focus on Terminal View"');
    } finally {
      vi.useRealTimers();
    }

    // In the Explorer a focused list is cleared by Escape — both versions' clauses: that and the page say the key was pressed there.
    expect(explorer.leftThrough).toBe('listFocus');
    const left = (command: string | null, when: string | null, at = true) => ({ leftBy: { command, when, chord: false, invoked: command }, at });
    for (const when of ['listFocus && listHasSelectionOrFocus && !inputFocus', 'listFocus && listHasSelectionOrFocus && !inputFocus && !treestickyScrollFocused']) {
      expect(probe.seenIn(explorer, left('list.clear', when))).toEqual({ there: true, said: `; Escape then left through "list.clear, when: ${when}"; the Explorer has the focus` });
    }
    // Escape ran another command: no list was focused. A list was, but the page says the focus is not in the Explorer: no pass.
    expect(probe.seenIn(explorer, left('notifications.hideToasts', 'notificationToastsVisible')).there).toBe(false);
    expect(probe.seenIn(explorer, left('list.clear', 'listFocus && listHasSelectionOrFocus && !inputFocus', false)).there).toBe(false);
    // Escape is read from neither the Output panel, nor the palette, nor a terminal — from a terminal and, on 1.74.0, from the palette it
    // leaves no line the probe reads —: the page alone says the focus was there, and says no: no pass.
    expect(output.leftThrough).toBeUndefined();
    expect(palette.leftThrough).toBeUndefined();
    expect(probe.TERMINAL.leftThrough).toBeUndefined();
    expect(probe.seenIn(output, { leftBy: null, at: true })).toEqual({ there: true, said: '; the editor of the Output panel has the focus' });
    expect(probe.seenIn(output, { leftBy: null, at: false })).toEqual({ there: false, said: ' — the probe did not get there' });
    expect(probe.seenIn(probe.TERMINAL, { leftBy: null, at: true })).toEqual({ there: true, said: '; the terminal has the focus' });
    expect(probe.seenIn(probe.TERMINAL, { leftBy: null, at: false })).toEqual({ there: false, said: ' — the probe did not get there' });

    // Once per distinct first key: the nine chords share one today.
    const chord = (command: string, ...keys: string[]) => ({ command, keys: keys.map((key) => key.split('+')) });
    expect(probe.firstKeys([chord('a', 'alt+cmd+j', 'cmd+l'), chord('b', 'alt+cmd+j', 'cmd+d'), chord('c', 'ctrl+k', 'ctrl+z')])).toEqual([['alt', 'cmd', 'j'], ['ctrl', 'k']]);
  });

  it('outsideEditors: the chords that apply with the focus outside every editor are those whose when clause asks for no editor\'s focus — with the extension their first keys, and no others, are pressed in VIEWS (INFRA-68a)', () => {
    const chord = (command: string, when?: string) => ({ command, when, keys: [['alt', 'cmd', 'j'], ['cmd', 'l']] });
    // Six chords hold `!terminalFocus` and three `editorTextFocus` (src/test/unit/keybindings.test.ts holds each clause): the first six apply
    // in the Explorer and in a panel too, the others in an editor alone. A chord with no clause at all applies everywhere.
    const outside = probe.outsideEditors([chord('a', '!terminalFocus'), chord('b', 'editorTextFocus'), chord('c', '!terminalFocus'), chord('d'), chord('e', 'editorTextFocus')]);
    expect(outside.map(({ command }) => command)).toEqual(['a', 'c', 'd']);
    // A clause is read as VS Code names its keys — `editorTextFocus` as itself, not negated and not inside a longer name —, so a chord kept
    // from an editor's input alone is one that applies outside every editor.
    expect(probe.outsideEditors([chord('f', '!editorTextFocus'), chord('g', 'editorTextFocus && !inputFocus')]).map(({ command }) => command)).toEqual(['f']);
    expect(probe.outsideEditors([])).toEqual([]);
    // The manifest's own chords, as the probe reads them: the six that hold `!terminalFocus` apply outside an editor, and the three that hold
    // `editorTextFocus` — Fetch Problem, Run Examples and Debug Examples — do not (src/test/unit/keybindings.test.ts pins each clause). That
    // `contributedChords` hands each clause on is what makes it so: without the clause every chord would count as applying there.
    expect(probe.outsideEditors(probe.contributedChords()).map(({ command }) => command)).toEqual([
      'leetcode.fetchDailyProblem', 'leetcode.newProblemFile', 'leetcode.refreshProblemList', 'leetcode.openProblemInBrowser', 'leetcode.copyProblemLink', 'leetcode.showHints',
    ]);
    // With the extension the first keys of those chords alone are pressed in each place of VIEWS, each in the place reached for it alone and
    // judged as soon as it was read (reachAndPress), and judged by `startedIn`: the log and the status bar saw the chord and the page saw the
    // place. Read from the probe's text — the loops of main start a VS Code: in the instance with the extension, the chords before it and the
    // terminal after, as the places are pressed in the instance without it.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/const outside = outsideEditors\(chords\);/g)).toHaveLength(1);
    expect(text.match(/for \(const context of VIEWS\) \{/g)).toHaveLength(1);
    const withExtension = text.indexOf('app = await launch(executable, version, REPO,');
    const views = text.indexOf('for (const context of VIEWS) {');
    const terminal = text.indexOf('await TERMINAL.reach(app)', views);
    expect(withExtension).toBeGreaterThan(-1);
    expect(views).toBeGreaterThan(withExtension);
    expect(terminal).toBeGreaterThan(views);
    const pass = text.slice(views, terminal);
    expect(pass).toContain('await reachAndPress(app, context, firstKeys(outside), (key) => app.resolve(key, { focus: context.focus, at: context.at }), (label, first) => {');
    expect(pass).toContain('const { ok, detail } = startedIn(context, first);');
    expect(pass).toContain('check(ok, `with the extension: ${first.label}, the first key of the chords that apply outside an editor, starts a chord with ${context.is}`, detail, [first]);');
  });

  it('applyingIn: in a state of CONTEXTS with the focus in no editor — the find widget open, a notebook in command mode — the chords that apply are those that ask for no editor\'s focus, as in VIEWS, and in every other state all of them; with the extension the first keys of those alone are pressed there, each first key left out said in a line (INFRA-122)', () => {
    const chord = (command: string, when?: string, first = 'alt+cmd+j') => ({ command, when, keys: [first.split('+'), ['cmd', 'l']] });
    const [suggest, find, snippet, python, notebook, edit] = probe.CONTEXTS;
    // The states with the focus in no editor are two, and the page says of each that no editor has it: the find input has the focus; the
    // list of a notebook's cells has it and no editor of the notebook. [executed 2026-12-02, macOS, 1.148.0, a manifest with one more chord
    // on alt+cmd+u, with the extension] There alt+cmd+u — `when: editorTextFocus` — was bound to nothing, where alt+cmd+j started a chord.
    expect(probe.CONTEXTS.filter(({ noEditor }) => noEditor).map(({ is }) => is)).toEqual(['the find widget open', 'a notebook open in command mode, a cell focused and its editor not']);
    expect(find.at).toContain('.find-widget');
    if (!notebook.at) {
      throw new Error('command mode is seen by the page: without that, the key is pressed anywhere');
    }
    expect(notebook.at).toMatch(/&& !\(.*\.notebookOverlay \.monaco-editor.*\)\)$/);
    // Two first keys: alt+cmd+j, with a chord of each kind, and alt+cmd+u, with chords that ask for an editor's focus alone.
    const chords = [chord('a', '!terminalFocus'), chord('b', 'editorTextFocus'), chord('c', 'editorTextFocus', 'alt+cmd+u'), chord('d', 'editorTextFocus', 'alt+cmd+u')];
    // Where no editor has the focus, the chords that ask for none — as outside every editor (outsideEditors).
    for (const context of [find, notebook]) {
      expect(probe.applyingIn(chords, context)).toEqual([chords[0]]);
      expect(probe.applyingIn(chords, context)).toEqual(probe.outsideEditors(chords));
    }
    // Where an editor has it — the suggest widget up, a snippet, a Python file, a notebook's cell in edit mode (INFRA-126) —, all of them,
    // as in a plain editor.
    for (const context of [suggest, snippet, python, edit]) {
      expect(probe.applyingIn(chords, context)).toBe(chords);
    }
    expect(probe.applyingIn([], find)).toEqual([]);
    // The same reading as outsideEditors, on the rows that tell readings apart: a chord with no clause applies everywhere; one kept from an
    // editor's input alone (`!editorTextFocus`) applies where no editor has the focus; one naming the key in a compound clause does not.
    const clauses = [chord('a', '!terminalFocus'), chord('b', 'editorTextFocus'), chord('d'), chord('f', '!editorTextFocus'), chord('g', 'editorTextFocus && !inputFocus')];
    for (const context of [find, notebook]) {
      expect(probe.applyingIn(clauses, context).map(({ command }) => command)).toEqual(['a', 'd', 'f']);
      expect(probe.applyingIn(clauses, context)).toEqual(probe.outsideEditors(clauses));
    }
    expect(probe.applyingIn(clauses, python)).toEqual(clauses);
    // The editor of a notebook's cell is one: so the chords of editorTextFocus apply in edit mode too, and their first key is pressed there.
    expect(probe.applyingIn(clauses, edit)).toEqual(clauses);
    expect(probe.leftOut(chords, probe.applyingIn(chords, edit))).toEqual([]);
    // The first keys left out of a state are those that no chord applying there starts with.
    expect(probe.leftOut(chords, probe.applyingIn(chords, find))).toEqual([['alt', 'cmd', 'u']]);
    expect(probe.leftOut(chords, probe.applyingIn(chords, notebook))).toEqual([['alt', 'cmd', 'u']]);
    expect(probe.leftOut(chords, probe.applyingIn(chords, python))).toEqual([]);
    expect(probe.leftOut([], [])).toEqual([]);
    // A first key with a chord of each kind — alt+cmd+u, given one that holds `!terminalFocus` — is pressed where no editor has the
    // focus: a chord on it applies there.
    const mixed = [...chords, chord('e', '!terminalFocus', 'alt+cmd+u')];
    expect(probe.firstKeys(probe.applyingIn(mixed, find))).toEqual([['alt', 'cmd', 'j'], ['alt', 'cmd', 'u']]);
    expect(probe.leftOut(mixed, probe.applyingIn(mixed, find))).toEqual([]);
    // The manifest's own chords, as the probe reads them: the six that hold `!terminalFocus` apply in every state — so the first key they
    // share with the three that hold `editorTextFocus` is pressed in each, the find widget and the notebook among them.
    const own = probe.contributedChords();
    expect(own.filter(({ when }) => when === 'editorTextFocus').map(({ command }) => command)).toEqual(['leetcode.fetchProblem', 'leetcode.runExamples', 'leetcode.debugExamples']);
    expect(probe.firstKeys(own)).toHaveLength(1);
    expect(probe.applyingIn(own, find).map(({ command }) => command)).toEqual(probe.outsideEditors(own).map(({ command }) => command));
    expect(probe.applyingIn(own, python)).toEqual(own);
    for (const context of probe.CONTEXTS) {
      expect(probe.firstKeys(probe.applyingIn(own, context))).toEqual(probe.firstKeys(own));
      expect(probe.leftOut(own, probe.applyingIn(own, context))).toEqual([]);
    }
    // With the extension the first keys of the chords that apply in the state are pressed in each, each in the state reached for it alone
    // and judged as soon as it was read (reachAndPress), by `startedIn`: the log and the status bar saw the chord and the page saw the
    // state; and each first key left out of the state is said in a line of its own. Read from the probe's text — the loop of main starts
    // a VS Code: in the instance with the extension, from the loop of CONTEXTS to the comment after it (the chords' loop beyond may name
    // every first key, which is no finding here).
    const text = readFileSync(script, 'utf8');
    const withExtension = text.indexOf('app = await launch(executable, version, REPO,');
    const states = text.indexOf('for (const context of CONTEXTS) {');
    const after = text.indexOf('// The prefix typed and the snippet inserted', states);
    const views = text.indexOf('for (const context of VIEWS) {');
    expect(withExtension).toBeGreaterThan(-1);
    expect(states).toBeGreaterThan(withExtension);
    expect(after).toBeGreaterThan(states);
    expect(views).toBeGreaterThan(after);
    const pass = text.slice(states, after);
    expect(pass).toContain('const applying = applyingIn(chords, context);');
    expect(pass).toContain('for (const key of leftOut(chords, applying)) {');
    expect(pass).toContain('console.log(`not pressed with the extension: ${key.join(\'+\')} with ${context.is} — every chord on it asks for an editor\'s focus, and no editor has it there (INFRA-122)`);');
    expect(pass).toContain('await reachAndPress(app, context, firstKeys(applying), (key) => app.resolve(key, { focus: context.focus, at: context.at }), (label, first) => {');
    expect(pass).toContain('const { ok, detail } = startedIn(context, first);');
    expect(pass).toContain('check(ok, `with the extension: ${first.label}, the first key of the chords, starts a chord with ${context.is}`, `${detail}${attemptsSaid(first)}`, [first]);');
    // Not every chord's first key: one that no chord applying in the state starts would be held to a chord VS Code starts by design nowhere.
    expect(pass).not.toContain('firstKeys(chords)');
    // Once in the probe: the states with the extension alone go through it.
    expect(text.match(/const applying = applyingIn\(chords, context\);/g)).toHaveLength(1);
  });

  it('the Command Palette\'s input: a place of VIEWS, reached by F1 and seen by the page alone — on 1.74.0 Escape leaves the log no line there (INFRA-68b)', async () => {
    const palette = probe.VIEWS[2];
    // The key's Escape closes the palette: nothing is left to undo after a key.
    expect(palette.undo).toBeUndefined();
    // [executed 2026-12-02, macOS, 1.148.0 and 1.74.0] F1 opens the palette with its input — an `input` in `.quick-input-widget` — focused,
    // and the key is pressed there, not in a code editor (FOCUS_EDITOR).
    expect(palette.focus).toContain('.quick-input-widget');
    expect(palette.focus).toContain('focus()');
    // Reached by a key of VS Code's own, then a wait for the quick input to be open: a palette that does not open is an error that says
    // how long was waited, as a terminal's is — not a check failed for a place "not got to".
    const opened = { press: vi.fn(async () => {}), inPage: vi.fn(async () => true) };
    await palette.reach(opened);
    expect(opened.press.mock.calls).toEqual([[['f1']]]);
    expect(opened.press.mock.invocationCallOrder[0]).toBeLessThan(opened.inPage.mock.invocationCallOrder[0]);
    const shut = { press: vi.fn(async () => {}), inPage: vi.fn(async () => false) };
    await expect(palette.reach(shut, 300)).rejects.toThrow('the Command Palette did not open within 300 ms after F1');
    expect(shut.inPage.mock.calls.length).toBeGreaterThan(1);
    // Seen by the page alone: on 1.148.0 Escape ran workbench.action.closeQuickOpen under inQuickOpen; on 1.74.0 it closed the palette and
    // left the keybinding log no line [executed 2026-12-02, macOS, both versions, with and without the extension] — so the log is not asked.
    expect(palette.leftThrough).toBeUndefined();
    if (!palette.at) {
      throw new Error('the palette is seen by the page: without that, the key is pressed anywhere');
    }
    // The page as both versions show the palette: a quick input widget with a height while it is open, and which elements the focus lies in.
    const pageOf = (open: boolean, focusIn: string[]) => ({
      querySelectorAll: (selector: string) => (selector === '.quick-input-widget' ? [{ getBoundingClientRect: () => ({ height: open ? 100 : 0 }) }] : []),
      activeElement: { closest: (selector: string) => (focusIn.includes(selector) ? {} : null) },
    });
    const at = (open: boolean, focusIn: string[]) => new Function('document', `return (${palette.at});`)(pageOf(open, focusIn));
    expect(at(true, ['.quick-input-widget input'])).toBe(true);
    // Closed already; or open with the focus elsewhere in it — its list, not its input: no pass.
    expect(at(false, ['.quick-input-widget input'])).toBe(false);
    expect(at(true, ['.quick-input-widget'])).toBe(false);
    expect(at(true, ['.monaco-editor'])).toBe(false);
    // Without the extension: the log says nothing of the place, so the page alone passes the key — and alone refuses it.
    expect(probe.seenIn(palette, { leftBy: null, at: true })).toEqual({ there: true, said: '; the Command Palette is open and its input has the focus' });
    expect(probe.seenIn(palette, { leftBy: null, at: false })).toEqual({ there: false, said: ' — the probe did not get there' });
    // With the extension: the log and the status bar saw the chord, and the page the palette — the Escape after the one that ends the chord
    // logged nothing on 1.74.0.
    const started = { label: 'alt+cmd+j', chord: true, command: null, chordMessage: true, leftBy: null, chordEnd: null };
    expect(probe.startedIn(palette, { ...started, at: true })).toEqual({ ok: true, detail: 'alt+cmd+j waits for the rest of the chord, and the status bar says so; the Command Palette is open and its input has the focus' });
    expect(probe.startedIn(palette, { ...started, at: false }).ok).toBe(false);
    expect(probe.startedIn(palette, { ...started, chordMessage: false, at: true }).ok).toBe(false);
  });

  it('the Problems view: a place of VIEWS — a file with a problem opened and the view\'s row focused, each wait an error that says how long —, seen by the page and by Escape, and left as it was (INFRA-125)', async () => {
    const problems = probe.VIEWS[3];
    expect(problems.is).toBe('the Problems view focused on a problem');
    // The file is one line that is no JavaScript: opened in a folder with no configuration, VS Code's TypeScript support reports
    // `Expression expected.` of it, and the view lists that [executed 2026-12-03, macOS, VS Code 1.74.0 and 1.149.0]. launch writes it,
    // where it writes the files of CONTEXTS.
    expect(probe.PROBLEM_FILE).toBe('probe.js');
    expect(probe.PROBLEM_SOURCE.split('\n')).toHaveLength(2);
    expect(() => new Function(probe.PROBLEM_SOURCE)).toThrow(SyntaxError);
    const text = readFileSync(script, 'utf8');
    const launched = text.indexOf('async function launch(');
    const files = text.slice(text.indexOf('if (contexts) {', launched), text.indexOf('const args = [', launched));
    expect(files).toContain('fs.writeFileSync(path.join(work, PROBLEM_FILE), PROBLEM_SOURCE);');
    // The key is pressed in the list of the view — not in a code editor —, and right after it the page says that the list has the focus
    // and that a row of it is focused: [executed 2026-12-03, macOS, both versions] `down` gives the file's row the focus.
    expect(problems.focus).toBe("document.querySelector('.markers-panel .monaco-list')?.focus()");
    if (!problems.at) {
      throw new Error('the Problems view is seen by the page: without that, the key is pressed anywhere');
    }
    const pageOf = (focusIn: string[], rowFocused: boolean) => ({
      activeElement: { closest: (selector: string) => (focusIn.includes(selector) ? {} : null) },
      querySelector: (selector: string) => (selector === '.markers-panel .monaco-list-row.focused' && rowFocused ? {} : null),
    });
    const at = (focusIn: string[], rowFocused: boolean) => new Function('document', `return (${problems.at});`)(pageOf(focusIn, rowFocused));
    expect(at(['.markers-panel .monaco-list'], true)).toBe(true);
    // The list has the focus and no row of it does; another list has it, a row of it focused; a code editor has it.
    expect(at(['.markers-panel .monaco-list'], false)).toBe(false);
    expect(at(['.explorer-folders-view .monaco-list'], true)).toBe(false);
    expect(at(['.monaco-editor'], false)).toBe(false);
    // The reach, in its order: the view is focused — which opens it, ready to list —, Quick Open opens the file, the page says the view
    // lists its problem, and the list takes the focus from the page and `down` gives a row it. A stand-in for the probe's app: what the
    // page answers to each read, and what is run, pressed, typed and focused, recorded.
    const standIn = (answer: { quickInput?: boolean; listed?: boolean; tab?: boolean; problem?: boolean }) => {
      const done: string[] = [];
      const read = (what: string, value: boolean | undefined) => { done.push(`read ${what}`); return value ?? true; };
      return {
        done,
        runCommand: async (title: string) => { done.push(title); },
        press: async (parts: string[]) => { done.push(parts.join('+')); },
        text: async (typed: string) => { done.push(`text ${typed}`); },
        pathOf: (name: string) => `/w/${name}`, // the absolute path quickOpenText types (INFRA-223)
        focus: async (expression: string) => { done.push(`focus ${expression === problems.focus ? 'the list' : 'elsewhere'}`); },
        inPage: async (expression: string) => (expression === probe.PAGE_HELD ? (done.push('read the page held'), HELD)
          : expression.includes('Expression expected') ? read('the problem', answer.problem)
          : expression.includes('.monaco-list-row.focused') ? read('the row Quick Open lists first', answer.listed)
            : expression.includes('aria-label') ? read('the active tab', answer.tab)
              : read('quick input open', answer.quickInput)),
      };
    };
    const quickOpen = process.platform === 'darwin' ? 'cmd+p' : 'ctrl+p';
    const ok = standIn({});
    await problems.reach(ok);
    expect(ok.done).toEqual(['Problems: Focus on Problems View', quickOpen, 'read quick input open', 'text /w/probe.js', 'read the row Quick Open lists first', 'enter', 'read the active tab', 'read the problem', 'focus the list', 'down']);
    // A step that does not come is an error saying how long was waited — the problem is the TypeScript server's, which starts when the
    // file opens —, and nothing after it is pressed: Enter on a row that is not the file's would open another file, and `down` in a list
    // with no row to focus would leave Escape bound to nothing, a check failed for a state "not got to".
    const notOpened = standIn({ quickInput: false });
    await expect(problems.reach(notOpened, 300)).rejects.toThrow('Quick Open did not open within 300 ms: probe.js, which gives the Problems view a problem, cannot be opened');
    expect(notOpened.done.filter((step) => step === 'read quick input open').length).toBeGreaterThan(1);
    expect(notOpened.done.filter((step) => step.startsWith('text '))).toEqual([]);
    const unlisted = standIn({ listed: false });
    await expect(problems.reach(unlisted, 300)).rejects.toThrow(`Quick Open did not list probe.js first within 300 ms: its Enter would open another file, and the Problems view no problem of the probe's — ${HELD_SAID}`);
    expect(unlisted.done.slice(-2)).toEqual(['read the page held', 'escape']);
    expect(unlisted.done).not.toContain('enter');
    const notActive = standIn({ tab: false });
    await expect(problems.reach(notActive, 300)).rejects.toThrow('probe.js did not become the active tab within 300 ms after Enter in Quick Open');
    expect(notActive.done).not.toContain('focus the list');
    const none = standIn({ problem: false });
    await expect(problems.reach(none, 300)).rejects.toThrow('the Problems view listed no problem of probe.js within 300 ms after it was opened: with no row to focus, the key would be pressed in a list where VS Code binds Escape to nothing');
    expect(none.done.filter((step) => step === 'read the problem').length).toBeGreaterThan(1);
    expect(none.done).not.toContain('down');
    // The problem's wait is the probe's deadline, 30 s, unless `reach` is given another.
    vi.useFakeTimers();
    try {
      const outcome = problems.reach(standIn({ problem: false })).then(() => 'reached', (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(40_000);
      expect(await outcome).toBe('the Problems view listed no problem of probe.js within 30000 ms after it was opened: with no row to focus, the key would be pressed in a list where VS Code binds Escape to nothing');
    } finally {
      vi.useRealTimers();
    }
    // The place is left as it was: the file is closed — which takes its problem from the view —, only with it the active tab, for a reach
    // that opened none leaves another file there; and the probe's file is the active tab again, or it is an error saying what was run.
    // ...or an error saying what was run and which tab is active. In the instance with the extension the tab before the reach is the one the
    // chords' undo brought back — probe.txt in every run so far.
    const leaving = (fileActive: boolean, back: boolean, tab = 'probe.py') => {
      const done: string[] = [];
      return {
        done,
        runCommand: async (title: string) => { done.push(title); },
        inPage: async (expression: string) => {
          if (expression.includes("?? 'none'")) {
            done.push('read which tab is active');
            return tab;
          }
          const probeFile = expression.includes('"probe.txt"');
          done.push(`read ${probeFile ? 'probe.txt the active tab' : 'the file the active tab'}`);
          return probeFile ? back : fileActive;
        },
      };
    };
    const left = leaving(true, true);
    await problems.undo?.(left);
    expect(left.done).toEqual(['read the file the active tab', 'View: Revert and Close Editor', 'read probe.txt the active tab']);
    const elsewhere = leaving(false, true);
    await problems.undo?.(elsewhere);
    expect(elsewhere.done).toEqual(['read the file the active tab', 'read probe.txt the active tab']);
    // The file closed and probe.txt not the active tab; and neither the file nor probe.txt the active tab, nothing closed: probe.txt is
    // waited for all the same — an undo that skipped the wait when the file was not there would pass —, and the error names the tab.
    const notLeft = 'probe.txt is not the active tab after "View: Revert and Close Editor" closed probe.js: the active tab is probe.py, and the place was not left as it was';
    vi.useFakeTimers();
    try {
      const closed = leaving(true, false);
      const outcome = problems.undo?.(closed).then(() => 'left', (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await outcome).toBe(notLeft);
      expect(closed.done.slice(0, 2)).toEqual(['read the file the active tab', 'View: Revert and Close Editor']);
      expect(closed.done[closed.done.length - 1]).toBe('read which tab is active');
      const notThere = leaving(false, false);
      const other = problems.undo?.(notThere).then(() => 'left', (error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await other).toBe(notLeft);
      expect(notThere.done[0]).toBe('read the file the active tab');
      expect(notThere.done).not.toContain('View: Revert and Close Editor');
      expect(notThere.done[notThere.done.length - 1]).toBe('read which tab is active');
    } finally {
      vi.useRealTimers();
    }
    // In a focused list with a row focused, Escape clears the list — both versions' clauses: that and the page say the key was pressed there,
    // as in the Explorer.
    expect(problems.leftThrough).toBe('listFocus');
    const leftBy = (command: string | null, when: string | null) => ({ command, when, chord: false, invoked: command });
    const atIs = '; the list of the Problems view has the focus, a row of it focused';
    for (const when of ['listFocus && listHasSelectionOrFocus && !inputFocus', 'listFocus && listHasSelectionOrFocus && !inputFocus && !treestickyScrollFocused']) {
      expect(probe.seenIn(problems, { leftBy: leftBy('list.clear', when), at: true })).toEqual({ there: true, said: `; Escape then left through "list.clear, when: ${when}"${atIs}` });
    }
    // Escape ran another command, or was bound to nothing — no row focused, or the list not focused —; the page says the focus is not the list's.
    expect(probe.seenIn(problems, { leftBy: leftBy('notifications.hideToasts', 'notificationToastsVisible'), at: true }).there).toBe(false);
    expect(probe.seenIn(problems, { leftBy: leftBy(null, null), at: true }).there).toBe(false);
    expect(probe.seenIn(problems, { leftBy: null, at: true }).there).toBe(false);
    expect(probe.seenIn(problems, { leftBy: leftBy('list.clear', 'listFocus && listHasSelectionOrFocus && !inputFocus'), at: false })).toEqual({ there: false, said: ' — the probe did not get there' });
    // With the extension: the log and the status bar saw the chord, and the page the list with a row focused.
    const cleared = 'listFocus && listHasSelectionOrFocus && !inputFocus';
    const started = { label: 'alt+cmd+j', chord: true, command: null, chordMessage: true, leftBy: leftBy('list.clear', cleared), chordEnd: null, at: true };
    expect(probe.startedIn(problems, started)).toEqual({ ok: true, detail: `alt+cmd+j waits for the rest of the chord, and the status bar says so; Escape then left through "list.clear, when: ${cleared}"${atIs}` });
    expect(probe.startedIn(problems, { ...started, at: false }).ok).toBe(false);
    expect(probe.startedIn(problems, { ...started, chordMessage: false, at: true }).ok).toBe(false);
    expect(probe.startedIn(problems, { ...started, leftBy: null, at: true }).ok).toBe(false);
  });

  it('pressedKeys: presses a chord to the end for a command the probe can see, and no further than its first key for any other', () => {
    const keys = [['alt', 'cmd', 'j'], ['cmd', 'l']];
    const three = [...keys, ['ctrl', 'y']];
    expect(probe.pressedKeys('leetcode.fetchProblem', keys)).toEqual(keys);
    expect(probe.pressedKeys('leetcode.fetchProblem', three)).toEqual(three);
    // The daily command asks LeetCode with an editor open. Its chord is pressed to the end all the same: with none it shows
    // its message before it asks, and the probe presses the last key only once it sees that state.
    expect(probe.pressedKeys('leetcode.fetchDailyProblem', keys)).toEqual(keys);
    // So the chords of the four commands that ask LeetCode, open a browser or write the clipboard when they have something to
    // work on: the link commands and Show Hints report with no editor, and the refresh command in the instance that cannot
    // reach LeetCode (BACKLOG INFRA-50).
    for (const command of ['leetcode.openProblemInBrowser', 'leetcode.copyProblemLink', 'leetcode.showHints', 'leetcode.refreshProblemList']) {
      expect(probe.pressedKeys(command, keys)).toEqual(keys);
    }
    // VS Code logs "Invoking command" before the command runs, and a command may open a browser or write the clipboard: pressing
    // its chord to the end proves nothing the probe could read. Such a chord is reported as skipped.
    expect(probe.pressedKeys('probe.nothing', keys)).toEqual([['alt', 'cmd', 'j']]);
    // A key before the last would run nothing itself, but it completes a shorter chord that starts the same way.
    expect(probe.pressedKeys('probe.nothing', three)).toEqual([['alt', 'cmd', 'j']]);
  });

  it('pressChord: a key before the last that starts no chord ends the chord there — the key after it is never pressed, and the detail names the key that started nothing (INFRA-24)', async () => {
    const chord = (...keys: string[]) => keys.map((key) => key.split('+'));
    // What VS Code's log saw of each key, by its label: true when it started (or went on with) a chord.
    const pressing = (starts: Record<string, boolean>) => {
      const pressed: string[] = [];
      const press = async (key: string[], last: boolean) => {
        const label = key.join('+');
        pressed.push(`${label}${last ? ' (last)' : ''}`);
        return { label, chord: starts[label] ?? false };
      };
      return { pressed, press };
    };
    // A chord that starts: every key pressed, the last as the last.
    const started = pressing({ 'alt+cmd+j': true });
    const whole = await probe.pressChord(chord('alt+cmd+j', 'cmd+o'), started.press);
    expect(started.pressed).toEqual(['alt+cmd+j', 'cmd+o (last)']);
    expect([whole.results.map(({ label }) => label), whole.unstarted, whole.unpressed]).toEqual([['alt+cmd+j', 'cmd+o'], null, []]);
    // Its first key started nothing: cmd+o alone would run Open File, so it is not pressed.
    const none = pressing({});
    const stopped = await probe.pressChord(chord('alt+cmd+j', 'cmd+o'), none.press);
    expect(none.pressed).toEqual(['alt+cmd+j']);
    expect([stopped.results.map(({ label }) => label), stopped.unstarted, stopped.unpressed]).toEqual([['alt+cmd+j'], 'alt+cmd+j', ['cmd+o']]);
    // A longer chord stops at the key that did not go on with it, wherever that is.
    const second = pressing({ 'ctrl+k': true });
    const longer = await probe.pressChord(chord('ctrl+k', 'ctrl+y', 'ctrl+z'), second.press);
    expect(second.pressed).toEqual(['ctrl+k', 'ctrl+y']);
    expect([longer.unstarted, longer.unpressed]).toEqual(['ctrl+y', ['ctrl+z']]);
    // The last key's own outcome is not a chord: it ends nothing early. A chord of one key is its last.
    const single = pressing({});
    expect((await probe.pressChord(chord('alt+cmd+j'), single.press)).unstarted).toBeNull();
    expect(single.pressed).toEqual(['alt+cmd+j (last)']);
    // The FAIL line says which key started nothing and which were left unpressed.
    expect(probe.unstartedDetail('alt+cmd+j', ['cmd+o'])).toBe(
      "not pressed to the end: VS Code's log saw alt+cmd+j start no chord, so cmd+o was not pressed — outside a chord it runs whatever VS Code binds it to there",
    );
    // A key from the desktop after a key that started the chord ends it too (INFRA-30): [executed 2026-12-01, macOS, 1.148.0 and 1.74.0, a
    // throwaway ArrowRight after alt+cmd+j] cmd+r pressed after it alone ran workbench.action.reloadWindow. So the next key is not pressed.
    const desktop: string[] = [];
    const strayed = await probe.pressChord(chord('alt+cmd+j', 'cmd+r'), async (key: string[], last: boolean) => {
      desktop.push(key.join('+'));
      return { label: key.join('+'), chord: !last, stray: ['modifiers: [], code: ArrowRight'] };
    });
    expect(desktop).toEqual(['alt+cmd+j']);
    expect([strayed.unstarted, strayed.unpressed, strayed.stray]).toEqual(['alt+cmd+j', ['cmd+r'], ['modifiers: [], code: ArrowRight']]);
    expect(whole.stray).toEqual([]);
    expect(probe.unstartedDetail('alt+cmd+j', ['cmd+r'], ['modifiers: [], code: ArrowRight'])).toBe(
      'not pressed to the end: after alt+cmd+j a key the probe did not press came in, which ends a chord, so cmd+r was not pressed — outside a chord it runs whatever VS Code binds it to there',
    );
  });

  it('pressChord: each key of a chord is handed where the key before it stopped reading the log — strayKeys over a window from there holds a key logged between the two; resolve\'s use of it is read from its text (INFRA-113a)', async () => {
    const chord = (...keys: string[]) => keys.map((key) => key.split('+'));
    // The first key is read from where `resolve` begins (no line given); each after it from the line the key before it ended at.
    const froms: (number | undefined)[] = [];
    let line = 10;
    const press = async (key: string[], _last: boolean, from?: number) => {
      froms.push(from);
      const begins = from ?? line;
      line = begins + 7; // the key's lines, read up to here
      return { label: key.join('+'), chord: true, stray: [], end: line };
    };
    await probe.pressChord(chord('ctrl+k', 'ctrl+y', 'ctrl+z'), press);
    expect(froms).toEqual([undefined, 17, 24]);
    // A key from the desktop logged after alt+cmd+j's lines were read and before cmd+l's were begun: in cmd+l's window now, so cmd+l's
    // check is DISTURBED. Read as the probe reads a window: strayKeys over the lines from `from` on.
    const log = (text: string) => `%c INFO color: #33f [KeybindingService]: ${text}`;
    const lines = [
      log('/ Received  keydown event - modifiers: [alt,meta], code: KeyJ, keyCode: 74, key: j'),
      log('\\ From 1 keybinding entries, awaiting 1 more chord(s), when: editorTextFocus, source: user extension nas03.leetcode-problem-fetcher.'),
      log('/ Received  keydown event - modifiers: [], code: ArrowRight, keyCode: 39, key: ArrowRight'),
      log('/ Received  keydown event - modifiers: [meta], code: KeyL, keyCode: 76, key: l'),
    ];
    const ends = 2; // where alt+cmd+j's reading stopped: its two lines
    expect(probe.strayKeys(lines.slice(0, ends), [['alt', 'cmd', 'j'], ['escape']])).toEqual([]);
    expect(probe.strayKeys(lines.slice(ends), [['cmd', 'l'], ['escape']])).toEqual(['modifiers: [], code: ArrowRight']);
    // As the probe's text wires it: `resolve` begins at `from` when it is given and says where it stopped; pressChord hands that on; the
    // chords of the pass with the extension pass it to `resolve`.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/const before = from \?\? cdp\.consoleLines\(\)\.length;/g)).toHaveLength(1);
    expect(text.match(/const result = await press\(key, last, results\[index - 1\]\?\.end\);/g)).toHaveLength(1);
    expect(text.match(/pressChord\(pressed, \(key, lastKey, from\) => app\.resolve\(key, \{\s+from,/g)).toHaveLength(1);
    expect(text.match(/const read = cdp\.consoleLines\(\);\s+const stray = strayKeys\(read\.slice\(before\), [^\n]*\n\s+return \{ label, \.\.\.logged, [^\n]*, stray, end: read\.length \};/g)).toHaveLength(1);
  });

  it('SHOWN: names the commands the probe can see the effect of — commands package.json contributes — and says what it sees of each; every chord is pressed to the end but those of two commands', () => {
    // A chord whose command is not here is never pressed to the end, and one that is no longer contributed would be waited for.
    expect(Object.keys(probe.SHOWN)).toEqual([
      'leetcode.fetchProblem', 'leetcode.newProblemFile', 'leetcode.fetchDailyProblem', 'leetcode.refreshProblemList',
      'leetcode.openProblemInBrowser', 'leetcode.copyProblemLink', 'leetcode.showHints',
    ]);
    const { contributes } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      contributes: { commands: { command: string }[]; keybindings: { command: string; key: string }[] };
    };
    for (const [command, { what, seen }] of Object.entries(probe.SHOWN)) {
      expect(contributes.commands.map((entry) => entry.command)).toContain(command);
      expect(what).toMatch(/\S/);
      // An expression that is always true would let the chord pass on the log alone.
      expect(typeof seen === 'function' ? seen(54015) : seen).toMatch(/quick-input-widget|monaco-alert/);
    }
    expect(probe.SHOWN['leetcode.fetchProblem'].seen).toContain('quick-input-widget');
    expect(probe.SHOWN['leetcode.newProblemFile'].seen).toContain('quick-input-widget');
    // The chords still not pressed to the end (BACKLOG INFRA-50): those of the two commands that need a saved file of a problem. A chord
    // added for another command is red here until the probe sees what that command shows, or is named with them on purpose.
    const notJudged = contributes.keybindings.filter(({ key }) => key.includes(' ')).map(({ command }) => command).filter((command) => !(command in probe.SHOWN));
    expect(notJudged).toEqual(['leetcode.runExamples', 'leetcode.debugExamples']);
  });

  /** The workbench page as the probe's expressions read it: what `querySelector` and `querySelectorAll` give, and what has the focus. */
  interface Page {
    querySelector(selector: string): unknown;
    querySelectorAll(selector: string): { textContent: string }[];
    activeElement: { closest(selector: string): unknown };
  }

  /**
   * Whether an editor is open, what has the focus, and which texts are up as messages — in the notifications (`toasts`) and in
   * what VS Code announces to assistive technology (`alerts`): with the window covered the alert is the only one of the two.
   */
  function workbench(
    { editor, focus, toasts = [], alerts = [] }: { editor: boolean; focus: 'body' | 'code editor'; toasts?: string[]; alerts?: string[] },
  ): Page {
    // Each message one element, as in the page: what the probe empties (CLEAR_ALERTS) stays empty.
    const up: Record<string, { textContent: string }[]> = {
      '.notification-list-item': toasts.map((textContent) => ({ textContent })),
      '.monaco-alert': alerts.map((textContent) => ({ textContent })),
    };
    const element = (insideCodeEditor: boolean) => ({ closest: (selector: string) => (insideCodeEditor && selector === '.monaco-editor' ? {} : null) });
    return {
      querySelector: (selector) => (editor && selector === '.editor-group-container:not(.empty)' ? {} : null),
      querySelectorAll: (selector) => selector.split(', ').flatMap((name) => up[name] ?? []),
      activeElement: element(focus === 'code editor'),
    };
  }

  /** What an expression of the workbench page gives on that page. */
  const read = (expression: string, page: Pick<Page, 'querySelector'>): boolean => new Function('document', `return (${expression});`)(page);

  it('the daily command: its chord is pressed only with no editor, no code editor focused and its message not up — and what passes the chord is that message', () => {
    const daily = probe.SHOWN['leetcode.fetchDailyProblem'];
    const { state } = daily;
    if (!state || typeof daily.seen !== 'string') {
      throw new Error('the daily command has no state in SHOWN: its chord would be pressed with the file the instance started with');
    }
    const seen = daily.seen;
    // With the focus in a code editor of a panel, VS Code 1.148.0 gave that one to the command as the active editor, and it
    // asked LeetCode: no file open alone is not the state in which the command reports.
    expect(read(state.ready, workbench({ editor: true, focus: 'body' }))).toBe(false);
    expect(read(state.ready, workbench({ editor: false, focus: 'code editor' }))).toBe(false);
    // A message left by an earlier chord would pass a later one whose command never ran.
    const noEditor = { editor: false, focus: 'body' as const };
    expect(read(state.ready, workbench({ ...noEditor, alerts: [`Error: ${noEditorMessage}`] }))).toBe(false);
    expect(read(state.ready, workbench({ ...noEditor, toasts: ['Info: Successfully fetched problem: Two Sum (Easy)'] }))).toBe(true);
    // The state is reached and undone through VS Code's own commands; an editor is open again for the chords after it.
    expect([state.reach, state.undo]).toEqual(['View: Close All Editors', 'View: Reopen Closed Editor']);
    expect(state.readyIs).toBe('a window with no editor and no code editor focused, and no message of an earlier chord');

    // The message passes the chord where VS Code puts it: in a toast with the window visible, in the alert with it covered.
    expect(read(seen, workbench({ ...noEditor, toasts: [`Error: ${noEditorMessage}`] }))).toBe(true);
    expect(read(seen, workbench({ ...noEditor, alerts: [`Error: ${noEditorMessage}`] }))).toBe(true);
    expect(read(seen, workbench(noEditor))).toBe(false);
    expect(read(seen, workbench({ ...noEditor, toasts: ['Info: Successfully fetched problem: Two Sum (Easy)'] }))).toBe(false);
  });

  /** What the link commands and Show Hints show with no editor and nothing fetched: read from the commands, with whatever else they could do made to fail. */
  async function messagesWithNoEditor(): Promise<string[]> {
    const shown: string[] = [];
    const deps = { activeEditor: () => undefined, showErrorMessage: (message: string) => { shown.push(message); } };
    const fetchedNothing = { lastFetchedProblem: () => undefined };
    const notDone = (what: string) => (): never => { throw new Error(what); };
    await openProblemInBrowser(fetchedNothing, { ...deps, openExternal: notDone('a browser was opened') });
    await copyProblemLink(fetchedNothing, { ...deps, writeText: notDone('the clipboard was written') });
    await showHintsCommand({ ...fetchedNothing, fetchHints: notDone('LeetCode was asked') }, deps);
    return shown;
  }

  it('the link commands and Show Hints: with no editor and nothing fetched each shows its message and does nothing else — and that message, in a window with no editor, is what the probe sees of its chord', async () => {
    const messages = await messagesWithNoEditor();
    const commands = ['leetcode.openProblemInBrowser', 'leetcode.copyProblemLink', 'leetcode.showHints'];
    expect(messages).toHaveLength(3);
    // The two link commands show the same text: the chord of the second would pass on what the first left up.
    expect(messages[1]).toBe(messages[0]);
    expect(messages[2]).not.toBe(messages[0]);
    for (const [index, command] of commands.entries()) {
      const { seen, state, what } = probe.SHOWN[command];
      if (!state || typeof seen !== 'string') {
        throw new Error(`${command} has no state in SHOWN: its chord would be pressed with the file the instance started with`);
      }
      expect(seen).toContain(JSON.stringify(messages[index]));
      expect(what).toBe('its message, shown with no editor');
      // [executed 2026-12-01, macOS, 1.74.0 and 1.148.0] VS Code shows each message in a toast and announces it to assistive technology as "Error: " and the message.
      const page = workbench({ editor: false, focus: 'body', alerts: [`Error: ${messages[index]}`] });
      expect(read(seen, page)).toBe(true);
      // The last key is pressed only with no editor, no code editor focused and no such message up.
      expect([state.reach, state.undo]).toEqual(['View: Close All Editors', 'View: Reopen Closed Editor']);
      expect(state.readyIs).toBe('a window with no editor and no code editor focused, and no message of an earlier chord');
      expect(read(state.ready, workbench({ editor: true, focus: 'body' }))).toBe(false);
      expect(read(state.ready, workbench({ editor: false, focus: 'code editor' }))).toBe(false);
      expect(read(state.ready, page)).toBe(false);
      expect(read(state.ready, workbench({ editor: false, focus: 'body', toasts: [`Error: ${messages[index]}`] }))).toBe(false);
      // Before the state is reached the probe empties what VS Code announced: the message is gone then, and the state can be seen.
      read(probe.CLEAR_ALERTS, page);
      expect(read(seen, page)).toBe(false);
      expect(read(state.ready, page)).toBe(true);
    }
  });

  it('a state with no editor: reached after the notifications are cleared — a toast of the earlier link chord stays up to 15 s on 1.74.0 —, and a state not seen says which part of it was missing (INFRA-140)', () => {
    const states = Object.values(probe.SHOWN).flatMap(({ state }) => (state ? [state] : []));
    expect(states).toHaveLength(4);
    for (const state of states) {
      // [read 2026-12-02, 1.74.0's workbench.desktop.main.js] An info toast is purged 15 s after it came, and only while the window has
      // the desktop's focus: the toast of "Open Problem in Browser" was still up when "Copy Problem Link", which shows the same text,
      // looked for its state (a floor run, 2026-12-02). The command the palette runs for that clears every toast.
      expect(state.clear).toBe('Notifications: Clear All Notifications');
      // What was missing, read from the page when the state is not seen: nothing when it is there.
      expect(read(state.whyNot, workbench({ editor: false, focus: 'body' }))).toBe('');
      expect(read(state.whyNot, workbench({ editor: true, focus: 'body' }))).toBe('an editor is open or a code editor has the focus');
      expect(read(state.whyNot, workbench({ editor: false, focus: 'code editor' }))).toBe('an editor is open or a code editor has the focus');
    }
    const daily = probe.SHOWN['leetcode.fetchDailyProblem'].state;
    expect(read(daily?.whyNot ?? '', workbench({ editor: false, focus: 'body', toasts: [`Error: ${noEditorMessage}`] }))).toBe('a message of the command is up already, in a toast or announced');
    expect(read(daily?.whyNot ?? '', workbench({ editor: true, focus: 'body', alerts: [`Error: ${noEditorMessage}`] }))).toBe(
      'an editor is open or a code editor has the focus; a message of the command is up already, in a toast or announced',
    );
    // Cleared after the alerts are emptied and before the state is reached: read from the probe's text.
    const text = readFileSync(script, 'utf8');
    expect(text.match(/await app\.inPage\(CLEAR_ALERTS\);\s+await app\.runCommand\(state\.clear\);\s+await app\.runCommand\(state\.reach\);/g)).toHaveLength(1);
    // The key that waits for the state hands `resolve` what reads the missing part, and `resolve` reads it when the state is not seen.
    expect(text.match(/onlyIf: lastKey \? state\?\.ready : undefined,\s+whyNot: lastKey \? state\?\.whyNot : undefined,/g)).toHaveLength(1);
    expect(text.match(/const missing = whyNot \? await evaluate\(whyNot\) : null;/g)).toHaveLength(1);
    // A command not seen: `resolve` reads whether the window had the desktop's focus, and the check hands that to the detail.
    expect(text.match(/, focused: document\.hasFocus\(\) \}\)/g)).toHaveLength(1);
    expect(text.match(/notSeenDetail\(shown\.what, last\.focused\)/g)).toHaveLength(1);
    // The detail of a chord not pressed to the end names it, and that of a command not seen says whether the window had the focus.
    expect(probe.notReadyDetail(daily!, 'a message of the command is up already, in a toast or announced')).toBe(
      'not pressed to the end: after "View: Close All Editors" the probe does not see a window with no editor and no code editor focused, and no message of an earlier chord (a message of the command is up already, in a toast or announced). The last key is pressed only once the probe sees that: the one state in which it knows the command reports before it asks LeetCode',
    );
    expect(probe.notReadyDetail(daily!, null)).not.toContain('(');
    const notSeen = ', but the probe does not see its QuickPick: the build in out/ is stale, the extension did not activate, or the command no longer shows it';
    expect(probe.notSeenDetail('its QuickPick', true)).toBe(notSeen);
    expect(probe.notSeenDetail('its QuickPick', null)).toBe(notSeen);
    expect(probe.notSeenDetail('its QuickPick', false)).toBe(`${notSeen}; the window did not have the desktop's focus as the probe looked, and VS Code hides a QuickPick when the window loses it (INFRA-43)`);
  });

  it('the refresh command: its chord is judged on the message that LeetCode cannot be reached, read for the port of the proxy that refuses every request of the instance', () => {
    const { seen, what, state } = probe.SHOWN['leetcode.refreshProblemList'];
    // The message names the port the probe chose for the proxy, so `seen` takes it.
    if (typeof seen !== 'function') {
      throw new Error("the refresh command's `seen` is a function of the port of the refusing proxy");
    }
    // The proxy for HTTP and for HTTPS, by both spellings — the bundled axios reads the lower-case one first —, and no host exempt from it.
    // The command needs no editor and reports wherever it runs: with no state its chord is pressed with the file the instance started with.
    expect(probe.refusingProxy(54015)).toEqual({
      HTTP_PROXY: 'http://127.0.0.1:54015', http_proxy: 'http://127.0.0.1:54015', HTTPS_PROXY: 'http://127.0.0.1:54015', https_proxy: 'http://127.0.0.1:54015',
      NO_PROXY: '', no_proxy: '',
    });
    expect(state).toBeUndefined();
    expect(what).toBe('its message that LeetCode cannot be reached, shown in an instance whose proxy refuses every request');
    // What the command shows when its request is refused: `Error: ` and the error the API module makes of a request that reached
    // nothing [executed 2026-12-01, macOS: 1.148.0 "Failed to establish a socket connection to proxies: PROXY 127.0.0.1:54015",
    // 1.74.0 "connect ECONNREFUSED 127.0.0.1:54015"]. In the toast as the command shows it; announced with "Error: " before it.
    const refused = (detail: string) => transportError(new Error(detail)).message;
    const page = (alert: string) => workbench({ editor: true, focus: 'code editor', alerts: [alert] });
    for (const detail of ['Failed to establish a socket connection to proxies: PROXY 127.0.0.1:54015', 'connect ECONNREFUSED 127.0.0.1:54015']) {
      expect(read(seen(54015), page(`Error: Error: ${refused(detail)}`))).toBe(true);
      expect(read(seen(54015), workbench({ editor: true, focus: 'code editor', toasts: [`Error: ${refused(detail)}`] }))).toBe(true);
    }
    // Another port: the request did not go to the proxy the probe chose.
    expect(read(seen(54016), page(`Error: Error: ${refused('connect ECONNREFUSED 127.0.0.1:54015')}`))).toBe(false);
    // Nor does a request that left the machine and failed there.
    expect(read(seen(54015), page(`Error: Error: ${refused('getaddrinfo ENOTFOUND leetcode.com')}`))).toBe(false);
  });

  it("axios, which carries the extension's requests, sends them to the proxy its environment names — for either scheme, by either spelling of the variable: what the refresh command's chord rests on", async () => {
    // Nothing leaves the machine here, whichever way axios behaves: the request is to a server on 127.0.0.1, and the proxy a port of it that nothing listens on.
    const direct = createServer((_request, response) => { response.end(); });
    await new Promise<void>((done) => direct.listen(0, '127.0.0.1', done));
    const unused = createServer();
    await new Promise<void>((done) => unused.listen(0, '127.0.0.1', done));
    const refusedPort = (unused.address() as AddressInfo).port;
    await new Promise<void>((done) => unused.close(() => done()));
    const target = (scheme: string) => `${scheme}://127.0.0.1:${(direct.address() as AddressInfo).port}/`;
    const variables = ['http_proxy', 'HTTP_PROXY', 'https_proxy', 'HTTPS_PROXY'];
    for (const name of ['NO_PROXY', 'no_proxy', 'ALL_PROXY', 'all_proxy', ...variables]) {
      vi.stubEnv(name, '');
    }
    try {
      const spellings: readonly (readonly [string, string])[] = [['https', 'https_proxy'], ['https', 'HTTPS_PROXY'], ['http', 'http_proxy'], ['http', 'HTTP_PROXY']];
      for (const [scheme, spelling] of spellings) {
        vi.stubEnv(spelling, `http://127.0.0.1:${refusedPort}`);
        // Were no proxy used, the request would reach the server: over HTTPS it speaks no TLS, and the failure names another port
        // or none; over HTTP it answers.
        await expect(axios.post(target(scheme), {}, { timeout: 5000 })).rejects.toThrow(`127.0.0.1:${refusedPort}`);
      }
    } finally {
      vi.unstubAllEnvs();
      direct.close();
    }
  });

  it('the Command Palette: Enter is pressed only once the row it would run is titled with the command', () => {
    // The page as the expression reads it: the title of the palette's focused row, if there is one.
    const row = '.quick-input-widget .monaco-list-row.focused .label-name';
    const palette = (title: string | undefined): Pick<Page, 'querySelector'> => ({ querySelector: (selector) => (selector === row ? { textContent: title } : undefined) });
    const toggle = 'Developer: Toggle Keyboard Shortcuts Troubleshooting';
    expect(read(probe.paletteLists(toggle), palette(toggle))).toBe(true);
    // The row of a list not filtered yet — the first of every command —, no row, the command's name without its category, or
    // another command whose title begins the same way: none is it. Until INFRA-4 the probe pressed Enter after a fixed pause.
    expect(read(probe.paletteLists(toggle), palette('Accounts: Manage Accounts'))).toBe(false);
    expect(read(probe.paletteLists(toggle), palette(undefined))).toBe(false);
    expect(read(probe.paletteLists('Toggle Keyboard Shortcuts Troubleshooting'), palette(toggle))).toBe(false);
    expect(read(probe.paletteLists('View: Open Next Editor'), palette('View: Open Next Editor in Group'))).toBe(false);
  });

  it('the launch: waits for the file in the editor area — its tab active and its code editor there to take a key — not for a drawn line, which a covered window has none of and the panels have with no file (INFRA-25)', () => {
    // The page as the measures found it [executed 2026-12-01, macOS arm64, VS Code 1.74.0 and 1.148.0]: each selector the page answers,
    // by the parts the probe's expressions ask for; the active tab by its label.
    const page = (parts: string[], tab?: string): Pick<Page, 'querySelector'> => ({
      querySelector: (selector) => {
        if (selector === '.editor-group-container.active .tab.active') {
          return tab === undefined ? null : { getAttribute: (name: string) => (name === 'aria-label' ? tab : null) };
        }
        return selector.split(', ').some((asked) => parts.some((part) => asked === part)) ? {} : null;
      },
    });
    const group = '.editor-group-container:not(.empty)';
    const native = '.editor-group-container.active .editor-instance .monaco-editor .native-edit-context';
    const textarea = '.editor-group-container.active .editor-instance .monaco-editor textarea.inputarea';
    const line = '.monaco-editor .view-line'; // the selector the launch waited for until INFRA-25
    const launches = {
      // 1.148.0, visible: lines drawn in the file's editor and in the panels' four code editors.
      'VS Code 1.148.0, the window visible': page([group, native, line, '.editor-group-container .monaco-editor .view-line'], 'probe.txt'),
      // 1.148.0, covered: the file's editor draws no line, the panels' editors still have one.
      'VS Code 1.148.0, the window covered': page([group, native, line], 'probe.txt'),
      // 1.74.0, covered: one code editor in the page, the file's, and no line drawn at all — where the old wait ran out.
      'VS Code 1.74.0, the window covered': page([group, textarea], 'probe.txt'),
    };
    for (const [is, shown] of Object.entries(launches)) {
      expect([is, read(probe.LAUNCHED('probe.txt'), shown)]).toEqual([is, true]);
      expect(read(probe.EDITOR_OPEN, shown)).toBe(true);
    }
    expect(read(`!!document.querySelector(${JSON.stringify(line)})`, launches['VS Code 1.74.0, the window covered'])).toBe(false);
    // "View: Close All Editors" on both versions: a line drawn in a panel, no editor in the editor area — no file shown, as the
    // old wait would have had it.
    const noFile = page([line]);
    expect(read(`!!document.querySelector(${JSON.stringify(line)})`, noFile)).toBe(true);
    expect(read(probe.LAUNCHED('probe.txt'), noFile)).toBe(false);
    expect(read(probe.EDITOR_OPEN, noFile)).toBe(false);
    // Another file's tab active, or the file's tab with no code editor of it to take a key: not the file the probe started with.
    expect(read(probe.LAUNCHED('probe.txt'), page([group, native, line], 'probe.py'))).toBe(false);
    expect(read(probe.LAUNCHED('probe.txt'), page([group, line], 'probe.txt'))).toBe(false);
    // Nor a tab and a code editor where the editor groups say none is open: the state of INFRA-19 is read first.
    expect(read(probe.LAUNCHED('probe.txt'), page([native, line], 'probe.txt'))).toBe(false);
    // A code editor of a panel is not the file's: only the active group's counts.
    expect(read(probe.LAUNCHED('probe.txt'), page([group, '.monaco-editor .native-edit-context'], 'probe.txt'))).toBe(false);
    expect(probe.LAUNCHED('probe.txt')).not.toContain('view-line');
  });

  it('--floor: the probe asks for the version the launcher of the extension tests asks for — its own vscodeVersion, compiled — and fails a run on another VS Code (INFRA-23)', () =>
    withTempDir((repo) => {
      // A repository whose out/ holds a stand-in for the compiled src/test/vscodeVersion.ts: it records what it is given.
      const manifest = { engines: { vscode: '^1.74.0' }, contributes: {} };
      writeFileSync(join(repo, 'package.json'), JSON.stringify(manifest));
      // Without out/: refused, before any VS Code is asked for — a run on the floor would run on the newest release.
      expect(() => probe.askedVersion(['--floor'], repo)).toThrow(`${join('out', 'test', 'vscodeVersion.js')} is missing: every run of the probe reads through it which VS Code to run on — with --floor, the oldest engines.vscode admits. Compile first (npm run compile)`);
      mkdirSync(join(repo, 'out', 'test'), { recursive: true });
      writeFileSync(join(repo, 'out', 'test', 'vscodeVersion.js'), 'exports.vscodeVersion = (argv, manifest) => JSON.stringify([argv, manifest.engines.vscode]);');
      expect(probe.askedVersion(['--floor'], repo)).toBe('[["--floor"],"^1.74.0"]');
      expect(probe.askedVersion([], repo)).toBe('[[],"^1.74.0"]');
      // And that function, on this repository's manifest, is the floor with --floor and the newest release without (src/test/vscodeVersion.ts).
      const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { engines: { vscode: string } };
      expect(vscodeVersion(['--floor'], pkg)).toBe(floorOf(pkg.engines.vscode));
      expect(vscodeVersion([], pkg)).toBeUndefined();

      // The version is read from the folder @vscode/test-electron unpacks into; asked for one, another fails the run.
      const floor = '/repo/.vscode-test/vscode-darwin-arm64-1.74.0/Visual Studio Code.app/Contents/MacOS/Electron';
      const newest = '/repo/.vscode-test/vscode-darwin-arm64-1.148.0/Visual Studio Code.app/Contents/MacOS/Electron';
      expect(probe.versionOf(floor, '1.74.0')).toBe('1.74.0');
      expect(probe.versionOf(newest, undefined)).toBe('1.148.0');
      expect(probe.versionOf('/somewhere/code', undefined)).toBe('unknown version');
      expect(() => probe.versionOf(newest, '1.74.0')).toThrow(`the probe was asked for VS Code 1.74.0 and got 1.148.0 (${newest}): no check was read`);
      expect(() => probe.versionOf('/somewhere/code', '1.74.0')).toThrow('the probe was asked for VS Code 1.74.0 and got a VS Code of no version it reads');
    }));

  it('removeProfile: removes the profile of an ended instance', () =>
    withTempDir(async (dir) => {
      mkdirSync(join(dir, 'user'));
      writeFileSync(join(dir, 'user', 'state.vscdb'), '');
      expect(await probe.removeProfile(dir)).toBe(true);
      expect(existsSync(join(dir, 'user'))).toBe(false);
    }));

  // Permissions hold nobody back as root, and on Windows they do not stop a folder from being removed: there the profile
  // goes, and this spec would say nothing.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('removeProfile: names a profile that stays — a file of it is still held — and does not throw', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'kb-probe-'));
    const dir = join(parent, 'vsc-kb-held');
    mkdirSync(dir);
    chmodSync(parent, 0o500); // nothing inside the parent can be removed any more
    try {
      expect(await probe.removeProfile(dir, [0, 0, 0])).toBe(false);
      expect(existsSync(dir)).toBe(true);
    } finally {
      chmodSync(parent, 0o700);
      rmSync(parent, { recursive: true, force: true });
    }
  });

  /** `src/test/vscodeDownload.ts` as `npm run compile` emits it, put where the probe of `repo` requires it (INFRA-20c): the compiled module, as
   * the probe loads it — `npm run check` compiles before it tests. */
  function compiledHelperIn(repo: string): void {
    const compiled = join(root, 'out', 'test', 'vscodeDownload.js');
    expect(existsSync(compiled), `${compiled} is missing: run npm run compile first`).toBe(true);
    mkdirSync(join(repo, 'out', 'test'), { recursive: true });
    copyFileSync(compiled, join(repo, 'out', 'test', 'vscodeDownload.js'));
  }

  // INFRA-20c. The probe's download is the launcher's: `downloadVSCode` requires src/test/vscodeDownload.ts compiled into out/ and hands it
  // the cache the two share, so what that module does since INFRA-20a and INFRA-20b is the probe's by one module — until INFRA-20c the probe
  // had a copy of the helper, written before INFRA-20a. What the module does is `src/test/unit/vscodeDownload.test.ts`'s; here it is that the
  // probe hands it what it is given and nothing of its own, and that the launcher's rules come out through the probe's call, on the helper as
  // the probe loads it — compiled, `npm run check` compiles before it tests — and a stand-in for the library, that spec's.
  describe('the download of VS Code', () => {
    // A repository of the probe's own: the helper compiled in its out/, and beside it a temporary folder of its own. The cache is the
    // repository's .vscode-test, so nothing here touches this repository's, which the lanes share.
    function repository(dir: string): { repo: string; cache: string; tmp: string } {
      const tmp = join(dir, 'tmp');
      mkdirSync(tmp);
      const repo = join(dir, 'repo');
      compiledHelperIn(repo);
      return { repo, cache: join(repo, '.vscode-test'), tmp };
    }

    /** A stand-in for the helper where the probe of `repo` requires it, which records what it is handed; read back through the same `require`. */
    function recordingHelperIn(repo: string): { calls: Record<string, unknown>[] } {
      mkdirSync(join(repo, 'out', 'test'), { recursive: true });
      writeFileSync(join(repo, 'out', 'test', 'vscodeDownload.js'), [
        'const calls = [];',
        'exports.downloadVSCode = async (download, options) => { calls.push(options); return download(options); };',
        'exports.calls = calls;',
      ].join('\n'));
      return createRequire(join(__dirname, 'keybindingProbe.test.ts'))(join(repo, 'out', 'test', 'vscodeDownload.js'));
    }

    const install = 'vscode-testplatform-1.148.0'; // as the library names the folder of an install: vscode-<platform>-<version>
    const mark = join(install, 'is-complete'); // the library's mark that an install is whole
    const executableIn = (folder: string): string => join(folder, install, 'Code');

    /** An install complete in `folder`, as the library leaves one; `code` is what its executable holds. */
    function held(folder: string, code = 'the executable'): void {
      const file = executableIn(folder);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, code);
      writeFileSync(join(folder, mark), '');
    }

    /** A folder of a run's own with half an install in it, as a run that is gone left it. */
    const left = (...path: string[]): string => {
      mkdirSync(join(...path, 'half'), { recursive: true });
      writeFileSync(join(...path, 'half', 'install'), '');
      return join(...path);
    };

    interface Where { cachePath: string; reporter?: { report(event: object): void } }
    interface Library {
      /** What the library does from asking for the archive's location to having the install; asked for nothing, it has it at once. */
      downloading?(where: Where): void | Promise<void>;
      /** A library that names no version first: it reports nothing, and downloads into the cache path it is given. */
      silent?: boolean;
    }

    /**
     * @vscode/test-electron's `download`, as the helper hands it a cache path — the stand-in of vscodeDownload.test.ts: the version it
     * resolved is reported first; an install complete there is its answer; else the archive's location is asked for — where a reporter can
     * stop it —, then `downloading`, and an install complete is left there, its mark written last.
     */
    function library({ downloading, silent }: Library = {}): (where: Where) => Promise<string> {
      return async (where) => {
        const say = silent ? () => {} : (event: object) => where.reporter?.report(event);
        say({ stage: 'resolvedVersion', version: '1.148.0' });
        if (!existsSync(join(where.cachePath, mark))) {
          say({ stage: 'resolvingCDNLocation', url: 'https://update.code.visualstudio.com/1.148.0/darwin/stable' });
          await downloading?.(where);
          held(where.cachePath);
        }
        return executableIn(where.cachePath);
      };
    }

    it('is the launcher\'s helper, compiled into out/ beside the vscodeVersion the probe reads: refused, naming the file, where it is not', () =>
      withTempDir((repo) => {
        expect(() => probe.downloadHelper(repo)).toThrow(`${join('out', 'test', 'vscodeDownload.js')} is missing: the probe downloads VS Code through the launcher's helper (src/test/vscodeDownload.ts), as npm run compile emits it. Compile first (npm run compile)`);
        compiledHelperIn(repo);
        expect(probe.downloadHelper(repo).downloadVSCode).toBeInstanceOf(Function);
        // And in this repository it is src/test/vscodeDownload.ts as npm run compile emits it: the deadline and the signals of the source,
        // which a stale out/ would not have.
        expect(probe.downloadHelper().downloadDeadlineMs).toBe(downloadDeadlineMs);
        expect([...probe.downloadHelper().endingSignals]).toEqual([...endingSignals]);
      }));

    it('hands the helper what it is given — the temporary folder, the deadline, the signals —, the cache the probe shares with the launcher, and an end that ends nothing', async () =>
      withTempDir(async (dir) => {
        const repo = join(dir, 'repo');
        const helper = recordingHelperIn(repo);
        const signals = new EventEmitter();
        expect(await probe.downloadVSCode(async () => 'the executable', { repo, tmp: dir, deadline: 1000, signals })).toBe('the executable');
        expect(helper.calls).toHaveLength(1);
        expect(helper.calls[0]).toEqual({ cache: join(repo, '.vscode-test'), tmp: dir, deadline: 1000, signals, end: expect.any(Function) });
        // By `end` the helper would end the process its own way, with status 1 (INFRA-161). The probe's own handler ends the run, as it did
        // while the probe had a copy of the helper: this one ends nothing.
        const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
        const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
        try {
          (helper.calls[0]?.end as (signal: string) => void)('SIGINT');
          expect(kill).not.toHaveBeenCalled();
          expect(exit).not.toHaveBeenCalled();
        } finally {
          kill.mockRestore();
          exit.mockRestore();
        }
      }));

    it('names nothing of its own where nothing is given: the temporary folder, the deadline and the signals are the helper\'s defaults', async () =>
      withTempDir(async (dir) => {
        const repo = join(dir, 'repo');
        const helper = recordingHelperIn(repo);
        expect(await probe.downloadVSCode(async () => 'the executable', { repo })).toBe('the executable');
        expect(Object.keys(helper.calls[0] ?? {}).sort()).toEqual(['cache', 'deadline', 'end', 'signals', 'tmp']);
        expect(helper.calls[0]?.cache).toBe(join(repo, '.vscode-test'));
        expect([helper.calls[0]?.tmp, helper.calls[0]?.deadline, helper.calls[0]?.signals]).toEqual([undefined, undefined, undefined]);
      }));

    it('asks the library for what the helper hands it — the cache path, and the reporter that stops it at the version — and for a quiet reporter of its own only where the helper gives none', () => {
      const stopping = { report() {}, error() {} }; // as the helper's reporter of the first call
      expect(probe.libraryOptions({ cachePath: join(root, '.vscode-test'), reporter: stopping }, '1.74.0')).toEqual({
        extensionDevelopmentPath: root, version: '1.74.0', cachePath: join(root, '.vscode-test'), reporter: stopping,
      });
      const quiet = probe.libraryOptions({ cachePath: join(root, '.vscode-test', 'download-1-AbC123') }, '1.74.0');
      expect(quiet).toEqual({ extensionDevelopmentPath: root, version: '1.74.0', cachePath: join(root, '.vscode-test', 'download-1-AbC123'), reporter: expect.any(Object) });
      // Quiet: nothing is reported, and an error of the library's goes to stderr — the library's own would spin on the script's output.
      const reporter = quiet.reporter as { report(event: object): void; error(error: Error): void };
      const said = vi.spyOn(console, 'error').mockImplementation(() => {});
      try {
        reporter.report({ stage: 'downloading', bytesSoFar: 1, totalBytes: 2 });
        expect(said).not.toHaveBeenCalled();
        reporter.error(new Error('Failed to download'));
        expect(said).toHaveBeenCalledTimes(1);
        expect(said.mock.calls[0]?.[0]).toMatchObject({ message: 'Failed to download' });
      } finally {
        said.mockRestore();
      }
    });

    it('fails at the helper\'s own deadline where none is given — the ten minutes of npm run test:ext —, with its message: no time is the probe\'s', async () =>
      withTempDir(async (dir) => {
        const { repo, tmp } = repository(dir);
        // The clock and the timers: the deadline is a timer.
        vi.useFakeTimers();
        try {
          const run = probe.downloadVSCode(() => new Promise<never>(() => {}), { repo, tmp });
          const state = { settled: 'pending' as 'pending' | 'rejected' };
          run.then(() => {}, () => { state.settled = 'rejected'; });
          await vi.advanceTimersByTimeAsync(downloadDeadlineMs - 1);
          expect(state.settled, 'one millisecond short of the deadline').toBe('pending');
          await vi.advanceTimersByTimeAsync(1);
          expect(state.settled, 'at the deadline').toBe('rejected');
          await expect(run).rejects.toThrow(`the download of VS Code did not finish within ${downloadDeadlineMs} ms`);
        } finally {
          vi.useRealTimers();
        }
      }));

    // INFRA-20a, through the probe's call. The lanes share .vscode-test, and the library removes the folder of an install at the start
    // of every attempt and marks it complete when its own ends: two runs that download one build into the one folder each remove what
    // the other wrote. What the rule stands on in the library is read in vscodeDownload.test.ts.
    it('hands the library the cache itself only where the cache holds the install complete; else a folder of the run\'s own under it — .vscode-test, where the launcher keeps its build —, from which the install is moved into place', async () =>
      withTempDir(async (dir) => {
        const { repo, cache, tmp } = repository(dir);
        const download = vi.fn(library());
        expect(await probe.downloadVSCode(download, { repo, tmp })).toBe(executableIn(cache));
        const given = download.mock.calls.map(([where]) => where.cachePath);
        // Asked twice: once for the version it resolved, stopped at its first report; then in a folder of the run's own under the cache
        // — made where there was none —, gone once the install is out of it.
        expect(given).toHaveLength(2);
        expect(given[0]).toBe(cache);
        expect(dirname(given[1])).toBe(cache);
        expect(basename(given[1]).startsWith(`download-${process.pid}-`)).toBe(true);
        expect(existsSync(given[1])).toBe(false);
        expect(readdirSync(cache)).toEqual([install]);
        // With the install there complete, the cache itself, twice: as `npm run test:ext` is answered after its own download.
        const again = vi.fn(library());
        expect(await probe.downloadVSCode(again, { repo, tmp })).toBe(executableIn(cache));
        expect(again.mock.calls.map(([where]) => where.cachePath)).toEqual([cache, cache]);
        expect(readdirSync(cache)).toEqual([install]);
      }));

    it('removes the folder of the run\'s own under the cache when the download does not finish — past the deadline, by the library\'s own failure —, and the deadline\'s message is the helper\'s, saying what is removed', async () =>
      withTempDir(async (dir) => {
        const { repo, cache, tmp } = repository(dir);
        const message = await probe.downloadVSCode(library({ downloading: (where) => {
          writeFileSync(join(where.cachePath, 'half the install'), '');
          return new Promise<never>(() => {}); // one that keeps coming slowly, or an extraction that hangs
        } }), { repo, tmp, deadline: 100 }).then(() => '', (error: Error) => error.message);
        expect(message).toContain('the download of VS Code did not finish within 100 ms');
        // The helper's message, as `npm run test:ext` prints it — pinned as written there (INFRA-38, INFRA-20b); here that the probe's is it.
        expect(message).toContain("Where the library stages the archive — a zip, on macOS —, it is in a temporary folder of this run's own, which is removed whole with it;");
        expect(message).toContain("The folder of the run's own under .vscode-test that the library was extracting into is removed; where the library is still writing into it, that can fail — it is named —, the writing goes on until it ends, and the next run removes what is left.");
        expect(message).toContain('raise downloadDeadlineMs in src/test/vscodeDownload.ts');
        expect(readdirSync(cache)).toEqual([]);
        await expect(probe.downloadVSCode(library({ downloading: () => {
          throw new Error('Failed to download and unzip VS Code 1.148.0');
        } }), { repo, tmp })).rejects.toThrow('Failed to download and unzip VS Code 1.148.0');
        expect(readdirSync(cache)).toEqual([]);
      }));

    // INFRA-20b, through the probe's call. The library stages its archive where `os.tmpdir()` points and names it by the time of its
    // making alone; the probe's copy of the helper swept, by that name, every archive that appeared in the folder the runs share since
    // its call began — another run's in progress among them (INFRA-18).
    //
    // Off Windows alone, this and the three of a signal below: there `os.tmpdir()` reads `TEMP` and `TMP`, never `TMPDIR`, which alone the
    // helper sets [read in Node's own lib/os.js, v24.18.0; not run there] — the library stages none there, and nothing into the folder of
    // the run's own. Read as the library reads it, that folder would be the machine's on Windows, and these four red for the oracle's
    // sake; the launcher's own spec of the premise is skipped there too (`vscodeDownload.test.ts`).
    it.skipIf(process.platform === 'win32')('has the library stage its archive in a temporary folder of the run\'s own under `tmp`, which goes whole, and leaves another run\'s archive in the folder they share alone', async () =>
      withTempDir(async (dir) => {
        const { repo, tmp } = repository(dir);
        const other = join(tmp, 'vscode-test-1700000000000.zip');
        writeFileSync(other, "another run's archive, half of it");
        const shared = tmpdir();
        let own = '';
        const started = Date.now();
        const run = probe.downloadVSCode(library({ downloading: () => {
          own = tmpdir(); // read as the library reads it when it stages
          writeFileSync(join(own, 'vscode-test-1.zip'), 'half the archive');
          return new Promise<never>(() => {}); // one that keeps coming slowly, or an extraction that hangs
        } }), { repo, tmp, deadline: 200 });
        await expect(run).rejects.toThrow('the download of VS Code did not finish within 200 ms');
        // After the stated time, not before it: a deadline that fired at once would pass everything else here.
        expect(Date.now() - started).toBeGreaterThanOrEqual(190);
        expect(Date.now() - started).toBeLessThan(2000);
        // A folder of the run's own under the folder the runs share, named with the run's pid, gone with the archive in it; TMPDIR what
        // it was.
        expect(dirname(own)).toBe(tmp);
        expect(basename(own).startsWith(`download-${process.pid}-`)).toBe(true);
        expect(existsSync(own)).toBe(false);
        expect(readFileSync(other, 'utf8')).toBe("another run's archive, half of it");
        expect(readdirSync(tmp)).toEqual(['vscode-test-1700000000000.zip']);
        expect(tmpdir()).toBe(shared);
      }));

    // A run killed with SIGKILL, or one whose last removal failed, leaves its folders under the cache and under the temporary folder;
    // each is named with the run's pid, by which the next run removes them. The cache is the probe's: <repo>/.vscode-test.
    it('removes the folders a run that is gone left under the cache and under the temporary folder, and keeps those of a run that lives and what is not so named', async () =>
      withTempDir(async (dir) => {
        const { repo, cache, tmp } = repository(dir);
        mkdirSync(cache);
        // A run that lives: this one — a call removes nothing of its own while it runs.
        const ofLiving = [left(cache, `download-${process.pid}-AbC123`), left(tmp, `download-${process.pid}-Zy9876`)];
        // The pid of a child that has ended: that of a run that is gone.
        const ended = spawnSync(process.execPath, ['-e', '']);
        expect(ended.status).toBe(0);
        expect(ended.pid).toBeDefined();
        const ofGone = [left(cache, `download-${ended.pid}-AbC123`), left(tmp, `download-${ended.pid}-Zy9876`)];
        // Not the name of the folder of a run, whatever number is in it: another's folders stay.
        const ofOthers = [left(tmp, `download-${ended.pid}-AbC12`), left(tmp, `downloads-${ended.pid}-AbC123`)];
        const kept = join(tmp, 'vscode-test-1700000000000.zip');
        writeFileSync(kept, "an archive in the folder the runs share, no folder of a run's");
        expect(await probe.downloadVSCode(library(), { repo, tmp })).toBe(executableIn(cache));
        for (const folder of ofGone) {
          expect(existsSync(folder), folder).toBe(false);
        }
        for (const folder of [...ofLiving, ...ofOthers]) {
          expect(existsSync(join(folder, 'half', 'install')), folder).toBe(true);
        }
        expect(existsSync(kept)).toBe(true);
        expect(readdirSync(cache).sort()).toEqual([`download-${process.pid}-AbC123`, install]);
      }));

    // INFRA-21. The probe's handler ends the run on a signal; the library's cleanup does not run then. The signals are an
    // emitter of the spec's own, and the process is watched: by `end` the helper would signal it again, and the probe's handler
    // ends the run instead.
    for (const signal of endingSignals) {
      it.skipIf(process.platform === 'win32')(`removes what the download staged — the archive, in the temporary folder of the run's own, and the folder of the run's own under the cache — when ${signal} comes during it, and nothing else`, async () =>
        withTempDir(async (dir) => {
          const { repo, cache, tmp } = repository(dir);
          mkdirSync(cache);
          const kept = join(tmp, 'vscode-test-1700000000000.zip');
          writeFileSync(kept, 'an archive a run that was killed left');
          const shared = tmpdir();
          const signals = new EventEmitter();
          const kill = vi.spyOn(process, 'kill').mockImplementation(() => true);
          const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
          let own = '';
          let underCache = '';
          let staged!: () => void;
          const arrived = new Promise<void>((resolve) => (staged = resolve));
          try {
            void probe.downloadVSCode(library({ downloading: (where) => {
              underCache = where.cachePath;
              writeFileSync(join(underCache, 'half the install'), '');
              own = tmpdir();
              writeFileSync(join(own, 'vscode-test-1.zip'), 'half the archive');
              staged();
              return new Promise<never>(() => {});
            } }), { repo, tmp, signals });
            await arrived;
            expect(signals.listenerCount(signal), 'a listener while it downloads').toBe(1);
            signals.emit(signal);
            // Removed before anything ends, and nothing else is; the process is neither signalled again nor exited.
            expect(existsSync(own)).toBe(false);
            expect(existsSync(underCache)).toBe(false);
            expect(readdirSync(cache)).toEqual([]);
            expect(readdirSync(tmp)).toEqual(['vscode-test-1700000000000.zip']);
            expect(tmpdir()).toBe(shared);
            expect(kill).not.toHaveBeenCalled();
            expect(exit).not.toHaveBeenCalled();
            for (const each of endingSignals) {
              expect(signals.listenerCount(each), each).toBe(0);
            }
          } finally {
            kill.mockRestore();
            exit.mockRestore();
          }
        }));
    }

    it('leaves no listener behind once the download is over, finished or failed: a signal after it is the handler\'s alone', async () =>
      withTempDir(async (dir) => {
        const { repo, tmp } = repository(dir);
        const signals = new EventEmitter();
        await probe.downloadVSCode(library(), { repo, tmp, signals });
        await expect(probe.downloadVSCode(async () => {
          throw new Error('Failed to download');
        }, { repo, tmp, signals })).rejects.toThrow('Failed to download');
        for (const each of endingSignals) {
          expect(signals.listenerCount(each), each).toBe(0);
        }
      }));

    it('is ended on those signals by the probe\'s own handler, which takes the list the helper listens on', () => {
      // The download removes what it staged and leaves the end to the handler at the end of the script: were the two lists
      // apart, a signal the download hears would end nothing, or one the handler takes would leave what the download staged.
      // The handler's is the script's own, bound as the script loads; the script listens for no signal itself, the download's
      // listeners being the helper's.
      const source = readFileSync(join(root, 'scripts', 'test', 'keybinding.test.js'), 'utf8');
      expect(source).toMatch(/^const ENDING_SIGNALS = \['SIGINT', 'SIGTERM', 'SIGHUP'\];$/m);
      expect(source).toMatch(/^ {2}for \(const signal of ENDING_SIGNALS\) \{\n {4}process\.once\(signal, \(\) => \{$/m);
      expect(source).not.toMatch(/signals\.on\(/);
      expect([...endingSignals]).toEqual(['SIGINT', 'SIGTERM', 'SIGHUP']);
    });

    // Permissions hold nobody back as root, and on Windows they do not stop a folder from being removed.
    it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('names the temporary folder of the run\'s own it cannot remove, and fails with the download all the same', async () =>
      withTempDir(async (dir) => {
        const { repo, tmp } = repository(dir);
        const shared = tmpdir();
        const named = vi.spyOn(console, 'error').mockImplementation(() => {});
        let own = '';
        try {
          await expect(probe.downloadVSCode(library({ downloading: () => {
            own = tmpdir();
            writeFileSync(join(own, 'vscode-test-1.zip'), 'half the archive');
            chmodSync(tmp, 0o500); // as if the folder were held: nothing inside `tmp` can be removed from it any more
            return new Promise<never>(() => {});
          } }), { repo, tmp, deadline: 100 })).rejects.toThrow('the download of VS Code did not finish within 100 ms');
          // The archive in it went; the folder itself could not leave the folder the runs share. Named once — it is the folder that
          // is removed, not the archive apart —, and TMPDIR is what it was.
          expect(named).toHaveBeenCalledTimes(1);
          expect(named).toHaveBeenCalledWith(`left ${own}: remove it by hand`);
          expect(readdirSync(own)).toEqual([]);
          expect(tmpdir()).toBe(shared);
        } finally {
          named.mockRestore();
          chmodSync(tmp, 0o700);
        }
      }));
  });

  describe('the probe started', () => {
    // Node's own switch that takes the global WebSocket away: with it, the Node running this spec stands in for an older one.
    const withoutWebSocket = '--no-experimental-websocket';

    it('on a Node without a WebSocket, says at once that it needs Node 22 or later', () =>
      withTempDir((dir) => {
        writeFileSync(join(dir, 'typeof.cjs'), 'process.stdout.write(typeof WebSocket)');
        // Without this, a Node that no longer knows the switch would start the real probe below, in a VS Code of its own.
        const check = spawnSync(process.execPath, [withoutWebSocket, join(dir, 'typeof.cjs')], { encoding: 'utf8' });
        expect([check.status, check.stdout, check.stderr]).toEqual([0, 'undefined', '']);

        const run = spawnSync(process.execPath, [withoutWebSocket, script], { encoding: 'utf8', timeout: 20_000 });
        expect(run.error).toBeUndefined();
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('this probe needs Node 22 or later');
      }));

    it('without a compiled extension, refuses to run before it starts a VS Code', () =>
      withTempDir((repo) => {
        // A copy of the script in a repository of its own: the script takes the repository from the folder it lies in.
        mkdirSync(join(repo, 'scripts', 'test'), { recursive: true });
        copyFileSync(script, join(repo, 'scripts', 'test', 'keybinding.test.js'));
        symlinkSync(join(root, 'node_modules'), join(repo, 'node_modules'), 'junction'); // for @vscode/test-electron
        const keybindings = [{ command: 'probe.nothing', key: 'ctrl+k ctrl+l', mac: 'cmd+k cmd+l' }];
        writeFileSync(join(repo, 'package.json'), JSON.stringify({ main: './out/extension.js', contributes: { keybindings } }));

        const run = spawnSync(process.execPath, [join(repo, 'scripts', 'test', 'keybinding.test.js')], { encoding: 'utf8', timeout: 20_000 });
        expect(run.error).toBeUndefined();
        expect(run.status).toBe(1);
        // The path as the platform writes it: `out\extension.js` on Windows (INFRA-185, CI run 47090259084).
        expect(run.stderr).toContain(`${join('out', 'extension.js')} is missing`);
        // It said so before it asked for a VS Code: the download would have gone into the repository.
        expect(run.stdout).toBe('');
        expect(existsSync(join(repo, '.vscode-test'))).toBe(false);
      }));

    it('with --floor, hands its own arguments to the compiled vscodeVersion before it asks for a VS Code (INFRA-23)', () =>
      withTempDir((repo) => {
        mkdirSync(join(repo, 'scripts', 'test'), { recursive: true });
        copyFileSync(script, join(repo, 'scripts', 'test', 'keybinding.test.js'));
        symlinkSync(join(root, 'node_modules'), join(repo, 'node_modules'), 'junction');
        const keybindings = [{ command: 'probe.nothing', key: 'ctrl+k ctrl+l', mac: 'cmd+k cmd+l' }];
        writeFileSync(join(repo, 'package.json'), JSON.stringify({ main: './out/extension.js', engines: { vscode: '^1.74.0' }, contributes: { keybindings } }));
        mkdirSync(join(repo, 'out', 'test'), { recursive: true });
        writeFileSync(join(repo, 'out', 'extension.js'), '');
        // A stand-in that stops the run with what it was given: no VS Code is asked for.
        writeFileSync(join(repo, 'out', 'test', 'vscodeVersion.js'), "exports.vscodeVersion = (argv, manifest) => { throw new Error('asked with ' + JSON.stringify([argv, manifest.engines.vscode])); };");

        const run = spawnSync(process.execPath, [join(repo, 'scripts', 'test', 'keybinding.test.js'), '--floor'], { encoding: 'utf8', timeout: 20_000 });
        expect(run.error).toBeUndefined();
        expect(run.status).toBe(1);
        expect(run.stderr).toContain('asked with [["--floor"],"^1.74.0"]');
        expect(run.stdout).toBe('');
        expect(existsSync(join(repo, '.vscode-test'))).toBe(false);
      }));
  });

  // INFRA-21 and INFRA-150 on the script itself, in a Node of its own: a copy of it in a repository of its own.
  /** A copy of the script in a repository of its own, where @vscode/test-electron is a stand-in: it writes one line to the stream
   * `KB_PROBE_STREAM` names and hands back a download that never answers; where `KB_PROBE_STAGES` is set it says first, in lines on its
   * stdout, what it was asked for and reports the version as the library does first — through the reporter it was given, which ends the
   * call where that is the helper's —, then stages an archive where the library stages it, saying where. No VS Code is asked for. */
  const repoOfStandIn = (repo: string) => {
    mkdirSync(join(repo, 'scripts', 'test'), { recursive: true });
    copyFileSync(script, join(repo, 'scripts', 'test', 'keybinding.test.js'));
    const keybindings = [{ command: 'probe.nothing', key: 'ctrl+k ctrl+l', mac: 'cmd+k cmd+l' }];
    writeFileSync(join(repo, 'package.json'), JSON.stringify({ main: './out/extension.js', engines: { vscode: '^1.74.0' }, contributes: { keybindings } }));
    mkdirSync(join(repo, 'out', 'test'), { recursive: true });
    writeFileSync(join(repo, 'out', 'extension.js'), '');
    // Which VS Code to run on, as the compiled vscodeVersion answers it: a version, so no rule of the floor is read.
    writeFileSync(join(repo, 'out', 'test', 'vscodeVersion.js'), "exports.vscodeVersion = () => '1.74.0';");
    // The launcher's download, compiled, as the probe requires it (INFRA-20c).
    compiledHelperIn(repo);
    const library = join(repo, 'node_modules', '@vscode', 'test-electron');
    mkdirSync(library, { recursive: true });
    writeFileSync(join(library, 'package.json'), JSON.stringify({ name: '@vscode/test-electron', version: '0.0.0', main: 'index.js' }));
    writeFileSync(join(library, 'index.js'), [
      "const fs = require('fs');",
      "const os = require('os');",
      "const path = require('path');",
      "const stream = process.env.KB_PROBE_STREAM === 'stderr' ? process.stderr : process.stdout;",
      'exports.downloadAndUnzipVSCode = async (options) => {',
      '  if (process.env.KB_PROBE_STAGES) {',
      // What it was asked for — the keys, the version and where the cache is, from the extension's folder —, then the report the library
      // makes first, through the reporter it was given: where that is the helper's the call ends there, and the next is asked into a
      // folder of the run's own under the cache, where it stages.
      "    process.stdout.write(`asked ${JSON.stringify([Object.keys(options).sort(), options.version, path.relative(options.extensionDevelopmentPath, options.cachePath)])}\\n`);",
      "    options.reporter.report({ stage: 'resolvedVersion', version: options.version });",
      "    const own = os.tmpdir(); // read as the library reads it when it stages: the temporary folder of the run's own",
      "    fs.writeFileSync(path.join(own, 'vscode-test-1.zip'), 'half the archive');",
      "    process.stdout.write(`staged in ${own}\\n`);",
      '  }',
      "  stream.write('a line for a reader that has left\\n');",
      '  return new Promise(() => {});',
      '};',
    ].join('\n'));
  };

  // INFRA-21 through INFRA-20c. A signal that ends the probe while it downloads: the library's cleanup does not run then, and what the
  // download staged would stay. The probe's handler ends the run, and the launcher's download — which the probe requires compiled — removes
  // first: its listener is the script's second, and the handler's exit is owed to a promise. And INFRA-20a through the script's own wiring,
  // which no spec above reaches — each hands the helper a stand-in of its own, and `main` alone asks the library through `libraryOptions`:
  // the version is asked for first, with the helper's reporter, and the download goes into a folder of the run's own under the cache.
  describe('ended by a signal during its download', () => {
    // On Windows a signal sent to a child ends it forcefully and abruptly, as Node's documentation has it [read, not run]: its handlers
    // do not run, and nothing is removed.
    it.skipIf(process.platform === 'win32')('asks the library as the launcher does — the version first, with the helper\'s reporter; then in a folder of the run\'s own under the cache — and removes what its download staged, there and in the temporary folder of the run\'s own, before it ends with 128 and the signal\'s number; starts no VS Code', async () =>
      withTempDir(async (repo) => {
        repoOfStandIn(repo);
        const child = spawn(process.execPath, [join(repo, 'scripts', 'test', 'keybinding.test.js')], {
          stdio: ['ignore', 'pipe', 'pipe'],
          // The temporary folder of the run's own is made under the folder TMPDIR names — this repository, gone after.
          env: { ...process.env, KB_PROBE_STAGES: '1', TMPDIR: repo },
        });
        let out = '';
        let err = '';
        child.stderr.on('data', (chunk) => { err += String(chunk); });
        /** The folder the script's download said it staged in, once it says so. */
        const staged = new Promise<string>((resolve, reject) => {
          child.once('error', reject);
          child.stdout.on('data', (chunk) => {
            out += String(chunk);
            const own = /^staged in (.+)\n/m.exec(out)?.[1];
            if (own !== undefined) {
              resolve(own);
            }
          });
        });
        /** How the Node ended: its status and the signal. One still running 10 s on is ended, and that is the error. */
        const ended = new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
          const giveUp = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error(`the script was still running 10 s after it began: ${out}${err}`));
          }, 10_000);
          child.once('error', (error) => { clearTimeout(giveUp); reject(error); });
          child.once('close', (status, signal) => { clearTimeout(giveUp); resolve([status, signal]); });
        });
        // Ended before it staged — refused, or failed —: that is said, rather than waited for.
        const own = await Promise.race([
          staged,
          ended.then(([status, signal]) => { throw new Error(`the script ended — status ${status}, signal ${signal} — before its download staged anything: ${out}${err}`); }),
        ]);
        // Asked as `npm run test:ext` asks: the cache itself, with the helper's reporter — which ended that call at the version the
        // library reported, as it ends the library's —, then in a folder of the run's own under the cache, where it stages. With the
        // probe's quiet reporter instead the first call would go on: asked once, and no folder under the cache.
        const asked = [...out.matchAll(/^asked (.+)\n/gm)].map(([, said]) => JSON.parse(said) as [string[], string, string]);
        expect(asked, `what the script's stdout said:\n${out}\n${err}`).toEqual([
          [['cachePath', 'extensionDevelopmentPath', 'reporter', 'version'], '1.74.0', '.vscode-test'],
          [['cachePath', 'extensionDevelopmentPath', 'reporter', 'version'], '1.74.0', expect.stringMatching(/^\.vscode-test[/\\]download-\d+-[A-Za-z0-9]{6}$/)],
        ]);
        const underCache = join(repo, asked[1]?.[2] ?? '');
        // Where the helper sent the library: the temporary folder of the run's own, named with the script's pid, holding the archive.
        expect(dirname(own)).toBe(repo);
        expect(basename(own).startsWith(`download-${child.pid}-`)).toBe(true);
        expect(readFileSync(join(own, 'vscode-test-1.zip'), 'utf8')).toBe('half the archive');
        child.kill('SIGINT');
        expect(await ended, 'how the Node ended: status, signal').toEqual([130, null]);
        // Gone, each with what it holds, before the script ended; the cache, made for the folder, holds nothing of the run; no check was read.
        expect(existsSync(own)).toBe(false);
        expect(existsSync(underCache)).toBe(false);
        expect(readdirSync(join(repo, '.vscode-test'))).toEqual([]);
        expect(out).not.toContain('what VS Code does with a key');
      }), 15_000); // past the 10 s after which a script still running is ended
  });

  // INFRA-150. A run piped into `head`: the reader leaves after its lines, and the script's next write to the pipe fails with EPIPE.
  describe('ended by a failed write of its output', () => {
    // Last in this file: from this spec on the module is as the script leaves it after an interrupt — `launch` refuses —, so a spec
    // that asks for a launch goes before it.
    it("closes every instance that runs — which ends it and removes its profile — and only then exits with 128 and the signal's number; a launch asked for after starts nothing", async () => {
      const order: string[] = [];
      const first = { close: async () => { order.push('first closed'); } };
      const second = { close: () => new Promise<void>((resolve) => { setTimeout(() => { order.push('second closed'); resolve(); }, 20); }) };
      const exit = (code: number) => { order.push(`exit ${code}`); };
      await probe.endRun('SIGINT', { instances: [first, second], exit });
      // The second takes longer than the first: an exit asked for by the first would come before it.
      expect(order).toEqual(['first closed', 'second closed', 'exit 130']);
      // Refused before it takes a port, makes a profile or starts a process.
      await expect(probe.launch('', '1.74.0', null)).rejects.toThrow('interrupted by SIGINT before this instance started');
    });

    it('ends the run on the first failed write of either stream alone: every write after it fails too, and ends nothing more', () => {
      const [out, err] = [new EventEmitter(), new EventEmitter()];
      const end = vi.fn();
      probe.endWhenOutputFails([out, err], end);
      expect([out.listenerCount('error'), err.listenerCount('error')], 'a listener on each stream').toEqual([1, 1]);
      expect(end).not.toHaveBeenCalled();
      for (const stream of [out, err, out]) {
        stream.emit('error', new Error('write EPIPE'));
      }
      expect(end).toHaveBeenCalledTimes(1);
    });

    /** Runs the copy in a Node of its own, both of its pipes closed as it starts — as `head` leaves a run —, and gives how that Node ended:
     * its status and the signal. One still running 10 s on is ended, and that is the error. */
    const startedWithItsOutputClosed = (repo: string, stream: 'stdout' | 'stderr') => new Promise<[number | null, NodeJS.Signals | null]>((resolve, reject) => {
      // The download's temporary folder of the run's own is made where os.tmpdir() points — TMPDIR off Windows, TEMP on it [read, not
      // run] —: the repository here, gone after, not the machine's temporary folder. On this road no signal comes, so the helper removes
      // nothing (INFRA-157), and the folder goes with the repository.
      const child = spawn(process.execPath, [join(repo, 'scripts', 'test', 'keybinding.test.js')], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, KB_PROBE_STREAM: stream, TMPDIR: repo, TEMP: repo } });
      child.stdout?.destroy();
      child.stderr?.destroy();
      const giveUp = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('the script was still running 10 s after its output failed: nothing ended it'));
      }, 10_000);
      child.once('error', (error) => { clearTimeout(giveUp); reject(error); });
      child.once('close', (status, signal) => { clearTimeout(giveUp); resolve([status, signal]); });
    });

    // Had the run gone on after the failed write it would be waiting for the download still. With no listener the error is unhandled,
    // and Node ends the script with status 1.
    for (const stream of ['stdout', 'stderr'] as const) {
      it(`started with its ${stream} closed: ends with 130, as Ctrl+C ends it, though what it waited for never answered`, () =>
        withTempDir(async (repo) => {
          repoOfStandIn(repo);

          expect(await startedWithItsOutputClosed(repo, stream), 'how the Node ended: status, signal').toEqual([130, null]);
          expect(existsSync(join(repo, '.vscode-test'))).toBe(false);
        }), 15_000); // past the 10 s after which a script still running is ended
    }
  });
});
