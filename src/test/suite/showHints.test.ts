/**
 * BACKLOG P1-10g. What "LeetCode: Show Hints" does behind its seam, `showHints`: the problem it asks for, its messages, and the list
 * that reveals a hint at a time — on VS Code's own QuickPick, handed to the function through the seam and driven by the workbench's
 * own commands in place of the keys. Nothing here reaches LeetCode or waits for user input (CLAUDE.md, "UI seam"); the messages are
 * recorded, not shown. Of the command itself (BACKLOG P1-10h), what the Command Palette runs: its registration and `showHintsCommand`.
 */
import * as assert from 'assert';
import type Mocha from 'mocha';
import * as vscode from 'vscode';
import { HintsCrawler, showHints, ShowHintsDeps, showHintsCommand } from '../../showHints';
import { LeetCodeCrawler, LeetCodeProblem } from '../../leetcodeCrawler';
import { hintList } from '../../text/hints';
import { formatProblemContent, problemUrl } from '../../text/python';
import { noWait, twoSumQuestion } from '../unit/fixtures';
import { captured } from './captured';
import { openUntitled } from './untitled';
// The capture read here by name, by its source as CLAUDE.md's "Network" convention asks (BACKLOG P2-299, P2-398): live-hints-two-sum.json, a
// human's, made on 2026-11-30 with capture2.mjs of .claude/loop/live-capture/, unauthenticated; what it holds is in BACKLOG P2-73's record

const EXTENSION_ID = 'nas03.leetcode-problem-fetcher'; // <publisher>.<name> from package.json

/** Three hints as LeetCode lists them: of two rows, one and two. */
const hints = [
  'Check every pair of numbers, and stop at the first pair that adds up to the target.',
  'That is too slow.',
  'Keep each number in a hash map, and look for the target minus it.',
];
type Row = vscode.QuickPickItem;
/** The rows of each hint in the list: the first row tagged with its number, and every row listed whatever is typed. */
const firstHint: Row[] = [
  { label: 'Check every pair of numbers, and stop at the first', description: 'Hint 1', alwaysShow: true },
  { label: 'pair that adds up to the target.', alwaysShow: true },
];
const secondHint: Row[] = [{ label: 'That is too slow.', description: 'Hint 2', alwaysShow: true }];
const thirdHint: Row[] = [
  { label: 'Keep each number in a hash map, and look for the', description: 'Hint 3', alwaysShow: true },
  { label: 'target minus it.', alwaysShow: true },
];
/** Every hint revealed, the newest on top: in no order that a sort by label gives. */
const everyRow: Row[] = [...thirdHint, ...secondHint, ...firstHint];
const labelsOf = (rows: readonly Row[]): string[] => rows.map((row) => row.label);
/** A zero-width space (U+200B), as `noIcons` writes it (src/text/icons.ts): by its code, for the Read listing shows it as nothing. */
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

/**
 * BACKLOG P2-73. Two Sum's hints as `fetchHints` hands them over: LeetCode's captured answer (`live-hints-two-sum.json`) as text. Its second
 * hint holds three names in <code> tags, in single quotes here as a docstring shows them. The texts are the unit spec's
 * (`src/test/unit/hints.test.ts`, "as LeetCode's capture gives them").
 */
const twoSumHintsAsText = [
  "A really brute force way would be to search for all possible pairs of numbers but that would be too slow. Again, it's best to try out brute force solutions just for completeness. It is from these brute force solutions that you can come up with optimizations.",
  "So, if we fix one of the numbers, say 'x', we have to scan the entire array to find the next number 'y' which is 'value - x' where value is the input parameter. Can we change our array somehow so that this search becomes faster?",
  'The second train of thought is, without changing the array, can we use additional space somehow? Like maybe a hash map to speed up the search?',
];

/**
 * The rows of the list for hints given as text, once `shown` of them are revealed: what `showHints` makes of `hintList`, the first row of a
 * hint tagged with its number and every row always shown. For a spec that holds a hint's text (BACKLOG P2-73).
 */
function rowsOf(hints: readonly string[], shown: number): Row[] {
  return hintList(hints, shown).map((row) => ({ label: row.label, ...(row.hint === undefined ? {} : { description: `Hint ${row.hint}` }), alwaysShow: true }));
}

/** "Pascal's Triangle" as a problem the crawler resolved with — no topics, no starter. Another problem than the crawler below remembers, so the two are told apart. */
const pascalsTriangle: LeetCodeProblem = {
  title: "Pascal's Triangle", description: 'Given an integer numRows, return the first numRows of Pascal\'s triangle.', difficulty: 'Easy',
  codeSnippet: '', problemNumber: 118, topics: [], url: 'https://leetcode.com/problems/pascals-triangle/', showHeader: true, language: 'python3',
};
/** A Python file of it as the extension writes it. */
const pascalsTriangleFile = formatProblemContent(pascalsTriangle);

/**
 * BACKLOG P2-67, P2-290. A file in the comments of another language, as VS Code gives its files: one language of each syntax the table
 * names besides the docstring — a block comment, and a line comment of each of the three prefixes. The three SQL dialects other than MySQL
 * have no language of their own to VS Code, which gives their files `sql`.
 */
const otherLanguages: readonly (readonly [language: string, slug: string])[] = [['java', 'java'], ['go', 'golang'], ['shellscript', 'bash'], ['sql', 'postgresql']];

/** What the fake LeetCode is asked about the hints: the slug of a request, and whether the progress indicator was on then. */
interface Asked {
  slug: unknown;
  underProgress: boolean;
}

/** A transport that cannot be reached at all. */
const unreachable = Symbol('unreachable');

/**
 * A crawler that remembers Two Sum — it fetched the problem on a transport that answers like LeetCode and never leaves the
 * machine — and whose requests for hints answer what `answer` says: a list of hints, as LeetCode sends one (`question: { hints }`);
 * `null`, for a problem LeetCode no longer has; or `unreachable`, a transport that cannot be reached at all. Each request is written
 * to `asked`, with `progress.on` as it was then.
 */
async function crawlerRememberingTwoSum(answer: unknown, asked: Asked[], progress: { on: boolean }): Promise<LeetCodeCrawler> {
  const crawler = new LeetCodeCrawler({
    transport: async (query, variables) => {
      if (!query.includes('hints')) {
        return { data: { question: twoSumQuestion } };
      }
      asked.push({ slug: variables.titleSlug, underProgress: progress.on });
      if (answer === unreachable) {
        throw new Error('Network Error');
      }
      return { data: { question: Array.isArray(answer) ? { hints: answer } : answer } };
    },
    // A failure that may pass is tried three times (BACKLOG P1-7): here without the waits between
    wait: noWait,
  });
  await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
  // Stated, so that a spec that means to fall back on the remembered problem does not pass on a crawler without one
  assert.strictEqual(crawler.lastFetchedProblem()?.url, 'https://leetcode.com/problems/two-sum/');
  return crawler;
}

/** A crawler that resolved with no problem. Should LeetCode be asked for hints, `asked` gets the request. */
function crawlerOnNothing(asked: Asked[]): HintsCrawler {
  return {
    fetchHints: async (slug) => {
      asked.push({ slug, underProgress: false });
      return [];
    },
    lastFetchedProblem: () => undefined,
  };
}

/** What the messages were asked to show. */
interface Shown {
  information: string[];
  errors: string[];
}

/**
 * `deps` that record in place of showing a message and hand the task to `withProgress` as it is — `progress.on` says while it runs
 * —, and make a QuickPick of VS Code's own whenever the function asks for its list: `lists` gets each, so that a spec sees whether
 * one opened.
 *
 * The list is kept open when the focus leaves it (`ignoreFocusOut`), unless `ignoreFocusOut` is false. VS Code hides a list that
 * loses the focus, and the window loses it whenever another window takes the desktop's focus: another VS Code starting, a click
 * elsewhere. Hidden so halfway through a spec, the list took no command and no keystroke and fired no event any more, and a walk of
 * its rows failed with "the focus reaches row 3: not within 2 s" (BACKLOG INFRA-43) [executed 2026-11-30, VS Code 1.148.0]. Escape,
 * Enter and another input UI shown still hide it; `showHints` sets no `ignoreFocusOut` of its own, so the spec's value stays.
 */
function onVSCode(shown: Shown, progress: { on: boolean }, ignoreFocusOut = true): { deps: ShowHintsDeps; lists: vscode.QuickPick<Row>[] } {
  const lists: vscode.QuickPick<Row>[] = [];
  const deps: ShowHintsDeps = {
    createQuickPick: () => {
      const pick = vscode.window.createQuickPick<Row>();
      pick.ignoreFocusOut = ignoreFocusOut;
      lists.push(pick);
      return pick;
    },
    withProgress: async (task) => {
      progress.on = true;
      try {
        return await task();
      } finally {
        progress.on = false;
      }
    },
    showErrorMessage: (message) => {
      shown.errors.push(message);
    },
    showInformationMessage: (message) => {
      shown.information.push(message);
    },
  };
  return { deps, lists };
}

/**
 * For the `extra` of `revealing`, or spread over the `deps` of `onVSCode`: no progress of the spec's, so that the function runs its
 * default — the progress notification VS Code shows itself (BACKLOG P2-274). `??` reads the `undefined` as none given.
 */
const progressOfVSCode: ShowHintsDeps = { withProgress: undefined };

/** The options the function's default hands VS Code's `withProgress`: where the indicator is shown, its title, whether it can be cancelled. */
interface ProgressCall {
  location: unknown;
  title: string | undefined;
  cancellable: boolean | undefined;
}

/**
 * Runs `body` with VS Code's own `withProgress` wrapped: `calls` gets the options of each call, and VS Code's own function runs the
 * task. So a spec sees that the function's default asked for the indicator, and what came of the run under the one VS Code shows
 * itself — without it, a default that ran the task with no indicator at all reads the same (BACKLOG P2-274, the review's). `vscode.window`
 * takes the replacement, asserted here: it is neither frozen nor sealed (CLAUDE.md, Gotchas; `src/test/suite/defaultMessages.test.ts`
 * does the same for the two message functions). VS Code's own is put back in a `finally`, and that checked.
 */
async function progressOfVSCodeCounted<T>(body: (calls: ProgressCall[]) => Promise<T>): Promise<T> {
  const window = vscode.window as unknown as Record<'withProgress', unknown>;
  const original = window.withProgress as (this: unknown, ...args: unknown[]) => Thenable<unknown>;
  const calls: ProgressCall[] = [];
  window.withProgress = function (this: unknown, ...args: unknown[]): Thenable<unknown> {
    const [options] = args as [{ location: unknown; title?: string; cancellable?: boolean }];
    calls.push({ location: options.location, title: options.title, cancellable: options.cancellable });
    return original.apply(this, args);
  };
  try {
    assert.notStrictEqual(window.withProgress, original, 'vscode.window.withProgress was replaced');
    return await body(calls);
  } finally {
    window.withProgress = original;
    assert.strictEqual(window.withProgress, original, 'vscode.window.withProgress is VS Code\'s own again');
  }
}

/** A thrown value as text: an `Error` by its message, anything else as `String` prints it. */
const textOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));

/** The state of a run, read while its list may still be open: whether it settled — with how many hints, or by rejecting, and with what. */
interface Run {
  settled: boolean;
  revealed: number | undefined;
  rejected: boolean;
  /** What the run rejected with, when it did. */
  cause: unknown;
}

function track(run: Promise<number>): Run {
  const state: Run = { settled: false, revealed: undefined, rejected: false, cause: undefined };
  run.then(
    (revealed) => {
      state.revealed = revealed;
      state.settled = true;
    },
    (cause: unknown) => {
      state.rejected = true;
      state.cause = cause;
      state.settled = true;
    },
  );
  return state;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Resolves once `ready()` holds. Fails the test when it still does not 2 s later. */
async function until(ready: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400 && !ready(); i++) {
    await pause(5);
  }
  assert.ok(ready(), `${what}: not within 2 s`);
}

/** Enter on the focused row, and Escape: the workbench's own commands, which the keys' default bindings run in a quick input. */
function enter(): Thenable<unknown> {
  return vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
}
function escape(): Thenable<unknown> {
  return vscode.commands.executeCommand('workbench.action.closeQuickOpen');
}

/**
 * Why a run of `revealing()` came to no list, for its failure: what was shown and what LeetCode was asked, how many lists were
 * made, and whether the run ended (BACKLOG P2-82).
 */
function cameToNoList(shown: Shown, asked: Asked[], lists: readonly vscode.QuickPick<Row>[], state: Run): string {
  const run = state.settled ? (state.rejected ? `The run rejected: ${textOf(state.cause)}.` : `The run resolved with ${state.revealed}.`) : 'The run is still pending.';
  return `Shown: ${JSON.stringify(shown)}. Asked of LeetCode: ${JSON.stringify(asked)}. Lists made: ${lists.length}. ${run}`;
}

/**
 * Runs the function on a crawler that remembers Two Sum and answers `hints`, with whatever file is active and whatever `extra`
 * replaces, and resolves once the first hint is revealed: the list, what was asked and shown, and the state of the run. The spec
 * ends the run. The list is kept open when the focus leaves it unless `ignoreFocusOut` is false (`onVSCode`).
 *
 * When no list opens within 2 s, it fails with what was shown meanwhile (`cameToNoList`, BACKLOG P2-82).
 */
async function revealing(hints: readonly string[], extra: ShowHintsDeps = {}, ignoreFocusOut = true):
  Promise<{ pick: vscode.QuickPick<Row>; asked: Asked[]; shown: Shown; state: Run }> {
  const shown: Shown = { information: [], errors: [] };
  const asked: Asked[] = [];
  const progress = { on: false };
  const { deps, lists } = onVSCode(shown, progress, ignoreFocusOut);
  const state = track(showHints(await crawlerRememberingTwoSum(hints, asked, progress), { ...deps, ...extra }));
  const revealed = (): boolean => lists.length === 1 && lists[0].placeholder !== undefined;
  // The 2 s of `until`, in a loop of its own: the failure says what was shown once the wait is over, and `until` takes its text before
  for (let i = 0; i < 400 && !revealed(); i++) {
    await pause(5);
  }
  assert.ok(revealed(), `the first hint is revealed: not within 2 s. ${cameToNoList(shown, asked, lists, state)}`);
  return { pick: lists[0], asked, shown, state };
}

/** Presses Enter until `count` hints are revealed — all of them: the placeholder it waits for names `count` as the total. To stop short of the last, a spec waits for the placeholder itself. */
async function enterUntil(pick: vscode.QuickPick<Row>, count: number): Promise<void> {
  for (let revealed = 1; revealed < count; revealed++) {
    const next = revealed + 1;
    await enter();
    await until(() => pick.placeholder === `Hint ${next} of ${count}. Enter: ${next < count ? 'next hint' : 'close'}.`, `hint ${next} is revealed`);
  }
}

/** Waits for the run to end, and states that it resolved — not rejected — with `revealed` hints; a rejection is named in the failure. */
async function ended(state: Run, revealed: number): Promise<void> {
  await until(() => state.settled, 'the run ends');
  assert.deepStrictEqual([state.rejected, state.revealed], [false, revealed], state.rejected ? `the run rejected: ${textOf(state.cause)}` : undefined);
}

/**
 * Waits for the run to end, and states that it resolved — not rejected — with no hint revealed: a run that reports instead of
 * asking. Its failure says what was shown and asked of LeetCode when the run is still pending after 2 s — as one is that opened a
 * list and waits for it to be hidden (BACKLOG P2-381).
 */
async function endedWithNoList(state: Run, shown: Shown, asked: Asked[], lists: readonly vscode.QuickPick<Row>[]): Promise<void> {
  // The 2 s of `until`, in a loop of its own as `revealing` has it: the failure says what was shown and asked once the wait is over
  for (let i = 0; i < 400 && !state.settled; i++) {
    await pause(5);
  }
  assert.ok(state.settled, `the run ends with no list: not within 2 s. ${cameToNoList(shown, asked, lists, state)}`);
  assert.deepStrictEqual([state.rejected, state.revealed], [false, 0], state.rejected ? `the run rejected: ${textOf(state.cause)}` : undefined);
}

/** The label of the focused row; undefined when no row has the focus. */
const focusedLabel = (pick: vscode.QuickPick<Row>): string | undefined => pick.activeItems[0]?.label;

/**
 * The workbench's own "select next": the focus moves to the next listed row, and past the last back to the first. VS Code moves
 * it within a few milliseconds, and the move is waited for after it; before it nothing is waited: asked right after the move before, a
 * move took every time on 1.148.0 and on 1.74.0 (BACKLOG INFRA-60; CLAUDE.md, Gotchas). A new set of rows arriving after a move undoes
 * it; `listedRows` waits 150 ms once its rows are set, before its first move. Resolves with the label the focus came to.
 */
async function moveFocus(pick: vscode.QuickPick<Row>, what: string): Promise<string | undefined> {
  const before = focusedLabel(pick);
  await vscode.commands.executeCommand('workbench.action.quickOpenSelectNext');
  await until(() => focusedLabel(pick) !== undefined && focusedLabel(pick) !== before, what);
  return focusedLabel(pick);
}

/**
 * The labels of the rows as VS Code lists them, from the first row of those the function set. The 150 ms first are for the rows'
 * arrival: a move asked at once after rows are set is undone by it, the focus being put on the new rows' first a few milliseconds
 * on (BACKLOG INFRA-60). Once they have arrived, the focus is moved to that first row, wherever VS Code lists it, and then from
 * row to row as many times as there are rows. A row VS Code hides is never reached, so the last label comes round again in its place.
 */
async function listedRows(pick: vscode.QuickPick<Row>): Promise<string[]> {
  await pause(150);
  for (let moves = 0; moves < pick.items.length && focusedLabel(pick) !== pick.items[0].label; moves++) {
    await moveFocus(pick, 'the focus moves on');
  }
  const labels = [focusedLabel(pick)];
  for (let step = 1; step < pick.items.length; step++) {
    labels.push(await moveFocus(pick, `the focus reaches row ${step + 1}`));
  }
  return labels as string[];
}

/** An untitled document that holds `text`, shown so that it is the active editor: needs no workspace and writes nothing to disk. */
async function showDocument(text: string): Promise<vscode.TextEditor> {
  return vscode.window.showTextDocument(await openUntitled('python', text));
}

/**
 * An untitled document of `language` that holds `text`, shown so that it is the active editor: what the files of BACKLOG P2-290 are
 * opened by, in the language VS Code gives them. It is opened through `openUntitled`, which reads the document back (BACKLOG P2-201a).
 */
async function showDocumentIn(language: string, text: string): Promise<void> {
  const document = await openUntitled(language, text);
  await vscode.window.showTextDocument(document);
}

suite('Show Hints (BACKLOG P1-10g)', () => {
  // A failed test can leave the list open: the workbench's own close ends the run then. No dirty untitled editor is left open for later tests.
  teardown(async () => {
    await escape();
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  });

  test('the first hint is listed when the hints arrive, in rows under a title naming the problem; Enter reveals the next on top, and the list stays open; Escape ends it', async () => {
    const { pick, asked, shown, state } = await revealing(hints);
    let hides = 0;
    pick.onDidHide(() => {
      hides++;
    });

    // Under the progress indicator: `underProgress` was read while the request was on its way
    assert.deepStrictEqual(asked, [{ slug: 'two-sum', underProgress: true }]);
    assert.deepStrictEqual(pick.items, firstHint);
    assert.strictEqual(pick.title, 'Hints for two-sum');
    assert.strictEqual(pick.placeholder, 'Hint 1 of 3. Enter: next hint.');
    assert.deepStrictEqual(shown, { information: [], errors: [] });

    await enter();
    await until(() => pick.items.length === 3, 'the second hint is revealed');
    assert.deepStrictEqual(pick.items, [...secondHint, ...firstHint], 'the newest hint on top, the first below it');
    assert.strictEqual(pick.placeholder, 'Hint 2 of 3. Enter: next hint.');
    // The focus is on the first of the new rows, where Enter reveals the next: the focused row is the newest hint's first
    await until(() => pick.activeItems[0]?.label === secondHint[0].label, 'the focus is on the first row');
    assert.strictEqual(state.settled, false, 'the list stays open');

    // Escape: the workbench's command its key runs. The list is hidden and the run ends with what was revealed
    await escape();
    await ended(state, 2);
    assert.ok(hides >= 1, 'the list was hidden');
    assert.deepStrictEqual(shown, { information: [], errors: [] });
  });

  test('with every hint revealed, the rows are listed in the order of the text, the newest hint on top', async () => {
    const { pick, state } = await revealing(hints);
    await enterUntil(pick, hints.length);

    assert.deepStrictEqual(pick.items, everyRow);
    assert.deepStrictEqual(await listedRows(pick), labelsOf(everyRow));
    assert.strictEqual(pick.placeholder, 'Hint 3 of 3. Enter: close.');

    await escape();
    await ended(state, 3);
  });

  test('typed text that no row contains hides no row and moves none: every row is listed, in its order', async () => {
    const { pick, state } = await revealing(hints);
    await enterUntil(pick, hints.length);
    // VS Code hides the rows that do not match what is typed, unless they always show
    pick.value = 'zzzz';
    // VS Code filters on its own time, and the first read of the walk comes after it could
    await pause(200);

    assert.deepStrictEqual(await listedRows(pick), labelsOf(everyRow));

    await escape();
    await ended(state, 3);
  });

  // BACKLOG P2-82. The number of a hint is a row's `description`, and it is not text to match: typed, it moves no row. Measured first
  // [executed 2026-12-01, VS Code 1.74.0 and 1.148.0; the same on both]: the order is the same with `matchOnDescription` switched on in
  // the spec — it decides which rows are listed, and every row here always shows; the order follows a row's text alone —, so this spec
  // holds what the user sees and stays green with the two lines of `showHints` dropped. The next one holds those
  test('typed text that is a hint\'s number moves no row and hides none: every row is listed, in its order', async () => {
    const { pick, state } = await revealing(hints);
    await enterUntil(pick, hints.length);
    // What VS Code would match: the description of the second hint, that of the first, and the number alone
    for (const typed of ['Hint 2', 'Hint 1', '2']) {
      pick.value = typed;
      // VS Code filters on its own time, and the first read of the walk comes after it could
      await pause(200);
      assert.deepStrictEqual(await listedRows(pick), labelsOf(everyRow), `"${typed}" typed`);
    }

    await escape();
    await ended(state, 3);
  });

  // BACKLOG P2-82. The two lines of `showHints`, read on VS Code's own list: `matchOnDescription` and `matchOnDetail` are off there,
  // where a list VS Code makes with nothing set has them on [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]. The premise pins
  // VS Code's default on purpose: a VS Code that starts its lists with both off turns it red, and there the lines say what VS Code
  // does anyway. No row has a `detail`, so the second line is read here alone
  test("the list matches a row by its text alone: matchOnDescription and matchOnDetail are off, as a list VS Code makes has them on", async () => {
    const fresh = vscode.window.createQuickPick<Row>();
    assert.deepStrictEqual([fresh.matchOnDescription, fresh.matchOnDetail], [true, true], 'the premise: VS Code starts a list with both on');
    fresh.dispose();

    const { pick, state } = await revealing(hints);
    assert.deepStrictEqual([pick.matchOnDescription, pick.matchOnDetail], [false, false]);
    await escape();
    await ended(state, 1);
  });

  // BACKLOG P2-81. While text stands in the list, VS Code may list the rows in an order of its own — every row stays
  // listed (`alwaysShow`) —, and it is not "the rows that match first": `slow` sends its one row to the end. The two pin
  // VS Code's doing on purpose, as a KNOWN QUIRK tags the extension's own [executed 2026-12-01, VS Code 1.74.0 and
  // 1.148.0]: a VS Code that lists these rows in another order turns them red, and README's sentence is stale with it
  for (const [typed, order] of [
    ['the', [thirdHint[0], firstHint[0], firstHint[1], thirdHint[1], secondHint[0]]],
    ['slow', [thirdHint[0], thirdHint[1], firstHint[0], firstHint[1], secondHint[0]]],
  ] as const) {
    test(`typed text that some rows contain leaves the order to VS Code: with every hint revealed and "${typed}" typed`, async () => {
      const { pick, state } = await revealing(hints);
      await enterUntil(pick, hints.length);
      pick.value = typed;
      // VS Code filters on its own time, and the first read of the walk comes after it could
      await pause(200);

      assert.deepStrictEqual(await listedRows(pick), labelsOf(order));

      await escape();
      await ended(state, 3);
    });
  }

  // BACKLOG P2-81. A hint is revealed with the text typed cleared, so that it is on top with its rows together whatever
  // was typed. Under text standing, VS Code's order — that of the first spec above, which types `the` — would list the
  // second row of the newest hint behind two rows of the first [executed 2026-12-01, VS Code 1.74.0 and 1.148.0, the
  // list as it was before P2-81]
  test('Enter reveals the next hint with the text typed cleared: the order is back, the newest on top with its rows together', async () => {
    const { pick, state } = await revealing(hints);
    await enter();
    await until(() => pick.placeholder === 'Hint 2 of 3. Enter: next hint.', 'hint 2 is revealed');
    pick.value = 'the';
    await pause(200);
    assert.strictEqual(pick.value, 'the', 'the premise: text stands in the list when Enter is pressed');

    await enter();
    await until(() => pick.placeholder === 'Hint 3 of 3. Enter: close.', 'hint 3 is revealed');
    assert.strictEqual(pick.value, '', 'the text typed is cleared');
    // VS Code filters on its own time, and the first read of the walk comes after it could
    await pause(200);
    assert.deepStrictEqual(await listedRows(pick), labelsOf(everyRow));

    await escape();
    await ended(state, 3);
  });

  // Enter on the last hint: the third of three, and the only one
  for (const [count, answer] of [[3, hints], [1, [hints[1]]]] as const) {
    test(`Enter on the last hint closes the list: ${count} revealed`, async () => {
      const { pick, state } = await revealing(answer);
      let hides = 0;
      pick.onDidHide(() => {
        hides++;
      });
      await enterUntil(pick, count);

      assert.strictEqual(state.settled, false, 'the list is still open before Enter');
      await enter();
      await ended(state, count);
      assert.ok(hides >= 1, 'the list was hidden');
    });
  }

  test('another input UI opening closes the list: VS Code hides the one shown first, and the run ends with the hints revealed so far', async () => {
    const { state } = await revealing(hints);
    const other = vscode.window.createQuickPick<Row>();

    other.show();
    await ended(state, 1);
    other.dispose();
  });

  // BACKLOG P2-82. The list is disposed once it is hidden. What that is on VS Code's own QuickPick was measured first [executed
  // 2026-12-01, VS Code 1.74.0 and 1.148.0; the same on both]: a disposed list takes no listener any more — adding one and showing it
  // again throw nothing, and the listener is never called, not when the list shown again is hidden —, where a list that was only
  // hidden takes one: shown again and hidden, it is called. The control is a list of the spec's own, hidden as the function's list
  // was and not disposed: the list as it would be without `dispose()`. VS Code calls a listener more than once for one hiding at
  // times [executed 2026-12-01, 1.148.0: twice in thirteen sequences of a throwaway spec, three times in one and once in another],
  // so the control asks for at least one call, and the disposed list is read again once it has told
  test('the list is disposed once it is hidden: a listener added afterwards is never called, where a list only hidden calls it', async () => {
    const { pick, state } = await revealing(hints);
    await escape();
    await ended(state, 1);
    let hides = 0;
    pick.onDidHide(() => {
      hides++;
    });
    pick.show();
    await pause(300);
    await escape();
    // Nothing can be waited for here, so the wait is fixed: a list only hidden told within 300 ms on 1.148.0 [executed
    // 2026-12-01, a throwaway spec] and within this wait on both (the line's mutant, BACKLOG P2-82)
    await pause(500);
    assert.strictEqual(hides, 0, 'a disposed list calls no listener added after it');

    const control = vscode.window.createQuickPick<Row>();
    control.ignoreFocusOut = true;
    control.items = firstHint;
    control.show();
    await pause(300);
    await escape();
    let controlHides = 0;
    control.onDidHide(() => {
      controlHides++;
    });
    control.show();
    await pause(300);
    await escape();
    await until(() => controlHides > 0, 'a list only hidden, shown again and hidden, calls the listener added after the hide');
    // Read again once the control has told: the disposed list still called none after the positive was seen to be reachable
    assert.strictEqual(hides, 0, 'a disposed list calls no listener added after it, once the control has told too');
    control.dispose();
  });

  // VS Code hides a quick input that loses the focus, and nothing keeps this one open. That needs a window with the desktop's focus:
  // without it the focus cannot leave what the window does not have, and the list stays [executed 2026-11-30, VS Code 1.148.0:
  // an unattended run]. Such a run skips the spec rather than fail on a premise it cannot get — at the start, and since BACKLOG P2-377
  // at the end too: the focus may leave the window after that first reading, as another VS Code starting takes it, and the list then
  // stays with nothing wrong in it
  test('the focus leaving the list closes it', function (this: Mocha.Context) {
    if (!vscode.window.state.focused) {
      this.skip();
    }
    return (async () => {
      await showDocument('x = 1\n');
      // A list VS Code hides when the focus leaves it, as `showHints` makes one
      const { pick, state } = await revealing(hints, {}, false);
      // The list takes the focus on VS Code's own time, once it is shown
      await until(() => focusedLabel(pick) === firstHint[0].label, 'the first row has the focus');
      await pause(150);

      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      // The 2 s of `until`, in a loop of its own: a list that stays is pending, not red, where VS Code then says the window has not the
      // desktop's focus — the list is hidden first, as nothing else ends the run —; with the focus the window's, `ended` fails the spec
      // as before (BACKLOG P2-377)
      for (let i = 0; i < 400 && !state.settled; i++) {
        await pause(5);
      }
      if (!state.settled && !vscode.window.state.focused) {
        pick.hide();
        this.skip();
      }
      await ended(state, 1);
    })();
  });

  // The control of the lists the other specs make (BACKLOG INFRA-43): kept open when the focus leaves them, they stay listed where the
  // spec above sees a list hidden. Needs the desktop's focus for the same reason, and skips itself without it
  test("the specs' own lists stay open when the focus leaves them (ignoreFocusOut)", function (this: Mocha.Context) {
    if (!vscode.window.state.focused) {
      this.skip();
    }
    return (async () => {
      await showDocument('x = 1\n');
      const { pick, state } = await revealing(hints);
      let hides = 0;
      pick.onDidHide(() => {
        hides++;
      });
      await until(() => focusedLabel(pick) === firstHint[0].label, 'the first row has the focus');
      await pause(150);

      await vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup');
      // VS Code hides a list on its own time; the spec above sees it within this pause's length
      await pause(300);
      assert.deepStrictEqual([hides, state.settled], [0, false], 'the list is still open');
      // And still answers: Enter reveals the next hint
      await enter();
      await until(() => pick.placeholder === 'Hint 2 of 3. Enter: next hint.', 'hint 2 is revealed');

      await escape();
      await ended(state, 2);
    })();
  });

  test('a hint LeetCode sends blank shows by its count alone: no row of its own, and a list without rows when it is the only hint', async () => {
    const { pick, state } = await revealing(['Zebra moths fly at dusk.', '', 'A hash map finds the partner.']);
    await enter();
    await until(() => pick.placeholder === 'Hint 2 of 3. Enter: next hint.', 'the blank hint is revealed');
    assert.deepStrictEqual(pick.items, [{ label: 'Zebra moths fly at dusk.', description: 'Hint 1', alwaysShow: true }], 'the blank hint adds no row');
    assert.strictEqual(state.settled, false, 'the list stays open');
    await escape();
    await ended(state, 2);

    const alone = await revealing(['']);
    assert.deepStrictEqual(alone.pick.items, []);
    assert.strictEqual(alone.pick.placeholder, 'Hint 1 of 1. Enter: close.');
    await enter();
    await ended(alone.state, 1);
  });

  // The problem asked for, as the two commands of a link find it (P1-10d): the one the active file names, else the remembered one
  for (const [what, file, slug] of [
    ['as the extension wrote it', pascalsTriangleFile, 'pascals-triangle'],
    ['whose docstring is under imports, which gives no URL', `import os\n\n${pascalsTriangleFile}`, 'two-sum'],
    // BACKLOG P2-381: the fallback stands where the file has no `URL:` line at all, where a line naming no problem is reported (the next specs)
    ['whose docstring has no URL line', pascalsTriangleFile.replace(/^URL:.*\n/m, ''), 'two-sum'],
    ['no file open', undefined, 'two-sum'],
  ] as const) {
    test(`asks for the hints of "${slug}" with ${file === undefined ? what : `a file ${what}`}`, async () => {
      if (file !== undefined) {
        await showDocument(file);
      }
      assert.strictEqual(!!vscode.window.activeTextEditor, file !== undefined, 'the premise: a file is open, or none is');
      const { asked, state } = await revealing(hints);

      assert.deepStrictEqual(asked.map((request) => request.slug), [slug]);
      await escape();
      await ended(state, 1);
    });
  }

  /** BACKLOG P2-23, with P2-70a and P2-23b. A `URL:` line written by hand with `$(name)` in its address — the address, the slug it names and Pascal's Triangle's file holding it —, and an address that names no problem at all. */
  const withIconSyntax = 'https://leetcode.com/problems/pascals-triangle$(error)/';
  const withIconSlug = 'pascals-triangle$(error)';
  const fileWithIconSyntax = pascalsTriangleFile.replace(pascalsTriangle.url, withIconSyntax);

  // BACKLOG P2-23b, with P2-70a. A `URL:` line written by hand with `$(name)` in its address — what VS Code reads in the label of a row as an
  // icon, dropping the name from the text (CLAUDE.md, Gotchas) — names a slug with it in. The slug goes as it came to LeetCode, and as it came
  // into the title of the list, which VS Code shows as it came, reading no icon in a title (P2-23a's reading). A hint holding `$(…)` goes into
  // its row made harmless (`hintRows`, src/text/hints.ts). Up to P2-23b both went as they came, pinned by P2-70a as a known quirk; the row is
  // what is flipped
  test("with `$(…)` in the address of the active file's URL line, the slug goes as it came to LeetCode and into the title of the list, and a hint's `$(…)` into its row made harmless", async () => {
    await showDocument(fileWithIconSyntax);
    const revealed = await revealing(['Keep $(error) in mind.']);

    assert.deepStrictEqual(revealed.asked.map((request) => request.slug), [withIconSlug]);
    assert.strictEqual(revealed.pick.title, `Hints for ${withIconSlug}`);
    assert.deepStrictEqual(labelsOf(revealed.pick.items), [`Keep $${ZERO_WIDTH_SPACE}(error) in mind.`]);
    await escape();
    await ended(revealed.state, 1);
  });

  // BACKLOG P2-23b. The same slug in the message of a problem LeetCode lists no hints for, and an address that names no problem at all in the
  // message that reports its line (BACKLOG P2-381): both go to VS Code as they came, and that is what is shown — a notification's message is shown
  // as it came, VS Code reading no icon in it (P2-23a's reading, CLAUDE.md, Gotchas) —, so nothing is made harmless there. P2-70a pinned both
  // as a known quirk, unmeasured. In both LeetCode is asked for nothing, and no list opens
  test("with `$(…)` in the address of the active file's URL line, the slug goes as it came in the message of a problem LeetCode lists no hints for, and an address naming no problem as it came in the message that reports its line: VS Code shows a notification's message as it came (P2-23a's reading)", async () => {
    for (const [file, kind, slugs, message] of [
      [fileWithIconSyntax, 'information', [withIconSlug], `No hints to show: LeetCode lists none for the problem "${withIconSlug}".`],
      // The problem the crawler remembers is not asked for in its place
      [pascalsTriangleFile.replace(pascalsTriangle.url, 'https://leetcode.com/explore/card/$(error)/'), 'errors', [],
        'No LeetCode problem is named by the URL line of the active file: https://leetcode.com/explore/card/$(error)/. Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.'],
    ] as const) {
      await showDocument(file);
      const asked: Asked[] = [];
      const shown: Shown = { information: [], errors: [] };
      const { deps, lists } = onVSCode(shown, { on: false });

      assert.strictEqual(await showHints(await crawlerRememberingTwoSum([], asked, { on: false }), deps), 0);

      assert.deepStrictEqual(asked.map((request) => request.slug), slugs);
      assert.deepStrictEqual(shown, { information: kind === 'information' ? [message] : [], errors: kind === 'errors' ? [message] : [] });
      assert.deepStrictEqual(lists, []);
    }
  });

  // BACKLOG P2-67, P2-290. Up to P2-290 a Python docstring alone was read, and a file in another language's comments fell back on the
  // problem the crawler remembers — the hints of another problem, when another was fetched since. Since P2-290 the command reads
  // `problemUrl`, as the link commands do since P2-67. Pascal's Triangle in the file, Two Sum remembered
  test('asks for the hints of the problem of a file written in another language\'s comments, as the extension wrote it, before the problem the crawler remembers', async () => {
    for (const [language, slug] of otherLanguages) {
      const text = formatProblemContent({ ...pascalsTriangle, language: slug });
      await showDocumentIn(language, text);
      // The premise of what follows: the file shown is the active one, in its language and as it was written
      assert.strictEqual(vscode.window.activeTextEditor?.document.languageId, language);
      assert.strictEqual(vscode.window.activeTextEditor?.document.getText(), text);

      const { pick, asked, state } = await revealing(hints);
      assert.deepStrictEqual(asked.map((request) => request.slug), ['pascals-triangle'], language);
      assert.strictEqual(pick.title, 'Hints for pascals-triangle');
      await escape();
      await ended(state, 1);
    }
  });

  // BACKLOG P2-83. A `URL:` line written by hand as a contest page's address — a path stands before `problems/` — gave no slug up to P2-83,
  // and the command fell back on the problem the crawler remembers: the hints of another problem. The contest is made up: the slug after
  // the last `problems/` is what is read. Pascal's Triangle in the file, Two Sum remembered
  test('asks for the hints of the problem a file names through a contest page\'s address in its URL line, before the problem the crawler remembers', async () => {
    const address = 'https://leetcode.com/contest/weekly-contest-121/problems/pascals-triangle/';
    const file = pascalsTriangleFile.replace(pascalsTriangle.url, address);
    assert.strictEqual(problemUrl(file), address, 'the premise: the file names its problem through a contest page');
    await showDocument(file);
    const { pick, asked, state } = await revealing(hints);
    assert.deepStrictEqual(asked.map((request) => request.slug), ['pascals-triangle']);
    assert.strictEqual(pick.title, 'Hints for pascals-triangle');
    await escape();
    await ended(state, 1);
  });

  // BACKLOG P2-290. The same for a file in another language's comments whose comments name no problem: under code the reader finds none
  test('with a file written in another language\'s comments that names no problem — its comments are under imports —, it asks for the hints of the problem the crawler remembers', async () => {
    await showDocumentIn('java', `import java.util.*;\n\n${formatProblemContent({ ...pascalsTriangle, language: 'java' })}`);

    const { asked, state } = await revealing(hints);
    assert.deepStrictEqual(asked.map((request) => request.slug), ['two-sum']);
    await escape();
    await ended(state, 1);
  });

  // BACKLOG P2-381, a human's decision — as P2-110's for the examples commands. A `URL:` line whose address names no problem of LeetCode's
  // — an explore card's page, pasted into the line by hand; `problems/` with nothing after it — gave no slug, and the command fell back
  // on the problem the crawler remembers: the hints of another problem, under a list titled with its slug. Since P2-381 the line is
  // reported and LeetCode is asked for nothing. Read from the comments of each syntax named here as a problem's address is (P2-290).
  // Pascal's Triangle's file with another address in its line, Two Sum remembered. The file is written in the language's slug and opened
  // as VS Code gives that language's files (`otherLanguages`): `formatProblemContent` finds no row for an id of VS Code's and writes
  // a docstring in its fallback, so a file said to be of another language would hold one still (the review of P2-381)
  const exploreCard = 'https://leetcode.com/explore/interview/card/top-interview-questions-easy/127/arrays/546/';
  for (const [language, slug, address] of [
    ['python', 'python3', exploreCard],
    ['java', 'java', exploreCard],
    ['python', 'python3', 'https://leetcode.com/problems/'],
  ] as const) {
    test(`with a URL line whose address names no problem — "${address}" in ${language} — it says so: LeetCode is asked for nothing, the problem the crawler remembers is not used, no list opens and no hint is revealed`, async () => {
      const text = formatProblemContent({ ...pascalsTriangle, language: slug }).replace(pascalsTriangle.url, address);
      assert.strictEqual(problemUrl(text), address, 'the premise: the file names the address in its URL line');
      await showDocumentIn(language, text);
      assert.strictEqual(vscode.window.activeTextEditor?.document.getText(), text, 'the premise: the file is the active one, as it was written');
      const shown: Shown = { information: [], errors: [] };
      const asked: Asked[] = [];
      const { deps, lists } = onVSCode(shown, { on: false });
      const crawler = await crawlerRememberingTwoSum(hints, asked, { on: false });

      await endedWithNoList(track(showHints(crawler, deps)), shown, asked, lists);
      assert.deepStrictEqual(shown, {
        information: [],
        errors: [`No LeetCode problem is named by the URL line of the active file: ${address}. Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.`],
      });
      assert.deepStrictEqual(lists, []);
      assert.deepStrictEqual(asked, []);
    });
  }

  // BACKLOG P2-381, the review's. With no problem remembered the line is what is wrong all the same, and the message is the line's: the
  // other would say that no open file starts with the comments of a problem with its URL line, which this file does
  test('with a URL line whose address names no problem and no problem remembered, it says so by the same message: LeetCode is asked for nothing and no list opens', async () => {
    await showDocument(pascalsTriangleFile.replace(pascalsTriangle.url, exploreCard));
    const shown: Shown = { information: [], errors: [] };
    const asked: Asked[] = [];
    const { deps, lists } = onVSCode(shown, { on: false });

    await endedWithNoList(track(showHints(crawlerOnNothing(asked), deps)), shown, asked, lists);
    assert.deepStrictEqual(shown, {
      information: [],
      errors: [`No LeetCode problem is named by the URL line of the active file: ${exploreCard}. Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.`],
    });
    assert.deepStrictEqual(lists, []);
    assert.deepStrictEqual(asked, []);
  });

  // BACKLOG P2-389, found by P2-381. A `URL:` line that holds no address — `URL: see the contest page`, written by hand; one left empty —
  // read as no `URL:` line, and the command fell back on the problem the crawler remembers, as a line whose address names no problem did
  // before P2-381: another problem's hints, under a list titled with its slug. Since P2-389 the line is reported as P2-381 reports that
  // one, by the same message, which gives what the line holds; the two link commands read it as before, as no address (`problemUrl`: the
  // premise of each row). Each syntax named here, as P2-381's rows are; Pascal's Triangle's file with its line replaced, Two Sum remembered
  const lineMessageTail = 'Show Hints asks LeetCode for the hints of the problem that line names, and for no other: the problem fetched last is not used in its place. Fetch the problem into the file again, or correct the line.';
  for (const [language, slug, held, message] of [
    ['python', 'python3', 'see the contest page', `No LeetCode problem is named by the URL line of the active file: see the contest page. ${lineMessageTail}`],
    ['java', 'java', 'see the contest page', `No LeetCode problem is named by the URL line of the active file: see the contest page. ${lineMessageTail}`],
    // A line left empty gives nothing after the message's colon
    ['python', 'python3', '', `No LeetCode problem is named by the URL line of the active file. ${lineMessageTail}`],
  ] as const) {
    test(`with a URL line that holds no address — "${held}" in ${language} — it says so: LeetCode is asked for nothing, the problem the crawler remembers is not used, no list opens and no hint is revealed`, async () => {
      const text = formatProblemContent({ ...pascalsTriangle, language: slug }).replace(`URL: ${pascalsTriangle.url}`, `URL: ${held}`);
      assert.strictEqual(problemUrl(text), undefined, 'the premise: the two link commands read no address from the line, as from no line');
      await showDocumentIn(language, text);
      assert.strictEqual(vscode.window.activeTextEditor?.document.getText(), text, 'the premise: the file is the active one, as it was written');
      const shown: Shown = { information: [], errors: [] };
      const asked: Asked[] = [];
      const { deps, lists } = onVSCode(shown, { on: false });
      const crawler = await crawlerRememberingTwoSum(hints, asked, { on: false });

      await endedWithNoList(track(showHints(crawler, deps)), shown, asked, lists);
      assert.deepStrictEqual(shown, { information: [], errors: [message] });
      assert.deepStrictEqual(lists, []);
      assert.deepStrictEqual(asked, []);
    });
  }

  // BACKLOG P2-389, as P2-381's above: with no problem remembered the line is what is wrong all the same, and the message is the line's
  test('with a URL line that holds no address and no problem remembered, it says so by the same message: LeetCode is asked for nothing and no list opens', async () => {
    await showDocument(pascalsTriangleFile.replace(`URL: ${pascalsTriangle.url}`, 'URL: see the contest page'));
    const shown: Shown = { information: [], errors: [] };
    const asked: Asked[] = [];
    const { deps, lists } = onVSCode(shown, { on: false });

    await endedWithNoList(track(showHints(crawlerOnNothing(asked), deps)), shown, asked, lists);
    assert.deepStrictEqual(shown, {
      information: [],
      errors: [`No LeetCode problem is named by the URL line of the active file: see the contest page. ${lineMessageTail}`],
    });
    assert.deepStrictEqual(lists, []);
    assert.deepStrictEqual(asked, []);
  });

  test('reads the editor it is given in place of the active one', async () => {
    // The active file names no problem and the crawler remembers Two Sum: Pascal's Triangle can come from the editor given alone
    await showDocument('x = 1\n');
    const { asked, state } = await revealing(hints, { activeEditor: () => ({ document: { getText: () => pascalsTriangleFile } }) });

    assert.deepStrictEqual(asked.map((request) => request.slug), ['pascals-triangle']);
    await escape();
    await ended(state, 1);
  });

  test('with no problem named by a file or remembered, it says so: LeetCode is asked for nothing, no list opens and no hint is revealed', async () => {
    await showDocument('x = 1\n');
    const shown: Shown = { information: [], errors: [] };
    const asked: Asked[] = [];
    const { deps, lists } = onVSCode(shown, { on: false });

    assert.strictEqual(await showHints(crawlerOnNothing(asked), deps), 0);
    assert.deepStrictEqual(shown, {
      information: [],
      errors: ['No problem found to show hints for. No open file starts with the comments of a problem with its URL line, and no problem was fetched since the extension was loaded. Fetch a problem, or open such a file.'],
    });
    assert.deepStrictEqual(lists, []);
    assert.deepStrictEqual(asked, []);
  });

  // BACKLOG P2-73. LeetCode sends a hint as HTML — in Two Sum's second hint, as captured, three names stand in <code> tags —, and up to
  // P2-73 the list showed the tags themselves. The crawler hands the hints over as text, as it does the description. LeetCode's captured
  // answer is what the transport resolves with, whole
  test("shows LeetCode's captured hints of Two Sum as text: the words of the code, not its tags", async () => {
    const html = (captured('live-hints-two-sum.json') as { data: { question: { hints: string[] } } }).data.question.hints;
    assert.strictEqual(html.length, 3, 'the premise: the capture holds three hints');
    assert.ok(html[1].includes('<code>'), 'the premise: the second hint holds code tags');
    const crawler = new LeetCodeCrawler({ transport: async (query) => (query.includes('hints') ? captured('live-hints-two-sum.json') : { data: { question: twoSumQuestion } }) });
    await crawler.fetchProblem(1, 'Two Sum', 'two-sum');
    const shown: Shown = { information: [], errors: [] };
    const { deps, lists } = onVSCode(shown, { on: false });
    const state = track(showHints(crawler, deps));
    await until(() => lists.length === 1 && lists[0].placeholder !== undefined, 'the first hint is revealed');

    const pick = lists[0];
    assert.strictEqual(pick.title, 'Hints for two-sum');
    assert.deepStrictEqual(shown, { information: [], errors: [] });
    assert.deepStrictEqual(pick.items, rowsOf(twoSumHintsAsText, 1));
    await enterUntil(pick, 3);
    assert.deepStrictEqual(pick.items, rowsOf(twoSumHintsAsText, 3));
    assert.ok(labelsOf(pick.items).every((label) => !/[<&>]/.test(label)), 'no tag and no entity in a row');

    await escape();
    await ended(state, 3);
  });

  // A problem LeetCode lists no hints for, a Premium-only problem, and a failed request: `Error: ` with the cause, as the crawler words it
  // (P1-10e, P2-73)
  for (const [what, answer, errors] of [
    ['a problem without hints', [], []],
    // [captured 2026-11-30, live-hints-meeting-rooms.json] `hints` null is how LeetCode answers a Premium-only problem (BACKLOG P2-73)
    ['a Premium-only problem, which LeetCode answers with null hints', { hints: null }, ['Error: "two-sum" is a LeetCode Premium problem: its hints are only available to subscribers.']],
    ['a problem LeetCode no longer has', null, [`Error: LeetCode has no problem "two-sum". It may have been removed or renamed.`]],
    ['a transport that cannot be reached', unreachable, ['Error: Could not reach LeetCode (Network Error). Check your internet connection, then try again.']],
  ] as const) {
    test(`with ${what}, it says so, opens no list and resolves with no hint revealed`, async () => {
      const shown: Shown = { information: [], errors: [] };
      const asked: Asked[] = [];
      const { deps, lists } = onVSCode(shown, { on: false });
      const crawler = await crawlerRememberingTwoSum(answer, asked, { on: false });

      assert.strictEqual(await showHints(crawler, deps), 0);
      assert.deepStrictEqual(shown, {
        information: errors.length === 0 ? ['No hints to show: LeetCode lists none for the problem "two-sum".'] : [],
        errors: [...errors],
      });
      assert.deepStrictEqual(lists, []);
    });
  }

  // BACKLOG P2-82. The helper of these specs: a run that opens no list fails its spec with what was shown. Here the path of a problem
  // LeetCode lists no hints for: its message, and that the run ended with 0 and no list made. A spec that comes to such a run by
  // mistake said "the first hint is revealed: not within 2 s" and nothing of the message
  test('a run that opens no list fails the spec with what was shown (revealing(), the helper of these specs)', async () => {
    const failure = await revealing([]).then(() => '', (error: unknown) => (error instanceof Error ? error.message : String(error)));

    assert.notStrictEqual(failure, '', 'the helper failed');
    for (const part of [
      'the first hint is revealed: not within 2 s.',
      'Shown: {"information":["No hints to show: LeetCode lists none for the problem \\"two-sum\\"."],"errors":[]}',
      'Asked of LeetCode: [{"slug":"two-sum","underProgress":true}]',
      'Lists made: 0.',
      'The run resolved with 0.',
    ]) {
      assert.ok(failure.includes(part), `"${part}" is in the failure, which read: ${failure}`);
    }
  });

  // The command, as the Command Palette runs it (P1-10h). That package.json contributes it is src/test/unit/settings.test.ts's
  test('is registered under its id, which the Command Palette runs', async () => {
    await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
    const registered = await vscode.commands.getCommands();

    assert.ok(registered.includes('leetcode.showHints'), `Command leetcode.showHints missing from ${registered.length} registered commands`);
  });

  test('it is showHints the command runs, with the deps it is given: the first hint is revealed under the progress indicator, and it resolves with how many were revealed', async () => {
    const shown: Shown = { information: [], errors: [] };
    const asked: Asked[] = [];
    const progress = { on: false };
    const { deps, lists } = onVSCode(shown, progress);
    const state = track(showHintsCommand(await crawlerRememberingTwoSum(hints, asked, progress), deps));
    await until(() => lists.length === 1 && lists[0].placeholder !== undefined, 'the first hint is revealed');

    assert.deepStrictEqual(asked, [{ slug: 'two-sum', underProgress: true }]);
    assert.deepStrictEqual(lists[0].items, firstHint);
    await escape();
    await ended(state, 1);
    assert.deepStrictEqual(shown, { information: [], errors: [] });
  });

  // What makes `showHints` reject is the progress indicator and the making of the list; a failed request it reports itself. With the
  // defaults both are VS Code's own, which the two specs below run. A command that rejects tells the user nothing, so the command
  // reports the cause as `Error: …` and resolves: README's row for a message of VS Code's names the command for it (BACKLOG P2-274).
  // The progress indicator is asked before LeetCode is and the list after LeetCode answered: the task never ran under an indicator that
  // rejects, so LeetCode was asked for nothing, where the list that cannot be made comes after one request. A rejection by a value
  // that is not an `Error` is printed as `String` prints it (`causeOf`)
  const rejections: readonly [what: string, rejecting: ShowHintsDeps, requests: number, message: string][] = [
    ['the progress indicator rejects', { withProgress: async () => { throw new Error('The progress indicator is not available'); } }, 0, 'The progress indicator is not available'],
    ['the progress indicator rejects by a value that is not an Error', { withProgress: () => Promise.reject('The progress indicator is not available') }, 0, 'The progress indicator is not available'],
    ['the list cannot be made', { createQuickPick: () => { throw new Error('The list could not be made'); } }, 1, 'The list could not be made'],
  ];
  for (const [what, rejecting, requests, message] of rejections) {
    test(`when ${what}, the command reports VS Code's message, opens no list and resolves with no hint revealed`, async () => {
      const shown: Shown = { information: [], errors: [] };
      const asked: Asked[] = [];
      // One `progress` for the deps and for the crawler: what a request reads of the indicator while it is on its way is the deps'
      const progress = { on: false };
      const { deps, lists } = onVSCode(shown, progress);
      const crawler = await crawlerRememberingTwoSum(hints, asked, progress);

      assert.strictEqual(await showHintsCommand(crawler, { ...deps, ...rejecting }), 0);
      assert.deepStrictEqual(shown, { information: [], errors: [`Error: ${message}`] });
      // Under the progress indicator of these deps, which hands the task on, the one request was
      assert.deepStrictEqual(asked, requests === 0 ? [] : [{ slug: 'two-sum', underProgress: true }]);
      assert.deepStrictEqual(lists, []);
    });
  }

  // BACKLOG P2-274. With the defaults, what can make `showHints` reject is VS Code's own. These two run the function under the
  // progress notification VS Code shows itself — no `withProgress` is given (`progressOfVSCode`) —, on both paths a run takes once
  // LeetCode is asked: a failed request, which the task reports itself, and hints, which the list reveals. Neither rejected [executed
  // 2026-12-01 on VS Code 1.148.0 and 2026-12-02 on 1.74.0]. That it was VS Code's own indicator the default asked for is read
  // (`progressOfVSCodeCounted`): one call, for the notification. The list is still one the spec made (`onVSCode`), kept open when
  // the focus leaves it. What no run shows is that VS Code's notification cannot reject on a path no spec takes
  test("under VS Code's own progress notification, a failed request is reported by the task and the run resolves: nothing is rejected and no list opens", async () => {
    const shown: Shown = { information: [], errors: [] };
    const asked: Asked[] = [];
    const { deps, lists } = onVSCode(shown, { on: false });
    const crawler = await crawlerRememberingTwoSum(unreachable, asked, { on: false });

    const calls = await progressOfVSCodeCounted(async (calls) => {
      // The function itself, not the command: a rejection of the indicator's would come to the spec, where the command would report it
      await ended(track(showHints(crawler, { ...deps, ...progressOfVSCode })), 0);
      return calls;
    });
    assert.deepStrictEqual(calls, [{ location: vscode.ProgressLocation.Notification, title: 'Fetching hints from LeetCode...', cancellable: false }]);
    assert.deepStrictEqual(shown, {
      information: [],
      errors: ['Error: Could not reach LeetCode (Network Error). Check your internet connection, then try again.'],
    });
    // LeetCode was asked — a failure that may pass is tried three times, so once or more
    assert.deepStrictEqual([...new Set(asked.map((request) => request.slug))], ['two-sum']);
    assert.deepStrictEqual(lists, []);
  });

  test("under VS Code's own progress notification, the first hint is revealed in VS Code's list, and the run ends when the list is hidden", async () => {
    const { pick, shown, state, calls } = await progressOfVSCodeCounted(async (calls) => ({ ...(await revealing(hints, progressOfVSCode)), calls }));

    assert.deepStrictEqual(calls, [{ location: vscode.ProgressLocation.Notification, title: 'Fetching hints from LeetCode...', cancellable: false }]);
    assert.deepStrictEqual(pick.items, firstHint);
    await escape();
    await ended(state, 1);
    assert.deepStrictEqual(shown, { information: [], errors: [] });
  });
});
