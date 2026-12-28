# inside-tab-terminal

A terminal inside the tab of a note, in [Obsidian](https://obsidian.md): the note above, the terminal below. It belongs to the tab. It goes where the tab goes, stays when another file comes into the tab, and ends when the tab is closed. For computers only: the app of a phone or a tablet cannot start programs.

- **Alt+F12** opens a terminal in the tab you work in, and goes to it. Alt+F12 in the terminal hides it, and what runs in it goes on. On most Macs F12 needs the Fn key as well.
- **A tab can have several terminals,** in tabs of their own, in a row above them.
- **An empty tab** becomes a terminal and nothing else, until you open a file in it.
- **Drag the line** between the note and the terminal for another height.
- **Shift+F10** (on a Mac also Ctrl+R) saves the file of the tab and runs it, with the command that the settings have for its extension.
- **A place that a program prints,** such as `src/a.ts:12:5` or `File "a.py", line 3`, is a link when the file is in the vault. It opens above the terminal.

It is a real terminal, so `vim`, `top`, `ssh` and the like work. It takes the colors of your theme, light or dark, and its monospace font. When that is a font whose letters are not all of one width, it takes one of the system instead: in a terminal, such letters would stand apart.

## Keys in a terminal

| | |
| --- | --- |
| One more terminal beside it | Ctrl+Shift+T, or Cmd+T |
| Close it. The note stays | Ctrl+W, or Cmd+W |
| The next one, the one before | Ctrl+PageDown, Ctrl+PageUp. On a Mac Cmd+], Cmd+[ |
| Hide it | Alt+F12 |

All other keys go to the shell and not to Obsidian, except Ctrl+Tab, which goes to the next tab of Obsidian, and those with Cmd on a Mac. With one terminal only, the keys of the next one and the one before go to Obsidian, too. A program that has the whole screen, such as vim, gets Ctrl+W. In a shell, Ctrl+W otherwise deletes a word: take it out of the settings to have that back. On Windows and Linux, Ctrl+C copies when something is selected and stops the program otherwise, and Ctrl+V pastes.

Every key can be changed in the settings, as can the font, the shell of each system (on a Mac, your login shell unless you name another), the folder it starts in, and the commands that run a file.

## Installation

You need Obsidian 1.13.4 or later on a computer. Put `main.js`, `manifest.json` and `styles.css` of the [latest release](https://github.com/somebodil/inside-tab-terminal/releases/latest) into the folder `.obsidian/plugins/inside-tab-terminal` of your vault, and enable the plugin in **Settings → Community plugins**.

## What it reaches outside the vault

A terminal starts a shell of your computer when you open it. What you run there has your rights, as in any other terminal: it can read and change files outside the vault, and use the network. The plugin itself uses no network and collects nothing, and without a terminal open it starts no program.

It carries no binary. The terminal device comes from `script` on a Mac and on Linux, and on Windows from its own pseudo console, which a small program asks for that Windows PowerShell compiles when a terminal opens.

## State

0.5.0 was checked inside the desktop app of Obsidian (`e2e/terminal.mjs`) in 1.16.2 and in 1.13.4, the oldest version it supports, on a Mac and on Linux (Debian 13) with bash, and in 1.16.2 on Windows 11 with PowerShell: the login shell, opening, hiding and dragging, several terminals and their keys, other files and views in the tab, a tab that is closed, running a file, links, themes, and a font whose letters are not of one width. In Obsidian 1.15.1 on a Mac, a tab that was moved into a window of its own kept its shell (0.4.0).

**On Windows, Korean, Japanese or Chinese text may show twice.** Windows PowerShell 5.1 does so to text that its progress bar covered for a moment. `cls` clears it.

## Development

You need [Node.js](https://nodejs.org) 24 or later.

```bash
npm install
npm run dev     # rebuilds main.js on every change
npm run check   # type check, the rules of the community directory's review, and the tests of the parts without Obsidian
npm run build   # type check, then the main.js to install
```

`e2e/terminal.mjs` runs a build inside the desktop app of Obsidian, on a vault that it makes, and checks what the plugin does through the debugging port of the app: `node e2e/terminal.mjs <work folder> <folder with the three files> <Obsidian program> <label>`.

The terminal is drawn by [xterm.js](https://github.com/xtermjs/xterm.js), under the MIT license.

## License

[MIT](LICENSE)
