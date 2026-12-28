// The plugin inside the desktop app of Obsidian, on a vault made for the test.
// usage: node e2e/terminal.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port]
import { join } from "node:path";
import { ID, openObsidian, ready, sleep, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port] = process.argv.slice(2);
const t = testVault(work, label);
const { write, bytesOf, check, log, failures } = t;
const WINDOWS = process.platform === "win32", MAC = process.platform === "darwin";
const PROMPT = WINDOWS ? /PS .*>/ : /[$%#]/;
const CLEAR = WINDOWS ? "cls" : "clear";

write("a.md", "one two\nthree four\nfive six\n");
write("b.md", "another note\n");
write("sub/run.md", "console.log('ran', 1);\n");
const app = openObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9365) });

const CODES = { F10: 121, F12: 123, Enter: 13, Tab: 9, PageUp: 33, PageDown: 34, "[": 219, "]": 221 };
const NEXT = MAC ? ["]", ["Meta"]] : ["PageDown", ["Ctrl"]], PREVIOUS = MAC ? ["[", ["Meta"]] : ["PageUp", ["Ctrl"]];
const press = async (page, key, mods = []) => {
  const modifiers = mods.reduce((sum, mod) => sum | { Alt: 1, Ctrl: 2, Meta: 4, Shift: 8 }[mod], 0);
  const event = { key, code: { "[": "BracketLeft", "]": "BracketRight" }[key] ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key), windowsVirtualKeyCode: CODES[key] ?? key.toUpperCase().charCodeAt(0), modifiers };
  const text = key === "Enter" ? "\r" : "";
  await page.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...event, text });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  await sleep(300);
};
const PANES = `app.plugins.plugins["${ID}"].panes`;
const PANE = `${PANES}.panes.get(app.workspace.getMostRecentLeaf())`;
// The tab that one works in, and its terminals
const STATE = `(() => {
  const leaf = app.workspace.getMostRecentLeaf(), pane = ${PANES}.panes.get(leaf), tab = leaf.view.containerEl.parentElement;
  const height = (el) => el?.getBoundingClientRect().height ?? 0;
  return {
    file: leaf.view.file?.path ?? null, type: leaf.view.getViewType(), tabs: leaf.parent.children.length,
    panes: ${PANES}.panes.size, shown: height(pane?.el) > 0, part: height(pane?.el) / height(tab), inTab: !!pane && tab.contains(pane.el),
    names: pane ? [...pane.el.querySelectorAll(".inside-tab-terminal-tab")].map((el) => el.textContent + (el.classList.contains("is-active") ? "*" : "")) : [],
    seen: pane ? [...pane.el.querySelectorAll(".inside-tab-terminal-screen")].filter((el) => height(el) > 0).length : 0,
    inTerminal: !!document.activeElement?.closest(".inside-tab-terminal"), inNote: !!document.activeElement?.closest(".cm-content"),
    prompt: !!document.querySelector(".prompt"),
  };
})()`;
// What the terminal shows that is seen, without the empty lines and the spaces that Windows fills a line with
const SCREEN = `(() => {
  const terminal = ${PANE}?.session?.terminal;
  if (!terminal) return null;
  const buffer = terminal.buffer.active, lines = [];
  for (let y = 0; y < buffer.length; y++) lines.push(buffer.getLine(y).translateToString(true).trimEnd());
  return { text: lines.filter(Boolean).join("\\n"), columns: terminal.cols, rows: terminal.rows, font: terminal.options.fontSize, family: terminal.options.fontFamily, background: terminal.options.theme.background };
})()`;

let page;
const state = () => page.eval(STATE);
const screen = () => page.eval(SCREEN);
const enter = async (line) => { await page.send("Input.insertText", { text: line }); await press(page, "Enter"); };
const shows = async (what) => {
  let last;
  for (let i = 0; i < 150; i++) {
    last = await screen();
    if (last && what.test(last.text)) return last;
    await sleep(100);
  }
  return { missing: String(what), ...last };
};
const open = (file, more = false) => page.eval(`(async () => { await app.workspace.getLeaf(${more ? '"tab"' : "false"}).openFile(app.vault.getAbstractFileByPath("${file}")); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
const settings = (changed) => page.eval(`(async () => { await app.plugins.plugins["${ID}"].changeSettings(${JSON.stringify(changed)}); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
const click = async (selector, button = "left") => {
  const at = await page.eval(`(() => { const r = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((el) => el.offsetHeight > 0).pop().getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...at, button, clickCount: 1 });
  await sleep(300);
};

const focusTerminal = () => page.eval(`(() => { ${PANE}.session.focus(); return true; })()`);
const running = (pids) => pids.filter((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });

const shell = async () => {
  await open("a.md");
  const before = Date.now();
  await press(page, "F12", ["Alt"]);
  const first = await shows(PROMPT);
  log("terminal ready after", Date.now() - before, "ms");
  const opened = await state();
  check("Alt+F12 opens a terminal in the tab of the note, about a third of its height, with the focus", opened.shown && opened.inTab && opened.tabs === 1 && opened.file === "a.md" && Math.abs(opened.part - 0.35) < 0.02 && opened.inTerminal && !first.missing, { opened, first });
  await enter(WINDOWS ? "echo 'a한글b' $(1+1)" : "echo 'a한글b' $((1+1))");
  const echoed = await shows(WINDOWS ? /\na한글b\n2/ : /\na한글b 2/);
  check("what is typed runs, Korean too", !echoed.missing, echoed);
  await enter(WINDOWS ? "cls; $Host.UI.RawUI.WindowSize.Width; (Get-Location).Path" : "clear; stty size; pwd");
  const size = await shows(WINDOWS ? new RegExp(`(^|\n)${echoed.columns}\n.*vault`) : new RegExp(`(^|\n)${echoed.rows} ${echoed.columns}\n.*vault`));
  check("the shell knows the size of its terminal, and starts in the vault", !size.missing, size);
  if (MAC) {
    await enter("clear; ps -o comm= -p $$");
    const login = await shows(new RegExp(`(^|\n)${process.env.SHELL}(\n|$)`));
    check("it is the shell that one logs in with", !login.missing, login);
  }
  await enter(WINDOWS ? "ping -n 60 127.0.0.1" : "sleep 60; echo not-stopped");
  await sleep(800);
  await press(page, "c", ["Ctrl"]);
  await enter("echo st'opp'ed");
  const stopped = await shows(/\nstopped/);
  check("Ctrl+C stops what runs", !stopped.missing && !/\nnot-stopped/.test(stopped.text), stopped);
  await press(page, "p", ["Ctrl"]);
  await press(page, "c", ["Ctrl"]);
  if (MAC) await press(page, "b", ["Meta"]);
  await sleep(300);
  const keys = await state(), note = await page.eval(`app.workspace.getMostRecentLeaf().view.editor.getValue()`);
  check("keys go to the shell, and none of them changes the note above", !keys.prompt && keys.inTerminal && note === bytesOf("a.md").toString(), { keys, note });
  if (MAC) {
    await press(page, "p", ["Meta"]);
    const palette = await state();
    check("Cmd+P goes to Obsidian", palette.prompt, palette);
    await page.eval(`(() => { document.querySelector(".modal-bg").click(); return true; })()`);
    await focusTerminal();
  }

  await press(page, "F12", ["Alt"]);
  const hidden = await state();
  check("Alt+F12 in the terminal hides it, and the cursor is in the note", !hidden.shown && hidden.panes === 1 && hidden.inNote, hidden);
  await press(page, "F12", ["Alt"]);
  const again = await shows(/\nstopped/), shown = await state();
  check("Alt+F12 shows the same shell again, with what it had", shown.shown && shown.inTerminal && !again.missing, { shown, again });

  // Dragged by the line above it
  const grip = await page.eval(`(() => { const r = document.querySelector(".inside-tab-terminal-grip").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 4 }; })()`);
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", ...grip, button: "left", clickCount: 1 });
  for (const by of [60, 120, 180]) await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: grip.x, y: grip.y - by, button: "left", buttons: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: grip.x, y: grip.y - 180, button: "left", clickCount: 1 });
  await sleep(500);
  await enter(WINDOWS ? "cls; $Host.UI.RawUI.WindowSize.Height" : "clear; stty size");
  await sleep(600);
  const taller = await screen(), dragged = await state();
  check("dragged higher it has more rows, the shell knows, and the focus stays", dragged.part > 0.5 && dragged.inTerminal && taller.rows > size.rows && new RegExp(`(^|\n)${taller.rows}\\b`).test(taller.text), { dragged, taller });
};

const several = async () => {
  await enter(`${CLEAR}; echo fir'st'`);
  await shows(/^first/m);
  await press(page, "t", ["Ctrl", "Shift"]);
  await shows(PROMPT);
  const two = await state();
  check("Ctrl+Shift+T opens a second terminal in the same tab, and goes to it", two.tabs === 1 && two.names.join() === "Terminal 1,Terminal 2*" && two.seen === 1 && two.inTerminal && !/^first/m.test((await screen()).text), two);
  await click(".inside-tab-terminal-tabs > .clickable-icon");
  await shows(PROMPT);
  const three = await state();
  check("the plus opens one more", three.names.join() === "Terminal 1,Terminal 2,Terminal 3*" && three.inTerminal, three);
  await press(page, ...NEXT);
  const round = await state(), one = await screen();
  await press(page, ...PREVIOUS);
  const back = await state();
  check(`${NEXT[1]}+${NEXT[0]} goes round the terminals, and ${PREVIOUS[1]}+${PREVIOUS[0]} back`, round.names[0] === "Terminal 1*" && round.inTerminal && /^first/m.test(one.text) && back.names[2] === "Terminal 3*" && back.tabs === 1, { round, one, back });
  await click(".inside-tab-terminal-tab:nth-child(2)");
  const clicked = await state();
  check("a click on a tab goes to its terminal", clicked.names[1] === "Terminal 2*" && clicked.inTerminal, clicked);
  await press(page, "w", ["Ctrl"]);
  const closed = await state();
  check("Ctrl+W closes that terminal only, and goes to the one beside it", closed.names.join() === "Terminal 1,Terminal 3*" && closed.tabs === 1 && closed.file === "a.md" && closed.inTerminal, closed);
  await click(".inside-tab-terminal-tab > .clickable-icon");
  const crossed = await state();
  check("the x of a tab closes it, too", crossed.names.join() === "Terminal 1*", crossed);
  if (MAC) {
    await press(page, "t", ["Meta"]);
    await shows(PROMPT);
    const more = await state();
    await press(page, "w", ["Meta"]);
    const less = await state();
    check("Cmd+T and Cmd+W do the same as with Ctrl", more.names.length === 2 && more.tabs === 1 && less.names.length === 1 && less.tabs === 1 && less.inTerminal, { more, less });
  }
  if (!WINDOWS) {
    await enter("printf '\\033[?1049h'; read -r x; printf '\\033[?1049l'");
    await sleep(500);
    await press(page, "w", ["Ctrl"]);
    const vim = await state();
    check("a program that has the whole screen gets Ctrl+W", vim.names.length === 1, vim);
    await press(page, "Enter");
  }

  // Tabs of Obsidian: each has its own terminals
  await open("b.md", true);
  const other = await state();
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  await enter("echo sec'ond'");
  const second = await shows(/\nsecond/), own = await state();
  check("another tab has none, and gets its own", other.names.length === 0 && other.tabs === 2 && own.names.join() === "Terminal 1*" && own.panes === 2 && !second.missing && !/^first/m.test(second.text), { other, own });
  await page.eval(`(() => { app.hotkeyManager.setHotkeys("workspace:next-tab", [{ modifiers: ["Ctrl"], key: "Tab" }, { modifiers: ${JSON.stringify(NEXT[1])}, key: "${NEXT[0]}" }]); app.hotkeyManager.bake(); return true; })()`);
  await press(page, ...NEXT);
  const first = await state();
  check("with one terminal, the same key goes to Obsidian, here to the next tab, into the terminal that one was in", first.file === "a.md" && first.inTerminal && /^first/m.test((await screen()).text), first);
  await page.eval(`(() => { app.workspace.getMostRecentLeaf().view.editor.focus(); return true; })()`);
  await press(page, "Tab", ["Ctrl"]);
  await press(page, "Tab", ["Ctrl"]);
  const noted = await state();
  check("Ctrl+Tab goes there as well, and into the note when one was in the note", noted.file === "a.md" && noted.inNote, noted);

  // Another file, and another kind of view, in the tab
  await open("sub/run.md");
  const moved = await state();
  await page.eval(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: "graph" }); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const graph = await state();
  await open("a.md");
  const home = await state();
  check("the terminal stays with its tab, whatever that shows", [moved, graph, home].every((s) => s.inTab && s.shown) && graph.type === "graph" && /^first/m.test((await screen()).text), { moved, graph, home });

  // A tab that is closed
  const pids = await page.eval(`${PANE}.sessions.map((s) => s.shell.process.pid)`);
  await page.eval(`(() => { app.workspace.getMostRecentLeaf().detach(); return true; })()`);
  await sleep(WINDOWS ? 2500 : 1000);
  const left = await state();
  const alive = running(pids);
  check("a tab that is closed ends its shells", left.panes === 1 && left.file === "b.md" && pids.length === 1 && alive.length === 0, { left, pids, alive });
  await focusTerminal();
  await page.eval(`(() => { window.__closed = ${PANE}; window.__closed.hadFocus = true; return true; })()`);
  await press(page, "w", ["Ctrl"]);
  const last = await state();
  check("Ctrl+W in the last terminal leaves the note, with the cursor in it", last.panes === 0 && last.file === "b.md" && last.inNote, last);
  check("and nothing that listens to the tab", await page.eval(`window.__closed.hadFocus`), null);
};

const files = async () => {
  await open("a.md");
  await settings({ runCommands: "md: node --input-type=module -e \"console.log(1+1, process.argv.length)\" {file}" });
  await page.eval(`(() => { const e = app.workspace.getMostRecentLeaf().view.editor; e.setValue("one two\\nthree four\\nfive changed\\n"); e.focus(); return true; })()`);
  await press(page, "F10", ["Shift"]);
  const ran = await shows(/\n2 2/);
  check("Shift+F10 saves the file and runs it in the terminal of its tab", !ran.missing && bytesOf("a.md").toString().includes("changed"), ran);
  await enter("exit");
  for (let i = 0; i < 50 && (await state()).panes; i++) await sleep(100);
  const ended = await state();
  check("a shell that ends takes its terminal along", ended.panes === 0 && ended.inNote, ended);
  await settings({ runCommands: "py: python3" });
  await press(page, "F10", ["Shift"]);
  const notice = await page.eval(`[...document.querySelectorAll(".notice")].map((n) => n.textContent).pop() ?? null`);
  check("a file that no command runs says so", notice?.includes("No command runs a .md file"), notice);

  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  await enter(`${CLEAR}; echo 'b.md:1:9 한글 a.md:3'`);
  await sleep(800);
  const links = await page.eval(`(() => {
    const { session } = ${PANE}, buffer = session.terminal.buffer.active;
    let row = 0;
    for (let y = 0; y < buffer.length; y++) if (buffer.getLine(y).translateToString(true).startsWith("b.md:1:9")) row = y + 1;
    window.__links = session.linksOn(row);
    return window.__links.map((l) => [l.text, l.range.start.x, l.range.end.x]);
  })()`);
  check("places of files are links, also after Korean", JSON.stringify(links) === JSON.stringify([["b.md:1:9", 1, 8], ["a.md:3", 15, 20]]), links);
  const follow = async (n) => {
    await page.eval(`(() => { window.__links[${n}].activate(); return true; })()`);
    await sleep(500);
    return page.eval(`(() => { const v = app.workspace.getMostRecentLeaf().view, c = v.editor.getCursor(); return { file: v.file.path, line: c.line, ch: c.ch }; })()`);
  };
  const there = await follow(0), after = await state(), here = await follow(1);
  check("a link opens the file above the terminal, at its place", there.file === "b.md" && there.line === 0 && there.ch === 8 && after.inNote && after.shown && here.file === "a.md" && here.line === 2, { there, after, here });

  await focusTerminal();
  await enter("exit 7");
  const failed = await shows(/ended with code 7/);
  check("a shell that ends badly stays, and says so", !failed.missing, failed);
  await press(page, "Enter");
  await enter("echo ba'ck'");
  const restarted = await shows(/\nback/);
  check("Enter starts it again", !restarted.missing, restarted);
};

const look = async () => {
  const rows = await page.eval(`(async () => { app.setting.open(); app.setting.openTabById("${ID}"); await new Promise((r) => setTimeout(r, 500)); const box = document.querySelector(".modal.mod-settings .vertical-tab-content"); const out = [...box.querySelectorAll(".setting-item:not(.setting-item-heading)")].map((r) => [r.querySelector(".setting-item-name").textContent, r.querySelector("input, select, textarea")?.value]); app.setting.close(); return out; })()`);
  check("the settings show what is set", rows.length === 13 && rows[0][1] === "Alt+F12" && rows.every(([, value]) => value !== undefined), rows);
  await focusTerminal();
  await settings({ fontSize: 20, toggleKeys: "F9" });
  const larger = await screen();
  await press(page, "F12", ["Alt"]);
  const still = await state();
  await settings({ toggleKeys: "Alt+F12", fontSize: 14 });
  check("the font and the keys follow the settings at once", larger.font === 20 && still.shown, { larger, still });
  // A font for reading in the place of the monospace one, as some themes and plugins have it. One that the system lacks is not drawn, and stays in the list.
  const cell = `${PANE}.session.terminal._core._renderService.dimensions.css.cell.width`;
  const width = await page.eval(cell);
  await page.eval(`(async () => { document.body.style.setProperty("--font-monospace", "Georgia, serif"); app.workspace.trigger("css-change"); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const fixed = await screen(), same = await page.eval(cell);
  check("a font whose letters are not of one width is passed over", !/serif/.test(fixed.family) && Math.abs(same - width) < 0.6, { family: fixed.family, width, same });
  await page.eval(`(() => { document.body.style.removeProperty("--font-monospace"); app.workspace.trigger("css-change"); return true; })()`);
  for (const theme of ["obsidian", "moonstone"]) {
    const wanted = await page.eval(`(async () => { app.changeTheme("${theme}"); await new Promise((r) => setTimeout(r, 600)); return getComputedStyle(document.body).backgroundColor; })()`);
    check(`the terminal takes over the theme ${theme} at once`, (await screen()).background === wanted, { wanted, is: await screen() });
    await page.screenshot(join(work, `${theme}.png`));
  }

  // A tab without a file
  await page.eval(`(async () => { app.workspace.setActiveLeaf(app.workspace.getLeaf("tab"), { focus: true }); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  const alone = await state();
  check("in an empty tab the terminal has all of it", alone.type === "empty" && alone.part > 0.95 && alone.inTerminal, alone);
  await press(page, "w", ["Ctrl"]);
  const gone = await state();
  check("and the tab goes with its last terminal", gone.tabs === alone.tabs - 1, { alone, gone });

  const pids = await page.eval(`${PANES}.sessions().map((s) => s.shell.process.pid)`);
  await page.eval(`(async () => { await app.plugins.disablePlugin("${ID}"); return true; })()`);
  await sleep(WINDOWS ? 2500 : 1000);
  const alive = running(pids);
  check("turned off, the plugin leaves no shell and nothing in the tabs", pids.length > 0 && alive.length === 0 && await page.eval(`document.querySelector(".inside-tab-terminal") === null`), { pids, alive });
};

try {
  page = await app.connect();
  await app.hide(page);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const on = await ready(page);
  check("the plugin runs", on.includes(ID), on);
  await shell();
  await several();
  await files();
  await look();
  const errors = await page.eval(`window.__errors`);
  check("no error on the page", errors.length === 0, errors);
} catch (error) {
  failures.push(String(error));
  log("FAIL", error);
} finally {
  page?.close();
  app.stop();
}
log(failures.length === 0 ? "ALL OK" : `${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
