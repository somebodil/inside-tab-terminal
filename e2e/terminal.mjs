// The plugin inside the desktop app of Obsidian, on a vault made for the test.
// usage: node e2e/terminal.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port] [parts to run, e.g. links,look]
import { join } from "node:path";
import { ID, openObsidian, ready, sleep, stillRun, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port, chosenParts] = process.argv.slice(2);
const t = testVault(work, label);
const { write, bytesOf, check, log, failures } = t;
const WINDOWS = process.platform === "win32", MAC = process.platform === "darwin";
const PROMPT = WINDOWS ? /PS .*>/ : /[$%#]/;
const CLEAR = WINDOWS ? "cls" : "clear";

write("a.md", "one two\nthree four\nfive six\n");
write("b.md", "another note\n");
write("sub/run.md", "console.log('ran', 1);\n");
const app = openObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9365) });

const CODES = { F9: 120, F10: 121, Escape: 27, F12: 123, Enter: 13, Tab: 9, ArrowUp: 38, ArrowDown: 40, F8: 119, PageUp: 33, PageDown: 34 };
const HELD = MAC ? 4 : 2;
// The keys of a terminal, the same on every system
const [FIND, NEW, CLOSE, NEXT, PREVIOUS, UP, DOWN] = ["f", "t", "w", "PageDown", "PageUp", "ArrowUp", "ArrowDown"].map((key) => [key, ["Ctrl", "Shift"]]);
// The key as it types; `code` for one that types something else than what is printed on it
const press = async (page, key, mods = [], code = null) => {
  const modifiers = mods.reduce((sum, mod) => sum | { Alt: 1, Ctrl: 2, Meta: 4, Shift: 8 }[mod], 0);
  const event = { key, code: code ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key), windowsVirtualKeyCode: CODES[key] ?? (code?.at(-1) ?? key.toUpperCase()).charCodeAt(0), modifiers };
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

// Where a text is on the screen of the terminal: the middle of its first character, and of its last
const placeOf = (text) => page.eval(`(() => {
  const { terminal } = ${PANE}.session, buffer = terminal.buffer.active, { width, height } = terminal._core._renderService.dimensions.css.cell;
  const box = terminal.element.querySelector(".xterm-screen").getBoundingClientRect();
  for (let y = buffer.viewportY + terminal.rows - 1; y >= buffer.viewportY; y--) {
    const line = buffer.getLine(y), cells = [];
    let shown = "";
    for (let x = 0; x < line.length; x++) {
      const cell = line.getCell(x);
      if (cell.getWidth()) for (const char of cell.getChars() || " ") { shown += char; for (let i = 0; i < char.length; i++) cells.push(x); }
    }
    const at = shown.indexOf(${JSON.stringify(text)});
    if (at < 0) continue;
    const point = (cell) => ({ x: box.x + (cell + 0.5) * width, y: box.y + (y - buffer.viewportY + 0.5) * height });
    return { from: point(cells[at]), to: point(cells[at + ${text.length} - 1]) };
  }
  return null;
})()`);
const mouse = (type, at, modifiers = 0, button = "left") => page.send("Input.dispatchMouseEvent", { type, ...at, button: type === "mouseMoved" && !button ? "none" : button, buttons: type === "mouseReleased" ? 0 : button === "left" ? 1 : button === "right" ? 2 : 0, clickCount: 1, modifiers });
const clickText = async (text, modifiers = 0, button = "left") => {
  const at = await placeOf(text);
  if (!at) return;
  // From elsewhere: the terminal looks for a link when the mouse comes to another cell
  await mouse("mouseMoved", { x: at.from.x + 40, y: at.from.y + 40 }, modifiers, "");
  await mouse("mouseMoved", at.from, modifiers, "");
  await sleep(100);
  await mouse("mousePressed", at.from, modifiers, button);
  await mouse("mouseReleased", at.from, modifiers, button);
  await sleep(400);
};
const typed = async (text) => { await page.send("Input.insertText", { text }); await sleep(150); };

const focusTerminal = () => page.eval(`(() => { ${PANE}.session.focus(); return true; })()`);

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
};

// Drags from a point by so many dots downwards, in steps, with a mouse, a pen or a finger
const drag = async (from, by, pointer = "mouse") => {
  const steps = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ x: from.x, y: from.y + by * i / 8 }));
  if (pointer === "touch") {
    const touch = (type, at) => page.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await touch("touchStart", from);
    for (const at of steps) { await touch("touchMove", at); await sleep(16); }
    await touch("touchEnd");
    await page.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  } else {
    const send = (type, at, buttons) => page.send("Input.dispatchMouseEvent", { type, ...at, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons, clickCount: 1, pointerType: pointer });
    await send("mouseMoved", from, 0);
    await send("mousePressed", from, 1);
    for (const at of steps) { await send("mouseMoved", at, 1); await sleep(16); }
    await send("mouseReleased", steps.at(-1), 0);
  }
  await sleep(300);
};
// Where one can drag: on the line, and in the room beside the tabs; the whole is the height of the tab of Obsidian
const holds = () => page.eval(`(() => {
  const { el } = ${PANE}, line = el.getBoundingClientRect(), strip = el.querySelector(".inside-tab-terminal-tabs").getBoundingClientRect(), grip = el.querySelector(".inside-tab-terminal-grip");
  return { line: { x: line.x + line.width / 3, y: line.y }, beside: { x: strip.right - 20, y: strip.y + strip.height / 2 }, tab: { x: strip.x + 25, y: strip.y + strip.height / 2 }, whole: el.parentElement.getBoundingClientRect().height, handle: getComputedStyle(grip, "::after").backgroundColor };
})()`);

const height = async () => {
  await open("a.md");
  await focusTerminal();
  const { line, whole, handle } = await holds(), size = await screen();
  check("the line has a handle that is seen before the mouse comes to it", handle !== "rgba(0, 0, 0, 0)", handle);
  await drag(line, -0.25 * whole);
  await enter(WINDOWS ? "cls; $Host.UI.RawUI.WindowSize.Height" : "clear; stty size");
  await sleep(600);
  const taller = await screen(), dragged = await state();
  check("dragged higher it has more rows, the shell knows, and the focus stays", Math.abs(dragged.part - 0.6) < 0.02 && dragged.inTerminal && taller.rows > size.rows && new RegExp(`(^|\n)${taller.rows}\\b`).test(taller.text), { dragged, taller });
  for (const pointer of ["touch", "pen"]) {
    await drag((await holds()).line, 0.2 * whole, pointer);
    const lower = (await state()).part;
    await drag((await holds()).line, -0.2 * whole, pointer);
    const higher = (await state()).part;
    check(`a ${pointer === "touch" ? "finger" : "pen"} drags the line, too`, Math.abs(lower - 0.4) < 0.03 && Math.abs(higher - 0.6) < 0.03, { lower, higher });
  }
  await drag((await holds()).beside, 0.2 * whole);
  const beside = await state();
  await drag((await holds()).beside, -0.1 * whole, "touch");
  const finger = await state();
  await drag((await holds()).tab, -0.2 * whole);
  const tab = await state();
  check("so does the room beside the tabs of the terminals, and a tab does not", Math.abs(beside.part - 0.4) < 0.02 && beside.inTerminal && Math.abs(finger.part - 0.5) < 0.03 && tab.part === finger.part, { beside, finger, tab });
  await press(page, ...UP);
  const up = await state();
  await press(page, ...DOWN);
  await press(page, ...DOWN);
  const down = await state();
  await page.eval(`app.commands.executeCommandById("${ID}:higher")`);
  await sleep(300);
  const command = await state();
  check("keys and commands make it higher and lower, too", [[up, 0.1], [down, -0.1], [command, 0]].every(([s, by]) => Math.abs(s.part - finger.part - by) < 0.01) && down.inTerminal, { up, down, command });
  await drag((await holds()).line, -whole);
  const most = await state();
  await drag((await holds()).line, 2 * whole);
  const least = await state(), { line: low } = await holds();
  // From there, no part of the way is lost
  await drag(low, -0.2 * whole);
  const again = await state();
  check("the note keeps a part, and so does the terminal", Math.abs(most.part - 0.9) < 0.01 && least.part > 0.09 && least.part * whole >= 109 && Math.abs(again.part - least.part - 0.2) < 0.02, { most, least, again });
  await page.screenshot(join(work, "height.png"));

  // The next one, also after Obsidian was closed, and one in an empty tab
  await open("b.md", true);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  const next = await state(), kept = await page.eval(`app.loadLocalStorage("${ID}-height")`);
  check("the next terminal opens as high, and the height is kept for the next start", Math.abs(next.part - again.part) < 0.01 && Math.abs(kept / 100 - again.part) < 0.01, { again, next, kept });
  await press(page, ...CLOSE);
  await page.eval(`(() => { app.workspace.getMostRecentLeaf().detach(); app.workspace.setActiveLeaf(app.workspace.getLeaf("tab"), { focus: true }); return true; })()`);
  await sleep(300);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  const alone = await state(), { line: top } = await holds();
  await drag({ x: top.x, y: top.y + 4 }, 0.5 * whole);
  const half = await state();
  await page.screenshot(join(work, "empty.png"));
  await drag((await holds()).line, -0.6 * whole);
  const full = await state();
  check("in an empty tab it has all of it, and can be dragged lower and back", alone.part > 0.95 && Math.abs(half.part - 0.5) < 0.03 && full.part > 0.95, { alone, half, full });
  await press(page, ...CLOSE);

  // A window of its own
  const parts = await page.eval(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), leaf = app.workspace.openPopoutLeaf();
    // Out of the way as well
    if (${process.platform !== "linux"}) for (const win of require("electron").remote.BrowserWindow.getAllWindows()) { win.setOpacity(0); win.setIgnoreMouseEvents(true); }
    await leaf.openFile(app.vault.getAbstractFileByPath("b.md"));
    app.workspace.setActiveLeaf(leaf, { focus: true });
    leaf.view.containerEl.win.focus();
    await sleep(500);
    const there = activeDocument === leaf.view.containerEl.doc;
    await app.plugins.plugins["${ID}"].panes.toggle();
    await sleep(500);
    const pane = ${PANES}.panes.get(leaf), grip = pane.el.querySelector(".inside-tab-terminal-grip"), win = pane.el.win, parent = pane.el.parentElement;
    const part = () => pane.el.getBoundingClientRect().height / parent.getBoundingClientRect().height, before = part(), { x, y, width } = grip.getBoundingClientRect();
    const under = pane.el.doc.elementFromPoint(x + width / 3, y + 4) === grip;
    // No pointer of the test comes into another window, so there is none to capture
    grip.setPointerCapture = () => {}; grip.hasPointerCapture = () => true;
    const send = (type, by) => grip.dispatchEvent(new win.PointerEvent(type, { clientX: x, clientY: y + 4 + by, bubbles: true, pointerId: 1 }));
    send("pointerdown", 0); send("pointermove", 60); send("lostpointercapture", 60);
    const after = part();
    leaf.detach();
    await sleep(300);
    return { before, after, under, there };
  })()`);
  check("in a window of its own the line is there to drag, too", parts.there && parts.under && parts.after < parts.before - 0.02, parts);
  await open("a.md");
  await focusTerminal();
};

// The keys that one gives the commands in the settings of Obsidian
const hotkeys = async () => {
  const give = (command, ...keys) => page.eval(`(() => { app.hotkeyManager.setHotkeys("${command}", ${JSON.stringify(keys)}); return true; })()`);
  const took = async (...key) => { const before = await state(); await press(page, ...key); const after = await state(); return { before, after, hid: before.shown && !after.shown && after.inNote, showed: !before.shown && after.shown && after.inTerminal }; };
  await open("a.md");
  await focusTerminal();
  await give(`${ID}:toggle`, { modifiers: ["Mod", "Shift"], key: "K" });
  const MOD = [MAC ? "Meta" : "Ctrl", "Shift"];
  const hid = await took("K", MOD), showed = await took("K", MOD);
  check("a key given to the command under Hotkeys hides the terminal from within, and shows it from the note", hid.hid && showed.showed, { hid, showed });
  const korean = await took("ㅏ", MOD, "KeyK"), back = await took("ㅏ", MOD, "KeyK");
  check("also while one writes Korean", korean.hid && back.showed, { korean, back });
  await give(`${ID}:toggle`, { modifiers: ["Alt"], key: "J" }, { modifiers: [], key: "F8" });
  const old = await took("K", MOD), other = await took("j", ["Alt"]), second = await took("F8");
  check("another one works at once, two as well, and the one before no more", old.after.shown && old.after.inTerminal && other.hid && second.showed, { old, other, second });
  const own = await took("F12", ["Alt"]), again = await took("F12", ["Alt"]);
  check("and that of the settings still does", own.hid && again.showed, { own, again });
  // For Obsidian, a key of the shell: it stays one
  await give("command-palette:open", { modifiers: ["Ctrl"], key: "R" });
  await press(page, "r", ["Ctrl"]);
  const shell = await state();
  await press(page, "c", ["Ctrl"]);
  check("a key given to another command stays with the shell", !shell.prompt && shell.inTerminal, shell);
  await give(`${ID}:new`, { modifiers: ["Alt"], key: "N" });
  await give(`${ID}:find`, { modifiers: ["Alt"], key: "G" });
  await press(page, "n", ["Alt"]);
  await shows(PROMPT);
  const two = await state();
  await press(page, "g", ["Alt"]);
  const field = await finding();
  await press(page, "Escape");
  check("the other commands of the plugin have theirs in the terminal, too", two.names.length === 2 && two.inTerminal && field.inField, { two, field });
  await press(page, ...CLOSE);
  const said = await page.eval(`(async () => { app.setting.open(); app.setting.openTabById("${ID}"); await new Promise((r) => setTimeout(r, 500)); const said = document.querySelector(".modal.mod-settings .vertical-tab-content .setting-item:not(.setting-item-heading) .setting-item-description").textContent; app.setting.close(); return said; })()`);
  check("the settings of the plugin say which keys Hotkeys has", said.includes("Alt+J, F8 (Show or hide the terminal); Alt+N (New terminal)"), said);
  // A version of Obsidian that keeps them in another way
  await page.eval(`(() => { app.hotkeyManager.getHotkeys = undefined; return true; })()`);
  await focusTerminal();
  const without = await took("F12", ["Alt"]), shown = await took("F12", ["Alt"]);
  await page.eval(`(() => { delete app.hotkeyManager.getHotkeys; for (const id of ["${ID}:toggle", "${ID}:new", "${ID}:find", "command-palette:open"]) app.hotkeyManager.removeHotkeys(id); return true; })()`);
  check("without them the keys of the settings work all the same", without.hid && shown.showed, { without, shown });
};

const several = async () => {
  await enter(`${CLEAR}; echo fir'st'`);
  await shows(/^first/m);
  await press(page, ...NEW);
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
  await press(page, ...CLOSE);
  const closed = await state();
  check("Ctrl+Shift+W closes that terminal only, and goes to the one beside it", closed.names.join() === "Terminal 1,Terminal 3*" && closed.tabs === 1 && closed.file === "a.md" && closed.inTerminal, closed);
  await click(".inside-tab-terminal-tab > .clickable-icon");
  const crossed = await state();
  check("the x of a tab closes it, too", crossed.names.join() === "Terminal 1*", crossed);
  await press(page, ...NEXT);
  await press(page, ...PREVIOUS);
  const only = await state();
  check("with one terminal they do nothing", only.names.join() === "Terminal 1*" && only.file === "a.md" && only.inTerminal && !/;|~/.test((await screen()).text.split("\n").at(-1).slice(-3)), only);
  await press(page, "ㅆ", NEW[1], "KeyT");
  await shows(PROMPT);
  const more = await state();
  await press(page, "ㅉ", CLOSE[1], "KeyW");
  const less = await state();
  check("the keys are the same while one writes Korean", more.names.length === 2 && more.inTerminal && less.names.length === 1 && less.tabs === 1 && less.inTerminal, { more, less });
  if (!WINDOWS) {
    await enter("echo one two");
    await shows(/\none two/);
    await page.send("Input.insertText", { text: "echo le'ft' gone" });
    await press(page, "w", ["Ctrl"]);
    await press(page, "Enter");
    const word = await shows(/\nleft$/m), kept = await state();
    check("Ctrl+W is the shell's, and deletes a word", !word.missing && kept.names.length === 1, { word, kept });
    await press(page, ...NEW);
    await shows(PROMPT);
    await enter("printf '\\033[?1049h'; read -r x; printf '\\033[?1049l'");
    await sleep(500);
    await settings({ closeKeys: "Ctrl+W, Ctrl+Shift+W" });
    await press(page, "w", ["Ctrl"]);
    const vim = await state();
    await press(page, ...CLOSE);
    const ended = await state();
    await settings({ closeKeys: "Ctrl+Shift+W" });
    check("a program that has the whole screen gets a key with Ctrl alone, also one that is set to close it, and none with Shift", vim.names.length === 2 && ended.names.length === 1 && ended.inTerminal, { vim, ended });
  }

  // Tabs of Obsidian: each has its own terminals
  await open("b.md", true);
  const other = await state();
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  await enter("echo sec'ond'");
  const second = await shows(/\nsecond/), own = await state();
  check("another tab has none, and gets its own", other.names.length === 0 && other.tabs === 2 && own.names.join() === "Terminal 1*" && own.panes === 2 && !second.missing && !/^first/m.test(second.text), { other, own });
  // A Mac has only the first of them
  await press(page, MAC ? "Tab" : "PageDown", ["Ctrl"]);
  const first = await state();
  check(`${MAC ? "Ctrl+Tab" : "Ctrl+PageDown"} goes to the next tab of Obsidian, into the terminal that one was in`, first.file === "a.md" && first.inTerminal && /^first/m.test((await screen()).text), first);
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
  const alive = stillRun(pids);
  check("a tab that is closed ends its shells", left.panes === 1 && left.file === "b.md" && pids.length === 1 && alive.length === 0, { left, pids, alive });
  await focusTerminal();
  await page.eval(`(() => { window.__closed = ${PANE}; window.__closed.hadFocus = true; return true; })()`);
  await press(page, ...CLOSE);
  const last = await state();
  check("Ctrl+Shift+W in the last terminal leaves the note, with the cursor in it", last.panes === 0 && last.file === "b.md" && last.inNote, last);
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
  const cursor = () => page.eval(`(() => { const v = app.workspace.getMostRecentLeaf().view, c = v.editor.getCursor(); return { file: v.file.path, line: c.line, ch: c.ch }; })()`);
  await clickText("b.md:1:9");
  const there = await cursor(), after = await state();
  await clickText("a.md:3");
  const here = await cursor();
  check("a click on a place opens the file above the terminal there, also after Korean", there.file === "b.md" && there.line === 0 && there.ch === 8 && after.inNote && after.shown && here.file === "a.md" && here.line === 2, { there, after, here });

  await focusTerminal();
  await enter("exit 7");
  const failed = await shows(/ended with code 7/);
  check("a shell that ends badly stays, and says so", !failed.missing, failed);
  await press(page, "Enter");
  await enter("echo ba'ck'");
  const restarted = await shows(/\nback/);
  check("Enter starts it again", !restarted.missing, restarted);
};

const FINDING = `(() => {
  const el = document.querySelector(".inside-tab-terminal-find"), field = el.querySelector("input"), { terminal, finder } = ${PANE}.session;
  const active = terminal.buffer.active, place = finder?.found[finder.at];
  return { open: el.offsetHeight > 0, inField: document.activeElement === field, words: field.value, count: el.querySelector("span").textContent, rows: terminal.rows, columns: terminal.cols, marks: finder?.drawn.length ?? 0, at: place ? active.getLine(place.row).translateToString(true) : null, seen: !!place && place.row >= active.viewportY && place.row < active.viewportY + terminal.rows };
})()`;
const finding = () => page.eval(FINDING);

const find = async () => {
  await focusTerminal();
  await enter(WINDOWS ? "cls; 1..500 | % { if ($_ % 100) { $_ } else { \"$_ Need'le 한글\" } }" : "clear; for i in $(seq 500); do case $i in *00) echo \"$i Need'le 한글\";; *) echo $i;; esac; done");
  await shows(/\n500 Need'le/);
  const before = await screen();
  await press(page, ...FIND);
  const open = await finding();
  await typed("need'LE");
  const newest = await finding();
  await page.screenshot(join(work, "find.png"));
  await press(page, "Enter");
  const older = await finding();
  await press(page, "Enter", ["Shift"]);
  const newer = await finding();
  check("the key opens the field to find words, and the terminal keeps its size", open.open && open.inField && open.rows === before.rows && open.columns === before.columns, { open, before });
  check("small and capital letters are the same, from the newest to the older ones and back", newest.count === "5 / 5" && newest.at.startsWith("500") && older.count === "4 / 5" && older.at.startsWith("400") && older.seen && newer.at.startsWith("500") && newer.inField, { newest, older, newer });
  await page.eval(`(() => { const field = document.querySelector(".inside-tab-terminal-find input"); field.select(); return true; })()`);
  await typed("nowhere");
  const none = await finding();
  await page.eval(`(() => { document.querySelector(".inside-tab-terminal-find input").select(); return true; })()`);
  await typed("한글");
  const korean = await finding();
  await page.eval(`(() => { ${PANE}.session.typed(${JSON.stringify(WINDOWS ? "echo '601 한글'\r" : "echo 601 한글\r")}); return true; })()`);
  await sleep(1200);
  const more = await finding();
  check("Korean is found, what is nowhere is not, and new output counts while one stays where one is", none.count === "0 / 0" && none.marks === 0 && korean.count === "5 / 5" && more.count === "5 / 7" && more.at.startsWith("500"), { none, korean, more });
  await press(page, "Escape");
  const closed = await finding(), back = await state();
  await enter("echo ty'ped'");
  const free = await shows(/\ntyped/);
  check("Esc closes it, takes the marks away and goes back to the terminal", !closed.open && closed.marks === 0 && back.inTerminal && !free.missing, { closed, back });

  // Two terminals, one field
  await press(page, ...NEW);
  await shows(PROMPT);
  await press(page, ...FIND);
  const other = await finding();
  await press(page, ...PREVIOUS);
  await press(page, ...FIND);
  const first = await finding();
  await press(page, ...CLOSE);
  const left = await state(), last = await finding();
  await press(page, "F12", ["Alt"]);
  const hidden = await state();
  await press(page, "F12", ["Alt"]);
  check("it finds in the terminal that is seen, and goes with it", other.count === "0 / 0" && Number(first.count.split(" / ")[1]) >= 7 && left.names.length === 1 && left.inTerminal && last.count === "0 / 0" && !hidden.shown && hidden.inNote, { other, first, left, last, hidden });
  await press(page, ...FIND);
  await press(page, "Escape");
};

const links = async () => {
  await page.eval(`(() => { window.__opened = []; window.open = (url) => { window.__opened.push(url); return null; }; return true; })()`);
  const opened = () => page.eval(`window.__opened.splice(0)`);
  const title = () => page.eval(`${PANE}.session.el.title`);
  await enter(`${CLEAR}; echo '(http://localhost:1/a.md:3) https://b.c/wiki/한글.'`);
  await shows(/\n\(http/);
  await clickText("http://localhost:1/a.md:3) h");
  const plain = await opened(), stayed = await state();
  const { from: there } = await placeOf("http://localhost:1/a.md:3) h");
  await mouse("mouseMoved", { x: there.x + 40, y: there.y + 40 }, 0, "");
  await mouse("mouseMoved", there, 0, "");
  const hint = await title();
  await clickText("http://localhost:1/a.md:3) h", HELD, "right");
  const right = await opened();
  await clickText("http://localhost:1/a.md:3) h", HELD);
  await clickText("https://b.c/wiki/한글.", HELD);
  const both = await opened();
  check("an address opens with Cmd or Ctrl and a click only, and says so", plain.length === 0 && right.length === 0 && stayed.inTerminal && hint.includes("http://localhost:1/a.md:3\n") && JSON.stringify(both) === JSON.stringify(["http://localhost:1/a.md:3", "https://b.c/wiki/한글"]), { both, plain, right, stayed, hint });
  const at = await placeOf("https://b.c");
  await mouse("mouseMoved", at.from, 0, "");
  await mouse("mousePressed", at.from);
  await mouse("mouseMoved", at.to);
  await mouse("mouseReleased", at.to);
  await sleep(300);
  const selected = await page.eval(`${PANE}.session.selected()`);
  check("text can be selected in a link", selected.startsWith("https://b") && (await opened()).length === 0, selected);

  // Over several rows, and named by a program
  const { columns } = await screen();
  const long = `http://a.b/${"x".repeat(columns * 2)}/end`;
  await enter(`${CLEAR}; echo '${long}'`);
  await shows(/\/end/);
  await sleep(300);
  await clickText("/end", HELD);
  const whole = await opened();
  check("an address that goes on over rows opens as a whole", whole.length === 1 && whole[0] === long, whole);
  await enter(WINDOWS ? `cls; $e=[char]27; "$e]8;;https://real.example/x$e\\na'med$e]8;;$e\\ $e]8;;file:///etc/passwd$e\\lo'cal$e]8;;$e\\"` : `clear; printf '\\033]8;;https://real.example/x\\033\\\\na''med\\033]8;;\\033\\\\ \\033]8;;file:///etc/passwd\\033\\\\lo''cal\\033]8;;\\033\\\\\\n'`);
  await shows(/\nna'?med/);
  await clickText(WINDOWS ? "na'med lo" : "named lo");
  const unheld = await opened(), told = await title();
  await clickText(WINDOWS ? "na'med lo" : "named lo", HELD);
  await clickText(WINDOWS ? "lo'cal" : "local", HELD);
  const named = await opened();
  check("a link that a program names says where it goes, and only those of the web open", unheld.length === 0 && told.startsWith("https://real.example/x") && JSON.stringify(named) === '["https://real.example/x"]', { unheld, told, named });
};

const chosen = async () => {
  const note = (text, from, to = from) => page.eval(`(async () => { const { editor } = app.workspace.getMostRecentLeaf().view; editor.setValue(${JSON.stringify(text)}); editor.setSelection(${JSON.stringify(from)}, ${JSON.stringify(to)}); editor.focus(); return true; })()`);
  await open("a.md");
  await focusTerminal();
  await enter(CLEAR);
  await note("nothing\n  echo li'ne'\n\n", { line: 1, ch: 4 });
  await press(page, "F9", ["Shift"]);
  const line = await shows(/\nline/), stays = await state();
  check("Shift+F9 runs the line that the cursor is in, and one stays in the note", !line.missing && stays.inNote, { line, stays });
  await note("a echo on'e'\necho tw'o'\n\techo thr'ee'\nb", { line: 0, ch: 2 }, { line: 2, ch: 14 });
  await press(page, "F9", ["Shift"]);
  const lines = await shows(/\none[^]*\ntwo[^]*\nthree/);
  check("or all the lines that are selected", !lines.missing && !/nothing|\nb/.test(lines.text), lines);
  await note("\n\n", { line: 1, ch: 0 });
  await press(page, "F9", ["Shift"]);
  const notice = await page.eval(`[...document.querySelectorAll(".notice")].map((n) => n.textContent).pop() ?? null`);
  check("an empty line runs nothing, and says so", notice?.startsWith("Nothing to run"), notice);
  if (!WINDOWS) {
    await focusTerminal();
    await enter("clear; printf '\\033[?1049h'; read -r x; printf '\\033[?1049l'; echo \"<$x>\"");
    await sleep(500);
    await note("dd", { line: 0, ch: 0 });
    await press(page, "F9", ["Shift"]);
    const refused = await page.eval(`[...document.querySelectorAll(".notice")].map((n) => n.textContent).pop() ?? null`);
    await focusTerminal();
    await press(page, "Enter");
    const untouched = await shows(/^<.*>/m);
    check("a program that has the whole screen gets no keys of it", refused?.startsWith("A program has the whole screen") && /^<>/m.test(untouched.text), { refused, untouched });
  }

  // From a tab whose terminal is hidden, or has none
  await press(page, "F12", ["Alt"]);
  await note("echo sh'own'", { line: 0, ch: 0 });
  await press(page, "F9", ["Shift"]);
  const again = await shows(/\nshown/), seen = await state();
  await open("b.md", true);
  await note("echo ne'w'", { line: 0, ch: 0 });
  await press(page, "F9", ["Shift"]);
  const fresh = await shows(/\nnew/), made = await state();
  check("a terminal that is hidden is shown for it, and one is made where there is none", !again.missing && seen.shown && seen.inNote && !fresh.missing && made.panes === 2 && made.inNote, { again, seen, fresh, made });
  await page.eval(`(() => { app.workspace.getMostRecentLeaf().detach(); return true; })()`);
  await sleep(500);

  // A note that is read
  await note("echo re'ad'", { line: 0, ch: 0 });
  await page.eval(`(async () => { const { view } = app.workspace.getMostRecentLeaf(); await view.save(); await view.setState({ ...view.getState(), mode: "preview" }, {}); let p; while (!(p = view.containerEl.querySelector(".markdown-preview-view p"))) await new Promise((r) => setTimeout(r, 50)); getSelection().selectAllChildren(p); return p.textContent; })()`);
  await press(page, "F9", ["Shift"]);
  const read = await shows(/\nread/);
  check("the selected text of a note that is read runs, too", !read.missing, read);
  await page.eval(`(async () => { const { view } = app.workspace.getMostRecentLeaf(); await view.setState({ ...view.getState(), mode: "source" }, {}); return true; })()`);
};

const drops = async () => {
  const names = ["it's $(x) 한글.txt", "plain.txt", ...WINDOWS ? [] : ['a"b`c\\d;&.txt']];
  for (const name of names) write(`in here/${name}`, "x\n");
  const paths = names.map((name) => join(t.vault, "in here", name));
  await focusTerminal();
  await enter(`${CLEAR}; node -e "console.log(JSON.stringify(process.argv.slice(1)))" x`);
  await shows(/\n\["x"\]/);
  await typed(`${CLEAR}; node -e "console.log(JSON.stringify(process.argv.slice(1).map((p) => p.split(/[/]|.in here./).pop())))" `);
  await page.eval(`(() => { app.workspace.getMostRecentLeaf().view.editor.focus(); return true; })()`);
  const at = await page.eval(`(() => { const r = ${PANE}.session.el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const drag = async (files, types = ["dragEnter", "dragOver", "drop"]) => {
    for (const type of types) await page.send("Input.dispatchDragEvent", { type, ...at, data: { items: [], files, dragOperationsMask: 1 } });
    await sleep(500);
  };
  await drag(paths, ["dragEnter", "dragOver"]);
  const over = await page.eval(`document.querySelector(".is-dropped-on") !== null`);
  await drag(paths, ["drop"]);
  const inside = await state(), marked = await page.eval(`document.querySelector(".is-dropped-on") !== null`);
  await press(page, "Enter");
  const got = await shows(/\n\[".*\]/);
  check("files that are dropped are written as words of the shell, whatever is in their names", got.text?.replace(/\n/g, "").includes(JSON.stringify(names)), got);
  check("the terminal shows that it takes them, and has the focus then", over && !marked && inside.inTerminal, { over, marked, inside });

  // From the list of files of Obsidian
  await enter(CLEAR);
  await page.eval(`(async () => { const files = app.internalPlugins.getPluginById("file-explorer"); if (!files.enabled) await files.enable(); app.workspace.leftSplit.expand(); app.workspace.setActiveLeaf(app.workspace.getLeavesOfType("markdown")[0]); await new Promise((r) => setTimeout(r, 1000)); return true; })()`);
  const from = await page.eval(`(() => { const r = document.querySelector('.nav-folder-title[data-path="in here"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const to = await page.eval(`(() => { const r = ${PANE}.session.el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await mouse("mousePressed", from);
  for (const part of [0.1, 0.4, 0.8, 1, 1]) {
    await mouse("mouseMoved", { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part });
    await sleep(150);
  }
  await mouse("mouseReleased", to);
  await sleep(500);
  const folder = await screen(), kept = await state();
  check("so is a folder from the list of Obsidian, and nothing is moved", folder.text.replace(/\n/g, "").includes(join(t.vault, "in here")) && kept.tabs === 1 && kept.inTerminal && bytesOf("in here/plain.txt").length > 0, { folder, kept });
  await press(page, "c", ["Ctrl"]);

  // A paste that tries to end itself, and to press Enter
  await page.eval(`(() => { const data = new DataTransfer(); data.setData("text/plain", "echo pas'ted'\\x1b[201~\\x03"); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(300);
  await press(page, "Enter");
  const pasted = await shows(/\npasted\S*/);
  check("a paste has no signs that control the terminal", /\npasted\[201/.test(pasted.text), pasted);
};

const widths = async () => {
  const samples = { "한": 2, "😀": 2, "✅": 2, "⚠️": 2, "👨‍👩‍👧": 2, "👍🏽": 2, "🇰🇷": 2, "é": 1, "→": 1 };
  await focusTerminal();
  await enter(`${CLEAR}; node -e "for (const s of process.argv.slice(1)) console.log(s + '|')" ${Object.keys(samples).join(" ")}`);
  await sleep(1500);
  const is = await page.eval(`(() => { const b = ${PANE}.session.terminal.buffer.active, out = []; for (let y = 0; y < b.length; y++) { const line = b.getLine(y); for (let x = 0; x < 6; x++) if (line.getCell(x)?.getChars() === "|") out.push(x); } return out; })()`);
  await page.screenshot(join(work, "widths.png"));
  check("a character has as many cells as the programs that draw around it give it", JSON.stringify(is) === JSON.stringify(Object.values(samples)), is);
};

const look = async () => {
  const rows = await page.eval(`(async () => { app.setting.open(); app.setting.openTabById("${ID}"); await new Promise((r) => setTimeout(r, 500)); const box = document.querySelector(".modal.mod-settings .vertical-tab-content"); const out = [...box.querySelectorAll(".setting-item:not(.setting-item-heading)")].map((r) => [r.querySelector(".setting-item-name").textContent, r.querySelector("input, select, textarea")?.value]); app.setting.close(); return out; })()`);
  check("the settings show what is set", rows.length === 18 && rows[1][1] === "Alt+F12" && rows.slice(1).every(([, value]) => value !== undefined), rows);
  await focusTerminal();
  await settings({ fontSize: 20, toggleKeys: "F9" });
  const larger = await screen();
  await press(page, "F12", ["Alt"]);
  const still = await state();
  await settings({ toggleKeys: "Alt+F12", fontSize: 14 });
  check("the font and the keys follow the settings at once", larger.font === 20 && still.shown, { larger, still });
  // The letters of Korean for the first of two sizes take longer than those for the second, which the page has
  const last = await page.eval(`(async () => { const plugin = app.plugins.plugins["${ID}"]; void plugin.changeSettings({ fontSize: 9 }); void plugin.changeSettings({ fontSize: 14 }); await new Promise((r) => setTimeout(r, 500)); return ${PANE}.session.terminal.options.fontSize; })()`);
  check("of two sizes, one right after the other, the last one stays", last === 14, last);
  // A font for reading in the place of the monospace one, as some themes and plugins have it. One that the system lacks is not drawn, and stays in the list.
  const cell = `${PANE}.session.terminal._core._renderService.dimensions.css.cell.width`;
  const width = await page.eval(cell);
  await page.eval(`(async () => { document.body.style.setProperty("--font-monospace", "Georgia, serif"); app.workspace.trigger("css-change"); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const fixed = await screen(), same = await page.eval(cell);
  check("a font whose letters are not of one width is passed over", !/serif/.test(fixed.family) && Math.abs(same - width) < 0.6, { family: fixed.family, width, same });
  await page.eval(`(() => { document.body.style.removeProperty("--font-monospace"); app.workspace.trigger("css-change"); return true; })()`);
  for (const theme of ["obsidian", "moonstone"]) {
    const wanted = await page.eval(`(async () => { app.changeTheme("${theme}"); await new Promise((r) => setTimeout(r, 600)); return getComputedStyle(document.body).backgroundColor; })()`);
    const { background } = await screen(), rgb = `rgb(${[1, 3, 5].map((at) => parseInt(background.slice(at, at + 2), 16)).join(", ")})`;
    check(`the terminal takes over the theme ${theme} at once`, rgb === wanted, { wanted, background });
    const text = await page.eval(`(() => { const { session } = ${PANE}, light = (color) => { const [r, g, b] = [1, 3, 5].map((at) => (parseInt(color.slice(at, at + 2), 16) / 255) ** 2.2); return 0.21 * r + 0.72 * g + 0.07 * b + 0.05; }; const { found } = session.find(() => {}).marks(), { foreground } = session.terminal.options.theme; session.endFind(); return { found, foreground, contrast: Math.max(light(found) / light(foreground), light(foreground) / light(found)) }; })()`);
    check(`and words that are found can be read in it`, text.contrast > 3 && text.found !== background.slice(0, 7), { ...text, background });
    await page.screenshot(join(work, `${theme}.png`));
  }

  // A tab without a file
  await page.eval(`(async () => { app.workspace.setActiveLeaf(app.workspace.getLeaf("tab"), { focus: true }); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  const alone = await state();
  check("in an empty tab the terminal has all of it", alone.type === "empty" && alone.part > 0.95 && alone.inTerminal, alone);
  await press(page, ...CLOSE);
  const gone = await state();
  check("and the tab goes with its last terminal", gone.tabs === alone.tabs - 1, { alone, gone });

  const pids = await page.eval(`${PANES}.sessions().map((s) => s.shell.process.pid)`);
  await page.eval(`(async () => { await app.plugins.disablePlugin("${ID}"); return true; })()`);
  await sleep(WINDOWS ? 2500 : 1000);
  const alive = stillRun(pids);
  check("turned off, the plugin leaves no shell and nothing in the tabs", pids.length > 0 && alive.length === 0 && await page.eval(`document.querySelector(".inside-tab-terminal") === null && ![...document.fonts].some((font) => font.family.startsWith("${ID}"))`), { pids, alive });
};

try {
  page = await app.connect();
  await app.hide(page);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  const on = await ready(page);
  check("the plugin runs", on.includes(ID), on);
  await shell();
  const parts = { height, hotkeys, several, files, find, links, chosen, drops, widths, look };
  for (const name of chosenParts?.split(",") ?? Object.keys(parts)) await parts[name]();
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
