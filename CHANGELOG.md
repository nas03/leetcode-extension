# Change Log

All notable changes to the "LeetCode Problem Fetcher" extension will be documented in this file.

## [Unreleased]

### Highlights

- **A release of fixes, no new commands**: the commands of 1.0.5 now work in the places they did not — a stable 1.1.
- **The problem goes where you can see it**: below a file's shebang and encoding declaration; the view follows the cursor
  to the line after the problem; a file, a diff or a notebook you switched away from while LeetCode answered is shown again
  first; the Output panel and a terminal's accessible buffer are refused before LeetCode is asked, where the problem went
  nowhere and success was reported; `LeetCode: New Problem File` shows the copy of a file you have open instead of a second one.
- **Search that holds up offline and reads as typed**: the list kept from the day before answers at once while LeetCode
  cannot be reached, favourites keep their difficulty there, a title's words may stand apart, Premium-only problems say so,
  the list says when it waits for LeetCode's list, and a search starts 50 ms after you stop typing.
- **Show Hints and the link commands in every language**: they read a problem's link from the comments of any language, a
  contest page's address included; a `URL:` line that names no problem is reported, not mistaken for the last problem fetched.
- **Cleaner files**: one line ending and one final line break whatever LeetCode's starter has, a header that a line break or a
  NUL in a field no longer breaks, hints as text instead of HTML, and no stray `pass` under a design problem's class.
- **Run and Debug Examples run more problems**: those whose method returns how many first elements of an argument count, as
  `Remove Element` does, are compared as LeetCode's judge compares them.
- **Windows**: `LeetCode: Run Examples` starts `python` where no interpreter is set and keeps a solution's whole output, and
  `LeetCode: New Problem File` no longer writes over a symbolic link.

### Fixed
- **A notebook switched away from is shown again before its cell takes the problem**: run in a notebook's cell, with another file shown
  over the notebook while LeetCode answered, the problem went into the hidden cell — on recent VS Code the notebook stayed behind the
  other file, the success message naming a problem nowhere in sight. The notebook is now shown again in front of its group first, as a
  text file is (BACKLOG P2-469).
- **The view follows the cursor to the line after a problem that went in**: the cursor is put on the line after the problem, and in a
  long file whose view was away from there it stood out of sight. The editor now scrolls to that line, as little as it must; a view
  that shows it already does not move (BACKLOG P2-430).
- **A problem fetched at the top of a file no longer pushes its shebang or encoding declaration down**: with `leetcode.insertPosition`
  at `top`, the problem went above the first line, so a file that started with `#!/usr/bin/env python3` no longer ran as a script and a
  `# -*- coding: … -*-` line left the first two lines, where alone Python honours it. The problem now goes below them, and its docstring is
  still the module's first statement (BACKLOG P2-15).
- **README's links at its top went nowhere on GitHub**: the links to Features, Usage, Demo and Development named the headings without
  the emoji they begin with, where GitHub's anchor of `## 📸 Demo` is `#-demo`. Each link of README to a heading now takes GitHub's
  form (BACKLOG P2-467).
- **With a terminal's accessible buffer focused, `LeetCode: Fetch Daily Problem` asked LeetCode and said the problem was fetched, and nothing
  was there**: once `Terminal: Focus Accessible Buffer` has run, VS Code calls that buffer the active editor, and it is no file. `LeetCode:
  Fetch Problem` and `LeetCode: Fetch Daily Problem` now say that the terminal's accessible buffer cannot hold the problem — the first opens
  no list, and neither asks LeetCode —; click into the file of your solution and run the command again. `LeetCode: Open Problem in Browser`,
  `LeetCode: Copy Problem Link` and `LeetCode: Show Hints` no longer read a link the terminal printed from it: they act on the problem
  fetched last, as with no file open (BACKLOG P2-58).
- **`LeetCode: New Problem File` no longer opens a second copy of a problem file that is open with no unsaved edits when its folder is spelled
  another way**: a file open in VS Code through a symbolic link to its folder, or in another letter case on a disk that ignores case, was
  opened a second time by the command's own spelling. The document already open is shown — an empty file is filled in it —, and of two open
  copies the one with unsaved edits, else the first VS Code lists (BACKLOG P2-464).
- **`LeetCode: Show Hints` no longer shows another problem's hints when the file's `URL:` line holds no address**: a `URL:` line written by
  hand as `URL: see the contest page`, or left empty, was read as no `URL:` line at all, and the command asked LeetCode for the hints of the
  problem fetched last — another problem's, when another was fetched since —, and the list was titled with that problem's name. The line is
  now reported by the message that reports a line whose address names no problem, which gives what the line holds, and nothing is asked of
  LeetCode — an empty line while the space after `URL:` stands, for written `URL:` it is read as no `URL:` line still. The two link commands
  read such a line as before — as no address, falling back on the problem fetched last (BACKLOG P2-389).
- **A list tag written self-closing and tight — `<li/>`, `<ul/>`, `<ol/>` — is read as the tag it is without the slash**: the extension
  removed it like any other tag, so `<ul><li/>one<li/>two</ul>` came out as `onetwo`, without markers; a list so opened got bullets where it
  was ordered, or lost its nesting; `<ul><li/><p>one</p></li></ul>` lost its marker; and `</li/>` ended no line. Each is now its opening tag,
  as a browser reads it, and `</li/>`, `</ul/>` and `</ol/>` their closing tags; written with a space or with attributes before its slash a
  tag was taken already. `<p/>` written tight is still no paragraph, as before. LeetCode has not been seen to send a tag this way
  (BACKLOG P2-412).
- **Offline, the favourites were listed as they were starred, without their difficulty and without "(Premium)"**: once the kept problem
  list is a day old and LeetCode does not deliver a new one, a search is answered from the list kept from before — but the favourites
  listed before you type stayed as they were when you starred them, for as long as LeetCode stayed out of reach, although the list that
  holds them had just answered a search. From the first search or refresh that LeetCode fails to answer, in that window and until
  LeetCode answers again, the favourites are shown by the list kept from before too: each with the title and the difficulty that list
  holds, and "(Premium)" where it says so (BACKLOG P2-451).
- **README promised the favourites first and lowest number first under text you typed, and the list is then in VS Code's order**: once you type, in
  a search without `e:`, `m:` or `h:` at its start, VS Code shows only the rows whose line matches what you typed and lists them by its match
  score — so the favourites need not come first, and lowest number first is the search's order, not the list's. The search still lists its rows
  that way, and the favourites lead the list while nothing is typed. The extension sorts nothing itself — `sortByLabel` is an API VS Code has
  not finalized. README says so now, in its features row, in "Search Examples" and in "Favourites" (BACKLOG P2-410).
- **`LeetCode: New Problem File` no longer opens a second copy of a problem file that is open with unsaved edits when its folder is spelled
  another way**: a file that held the problem already and was open in VS Code with unsaved edits was opened a second time — clean, in front
  of the one with the edits — when the command's path spelled its folder through a symbolic link to it or in another letter case on a disk
  that ignores case. The file open in VS Code is found by its real path and is shown with its edits, as an empty one is (BACKLOG P2-423).
- **Offline the day after, every search waited for LeetCode to fail before the saved list answered**: a search typed once the kept
  problem list is a day old asks LeetCode for a new one, and while LeetCode cannot be reached each one waited for that download to fail —
  seconds where the connection is refused, the best part of a minute where LeetCode never answers — before it ran over the list saved
  from before, at every keystroke. No download is started for a minute after such a failure: the searches of that minute run over the
  saved list at once, and a search a minute on asks LeetCode again. `LeetCode: Refresh Problem List` asks LeetCode as soon as it is
  run, whatever failed before (BACKLOG P2-450).
- **A problem list LeetCode counts shorter than the pages already read is not kept**: the list is downloaded in pages of 100 and kept
  whole or not at all. A page whose `total` had shrunk below the page in hand was taken with its entries, so 120 problems could be kept
  for 24 hours as LeetCode's list where its last page counted 50. The download now fails as one of an unexpected shape does: nothing is
  kept, `LeetCode: Refresh Problem List` reports the cause, and a search is answered from the list kept from before, as after any other
  failed download. Never seen live — LeetCode's page past the end is empty, as captured on 2026-11-30 (BACKLOG P2-446).
- **With the Output panel focused, `LeetCode: Fetch Problem` and `LeetCode: Fetch Daily Problem` said the problem was fetched, and nothing was
  there**: VS Code's active editor is then the channel's, and it takes no text: the edit went through as far as VS Code reported, and the
  success message named a problem that was in no file. Both commands now say that the Output panel cannot hold the problem — the first opens
  no list, and neither asks LeetCode —; click into the file of your solution and run the command again. A file that is read-only on disk
  takes the problem as it does text you type; the save fails while the file is read-only (BACKLOG P2-42).
- **A search finds the problems of the day before while LeetCode cannot be reached**: every search runs over LeetCode's problem list, which
  the extension keeps for 24 hours. The next day a search downloaded the list again, and when LeetCode did not answer — offline, or
  LeetCode down — the search ended in its error row although the list from the day before was still there. The search now runs over that
  saved list, however old it is, once LeetCode has failed to answer, and asks LeetCode again at the next search — until BACKLOG P2-450;
  now a minute after the failure, the searches of that minute asking LeetCode for nothing —; `LeetCode: Refresh
  Problem List` still reports the failure (BACKLOG P2-48).
- **`LeetCode: Run Examples` starts `python` on Windows where no interpreter is set**: the command started `python3` on every system when
  `python.defaultInterpreterPath` named none — a name a Windows install of Python may not have, where it is at most the alias that opens
  the Microsoft Store. On Windows it now starts `python`, the name an install of Python puts on the PATH; macOS and Linux keep `python3`.
  The setting's value still wins wherever it is set (BACKLOG INFRA-210).
- **A row of the list shows text from LeetCode or from the network as it came, where it holds `$(`**: VS Code draws `$(name)` in the rows of a list —
  the label, the description, the detail — as an icon, and drops the name from the text. So a cause under the row of a failed search such as
  `Could not reach LeetCode ($(error) x)` showed without its `$(error)`, and so did a problem whose title, difficulty or slug held `$(`. An
  invisible zero-width space now stands between the `$` and the `(`, and the text reads as it came. LeetCode has not been seen to send `$(`
  in a title, a difficulty or a slug (BACKLOG P2-23a).
- **`LeetCode: Show Hints` shows a hint as it came, where its text holds `$(`**: VS Code draws `$(name)` in the label of a row as an icon and
  drops the name from the text, as it does in the list of problems. An invisible zero-width space now stands between the `$` and the `(` of
  each `$(` in a hint's row, and the hint reads as it came. LeetCode has not been seen to send `$(` in a hint (BACKLOG P2-23b).
- **A problem fetched from a diff closed meanwhile goes back to the file's own tab**: when you ran a command in a side of a diff editor and
  closed the diff while LeetCode answered, the file was shown again in the group you were in, without the focus — what you typed next went
  into no file — and, where its tab was in another group, as a second tab. It is now shown again where its tab is, with the focus when that
  group is the one you are in (BACKLOG P2-415).
- **A problem fetched from a diff goes back to that diff, though the file has a tab of its own too**: when you ran a command in a side of a
  diff editor and both the diff and the file's own tab were hidden behind other files while LeetCode answered, the file's own tab was shown
  again and the diff stayed hidden. The diff you ran the command in is now shown again, and the problem goes into its side (BACKLOG P2-433).
- **`LeetCode: Run Examples` keeps 100000 characters of what a solution prints on Windows too**: Python ends a printed line with `\r\n`
  there, and the line break was counted as two characters, so fewer were shown than the line under them said. A line break now counts as
  one on every system (BACKLOG INFRA-211).
- **`LeetCode: New Problem File` no longer writes over a symbolic link on Windows**: where a link whose target is missing stood at the
  problem file's path, the create-only write was accepted on Windows, where macOS and Linux refuse it. A link at the path is now refused on
  every system, and the command opens what is there as for any file it finds (BACKLOG INFRA-185).
- **A file shown again over the Settings, a preview or a notebook takes the focus**: when you switched, while LeetCode answered, from the
  file you ran the command in to a view that is no text editor in its group — the Settings, a Markdown or an image preview, a notebook —
  with the focus on it, the file was shown again with the problem but without the focus, and what you typed next went into no file. It
  takes the focus there too, as over a file of its group; with the focus in another group it still does not (BACKLOG P2-191).
- **The descriptions of `leetcode.keepExamples` and `leetcode.showHeader` say "the comments", not "the docstring"**: the Settings UI said
  the examples were kept in, and the header started, "the docstring", which a Java or a Go file does not have. Both now name the comments a
  problem is written in — a Python docstring, or the comments of another language —, and so does step 5 of README's "How It Works"
  (BACKLOG P2-408).
- **A design problem's file made runnable no longer has a stray `pass` under its class line**: with `leetcode.makeRunnable` on, the empty
  line LeetCode writes between a design problem's class line and its first method (LRU Cache, Find Median from Data Stream) was replaced by
  `pass`, though the class's body goes on below it. That line now stays; `pass` is still written under a `class` whose body is empty
  (BACKLOG P2-403).
- **`LeetCode: New Problem File` no longer fills an empty problem file under unsaved edits when its folder is spelled another way**: the file
  open in VS Code with unsaved edits was found by the exact spelling of its path, and was filled as a closed one when its folder was named
  through a symbolic link to it — in the setting `leetcode.workspaceFolder` or by the workspace — or in another letter case on a disk that
  ignores case. The open file is found by its real path and is shown with its edits (BACKLOG P2-331).
- **A file open in a diff editor alone takes the problem when another file was shown over the diff meanwhile**: a changed file opened
  from Source Control has no editor of its own, only the diff's tab. It was reported as one that "did not take it", although it was
  open. The diff is shown again — in front of its group, the focus taken as for a file shown again: when its group had it, not
  when the focus is in another group — and the problem goes into the file's side (BACKLOG P2-197).
- **`LeetCode: Show Hints` shows a hint's text, not the HTML LeetCode sends it in**: a hint comes as HTML, as the description does, and
  a name in `<code>` tags was listed with its tags — `say <code>x</code>`. The list now shows the hint as text, `say 'x'`, as a docstring
  shows it. A Premium-only problem, whose hints LeetCode gives to subscribers only, was reported as an answer of an unexpected shape that
  asks for an update; it is reported as a Premium problem (BACKLOG P2-73).
- **`LeetCode: Show Hints` no longer shows another problem's hints when the file's `URL:` line names no problem**: an address pasted
  into the line by hand that is no problem's page — an explore card's, `https://leetcode.com/explore/…` — sent the command to the
  problem fetched last, and the list was titled with that problem's name. The line is now reported by a message that gives the
  address, and LeetCode is asked for nothing, as `LeetCode: Run Examples` and `LeetCode: Debug Examples` refuse such a file. The
  problem fetched last is still used where the active file has no `URL:` line at all (BACKLOG P2-381).
- **A file made runnable has a call for each example whose input LeetCode states as a whole in one piece of inline code, as Two Sum's
  are**: LeetCode states Two Sum's examples in paragraphs, each input in one piece of inline code, and in no code block; with
  `leetcode.makeRunnable` on the file had no main block, for the quotes the extension writes to mark inline code in a description
  were read as part of the input. Such an input is read without the quotes, and the file has its three calls (BACKLOG P2-62).
- **In a language of line comments (`//`, `--`, `#`), a line separator in the description ends the comment line there, and in a field of
  the header it is a space**: U+2028 and U+2029, and a carriage return, would have left what follows them as code in a language that counts it a
  line break. A description's line now ends at each of them, each line under the prefix, and a field of the header keeps its line. A control
  character is dropped as a description's is, a NUL excepted. LeetCode sends none in a title or a topic (BACKLOG P2-68).
- **A line break in the title, the difficulty, a topic or the URL no longer splits the header of a Python docstring or of a block comment**:
  the four were written as LeetCode sent them in those comments, so a title holding a line feed or a carriage return took two lines of the
  file, and a fetch of the problem again did not find the comments it had written — it put them in a second time. Each of the four keeps
  its line there too, the lines it was split into trimmed and joined by a space, as in a language of line comments (the bullet above).
  LeetCode has not been seen to send a line break in any of the four (BACKLOG P2-386).
- **A NUL in the title, the difficulty, a topic or the URL is dropped, in the comments of every language**: the four are written as
  LeetCode sends them, and a Python file with one in its header was one Python refuses to read — `ValueError: source code string cannot
  contain null bytes` —, and its `URL:` line handed the address on with the NUL in it. A description's NUL is dropped already, in the
  text LeetCode's HTML is made into. LeetCode has not been seen to send a NUL in any of the four (BACKLOG P2-390).
- **A file ends with one line break, whatever LeetCode's starter ends with**: LeetCode ends some of its starters — SQL and Bash among
  them — with a line break of their own, and a file of such a problem — `LeetCode: Fetch Problem` in MySQL, or `New Problem File` — ended
  with a blank line. The line breaks at a starter's end are left out; a file whose starter ends without one is as it was (BACKLOG P2-66).
- **A file has one line ending, whatever line endings LeetCode's starter has**: a starter LeetCode sent with CRLF line endings, or
  with a carriage return alone, was written under a description whose lines end in LF, and `New Problem File` wrote a file of two line
  endings. The starter's line endings are now made LF, as the description's are — as the crawler makes a Python starter's with
  `leetcode.makeRunnable` on —; in an editor VS Code gives the text the document's line ending, as it did before. A starter LeetCode
  sends with LF is as it was (BACKLOG P2-374).
- **A title typed with its words apart from each other is found**: `tree sum` lists 124 Binary Tree Maximum Path Sum and `two input` the
  "Two Sum" problems with "Input" in their titles — every word you type somewhere in the title, whatever the case and however much space
  you leave between the words, as LeetCode's own search matched them, here in the order you type them. Since the search runs over the
  problem list the extension keeps, a title had to contain the text as typed, its words next to each other (BACKLOG P2-56).
- **The list says so while it waits for LeetCode's problem list**: the first search of a day downloads the list before it can answer,
  and the list used to sit busy with no row and no word. It now shows one row, `Awaiting LeetCode's catalogue`, whose detail says that
  `LeetCode's problem list is being downloaded, before the search can answer`, from the moment the search starts until it answers. The
  favourites listed before you typed stay above it — the label holds no word a search is likely to type, such as `problem` or `list` — and
  can be picked meanwhile (BACKLOG P2-49, P2-368, P2-369).
- **The row you moved the focus to keeps it while the list waits for LeetCode's problem list**: the row that says the list is downloading
  comes with the search and goes with the answer, and each time it did VS Code put the focus back on the first row and scrolled the list to
  the top — while the first search of a day downloaded the list, a user who had walked down the favourites found the focus elsewhere as
  the answer came. The focus and the list's place now stay where they were as that row comes and goes, as long as the answer holds the
  problem focused (BACKLOG P2-366).
- **The list says which problems are Premium-only**: the row of a problem whose description LeetCode gives to subscribers only reads
  `Difficulty: Medium (Premium)`, in the rows of a search and among the favourites the kept problem list holds. It read like a free
  problem's, and the message came only after the pick (BACKLOG P2-55).
- **Inline tags in uppercase are taken as their lowercase forms, and a self-closing block tag after a list item no longer ends its line**:
  `<CODE>`, `<SUP>`, `<SUB>`, `<STRONG>`, `<B>`, `<EM>` and `<I>` in a description were removed like any other tag, so `<CODE>x</CODE>` lost the
  single quotes that mark code and `<SUP>2</SUP>` its `^`, and a `<` that opened no tag inside the bold or the italic passage went with the closing
  tag. `<li><div/>one</li>` left the marker alone on its line, where `<li><p>one</p></li>` did not. LeetCode has not been seen to send any of these
  (BACKLOG P2-254).
- **The two link commands and `LeetCode: Show Hints` read a file written in another language's comments**: `LeetCode: Open
  Problem in Browser`, `LeetCode: Copy Problem Link` and `LeetCode: Show Hints` find the problem's `URL:` line under a line
  comment's prefix or between a block comment's opener and closer, as they do in a Python docstring. Before, such a file gave
  no address and no problem to them, and they fell back on the problem fetched
  last — another problem's link, or another problem's hints, when another was fetched since. Their message when nothing is found
  says "comments" for the same reason. So a Python file of `#` comments alone, with no docstring, gives the three commands the address
  on a `# URL:` line at its top, where they fell back on the problem fetched last (BACKLOG P2-67, P2-290).
- A download of the problem list stopped by its cap of 2 minutes or by Cancel aborts the request it was waiting for at once,
  where that request went on in the background until its own deadline — up to `leetcode.requestTimeoutSeconds` later (BACKLOG P2-320).
- A download of the problem list stopped by its cap or by Cancel while it waits before asking for a page again — after a 429, or a
  failure that passes — clears the timer of that wait too, where it ran out on its own up to 30 s later, with nothing sent when it
  did (BACKLOG P2-365).
- `LeetCode: Run Examples` and `LeetCode: Debug Examples`: a linked list or a tree that a method changed in place and left with a node
  reached twice fails its example with `the linked list has a cycle` / `the tree has a cycle`, where the line named a return the method
  does not make (`the tree returned has a cycle`) (BACKLOG P2-302).
- `LeetCode: Run Examples` and `LeetCode: Debug Examples`: a method that returns how many first elements count fails its example when it
  returns no `int` — a float, a bool, nothing —, with `FAIL example 1: returned 2.0, expected the whole number 2`, as LeetCode's typed
  judge refuses it; a float equal to the number passed where the argument was exactly that long (BACKLOG P2-351).
- `LeetCode: Run Examples` and `LeetCode: Debug Examples`: a method that returns how many first elements count may return its
  number as `numpy`'s `int64`, or as any whole number with `__index__`: it counts as that number, where its example failed with
  `FAIL example 1: returned 2, expected the whole number 2` under numpy 1.x, as if the number were wrong (BACKLOG P2-362).
- **A `URL:` line written by hand as a contest page's address names its problem**: `https://leetcode.com/contest/<contest>/problems/<slug>/`
  is read from after the last `problems/` of its path, as `https://leetcode.com/problems/<slug>/` is. `LeetCode: Show Hints` asks for that
  problem's hints, where it asked for the problem fetched last — another problem's, when another was fetched since —, and `LeetCode: Run
  Examples` and `LeetCode: Debug Examples` run its examples, where they refused the file. The two link commands are as before: they use the
  address as it is (BACKLOG P2-83).
- **A command's message says when a problem came in another language than the one asked for**: `LeetCode: Fetch Problem`,
  `Fetch Daily Problem` and `New Problem File` write a problem LeetCode offers in Pandas alone, or in one SQL dialect, in that
  language when asked for Python3 or MySQL, and said nothing of it — the starter alone showed it. Their message now ends
  `LeetCode has no Python3 starter for it, so it came in Pandas` (BACKLOG P2-301).

### Changed

- **README's demo says its Two Sum is a written snapshot**: the docstring and the runnable file of the demo are built from a Two Sum
  written for the tests, which states two examples, so the runnable file shows two calls. LeetCode's own page of Two Sum states three,
  and the file the extension writes for it with `leetcode.makeRunnable` on calls the method three times; README now says so by those
  blocks (BACKLOG P2-409).
- **The cursor stands on the line after a problem that went in**: `LeetCode: Fetch Problem` and `LeetCode: Fetch Daily Problem` left it
  where it was — with `leetcode.insertPosition` set to `cursor`, on the line above the problem when the problem went below that line, and
  a selection was stretched across the problem. Once the problem is in, the cursor is on the line after it, at its start: one cursor,
  wherever it was before. The editor does not scroll to it. When the description of the same problem is replaced instead, the extension
  moves no cursor (BACKLOG P2-90).
- **"number. title" lists only the problems whose number starts with the number typed**: `841. Keys` lists 0841, Keys and Rooms, and
  `41. Keys` — which showed that row until now, its text being in the line `0841. Keys and Rooms` — finds nothing, as `7. Keys` and `4. Keys`
  do. Until now, when no problem with that number had the title, the search fell back on every problem whose title contains "Keys", whatever
  its number — rows that VS Code then hid unless their lines matched what was typed, so `7. Keys` showed nothing all the same. To find those
  problems, type the title alone (`Keys`). A maintainer's decision (BACKLOG INFRA-34b).
- **Enter on the row of a failed search shows the whole cause**: the row's second line is cut off with `…` past about 90 characters,
  and a long cause — LeetCode's own message among them — could not be read to its end. The row is now labelled
  `Search error — press Enter to show the whole cause`, in place of `Search error`, and Enter on it shows the cause in an error
  notification, which stays in VS Code's notification centre once the list is closed. Nothing pops up while you type, as before
  (BACKLOG P2-424).
- **The list searches sooner after you stop typing**: a search starts 50 ms after the last keystroke, where it waited 300 ms — from when
  every search asked LeetCode. A search now runs over the problem list the extension keeps, in memory; only the first search of a day, and
  any typed while that list is still downloading, wait for LeetCode (BACKLOG P2-54).
- **The README says "the comments" of the header and of the examples in every language**: its features row "Topics and Link" and the
  rows of `leetcode.keepExamples` and `leetcode.showHeader` said "the docstring" of them, which a `.java` file carries in a block comment
  and a `.go` file in line comments. The three say "a Python docstring, or the comments of another language" now, as "Problem Link"
  does (P2-308).
- **The README says that two spaces between the words, or a space where the title has none, show nothing**: its "Search Examples" said
  that it does not matter how much space you leave between the words — true of the search, which finds the problems, and not of the
  list, where VS Code shows only the lines that match what you typed. Without a difficulty prefix, `two  sum` and `n queens` leave the
  list empty (BACKLOG P2-399).
- **The README and the setting's description say that `leetcode.makeRunnable` makes a Pandas starter runnable too**: both named the
  Python3 starter alone. A Pandas starter gets `from typing import *` above it and `pass` in its empty body, as a Python3 one does,
  and no main block: its `def` stands in no class, so none of its examples becomes a call. What the extension writes does not change —
  a Pandas starter is made runnable because, left as LeetCode wrote it, its empty body is one Python refuses (BACKLOG P2-72).
- **The README names Pandas beside Python3 among the features, and says what its reason for a Pandas file's missing main block rests on**:
  the row "A File That Runs" named the Python3 starter alone. The row of `leetcode.makeRunnable`, and the setting's description, now say
  that the `def` standing in no class is true of the two Pandas starters captured — Combine Two Tables' and Second Highest Salary's —, and
  the row points to "Not built yet" under Demo for the other reason a database problem gets no call: its `Input:` stands alone above a
  table (BACKLOG P2-421).

### Added

- `LeetCode: Run Examples` and `LeetCode: Debug Examples` run a problem whose method returns how many first elements of an argument
  count, as `Remove Duplicates from Sorted Array` and `Remove Element` do (`Output: 2, nums = [1,2,_]`), where they refused it: the number
  returned and as many first elements of the argument are compared after the call, as LeetCode's judge does — what stands past them, `_`,
  is not —, in order, or sorted where the judge the description shows sorts them (BACKLOG P2-194).

### Development

- The unit spec `src/test/unit/text/comments.test.ts` of a re-fetch in MySQL — problem 175 written with its examples kept, its file saved
  with the trailing whitespace trimmed, then fetched without the examples — takes the problem fetched without them and the old comments
  from `problem175()`, which hands that problem out since this change and stands above the spec now; the spec of a change in them since
  and the two KNOWN QUIRK specs took it from the helper already. It asserts nothing the helper asserts, and its answers are as they were.
  No change to the extension's behaviour (BACKLOG P2-396).
- The two rows of the Commands table in `CLAUDE.md` that state how long the download of VS Code may take — "a deadline of ten minutes" in
  the row of `npm run test:ext`, "after ten minutes when VS Code's download has not finished" in the keybinding probe's — are held to the
  module by a unit spec: the minutes are `downloadDeadlineMs`, and a download that never ends is still going one millisecond short of them
  and has failed at them. A row that states the time in no wording the spec reads is red until the reading is changed with it. No change to
  the extension's behaviour (BACKLOG INFRA-204).
- The three regular expressions of `src/text/literal.ts` that read a literal — its whitespace, a number and a string — kept their cursor at the
  module's level, set through a parameter before each read: no copy's cursor was ever stale. Each is made where it is read, as every pattern of
  `src/text/examples.ts` that keeps a cursor has been since BACKLOG P2-383, and a unit spec holds the two modules to the rule: no pattern at
  their module's level keeps a cursor. No change to the extension's behaviour (BACKLOG P2-395).
- A unit spec that puts a listener on `process` for `unhandledRejection` or `uncaughtException` takes it off by name — `process.off` or
  `process.removeListener` — in the `finally` of a `try` and in an `afterEach`: `src/test/unit/unitListeners.test.ts` reads every TypeScript file of
  `src/test/unit/` and is red unless the file does both, and for a listener bound without a name. Left on, such a listener keeps vitest from naming
  any rejection or exception nothing handles after it. No change to the extension's behaviour (BACKLOG INFRA-218).
- The keybinding probe says, in the detail of a key it pressed again because the state was gone, what VS Code's log of the extension host
  names as activated in each attempt that missed — a line per activation in `<profile>/logs/<session>/window1/exthost/exthost.log`, at the
  level VS Code starts with, read from the moment the attempt began. Until now the line said which attempts missed and why the state was
  gone, not what came meanwhile. Where the profile holds no such log, or it cannot be read, the line says that and no check is touched.
  Measured on macOS with VS Code 1.149.0 and 1.74.0. No change to the extension's behaviour (BACKLOG INFRA-142).
- The download of LeetCode's problem list is held to two pages a human captured of it on 2026-11-30 — a full one and the
  one past the end, which answers `total` and no entry: 4128 problems in 42 pages, no page past the end asked for, and
  that page refused where a page is due. What the capture does not show — a last page that holds more than `total`
  leaves, a `total` that changes between pages — is pinned as the rule the crawler keeps, for a human to ratify. No
  change to the extension's behaviour (BACKLOG P2-47, which filed P2-446: a page that holds entries past a smaller
  `total` was taken until P2-446 — the first bullet of this section).
- The list of `LeetCode: Fetch Problem` reads the crawler's word on LeetCode's problem list — asked as a search is, for the row that says the
  search waits for the list's download — in a `try` of its own. A crawler whose `keepsProblemList()` threw showed the thrown message as the row
  of a failed search, and left the search's answer awaited by nothing, so a rejection of it was one nothing handled. Such a crawler now gets
  from the list what one without the method gets: no row, and the search's answer or failure reaches the list. Out of reach of the extension's
  own crawler, whose method reads memory and the store, so no change to the extension's behaviour (BACKLOG P2-367).
- A unit spec holds the Layout of `CLAUDE.md` — the list that tells a session which file does what — to the project structure of the README, which another spec holds
  to the files under `src/`: an entry the Layout lacks, one it lists and the tree does not, and one listed twice are each red by name. Written, the spec was red at
  once: the Layout lacked `src/favourites.ts`, and it is listed now. The same spec holds the list `GOTCHAS.md` gives of the modules behind the Troubleshooting table's
  messages to the spec's own list, so the two are changed together. No change to the extension's behaviour (BACKLOG INFRA-15).
- A unit spec holds every entry of `package-lock.json` but the root's to the address of its tarball on the npm registry, derived from the
  entry's name and version, and not merely to a non-empty `resolved`: an alias's address is its real package's, as `node16-types` is
  `@types/node`.
  A link, a bundled dependency and a dependency from git are refused by name until the tree decides what one should vouch for. No
  change to the extension's behaviour (BACKLOG INFRA-33).
- The lockfile spec names an entry filed outside `node_modules/` by its path. The name it holds an entry by was read after the last `node_modules/`
  of the entry's path, so an entry filed elsewhere, with no `name`, was named by whatever followed the twelfth character of its path: `f`, for
  `packages/leaf`. Such an entry is now named by the path itself. What INFRA-33's rule leaves unread is recorded as limits, by a decision: an
  alias is trusted by the `name` its entry states, and whether `npm ci` holds an alias to the root's `npm:` spec was not run; whether a version
  with a build is spelled in the registry's address was not read; a lockfile written under another registry was not read; and the spec's rows
  for a link, a bundled dependency and a dependency from git were compared with no lockfile npm wrote (BACKLOG INFRA-217). No change to the
  extension's behaviour (BACKLOG INFRA-219).
- A unit spec holds README's Troubleshooting table to every message the extension's sources raise or show, not to LeetCode's errors alone: each `new Error(`, and
  each message handed to `showErrorMessage`, `showWarningMessage` or `showInformationMessage`, must carry a piece of a row's first column, as each `new LeetCodeError(`
  has since INFRA-8. Until now a command's own message — no active editor, a link that is not found —, a plain `Error` and a success message without a row kept
  `npm run check` green. README's table gains the row it lacked for the label of a failed search's row, `Search error — press Enter to show the whole cause`. A piece
  of the table that names no failure — a command's title, a tail of advice, the name of a request — stands for no message by itself. No change to the extension's
  behaviour (BACKLOG INFRA-36).
- A spec file of the extension suite could read one of LeetCode's captured answers inline again, beside the suite's one reader,
  `src/test/suite/captured.ts`, and the gate stayed green. A unit spec, `src/test/unit/suiteCaptures.test.ts`, reads every TypeScript file of
  `src/test/suite` as TypeScript and is red on a string of a file but the helper's own that names the folder of the captures — a string
  literal or a piece of a template, an import's path among them; a comment is not —, and holds two tables to the files that ask the helper
  and to those that take the problem list's captured pages. No change to the extension's behaviour (BACKLOG P2-378).
- An extension test now presses Enter — the workbench's own command — on a row of a search typed without a difficulty
  prefix, in VS Code's own QuickPick: the rows are left to VS Code's filter, the focus is walked to the second of two,
  and the fetch is asked for that row's number, title and slug, the problem then in the document that was active.
  On the real list that was read for a search typed with a prefix alone; without one, Enter had been pressed with the
  fetch read and the document not. No change to the extension's behaviour (BACKLOG P2-25).
- `.github/dependabot.yml`'s comment named the keybinding probe's spec among the test files that read the transpiled folder of
  `@vscode/test-electron`, although it reads nothing of the library: the unit spec that holds that list to the tree counted any file
  whose strings held `@vscode` and `test-electron`, and so the folder of a stand-in that the probe's spec writes. A file counts now
  when its code names a path under the library's own folder — in a string, or in one list joined from its parts —, and the folder's
  name alone does not; the comment names the four readings and says so (BACKLOG INFRA-196). No change to the extension's behaviour.
- The keybinding probe's notebook state is reached through Quick Open. Where Quick Open has not opened within its wait, the reach now presses
  an Escape after the key and waits for the page to read it closed before it gives the state up, so that no quick input is left up for the
  next attempt. Measured on
  the way — on macOS alone —, and correcting the backlog item's premise: with Quick Open up, `Cmd+P` runs VS Code's "navigate next in the
  file picker" and leaves the picker open. It does not toggle it closed. No change to the extension's behaviour (BACKLOG INFRA-143).
- The two rows of the Commands table in `CLAUDE.md` that restate what the download's deadline message says of a staged archive and of
  none — `npm run test:ext` and the keybinding probe — are held to that message by a unit spec: where the library stages an archive, which
  kind, and that it is removed there, and where it stages none; for the probe, that the helper's message is its one message. A fact changed
  in the message without its row, or in a row without the message, is red at `npm run check`. No change to the extension's behaviour (BACKLOG
  INFRA-120).
- CI's workflow runs on the actions' current majors: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/cache/restore@v6` and
  `actions/cache/save@v6`, in each of its three jobs, where it ran on v4 of each — the majors Dependabot's three pull requests asked for,
  setup-node past its 6. Their release notes name nothing the workflow passes; the first run on them is read after a human's push. No
  change to the extension's behaviour (BACKLOG INFRA-200).
- Every test file that reads one of LeetCode's captured answers names in its header where each came from — the path under `handoff/repro/` for
  the investigation's of 2026-11-28, the day and the script for a human's —, and a unit spec, `src/test/unit/captureHeaders.test.ts`, is red on a
  file whose header names none. No change to the extension's behaviour (BACKLOG P2-398).
- A test file's header could name one script — a wrong one — for every human's capture the file read, and stay green. The unit spec named above now
  holds each capture a file reads by name to its own source: the script that made it, from a table in the spec with a row per capture, read from
  BACKLOG's records (a capture new to the folder is red until its row is added from its record), or, for one of the investigation's read by a call, the
  capture's own name. One header, which named its scripts as a range, names each capture's script now. No change to the extension's behaviour
  (BACKLOG P2-436).
- A spec file of the extension suite that `src/test/suite/index.ts` does not list was never loaded, and the run stayed green with nothing
  saying so. A unit spec now reads the entry as TypeScript and holds it to the folder each way — every spec file of `src/test/suite/` is
  listed under its own name, and every file listed is a spec file of the folder —, so `npm run check` is red on a line lost in a merge, on
  a file the folder does not hold, and on a call of `addFile` it cannot read. No change to the extension's behaviour (BACKLOG INFRA-118).
- The unit spec named above read every call of `addFile` in `src/test/suite/index.ts` as a file listed, whether a run loaded it or not: the
  same file named twice, a call in a branch never taken or after a `return`, and one on a second Mocha instance that nothing runs all passed.
  The body of `run()` is now walked path by path and each of these is refused by its line, and a spec file kept in a folder of the folder
  can be listed. No change to the extension's behaviour (BACKLOG INFRA-199).
- The README's "Keyboard Shortcut" section and the row of the keybinding probe in `CLAUDE.md` said of Linux that a terminal, the six states
  of an editor with the extension installed, and six of the nine chords were not measured there. CI has measured them since, on Linux with
  VS Code 1.149.0: every check of the probe passed there too — the first key starts a chord in the six states and in the four places
  outside an editor, seven chords run their commands, and no chord starts in a terminal. No change to the extension's behaviour (BACKLOG
  INFRA-121).
- CI installs the package `sortedcontainers` in each of its three jobs, right after `npm ci`, for the `python3` that an extension test of
  "Run Examples" starts, and the step prints what that interpreter then imports. That test runs a solution using `SortedList`, `SortedDict` or
  `SortedSet` without an import, and checks it against the package itself where the interpreter has the package, and against the line that says
  `pip install sortedcontainers` where it has none. Until now no machine of the loop's had the real package, so the first had never run against
  it; CI's jobs install it now, and what the three runners make of the step is read from its first run. A unit test of the script that runs the
  examples checks both against a stand-in of the package, as before. No change to the extension's behaviour (BACKLOG P2-200).
- `.github/dependabot.yml`'s comment names the one exception to its rule — that a dependency the gate refuses to move is ignored —, by a
  maintainer's decision: `@vscode/test-electron` stays in the weekly groups and gets no rule. The test files whose code names a file of the
  library by a path read its transpiled `out/` folder, to hold the repository's tooling to what the library does, so a bump that recompiles
  that folder turns `npm run check` red for the reading's sake alone; that red is the signal to read the library again and remake the
  reading, not to ignore the library. A unit spec holds the library to no pin and no rule, and the comment to naming the library and
  exactly those test files, found from their code (BACKLOG INFRA-116). No change to the extension's behaviour.
- Three extension tests type "4. Keys", "7. Keys" and "41. Keys" into VS Code's own list and read it empty, as the search lists nothing for
  them since the fallback of "number. title" went (see "Changed"; BACKLOG INFRA-34b). Until then they were four, and asked VS Code what it
  shows of that fallback — the row hidden for the first two, whose lines do not match what was typed, and listed for "41. Keys" and `Keys` —,
  while a unit spec held README's examples to their table. Measured on macOS with VS Code 1.149.0 and 1.74.0. No change to the extension's
  behaviour of its own (BACKLOG INFRA-39).
- A unit spec reads three numbers more of the README and holds each to the code: the most problems this version reads — a list of
  exactly that many comes back whole, and one LeetCode counts above is refused at its first page —, the width of a row of a hint and
  how long the download of VS Code may take — a row of a cut word and a download that ends one millisecond short included. Before, two
  of the numbers were held by specs that state them by hand and the third by no spec, and the README's numbers were nobody's (BACKLOG
  INFRA-40). No change to the extension's behaviour.
- `LeetCode: Debug Examples` runs the same script as `LeetCode: Run Examples`. The claim of 1.0.5, that both commands leave no `__pycache__`
  folder beside your solution, was measured for Run Examples alone: a unit spec now starts that script as Debug Examples's configuration has
  VS Code start it — no argument, in the folder of the solution, with its environment — under a plain `python3`, beside a solution a plain
  import had just written bytecode for, and holds that the folder is left there too. The test profile has no Python extension, so no real
  debugpy session runs in the suite: what one leaves beside the solution is still not measured (BACKLOG INFRA-74). No change to the
  extension's behaviour.
- The keybinding probe downloads VS Code through the launcher's helper, as `npm run test:ext` does, instead of a copy of its own that
  was written before the two bullets below: its download now goes into a folder of the run's own under `.vscode-test` and is moved
  into place by one rename, its archive is staged in a temporary folder of the run's own, and the folders of the runs that are gone
  are removed first. The probe requires `src/test/vscodeDownload.ts` compiled, as it requires the compiled `vscodeVersion` it reads, and
  names no deadline of its own any more: the ten minutes are the helper's, and the message of the deadline the helper's. Measured on
  macOS with the library's own download of 1.74.0 through the probe's call, and with the probe itself on VS Code 1.149.0 and 1.74.0
  (BACKLOG INFRA-20c). No change to the extension's behaviour.
- The launcher of `npm run test:ext` has `@vscode/test-electron` stage the archive it downloads in a temporary folder of the run's
  own, removed whole once the call is over. The archive used to go into the temporary folder every run shares, and the launcher
  removed from it every archive of the library's naming that appeared while its own download ran — another run's in progress, since
  two runs may download together, whose unzip then failed. The folders a run leaves behind — under `.vscode-test` and in the
  temporary folder, named with the run's process id — are removed by the next run where no process has that number: a run killed
  with `SIGKILL`, or one whose last removal failed, used to leave them for ever. Measured on macOS with the library's own download
  of 1.74.0 (BACKLOG INFRA-20b). The keybinding probe's copy of the helper did the same until INFRA-20c, the bullet above. No change
  to the extension's behaviour.
- The launcher's download of VS Code goes into a folder of the run's own under `.vscode-test` and is moved into place by one rename
  once it is complete. The lanes share that folder, and `@vscode/test-electron` removes the folder of an install at the start of every
  attempt: two runs that downloaded one build into it together each removed what the other wrote, and the first to finish marked the
  folder complete while the other was still extracting into it. The library is now asked for the cache itself only where the cache holds
  that install complete; runs that start together on one build download it each. Measured on macOS with the library's own download of
  1.74.0, two started together into an empty cache (BACKLOG INFRA-20a). No change to the extension's behaviour.
- The Gotchas of `CLAUDE.md` — what was measured in VS Code, in its API and in the repository's tools, each with how it was read — are a file of
  their own, `GOTCHAS.md`, which `CLAUDE.md` loads through an import under its "Gotchas" heading. The list is moved bullet for bullet; a unit
  spec holds the import to a file that is there and the heading to the pointer alone (BACKLOG P2-38). No change to the extension's behaviour.
- The unit spec that lists every number the README states with a unit runs a reader's spec itself when the runner has not run it
  before: run alone by its title, under `.only`, in a shuffled order or with a reader's spec declared after it, it was red on every
  number it lists, each with its reader named. A reader with no spec in the file is named. No change to the extension's behaviour
  (BACKLOG INFRA-115).
- A unit spec holds the lookup of today's challenge to LeetCode's own answer, captured on 2026-11-30 (`live-daily.json`, the one capture
  of a successful lookup): its shape is what the guard takes, and the problem is asked for by the slug of the lookup. The specs written
  before answered with a shape written after the query. Whether LeetCode describes a Premium problem on its day as the challenge is still
  not captured (BACKLOG P2-31a, P2-31b). No change to the extension's behaviour.
- One helper reads the `code` of an error for `New Problem File`'s seam and for the disk behind it: `hasCode`, which the seam kept
  private, is exported and taken by `src/problemFileDisk.ts`, where a copy of its own had been left. A unit spec reads the sources and
  fails on a second function that compares an error's `code` as the helper does — for any code or for one (BACKLOG P2-34). No change
  to the extension's behaviour.
- A unit spec reads what the README states of a retry in words and holds it to the code: the waits before the first retry and before the
  second — "half a second to a second, then after one to two seconds" — against the backoff, and how many times a request is sent again —
  "twice at most", "three answers" — against the number of retries. A number stated as a rate — "42 requests/second", "5 per second" — is
  read by the list of the README's numbers too (BACKLOG INFRA-117).
- A unit spec fails when a step of a workflow file would run its command by another shell than the keyword `bash` or from a folder of its
  own: a `shell:` or a `working-directory:` on the step, or in the `run` defaults of its job or of the workflow (BACKLOG INFRA-129). As
  GitHub's documentation describes a shell of a step's own — read as remembered, not run —, it ends the step as it ends: a command that fails
  is not noticed where another follows it in the script, and a step of the gate, the extension tests or the keybinding probe could pass. Every
  step with a command of every job is read; the three checks of the VS Code build keep `bash`. `env:` and `timeout-minutes:` are not refused:
  neither changes how a step's exit code is read, as far as the item read (BACKLOG says what it did not). A second spec fails on a YAML merge key
  (`<<:`) in a workflow file: the spec's parser leaves it a key named `<<`, so what it merges would be seen by nothing. No change to the
  extension's behaviour.
- Extension tests close the editors of the `leetcode.showHeader` suite before they put the setting back and check it, as the
  `leetcode.makeRunnable` suite does. A failed check used to throw out of that teardown first, and the next suite found the dirty untitled
  editor the one before had typed into (measured on VS Code 1.149.0). A unit spec, `src/test/unit/suiteTeardown.test.ts`, reads the spec file as
  TypeScript and is red where a teardown that closes the editors and checks a setting closes them after a statement that writes a setting or
  checks one or makes the closing under a condition, and where a suite of its table has no such teardown left or has a second hook that writes
  or checks without closing. No change to the extension's behaviour (BACKLOG P2-65).
- The unit spec that reads `src/fetchAndInsert.ts` for what the seam awaits between its step and its edit counts a `continue` put between
  the two in a waiting loop around them (BACKLOG P2-371): the step is called in one iteration and the edit in the next, after the loop's
  wait, where the reading said that nothing is awaited. Read are the loops the `continue` passes — those it leaves, and the one it goes on
  with —, and each of them that waits is counted: a `for await` asked for its `return` as a `continue outer` leaves it for a plain loop
  around it, and a `for` whose head declares `await using`, left, its resource given up. A plain loop among them, a `continue` before the
  step and one after the edit count nothing. No change to the extension's behaviour.
- That spec counts too what such a `continue` passes on its way out besides loops (BACKLOG P2-404): an `await using` declared before it in
  a block it closes — the loop's body and a `switch` among them —, given up and awaited before the edit of the next iteration, and what
  waits in the `finally` of a `try` it leaves, where it read that nothing is awaited. No change to the extension's behaviour.
- That spec counts too what the next iteration of the loop such a `continue` goes on with evaluates before the edit (BACKLOG P2-432): a
  wait standing before the step in the loop's body — in a `finally` there too —, and one in the condition or the incrementor of its head,
  where it read that nothing is awaited — save where that iteration calls the step again before the edit, which then follows the step
  called last. No change to the extension's behaviour.
- That spec reads what a `continue` passes on its way by the same rule (BACKLOG P2-438): where the next iteration calls the step again
  before the edit, a waiting loop the `continue` goes on with or leaves, an `await using` of a block it closes and a `finally` it runs wait
  before that second call, and are no longer counted. No change to the extension's behaviour.
- That spec reads a later iteration with no `continue` too (BACKLOG P2-437): with the step in a loop whose iteration may not call the edit
  after it — the edit after the loop, or the two under branches —, a wait the loop may evaluate before the edit, before the step in the
  text or after the edit, and an `await` in its head read as it ends, are counted, where it read that nothing is awaited. No change to the
  extension's behaviour.
- The unit spec that reads `src/fetchAndInsert.ts` for what the seam awaits between its step and its edit refuses a source that does not
  parse, naming the parser's first diagnostic by its line and its message (BACKLOG P2-372). The parser still gives nodes of such a source:
  a seam in little with a brace too many and one with a keyword misplaced were each read as "nothing is awaited" — a green reading of a
  seam that is no code. No change to the extension's behaviour.
- Unit tests state what the starters of LeetCode's thirteen captured answers show, on which the code of a file made runnable rests
  (`src/test/unit/text/capturedStarters.test.ts`): none of their 201 starters holds a carriage return, and in the twelve Python starters the
  extension offers an empty body is a line of spaces alone under a one-line `def` — no `def` runs over two lines and no body holds a comment —,
  so the rule that writes `pass` needs no widening. A real `python3` takes each of the twelve made runnable, and refuses each as the crawler
  hands it over with the setting off. README no longer says the starters were not captured. No change to the extension's behaviour
  (BACKLOG P2-63).
- CI keeps each downloaded VS Code build in GitHub's cache under a key that names the version. Before, the key was new for every run, so
  every run restored the build of the run before it, and downloaded the newest release again as soon as one was published. Each job now
  finds out the build it will download (`node out/test/ciVersions.js`), restores it by that key before its tests, and saves it after
  them whatever the tests said: a job whose tests failed has the build as whole as one whose tests passed. Not from a cancelled job, not
  a build the job restored, and not one whose download is not complete: only a build that `@vscode/test-electron` marked complete is
  saved. Nothing of it has run on GitHub yet — what the actions do is read from their documentation —, so the first run's log lines
  are a maintainer's to read (BACKLOG INFRA-172). No change to the extension's behaviour (BACKLOG INFRA-12c).
- The step of CI that says whether a downloaded VS Code build is complete is run by a unit spec as the workflow holds it, by
  bash: a build `@vscode/test-electron` marked complete answers `complete=true`, and a build whose download was cut off, a build of
  another version alone and no folder of builds at all answer `complete=false`, which the save reads. The three jobs hold the one
  script, and the file the library marks a build with, the folder it keeps the builds in and the name it gives a build's folder are
  read from the library's own module, so that the script's names cannot drift from the download's without a red gate. Run by
  macOS's bash alone: not by the bash of Git for Windows, nor the ubuntu runner's. No change to the extension's behaviour
  (BACKLOG INFRA-12e).
- CI's step that names the VS Code builds (`node out/test/ciVersions.js`) takes an argument for the job that runs on the oldest VS Code
  the extension declares: `node out/test/ciVersions.js floor` prints and appends `floor=<version>` alone and asks the update service
  nothing, where the step without the argument asks for the newest stable release and ends the process with 1 where it cannot read the
  answer. That job runs on a version `package.json` names, so an outage of the service does not fail it. Any other argument ends the
  process with 1 before anything is asked. The CI workflow runs each form in its job, to key the VS Code cache on the builds
  (BACKLOG INFRA-124; INFRA-12c). No change to the extension's behaviour.
- A unit spec no longer turns a green gate red at random on macOS: `hears a real pipe closed under a Node writing to it`
  (`src/test/unit/brokenOutput.test.ts`) starts a Node over a pipe, closes the reader's end and asks what ended the Node. Its control
  held the kernel's answer to one errno, `EPIPE`; macOS answers `ENOTCONN` too — about one child in a hundred where eight write at
  once —, and five red runs of that spec are recorded, the message read twice, `ENOTCONN` both times. The control now asks for the
  write's error, whichever errno the kernel names, and for the death it caused (BACKLOG INFRA-153). No change to the extension's
  behaviour.
- The unit test that keeps the extension suite from reading activation state through its own copy of a module
  (BACKLOG P2-382) counts a top-level `const` something is written through, and by a decision not what a call, a
  destructuring assignment, a `for` head or a parameter writes: each form has its pinned test, and where the reading is
  says so. No change to the extension's behaviour.
- Extension tests pin what the two commands of a link and `LeetCode: Show Hints` hand VS Code for a `URL:` line whose address
  holds `$(name)` — the syntax of an icon, to VS Code: the address and the slug as they came, into messages, the title of the list
  of hints, a hint's row and the message of a problem with no hints. Pinned as a known quirk, for BACKLOG P2-23 to measure and
  to flip — and measured since, by BACKLOG P2-23a and P2-23b: a hint's row is made harmless, the rest is shown as it came.
  No change to the extension's behaviour (BACKLOG P2-70a).
- Extension tests pin what the two commands of a link and `LeetCode: Show Hints` do with the terminal's accessible buffer focused. On a VS Code
  that can focus it — 1.149.0 — each reads the buffer as a file: the link the terminal printed is acted on and its problem asked for, where the
  buffer is no file of the user's; on 1.74.0, which cannot, the problem fetched last is. Pinned as a known quirk, for BACKLOG P2-58 to flip. Theirs
  is the suite's last file, for the buffer stays the active editor. No change to the extension's behaviour (BACKLOG P2-70b).
- The header of the unit spec `src/test/unit/examples.test.ts` names where each captured answer it reads came from — for LeetCode's answers of
  2026-11-30 and 2026-12-01: the script a human made them with, the day, and the BACKLOG item whose record says what each holds —, and CLAUDE.md's
  "Network" convention asks as much of every capture's header: a capture made after 2026-11-28 is a human's, since the loop is offline. No change
  to the extension's behaviour (BACKLOG P2-299).
- The unit spec `src/test/unit/text/comments.test.ts` of a re-fetch in MySQL — problem 175 written with its examples kept, one of their
  lines changed since — takes its problem from `problem175()`, the helper above it, which the two KNOWN QUIRK specs under it took it from
  already, and asserts nothing the helper asserts. Its answers are as they were. No change to the extension's behaviour (BACKLOG P2-370).
- What axios rejects with at a cancel — `ERR_CANCELED` "canceled" — is built in one function of the HTTP seam, `cancelledError`, where
  `sendWithTimeout` and the crawler's wait before a retry each built its own copy. No change to the extension's behaviour (BACKLOG P2-384).
- The unit tests build LeetCode's HTTP 429 — with its `Retry-After` header, or without one — in one helper of
  `leetcodeCrawler.network.test.ts`, for the specs of the retries and for those of the problem list's download, where each had a copy
  of the same lines. No change to the extension's behaviour (BACKLOG P2-385).
- A unit test holds the keybinding probe's loop without the extension — the five states of an editor and the three places outside
  it — to judging each first key by what VS Code's log says of it, no command and no chord, and by the state having been seen. Until
  now a judge weakened to the log's chord alone passed the unit tests and every real run that passes; the two loops with the extension
  were held already. No change to the probe or to the extension's behaviour (BACKLOG INFRA-123).
- The keybinding probe holds each first key, in the five states of an editor it presses with the extension, to what the `when`
  clauses of its chords allow there — read, as elsewhere in the probe, by one key, `editorTextFocus`. In the two states with the focus in no editor — the find widget open, a notebook in command
  mode — a chord that asks for an editor's focus does not apply, so a first key that only such chords have is no longer held to
  start a chord there: it is not pressed in them, and the run says so in a line of its own. The first key of the default chords
  has six that work everywhere but in a terminal, so it is pressed in every state as before, and starts a chord in each.
  Measured on macOS with VS Code 1.149.0 and 1.74.0. No change to the extension's behaviour (BACKLOG INFRA-122).
- The unit spec `src/test/unit/suiteImports.test.ts` no longer exempts `LeetCodeCrawler` by name. The class reached two regular
  expressions of `src/text/examples.ts` that kept their cursor at the module's level, written before each use — no copy's cursor was
  ever stale —, and an exemption by name hides any module state the class would reach later. Every pattern of that module that keeps a
  cursor is now made where it is read. The spec's reading of a top-level `const` written through, which those two stood for on the
  tree, is held now on text of the spec's own (BACKLOG P2-383). No change to the extension's behaviour.
- The keybinding probe piped into `head` no longer dies of the failed write and leaves its profile behind: a failed write to its
  stdout or to its stderr is taken as Ctrl+C — the instance it started is closed and its profile removed, and the script ends with
  130. Before, the error had no listener, the script ended of it, and the profile stayed in the temporary folder. No change to the
  extension's behaviour (BACKLOG INFRA-150).
- CI finds out which VS Code a run will download before the download does, as `@vscode/test-electron` resolves it:
  `getJson` asks the update service at the library's address and for as long as the library waits, and `newestStable` reads
  the answer as the library does — the first stable release the extension's `engines.vscode` admits. The step
  `node out/test/ciVersions.js` outputs that release (`stable=<version>`) and the oldest version the extension supports
  (`floor=<version>`); where it cannot read the service's answer it fails and outputs nothing. The CI workflow runs the step in
  each of its jobs, to key the VS Code cache on the two, so that a build is downloaded once per release (BACKLOG INFRA-12a,
  INFRA-12b). No change to the extension's behaviour.
- The README's "Daily Challenge" section said the daily problem came as "a Python docstring with Python3's starter code
  by default" — as if a `.java` file got Python at the default, the reading the diagram of "How It Works" gave until 1.0.5. The
  sentence says what the default does, as the diagram does: by default a docstring or comments in the language of the file, with
  its starter code; Python3 otherwise. A unit test holds the sentence to what the default of `leetcode.language` chooses and to
  how today's challenge is written in that language. No change to the extension's behaviour.
- The keybinding probe presses the first key of the six chords that work outside an editor with the file tree of the Explorer and
  with the Output panel focused in the instance with the extension as well, where each must start a chord and nothing more is
  pressed; until now those two places were measured without the extension alone. Measured on macOS with VS Code 1.148.0 and
  1.74.0. No change to the extension's behaviour (BACKLOG INFRA-68a).
- The keybinding probe presses the first key with the Command Palette open on its input as well — without the extension it must be
  bound to nothing there; with it, the chords that work outside an editor must start —, and it holds the notebook's state to what it
  is, command mode: a cell focused, its editor not. Until now the page said only that the focus was in the notebook, which holds
  with a cell's editor focused too. Measured on macOS with VS Code 1.148.0 and 1.74.0. No change to the extension's behaviour
  (BACKLOG INFRA-68b).
- CI's job on Windows runs `npm run check` and the extension tests before the keybinding probe, as its Node 22 and 24 jobs do. Until
  now it ran the probe alone, and neither the gate nor the extension tests had run on Windows; what they do there is read from
  the job's first result after a push. The three specs of the unit tests that skip themselves on Windows stay as they are. No
  change to the extension's behaviour (BACKLOG INFRA-64).
- The README's "Keyboard Shortcut" section said the Windows/Linux chords were not measured, and `Ctrl+D` and `Ctrl+Alt+J` with
  them. CI has measured them since: on Windows every check of the keybinding probe passed, and on Linux some. The section says
  now, for macOS, Linux and Windows, where the first key, `Ctrl+D` and the chords were measured and what was not, and a unit
  test holds its two lists of chords to what the probe presses to the end and to what it does not. No change to the extension's
  behaviour.
- Three specs of the extension suite hold what the list does once a difficulty prefix is typed away, before the newer search
  answers: a star clicked makes the rows again and they stay unmarked, left to VS Code's filter as the rows of any search without
  the prefix; and the focus is on the first row, as it is after every keystroke — VS Code's own doing, measured on 1.74.0,
  1.148.0 and 1.149.0; the rows made anew do not move it further. No change to the extension's behaviour (BACKLOG P2-340).
- Three specs of the extension suite end pending, not red, where the window of the test has lost the desktop's focus — taken by another
  window, another VS Code starting — between its reading of the focus and the key or the list it waits for: the two of `fetchAndInsert`
  whose key typed after the problem reached no file, and the one of `Show Hints` whose list did not hide. With the focus the window's,
  each is red as before: no assertion is dropped or weakened, and one is read after those that need no key. Measured on macOS with VS
  Code 1.149.0. No change to the extension's behaviour (BACKLOG P2-377).
- The keybinding probe presses the first key in the Problems view as well, with a problem of an opened file listed and its row
  focused — without the extension it must be bound to nothing there; with it, the chords that work outside an editor must start —,
  and leaves the place as it was, the file closed. Until now the list of a panel was nowhere the key was pressed: of a panel, the
  Output panel's code editor alone was measured. Each wait of the place that runs out is an error saying how long was waited,
  as a terminal's is. Measured on macOS with VS Code 1.149.0 and 1.74.0. No change to the extension's behaviour (BACKLOG INFRA-125).
- The keybinding probe presses the first key in a notebook's edit mode as well, with the editor of a cell focused — without the extension it
  must be bound to nothing there; with it, every chord applies there and its first key must start a chord —. Edit mode is reached from
  command mode by Enter, a key of VS Code's own, and the probe holds the state to what Escape runs there, `notebook.cell.quitEdit`, as well
  as to that binding's `when` clause. Until now edit mode, the state a notebook is typed in, was nowhere the key was pressed. Measured on
  macOS with VS Code 1.149.0 and 1.74.0. No change to the extension's behaviour (BACKLOG INFRA-126).
- `.vscodeignore` keeps every `*.log` out of the package, as `.gitignore` does: vsce reads no `.gitignore`, and to it `*.log` names the
  root's files alone, so `**/*.log` is there too; `manifest.test.ts` pins both lines and lists a folder of its own with vsce (INFRA-14).
- `.vscodeignore` keeps a file out from below the root as from it: to vsce a line without a slash names the root's files alone,
  so every such line of the file has a `**/` twin under it now — `bun.lock`, `package-lock.json`, `tsconfig*.json`, `CLAUDE.md` and
  the rest. `*.vsix` is the one without, as vsce's own defaults hold `**/*.vsix`. `manifest.test.ts` reads the lines from the file
  and lists a folder of its own with vsce for each, a file at the root and ones one and two folders below it (INFRA-145).
- Ctrl+C, a kill or a closed terminal during the download of VS Code no longer leaves the archive it staged (up to 372 MB) in the
  temporary folder: the launcher of `npm run test:ext` removes it and exits 1, as an interrupt of a launch does (INFRA-161), and the
  keybinding probe removes it beside its instances' profiles (INFRA-21).
- The launcher of the extension tests no longer dies of a closed output (`npm run test:ext | head`) and leaves its VS Code holding
  the profile: a failed write is taken as Ctrl+C, which ends that VS Code, and the run exits 1, during the download too (INFRA-10,
  INFRA-161).
- A closed output during the second launch of `npm run test:ext` no longer leaves that launch's folder and its profile in the
  temporary folder: once that VS Code has closed with status 0 after the interrupt, the test library ends the launcher itself past
  the launch's cleanup; both are removed on the launcher's exit as well (INFRA-146).
- A SIGTERM — `kill <pid of the launcher>` — or a SIGHUP while a launch of `npm run test:ext` runs is taken as Ctrl+C is: the test library
  closes its VS Code, the second launch's folder and profile are removed, and the launcher exits 1. Before, the launcher ended on the spot with
  the signal, VS Code went on with nobody reading it, and that folder and profile stayed in the temporary folder (INFRA-152). Measured on
  macOS with each signal sent to the launcher by itself; a terminal's closing, which sends SIGHUP as it takes the output away, was not run.
- The launcher of `npm run test:ext` no longer waits for ever for a VS Code whose main process does not take the interrupt's signal —
  stopped, or hung: SIGINT is emitted again 5 s after the interrupt, which makes the test library kill that VS Code and the processes it
  started, and the launcher exits 1. Before, it ran on until Ctrl+C was pressed a second time; measured on macOS with the main process
  stopped, in both launches: the second launch's folder and profile are removed on that exit, as after a graceful close. No change to
  the extension's behaviour (BACKLOG INFRA-159).
- A stand-in of VS Code in a unit test of the launcher's second signal printed the line the test waits for before it bound its listener
  of SIGINT, so the launcher's first SIGINT could end it in the window between the two lines: one run in seven on one machine was red
  by it, `Exit code: SIGINT` where `Exit code: 0` is expected. The stand-in binds its listener before it prints the line, and a unit
  test holds it to that order. No change to the extension's behaviour (BACKLOG INFRA-191).
- The two stand-ins of the launcher in the same unit tests print the line their test waits for once their listeners are bound, by a
  comment alone until now; a unit test holds each to that order by whole lines. For the stand-in of the SIGTERM and SIGHUP rows the line
  moved first turned those rows red in five of six, on one machine. No change to the extension's behaviour (BACKLOG INFRA-192).
- `npm run check` compiles the extension's own sources against the types of Node 16 as well — the Node of the oldest VS Code's
  extension host — (`npm run compile:node16`, `tsconfig.node16.json`). `tsconfig.json` compiles against the Node types of the
  tooling, 22, and so accepted a typed call that exists from Node 17 on, which the floor's host cannot make; one now fails the
  gate, naming file and line. The sources as they stood compiled clean. No change to the extension's behaviour (INFRA-148).
- The development tree's `cross-spawn` (eslint's) moved from 7.0.6 to 7.1.2, out of a critical advisory (GHSA-ghv9-86vm-4v8m); the two
  findings `npm audit` still names — `minimatch` under vsce, `serialize-javascript` under mocha 10 — are dev-only and recorded as
  accepted; the runtime tree has none (INFRA-13).
- Dependabot no longer proposes a new major of `@types/node`, which follows CI's oldest Node (22) and is now pinned by
  `manifest.test.ts`; its version updates are allowed for the development dependencies alone (beside the ignore rule for `axios`, until
  a human reads Dependabot's reference); `dependabot.test.ts` reads each pinned rule from the gate's pins and `package.json` (INFRA-11).
- The keybinding probe sees a key from the desktop in a terminal where VS Code logs it by a soft dispatch alone, as on Linux, and
  reports a failed check there as `DISTURBED`; a line VS Code logs in chord mode names the key it resolves (BACKLOG INFRA-132).
- The keybinding probe closes every toast before it brings about the state with no editor, so on VS Code 1.74.0 the copy-link chord
  no longer waits on the open-link chord's toast; a state not seen says which part was missing, and a command not seen says when the
  window lacked the desktop's focus (BACKLOG INFRA-140; INFRA-111 not reproduced in 18 floor runs).
- The keybinding probe's instance without the extension waits until VS Code's built-in extensions have registered their keybindings —
  a key of markdown's, pressed in a markdown file, starts its chord — instead of sleeping 3 s (BACKLOG INFRA-112).
- The keybinding probe reads each key of a chord from where the key before it stopped reading VS Code's log (BACKLOG INFRA-113a).
- The keybinding probe presses a key again, three attempts at most, in a state it did not get to — on VS Code 1.74.0 a completion
  provider registered late re-runs the suggest list under it — and says at which attempt it got there and why the ones before did
  not (BACKLOG INFRA-111).
- The extension's own sources can no longer go around the compile that checks them against the types of the oldest supported VS Code's Node
  without saying so. ESLint refuses a `require()` — also one made by `createRequire` or reached through `process.mainModule` — and a
  `@ts-ignore`, `@ts-nocheck` or `@ts-expect-error` in them, where each let a call to what that Node lacks pass the compile. A unit test
  holds that compile to the extension's own sources — none of which may declare a module, augment the global scope, be no module or carry a
  triple-slash reference — beside the libraries, VS Code's types and Node 16's. A cast to `any` is still lint's warning, as before
  (BACKLOG INFRA-154). No change to the extension's behaviour.
- The keybinding probe closes every toast before it presses a key in a list: in a notebook in command mode and in edit mode, in the file
  tree of the Explorer and in the Problems view. With a toast up, Escape hides it instead of clearing the list or leaving the cell, and a
  notebook's edit mode took a second or a third attempt in five of eleven runs on macOS; in one run of each of VS Code 1.149.0 and 1.74.0
  since this, no list state did (BACKLOG INFRA-127). No change to the extension's behaviour.
- This section has one `### Development` heading and one `### Fixed`, where it had each twice: the bullets of the second of each follow
  those of the first, in their order. A unit test of `readme.test.ts` refuses a heading that comes twice under one version of the file
  (BACKLOG INFRA-165).

## 1.0.5

### Highlights

- **Every language LeetCode offers, not Python alone**: the problem goes into your file as comments of its language, above
  LeetCode's starter code for it — the language of the file by default, or the one the setting `leetcode.language` names.
- **New commands**: `LeetCode: Fetch Daily Problem`, `LeetCode: New Problem File`, `LeetCode: Refresh Problem List`,
  `LeetCode: Open Problem in Browser`, `LeetCode: Copy Problem Link`, `LeetCode: Show Hints`, `LeetCode: Run Examples` and
  `LeetCode: Debug Examples` (Python).
- **A faster, fuller search**: every search runs over LeetCode's whole problem list, kept for a day, by number, title or
  both, with `e:`, `m:` or `h:` in front for a difficulty; problems can be starred as favourites.
- **Fetching again updates in place**: a problem fetched again into a file that holds its description replaces the
  description and keeps your code.
- **Honest errors and retries**: a failure says what went wrong, a passing failure is retried, and every request has a
  deadline (`leetcode.requestTimeoutSeconds`).
- **New default shortcut, `Option+Cmd+J Cmd+L` / `Ctrl+Alt+J Ctrl+L`**: the old one took `Cmd+D` (Add Selection To Next
  Find Match) away from every editor. Every command has a chord of its own that starts the same way.
- **A status-bar item, `LeetCode`**, and settings to keep the examples, drop the header, insert at the cursor, make Python
  starter code runnable and pick a folder for problem files.

The full list follows.

### Added
- **Cancel on `LeetCode: Refresh Problem List`**: its progress notification has a Cancel button, which stops the download of the
  problem list — no page more is asked for, nothing of it is kept, the list kept before stays — and shows no message. A search
  waiting for the same download still gets the list.
- **A cap of 2 minutes on the download of the problem list**: all its pages and their retries together, by a search or by
  `LeetCode: Refresh Problem List`. Past it the download ends with `The problem list could not be downloaded in time` and keeps
  nothing; before, a LeetCode answering each page just inside its deadline kept the wait going for about ten minutes.
- **Favourites**: every problem in the list of `LeetCode: Fetch Problem` and `LeetCode: New Problem File` has a star. Click it
  to keep the problem as a favourite, again to drop it. The favourites are listed before anything is typed, in the order they
  were starred, and come first among the problems a search finds, even past its first 10 matches. They are kept in VS Code's storage for the extension, from
  one session to the next, and Settings Sync carries them to your other machines.
- **Command `LeetCode: Run Examples`** (`Option+Cmd+J Cmd+E` / `Ctrl+Alt+J Ctrl+E` in the editor): runs the solution in the
  active Python file on the problem's examples and writes `PASS` or `FAIL` for each — with what came back and what was
  expected —, the count, and what the solution printed, to the Output channel `LeetCode: Run Examples`. The problem is the one
  named in the file's `URL:` line, and no other. Linked lists and trees are built from LeetCode's lists and turned
  back into them; a float is compared within 1e-5; LeetCode's usual names (`List`, `deque`, `Counter`, `heappush`, `inf`,
  `lru_cache`…) need no import — `SortedList`, `SortedDict` and `SortedSet` (the package `sortedcontainers`) too when the interpreter has
  it; when it does not, the line of the `NameError` for one of them ends with `pip install sortedcontainers`. `bisect` is the module: write
  `bisect.bisect_left(…)` or `bisect_left(…)`, not a bare `bisect(…)`. Python alone: the interpreter of `python.defaultInterpreterPath`, else
  `python3`, stopped after 10 seconds; a file with changes is saved first; the script runs from the system's temporary folder, so nothing is
  written into your project. The examples of a design problem (`LRUCache`, `MinStack`: a class the examples make and call)
  are run too: each example makes a new instance by its first call and calls the rest of its methods in order; a failure
  names the call. So are the examples of a problem whose method returns nothing and changes an argument in place (`void`, as
  `Rotate Array` and `Merge Sorted Array` do): the method is called, and the argument LeetCode names is compared with the
  example's output after the call — a linked list or a tree too (`Reorder List`, `Flatten Binary Tree to Linked List`):
  LeetCode's captured answers for the two name the argument as the output, and it is read back from the nodes it was built
  from. README's "Run Examples" and Troubleshooting say more.
- **Command `LeetCode: Debug Examples`** (`Option+Cmd+J Cmd+G` / `Ctrl+Alt+J Ctrl+G` in the editor): runs the same examples
  under the Python extension's debugger, so a breakpoint in the solution stops them; the report goes to the Debug Console. The
  configuration is the command's own (nothing is written to `.vscode/launch.json`), and the interpreter is the one the Python
  extension selected. The problem is the one named in the file's `URL:` line, and no other. Without the Python extension a
  message offers to install it; the extension does not depend on it. README's "Debug Examples" and Troubleshooting say more.
- **A shortcut for every command**, each a chord that starts with the first pair of `LeetCode: Fetch Problem`'s,
  `Option+Cmd+J` (Mac) / `Ctrl+Alt+J` (Windows/Linux), and ends with a letter: `D` for `LeetCode: Fetch Daily Problem`, `N`
  for `LeetCode: New Problem File`, `R` for `LeetCode: Refresh Problem List`, `O` for `LeetCode: Open Problem in Browser`,
  `C` for `LeetCode: Copy Problem Link` and `I` for `LeetCode: Show Hints` — `Option+Cmd+J Cmd+D` / `Ctrl+Alt+J Ctrl+D` and
  so on. `LeetCode: Fetch Problem`'s stays `Option+Cmd+J Cmd+L` / `Ctrl+Alt+J Ctrl+L`, in a focused editor; the new ones work
  wherever the focus is but in a terminal, which keeps the first pair for its shell. README's "Keyboard Shortcut" lists them
  all. Measured on macOS with VS Code 1.148.0: the first pair starts every chord, and the chords of the daily command and of
  `LeetCode: New Problem File` run them; those of the other four run them too, as the keybinding probe presses them since (see
  "Development"); the Windows/Linux chords were not measured.
- **A status-bar item, `LeetCode`**, at the left of the status bar: a click runs `LeetCode: Fetch Problem` (its tooltip says so).
  To have it there from the start, the extension now activates once VS Code has started (`onStartupFinished`), not at its
  first command; it asks LeetCode for nothing until a command does. Right-click the status bar to hide the item.
- **Command `LeetCode: Fetch Daily Problem`**: inserts the problem LeetCode features today — its description and starter
  code, in the language the setting `leetcode.language` and the active file choose, as `LeetCode: Fetch Problem` does: a
  docstring and Python3's starter code by default — at the top of the active file, without a search. Run it from the
  Command Palette or with its shortcut (see below). It asks LeetCode which problem today's challenge is, then
  fetches that problem like a picked one, and reports a failure with the same messages as
  `LeetCode: Fetch Problem`; a setting that names no language is reported the same way too, before LeetCode is asked.
  When LeetCode answers without a daily challenge, the message says so
  (`LeetCode did not return today's daily challenge`).
- **Setting `leetcode.keepExamples`** (default `false`): turn it on to keep the Examples section of a problem in
  the inserted docstring, as plain text. By default the examples are still removed. The setting is read each time a
  problem is fetched — by `LeetCode: Fetch Problem`, by `LeetCode: Fetch Daily Problem` and by
  `LeetCode: New Problem File` — so a change applies to the next problem you fetch.
- **Setting `leetcode.showHeader`** (default `true`): the docstring starts with the problem's header — its title, its
  number and difficulty, its topics and its URL on LeetCode. Turn it off to insert the description and the Python3
  starter code alone. Like `leetcode.keepExamples`, it is read each time a problem is fetched — by `LeetCode: Fetch
  Problem`, by `LeetCode: Fetch Daily Problem` and by `LeetCode: New Problem File` — so a change applies to the next
  problem you fetch.
- **Retries**: a request that fails for a cause that may pass — no connection, no answer in time, HTTP 429, a server error
  (HTTP 5xx) — is sent again, twice at most, after a jittered wait of half a second to a second, then one to two seconds.
  After an HTTP 429 the wait is what LeetCode's `Retry-After` asks, up to 30 seconds; a longer one is reported at once. A
  refusal (GraphQL `errors`, another HTTP error, an answer of an unexpected shape) is reported at once, as before. The pages of
  the list of all problems share two retries, so a failing LeetCode gets at most two requests more than the pages.
- **Setting `leetcode.requestTimeoutSeconds`** (default `15`): every request to LeetCode now has a deadline. A request LeetCode
  has not answered after that many seconds is given up and reported as `LeetCode did not answer in time`, and cancelled, so that it
  does not go on in the background — before, a connection that hung left the progress notification spinning until the system gave up. From `1` to `600`; a value the setting does not
  take (`0`, a negative number, more than `600`, a string) counts as `15`. It is read at each request, and each page of the problem list has
  its own deadline.
- **Setting `leetcode.cacheTtlMinutes`** (default `5`): for how many minutes a problem fetched once is served again from memory
  before LeetCode is asked for it again — `0` asks every time. A value the setting does not take (a negative number, a string)
  counts as `5`. It is read each time a problem could be served from memory, so a change applies at once, to the problems
  fetched before it too. The list of all problems the search runs over is still kept for a day.
- **Setting `leetcode.makeRunnable`** (default `false`): turn it on to insert a starter code that runs as it is — `from typing
  import *` above it, `pass` in every body LeetCode left empty under a one-line `def` or `class`, and an
  `if __name__ == "__main__":` block with a call of the method for each example of the problem, as
  `print(Solution().twoSum(nums=[2,7,11,15], target=9))`. A tree or a linked list is passed as LeetCode's list of values, the
  expected output is not written next to a call, and a problem whose `Input:` stands alone on its line gives no call; a starter
  of a shape the tests do not know — a `def` wrapped over two lines — may still need
  a `pass` by hand. Like `leetcode.keepExamples`, it is read each time a problem is fetched — by `LeetCode: Fetch
  Problem`, by `LeetCode: Fetch Daily Problem` and by `LeetCode: New Problem File` — so a change applies to the next problem
  you fetch.
- **Setting `leetcode.workspaceFolder`** (default empty): the folder a problem's own file goes into, as an absolute
  path or one inside the workspace's first folder; empty means a folder named `leetcode` there. `~` is not expanded and
  `..` is taken as written, so a relative path can leave the first folder; on Windows, give the path its drive letter.
- **Setting `leetcode.language`** (default `auto`): the language `LeetCode: Fetch Problem`, `LeetCode: Fetch Daily Problem` and
  `LeetCode: New Problem File` write a problem in. Set it to one of the values the setting offers, as LeetCode names them (`java`,
  `cpp`, `golang`, `kotlin`, `python3`, …), and the description goes into the file as comments of that language, above the starter
  code LeetCode gives for it. At `auto` the language is the file's, and Python3 for a file in none of them — and for the file
  `LeetCode: New Problem File` makes, as the command reads no file. A value the setting does not offer is reported when any of the
  three commands runs, and nothing is fetched.
- **Setting `leetcode.insertPosition`** (default `top`): where `LeetCode: Fetch Problem` and `LeetCode: Fetch Daily Problem` put a
  problem in the file that was active. `top`: above its first line, as before the setting existed. `cursor`: where the cursor is, in
  whole lines — above the cursor's line when the cursor is at that line's start, and below that line otherwise; no line of the file is
  cut in two, and nothing of it is removed. The setting is read when the problem is inserted, and a value it does not offer is `top`.
  `LeetCode: New Problem File` writes a file of its own and does not read it.
- **Command `LeetCode: New Problem File`**: puts a problem into a file of its own and opens it. Pick the problem in the
  list `LeetCode: Fetch Problem` shows, with the same search. The file is named after the problem and its language (LeetCode's
  number, its own slug and the extension of the language: `1-two-sum.py`, `1-two-sum.java`; a language that shares its extension
  with another says itself before it, `175-combine-two-tables.postgresql.sql` — see "Changed") and holds the same description and
  starter code as an inserted problem, in the language `leetcode.language` names — Python3 at `auto`. A file that
  exists already is opened and left as it is, never overwritten. It goes into the folder of the setting
  `leetcode.workspaceFolder`; with no folder (none open in VS Code and the setting not absolute) the command reports that and
  does nothing. No file needs to be open, and nothing is inserted into an editor.
- **Command `LeetCode: Refresh Problem List`**: downloads LeetCode's problem list again, whatever the list kept for 24 hours
  says, and reports how many problems it holds. Run it when a problem published since the list was downloaded is not
  found. Every window is to search over the refreshed list from its next search on: another window takes it from VS Code's
  storage, which keeps it, because its own copy is the older — not measured with two windows (see README). When LeetCode
  does not deliver it, the command reports the cause and the list the extension had is left as it was. No file needs to be
  open.
- **A difficulty filter in the search**: start what you type in the list of `LeetCode: Fetch Problem` and
  `LeetCode: New Problem File` with `e:`, `m:` or `h:` and the search runs over the Easy, Medium or Hard problems alone —
  alone (`m:`), or before a number (`h: 4`), a title (`e: sum`) or "number. title" (`m: 1. sum`); the letter may be typed in
  either case. Every row shows its problem's difficulty, as before. The rows of such a search stay listed whatever you
  type, as VS Code's own filter would hide them: no line of a problem contains the prefix. They stay until the next search
  answers, and Enter before that fetches the one that has the focus. Typed away, the prefix no longer keeps them: what is left
  is an ordinary search, and VS Code's filter narrows them at once to those whose line matches it.
- **Commands `LeetCode: Open Problem in Browser` and `LeetCode: Copy Problem Link`**: the first opens a problem's page on
  LeetCode in the browser, the second puts the page's address on the clipboard and says which one it copied. Neither asks
  LeetCode: the address is the `URL:` line of the docstring at the top of the active file, or else that of the problem
  fetched last since the extension was loaded; with neither, the command says so.
- **Command `LeetCode: Show Hints`**: asks LeetCode for the hints of the problem at hand — the problem named in the `URL:` line
  of the docstring at the top of the active file, or else the one fetched last since the extension was loaded — and reveals
  them one at a time in a list: the first hint when they arrive, the next on Enter, the newest on top and with its rows
  together (Enter clears the text typed in the list: while text stands, VS Code may list the rows in an order of its own);
  Enter on the last hint, Escape and the focus leaving close the list. With no problem at hand the command says so and asks LeetCode for
  nothing; a problem LeetCode lists no hints for is reported by a message, and a failed request as `Error: ` with the cause.
  A hint is a spoiler, so nothing is asked for until the command runs, and the hints are not kept. No answer of LeetCode's to
  the hints query is captured for the tests, so the field is not verified against LeetCode (BACKLOG P2-73).

### Security
- The bundled HTTP client `axios` is updated from 1.13.2 (the locked version) to 1.21.1, with `follow-redirects`
  1.16.3 and `form-data` 4.0.6. This fixes every advisory `npm audit` reported against the packaged code.
- A development dependency, the packaging tool `@vscode/vsce`, is updated from 2.32.0 to 4.1.1. It no longer brings
  `markdown-it` and `linkify-it` into the development tree, which `npm audit` had reported through it. No change to the
  extension's behaviour. npm's audit count for the whole dependency tree went from 5 to 4. The finding for `mocha` 10.x through
  `serialize-javascript` stays and is accepted: neither is in the package, and the mocha version with the fix cannot run on
  the oldest VS Code this extension supports. The other findings are not named yet. `.vscodeignore` now names `.vscode-test`
  and `handoff` themselves, because vsce 4 treats a folder that is a symbolic link as one file.
- `package-lock.json` records for every package where its tarball came from and its hash. 42 of its 407 entries named a
  version alone — among them the 18 packages that ship with the extension as dependencies of `axios` —, so the file pinned
  none of them: `npm ci` accepted whatever the registry itself vouched for under that name and version. It now checks
  each package against the hash in the file. No installed version changed.

### Development
- The keybinding probe (`scripts/test/keybinding.test.js`) no longer ends in an error on Linux when it presses a key in a terminal: there
  VS Code logs such a key only in the soft dispatch the terminal asks of its keybinding service, named by its scan code
  (`ctrl+alt+[KeyJ]`), which the probe now reads in a terminal; a key no line names there is reported as not dispatched by that
  service, and the run goes on. Anywhere else such a key is the probe's error, as before (BACKLOG INFRA-130). No change to the
  extension's behaviour.
- `npm run watch` (VS Code's default build task, which F5 runs first) bundles `out/extension.js` again after every compilation, before
  it reports the compilation done: until now tsc's watch left its unbundled file in place of the bundle at every save, so F5 did not
  run what ships and the suite's bundle spec failed. It is `scripts/watch.js`, TypeScript's watch with the `bundle` script (BACKLOG
  P2-153). No change to the extension's behaviour.
- A unit spec, `src/test/unit/suiteImports.test.ts`, fails on an extension spec that imports a function reading the state `activate`
  keeps in a module other than `src/extension.ts`: VS Code runs the bundle, whose copy of that state the module's own file does not
  see (BACKLOG P2-152). No change to the extension's behaviour.
- Added the test and lint toolchain (`npm test`, `npm run lint`, `npm run check`, `npm run test:ext`).
  No change to the extension's behaviour.
- `npm run lint` now passes (the 7 errors are fixed). The two errors `fetchProblem` rethrows now carry the
  original error as `cause` (since "Fixed" below, `fetchProblem` throws typed errors instead).
- Added continuous integration (`.github/workflows/ci.yml`): every push and pull request runs `npm ci`,
  `npm run check`, the extension tests and the keybinding probe (`node scripts/test/keybinding.test.js`) on Node 22 and 24,
  and in a job of its own, on Node 22, the extension tests again on the oldest VS Code the extension declares
  (`npm run test:ext:floor`); a third job, on Node 22 and Windows, runs the keybinding probe again, without a virtual display. A
  unit test checks the workflow file, because GitHub Actions cannot be run locally.
- `src/test/unit/ciWorkflow.test.ts` holds every job of every workflow file to a checkout: the first step of each job that runs steps is
  `actions/checkout`, at whatever version. Until now the step could be taken out of a job with the gate green, and the job failed on
  GitHub alone — without the repository's files, `npm ci` finds no lockfile. A job that only calls a reusable workflow is not held
  to it. No change to the extension's behaviour.
- `src/test/unit/ciWorkflow.test.ts` no longer fails as a whole when a job of `ci.yml` is renamed or removed. Until then the file did not
  load — one `TypeError`, `Tests no tests` — in place of every spec's verdict. The jobs `ci`, `floor` and `windows` are asked for in a
  spec of their own, which is red by name; each spec that reads a missing job is skipped with that as its reason, and never passed.
  No change to the extension's behaviour.
- Added `src/leetcodeApi.ts`, the HTTP seam for LeetCode's GraphQL API: an injectable transport and a typed
  error for every kind of failure (not found, Premium-only, no Python3 starter code, network, timeout,
  rate limit, block, GraphQL error). `fetchProblem` and the search report these errors: see "Fixed".
  The search now sends its requests through this module too, so the crawler no longer calls `axios` itself.
- `fetchProblem` now asks LeetCode for a problem's topics (`topicTags`) as well, and the problem it resolves with carries them
  and its URL (`https://leetcode.com/problems/<slug>/`). Neither was shown until the header gained its `Topics:` and
  `URL:` lines — see "Changed". LeetCode serves the field as a list of `{ name }`, for Premium-only problems too (answers captured on 2026-11-30, BACKLOG P2-46).
- The crawler now remembers the problem `fetchProblem` last resolved with — one from its cache too — and hands it out
  through `lastFetchedProblem()`; `docstringUrl` (`src/text/python.ts`) reads the `URL:` line back from the header of a
  document's docstring. The two commands of a link (P1-10d) and `LeetCode: Show Hints` read both (see "Added").
- The crawler can now fetch a problem's hints, `fetchHints(slug)`, in a request of their own that asks for `hints` alone and
  keeps nothing. A failed request and an answer of an unexpected shape are reported as a `LeetCodeError`, as every request
  reports them. It is the request of `LeetCode: Show Hints` (see "Added"). No answer of LeetCode's to this query is captured under
  `src/test/`, so the field is not verified against LeetCode (BACKLOG P2-73).
- Added `src/text/hints.ts`: `hintRows`, the rows a hint becomes for a list — at most 50 characters, wrapped at its spaces —; `hintList`, the rows of the
  hints shown so far, the newest on top; and `problemSlug`, the slug in the address of a problem's page. `LeetCode: Show Hints` is built
  on them (see "Added").
- Added `src/text/literal.ts`: `parseLiteral(text)` reads the value of an example as LeetCode writes it — `[2,7,11,15]`, `"abcabcbb"`, `null`, `[1,null,2,3]`,
  a list among lists — and `pythonLiteral(literal)` writes the same value as Python writes it. It is the first slice of `LeetCode: Run Examples`
  (BACKLOG P1-11a), and nothing uses it yet. No change to the extension's behaviour.
- The crawler can now ask for a problem's examples, `fetchExamples(slug)`, in a request of their own that asks for `content`,
  `exampleTestcases` and `metaData` alone and keeps nothing: the description as text with its examples kept, LeetCode's test cases and its
  `metaData`, as LeetCode sent them. A failed request and an answer of an unexpected shape are reported as a `LeetCodeError`, as every request
  reports them. It is the request of `LeetCode: Run Examples` (BACKLOG P1-11b); no command calls it yet, so no change to the extension's
  behaviour. LeetCode's answers to this query, captured since, show `exampleTestcases` as one text, an argument per line: the crawler takes
  that text and hands it over line by line, and refuses a list as an answer of an unexpected shape (BACKLOG P2-95).
- Added `src/text/exampleCases.ts`: `exampleCases(source)` reads what `fetchExamples` resolves with into one record per example — the method's
  name, each argument as a Python expression by its type in `metaData` (a linked list or a tree as a call of the helper that builds it), what the
  method returns, and the expected output from the description's `Output:` lines (`exampleOutputs(text)`) — or refuses the problem by a reason
  of its own. The third slice of `LeetCode: Run Examples` (BACKLOG P1-11c); nothing uses it yet, so no change to the extension's behaviour.
- Added `src/text/runnerScript.ts`: `runnerScript(cases, solutionPath)` writes the Python script of `LeetCode: Run Examples` — it imports the
  user's file under a module name of its own (a main block in it does not run), calls the method of a new `Solution` on each example by
  name, turns a returned linked list or tree back into LeetCode's list, compares (a float within 1e-5), and reports `PASS` or `FAIL` with got
  and expected, a method that raises with the last line of its traceback, and the count — to the file its first argument names, else to the
  error output. The `ListNode`/`TreeNode` helpers are in it. The fourth slice (BACKLOG P1-11d); nothing uses it yet, so no change to the
  extension's behaviour.
- Added `src/runExamples.ts`: `runExamples(crawler, deps)`, what `LeetCode: Run Examples` does behind a seam — on the active Python file (saved
  first), the problem found as the two link commands find it, its examples asked for under a progress indicator, the runner's script written to a
  folder of its own under the system's temporary folder and removed after, Python (`python.defaultInterpreterPath` when set, else `python3`) started
  on it with a report file and stopped after ten seconds, and the report, what the solution printed, or why Python did not report, in an Output
  channel. The fifth slice (BACKLOG P1-11e); no command runs it yet, so no change to the extension's behaviour.
- Added `src/debugExamples.ts`: `debugExamples(crawler, deps)`, what `LeetCode: Debug Examples` will do behind a seam — on the active Python file
  (saved first) whose docstring names the problem (no fallback to the last fetch), the runner of Run Examples written to a temporary folder and
  started by `vscode.debug.startDebugging` with an inline `debugpy` configuration (`src/text/debugConfiguration.ts`), the folder kept for a
  restart of the session until the next run; without the Python extension, a message with an install button. BACKLOG P1-12a; no command runs it yet, so no change to the
  extension's behaviour.
- Added `src/showHints.ts`: `showHints(crawler, deps)`, what "LeetCode: Show Hints" does behind a seam — the problem found as the two link
  commands find it, its hints asked for under a progress indicator, and a list that reveals them one at a time, the newest on top —, and
  `showHintsCommand`, what the command runs: the same, with a rejection reported as `Error: ` with the cause (see "Added").
- The description pipeline (Examples removal, HTML → text) moved out of the crawler into two pure modules,
  `src/text/examples.ts` and `src/text/html.ts`, which are tested directly. No change to the extension's behaviour.
- The docstring formatting and the uncommenting of class definitions (`TreeNode`, `ListNode`) moved out of `extension.ts` and
  the crawler into a third pure module, `src/text/python.ts`, which is tested directly. No change to the extension's behaviour.
- The parsing of a search query moved out of the crawler into a pure module, `src/search/query.ts`, and the step that fetches
  a picked problem and inserts it moved out of the command into `src/fetchAndInsert.ts`. Extension tests drive that
  function with a fake fetch. No change to the extension's behaviour.
- Added `src/text/runnable.ts`: `runnableCode(code, calls)` builds the code of a file that runs as it is — `from typing
  import *`, `pass` in every body LeetCode left empty under a one-line `def` or `class`, and an `if __name__ == "__main__":` block
  with the calls it is given. The setting `leetcode.makeRunnable` asks for it (see "Added").
- `src/text/runnable.ts` gained `exampleInputs(text)` and `sampleCalls(code, inputs)`: the calls of a file made runnable. The first reads
  the input of each example from the description, as LeetCode states it (`nums = [2,7,11,15], target = 9`); the second makes each a call of
  the starter's method — `print(Solution().twoSum(nums=[2,7,11,15], target=9))` — or none, where the input reads no other way (a design
  problem's, or an integer with leading zeros). The setting `leetcode.makeRunnable` asks for them (see "Added").
- Added `src/search/local.ts`: `searchProblemList`, the search over a list of problems that is in memory already — what a
  number, a title and "number. title" find in that list, and in which order (lowest number first; an id that is not a
  number last). Every search uses it (see "Changed").
- `src/test/unit/readme.test.ts` holds the README's "Search Examples" to the search: for each input of the table, the first
  problems the search lists over a list of the README's own problems must be the numbers its row names, and the "8" of the
  features row and of Quick Start must find 8, 80, 81 and 82 first. The README already said what the search does. No change
  to the extension's behaviour.
- The row of `841. Keys` in the README's "Search Examples" says what VS Code shows of the search's fallback — the problems whose title
  contains "Keys", whatever their number, when none of them has the typed number: VS Code hides such a line unless it matches what was
  typed, so "4. Keys" and "7. Keys" show nothing, and to find those problems the title alone is to be typed (`Keys`). A unit test holds
  the row to it. No change to the extension's behaviour.
- `src/test/unit/readme.test.ts` holds the numbers the README states for the search to the code, each way: the pause after a keystroke, the
  most problems the list shows, how long a fetched problem is kept and how long the problem list is are read in digits from every place the
  README states them, and the command and the crawler must do what they say. Another number in the README alone fails `npm run check`, and so
  does another in the code alone; until now each was a spec's and the README could state another with the gate green. While the README says
  "a day" of the problem list, its hours must be 24. The numbers of the diagram in "How It Works" are held to the search as well. No change
  to the extension's behaviour.
- `src/test/unit/readme.test.ts` lists every number the README states with a unit of those numbers — `ms`, `s`, `problems`,
  `hours`, `minutes` — and fails on one that no reader reads, naming the line and what to do: a reader that holds the code to
  it, or a name in the spec as no code's ("2-3 minutes per problem"). Until now each reader knew one phrasing, and the README
  could state the same number otherwise with the gate green. Two numbers no reader read have one now: the limit in the
  Favourites section, and the 2 minutes the download of the problem list is given, held to the code as the others are. No
  change to the extension's behaviour.
- `src/test/unit/readme.test.ts` counts a number of the README as read only from what a reader's spec read in the run. A
  reader is one thing now — its phrasing and the spec that holds the code to it, in one table, `READERS`, from which the
  specs are run. Until now the list of every number took a reader's phrasing for its spec, so a spec deleted, or
  emptied, left its number held to nothing with the gate green (BACKLOG INFRA-71). No change to the extension's
  behaviour.
- `src/test/unit/readme.test.ts` reads the seconds the README states. Its list of every number the README states with a unit had no
  `seconds`, and read a unit in its plural alone, after whitespace: the deadline of a request (15 seconds by default), the limit of "Run
  Examples" (10), the longest `Retry-After` (30), the wait of an HTTP 429 without one (five to ten) and what follows from those (20, 46 to
  48, about a minute) were the code's and nobody's. Each has a reader that holds the code to it, as the search's numbers have, and so
  has the download's deadline in seconds (`120`). The list reads `seconds`, and a unit in any form: singular, abbreviated, hyphenated,
  behind an entity ("1 hour", "5 min", "24-hour", `300&nbsp;ms`). No change to the extension's behaviour.
- The diagram in the README's "How It Works" is drawn again. It had three boxes — "User Input", "LeetCode API" and "Format & Insert" —
  with the search under the first and "Fetch Problem Description + Python3 Code" under the second: no stage for the search of its own,
  and the starter always Python3's. The search now has a box of its own, "Problem List (kept for 24 hours)", before LeetCode's: every
  search runs over the problem list the extension keeps, which is downloaded once a day, and asks LeetCode for nothing. LeetCode's box is
  the problem picked. The last box says that the starter code is in the language `leetcode.language` chooses: the file's language by
  default, Python3 otherwise. A unit test reads the diagram box by box and holds it to sentences of the README's text, written in the
  spec, and to the code for the search and for the default language. No change to the extension's behaviour.
- `src/test/unit/readme.test.ts` checks the README's Troubleshooting table the other way round too: every `LeetCodeError` a source under
  `src/` raises — read as TypeScript, so a string, a template, either branch of a conditional and a string constant — must carry a piece of
  the table's first column. A new error message without its row failed no test until now. No change to the extension's behaviour.
- `npm ci` ends with npm's `allow-scripts` warning: two packages, `@vscode/vsce-sign` and `fsevents`, have install scripts that no
  `allowScripts` entry covers. That warning is expected: by decision (2026-11-30) it is left unanswered, so do not run `npm approve-scripts`.
  A unit test, `src/test/unit/manifest.test.ts`, fails `npm run check` on an entry and on a third package with an install script. The
  decision was to leave both scripts off, and that is open still (BACKLOG INFRA-37): in the one install looked at, npm 11.16.0 ran
  `@vscode/vsce-sign`'s postinstall — it copied a binary npm had installed already —, although `fsevents` declares no script and
  `npm run package` does not sign. No change to the extension's behaviour.
- Added `src/text/languages.ts`, the first slice of support for more than Python3 (BACKLOG P1-1): the languages a problem can be
  written in — LeetCode's slug of each, its VS Code languages, the extension of its files and the syntax of its comments — and
  the choice between them from the setting `leetcode.language` and the editor's language. Nothing used the table at this step, and
  the setting was not contributed: both came with the command (P1-1d, see "Added"). No change to the extension's behaviour.
- `formatProblemContent` (`src/text/python.ts`) can now write a problem's header and description in the comments of a language other than
  Python3 — a `/* */` block or a `//`, `#` or `--` line comment — and leaves a blank starter out. Every problem the crawler resolves
  with says which language it is written in (`language`; `python3` until the crawler fetches the starter of another language,
  BACKLOG P1-1c). At this step no command wrote in another language, and every file was written as before: LeetCode's
  Python3 starters are neither blank nor open with a shebang, the two cases in which the text differs for Python3. No change to
  the extension's behaviour.
- The crawler's `fetchProblem(number, name, titleSlug, language)` and `fetchDailyProblem(language)` take the language to fetch a problem
  in — LeetCode's `langSlug`, Python3 when none is given — and pick the starter LeetCode names by it (BACKLOG P1-1c, the third slice of
  support for more than Python3). The problem cache is keyed by the language as well, and a starter is found by its `langSlug` alone. A
  problem LeetCode offers no starter in that language is reported with `no-snippet`: the message names how to ask for one LeetCode offers,
  the same for Python3 since P1-1d, and says so when there is none. A language the extension does not support is refused
  before LeetCode is asked, with the new error kind `unsupported-language`. The class definitions LeetCode ships as comments are
  uncommented, and `leetcode.makeRunnable` applies, to a Python starter alone (Python3, Pandas). `LeetCode: Fetch Problem` passes a
  language since P1-1d, `LeetCode: Fetch Daily Problem` since P1-1e and `LeetCode: New Problem File` since P1-1f (see "Added"),
  the last from the setting alone: it reads no editor, so `auto` is Python3 there.
- The list of `LeetCode: Fetch Problem` — the QuickPick, the pause after a keystroke and the hand-over of the pick — moved
  out of the command into `src/pickProblem.ts`, which takes the crawler and the list as arguments. Extension tests drive it
  with a list of their own and a search they answer by hand, so the rows, the fetch of the picked problem and the
  handling of late answers are tested. `src/extension.ts` now makes one crawler for both commands.
- Added `node scripts/test/keybinding.test.js`. It starts the VS Code that `npm run test:ext` downloads and checks what
  that VS Code does with each chord keybinding in `package.json`: without the extension, the first key of a chord must be
  one that VS Code binds to nothing; with the extension, the chord must run its command and `Cmd+D` / `Ctrl+D` must still
  be Add Selection To Next Find Match. Run against the old default shortcut `Cmd+D Cmd+L`, both fail: `Cmd+D` is not
  free and, with the extension, no longer Add Selection To Next Find Match — see "Changed".
- The keybinding probe no longer hangs, leaks or passes on the manifest alone. A VS Code window that stops answering fails it
  after 30 s. Ctrl+C, a kill or a closed terminal end its VS Code instances and remove their temporary profiles. It needs
  Node 22 or later and says so at once; it refuses to run without a compiled `out/extension.js`; and with the extension a
  chord counts as running its command only when the command's list opens, so an extension that fails to activate fails the probe.
  A unit test, `src/test/unit/keybindingProbe.test.ts`, tries its deadlines and its refusals without starting a VS Code.
- The keybinding probe no longer takes a list for the one thing a chord's command can show. It keeps a table of what it can
  see of each command — a QuickPick, for the two list commands — and presses a chord to the end only for those. A chord for
  any other command (the daily command asks LeetCode and shows no list) gets no further than its first key and is reported as
  `SKIP`, never `PASS`; a run in which the probe judges no chord fails. That unit test holds the table to the manifest.
  Measured with two throwaway chords, since `package.json` contributes one. No change to the extension's behaviour.
- The keybinding probe's download of VS Code has a deadline: ten minutes, extracting included. Past it the probe fails with a
  message — until now such a download waited until something else ended it, CI's limit of 30 minutes among them — and the archive
  it staged in the temporary folder is removed where it stages one — a zip on macOS. @vscode/test-electron's own timeouts end a
  request, and a pause between two bytes of a download, after 15 s; a download that keeps coming slowly, or an extraction that
  hangs, has none of its own. A folder the download was extracting into under `.vscode-test` is left as it is: without its
  `is-complete` file the library never uses it, and it removes it before it downloads into it again. The probe's unit test tries
  the deadline without a download. No change to the extension's behaviour.
- `npm run test:ext` and the floor run get the same deadline for their download of VS Code (`src/test/vscodeDownload.ts`): ten
  minutes, after which the run fails with a message and the archive it staged is removed where it stages one — a zip on macOS.
  `src/test/runTest.ts` downloads through that module and hands `runTests` the executable, so that `runTests` — which downloads with
  no deadline when it is given none — downloads nothing itself; VS Code is launched as before. A unit test,
  `src/test/unit/vscodeDownload.test.ts`, tries the deadline without a download and holds the launcher to those two statements. No
  change to the extension's behaviour.
- Both deadline messages — the keybinding probe's and that of `npm run test:ext` — say where an archive is staged and where none is:
  a zip is staged in the temporary folder on macOS, and is removed; on Linux `@vscode/test-electron` streams a `.tar.gz` into `tar` as it
  comes, and on Windows it reads a zip into memory, so neither stages a file and there is nothing to remove. Until now both said that the
  archive it staged is removed — an archive that on Linux and on Windows never exists. Read in the library's own code (3.1.0), where a unit
  test reads it too: a library that stages elsewhere, or under another name, turns it red. No change to the extension's behaviour.
- The extension tests are red when no test ran. Until now `npm run test:ext` and the floor run passed on the failures alone: a run in
  which the test runner counted no test — the suite's files emptied by a merge, for example — reported none and was green. Such a run
  now fails with `No extension test ran: the runner counted no test.` A spec of the suite, `src/test/suite/suiteRun.test.ts`, hands
  the code that ends a run a run of its own for each outcome. No change to the extension's behaviour.
- The keybinding probe judges a chord for `LeetCode: Fetch Daily Problem` instead of skipping it. It closes the editors, takes the focus off
  whatever has it, and presses the chord there: the command then reports that there is no editor before it asks LeetCode, and the probe passes
  the chord only when VS Code's log names the command and the page shows that message. The last key is pressed only once the probe sees that
  state, so no chord can make it ask LeetCode. A chord with a `when` that is false there (`editorTextFocus`) does not start, and the probe says
  so. The command contributes no chord yet (BACKLOG P1-13), so this changes nothing in a run today. On the way: a wait that ran out no longer
  ends in "stopped answering" — the last read of a wait gets at least 2 s; the probe reads the oldest supported VS Code's wording of a chord's
  first key, so that it passes there too; and the line of a chord that runs its command now says "and the probe sees …". No change to the
  extension's behaviour.
- The keybinding probe presses each chord's first key in four more states of an editor, without the extension: with the suggest
  widget and the find widget open, in snippet mode and in a Python file. VS Code binds most keys by the `when` clause of the
  binding, in some states alone; in each the first key must still be bound to nothing, or the probe fails — as it does when it
  does not get to a state. For an open widget it knows the state from VS Code's own log (after the key, Escape is bound to
  the command that leaves it); for the open file, from the tab's label. So a covered window, which renders nothing, cannot
  make it pass. Measured on macOS with VS Code 1.74.0 and 1.148.0:
  `Option+Cmd+J` is bound to nothing in all four. No change to the extension's behaviour.
- The keybinding probe proves that a VS Code it started is ready before its first check reads it. It switches on VS Code's
  keybinding log from the Command Palette, where it now presses Enter only once the row the palette lists first is that
  command's — it waited a fixed 800 ms —, and then presses a key, which must leave a line in the log. A start in which the
  command did not run, or the key was not logged, is reported as `AGAIN` and tried again, three attempts in all; one that never
  gets there ends the run with an error that says so, where the first check used to fail with "its troubleshooting log has
  changed". For each key the probe reads that key's own lines of the log, so a keystroke from the desktop that lands in the
  window after it is not taken for it. On macOS the probe passed its 12 checks on VS Code 1.148.0 in 3 runs in a row and once
  on 1.74.0. A unit test tries the start, the palette's row and the reading of the log without starting a VS Code. No change to
  the extension's behaviour.
- `bun.lock` is no longer tracked; `package-lock.json` is the only lockfile, and `.vscodeignore` now lists it explicitly.
  `package.json` declares no `activationEvents` any more: since VS Code 1.74.0, the oldest version this extension
  supports, a contributed command activates its extension by itself. `@types/vscode` is pinned to `~1.74.0`, so the
  compiler rejects APIs that older VS Code lacks. A unit test, `src/test/unit/manifest.test.ts`, checks the types range,
  the absent `activationEvents` and the two ignore files. No change to the extension's behaviour.
- The README now says what the code does. It said the problem is inserted "at cursor position" (it is inserted at
  the top of the file), and its demo was hand-written with Markdown bullets and a numbered list where the
  extension emits `•` bullets; the demo is now the text the extension builds. The README also says how many
  problems a search lists and how long answers are cached, and sends contributors to `BACKLOG.md` instead of a
  four-line list of ideas. A unit test, `src/test/unit/readme.test.ts`, holds the README to `package.json`, to the
  error messages the code raises and to the demo's text.
- The "Project Structure" of the README lists the files under `src/` one by one, with what each does; it named two, then
  deferred to a file that is not in the package. The same unit test holds that list to the folder: from now on a change that
  adds, moves or removes a TypeScript file under `src/` — outside the folders of specs — fails `npm run check` until the README
  lists it. No change to the extension's behaviour.
- Added `npm run test:ext:floor`: the extension tests on the oldest VS Code the extension declares (`engines.vscode`),
  not only on the newest. Its first run showed that the test runner, mocha 12, could not even load there, so mocha
  is now on 10.x, which passed on both versions (11 was not tried). The floor run fails when it is not on that VS Code
  version. Unit tests check the script and keep the runner on that major. No change to the extension's behaviour.
- Added `src/problemFile.ts`: how the file of a problem is named — `1-two-sum.py`, after LeetCode's number of the problem,
  its own slug and, since P1-1f, the extension of its language — and where it goes: in the folder of the setting
  `leetcode.workspaceFolder` (an absolute path, or a path inside the workspace's first folder), by default in a folder named `leetcode` there. The command that uses it is under "Added"; until then nothing did, and
  the setting was not contributed yet. No change to the extension's behaviour on its own.
- Added Dependabot (`.github/dependabot.yml`), configured to open pull requests once a week: for newer GitHub Actions
  in the CI workflow, and for newer dev dependencies — minor and patch updates together, each major version on its own.
  It leaves the runtime dependency `axios` alone, and what `npm run check` pins: `@types/vscode` (it follows the oldest
  VS Code the extension supports) and the major versions of mocha. A human reviews and merges the pull requests. A unit
  test checks the file, because Dependabot runs on GitHub only. No change to the extension's behaviour.
- CI hardening (`.github/workflows/ci.yml`): a job gives up after 30 minutes instead of GitHub's default of six hours, and a newer
  push to the same branch, tag or pull request cancels the run still in progress instead of letting it run to its end. The unit test
  of the workflow now also reads every workflow file: each job that runs steps declares a timeout, and the npm scripts it calls exist.
  No change to the extension's behaviour.
- `src/problemFile.ts` also holds `createProblemFile`, the step that puts a picked problem into its own file: a file that exists
  already is opened and left as it is, without asking LeetCode; otherwise the problem is fetched, written to a new file — never
  over one that appeared meanwhile — and the file is opened. Nothing ran it until the command under "Added". No change to the extension's behaviour on its own.
- Added `src/problemFileDisk.ts`: the disk behind two of the seam's `deps` — whether a problem's file is there already (a missing
  file is no failure), and how a new one is written so that nothing is written over. Nothing used it until the command under "Added". No change to the
  extension's behaviour.
- Added `src/newFile.ts`: `newProblemFile`, what the command `LeetCode: New Problem File` runs once a problem is picked (under "Added"). It
  hands `createProblemFile` the folder of the setting `leetcode.workspaceFolder`, the disk, the editor and VS Code's progress and
  messages; a value of the setting that is not a string counts as unset. Until P1-9f no command ran it, and the setting was not
  contributed yet. No change to the extension's behaviour.
- The crawler keeps the list `fetchProblemList()` fetched for 24 hours, in its memory and in the extension's
  `globalState`: a list fetched less than a day ago is served without a request, also to a later activation, and calls
  made while the list is being fetched share that download. The list is whole or there is none: an answer that counts
  no problems is an error (`LeetCode did not return the problem list`), one that lists fewer problems than LeetCode
  counts — a page that comes back short — is an error (`has an unexpected shape`), and a count above 10,000 problems
  is refused (`LeetCode says it lists`). Every search takes the list (see "Changed").
- Added `LeetCodeCrawler.fetchProblemList()`: every problem LeetCode lists — its number, title, slug, difficulty and whether
  it is Premium-only — asked for in pages of 100, one page after the other, until LeetCode's count is reached
  (42 requests for the 4,124 problems of 2026-11-28). Every search takes the list (see "Changed"). A search now also reports
  an answer as an error when an entry does not say whether the problem is Premium-only, as it already did for an entry without a title. No other change to the extension's behaviour.
- The extension is compiled with TypeScript 5 (5.9.3, from 4.9.5), still `strict` and to CommonJS; the compiler reported nothing
  new. ESLint 10.16.0 and typescript-eslint 8.74.0 accept it unchanged. VS Code 1.74.0 stays the oldest supported version. No
  change to the extension's behaviour. The compiler stays on 5.x until typescript-eslint supports 6.1 and later: a unit spec holds
  it there, and Dependabot proposes no major version of it.
- An end-to-end acceptance pass in the extension tests (`src/test/suite/acceptance.test.ts`): every contributed command, run through
  its seam on one crawler that answers from captured LeetCode answers, Run Examples with a real `python3` on a good and a bad
  solution. Unit specs hold README's features, shortcut and settings tables and this section to the commands and settings
  `package.json` contributes. No change to the extension's behaviour.
- The keybinding probe (`node scripts/test/keybinding.test.js`) presses four more chords to the end: those of `LeetCode: Refresh
  Problem List`, `LeetCode: Open Problem in Browser`, `LeetCode: Copy Problem Link` and `LeetCode: Show Hints`, whose last keys
  no run had pressed. The three that report with no file are pressed with no editor, where each reports its message before it asks
  LeetCode, opens a browser or writes the clipboard, as the daily command's chord is. The probe starts the VS Code that carries
  the extension with a proxy for HTTP and HTTPS on a port of 127.0.0.1 that nothing listens on, so that no command in it can ask LeetCode:
  the chord of `LeetCode: Refresh Problem List` is judged on the message that LeetCode cannot be reached. Still pressed to their
  first key alone: the chords of `LeetCode: Run Examples` and `LeetCode: Debug Examples`. Measured on macOS with VS Code 1.148.0
  and 1.74.0. No change to the extension's behaviour.
- The keybinding probe (`node scripts/test/keybinding.test.js`) presses each distinct first key in a state reached for it alone, and
  leaves the state after the key where the state has an undo. It reached each state once for every key and undid it once: with two
  first keys — which only a manifest for that run had, as the one committed has one — the second was pressed in the probe's own file
  where "a Python file open" was asked for, and in the Explorer, whose list the first key's Escape had cleared, for the command that
  focuses it gives no row the focus again. A key of VS Code's own, `down`, is pressed after that command. A unit spec holds the order
  of reach, key and undo. Measured on macOS with VS Code 1.148.0 and 1.74.0: with two first keys every check passes on both. No
  change to the extension's behaviour.
- The keybinding probe (`node scripts/test/keybinding.test.js`) presses each chord's first key in three more places of the window,
  without the extension: with the file tree of the Explorer and with the Output panel focused — where six of the chords apply too, by
  `when: !terminalFocus` —, and in a terminal. In the Explorer and in the panel the key must be bound to nothing, as in the editor
  states; for the Explorer's tree the instance without the extension opens the folder of the probe's files. In a terminal no chord
  starts, so the key is pressed there once and what VS Code resolved it to is reported, not held to nothing — and with the extension
  the first key is pressed in a terminal again and must start no chord. A terminal that does not open is an error that says so.
  `src/test/unit/keybindingProbe.test.ts` holds the three commands the probe runs there, where it gives the key in each, that error,
  and a state not reached to no pass. Measured on macOS with VS Code 1.148.0 and 1.74.0: `Option+Cmd+J` is bound to nothing in all
  three, and starts no chord in a terminal. A run takes about ten seconds more than before. No change to the extension's behaviour.
- Two specs of the extension suite hold the folder of a solution to what it held after `LeetCode: Run Examples` ran. They — and
  a unit spec that has a real `python3` run the runner for the same — start Python with `PYTHONDONTWRITEBYTECODE` and
  `PYTHONPYCACHEPREFIX` out of its environment, whatever VS Code or the test runner was started with: before, with one of them
  set, they passed while the runner still wrote the folder. A second unit spec pins the runner's line. No change to the extension's
  behaviour.
- The keybinding probe prints the checks of each first key as soon as that key was read, in each state: a later key whose read
  fails no longer takes the checks of the keys before it with it (INFRA-76). No change to the extension's behaviour.
- A suite spec holds the list of `LeetCode: New Problem File` to the favourites' rows of P2-122: a favourite is listed with the title
  and the difficulty the kept problem list holds for it, before anything is typed, as on the list of `LeetCode: Fetch Problem` (P2-291).
  No change to the extension's behaviour.
- A unit spec no longer pins the whole line that makes the extension's one crawler: it holds that there is one and that it is
  given the store of the problem list, and an older spec holds each reader of a setting to it. A new setting no longer changes
  the spec. No change to the extension's behaviour.
- A unit spec holds every default message function of a command to a case of the extension suite that runs it: a new
  default without a case is red. No change to the extension's behaviour.
- The acceptance pass of the extension suite drives the problem list through the suite's one list of its own, not a third
  copy. No change to the extension's behaviour.
- A spec of the extension suite that starts a command again when the window lost the desktop's focus now prints a
  `[LIST-RETRY]` line for each retry and counts them in its failure. No change to the extension's behaviour.
- The two specs of the extension suite that hold the folder of a solution after `LeetCode: Run Examples` now read what the
  solution's Python saw of `PYTHONDONTWRITEBYTECODE` and `PYTHONPYCACHEPREFIX`, set by the specs themselves: a run that still had
  one is red. No change to the extension's behaviour.
- The same two specs skip themselves where Python writes no bytecode even with nothing set — where the folder they read
  would prove nothing —, as the unit spec of the runner does. No change to the extension's behaviour.

### Changed
- **The marketplace description and the README's opening name every language**: they said the extension writes Python3 code; they
  now say it writes in 19 of the languages LeetCode offers — the language of your file by default, Python3 otherwise, or the one the
  setting `leetcode.language` names —, and the README's rows "Clean Docstrings" and "Starter Code" name the setting (P2-76).
- **The README's demo shows a problem in Java too**: Two Sum as the extension writes it in a `.java` file — the description in a block
  comment above LeetCode's Java starter —, below the Python3 one (P2-75).
- **README's "Problem Link" names a file in another language**: the link commands read a Python docstring alone, so a file written
  in another language's comments gives no address, and the commands then give the problem fetched last — the file's own only when
  it was the last one fetched (P2-77).
- **An empty problem file is filled**: `LeetCode: New Problem File` fills an empty file (zero bytes) at the problem's path with the
  problem — "Filled the empty … with …" — instead of opening it empty; a file with content is still opened as it is, never written
  over. A folder with the file's name is no longer opened: the command names it in a message of its own.
- **A problem file says which language it is in where another language shares its extension**: `LeetCode: New Problem File`
  names the file of Pandas, MS SQL Server, PostgreSQL and Oracle with LeetCode's slug of the language before the extension
  (`1-two-sum.pythondata.py`, `175-combine-two-tables.postgresql.sql`); Python3's and MySQL's files keep the extension alone
  (`1-two-sum.py`, `175-combine-two-tables.sql`), as every language's file did. So a file made in MySQL is no longer the file
  the command opens for the problem in PostgreSQL, and the other dialect's starter is to be had.
- **A problem LeetCode offers in Pandas alone goes into a `.py` file in Pandas**: asked for Python3 or MySQL — what `auto` asks for in a
  `.py` and in a `.sql` file — and offered in neither, the crawler writes the problem in the one language LeetCode offers that shares the
  file, so a `.sql` file gets a problem LeetCode offers in one SQL dialect in that dialect. Up to now both were reported as having no
  starter, and the setting `leetcode.language` had to name the language. No other language is swapped for another: asked for Pandas, a
  problem LeetCode offers in Python3 alone is reported as before, and so is one LeetCode offers in two dialects and not in MySQL. The
  file `LeetCode: New Problem File` makes is still named by the language it asks for (BACKLOG P2-60).
- The download of the problem list asks LeetCode for what the extension reads of each problem — its number, title, slug,
  difficulty and whether it is Premium-only — instead of twelve fields, so each of its pages is smaller.
- **README's Troubleshooting names `LeetCode: Show Hints` in the row of `Error: ` and VS Code's message**, which the two link
  commands had to themselves: should VS Code's progress notification or its list fail, the command reports that as `Error: ` with
  VS Code's message, and the row says so now. No message changes. The command's tests run the function behind it under VS Code's
  own progress notification for the first time: a failed request and a successful one both end without a rejection on VS Code
  1.148.0 and 1.74.0 (P2-274).
- When you switch to another file while LeetCode answers `LeetCode: Fetch Problem` or `LeetCode: Fetch Daily Problem`, the file you
  ran the command in is shown again and takes the problem, instead of `Could not insert the problem`. Only a file closed meanwhile
  is reported.
- A file shown again that way takes the focus only when it is shown over the file you switched to in its own group and that
  file had the focus: what you type next goes into the problem's file. With the focus in a file of another group it is not
  taken: what you type there keeps going there. (A focus moved on from that file to the terminal or a QuickPick meanwhile is not
  told apart: the file shown again takes it there too.) And when the file is shown in another group meanwhile, the problem
  goes in there, and no group changes what it shows.
- A side of a diff editor — the modified side or the original side — counts as the file being shown: shown there meanwhile — in
  another group, or over the file's own group —, the file takes the problem there, and the diff's other side is left alone.
- Two error messages no longer claim that their failure is usually temporary, which nothing showed: `LeetCode refused the
  request … and returned no data` (an HTTP error with a JSON body but no GraphQL errors) and `LeetCode did not return data, but
  an error page or an empty body` now end with `Try again later.`
- **An HTTP 429 without `Retry-After` waits longer**: five to ten seconds (jittered) before each of the two retries, instead of
  the half second to two seconds of the other retried failures, which keep that wait. At worst 20 seconds of waiting before the
  message `LeetCode is rate-limiting requests`.
- **The extension ships as one script.** esbuild bundles it, `axios` included, into `out/extension.js`: the package holds
  that file, the manifest, README, CHANGELOG, LICENSE and the icon — 8 files and 187 KB, where it held 383 files and 870 KB,
  of them 347 under `node_modules`. VS Code loads one file at start-up instead of 215 scripts. No change to what the commands do.
- **Every command is in the category `LeetCode`**, so the Command Palette lists them together, each as `LeetCode: <title>`.
  `Fetch LeetCode Problem` is now `LeetCode: Fetch Problem`; the other commands keep the names they had. A keybinding of your
  own names the command by its id, `leetcode.fetchProblem`, which did not change.
- **A problem fetched again into a file that holds its description replaces it.** `LeetCode: Fetch Problem` and
  `LeetCode: Fetch Daily Problem` find the description they wrote for that problem at the start of the file — known by its
  header, the problem's number in it — and put the new description in its place instead of above it. Before, the description
  and the starter code were in the file twice. The code under the description stays as it is and the starter code is not written
  again; the message says so (`Replaced the description of …`). With the setting `leetcode.insertPosition` at `cursor`, the
  description is replaced when the cursor is in it or above it; below it, the problem goes in where the cursor is, as before.
  Another problem's description, one written with `leetcode.showHeader` off and a docstring of your own are left alone: the
  problem goes in where the setting says, as before.
- **The default shortcut is now `Option+Cmd+J Cmd+L` (Mac) and `Ctrl+Alt+J Ctrl+L` (Windows/Linux)**. Up to 1.0.4 it was
  `Cmd+D Cmd+L` / `Ctrl+D Ctrl+L`. VS Code gives an extension's chord priority over its own command for the same first
  key, so while this extension was installed, `Cmd+D` / `Ctrl+D` was no longer Add Selection To Next Find Match. With the
  new first key that command works again. Measured on macOS with VS Code 1.148.0 and its default keybindings; the
  Windows/Linux chord is the counterpart of the measured one and has not been measured yet. To get the old shortcut
  back (with its conflict), add a user keybinding — see "Keyboard Shortcut" in the README.
- The header of the inserted docstring has two more lines under the one of the number and the difficulty: `Topics: …`,
  the topics LeetCode files the problem under, and `URL: …`, where LeetCode shows it. A problem LeetCode files under
  no topic has no `Topics:` line. The whole header can be switched off: see the setting `leetcode.showHeader` under
  "Added". The same goes for the file `LeetCode: New Problem File` creates.
- Fetched problems are cached for 5 minutes (by default: see the setting `leetcode.cacheTtlMinutes` under "Added") for as long
  as the extension is active, not only while the list is open. Before, the extension made a new cache for each run of
  `LeetCode: Fetch Problem`, so a problem fetched again after the list was closed and reopened was asked of LeetCode again.
- **Every search runs over LeetCode's whole problem list**, which the extension keeps for 24 hours: no search asks LeetCode for
  itself. By number, every problem whose number starts with what you typed is found, up to the newest ones. Before, the extension
  asked LeetCode for a few windows of its list on every search, so a prefix such as `41` never listed the problems above number
  4000 (4100, 4101, …): the windows were placed by the number's value and stopped at 4000. By title, and as "number. title",
  the problems are listed whose title contains the text you typed, whatever the case, lowest number first; "1. Two Sum" lists
  those of them whose number starts with 1, or all of them when none does. Before, every search by title asked LeetCode, which
  answered with the problems it ranked best for the words of the title — one request per search, which could take a few
  seconds —, and its answer was kept for 5 minutes. The text is matched as you typed it, so the words of a title are found in
  the title's order and next to each other. The first search each day downloads the list — 42 requests for the 4,124 problems of
  2026-11-28, against two to four per search by number before, and one per search by title — and every later one asks LeetCode
  for nothing. When the list cannot be downloaded — LeetCode cannot be reached, rate-limits one of its pages, answers with an
  error or in an unknown shape — the search reports the cause as its `Search error` row and keeps nothing; the next search
  downloads the list again.
- The list's placeholder is `Number, title or "number. title"; e:, m: or h: first for a difficulty`. It was `Type problem
  number, title, or "number. title" (e.g., "1. Two Sum")`: the difficulty filter (see "Added") is named where the list is
  used, and the example gives way to it, so that the line stays short.

### Fixed
- The extension's icon is 256 by 256 pixels. It was 2048 by 2048, and the Marketplace refuses an icon larger than 1024 by 1024.
- A `FAIL` line of `LeetCode: Run Examples` that holds a character the report's file cannot encode — a lone surrogate in what came
  back, in what was expected or in the last line of a traceback — is written with that character as its code, as Python's
  `backslashreplace` writes it; before, the run ended at that line with a traceback and the examples after it did not run.
- A problem fetched before the computer's clock was put back is asked of LeetCode again, as the problem list is: until now it was
  served from memory for as long as the clock stood behind the time it was fetched at, on top of the minutes of
  `leetcode.cacheTtlMinutes`.
- `LeetCode: New Problem File` no longer fills an empty problem file that is open with unsaved edits: it opens the file as it is
  and says it exists, as for a file with content. Before, the problem was written to disk under the edits, and saving them met VS
  Code's "file is newer" conflict.
- `LeetCode: Run Examples` and `LeetCode: Debug Examples` leave no `__pycache__` folder beside your solution where Python writes
  bytecode by default: the runner has the interpreter write none before it imports the file, so nothing is written into your project,
  as README says.
- When something is typed into the file as `LeetCode: Fetch Problem` or `LeetCode: Fetch Daily Problem` puts the problem in, the
  insert is no longer reported as `Could not insert the problem`: it is tried once more, on the file as it is by then — above what
  was typed, or by the cursor as it is by then; the description is replaced and the starter not written again, as for any other
  fetch —, and the message is shown only when that is refused too. Where the problem would have replaced its description and
  would not by the file as it is by then — a line typed above the description, or, with `leetcode.insertPosition` set to `cursor`,
  Enter at the end of its last line —, nothing is written and the message is shown: the file is not given a second description and a
  second starter above your solution.
- In a language whose description is line comments (`//`, `--`, `#`), a comment written right under the description — the blank line
  between them deleted or kept — is no longer replaced when the problem is fetched again into the same file: where the file holds
  the description as the extension writes it, it ends at its last line. That comment is below the description now, so with
  `leetcode.insertPosition` set to `cursor` and the cursor on it, the problem goes in above it as a second copy, as below any
  description. That holds too for a description written with `leetcode.keepExamples` the other way — its examples kept, or
  removed — and for one whose spaces at the ends of lines the editor trimmed on save: it ends at its own last line, and of one that
  had the examples at its end those lines go too. A description that differs otherwise from the one fetched (edited since, or changed
  on LeetCode) is still read to its last line that is a comment.
- A problem whose title LeetCode sends empty gets a header without a title line, instead of one that starts with a blank line
  (which hid the header's `URL:` line from `LeetCode: Open Problem in Browser` and `LeetCode: Copy Problem Link`).
- A number typed the way the list shows it, with leading zeros (`0841`), finds its problem: the search drops the zeros before it
  matches. Zeros alone (`0`, `0000`) match no problem.
- A favourite is listed as LeetCode lists it now, not only as it was when starred: before anything is typed, each favourite takes
  the title and the difficulty that the problem list the extension keeps holds for it — a problem LeetCode renamed or gave
  another difficulty. Until the extension keeps that list — it is downloaded by a search, and kept for a day — the favourite is as
  it was starred; nothing is written to the favourites for it.
- A failed fetch no longer always says "Problem … not found". The error message now names the cause: the problem is
  Premium-only (LeetCode's answer to it was reported as "not found"), it has no starter code in the language asked for, Python3
  by default (the message lists the languages LeetCode offers, when there are any, and how to ask for one), LeetCode could not be
  reached or did not answer, LeetCode
  rate-limited or refused the request, or LeetCode's API answered with an error or in an unknown shape.
  See "Troubleshooting" in the README.
- A failed search no longer looks like "no matches". When LeetCode cannot be reached, rate-limits the
  request or answers with an error, the list shows one row, labelled `Search error`, with the cause under it, instead of
  showing an empty list. The row stays there while you type, until an empty input or the result of a newer search
  replaces it; nothing pops up, and pressing Enter on it closes the list and fetches nothing (see "Troubleshooting" in
  the README). A failed search is no longer
  remembered for 5 minutes: before, a search by problem number kept an empty or partial list after a
  failure, and a search by title kept an empty list after an answer without the problem list. A
  search by problem number that fails part-way through now reports the failure instead of listing
  only the problems it had received so far. When LeetCode answers a search without the problem list,
  the search reports that instead of showing no problems.
- Two error messages are more accurate. HTTP 408 is reported as "LeetCode did not answer in time" instead of
  "LeetCode refused the request". When LeetCode answers with an error page, the message no longer claims that this
  is usually temporary — the one page captured came for a request LeetCode does not accept — but suggests updating
  the extension if the error keeps coming back.
- Every failure of a request is reported as a typed error, whatever a transport rejects with. A rejection without a
  readable message (for example a Symbol) used to turn into a `TypeError`; one that carries a 2xx status used to read
  "LeetCode refused the request (HTTP 200)"; a status that is not a finite number used to be printed ("HTTP NaN").
  None of these is reachable with the built-in `axios` transport.
- The inserted docstring is now a raw string: it starts with `r"""` instead of `"""`. A backslash in a problem
  description is inserted as LeetCode wrote it, and three double quotes in a row get a backslash (`""\"`) so
  that they cannot end the docstring; that backslash stays in the text Python reads. Before, `"""` in a
  description ended the docstring early, Python read `\n` or `\x41` in it as a line break or an "A", removed a
  backslash at the end of a line together with the line break, and it refused to run the file when the
  description contained `\U`, `\u` or `\x` without enough of its hex digits, or a `\N` without a `{…}` name.
- The text of the docstring is closer to what LeetCode's page shows. Every entity of HTML 4.01 is decoded, and every
  numeric reference, in decimal and in hex (`&hellip;`, `&minus;`, `&ndash;`, `&rarr;`, `&#x27;`, …): before, only ten
  names and decimal references were, so these stood in the text as written. A code block outside the Examples, such as
  the schema tables of a database problem, keeps its alignment, indented by four spaces; before, its columns ran
  together (`| personId | int |`). Paragraphs are separated by one blank line: three or four line breaks in a row
  could remain. A carriage return, a zero-width space and a NUL no longer end up in the docstring — `&#0;` used to
  become a NUL, which makes Python refuse to run the file.
- Lists, tables and images in a description are no longer flattened or lost. An ordered list keeps its numbers (before,
  every list was a run of `•` bullets) and a nested list is indented by two spaces per level (before, it was flat). Every
  item of a list starts on its own line, also where the HTML has no line break before it (before, such items ran
  together). Each row of a table is on its own line, its cells separated by ` | ` (before, the cells ran together). An
  image leaves its address in the text, as `[image: …]` (before, it disappeared without a trace).
- The Examples section of a description is removed more carefully. A paragraph, bold words or an image whose text only
  mentions an example are kept: before, the paragraph was removed with every paragraph up to the next Constraints,
  Follow-up or Note heading, and a line with "Example 1:" in it could take the lines after it as well. The removal now
  stops at the heading of the section after the examples. It knows that heading by its form (a label such as
  `Constraints:` or `Follow up:`, or bold words alone such as `Note`), not by a list of names: before, it ran on to the end of the
  description when that heading was written as "Follow up:" or when its text stood in the same paragraph as the heading
  ("Follow-up: Could you …"), and that text was lost. A long Examples section is removed whole: before, the removal on
  the text stopped after 50 lines. An example without a heading, whose `Input:` and `Output:` lines used to stay, is
  removed too.
- A slow answer to an earlier search no longer overwrites the rows of what you typed last, and no longer ends the
  spinner while the newer search is still on its way. An answer that arrives after you cleared the input or closed
  the list is dropped, and so is an error of such a search: before, its message could appear after a newer search
  had succeeded. Clearing the input now also ends the spinner: before, it stayed on until a search was answered — the
  next one you typed, when none was on its way.
- The problem goes into the file that was active when you ran the command, whichever file you switch to while
  LeetCode answers. Before, the editor was read after the fetch, so a file you opened or clicked on meanwhile got the
  problem. With no file open, `LeetCode: Fetch Problem` now says so (`No active editor found. Please open a file
  first.`) and opens no list, and `LeetCode: Fetch Daily Problem` says so without asking LeetCode. When the editor
  does not take the problem — it was closed or switched away from while LeetCode answered, or the file changed at
  that moment and once more as the problem was put in again — an error message says so, where the extension said
  "Successfully fetched problem" and nothing had been inserted (see "Troubleshooting" in the README).
- A title that starts with digits which no dot or whitespace follows, such as `3Sum` or `1-bit and 2-bit Characters`, is
  no longer read as a problem number followed by a title: the search asks LeetCode for `3Sum`. Before, it asked for
  "Sum" and kept the problems whose number starts with 3 or — when there were none — every problem LeetCode found for
  "Sum". A title such as `24 Game` is read as before: as the number 24 and the title "Game".
- A comparison written with `<` and `>` in a code block of a description keeps its middle: `if (a<b && c>d) return;` came out
  as `if (ad) return;`, as if `<b && c>` were a tag. Inside a code block only what reads as a tag — a name right after `<`, then
  attributes alone — is removed now.
- Divisions, block quotes, headings (`<h1>`–`<h6>`) and rules (`<hr>`) in a description end a line before and after them:
  `<h3>Title</h3>text` came out as `Titletext` and `<div>a</div><div>b</div>` as `ab`. A list item whose content is a paragraph
  keeps that paragraph on the line of its bullet or number; before, the bullet stood alone on a line above it.
- A tag whose name starts like one the description's conversion knows is no longer taken for it: `<picture>` and `<progress>`
  started a line as `<p>` does, `<preview>` started a code block, and `<codex>`, `<super>` or `<subject>` took the quotes, `^` or
  `_` of `<code>`, `<sup>` or `<sub>` meant for a later tag.
- Characters of a description a browser shows differently are written as it shows them. A reference from `&#128;` to `&#159;`
  is the Windows-1252 character (`&#150;` an en dash, `&#128;` a euro sign), not an invisible control character. A no-break or
  other space-like character (`&#160;`, `&ensp;`, `&emsp;`, `&thinsp;`, U+2000–U+200A) is a plain space, so a paragraph of them
  leaves a blank line; `&zwnj;`, `&zwj;`, `&lrm;` and `&rlm;` are dropped, as the zero-width space was. U+2028 and U+2029 end a
  line, and the other control characters but tab are dropped instead of being copied into the docstring. A name written without
  its semicolon is decoded when it is one of the legacy names a browser decodes so (`&amp`, `&nbsp`, `&copy2024`) — in the address
  of an image only as a whole name and not before `=`, so `?a=1&copy=2` stays as written —, and `&AMP;`, `&LT;`, `&GT;`, `&QUOT;`,
  `&COPY;` and `&REG;` are decoded too.
- A list item whose content is a division, a block quote or a heading keeps it on the line of its bullet or number, as one whose
  content is a paragraph already did; before, the bullet stood alone on a line above it. Paragraph and line-break tags written in
  uppercase (`<P>`, `</P>`, `<BR>`) end a line as their lowercase forms do: `<P>a</P><P>b</P>` came out as `ab`.
- A code block written as `<PRE>` (any case) is a code block, its spacing kept; before, only `<pre>` was. Inside a code block a
  doctype, a processing instruction such as `<?xml …?>` and a tag whose attributes follow one another without a space
  (`class="a"id="b"`) are removed again, as before the change that kept comparisons there.
- A numeric reference written without its semicolon (`&#39`, `&#x27`) is decoded, as a browser decodes it; before, it stood in
  the text as written.

### Removed
- The retry of a failed fetch with a slug derived from the problem title. The search already passes LeetCode's own slug,
  so the retry could only delay the real error.

## [1.0.4] - 2024-12-28

### Added
- **Search caching**: Search results and problem details are now cached for 5 minutes for faster repeated queries
- **Auto-uncomment class definitions**: Class definitions like `TreeNode`, `ListNode`, `Node` are now automatically uncommented and ready to use

### Improved
- Better indentation preservation when uncommenting class definitions

## [1.0.3] - 2024-12-28

### Improved
- Enhanced problem description formatting - now displays as clean plain text
- Code/parameters are marked with single quotes (e.g., `'nums'`, `'target'`) for clarity
- Removed markdown formatting artifacts for better readability in docstrings

## [1.0.2] - 2024-12-28

### Fixed
- Fixed keyboard shortcut conflict - changed to `Cmd+D Cmd+L` (Mac) / `Ctrl+D Ctrl+L` (Windows/Linux)

## [1.0.1] - 2024-12-27

### Fixed
- Fixed autocomplete sorting - problems now sorted in ascending order by number
- Added zero-padding to problem numbers for consistent sorting (0001, 0010, etc.)

### Added
- Keyboard shortcut: `Cmd+L Cmd+E` (Mac) / `Ctrl+L Ctrl+E` (Windows/Linux)
- Extension icon (LeetCode logo)

## [1.0.0] - 2024-12-27

### Added
- Initial release
- Fetch LeetCode problems by number or title
- Autocomplete search with prefix matching (type "8" to see problems 8, 80, 81, etc.)
- Insert problem description as Python docstring comments
- Insert default Python3 code template
- Automatically remove Examples section for cleaner comments

