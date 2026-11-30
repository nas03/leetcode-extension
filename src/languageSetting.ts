// The setting `leetcode.language` as a command reads it (BACKLOG P1-1d): the language a problem is written in, by LeetCode's slug,
// or `auto`, which leaves the choice to the language of the file the problem goes into. The choice is `problemLanguage`'s
// (src/text/languages.ts). The crawler does not read the setting: a command reads it when the command runs, chooses, and asks the
// crawler for the language by its slug, as `fetchProblem(number, name, titleSlug, language)` takes it (P1-1c).
import * as vscode from 'vscode';

/**
 * The value VS Code holds for `leetcode.language`: a language's slug, `auto` (the default), or, from a settings.json that holds
 * another type, anything else, which `problemLanguage` reads as `auto`. Read when a command runs, so that a changed setting
 * applies to the next run of it. Each command that reads the setting takes a reader as a dependency (`deps.languageSetting`)
 * and falls back to this one.
 */
export function languageSetting(): unknown {
  // A configuration object obtained at the read: one obtained earlier does not see a change made since (CLAUDE.md, Gotchas)
  return vscode.workspace.getConfiguration('leetcode').get<unknown>('language');
}
