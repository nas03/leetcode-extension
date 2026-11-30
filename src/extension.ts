import * as vscode from 'vscode';
import { registerFetchDailyProblem } from './daily';
import { registerFetchProblem, useFavourites } from './pickProblem';
import { syncFavourites } from './favourites';
import { registerNewProblemFile } from './newFile';
import { registerRefreshProblemList } from './refreshList';
import { registerCopyProblemLink, registerOpenProblemInBrowser } from './problemLink';
import { registerShowHints } from './showHints';
import { registerDebugExamples } from './debugExamples';
import { registerRunExamples } from './runExamples';
import { createFetchStatusBarItem } from './statusBar';
import { cacheTtlMinutesOf, LeetCodeCrawler, requestTimeoutSecondsOf } from './leetcodeCrawler';

/**
 * The setting `leetcode.keepExamples`: on, the examples of a problem stay in its description. The crawler every
 * command shares reads it here, each time it fetches a problem, so that a changed setting applies to the next fetch.
 */
export function keepExamples(): boolean {
    // Only a boolean `true` turns it on: a value of another type in settings.json is not one the setting declares
    return vscode.workspace.getConfiguration('leetcode').get<unknown>('keepExamples', false) === true;
}

/**
 * The setting `leetcode.showHeader`: on (the default), the docstring starts with the problem's header — its title,
 * its number and difficulty, its topics and its URL on LeetCode. The crawler every command shares reads it here, each
 * time it fetches a problem, so that a changed setting applies to the next fetch.
 */
export function showHeader(): boolean {
    // Only a boolean `false` turns it off: a value of another type in settings.json is not one the setting declares,
    // so the default stays
    return vscode.workspace.getConfiguration('leetcode').get<unknown>('showHeader', true) !== false;
}

/**
 * The setting `leetcode.makeRunnable`: on, the Python3 starter code a command inserts runs as it is — a typing import above
 * it, `pass` in every body LeetCode left empty under a one-line `def` or `class`, and a main block with a call of the
 * method for each example of the problem (`src/text/runnable.ts`). The crawler every command shares reads it here, each time
 * it fetches a problem, so that a changed setting applies to the next fetch.
 */
export function makeRunnable(): boolean {
    // Only a boolean `true` turns it on: a value of another type in settings.json is not one the setting declares
    return vscode.workspace.getConfiguration('leetcode').get<unknown>('makeRunnable', false) === true;
}

/**
 * The setting `leetcode.cacheTtlMinutes` (BACKLOG P1-8a): for how many minutes a fetched problem is served from the crawler's
 * cache before LeetCode is asked again; 0 asks LeetCode every time. The crawler every command shares reads it here, each time a
 * cached problem could be served, so that a changed setting applies at once — to the problems cached already too.
 */
export function cacheTtlMinutes(): number {
    // A value the setting does not declare — a negative number, a string — leaves the default (`cacheTtlMinutesOf`)
    return cacheTtlMinutesOf(vscode.workspace.getConfiguration('leetcode').get<unknown>('cacheTtlMinutes'));
}

/**
 * The setting `leetcode.requestTimeoutSeconds` (BACKLOG P1-14): after how many seconds a request LeetCode has not answered is
 * given up, and reported as "LeetCode did not answer in time". The crawler every command shares reads it here at every request,
 * so that a changed setting applies to the next one.
 */
export function requestTimeoutSeconds(): number {
    // A value the setting does not declare — 0, a negative number, a string — leaves the default (`requestTimeoutSecondsOf`)
    return requestTimeoutSecondsOf(vscode.workspace.getConfiguration('leetcode').get<unknown>('requestTimeoutSeconds'));
}

// This extension's `globalState` as VS Code gave it to `activate`: where the one crawler keeps the problem list from
// one activation to the next (BACKLOG P0-10c). Kept here because a test cannot be given a context — VS Code calls
// `activate` for the extension and `run` for the suite (src/test/suite/problemList.test.ts) —, so the suite reads
// the store of the real activation from here to run a crawler of its own on it.
let globalStateOf: vscode.Memento | undefined;

/** This extension's `globalState`: where the problem list is kept from one activation to the next. `undefined` until `activate` ran. */
export function globalState(): vscode.Memento | undefined {
    return globalStateOf;
}

// The status-bar item `activate` made (BACKLOG P1-8b), kept for the suite as `globalStateOf` is: VS Code lists no
// extension's status-bar items, so the suite reads this one from here.
let statusBarItemOf: vscode.StatusBarItem | undefined;

/** The status-bar item that runs "LeetCode: Fetch Problem". `undefined` until `activate` ran. */
export function statusBarItem(): vscode.StatusBarItem | undefined {
    return statusBarItemOf;
}

// VS Code runs out/extension.js, the bundle esbuild writes (BACKLOG P2-1): it holds its own copy of every module, so what
// `activate` stored in another module is read by the suite from here, not from that module's out/*.js, which no command uses.
export { favouritesStore } from './pickProblem';

export function activate(context: vscode.ExtensionContext) {
    console.log('LeetCode Extension is now active!');

    // One crawler for as long as the extension is active, for every command: what one of them fetched, another answers
    // from its cache, and every search runs over the one problem list
    const listStore = context.globalState;
    globalStateOf = listStore;
    const crawler = new LeetCodeCrawler({ keepExamples, showHeader, makeRunnable, cacheTtlMinutes, requestTimeoutSeconds, listStore });
    context.subscriptions.push(registerFetchProblem(crawler));
    context.subscriptions.push(registerFetchDailyProblem(crawler));
    context.subscriptions.push(registerNewProblemFile(crawler));
    context.subscriptions.push(registerRefreshProblemList(crawler));
    context.subscriptions.push(registerOpenProblemInBrowser(crawler));
    context.subscriptions.push(registerCopyProblemLink(crawler));
    context.subscriptions.push(registerShowHints(crawler));
    // The favourites the list of "LeetCode: Fetch Problem" and "LeetCode: New Problem File" stars, kept from one activation to the
    // next (BACKLOG P1-6)
    useFavourites(context.globalState);
    // On the user's other machines too, through Settings Sync (BACKLOG P2-121)
    syncFavourites(context.globalState);
    context.subscriptions.push(registerRunExamples(crawler));
    context.subscriptions.push(registerDebugExamples(crawler));

    // Disposed with the extension, as the commands are
    const fetchItem = createFetchStatusBarItem();
    statusBarItemOf = fetchItem;
    context.subscriptions.push(fetchItem);
}

export function deactivate() {}

