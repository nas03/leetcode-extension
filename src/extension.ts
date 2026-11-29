import * as vscode from 'vscode';
import { registerFetchDailyProblem } from './daily';
import { fetchAndInsert, ProblemSelection } from './fetchAndInsert';
import { LeetCodeCrawler } from './leetcodeCrawler';

/**
 * The setting `leetcode.keepExamples`: on, the examples of a problem stay in its description. Every crawler the
 * commands use reads it here, each time it fetches a problem, so that a changed setting applies to the next fetch.
 */
export function keepExamples(): boolean {
    // Only a boolean `true` turns it on: a value of another type in settings.json is not one the setting declares
    return vscode.workspace.getConfiguration('leetcode').get<unknown>('keepExamples', false) === true;
}

export function activate(context: vscode.ExtensionContext) {
    console.log('LeetCode Extension is now active!');

    const disposable = vscode.commands.registerCommand('leetcode.fetchProblem', async () => {
        const crawler = new LeetCodeCrawler({ keepExamples });
        
        // Use QuickPick with dynamic search
        const quickPick = vscode.window.createQuickPick();
        quickPick.placeholder = 'Type problem number, title, or "number. title" (e.g., "1. Two Sum")';
        quickPick.matchOnDescription = false;
        quickPick.matchOnDetail = false;
        
        let searchTimeout: NodeJS.Timeout | undefined;
        const searchDelay = 300; // Debounce delay in ms

        quickPick.onDidChangeValue(async (value) => {
            if (searchTimeout) {
                clearTimeout(searchTimeout);
            }

            if (!value || value.trim().length === 0) {
                quickPick.items = [];
                return;
            }

            quickPick.busy = true;
            
            searchTimeout = setTimeout(async () => {
                try {
                    const problems = await crawler.searchProblems(value, 10);
                    // Pad problem numbers so alphabetical sort = numerical sort
                    // e.g., "0001. Two Sum", "0010. Regular Expression"
                    quickPick.items = problems.map(p => ({
                        label: `${p.questionId.padStart(4, '0')}. ${p.title}`,
                        description: `Difficulty: ${p.difficulty}`,
                        detail: p.titleSlug,
                        problemNumber: parseInt(p.questionId),
                        problemName: p.title,
                        titleSlug: p.titleSlug
                    }));
                } catch (error: any) {
                    vscode.window.showErrorMessage(`Search error: ${error.message}`);
                    quickPick.items = [];
                } finally {
                    quickPick.busy = false;
                }
            }, searchDelay);
        });

        // Show initial empty state
        quickPick.items = [];
        quickPick.show();

        const selected = await new Promise<ProblemSelection | undefined>((resolve) => {
            quickPick.onDidAccept(() => {
                const item = quickPick.selectedItems[0];
                if (item && 'problemNumber' in item && 'problemName' in item) {
                    resolve({
                        problemNumber: item.problemNumber as number,
                        problemName: item.problemName as string,
                        titleSlug: 'titleSlug' in item ? item.titleSlug as string : undefined
                    });
                } else {
                    resolve(undefined);
                }
            });

            quickPick.onDidHide(() => {
                resolve(undefined);
            });
        });

        quickPick.dispose();

        if (!selected) {
            return;
        }

        await fetchAndInsert(() => vscode.window.activeTextEditor, selected, {
            fetchProblem: problem => crawler.fetchProblem(problem.problemNumber, problem.problemName, problem.titleSlug)
        });
    });

    context.subscriptions.push(disposable);

    context.subscriptions.push(registerFetchDailyProblem(new LeetCodeCrawler({ keepExamples })));
}

export function deactivate() {}

