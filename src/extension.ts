import * as vscode from 'vscode';
import { registerFetchDailyProblem } from './daily';
import { registerFetchProblem } from './pickProblem';
import { registerNewProblemFile } from './newFile';
import { LeetCodeCrawler } from './leetcodeCrawler';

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

export function activate(context: vscode.ExtensionContext) {
    console.log('LeetCode Extension is now active!');

    // One crawler for as long as the extension is active, for every command: what one of them fetched or found in
    // a search, another answers from its cache
    const crawler = new LeetCodeCrawler({ keepExamples, showHeader });
    context.subscriptions.push(registerFetchProblem(crawler));
    context.subscriptions.push(registerFetchDailyProblem(crawler));
    context.subscriptions.push(registerNewProblemFile(crawler));
}

export function deactivate() {}

