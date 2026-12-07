<p align="center">
  <img src="leetcode.png" alt="LeetCode Logo" width="128" height="128">
  <h1 align="center">🧩 LeetCode Problem Fetcher</h1>
  <p align="center">
    <strong>Bring any LeetCode problem into your editor in a few keystrokes</strong>
  </p>
  <p align="center">
    <a href="https://marketplace.visualstudio.com/items?itemName=nas03.leetcode-problem-fetcher">
      <img src="https://img.shields.io/visual-studio-marketplace/v/nas03.leetcode-problem-fetcher?color=blue&label=VS%20Code%20Marketplace" alt="VS Code Marketplace">
    </a>
    <a href="https://marketplace.visualstudio.com/items?itemName=nas03.leetcode-problem-fetcher">
      <img src="https://img.shields.io/visual-studio-marketplace/d/nas03.leetcode-problem-fetcher?color=green" alt="Downloads">
    </a>
    <a href="https://github.com/nas03/leetcode-extension/blob/main/LICENSE">
      <img src="https://img.shields.io/github/license/nas03/leetcode-extension" alt="License">
    </a>
  </p>
</p>

---

Search for a LeetCode problem by its number or its name, press Enter, and the problem's description and starter code
appear in your file — ready for you to start solving. Works in VS Code and Cursor, in Python, Java, C++, JavaScript and
15 more languages.

## Install

1. Open the Extensions view in VS Code (`Ctrl+Shift+X`, or `Cmd+Shift+X` on Mac).
2. Search for **LeetCode Problem Fetcher** and click **Install**.

That's it — no account or sign-in needed.

## Get started in 30 seconds

1. Open a file — or create one — in the language you want to solve in, for example `solution.py`.
2. Press `Ctrl+Alt+J`, let go, then press `Ctrl+L` (on Mac: `Option+Cmd+J`, then `Cmd+L`).
   You can also open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run **LeetCode: Fetch Problem**.
3. Type a problem number like `1`, or part of its name like `two sum`.
4. Press Enter on the problem you want.

The problem appears at the top of your file, followed by LeetCode's starter code. Write your solution below it.

## Finding a problem

| Type this | To find |
| --- | --- |
| `1` | problem number 1 |
| `two sum` | problems whose name has those words |
| `1. two sum` | number and name together |
| `e: tree` | easy problems with "tree" in the name (`m:` for medium, `h:` for hard) |

**Favourites:** click the ☆ next to a problem in the list to star it. Your starred problems show up first, before you
type anything.

The first search of the day takes a moment while the extension downloads LeetCode's problem list. After that, searches
are instant.

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and type **LeetCode** to see them all, or use the shortcuts.
Each shortcut is two key presses: press the first, let go, then press the second.

| Command | What it does | Windows / Linux | Mac |
| --- | --- | --- | --- |
| **LeetCode: Fetch Problem** | Search for a problem and put it in the current file | `Ctrl+Alt+J` `Ctrl+L` | `Option+Cmd+J` `Cmd+L` |
| **LeetCode: Fetch Daily Problem** | Put today's daily challenge in the current file | `Ctrl+Alt+J` `Ctrl+D` | `Option+Cmd+J` `Cmd+D` |
| **LeetCode: New Problem File** | Search for a problem and create a new file for it | `Ctrl+Alt+J` `Ctrl+N` | `Option+Cmd+J` `Cmd+N` |
| **LeetCode: Show Hints** | Show the problem's hints, one at a time | `Ctrl+Alt+J` `Ctrl+I` | `Option+Cmd+J` `Cmd+I` |
| **LeetCode: Run Examples** | Run your Python solution on the problem's examples | `Ctrl+Alt+J` `Ctrl+E` | `Option+Cmd+J` `Cmd+E` |
| **LeetCode: Debug Examples** | Run the examples with the debugger, stopping at your breakpoints | `Ctrl+Alt+J` `Ctrl+G` | `Option+Cmd+J` `Cmd+G` |
| **LeetCode: Open Problem in Browser** | Open the problem's page on leetcode.com | `Ctrl+Alt+J` `Ctrl+O` | `Option+Cmd+J` `Cmd+O` |
| **LeetCode: Copy Problem Link** | Copy the problem's link | `Ctrl+Alt+J` `Ctrl+C` | `Option+Cmd+J` `Cmd+C` |
| **LeetCode: Refresh Problem List** | Download LeetCode's latest problem list now | `Ctrl+Alt+J` `Ctrl+R` | `Option+Cmd+J` `Cmd+R` |

You can also click **LeetCode** in the status bar at the bottom of the window to fetch a problem.

## Test your solution (Python)

1. Fetch a problem into a Python file and write your solution.
2. Save the file and run **LeetCode: Run Examples**.
3. The results open in the Output panel: `PASS` or `FAIL` for each example, with what your code returned.

To step through your code, set a breakpoint and run **LeetCode: Debug Examples** instead. This needs Microsoft's
**Python** extension; the extension offers to install it if it is missing.

## Settings

Open Settings (`Ctrl+,` / `Cmd+,`) and search for **leetcode**. The ones you are most likely to change:

| Setting | What it does |
| --- | --- |
| **Language** | The language problems are written in. By default it follows the file you have open. |
| **Insert Position** | Put the problem at the top of the file (default) or where your cursor is. |
| **Workspace Folder** | Where **New Problem File** creates files. By default, a `leetcode` folder in your project. |
| **Keep Examples** | Keep the examples in the problem description. Off by default. |
| **Show Header** | Show the title, number, difficulty and link above the description. On by default. |
| **Make Runnable** | Add what a Python file needs to run on its own, with the examples ready to call. Off by default. |

## Having trouble?

- **"No active editor found"** — open or create a file first, then run the command again.
- **The search shows an error** — check your internet connection, then run **LeetCode: Refresh Problem List**.
- **A shortcut does nothing** — another extension may use the same keys. Run the command from the Command Palette instead.
- **A Premium problem won't load** — LeetCode only shares Premium problems with subscribers, so the extension can't fetch them.

For every message the extension can show and what to do about it, see the
[full reference](https://github.com/nas03/leetcode-extension/blob/main/docs/REFERENCE.md#-troubleshooting).

## More

- [Full reference](https://github.com/nas03/leetcode-extension/blob/main/docs/REFERENCE.md) — every command and setting in
  detail, how the extension works, and how to build it yourself.
- [What's new](CHANGELOG.md)
- [MIT License](LICENSE)
