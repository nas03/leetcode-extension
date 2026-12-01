/**
 * The list the commands' seam `pickProblem` works on in the suite, made by the test instead of VS Code's QuickPick (BACKLOG P2-44):
 * what the command sets, and what the test can make the user do with it. One list for `pickProblem.test.ts`, `newFile.test.ts` and, as
 * the base of its `TypedList`, `acceptance.test.ts` (BACKLOG P2-273).
 * A module of its own, not a spec file, so that `src/test/suite/index.ts` does not load it: a spec file imported by another would
 * have mocha register its suites twice.
 */
import * as vscode from 'vscode';
import type { ProblemList } from '../../pickProblem';

/** The list the command works on: what the command sets, and what the test can make the user do with it. */
export class FakeList implements ProblemList {
    placeholder = '';
    matchOnDescription = true;
    matchOnDetail = true;
    busy = false;
    items: readonly vscode.QuickPickItem[] = [];
    selectedItems: readonly vscode.QuickPickItem[] = [];
    shown = 0;
    disposed = 0;
    protected readonly typed: ((value: string) => void)[] = [];
    protected readonly accepted: (() => void)[] = [];
    private readonly hidden: (() => void)[] = [];

    show(): void {
        this.shown++;
    }

    dispose(): void {
        this.disposed++;
    }

    onDidChangeValue(listener: (value: string) => unknown): vscode.Disposable {
        this.typed.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    onDidAccept(listener: () => unknown): vscode.Disposable {
        this.accepted.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    onDidHide(listener: () => unknown): vscode.Disposable {
        this.hidden.push(listener);
        return new vscode.Disposable(() => undefined);
    }

    /** The user types `value`: the command hears the change. */
    type(value: string): void {
        this.typed.forEach((listener) => listener(value));
    }

    /** The user presses Enter: on `row`, or on the first row when none is given. */
    pick(row?: vscode.QuickPickItem): void {
        this.selectedItems = row === undefined ? this.items.slice(0, 1) : [row];
        this.accepted.forEach((listener) => listener());
    }

    /** The user presses Escape. */
    escape(): void {
        this.hidden.forEach((listener) => listener());
    }
}
