<p align="center">
  <img src="leetcode.png" alt="LeetCode Logo" width="128" height="128">
  <h1 align="center">🧩 LeetCode Problem Fetcher</h1>
  <p align="center">
    <strong>Instantly fetch LeetCode problems into your editor with smart autocomplete</strong>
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
  <p align="center">
    <a href="#installation">Installation</a> •
    <a href="#features">Features</a> •
    <a href="#usage">Usage</a> •
    <a href="#demo">Demo</a> •
    <a href="#development">Development</a>
  </p>
</p>

---

A powerful Cursor/VS Code extension that automatically fetches LeetCode problem descriptions and Python3 starter code, then inserts them directly into your editor as clean, readable docstrings.

## ✨ Features

| Feature | Description |
|---------|-------------|
| 🔍 **Smart Autocomplete** | Type a number prefix and see all matching problems (e.g., "8" → 8, 80, 81, 82...) |
| 📝 **Clean Docstrings** | Problem descriptions formatted as Python triple-quote docstrings |
| 💻 **Starter Code** | Automatically includes the default Python3 code template |
| 🌳 **Auto-Uncomment Classes** | `TreeNode`, `ListNode`, etc. are automatically uncommented and ready to use |
| 🎯 **Prefix Search** | Search by problem number, title, or "number. title" format |
| 🚀 **Fast & Cached** | Uses LeetCode's GraphQL API with 5-minute caching for instant repeated searches |
| ✂️ **No Examples Clutter** | Automatically removes verbose example sections |
| 📅 **Daily Challenge** | `LeetCode: Fetch Daily Problem` inserts the problem LeetCode features today, without a search |

## 🚀 Usage

### Keyboard Shortcut

| Platform | Shortcut |
|----------|----------|
| **Mac** | `Option+Cmd+J Cmd+L` |
| **Windows/Linux** | `Ctrl+Alt+J Ctrl+L` |

Each is a chord: press the first pair, release it, then press the second while the status bar reads
"Waiting for second key of chord".

**Changed from `Cmd+D Cmd+L` / `Ctrl+D Ctrl+L`**, the default up to version 1.0.4. While this extension was installed,
`Cmd+D` / `Ctrl+D` no longer added the next occurrence to the selection, in any editor: VS Code gives an extension's
chord priority over its own command for the same first key. (Confirmed on macOS with VS Code 1.148.0. `Ctrl+D` is the
same command in VS Code's default Windows/Linux keybindings; there this was not measured.) The new Mac first key,
`Option+Cmd+J`, is one that VS Code does not use in an editor, so nothing of VS Code's is switched off. `Ctrl+Alt+J` is
its Windows/Linux counterpart; that key has not been measured yet.

To get the old shortcut back — together with that conflict — open *Preferences: Open Keyboard Shortcuts (JSON)* and
add the line for your platform (only the Mac line was measured):

```json
// Mac
{ "key": "cmd+d cmd+l", "command": "leetcode.fetchProblem", "when": "editorTextFocus" }
// Windows/Linux
{ "key": "ctrl+d ctrl+l", "command": "leetcode.fetchProblem", "when": "editorTextFocus" }
```

### Quick Start

1. **Open any file** in Cursor/VS Code (preferably a `.py` file)
2. **Press the shortcut** or open Command Palette (`Cmd+Shift+P`)
3. **Run**: `Fetch LeetCode Problem`
4. **Search** for a problem using any of these formats:
   - By number: `841`
   - By prefix: `8` (shows 8, 80, 81, 82, ..., 800, 801, ...)
   - By title: `Two Sum`
   - Combined: `1. Two Sum`
5. **Select** from the autocomplete dropdown
6. **Done!** The problem is inserted at the top of your file

### Search Examples

| Input | Results |
|-------|---------|
| `1` | Problem 0001, 0010, 0011, 0012, ..., 0100, 0101, ... |
| `84` | Problem 0084, 0840, 0841, 0842, ... |
| `841` | Problem 0841 |
| `Two Sum` | Problems with "Two Sum" in the title |
| `841. Keys` | Problem 841 (if title matches) |

### Daily Challenge

No search is needed for the problem LeetCode features today: run `LeetCode: Fetch Daily Problem` from the
Command Palette. It inserts today's daily coding challenge at the top of the active file, the way
`Fetch LeetCode Problem` inserts a problem you searched for, and it reports a failure with the same messages
(see "Troubleshooting"). The command has no default shortcut.

## 📸 Demo

After fetching problem **450. Delete Node in a BST**, your file will contain:

```python
r"""
Delete Node in a BST
LeetCode 450 - Difficulty: Medium

Given a root node reference of a BST and a key, delete the node with the given key in the BST.
Return the root node reference (possibly updated) of the BST.

Basically, the deletion can be divided into two stages:
1. Search for a node to remove.
2. If the node is found, delete the node.

Constraints:
- The number of nodes in the tree is in the range [0, 10^4].
- -10^5 <= Node.val <= 10^5
- Each node has a unique value.
- 'root' is a valid binary search tree.
- -10^5 <= key <= 10^5
"""

# Definition for a binary tree node.
class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

class Solution:
    def deleteNode(self, root: Optional[TreeNode], key: int) -> Optional[TreeNode]:
        
```

The docstring is a raw string (`r"""`): a backslash in a problem description is inserted as LeetCode wrote it,
so it cannot turn into an escape sequence, join two lines or make Python reject the file. Three double quotes in
a row, which would end the docstring, are written as `""\"`.

### ✨ Key Features Shown:
- **Clean docstring**: Problem description without verbose examples
- **Auto-uncommented `TreeNode`**: Class definition is ready to use (not commented out!)
- **Parameters marked**: `'root'` is quoted for clarity

## 🎯 Why This Extension?

### Before (Manual Process)
1. Open LeetCode website
2. Find the problem
3. Copy the description
4. Format it as comments
5. Copy the starter code
6. Paste everything into your editor
7. **Time: 2-3 minutes per problem**

### After (With This Extension)
1. Press `Option+Cmd+J Cmd+L` (Mac) or `Ctrl+Alt+J Ctrl+L` (Windows/Linux) → Search → Select
2. **Time: 5 seconds**

Perfect for:
- 📚 **Daily LeetCode practice**
- 🎓 **Interview preparation**
- 📖 **Building a solutions repository**
- ⚡ **Speed coding sessions**

## ⚙️ How It Works

```
┌─────────────────┐     ┌──────────────────┐     ┌─────────────────┐
│   User Input    │ ──▶ │  LeetCode API    │ ──▶ │  Format &       │
│   "841"         │     │  (GraphQL)       │     │  Insert         │
└─────────────────┘     └──────────────────┘     └─────────────────┘
         │                       │                        │
         ▼                       ▼                        ▼
    Prefix Match           Fetch Problem           Triple-quote
    8, 80, 81...          Description +           Docstring +
                          Python3 Code            Starter Code
```

1. **Parse Input**: Detects if input is a number prefix, title, or combined format
2. **Smart Search**: Scans LeetCode's problem database with intelligent pagination
3. **Fetch Details**: Uses GraphQL API to get problem content and code snippets
4. **Clean & Format**: Removes examples, converts HTML to clean text
5. **Insert**: Places formatted docstring + code at cursor position

## 🛠️ Development

### Project Structure

```
leetcode-extension/
├── src/
│   ├── extension.ts        # Extension entry point & UI logic
│   └── leetcodeCrawler.ts  # LeetCode API integration
├── out/                    # Compiled JavaScript
├── package.json            # Extension manifest
├── tsconfig.json           # TypeScript configuration
├── CHANGELOG.md            # Version history
├── LICENSE                 # MIT License
└── README.md               # You are here!
```

### Building

```bash
# Install dependencies
npm install

# Compile TypeScript
npm run compile

# Watch mode (auto-compile on save)
npm run watch

# Package as VSIX
npm run package
```

### Testing Locally

1. Open the project in Cursor/VS Code
2. Press `F5` to launch Extension Development Host
3. In the new window, run `Fetch LeetCode Problem`

### Automated Tests and CI

```bash
npm test            # Unit tests (Vitest), no network
npm run test:ext    # Extension tests inside a downloaded VS Code (~370 MB on first run)
npm run check       # Compile + lint + unit tests
```

Every push and pull request also runs
[`.github/workflows/ci.yml`](https://github.com/nas03/leetcode-extension/blob/main/.github/workflows/ci.yml):
on Node 22 and 24 (Ubuntu) it runs `npm ci`, `npm run check` and the extension tests on a virtual
display.

## 📋 Requirements

- **Editor**: Cursor IDE or VS Code 1.74+
- **Network**: Internet connection to fetch problems

## ❓ Troubleshooting

<details>
<summary><strong>A problem cannot be fetched, or a search shows "Search error: …"</strong></summary>

The error message names the cause. A failed search reports it too, instead of showing an empty list as if nothing matched:

| The message contains | Cause | What to do |
|-------------------------|-------|------------|
| `LeetCode has no problem "…"` | LeetCode no longer knows that problem | Search again by title |
| `"…" (…) is a LeetCode Premium problem` | LeetCode gives this description to subscribers only | Nothing to fix; pick another problem |
| `"…" (…) has no Python3 starter code` | LeetCode has no Python3 code for it (database and Pandas problems); when it offers other languages, the message lists them | This extension inserts Python3 only |
| `Could not reach LeetCode` | The request failed before LeetCode answered: no connection, a name lookup failure, a dropped connection | Check your internet connection, then try again |
| `LeetCode is rate-limiting requests` | Too many requests in a short time | Wait a minute, then try again |
| `LeetCode did not answer in time` | LeetCode took too long to answer | Try again |
| `LeetCode refused the request` … `This is usually temporary`, `LeetCode did not return data`, `LeetCode did not return the problem list`, `LeetCode did not return today's daily challenge` or `LeetCode had a server error` | LeetCode blocked the request or is unavailable | Try again in a few minutes |
| `LeetCode refused the request` … `the extension may need an update` | LeetCode's website answered with an error page, or nothing, instead of its API | Try again later; if it keeps happening, update the extension |
| `LeetCode answered the request` | LeetCode's answer could not be read | Try again |
| `LeetCode rejected the query` or `has an unexpected shape` | LeetCode's API changed in a way this version does not know | Update the extension |

</details>

<details>
<summary><strong>Autocomplete is slow</strong></summary>

- The extension needs to fetch problem lists from LeetCode
- First search may take 1-2 seconds
- Subsequent searches are faster

</details>

<details>
<summary><strong>Network errors</strong></summary>

- Check your internet connection
- LeetCode API may be temporarily unavailable
- Try again in a few minutes
- A search that fails reports the cause (`Search error: Could not reach LeetCode …`) instead of showing no problems

</details>

## 🤝 Contributing

Contributions are welcome! Here's how:

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

### Ideas for Contributions

- [ ] Support for other languages (Java, C++, JavaScript, etc.)
- [ ] Problem difficulty filtering
- [ ] Favorites/bookmarks
- [ ] Solution templates

## 📄 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## 🙏 Acknowledgments

- [LeetCode](https://leetcode.com) for providing the problem database
- [VS Code Extension API](https://code.visualstudio.com/api) for the extension framework

---

<p align="center">
  Made with ❤️ for the competitive programming community
</p>

<p align="center">
  <a href="https://marketplace.visualstudio.com/items?itemName=nas03.leetcode-problem-fetcher">Install from Marketplace</a> •
  <a href="https://github.com/nas03/leetcode-extension/issues">Report Bug</a> •
  <a href="https://github.com/nas03/leetcode-extension/issues">Request Feature</a>
</p>
