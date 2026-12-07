// What a command does once it has a problem, picked or looked up as today's challenge: fetch the problem,
// format it and insert it into an editor — at the top of its document, or where the cursor is, as the setting
// `leetcode.insertPosition` says (src/insertPosition.ts; BACKLOG P1-4a); where the document holds the comments
// the extension wrote for that problem already, in their place (BACKLOG P1-4b). The fetch is injected, and so is
// everything the seam shows (progress, messages) and the setting it reads: a test drives it with a fake fetch
// and reads what it would have shown, without reaching LeetCode.
import * as vscode from 'vscode';
import type { LeetCodeProblem } from './leetcodeCrawler';
import { documentLines, insertion, insertPosition, lineAfter } from './insertPosition';
import { otherLanguageNote } from './text/languages';
import { formatProblemComments, formatProblemContent, problemComments } from './text/python';

/**
 * The problem the user picked: LeetCode's number, its title and LeetCode's own slug — the one the search returned, which
 * a file of the problem's own is named after (`solutionFileName`), so a pick cannot be without one.
 */
export interface ProblemSelection {
  problemNumber: number;
  problemName: string;
  titleSlug: string;
}

/** A task that reports its progress, as VS Code passes one to `window.withProgress`. */
export type ProgressTask = (progress: vscode.Progress<{ increment?: number; message?: string }>) => Promise<void>;

/** What `fetchAndInsert` needs from the rest of the extension. The UI functions default to VS Code's own. */
export interface FetchAndInsertDeps<TProblem = ProblemSelection> {
  /**
   * Fetches the problem to insert: the one that was picked, or whichever `problem` otherwise stands for.
   * Rejects when LeetCode cannot provide it.
   */
  fetchProblem(problem: TProblem): Promise<LeetCodeProblem>;
  /**
   * Runs `task` under a progress indicator and settles when it is done. Default: VS Code's progress notification.
   * `Thenable` is what VS Code's `withProgress` returns, so a fake can hand the task straight to it.
   */
  withProgress?(task: ProgressTask): Thenable<void>;
  /** Reads the setting `leetcode.insertPosition`, as VS Code holds it. Default: `insertPositionSetting`. */
  insertPositionSetting?(): unknown;
  /** Default: `vscode.window.showErrorMessage`. */
  showErrorMessage?(message: string): unknown;
  /** Default: `vscode.window.showInformationMessage`. */
  showInformationMessage?(message: string): unknown;
  /**
   * Runs between the seam's read of the document and its edit — the place is chosen, nothing is written yet —, before each of the seam's
   * two attempts (BACKLOG P2-188). The seam awaits nothing of it: what it returns is dropped, and the edit follows in the same turn of
   * the extension host. For the suite alone (BACKLOG P2-181): an edit of the document started here at once goes out before the seam's,
   * and the seam's is then refused — it resolves `false` and inserts nothing, and the seam reads the document again for its second
   * attempt [executed 2026-12-01, VS Code 1.74.0 and 1.148.0]. No command gives it.
   */
  beforeEdit?(): void;
}

/**
 * The value VS Code holds for `leetcode.insertPosition`: `top` (the default), `cursor`, or, from a settings.json that holds
 * another type, anything else, which `insertPosition` reads as `top` (src/insertPosition.ts; BACKLOG P1-4a). `fetchAndInsert`
 * reads it when the problem is inserted, so that a changed setting applies to the next problem. A command that hands the seam a
 * reader of its own gives it as `deps.insertPositionSetting`; without one, this one is read.
 */
export function insertPositionSetting(): unknown {
    // A configuration object obtained at the read: one obtained earlier does not see a change made since (CLAUDE.md, Gotchas)
    return vscode.workspace.getConfiguration('leetcode').get<unknown>('insertPosition');
}

/**
 * Shown when there is no editor to insert into: by `fetchAndInsert` when it is given none, and by a command
 * that reads the editor before it has anything done.
 */
export const noEditorMessage = 'No active editor found. Please open a file first.';

/**
 * Whether `document` is an Output channel's: one shown in the Output panel — any extension's channel, Tasks among them. While one has the focus, VS Code
 * calls its editor the active one — a document of the scheme `output`, in the language `Log`, among the visible editors with no column —, and it cannot
 * hold the problem: an edit of it resolves `true` and leaves its text as it was, so a success message would speak of a problem that is not there
 * [executed 2026-12-04, VS Code 1.74.0 and 1.149.0]; so does the channel's document shown as a text editor, by `showTextDocument` of its URI
 * [executed the same day, 1.74.0]. Told by the scheme alone: `Log` is the language of a `.log` file on disk too. Other editors that are
 * no file's — a notebook cell's — are left alone: whether they hold the problem was not measured (BACKLOG P2-454); the accessible buffer of a terminal is
 * `isTerminalBuffer`'s (BACKLOG P2-58).
 */
export function isOutputChannel(document: { readonly uri: { readonly scheme: string } }): boolean {
    return document.uri.scheme === 'output';
}

/**
 * Shown when the editor active as the command ran shows an Output channel (BACKLOG P2-42): by `fetchAndInsert` and by each command that reads the editor
 * before it has anything done, before anything is fetched — as `noEditorMessage` is when there is no editor at all.
 */
export const outputPanelMessage = 'The Output panel cannot hold the problem. Click into a file, then run the command again.';

/**
 * Whether `document` is the accessible buffer of a terminal: once `Terminal: Focus Accessible Buffer` has focused it, VS Code calls it the active editor —
 * a document of the scheme `accessible-view`, in the language `terminal`, holding what the terminal printed — and it stays so after its terminal is
 * disposed and after every editor is closed [executed 2026-11-30, VS Code 1.148.0; 2026-12-03, 1.149.0; CLAUDE.md, Gotchas]. It is no file of the user's:
 * the insert commands refuse it before LeetCode is asked, and the link commands and Show Hints read it as no editor (BACKLOG P2-58). Told by the scheme
 * alone; what else VS Code shows under it was not read. VS Code 1.74.0 has no command that focuses such a buffer.
 */
export function isTerminalBuffer(document: { readonly uri: { readonly scheme: string } }): boolean {
    return document.uri.scheme === 'accessible-view';
}

/**
 * The active editor as the link commands and Show Hints read it: `editor`, or `undefined` where its document is the terminal's accessible buffer
 * (`isTerminalBuffer`) — which those commands then take for no editor, falling back on the problem fetched last as with no file open (BACKLOG P2-58).
 */
export function editorOfAFile<TEditor extends { readonly document: { readonly uri: { readonly scheme: string } } }>(editor: TEditor | undefined): TEditor | undefined {
    return editor !== undefined && isTerminalBuffer(editor.document) ? undefined : editor;
}

/**
 * Shown when the editor active as the command ran is the terminal's accessible buffer (BACKLOG P2-58): by `fetchAndInsert` and by each insert command that reads
 * the editor before it has anything done, before anything is fetched — as `outputPanelMessage` is for an Output channel.
 */
export const terminalBufferMessage = "The terminal's accessible buffer cannot hold the problem. Click into a file, then run the command again.";

/**
 * Shown when the editor did not take the problem, although LeetCode gave it — its document was closed meanwhile, or changed before
 * each of the seam's two edits (BACKLOG P2-188: a first refusal is tried once more). It names the editor as the commands read it: the
 * file that was active when the command ran.
 */
const editRejectedMessage = 'Could not insert the problem: the file that was active when you ran the command did not take it. Open that file and run the command again.';

/**
 * The column of a group whose tab shows `document` as a text editor — VS Code's active group when it is one of them, else the first —:
 * whether the user still has it open, and where. `undefined` when no tab does. A diff editor's tab is not one: a file open in a diff editor
 * alone is `diffTabOf`'s (BACKLOG P2-197).
 */
function textTabColumn(document: vscode.TextDocument): vscode.ViewColumn | undefined {
  const uri = document.uri.toString();
  const holding = vscode.window.tabGroups.all.filter((group) => group.tabs.some((tab) =>
    tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri));
  return (holding.find((group) => isActiveGroup(group.viewColumn)) ?? holding[0])?.viewColumn;
}

/** A diff editor's tab as `diffShownAgain` asks VS Code for it: its two URIs, its label and the group it is in. */
interface DiffTab {
  original: vscode.Uri;
  modified: vscode.Uri;
  label: string;
  viewColumn: vscode.ViewColumn;
}

/**
 * The tab that holds `document` as a side of a diff editor — either side, as P2-198's decision counts them —: for a file no text editor's
 * tab shows, one the user has open in a diff editor alone (P2-197); and for a side of no column a command ran in, whatever text tab holds
 * the file too (P2-433). The first such tab of any group: of two diffs of one file, the one the command ran in is not told apart.
 * `undefined` when none does.
 */
function diffTabOf(document: vscode.TextDocument): DiffTab | undefined {
  const uri = document.uri.toString();
  for (const group of vscode.window.tabGroups.all) {
    for (const tab of group.tabs) {
      const input = tab.input;
      if (input instanceof vscode.TabInputTextDiff && (input.original.toString() === uri || input.modified.toString() === uri)) {
        return { original: input.original, modified: input.modified, label: tab.label, viewColumn: group.viewColumn };
      }
    }
  }
  return undefined;
}

/**
 * Whether the group of `viewColumn` is VS Code's active one (`tabGroups.activeTabGroup`): what tells the seam to take the focus when it shows
 * a file again there (BACKLOG P2-191, a human's decision — one rule with P2-185 and P2-190: a file shown again in front of its own group takes
 * the focus whatever had it). VS Code's active editor does not tell it: with a view that is no text editor in front of the group — the Settings
 * UI, a Markdown preview, an image preview — `activeTextEditor` is `undefined`, and with a notebook a cell's editor of no column, while the
 * active group is the file's [executed 2026-12-03, VS Code 1.74.0 and 1.149.0; P2-191's record]. With the focus in a file of another group,
 * that group is the active one (P2-180). Not told apart: the focus moved on to the terminal or a QuickPick, where the group stays the active
 * one — the focus is taken there as well (P2-190, a human's decision).
 */
function isActiveGroup(viewColumn: vscode.ViewColumn | undefined): boolean {
  return vscode.window.tabGroups.activeTabGroup.viewColumn === viewColumn;
}

/**
 * The editor of the file's side once the diff editor it is open in alone is shown again (BACKLOG P2-197, a human's decision: a diff's tab
 * that holds the file counts as the file being open, and the seam shows that diff again and inserts into the file's side). Shown again by
 * VS Code's own command `vscode.diff`, with the diff's two URIs and its label, in the group its tab is in — read from the tab, as a side's
 * `viewColumn` is `undefined` —: [executed 2026-12-03, VS Code 1.74.0 and 1.149.0, a file on disk] the diff's one tab is shown in front of
 * that group, no second one opens, and the side is among the visible editors when the command answers — as an editor of its own, not the
 * one the command read. The focus as for a text editor shown again, the diff's group standing for the file's (`isActiveGroup`): taken when
 * that group is VS Code's active one, whatever had the focus in it, else not (P2-185, P2-180, P2-190, P2-191). `undefined` when no diff
 * editor holds the document, when VS Code does not show it again, and when the command is refused.
 */
async function diffShownAgain(editor: vscode.TextEditor): Promise<vscode.TextEditor | undefined> {
  const diff = diffTabOf(editor.document);
  if (diff === undefined) {
    return undefined;
  }
  // `Thenable` has no `catch`
  return vscode.commands.executeCommand('vscode.diff', diff.original, diff.modified, diff.label, {
    viewColumn: diff.viewColumn,
    preserveFocus: !isActiveGroup(diff.viewColumn),
  }).then(() => vscode.window.visibleTextEditors.find((visible) => visible.document === editor.document), () => undefined);
}

/**
 * Shows again the notebook a cell's `document` belongs to, in front of the group its tab is in, where another file was shown over it meanwhile
 * (BACKLOG P2-469, a human's decision: as a text file switched away from is shown again, P2-41, P2-185) — by VS Code's command `vscode.open` of
 * the notebook's URI in that group, with the focus when that group is VS Code's active one (`isActiveGroup`). VS Code keeps the cell's editor
 * among the visible editors with its notebook hidden [executed 2026-12-06, VS Code 1.74.0 and 1.149.0; GOTCHAS.md], so without this the problem
 * went into the hidden cell, and on 1.149.0 the notebook stayed behind the other file. Nothing is done for a document that is no notebook
 * cell's, for a notebook a notebook editor shows, and for one no tab holds; a refused command is let be — the cell takes the problem as before.
 */
async function notebookShownAgain(document: vscode.TextDocument): Promise<void> {
  if (document.uri.scheme !== 'vscode-notebook-cell') {
    return;
  }
  const notebook = vscode.workspace.notebookDocuments.find((open) => open.getCells().some((cell) => cell.document === document));
  if (notebook === undefined) {
    return;
  }
  const uri = notebook.uri.toString();
  if (vscode.window.visibleNotebookEditors.some((visible) => visible.notebook.uri.toString() === uri)) {
    return;
  }
  const group = vscode.window.tabGroups.all.find((candidate) => candidate.tabs.some((tab) =>
    tab.input instanceof vscode.TabInputNotebook && tab.input.uri.toString() === uri));
  if (group === undefined) {
    return;
  }
  // `Thenable` has no `catch`
  await vscode.commands.executeCommand('vscode.open', notebook.uri, { viewColumn: group.viewColumn, preserveFocus: !isActiveGroup(group.viewColumn) })
    .then(() => undefined, () => undefined);
}

/**
 * The editor to insert into once LeetCode has answered (BACKLOG P2-41, P2-180): `editor` while it is visible; when another file was shown in
 * its group meanwhile — VS Code then calls the editor closed and refuses an edit to it, though its document is still open — the
 * editor that shows that document elsewhere — in another group, or as a side of a diff editor in front of its own: either side, by a
 * human's decision (P2-186 the modified side, P2-198 the original side as well) —; else the editor that shows it again, in front,
 * in the group it was
 * in — with the focus when that group is VS Code's active one, whatever had the focus in it, else without taking it (P2-185, P2-180, P2-191) —;
 * undefined when the document was closed, or when VS Code does not show it again. Still open is both:
 * `vscode.workspace.textDocuments` holds the document — it holds a hidden one and no
 * longer a closed untitled one [executed 2026-11-29, VS Code 1.74.0 and 1.148.0] — and a tab shows it: a text editor's, or a
 * diff editor's that holds the document as either side, which is then what is shown again, in the group its tab is in (`diffShownAgain`;
 * BACKLOG P2-197, a human's decision). The tab is asked too because
 * VS Code may keep the document of a file on disk after its tab was closed, and such a file is not opened again.
 */
async function editorShowing(editor: vscode.TextEditor): Promise<vscode.TextEditor | undefined> {
  await notebookShownAgain(editor.document);
  if (vscode.window.visibleTextEditors.includes(editor)) {
    return editor;
  }
  // Shown in another group meanwhile, or as either side of a diff editor (P2-186 and P2-198, a human's decisions: the edit lands in the
  // file's own document): that editor takes the problem, and nothing is brought to the front of the group it was in (P2-180)
  const visibleElsewhere = vscode.window.visibleTextEditors.find((visible) => visible.document === editor.document);
  if (visibleElsewhere !== undefined) {
    return visibleElsewhere;
  }
  if (!vscode.workspace.textDocuments.includes(editor.document)) {
    return undefined;
  }
  const tabColumn = textTabColumn(editor.document);
  // Open in a diff editor alone, hidden behind another file of its group (BACKLOG P2-197, a human's decision): the diff is shown again and
  // its side takes the problem, or no diff editor holds the document and nothing does. So too where the command ran in a side of a diff —
  // an editor of no column — that is open still, whether or not a text tab holds the file as well (BACKLOG P2-433, a human's decision: the
  // user left the file there): up to it the text tab was shown again, in front of its group, and the diff stayed hidden [executed
  // 2026-12-03, VS Code 1.74.0 and 1.149.0, the diff and the text tab in one group]
  if (tabColumn === undefined || (editor.viewColumn === undefined && diffTabOf(editor.document) !== undefined)) {
    return diffShownAgain(editor);
  }
  // Shown again in front of its own group, over what is in front there, with the focus when that group is VS Code's active one, whatever
  // had the focus in it (`isActiveGroup`): a key typed afterwards goes into the file with the problem, as before P2-180 (P2-185, P2-190 and
  // P2-191, a human's decisions) — over a file of the group, a view that is no text editor (the Settings UI, a Markdown preview, an image
  // preview) and a notebook alike. With the focus in another group it is not taken, and keys typed go on going where they were going (P2-180).
  // An editor of no column — a side of a diff editor the command ran in, the diff closed meanwhile — is shown again in the group of its text
  // tab (BACKLOG P2-415, a decision): its own column handed on, `undefined`, was VS Code's active column, which opened a second tab of the
  // file there, and no focus was taken where the group was the active one, so a key typed afterwards went into no file [executed 2026-12-03,
  // VS Code 1.74.0 and 1.149.0]
  const column = editor.viewColumn ?? tabColumn;
  // `Thenable` has no `catch`
  return vscode.window.showTextDocument(editor.document, { viewColumn: column, preserveFocus: !isActiveGroup(column) })
    .then((shown) => shown, () => undefined);
}

/**
 * Fetch the problem — the one that was picked, or the one the given fetch looks up — and insert it, as the
 * description in the comments of its language (a Python docstring for Python3) followed by its starter code, into
 * `editor`: the editor a command read when it ran. Where in its document is the setting `leetcode.insertPosition`'s
 * (`insertion`, src/insertPosition.ts): above the first line, or by the cursor. Where the document holds the comments the
 * extension wrote for this problem already (`problemComments`, src/text/python.ts), the description takes their place
 * instead: the code under it stays, the starter is not written again, and the message says so (BACKLOG P1-4b). Which
 * language that is, is the fetch's: the command chose one before and asks the crawler for it — and the problem comes in it, or,
 * LeetCode having no starter in it, in the one language sharing the file that LeetCode offers (BACKLOG P2-60) — and the message says
 * so where the two differ (BACKLOG P2-301). A missing editor is reported
 * before anything is fetched, and so is one showing an Output channel, which cannot hold the problem (BACKLOG P2-42). A file that is read-only on disk is
 * left as VS Code has it: it takes the problem as it takes typed text, and the save is VS Code's to refuse. When another file was shown in front of the editor's while LeetCode answered, the problem goes into the
 * editor that shows its document: the one in another group when the document is shown there — as either side of a diff editor too, in
 * that group or in the file's own (P2-186, P2-198) —, else the one that shows it again in its
 * own group, in front — the diff editor it is open in alone, where that is so (P2-197), and the diff the command ran in, open still (P2-433) —: with the focus when that group is VS Code's active one, otherwise without taking it (`editorShowing`;
 * BACKLOG P2-41, P2-180, P2-185, P2-191). An edit VS Code refuses — the document changed between the seam's read and it, by a keystroke —
 * is tried once more on the document as it is then, the place read anew (BACKLOG P2-188) — unless the first would have replaced the comments
 * and the second would not, when nothing is written (BACKLOG P2-203). A failed fetch is reported as an error message,
 * and so is a document closed meanwhile and an edit refused twice or not tried again; nothing is inserted then. Once the problem is
 * in, the cursor stands on the line after it, at the line's start, wherever it was (BACKLOG P2-90, a human's decision; `lineAfter`,
 * src/insertPosition.ts), and the view follows it as little as VS Code scrolls (P2-430); of a replaced description the cursor is left
 * where VS Code puts it.
 */
export async function fetchAndInsert<TProblem>(
  editor: vscode.TextEditor | undefined,
  problem: TProblem,
  deps: FetchAndInsertDeps<TProblem>,
): Promise<void> {
  const withProgress = deps.withProgress ?? ((task: ProgressTask) =>
    vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Fetching LeetCode problem...', cancellable: false }, task));
  const showErrorMessage = deps.showErrorMessage ?? ((message: string) => vscode.window.showErrorMessage(message));
  const showInformationMessage = deps.showInformationMessage ?? ((message: string) => vscode.window.showInformationMessage(message));

  // Before anything is fetched: with no editor to insert into, there is nothing to ask LeetCode for — none at all, or an Output channel shown as the
  // active editor, which cannot hold the problem (BACKLOG P2-42)
  if (!editor) {
    showErrorMessage(noEditorMessage);
    return;
  }
  if (isOutputChannel(editor.document)) {
    showErrorMessage(outputPanelMessage);
    return;
  }
  // The terminal's accessible buffer focused, which is no file of the user's (BACKLOG P2-58)
  if (isTerminalBuffer(editor.document)) {
    showErrorMessage(terminalBufferMessage);
    return;
  }

  await withProgress(async (progress) => {
    try {
      progress.report({ increment: 0, message: 'Connecting to LeetCode...' });

      const fetched = await deps.fetchProblem(problem);

      progress.report({ increment: 50, message: 'Problem fetched, inserting into editor...' });

      // Built before the edit, so that a formatting error is reported as itself. `edit` resolves `false` when the
      // document changed after the edit was built, and rejects when the editor is closed — VS Code calls a hidden
      // editor a closed one, which is why one switched away from is shown again first. Nothing is inserted then, and a
      // success message would say otherwise. (`Thenable` has no `catch`.)
      const text = formatProblemContent(fetched);

      // Two attempts (BACKLOG P2-188, a human's decision). VS Code refuses an edit built on a document changed since it was read —
      // something typed between the seam's read and its edit —: it resolves `false` and inserts nothing. The seam then tries once more,
      // on the document as it is then: the file is looked for again, the place is read anew, and the comments are replaced and the starter
      // not written again by the same rules — save where the first attempt would have replaced the comments and the second would not:
      // nothing is written then (P2-203). A second refusal is reported, as a file that is gone is.
      let outcome: 'inserted' | 'replaced' | 'refused' = 'refused';
      // Whether the first attempt would have replaced the comments: the second then writes only where it replaces them too (P2-203)
      let firstReplaces = false;
      for (let attempt = 0; attempt < 2 && outcome === 'refused'; attempt++) {
        // The document read when the command ran, in front again if another file was shown in its place meanwhile (P2-41): with the focus
        // when its own group is VS Code's active one — from the terminal, a QuickPick and a view that is no text editor too (P2-190,
        // P2-191) —, else without taking it (P2-180, P2-185)
        const target = await editorShowing(editor);
        if (target === undefined) {
          break;
        }

        // The setting and the place are read here, once LeetCode has answered and not when the command ran: the text goes by the
        // cursor the user sees then, wherever it was moved to meanwhile, and by the document as it is then — on the second attempt as it
        // is by then. The editor itself was read before (P0-9c)
        const { document, selection } = target;
        const lines = documentLines(document.getText());
        // The comments the extension wrote for this problem at the start of the document, when it holds them: where the text would
        // go there, they are replaced and the starter is not written again (P1-4b)
        const place = insertion(
            insertPosition((deps.insertPositionSetting ?? insertPositionSetting)()),
            lines,
            selection.active,
            // The comments the extension wrote for this problem at the start of the document, when it holds them: where the text would
            // go there, they are replaced and the starter is not written again (P1-4b)
            problemComments(fetched, lines));
        // The edit that replaces them, built before the edit is made as the text was: the new comments, from the block's first line to its last
        const replacement = place.replacesThrough === undefined ? undefined : {
            range: new vscode.Range(place.line, place.character, place.replacesThrough, lines[place.replacesThrough].length),
            text: formatProblemComments(fetched),
        };
        // The first attempt would have replaced the comments and the second would not — they are no longer at the document's start, a line
        // typed above them; or, at `cursor`, a line break typed at the end of their last line has the cursor under them —: by the same rules
        // the second attempt would put the whole problem in a second time, starter included, above the user's solution. It writes nothing
        // then, and the refusal is reported, as before P2-188 (BACKLOG P2-203, a human's decision)
        if (attempt === 0) {
            firstReplaces = replacement !== undefined;
        } else if (firstReplaces && replacement === undefined) {
            break;
        }

        // The suite's step between the read and the edit (P2-181), before each attempt. Nothing awaits from here to the edit, which
        // follows in the same turn
        deps.beforeEdit?.();

        const inserted = await target.edit((editBuilder) => {
            if (replacement === undefined) {
                editBuilder.insert(new vscode.Position(place.line, place.character), (place.lineBreakBefore ? '\n' : '') + text);
            } else {
                editBuilder.replace(replacement.range, replacement.text);
            }
        }).then((applied) => applied, () => false);
        if (inserted) {
            outcome = replacement === undefined ? 'inserted' : 'replaced';
            // The cursor follows the problem (BACKLOG P2-90, a human's decision): once the problem is in, the cursor stands on the line after it, at
            // the line's start, on the editor that took it — wherever the cursor was. Left to VS Code it stays on the line it was on: above the
            // problem, at `cursor`, when the problem went below that line [executed 2026-12-03, VS Code 1.149.0]. Of a replaced description the
            // cursor is left where VS Code puts it: the user's solution is under it, and the cursor is where they write it
            if (replacement === undefined) {
                const after = lineAfter(place, text);
                target.selection = new vscode.Selection(after, 0, after, 0);
                // A cursor set through the API scrolls nothing (GOTCHAS.md): the view follows it, as little as VS Code scrolls — a view that
                // shows the line already does not move (BACKLOG P2-430, a human's decision)
                target.revealRange(new vscode.Range(after, 0, after, 0), vscode.TextEditorRevealType.Default);
            }
        }
      }
      if (outcome === 'refused') {
        showErrorMessage(editRejectedMessage);
        return;
      }

      progress.report({ increment: 100, message: 'Done!' });

      // BACKLOG P2-301. Of a problem that came in another language than the one asked for (BACKLOG P2-60), the message says so: the starter
      // alone did before. Of a replaced description too: its comments are the other language's as much as the starter is. The insert's
      // message ends in no full stop, so one is put before the note; the other message's own closes it when there is no note
      const otherLanguage = otherLanguageNote(fetched);
      const said = otherLanguage === '' ? '' : `. ${otherLanguage}.`;
      showInformationMessage(outcome === 'inserted'
          ? `Successfully fetched problem: ${fetched.title} (${fetched.difficulty})${said}`
          : `Replaced the description of ${fetched.title} (${fetched.difficulty}). The code below it is unchanged, and the starter code was not written again${said === '' ? '.' : said}`);
    } catch (error) {
      showErrorMessage(`Error: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
}
