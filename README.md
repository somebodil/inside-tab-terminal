# inside-tab-terminal

A terminal inside the tab of a note, in [Obsidian](https://obsidian.md): the note above, the terminal below. It belongs to the tab. It goes where the tab goes, stays when another file comes into the tab, and is back when a tab that you closed is opened again. For computers only: the app of a phone or a tablet cannot start programs.

- **Alt+F12** opens a terminal in the tab you work in, and goes to it. Alt+F12 in the terminal hides it, and what runs in it goes on. On most Macs F12 needs the Fn key as well.
- **A tab can have several terminals,** in tabs of their own, in a row above them.
- **An empty tab** becomes a terminal and nothing else, until you open a file in it or drag the terminal lower.
- **Drag the line** between the note and the terminal for another height, by the small handle in its middle or anywhere along it, with a mouse, a pen or a finger. The empty room beside the tabs of the terminals does the same. The line stays under the mouse, and the text of the terminal stands still or goes with it, without a jump. Ctrl+Shift+Up and Ctrl+Shift+Down in a terminal do it with the keyboard. The next terminal opens as high, also after a restart; each computer keeps its own height.
- **Ctrl+Shift+'** gives the terminal all of the tab, over the note, and once more the height that it had.
- **Cmd+Esc** on a Mac, **Win+Esc** or Super+Esc elsewhere, goes from the terminal to the note above it, and from there back. The terminal stays open.
- **Close a tab, and its terminals wait for it** for 30 minutes, out of sight, and what runs in them goes on. Open the tab again with the key of Obsidian for it, Cmd+Shift+T on a Mac and Ctrl+Shift+T elsewhere, and they are as they were. See [Closed tabs](#closed-tabs).
- **Shift+F10** (on a Mac also Ctrl+R) saves the file of the tab and runs it, with the command that the settings have for its extension.
- **Shift+F9** runs the text that is selected in the note, or the line that the cursor is in. You stay in the note. When a program has the whole screen, such as an editor or a chat with an AI, the text goes into it without Enter, for you to look at first.
- **Find in the terminal** with Ctrl+Shift+F: Enter goes to older places, Shift+Enter to newer ones, Esc back to the terminal.
- **A place that a program prints,** such as `src/a.ts:12:5` or `File "a.py", line 3`, is a link when the file is in the vault. It opens above the terminal.
- **An address of the web that a program prints** opens in your browser with Cmd+click on a Mac and Ctrl+click elsewhere. While the mouse is on it, the terminal says where it goes.
- **Drop files on a terminal,** from the list of Obsidian or from another program, and their paths are written into the line you type.

It is a real terminal, so `vim`, `top`, `ssh` and the like work, and it keeps the last 10,000 rows of what they print. Korean, Chinese, Japanese and emoji take the room that programs expect. It takes the colors of your theme, light or dark, and its monospace font. When that is a font whose letters are not all of one width, it takes one of the system instead: in a terminal, such letters would stand apart.

A letter of Korean has the room of two letters of English, and few fonts for a terminal have any. Those that the system lends are too narrow for that room, and the words fall apart. The plugin has letters of Korean with it, from D2Coding, and makes them as large as the two cells and the height of a row allow; English stays in your font. Chinese, Japanese, signs as wide as they are, such as 「」, and emoji come from the fonts of the system, made to fill the two cells as well. A font that has these letters in the right width, such as D2Coding for Korean, keeps its own. A sign of one cell that its font draws wider, such as ✔, ★ or ①, gets smaller where something stands right behind it.

## Keys in a terminal

| | |
| --- | --- |
| One more terminal beside it | Ctrl+Shift+T |
| Close it. The note stays | Ctrl+Shift+W |
| The next one, the one before | Ctrl+Shift+PageDown, Ctrl+Shift+PageUp |
| Find | Ctrl+Shift+F |
| Higher, lower | Ctrl+Shift+Up, Ctrl+Shift+Down |
| All of the tab, and back | Ctrl+Shift+' |
| Go to the note, and from there back | Cmd+Esc on a Mac, Win+Esc or Super+Esc elsewhere |
| Hide it | Alt+F12 |

A terminal that has all of the tab gets its height back when there is something to see above it: when you open a file in the tab, click a place that a program printed, run a line of the note, or go to the note with the key for it.

The keys are the same on every system: Ctrl+Shift for the terminals of a tab, so that Ctrl alone is left to the shell and to Obsidian. Ctrl+W deletes a word in the shell, and Ctrl+Tab, on Windows and Linux also Ctrl+PageDown and Ctrl+PageUp, goes to another tab of Obsidian, however many terminals there are. On a Mac all keys with Cmd are Obsidian's as well: Cmd+W closes the tab, with its terminals. On Windows and Linux, Ctrl+Shift+W in a note is a key of Obsidian, too, and closes its window: after the last terminal of a tab, do not press it once more. All other keys go to the shell. On Windows and Linux, Ctrl+C copies when something is selected and stops the program otherwise, and Ctrl+V pastes.

All of these are commands of Obsidian, with their keys under **Settings → Hotkeys** and nowhere else. Give one another key there, or none, and that is what works in the terminal, at once: a key that you take away goes to the shell. The key of `'` is listed there as `'`, with Shift, though with Shift it types `"`. Keys that you give there to commands of others stay with the shell. On a Mac, macOS has Ctrl+Shift+Up and Ctrl+Shift+Down for itself, for Mission Control and the windows of an app, unless that is turned off in its settings: when they do not reach Obsidian, give those two commands others. Who changed keys in the settings of the plugin, where they were until 0.8, finds them under Hotkeys.

In the note, the keys that the plugin comes with take none from Obsidian or from another plugin. Those of the table work in a terminal only, but for the last two; in the note they do what they did before. The one that goes from the note back to the terminal does so only where one is seen. Shift+F10, Shift+F9 and Ctrl+R are the other way round: they work in the note, and in a terminal they go to the shell. A key that you choose yourself works in both.

In the settings of the plugin you can change the font, the shell of each system (on a Mac, your login shell unless you name another), the folder it starts in, and the commands that run a file.

## Closed tabs

The terminals of a tab that you close go on out of sight, with all that runs in them. When Obsidian opens the tab again (its command **Undo close tab**), they are back: what they showed, what they printed meanwhile, the one you were in, their height, and whether they were hidden or had all of the tab. The cursor is in the note, when that is seen.

- They wait for 30 minutes. The settings have another time, up to a day, or 0 to end them with the tab.
- To end one at once, close it before the tab, with Ctrl+Shift+W.
- On Windows and Linux, press Ctrl+Shift+T in the note or in an empty tab: in a terminal it opens one more terminal.
- Only the tab that you closed gets them back. The same note in a new tab has none.
- Obsidian remembers the last ten tabs that you closed, and none that were empty. The terminals of others end with the tab.
- They all end when you quit Obsidian or turn the plugin off. After a restart there is nothing to bring back.

## Installation

You need Obsidian 1.13.4 or later on a computer. In **Settings → Community plugins**, choose **Browse**, search for inside-tab-terminal, install it, and enable it.

By hand: put `main.js`, `manifest.json` and `styles.css` of a [release](https://github.com/somebodil/inside-tab-terminal/releases) into the folder `.obsidian/plugins/inside-tab-terminal` of your vault, and enable the plugin in the same place.

## What it reaches outside the vault

A terminal starts a shell of your computer when you open it. What you run there has your rights, as in any other terminal: it can read and change files outside the vault, and use the network. The plugin itself uses no network and collects nothing, and without a terminal open it starts no program. What runs in the terminals of a tab goes on for a while after you close the tab: see [Closed tabs](#closed-tabs).

It uses the clipboard only when you copy or paste, and opens your browser only when you click an address with Cmd or Ctrl. What is pasted or sent to the terminal from a note loses the signs that control a terminal, so a text cannot press keys of its own; a file whose name has such a sign is not taken.

It carries no binary. The terminal device comes from `script` on a Mac and on Linux, and on Windows from its own pseudo console, which a small program asks for that Windows PowerShell compiles when a terminal opens.

## State

0.9.1 was checked inside the desktop app of Obsidian 1.16.2 on a Mac and on Linux with bash. The version before it, 0.9.0, was also checked on Windows 11 with PowerShell, and in Obsidian 1.13.4, the oldest version it supports, on Linux; nothing that starts a shell or reads a key has changed since. Its shell was also checked by itself on Ubuntu 24.04 and 26.04. The checks are those under [Development](#development): what it does, its look in every size and scale, how smoothly its height changes, and heavy load.

What is not as it could be:

- **On Windows, Korean, Japanese or Chinese text may show twice.** Windows PowerShell 5.1 does so to text that its progress bar covered for a moment. `cls` clears it.
- **On Windows, flags are the letters of the land,** as its font for emoji has no flags.
- **On Windows, rows may be lost from view when the terminal gets lower.** The console of Windows keeps only what fits.
- **Frames that programs draw have small gaps between the rows** in a font whose lines are shorter than a row, such as Monaco, and on Linux by one dot of the screen. Menlo and Cascadia Mono have none.
- **In some sizes a letter with a mark on top,** such as Å, loses the tip of the mark where the row has a color of its own, up to an eighth of its strokes at 10 pixels on Linux. A higher row would have room for it, and break the lines of frames. The rest of a letter, and `_`, are whole in every size from 10 to 22 pixels.
- **Emoji that are newer than Unicode 15** take one cell and not two.

## Development

You need [Node.js](https://nodejs.org) 24 or later.

```bash
npm install
npm run dev     # rebuilds main.js on every change
npm run check   # type check, the rules of the community directory's review, and the tests of the parts without Obsidian
npm run build   # type check, then the main.js to install
```

The scripts in `e2e` run a build inside the desktop app of Obsidian, on a vault that they make, and check it through the debugging port of the app: `node e2e/terminal.mjs <work folder> <folder with the three files> <Obsidian program> <label>`, and the others in the same way.

- `terminal.mjs`: what the plugin does.
- `sizes.mjs`: every character in its place in all sizes of the window and the terminal, scales of the screen and fonts, no gaps between the letters that have two cells or around emoji, and nothing cut off at the top or at the bottom. With `strokes:1.25` at the end, after the port, it looks only at the letters and the frames, in every font for a terminal that the system has, on a screen of 1.25 dots a pixel. Its pictures are in the work folder.
- `smooth.mjs`: how smoothly a terminal gets higher and lower, with the mouse, with keys, to all of the tab and out of sight: whether the line stays under the mouse, how long the frames take, and how often the shell hears of its size. A number after the port makes the computer so many times slower.
- `stress.mjs`: hundreds of thousands of lines, output without end, large pastes, output that would stop Obsidian or end a terminal, many terminals, a closed tab that goes on, and what is left when Obsidian is killed.

The terminal is drawn by [xterm.js](https://github.com/xtermjs/xterm.js), under the MIT license.

`font/hangul.woff2` has the letters of Korean of [D2Coding](https://github.com/naver/d2codingfont) 1.4.0 and no others, under another name, as its license asks. `uv run font/hangul.py` makes it again. The build puts it into `main.js`.

## License

[MIT](LICENSE). The font in `font` is Copyright (c) 2015, NAVER Corporation, under the [SIL Open Font License 1.1](font/OFL.txt), which `main.js` has at its beginning.
