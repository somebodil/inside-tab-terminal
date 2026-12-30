// The plugin inside the desktop app of Obsidian, on a vault made for the test.
// usage: node e2e/terminal.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port] [parts to run, e.g. links,look]
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { ID, PANE, PANES, inObsidian, sleep, stillRun, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port, chosenParts] = process.argv.slice(2);
const t = testVault(work, label);
const { write, bytesOf, check, log } = t;
const WINDOWS = process.platform === "win32", MAC = process.platform === "darwin";
const PROMPT = WINDOWS ? /PS .*>/ : /[$%#]/;
const CLEAR = WINDOWS ? "cls" : "clear";

write("a.md", "one two\nthree four\nfive six\n");
write("b.md", "another note\n");
write("tall.md", Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n"));
write("sub/run.md", "console.log('ran', 1);\n");

const CODES = { F9: 120, F10: 121, Escape: 27, F12: 123, Enter: 13, Tab: 9, ArrowUp: 38, ArrowDown: 40, F8: 119, PageUp: 33, PageDown: 34, '"': 222, Ä: 222 };
const HELD = MAC ? 4 : 2;
// The keys of a terminal, the same on every system
const [FIND, NEW, CLOSE, NEXT, PREVIOUS, UP, DOWN] = ["f", "t", "w", "PageDown", "PageUp", "ArrowUp", "ArrowDown"].map((key) => [key, ["Ctrl", "Shift"]]);
const MAXIMIZE = ['"', ["Ctrl", "Shift"], "Quote"];
// The key as it types; `code` for one that types something else than what is printed on it
const press = async (page, key, mods = [], code = null) => {
  const modifiers = mods.reduce((sum, mod) => sum | { Alt: 1, Ctrl: 2, Meta: 4, Shift: 8 }[mod], 0);
  const event = { key, code: code ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key), windowsVirtualKeyCode: CODES[key] ?? (code?.at(-1) ?? key.toUpperCase()).charCodeAt(0), modifiers };
  const text = key === "Enter" ? "\r" : "";
  await page.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...event, text });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  await sleep(300);
  await settled();
};
// Until no terminal is on its way to another height: on a busy computer that takes longer
const settled = () => page.eval(`(async () => { while (app.plugins.plugins["${ID}"]?.panes.all().some((pane) => pane.way)) await new Promise((r) => setTimeout(r, 20)); return true; })()`);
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

const lastNotice = () => page.eval(`[...document.querySelectorAll(".notice")].map((n) => n.textContent).pop() ?? null`);
// One tab, with a note and nothing else
const alone = async () => {
  await page.eval(`(async () => { ${PANES}.closeAll(); const leaves = []; app.workspace.iterateRootLeaves((l) => { leaves.push(l); }); leaves.slice(1).forEach((l) => l.detach()); app.workspace.setActiveLeaf(leaves[0], { focus: true }); app.workspace.undoHistory.length = 0; await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await open("a.md");
};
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
  await press(page, ...UP);
  const above = await state();
  check("there higher does nothing, and the next one still opens as high as before", above.part === alone.part && await page.eval(`app.loadLocalStorage("${ID}-height")`) === kept, { alone, above, kept });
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

// All of the tab, and back
const maximizing = async () => {
  const run = (id) => page.eval(`(async () => { app.commands.executeCommandById("${id}"); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  // The state, and whether something of what the tab shows comes through
  const look = async () => ({ ...await state(), ...await page.eval(`(() => {
    const pane = ${PANE}, box = app.workspace.getMostRecentLeaf().containerEl.getBoundingClientRect(), at = [0.02, 0.2, 0.5, 0.98].map((y) => document.elementFromPoint(box.x + box.width / 2, box.y + box.height * y));
    return { all: !!pane && at.every((el) => pane.el.contains(el)), given: pane?.height, rows: pane?.session?.terminal?.rows, bar: pane?.el.querySelector(".inside-tab-terminal-tabs").getBoundingClientRect().height > 10 };
  })()`) });
  const full = (s) => s.all && s.part > 0.99 && s.shown && s.bar;
  const normal = (s, to) => !s.all && s.shown && Math.abs(s.part - to.part) < 0.01;
  await open("a.md");
  if (!(await state()).shown) { await press(page, "F12", ["Alt"]); await shows(PROMPT); }
  await focusTerminal();
  const before = await look(), saved = await page.eval(`app.loadLocalStorage("${ID}-height")`);
  await press(page, ...MAXIMIZE);
  await enter(WINDOWS ? "cls; $Host.UI.RawUI.WindowSize.Height" : "clear; stty size");
  await sleep(600);
  const most = await look(), told = await screen();
  await page.screenshot(join(work, "maximized.png"));
  check("Ctrl+Shift+' gives the terminal all of the tab, with the tabs of the terminals, and the shell knows", full(most) && most.inTerminal && most.rows > before.rows && most.file === "a.md" && new RegExp(`(^|\n)${most.rows}\\b`).test(told.text), { before, most, told });
  await press(page, ...MAXIMIZE);
  const back = await look();
  check("the same key gives it back the height that it had, which is the one that is kept", normal(back, before) && back.inTerminal && back.rows === before.rows && back.given === before.given && await page.eval(`app.loadLocalStorage("${ID}-height")`) === saved, { before, back, saved });
  // On a keyboard with other letters the key types something else
  await press(page, "Ä", MAXIMIZE[1], "Quote");
  const other = await look();
  await press(page, ...FIND);
  await press(page, ...MAXIMIZE);
  const found = await finding(), field = await look();
  await press(page, "Escape");
  check("it is the same key on another keyboard, and in the field to find words", full(other) && normal(field, before) && found.inField, { other, field, found });
  if (!WINDOWS) {
    await enter("printf '\\033[?1049h'; read -r x; printf '\\033[?1049l'");
    await sleep(500);
    await press(page, ...MAXIMIZE);
    const vim = await look();
    await press(page, ...MAXIMIZE);
    await press(page, "Enter");
    check("and while a program has the whole screen", full(vim) && normal(await look(), before), vim);
  }

  // Hidden, other terminals, a window of another size
  await press(page, ...MAXIMIZE);
  await press(page, "F12", ["Alt"]);
  const hidden = await look();
  await press(page, "F12", ["Alt"]);
  const shown = await look();
  check("hidden, one is in the note, and shown again it has all of the tab", !hidden.shown && hidden.inNote && full(shown) && shown.inTerminal, { hidden, shown });
  await press(page, ...NEW);
  await shows(PROMPT);
  const two = await look();
  await press(page, ...PREVIOUS);
  const first = await look();
  await press(page, ...NEXT);
  await press(page, ...CLOSE);
  const one = await look();
  check("it stays so with one terminal more, another one and one less", full(two) && two.names.length === 2 && full(first) && first.names[0].endsWith("*") && full(one) && one.names.length === 1 && one.inTerminal, { two, first, one });
  await page.eval(`(async () => { app.workspace.leftSplit[app.workspace.leftSplit.collapsed ? "expand" : "collapse"](); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const sized = await look(), columns = (await screen()).columns;
  check("in a tab of another size as well", full(sized) && columns !== told.columns, { sized, columns });

  // Lower, by a key and by the line
  await press(page, ...UP);
  const higher = await look();
  await press(page, ...DOWN);
  const lower = await look();
  check("higher does nothing, and lower goes on from all of it", full(higher) && Math.abs(lower.part - 0.9) < 0.01 && lower.inTerminal, { higher, lower });
  await press(page, ...MAXIMIZE);
  const { line, whole } = await holds();
  await drag({ x: line.x, y: line.y + 4 }, 0.5 * whole);
  const dragged = await look();
  check("the line can be dragged down from there", !dragged.all && Math.abs(dragged.part - 0.5) < 0.03, dragged);

  // Another tab of Obsidian and back, and what Obsidian lays over it
  await press(page, ...MAXIMIZE);
  await open("b.md", true);
  const beside = await look();
  await press(page, "Tab", ["Ctrl"]);
  const again = await look();
  check("another tab has nothing of it, and it is so when one comes back", !beside.shown && beside.inNote && again.file === "a.md" && full(again) && again.inTerminal, { beside, again });
  await run("command-palette:open");
  await press(page, "Escape");
  const palette = await look();
  check("and after the list of commands", full(palette) && palette.inTerminal, palette);

  // What is to be seen in the tab
  await enter(`${CLEAR}; echo 'a.md:3'`);
  await sleep(600);
  await clickText("a.md:3");
  const linked = await look();
  check("a place that is clicked is seen: the terminal has its height again", normal(linked, dragged) && linked.inNote, linked);
  await focusTerminal();
  await press(page, ...MAXIMIZE);
  await open("sub/run.md");
  const file = await look();
  check("so is a file that is opened in the tab", normal(file, dragged) && file.file === "sub/run.md", file);
  await focusTerminal();
  await press(page, ...MAXIMIZE);
  await open("sub/run.md");
  const same = await look();
  check("also the one that was covered", normal(same, dragged), same);
  await focusTerminal();
  await press(page, ...MAXIMIZE);
  await page.eval(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: "graph", active: true }); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const graph = await look();
  check("and a view that is no file", normal(graph, dragged) && graph.type === "graph", graph);
  await open("a.md");

  // The command, from the note and with no terminal
  await run(`${ID}:maximize`);
  const command = await look();
  await run(`${ID}:maximize`);
  const undone = await look();
  check("the command does the same from the note, and goes to the terminal", full(command) && command.inTerminal && normal(undone, dragged), { command, undone });
  await focusTerminal();
  await press(page, ...CLOSE);
  await run(`${ID}:maximize`);
  await shows(PROMPT);
  const made = await look();
  check("and opens one where there is none", full(made) && made.inTerminal && made.names.length === 1, made);

  // Closed and opened again, and the next terminal
  await enter("echo ke'pt'");
  await shows(/\nkept/);
  // Obsidian does not do it in the same order each time
  let reopened;
  for (let i = 0; i < 8; i++) {
    await run("workspace:close");
    await run("workspace:undo-close-pane");
    reopened = await look();
    if (!full(reopened) || !reopened.inTerminal) break;
  }
  check("a tab that is opened again has it so, each time, and one is in the terminal", reopened.file === "a.md" && full(reopened) && reopened.inTerminal && /^kept/m.test((await screen()).text), reopened);
  await press(page, ...MAXIMIZE);
  const height = await look();
  check("with the height that it had before", normal(height, dragged), { height, dragged });
  await press(page, ...MAXIMIZE);
  await open("b.md", true);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  const next = await look();
  check("the next terminal has the height of before, not all of the tab", normal(next, dragged), { next, dragged });
  await press(page, ...CLOSE);

  // An empty tab, in which a file comes
  await page.eval(`(async () => { app.workspace.setActiveLeaf(app.workspace.getLeaf("tab"), { focus: true }); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  await press(page, ...MAXIMIZE);
  const empty = await look();
  await open("b.md");
  const filled = await look();
  check("in an empty tab, which it has all of, a file that comes is seen", full(empty) && normal(filled, dragged) && filled.file === "b.md", { empty, filled });
  await alone();
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
};

// The keys of the commands, which are those that Obsidian has under Hotkeys
const hotkeys = async () => {
  const give = (command, ...keys) => page.eval(`(() => { app.hotkeyManager.setHotkeys("${command}", ${JSON.stringify(keys)}); return true; })()`);
  const reset = (...commands) => page.eval(`(() => { for (const id of ${JSON.stringify(commands)}) app.hotkeyManager.removeHotkeys(id); return true; })()`);
  const took = async (...key) => { const before = await state(); await press(page, ...key); const after = await state(); return { before, after, hid: before.shown && !after.shown && after.inNote, showed: !before.shown && after.shown && after.inTerminal }; };
  const intoNote = () => page.eval(`(() => { app.workspace.getMostRecentLeaf().view.editor.focus(); return true; })()`);
  await open("a.md");
  await focusTerminal();
  const listed = await page.eval(`(async () => { app.setting.open(); app.setting.openTabById("hotkeys"); await new Promise((r) => setTimeout(r, 300)); const field = document.querySelector(".modal.mod-settings input[type=search]:last-of-type, .hotkey-search-container input"); field.value = "terminal"; field.dispatchEvent(new Event("input")); await new Promise((r) => setTimeout(r, 500)); const rows = [...document.querySelectorAll(".modal.mod-settings .setting-item")].map((r) => [r.querySelector(".setting-item-name")?.textContent ?? "", [...r.querySelectorAll(".setting-hotkey")].map((k) => k.textContent.trim())]).filter(([name]) => name.includes("${ID}") || /inside.tab.terminal/i.test(name)); return rows; })()`);
  await page.screenshot(join(work, "hotkeys.png"));
  await page.eval(`(() => { app.setting.close(); return true; })()`);
  const without = listed.filter(([, keys]) => keys.length === 0);
  check("each of the commands has a key under Hotkeys as it comes", listed.length === 10 && without.length === 0, listed);
  await focusTerminal();
  await give(`${ID}:toggle`, { modifiers: ["Mod", "Shift"], key: "K" });
  const MOD = [MAC ? "Meta" : "Ctrl", "Shift"];
  const hid = await took("K", MOD), showed = await took("K", MOD);
  check("a key given to the command there hides the terminal from within, and shows it from the note", hid.hid && showed.showed, { hid, showed });
  const korean = await took("ㅏ", MOD, "KeyK"), back = await took("ㅏ", MOD, "KeyK");
  check("also while one writes Korean", korean.hid && back.showed, { korean, back });
  await give(`${ID}:toggle`, { modifiers: ["Alt"], key: "J" }, { modifiers: [], key: "F8" });
  const old = await took("K", MOD), first = await took("F12", ["Alt"]), other = await took("j", ["Alt"]), second = await took("F8");
  check("another one works at once, two as well, and those before no more, that of the plugin neither", [old, first].every((s) => s.after.shown && s.after.inTerminal) && other.hid && second.showed, { old, first, other, second });
  await reset(`${ID}:toggle`);
  const own = await took("F12", ["Alt"]), again = await took("F12", ["Alt"]);
  check("set back, it has its own again", own.hid && again.showed, { own, again });
  // For Obsidian, a key of the shell: it stays one
  await give("command-palette:open", { modifiers: ["Ctrl"], key: "R" });
  await press(page, "r", ["Ctrl"]);
  const shell = await state();
  await press(page, "c", ["Ctrl"]);
  check("a key given to another command stays with the shell", !shell.prompt && shell.inTerminal, shell);
  // One that was taken away
  await give(`${ID}:find`);
  await give(`${ID}:new`);
  await press(page, ...FIND);
  await press(page, ...NEW);
  const gone = await finding(), one = await state();
  check("a key that one took from a command does nothing in the terminal", !gone.open && one.names.length === 1 && one.inTerminal, { gone, one });
  await give(`${ID}:new`, { modifiers: ["Alt"], key: "N" });
  await give(`${ID}:find`, { modifiers: ["Alt"], key: "G" });
  await press(page, "n", ["Alt"]);
  await shows(PROMPT);
  const two = await state();
  await press(page, "g", ["Alt"]);
  const field = await finding();
  await press(page, "Escape");
  check("the other commands of the plugin have theirs in the terminal, too", two.names.length === 2 && two.inTerminal && field.inField, { two, field });
  await intoNote();
  await press(page, "g", ["Alt"]);
  const noted = await finding();
  await press(page, "Escape");
  check("and those that one gave them also in the note", noted.inField, noted);
  await press(page, ...CLOSE);
  await reset(`${ID}:new`, `${ID}:find`, "command-palette:open");

  // The same keys of others: in the terminal they are its own, and in the note those of the others
  await page.eval(`(() => { window.__others = []; for (const [id, key] of [["find", "F"], ["new", "T"], ["close", "W"], ["higher", "ArrowUp"], ["maximize", "'"]]) app.commands.addCommand({ id: "other:" + id, name: id, hotkeys: [{ modifiers: ["Ctrl", "Shift"], key }], callback: () => { window.__others.push(id); } }); return true; })()`);
  const others = () => page.eval(`window.__others.splice(0)`);
  // On Windows and Linux three of them are Obsidian's: one closes the window
  await page.eval(`(() => { for (const id of ["workspace:close-window", "workspace:undo-close-pane", "global-search:open"]) app.hotkeyManager.setHotkeys(id, []); return true; })()`);
  await intoNote();
  const before = await state();
  for (const key of [FIND, NEW, CLOSE, UP, MAXIMIZE]) await press(page, ...key);
  const theirs = await others(), after = await state();
  check("in the note, a key that another plugin has as well is that of the other", theirs.join() === "find,new,close,higher,maximize" && after.names.join() === before.names.join() && after.part === before.part && after.inNote, { theirs, before, after });
  await focusTerminal();
  await press(page, ...FIND);
  const mine = await finding();
  await press(page, "Escape");
  await press(page, ...UP);
  await press(page, ...DOWN);
  await press(page, ...NEW);
  await shows(PROMPT);
  const more = await state();
  await press(page, ...CLOSE);
  const less = await state(), none = await others();
  check("in the terminal it is that of the terminal", mine.inField && more.names.length === 2 && less.names.length === 1 && none.length === 0, { mine, more, less, none });
  await page.eval(`(() => { for (const id of ["find", "new", "close", "higher", "maximize"]) { app.commands.removeCommand("other:" + id); } return true; })()`);
  await reset("workspace:close-window", "workspace:undo-close-pane", "global-search:open");
  // From the list of commands, in the note
  await intoNote();
  const run = async (id) => { await page.eval(`(() => { app.commands.executeCommandById("${ID}:${id}"); return true; })()`); await sleep(400); return state(); };
  const added = await run("new"), previous = await run("previous"), next = await run("next"), closed = await run("close");
  check("every command can be run from the note, too", added.names.length === 2 && previous.names[0].endsWith("*") && next.names[1].endsWith("*") && closed.names.length === 1, { added, previous, next, closed });

  // Commands that the plugin had until 0.9, whose keys and settings may still be in the files of the vault
  const past = await page.eval(`(async () => {
    app.hotkeyManager.setHotkeys("${ID}:run-text", [{ modifiers: ["Alt"], key: "R" }]);
    const plugin = app.plugins.plugins["${ID}"];
    await plugin.saveData({ fontSize: 15, runCommands: "md: echo {file}", runKeys: "F7" });
    await app.plugins.disablePlugin("${ID}");
    await app.plugins.enablePlugin("${ID}");
    await new Promise((r) => setTimeout(r, 300));
    const commands = Object.values(app.commands.commands).filter(({ id }) => id.startsWith("${ID}:")).map(({ id, name }) => id.split(":")[1] + "|" + name);
    app.setting.open(); app.setting.openTabById("${ID}");
    await new Promise((r) => setTimeout(r, 500));
    const names = [...document.querySelectorAll(".modal.mod-settings .vertical-tab-content .setting-item-name")].map((el) => el.textContent), text = document.querySelector(".modal.mod-settings .vertical-tab-content").textContent;
    return { commands, names, text, size: app.plugins.plugins["${ID}"].settings.fontSize };
  })()`);
  await page.screenshot(join(work, "settings.png"));
  await page.eval(`(() => { app.setting.close(); return true; })()`);
  check("the plugin starts with what is left of the commands that ran a file or a line, and shows nothing of them", past.size === 15 && past.commands.length === 10 && !past.commands.some((one) => /run/i.test(one)) && past.names.includes("Font size") && past.names.length > 5 && !/runs? a file|Run the/.test(past.text), past);
  await open("a.md");
  await intoNote();
  const quiet = await state(), written = await page.eval(`app.workspace.getMostRecentLeaf().view.editor.getValue()`);
  for (const key of [["F10", ["Shift"]], ["F9", ["Shift"]], ["r", ["Alt"]], ...MAC ? [["r", ["Ctrl"]]] : []]) await press(page, ...key);
  const still = await state();
  check("their keys do nothing in the note", !quiet.shown && still.panes === quiet.panes && !still.shown && still.inNote && await page.eval(`app.workspace.getMostRecentLeaf().view.editor.getValue()`) === written && await lastNotice() === null, { quiet, still });
  await page.eval(`(async () => { app.hotkeyManager.removeHotkeys("${ID}:run-text"); await app.hotkeyManager.save(); await app.plugins.plugins["${ID}"].changeSettings({ fontSize: 14 }); return true; })()`);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  if (!WINDOWS) {
    await enter("clear; cat -v");
    await sleep(300);
    await press(page, "F9", ["Shift"]);
    await press(page, "F10", ["Shift"]);
    await press(page, "Enter");
    const heard = await shows(/\^\[\[21;2~/);
    await press(page, "c", ["Ctrl"]);
    await enter(CLEAR);
    await enter("echo fi'nd me'");
    await shows(/\nfind me/);
    await press(page, "r", ["Ctrl"]);
    await typed("fi'nd");
    const search = await shows(/i-search.*echo fi'nd me'/);
    await press(page, "c", ["Ctrl"]);
    check("in the terminal they are those of the shell and its programs: Ctrl+R looks for a line of before", !heard.missing && /\^\[\[20;2~/.test(heard.text) && !search.missing, { heard, search });
  }

  // A version of Obsidian that keeps them in another way
  await page.eval(`(() => { app.hotkeyManager.getHotkeys = app.hotkeyManager.getDefaultHotkeys = undefined; return true; })()`);
  await focusTerminal();
  await press(page, ...FIND);
  const unknown = await finding();
  await press(page, "Escape");
  await page.eval(`(() => { delete app.hotkeyManager.getHotkeys; delete app.hotkeyManager.getDefaultHotkeys; return true; })()`);
  check("where Obsidian does not tell them, they are as they come", unknown.inField, unknown);

  // The keys that the settings had until 0.8
  const moved = await page.eval(`(async () => {
    const plugin = app.plugins.plugins["${ID}"];
    app.hotkeyManager.setHotkeys("${ID}:lower", [{ modifiers: ["Alt"], key: "L" }]);
    await plugin.saveData({ fontSize: 15, toggleKeys: "Ctrl+Shift+Up, F7", closeKeys: "", lowerKeys: "F6" });
    await app.plugins.disablePlugin("${ID}");
    await app.plugins.enablePlugin("${ID}");
    await new Promise((r) => setTimeout(r, 300));
    const keys = Object.fromEntries(["toggle", "close", "lower", "new"].map((id) => [id, app.hotkeyManager.getHotkeys("${ID}:" + id) ?? null]));
    const out = { keys, left: await app.plugins.plugins["${ID}"].loadData(), file: JSON.parse(await app.vault.adapter.read(".obsidian/hotkeys.json"))["${ID}:toggle"], size: app.plugins.plugins["${ID}"].settings.fontSize };
    for (const id of ["toggle", "close", "lower"]) app.hotkeyManager.removeHotkeys("${ID}:" + id);
    await app.hotkeyManager.save();
    await app.plugins.plugins["${ID}"].changeSettings({ fontSize: 14 });
    return out;
  })()`);
  check("keys that one had changed in the settings are under Hotkeys now, but where there are some", JSON.stringify(moved) === JSON.stringify({
    keys: { toggle: [{ modifiers: ["Ctrl", "Shift"], key: "ArrowUp" }, { modifiers: [], key: "F7" }], close: [], lower: [{ modifiers: ["Alt"], key: "L" }], new: null },
    left: { fontSize: 15 }, file: [{ modifiers: ["Ctrl", "Shift"], key: "ArrowUp" }, { modifiers: [], key: "F7" }], size: 15,
  }), moved);
  await open("a.md");
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
};

// The row above the note, which Obsidian makes lower where there is less room: it is as without a terminal
const header = async () => {
  await open("tall.md");
  if (!(await state()).shown) { await press(page, "F12", ["Alt"]); await shows(PROMPT); }
  // Where the note begins with a terminal of each height, and with none
  const tops = () => page.eval(`(async () => {
    const pane = ${PANE}, { view } = pane.leaf, given = pane.height, top = () => view.contentEl.getBoundingClientRect().top, seen = [];
    const drawn = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await drawn(); await drawn();
    for (const height of [15, 34.7, 60, 90]) { pane.setHeight(height); await drawn(); seen.push(top()); }
    pane.setHeight(given); pane.show(false); await drawn();
    const without = top();
    pane.show(true); await drawn();
    return { seen, without, row: view.headerEl.getBoundingClientRect().height };
  })()`);
  const same = ({ seen, without }) => seen.every((top) => top === without);
  const first = await tops();
  check("the note begins where it does without a terminal, whatever height that has", same(first) && first.row > 30, first);
  await page.eval(`(async () => { const style = document.head.createEl("style", { attr: { id: "higher-row" } }); style.textContent = "body { --header-height: 64px; }"; app.workspace.trigger("css-change"); return true; })()`);
  const themed = await tops();
  await page.eval(`(() => { document.getElementById("higher-row").remove(); app.workspace.trigger("css-change"); return true; })()`);
  const back = await tops();
  check("also with a theme that has another row there, and without it again", same(themed) && themed.row > first.row + 15 && same(back) && back.without === first.without, { themed, back });
  const size = await page.eval("({ width: innerWidth, height: innerHeight })");
  await page.eval(`(() => { document.body.style.setProperty("--font-text-size", "26px"); return true; })()`);
  await page.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: Math.round(size.height * 0.6), deviceScaleFactor: 0, mobile: false });
  await sleep(300);
  const low = await tops();
  await page.eval(`(() => { document.body.style.removeProperty("--font-text-size"); return true; })()`);
  // At its end a note loses its place when it is given more room for a moment
  const ends = () => page.eval(`(() => { const el = ${PANE}.leaf.view.containerEl.querySelector(".cm-scroller"); return { top: el.scrollTop, most: el.scrollHeight - el.clientHeight }; })()`);
  await page.eval(`(async () => { const el = ${PANE}.leaf.view.containerEl.querySelector(".cm-scroller"); for (let i = 0; i < 10; i++) { el.scrollTop = 1e9; await new Promise((r) => setTimeout(r, 50)); } return true; })()`);
  const end = await ends();
  await page.eval(`(async () => { app.workspace.trigger("css-change"); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  const still = await ends();
  await page.send("Emulation.clearDeviceMetricsOverride");
  await sleep(300);
  check("in a lower window and with larger letters, and a note at its end stays there", same(low) && low.without < first.without && end.top > 100 && still.top === end.top, { low, end, still });
  // Set to show none, and a terminal that opens meanwhile
  const shown = (on) => page.eval(`(async () => { app.vault.setConfig("showViewHeader", ${on}); document.body.classList.toggle("show-view-header", ${on}); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await shown(false);
  await open("b.md", true);
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  const none = await tops();
  await shown(true);
  const again = await tops();
  check("where Obsidian is set to show no such row there is none, and it comes back as it was", same(none) && none.row === 0 && same(again) && again.without === first.without, { none, again });
  // Another kind of view, a tab that is closed and opened again, and no terminal any more
  await page.eval(`(async () => { await app.workspace.getMostRecentLeaf().setViewState({ type: "graph", active: true }); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const graph = await tops();
  await open("a.md");
  const other = await tops();
  await page.eval(`(async () => { app.commands.executeCommandById("workspace:close"); await new Promise((r) => setTimeout(r, 500)); app.commands.executeCommandById("workspace:undo-close-pane"); await new Promise((r) => setTimeout(r, 800)); return true; })()`);
  const reopened = await tops();
  check("in another kind of view, and in a tab that was opened again", [graph, other, reopened].every((one) => same(one) && one.without === first.without), { graph, other, reopened });
  await focusTerminal();
  await press(page, ...CLOSE);
  const left = await page.eval(`(() => { const { view } = app.workspace.getMostRecentLeaf(); return { top: view.contentEl.getBoundingClientRect().top, style: view.headerEl.getAttribute("style") ?? "", copies: document.querySelectorAll(".inside-tab-terminal-alone").length, flex: getComputedStyle(view.headerEl).flex }; })()`);
  check("and nothing of it is left when the terminal is closed", left.top === first.without && left.style === "" && left.copies === 0 && left.flex === "0 1 auto", { left, first });
  await alone();
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
};

// The key that goes from the terminal to the note and back
const crossing = async () => {
  const CROSS = ["Escape", ["Meta"]];
  const note = () => page.eval(`(() => { const { view } = app.workspace.getMostRecentLeaf(), { editor } = view; return { cursor: editor?.getCursor(), top: Math.round(view.containerEl.querySelector(".cm-scroller")?.scrollTop ?? -1) }; })()`);
  await open("tall.md");
  await page.eval(`(async () => { const { editor } = app.workspace.getMostRecentLeaf().view; editor.setCursor(150, 3); editor.scrollIntoView({ from: { line: 150, ch: 0 }, to: { line: 150, ch: 0 } }, true); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await focusTerminal();
  const before = await note(), had = await state();
  await press(page, ...CROSS);
  const there = await state(), after = await note();
  check("Cmd or Win+Esc goes from the terminal to the note, where that was, and the terminal stays", had.inTerminal && there.inNote && there.shown && Math.abs(there.part - had.part) < 0.001 && JSON.stringify(before) === JSON.stringify(after) && after.top > 0, { had, there, before, after });
  await press(page, ...CROSS);
  const back = await state();
  check("and back", back.inTerminal && JSON.stringify(await note()) === JSON.stringify(before), back);
  await press(page, ...MAXIMIZE);
  const most = await state();
  await press(page, ...CROSS);
  const seen = await state();
  check("from all of the tab, which gets its height back", most.part > 0.95 && seen.inNote && Math.abs(seen.part - had.part) < 0.01, { most, seen });
  await press(page, ...CROSS);
  if (!WINDOWS) {
    await enter("clear; cat -v");
    await sleep(300);
    await press(page, ...CROSS);
    await press(page, ...CROSS);
    await press(page, "Enter");
    const cat = await screen();
    await press(page, "c", ["Ctrl"]);
    check("the shell hears nothing of it", !cat.text.replace("cat -v", "").includes("^["), cat);
    await enter("printf '\\033[?1049h'; read -r x; printf '\\033[?1049l'");
    await sleep(400);
    await press(page, ...CROSS);
    const vim = await state();
    await press(page, ...CROSS);
    const again = await state();
    await press(page, "Enter");
    check("also while a program has the whole screen", vim.inNote && again.inTerminal, { vim, again });
  }
  // A letter of Korean that is not finished
  await enter(CLEAR);
  await sleep(300);
  await page.send("Input.insertText", { text: "echo " });
  await page.send("Input.imeSetComposition", { text: "한", selectionStart: 1, selectionEnd: 1 });
  await sleep(100);
  await press(page, ...CROSS);
  const away = await state(), noted = await page.eval(`app.workspace.getMostRecentLeaf().view.editor.getLine(150)`);
  await press(page, ...CROSS);
  await press(page, "Enter");
  const letter = await shows(/\n한$/m);
  check("a letter that is not finished is there once, and in the terminal", away.inNote && noted === "line 150" && !letter.missing && !letter.text.includes("한한"), { away, noted, letter });
  // Of two terminals, the one that was seen
  await press(page, ...NEW);
  await shows(PROMPT);
  await press(page, ...PREVIOUS);
  await press(page, ...CROSS);
  await press(page, ...CROSS);
  const two = await state();
  check("of two terminals it goes to the one that is seen", two.names[0].endsWith("*") && two.inTerminal, two);
  await press(page, ...NEXT);
  await press(page, ...CLOSE);
  // Other views
  const places = {};
  const view = async (name, make) => {
    await page.eval(`(async () => { const leaf = app.workspace.getMostRecentLeaf(); ${make}; await new Promise((r) => setTimeout(r, 600)); return true; })()`);
    await focusTerminal();
    await press(page, ...CROSS);
    const out = await page.eval(`(() => { const { view } = app.workspace.getMostRecentLeaf(); return { inside: view.containerEl.contains(document.activeElement), shown: ${PANE}.shown, outline: getComputedStyle(document.activeElement).outlineStyle, el: document.activeElement.className }; })()`);
    await press(page, ...CROSS);
    places[name] = { ...out, back: (await state()).inTerminal };
  };
  await view("read", `await leaf.view.setState({ ...leaf.view.getState(), mode: "preview" }, {})`);
  await view("graph", `await leaf.setViewState({ type: "graph" })`);
  await view("empty", `await leaf.setViewState({ type: "empty" }); ${PANE}.setHeight(40); ${PANE}.el.addClass("is-sized")`);
  check("it goes to a note that is read, a graph and an empty tab as well, and back", Object.values(places).every((p) => p.inside && p.shown && p.back && p.outline === "none"), places);
  await open("a.md");
  // Hidden, or none
  await focusTerminal();
  await press(page, "F12", ["Alt"]);
  await page.eval(`(() => { window.__left = null; window.addEventListener("keydown", window.__heard = (evt) => { if (evt.key === "Escape") window.__left = !evt.defaultPrevented; }); return true; })()`);
  await press(page, ...CROSS);
  const hidden = await state(), left = await page.eval(`(() => { window.removeEventListener("keydown", window.__heard); return window.__left; })()`);
  check("with the terminal hidden the key is left alone", !hidden.shown && hidden.inNote && left === true, { hidden, left });
  await press(page, "F12", ["Alt"]);
};

// What stays as it is while the terminal gets higher and lower, and what is as it should be after that
const moving = async () => {
  await open("a.md");
  await focusTerminal();
  await enter(WINDOWS ? "cls; 1..400 | % { \"row $_ .\" }" : "clear; seq -f 'row %g .' 1 400");
  await shows(/row 400 \./);
  await sleep(300);
  const seen = () => page.eval(`(() => {
    const { session } = ${PANE}, { terminal, shell } = session, { active } = terminal.buffer, rows = [...terminal.element.querySelectorAll(".xterm-rows > div")];
    const box = ${PANE}.el.querySelector(".inside-tab-terminal-screens").getBoundingClientRect(), whole = rows.filter((row) => { const r = row.getBoundingClientRect(); return r.top >= box.top - 1 && r.bottom <= box.bottom + 1; });
    return { rows: terminal.rows, told: shell.size, y: active.viewportY, base: active.baseY, first: whole[0]?.textContent.trim(), last: whole.at(-1)?.textContent.trim(), at: whole.at(-1)?.getBoundingClientRect().bottom, selected: terminal.getSelection(), drawn: terminal.element.querySelectorAll(".xterm-selection > div").length, moving: ${PANE}.way, over: ${PANE}.el.className };
  })()`);
  const right = (s) => s.told[1] === s.rows && s.moving === null && !/is-(moving|over)/.test(s.over);
  // How often the shell hears of a size, and where the last row is meanwhile
  await page.eval(`(() => { const { shell } = ${PANE}.session, { resize } = shell; window.__told = 0; shell.resize = function (...size) { if (size[1] !== this.size[1]) window.__told++; return resize.apply(this, size); }; return true; })()`);
  const pull = async (parts) => {
    const { line, whole } = await holds(), send = (type, y, buttons) => page.send("Input.dispatchMouseEvent", { type, x: line.x, y, button: "left", buttons, clickCount: 1 }), at = [];
    await send("mousePressed", line.y, 1);
    for (const part of parts) for (let i = 1; i <= 6; i++) {
      await send("mouseMoved", line.y - part * whole * i / 6, 1);
      await sleep(20);
      at.push((await seen()).at);
    }
    await send("mouseReleased", line.y - parts.at(-1) * whole, 0);
    await sleep(300);
    return at;
  };
  const before = await seen();
  const at = await pull([0.3]), higher = await seen(), told = await page.eval(`window.__told`);
  const still = Math.max(...at.slice(2), higher.at) - Math.min(...at.slice(2), higher.at);
  // The console of Windows takes no lines back from above
  if (!WINDOWS) check("while it is dragged higher the last row stands still, and more is seen above", still <= 1 && higher.rows > before.rows && higher.last === before.last && higher.y === higher.base, { still, at, before, higher });
  check("the shell hears of its size once, when that is settled", told === 1 && right(higher), { told, higher });
  await pull([-0.3]);
  const lower = await seen();
  check("and as high as before it shows the same, at the same place", lower.rows === before.rows && lower.last === before.last && lower.first === before.first && Math.abs(lower.at - before.at) <= 1 && right(lower), { before, lower });
  // In the middle of what was shown, with some of it selected
  await page.eval(`(() => { const { terminal } = ${PANE}.session; terminal.scrollToLine(150); terminal.select(0, 152, 40); return true; })()`);
  await sleep(200);
  const middle = await seen();
  await pull([0.2, -0.05, 0.25]);
  const pulled = await seen();
  for (const key of [UP, DOWN, DOWN, UP]) await press(page, ...key);
  await press(page, ...MAXIMIZE);
  const most = await seen();
  await press(page, ...MAXIMIZE);
  const after = await seen();
  check("one who had scrolled up is still there, and what was selected is", [pulled, most, after].every((s) => right(s) && s.last === middle.last && s.selected === middle.selected && s.drawn > 0) && middle.y === 150, { middle, pulled, most, after });
  await pull([-0.25]);
  const { x, y } = await page.eval(`(() => { const r = ${PANE}.session.el.getBoundingClientRect(); return { x: r.x + 80, y: r.y + r.height / 2 }; })()`), start = await seen();
  await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 60 });
  await sleep(400);
  const wheeled = await seen();
  check("and the wheel goes on from there", wheeled.y > start.y && wheeled.y - start.y < 12, { start, wheeled });
  await page.eval(`(() => { const { terminal } = ${PANE}.session; terminal.clearSelection(); terminal.scrollToBottom(); return true; })()`);
  if (!WINDOWS) {
    // A prompt of several rows, drawn again for every size
    await enter("if command -v zsh; then exec zsh -f; else exec bash --norc; fi");
    await sleep(500);
    await enter("PS1=$'one ---\\ntwo ---\\n$ '; clear");
    await sleep(400);
    await pull([0.25, -0.1, 0.2, 0]);
    for (const key of [UP, UP, DOWN, DOWN]) await press(page, ...key);
    const prompt = await screen();
    check("a prompt of several rows is there once", prompt.text.split("one ---").length === 2 && prompt.text.split("two ---").length === 2, prompt);
  }
  // Keys, one after the other before the first is done
  const keyed = await state();
  for (let i = 0; i < 3; i++) await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38, modifiers: 10, autoRepeat: i > 0 });
  const midway = await page.eval(`(async () => { await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return ${PANE}.el.getBoundingClientRect().height / ${PANE}.el.parentElement.getBoundingClientRect().height; })()`);
  await sleep(500);
  const reached = await state();
  check("a key that is held goes on from where it is, and all of its steps count", Math.abs(reached.part - Math.min(0.9, keyed.part + 0.3)) < 0.01 && midway < reached.part - 0.02 && right(await seen()), { keyed, midway, reached });
  for (let i = 0; i < 3; i++) await press(page, ...DOWN);
  // One who wants no movement, as the system has it
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const calm = await page.eval(`(() => { const pane = ${PANE}, height = () => pane.el.getBoundingClientRect().height / pane.el.parentElement.getBoundingClientRect().height, out = []; pane.maximize(true, true); out.push(height()); pane.maximize(false, true); out.push(height()); pane.show(false, true); out.push(height()); pane.show(true, true); out.push(height()); return out; })()`);
  await page.send("Emulation.setEmulatedMedia", { features: [] });
  check("where the system has less motion, all of it is at once", calm[0] > 0.99 && Math.abs(calm[1] - keyed.part) < 0.01 && calm[2] === 0 && Math.abs(calm[3] - keyed.part) < 0.01, { calm, keyed });
  // Hidden and shown again before it is gone
  await page.eval(`(async () => { const pane = ${PANE}; pane.show(false, true); await new Promise((r) => setTimeout(r, 60)); pane.show(true, true); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  const turned = await state();
  check("one that is shown again on its way out is as it was", turned.shown && Math.abs(turned.part - keyed.part) < 0.01 && right(await seen()), turned);
  if (!WINDOWS) await enter("clear");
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
    const give = (...keys) => page.eval(`(() => { app.hotkeyManager.setHotkeys("${ID}:close", ${JSON.stringify(keys)}); return true; })()`);
    await give({ modifiers: ["Ctrl"], key: "W" }, { modifiers: ["Ctrl", "Shift"], key: "W" });
    await press(page, "w", ["Ctrl"]);
    const vim = await state();
    await press(page, ...CLOSE);
    const ended = await state();
    await page.eval(`(() => { app.hotkeyManager.removeHotkeys("${ID}:close"); return true; })()`);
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

  // A tab that is closed, with nothing to wait for
  await settings({ keepMinutes: 0 });
  const pids = await page.eval(`${PANE}.sessions.map((s) => s.shell.process.pid)`);
  await page.eval(`(() => { app.workspace.getMostRecentLeaf().detach(); return true; })()`);
  await sleep(WINDOWS ? 2500 : 1000);
  const left = await state();
  const alive = stillRun(pids);
  await settings({ keepMinutes: 30 });
  check("with no minutes to wait, a tab that is closed ends its shells", left.panes === 1 && left.file === "b.md" && pids.length === 1 && alive.length === 0, { left, pids, alive });
  await focusTerminal();
  await page.eval(`(() => { window.__closed = ${PANE}; window.__closed.hadFocus = true; return true; })()`);
  await press(page, ...CLOSE);
  const last = await state();
  check("Ctrl+Shift+W in the last terminal leaves the note, with the cursor in it", last.panes === 0 && last.file === "b.md" && last.inNote, last);
  check("and nothing that listens to the tab", await page.eval(`window.__closed.hadFocus`), null);
};

// Tabs that are closed and opened again
const reopening = async () => {
  const run = (id) => page.eval(`(async () => { app.commands.executeCommandById("${id}"); await new Promise((r) => setTimeout(r, 600)); return true; })()`);
  const close = () => run("workspace:close"), undo = () => run("workspace:undo-close-pane");
  const kept = () => page.eval(`${PANES}.kept.size`);
  const pids = () => page.eval(`(${PANE}?.sessions ?? []).map((s) => s.shell?.process.pid ?? null)`);
  const terminal = async (word) => { await page.eval(`(async () => { await ${PANES}.add(); return true; })()`); await shows(PROMPT); if (word) { await enter(`echo ${word.slice(0, 1)}'${word.slice(1)}'`); await shows(new RegExp(`(^|\n)${word}`)); } };
  // The shells end in their time
  const ended = async (of) => { for (let i = 0; i < (WINDOWS ? 60 : 15) && stillRun(of).length > 0; i++) await sleep(100); return stillRun(of).length === 0; };

  // Two terminals, a program that goes on in the one that is seen
  await alone();
  await open("b.md", true);
  await terminal("before");
  await terminal("beside");
  await press(page, ...PREVIOUS);
  await page.eval(`(() => { ${PANE}.give(55); return true; })()`);
  await enter(WINDOWS ? "1..600 | % { \"tick $_\"; Start-Sleep -Milliseconds 100 }" : "for i in $(seq 600); do echo tick $i; sleep 0.1; done");
  await shows(/\ntick 3/);
  const was = await state(), had = await pids();
  await close();
  const gone = await state(), waiting = await kept();
  check("a tab that is closed goes, and what runs in its terminals goes on", was.names.join() === "Terminal 1*,Terminal 2" && gone.tabs === was.tabs - 1 && gone.file === "a.md" && gone.panes === 0 && waiting === 1 && had.length === 2 && stillRun(had).length >= 2 && await page.eval(`document.querySelector(".inside-tab-terminal") === null`), { was, gone, waiting, had });
  await open("b.md", true);
  const anew = await state();
  check("the note in a tab that is new has none of them", anew.names.length === 0 && anew.panes === 0 && await kept() === 1, anew);
  await close();
  await undo();
  const other = await state();
  check("nor has another tab that is opened again", other.file === "b.md" && other.names.length === 0 && await kept() === 1, other);
  await sleep(500);
  // By the key of Obsidian
  await press(page, "T", [MAC ? "Meta" : "Ctrl", "Shift"]);
  await sleep(500);
  const back = await state(), text = (await screen()).text, now = await pids();
  await page.screenshot(join(work, "reopened.png"));
  const ticks = [...text.matchAll(/^tick (\d+)$/gm)].map(([, n]) => Number(n));
  check("the tab that is opened again has its terminals as they were, and one is in the note", back.file === "b.md" && back.names.join() === was.names.join() && back.seen === 1 && back.shown && back.inTab && Math.abs(back.part - was.part) < 0.01 && back.inNote && JSON.stringify(now) === JSON.stringify(had) && await kept() === 0, { was, back, had, now });
  check("with all that was shown before and meanwhile", /^before/m.test(text) && ticks.length > 15 && ticks.every((n, i) => n === i + 1), { text: text.slice(-200), ticks: ticks.length });
  await focusTerminal();
  await press(page, "c", ["Ctrl"]);
  await enter("echo af'ter'");
  const works = await shows(/\nafter/), drawn = await page.eval(`${PANE}.session.terminal.element.querySelector(".xterm-rows").textContent.includes("after")`);
  check("and they work as before", !works.missing && drawn, { works, drawn });
  await press(page, ...NEXT);
  check("so does the one beside it", /^beside/m.test((await screen()).text), await screen());

  // In a window that got another size meanwhile
  const wide = await screen();
  await close();
  await page.eval(`(async () => { app.workspace.leftSplit[app.workspace.leftSplit.collapsed ? "expand" : "collapse"](); await new Promise((r) => setTimeout(r, 500)); return true; })()`);
  await undo();
  await focusTerminal();
  await enter(WINDOWS ? "cls; $Host.UI.RawUI.WindowSize.Width" : "clear; stty size");
  await sleep(800);
  const narrow = await screen();
  check("it takes the size that the tab has now, and the shell knows", narrow.columns !== wide.columns && new RegExp(`\\b${narrow.columns}\\s*(\n|$)`).test(narrow.text), { wide: wide.columns, narrow });

  // The same note in two tabs, and one that is hidden
  await alone();
  await terminal("first");
  await open("a.md", true);
  await terminal("second");
  await press(page, "F12", ["Alt"]);
  await open("b.md", true);
  await page.eval(`(() => { app.workspace.iterateRootLeaves((l) => { if (l.view.file?.path === "a.md") setTimeout(() => l.detach()); }); return true; })()`);
  await sleep(500);
  const both = await kept();
  await undo();
  const two = await state(), hidden = (await screen())?.text;
  await undo();
  const one = await state(), seen = (await screen())?.text;
  check("of two tabs with the same note each gets its own back, hidden as it was", both === 2 && two.file === "a.md" && !two.shown && two.inNote && /^second/m.test(hidden) && one.file === "a.md" && one.shown && /^first/m.test(seen) && await kept() === 0, { both, two, hidden, one, seen });

  // Closed while its terminal still opens
  await alone();
  await open("b.md", true);
  const opening = await page.eval(`(async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms)), errors = [], failed = (evt) => errors.push(String(evt.reason ?? evt.message));
    addEventListener("unhandledrejection", failed);
    addEventListener("error", failed);
    document.fonts.load = async () => { await wait(1000); return []; };
    const added = ${PANES}.add();
    await wait(300);
    const before = ${PANE}?.session && !${PANE}.session.terminal;
    app.workspace.getMostRecentLeaf().detach();
    await added;
    delete document.fonts.load;
    await wait(300);
    const { size } = ${PANES}.kept, started = ${PANES}.sessions().some((s) => s.shell);
    removeEventListener("unhandledrejection", failed);
    removeEventListener("error", failed);
    return { before, size, started, errors };
  })()`);
  await undo();
  await shows(PROMPT);
  await focusTerminal();
  await enter("echo la'te'");
  const came = await shows(/\nlate/);
  check("one that is closed while its terminal still opens gets it when it is opened again", opening.before && opening.size === 1 && !opening.started && opening.errors.length === 0 && !came.missing && await kept() === 0, { opening, came });

  // Shells that end meanwhile
  await alone();
  let ending = 0;
  for (const code of [0, 7]) {
    await open("b.md", true);
    await terminal();
    await enter(WINDOWS ? `Start-Sleep 2; exit ${code}` : `sleep 1.5; exit ${code}`);
    await close();
    ending += await page.eval(`[...${PANES}.kept.values()].at(-1)?.pane.session.shell ? 1 : 0`);
  }
  await sleep(WINDOWS ? 4000 : 2000);
  const failed = await kept();
  await undo();
  const said = await screen();
  await focusTerminal();
  await press(page, "Enter");
  await enter("echo ag'ain'");
  const again = await shows(/\nagain/);
  await undo();
  const none = await state();
  check("a shell that ends meanwhile is gone, and one that ends badly says so when it is back", ending === 2 && failed === 1 && /ended with code 7/.test(said?.text) && !again.missing && none.file === "b.md" && none.names.length === 0, { ending, failed, said, again, none });

  // The time that they wait
  await alone();
  await open("b.md", true);
  await terminal();
  const short = await pids();
  // Windows takes its time to tell which processes run
  const seconds = WINDOWS ? 15 : 3;
  await settings({ keepMinutes: seconds / 60 });
  await close();
  const early = [await kept(), stillRun(short).length > 0];
  await sleep(seconds * 1000);
  const late = await kept(), over = await ended(short);
  await undo();
  const empty = await state();
  check("when their time is over they end, and the tab comes back without", early[0] === 1 && early[1] && late === 0 && over && empty.file === "b.md" && empty.names.length === 0, { early, late, over, empty });
  for (const keepMinutes of ["soon", -1, null]) {
    await terminal();
    await settings({ keepMinutes });
    const odd = await pids();
    await close();
    check(`${JSON.stringify(keepMinutes)} is no time to wait`, await kept() === 0 && await ended(odd), odd);
    await undo();
  }
  await settings({ keepMinutes: 30 });

  // What Obsidian does not open again: a tab without a file, and more than it remembers
  await alone();
  await page.eval(`(async () => { app.workspace.setActiveLeaf(app.workspace.getLeaf("tab"), { focus: true }); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await terminal();
  const lone = await pids();
  await close();
  check("those of a tab without a file end with it, as Obsidian does not open it again", await kept() === 0 && await ended(lone), lone);
  const many = [];
  for (let i = 0; i < 12; i++) {
    await open("b.md", true);
    await page.eval(`(async () => { await ${PANES}.add(); return true; })()`);
    many.push(...await pids());
  }
  await run("workspace:close-others");
  await close();
  const most = await kept(), first = many.slice(0, 2);
  check("nor do they wait when Obsidian has forgotten their tab", most === 10 && await ended(first) && stillRun(many.slice(2)).length >= 10, { most, first });
  await page.eval(`(() => { ${PANES}.closeAll(); return true; })()`);
  check("and all of them end with the plugin", await kept() === 0 && await ended(many), many);

  // A file that is renamed, and one that is deleted
  await alone();
  for (const [what, change] of [["renamed", `app.vault.rename(file, "gone-b.md")`], ["deleted", `app.vault.delete(file)`]]) {
    write("gone.md", "to be gone\n");
    await sleep(1000);
    await open("gone.md", true);
    await terminal(what);
    await close();
    await page.eval(`(async () => { const file = app.vault.getAbstractFileByPath("gone.md"); await ${change}; await new Promise((r) => setTimeout(r, 500)); return true; })()`);
    await undo();
    const there = await state(), shown = (await screen())?.text;
    log(what, JSON.stringify(there));
    check(`a tab whose file was ${what} meanwhile has its terminal, whatever it shows`, there.inTab && there.shown && new RegExp(`^${what}`, "m").test(shown), { there, shown });
  }

  // The last tab: Obsidian leaves an empty one, and opens the closed one in its place
  await alone();
  await terminal("older");
  await close();
  const blank = await state();
  await terminal("newer");
  await undo();
  const joined = await state(), texts = await page.eval(`${PANE}.sessions.map((s) => { const b = s.terminal.buffer.active; let t = ""; for (let y = 0; y < b.length; y++) t += b.getLine(y).translateToString(true) + "\\n"; return t; })`);
  log("the last tab:", JSON.stringify({ blank, joined }));
  check("no terminal is lost when the tab that is opened again takes the place of an empty one with a terminal", joined.file === "a.md" && [/^older/m, /^newer/m].every((word) => texts.some((text) => word.test(text))) || joined.names.length === 1 && /^older/m.test(texts[0]) && joined.tabs === 2, { blank, joined, texts });

  // A pinned one, in a split, and one without a terminal
  await alone();
  await page.eval(`(async () => { const leaf = app.workspace.createLeafBySplit(app.workspace.getMostRecentLeaf(), "vertical"); await leaf.openFile(app.vault.getAbstractFileByPath("b.md")); app.workspace.setActiveLeaf(leaf, { focus: true }); leaf.setPinned(true); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await terminal("split");
  await close();
  const pinned = [await kept(), (await state()).file];
  await close();
  const split = await kept();
  await undo();
  const beside = await state();
  check("a pinned tab in a split comes back with its own as well", pinned[0] === 0 && pinned[1] === "b.md" && split === 1 && beside.file === "b.md" && beside.inTab && /^split/m.test((await screen()).text), { pinned, split, beside });
  await alone();
  await open("b.md", true);
  await close();
  const bare = await kept();
  await undo();
  check("a tab that had none has none", bare === 0 && (await state()).names.length === 0 && (await state()).file === "b.md", bare);

  // A window of its own, with a program that writes without end
  await alone();
  const pour = WINDOWS ? "$i=0; while (1) { $i++; \"pour $i\" }\r" : "i=0; while :; do i=$((i+1)); echo pour $i; done\r";
  const own = (whole) => page.eval(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), leaf = app.workspace.openPopoutLeaf(), panes = ${PANES}, file = app.vault.getAbstractFileByPath("b.md");
    // Out of the way as well
    if (${process.platform !== "linux"}) for (const win of require("electron").remote.BrowserWindow.getAllWindows()) { win.setOpacity(0); win.setIgnoreMouseEvents(true); }
    await leaf.openFile(file);
    const win = leaf.view.containerEl.win;
    if (!${whole}) { const other = new leaf.constructor(app); leaf.parent.insertChild(1, other); await other.openFile(file); }
    app.workspace.setActiveLeaf(leaf, { focus: true });
    await panes.show(leaf);
    const { session } = panes.panes.get(leaf);
    await sleep(1000);
    session.typed(${JSON.stringify(pour)});
    await sleep(1500);
    if (${whole}) win.close(); else leaf.detach();
    await sleep(1500);
    const kept = panes.kept.size, pid = session.shell?.process.pid;
    app.commands.executeCommandById("workspace:undo-close-pane");
    await sleep(1500);
    const pane = panes.of(session), rows = () => pane.el.querySelector(".xterm-rows").textContent, before = rows();
    await sleep(700);
    const moving = rows() !== before, there = pane.leaf.view.containerEl.contains(pane.el) || pane.leaf.containerEl.contains(pane.el);
    session.typed("\\x03");
    await sleep(500);
    session.typed("echo st''ill\\r");
    await sleep(1000);
    const out = { kept, there, same: session.shell?.process.pid === pid, window: pane.el.doc === document ? "main" : "own", moving, still: /still/.test(rows()), rows: rows().slice(-200), fits: session.terminal.cols * session.terminal._core._renderService.dimensions.css.cell.width <= pane.el.clientWidth };
    if (!${whole}) win.close();
    pane.leaf.detach();
    await sleep(500);
    return out;
  })()`);
  // Obsidian opens the tab of a window that is gone in the main one
  for (const [whole, window] of [[true, "main"], [false, "own"]]) {
    await alone();
    const out = await own(whole);
    check(`a tab in a window of its own ${whole ? "that was closed as well " : ""}comes back with its terminal, and that draws`, out.kept === 1 && out.there && out.same && out.window === window && out.moving && out.still && out.fits, out);
  }
  await alone();
  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
};

const files = async () => {
  await open("a.md");
  if (!(await state()).shown) { await press(page, "F12", ["Alt"]); await shows(PROMPT); }
  await focusTerminal();
  await enter("exit 0");
  for (let i = 0; i < 50 && (await state()).panes; i++) await sleep(100);
  const ended = await state();
  check("a shell that ends takes its terminal along", ended.panes === 0 && ended.inNote, ended);

  await press(page, "F12", ["Alt"]);
  await shows(PROMPT);
  await enter(`${CLEAR}; echo 'b.md:1:9 한글 a.md:3 a.md:1:99 a.md:99:9'`);
  await sleep(800);
  const cursor = () => page.eval(`(() => { const v = app.workspace.getMostRecentLeaf().view, c = v.editor.getCursor(); return { file: v.file.path, line: c.line, ch: c.ch }; })()`);
  await clickText("b.md:1:9");
  const there = await cursor(), after = await state();
  await clickText("a.md:3");
  const here = await cursor();
  check("a click on a place opens the file above the terminal there, also after Korean", there.file === "b.md" && there.line === 0 && there.ch === 8 && after.inNote && after.shown && here.file === "a.md" && here.line === 2, { there, after, here });
  await clickText("a.md:1:99");
  const beyondLine = await cursor();
  await clickText("a.md:99:9");
  const beyondEnd = await cursor();
  check("a place that the file no longer has is the nearest one", beyondLine.line === 0 && beyondLine.ch === 7 && beyondEnd.line === 3 && beyondEnd.ch === 0, { beyondLine, beyondEnd });

  await focusTerminal();
  await enter("exit 7");
  const failed = await shows(/ended with code 7/);
  check("a shell that ends badly stays, and says so", !failed.missing, failed);
  await press(page, "Enter");
  await enter("echo ba'ck'");
  const restarted = await shows(/\nback/);
  check("Enter starts it again", !restarted.missing, restarted);
};

// Signs that a shell may take for its own in the name of a folder
const names = async () => {
  await settings({ folder: "file" });
  for (const folder of ["[2024] notes", "a[b", "it’s"]) {
    const file = `${folder}/b.md`;
    write(file, "x\n");
    for (let i = 0; i < 100 && !await page.eval(`!!app.vault.getAbstractFileByPath(${JSON.stringify(file)})`); i++) await sleep(100);
    await open(file, true);
    await press(page, "F12", ["Alt"]);
    await shows(PROMPT);
    await enter(`node -e "console.log('in', process.cwd())"`);
    const wanted = `in ${realpathSync(join(t.vault, folder))}`;
    let got;
    for (let i = 0; i < 100 && !got?.text.replace(/\n/g, "").includes(wanted); i++) { await sleep(100); got = await screen(); }
    check(`a terminal starts in the folder of the file: ${folder}`, got.text.replace(/\n/g, "").includes(wanted), { wanted, got });
    await page.eval(`(async () => { const { panes } = app.plugins.plugins["${ID}"]; for (const session of ${PANE}.sessions.slice()) panes.done(session); app.workspace.getMostRecentLeaf().detach(); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  }
  await settings({ folder: "vault" });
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

const drops = async () => {
  const names = ["it's $(x) 한글.txt", "plain.txt", "a’; echo BAD; ‘b.txt", ...WINDOWS ? [] : ['a"b`c\\d;&.txt']];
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
  const seen = () => page.eval(`(() => { const b = ${PANE}.session.terminal.buffer.active, out = []; for (let y = 0; y < b.length; y++) { const line = b.getLine(y); if (/^\\S+\\|$/.test(line.translateToString(true).trimEnd())) for (let x = 0; x < 6; x++) if (line.getCell(x)?.getChars() === "|") out.push(x); } return out; })()`);
  let is = await seen();
  // Node.js may take a while to start
  for (let i = 0; i < 50 && is.length < Object.keys(samples).length; i++) { await sleep(200); is = await seen(); }
  await page.screenshot(join(work, "widths.png"));
  check("a character has as many cells as the programs that draw around it give it", JSON.stringify(is) === JSON.stringify(Object.values(samples)), is);
};

const look = async () => {
  const rows = await page.eval(`(async () => { app.setting.open(); app.setting.openTabById("${ID}"); await new Promise((r) => setTimeout(r, 500)); const box = document.querySelector(".modal.mod-settings .vertical-tab-content"); const out = [...box.querySelectorAll(".setting-item:not(.setting-item-heading)")].map((r) => [r.querySelector(".setting-item-name").textContent, r.querySelector("input, select, textarea")?.value]); app.setting.close(); return out; })()`);
  check("the settings show what is set, and have no keys", rows.length === 7 && rows[0][1] === "14" && !rows.some(([name]) => /key/i.test(name)) && rows.every(([, value]) => value !== undefined), rows);
  await focusTerminal();
  await settings({ fontSize: 20 });
  const larger = await screen();
  await settings({ fontSize: 14 });
  check("the font follows the settings at once", larger.font === 20, larger);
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

// What was selected, and is no more, does not come back with another width
const selected = async () => {
  const seen = () => page.eval(`(async () => {
    await new Promise((done) => setTimeout(done, 400));
    const { terminal, el } = ${PANE}.session;
    return { drawn: [...el.querySelectorAll(".xterm-selection > div")].filter((part) => part.offsetWidth > 0 && part.offsetHeight > 0).length, text: terminal.getSelection(), cols: terminal.cols };
  })()`);
  const width = (px) => page.eval(`(() => { ${PANE}.el.style.width = "${px ? `${px}px` : ""}"; return true; })()`);
  const select = async () => {
    const { from, to } = await placeOf("selected-text");
    await mouse("mousePressed", from);
    await mouse("mouseMoved", to);
    await mouse("mouseReleased", to);
    return seen();
  };
  // A key takes the selection away
  const unselect = async () => {
    await typed("x");
    return seen();
  };
  await open("a.md");
  await focusTerminal();
  await enter(`${CLEAR}; echo ${WINDOWS ? "selected-text" : "selected-'text'"}`);
  await shows(/\nselected-text/);
  const first = await select();
  await width(520);
  const kept = await seen();
  check("a selection stays when the terminal gets narrower", first.drawn > 0 && kept.drawn > 0 && kept.cols < first.cols && kept.text === first.text, { first, kept });
  const none = await unselect();
  await width(480);
  const narrow = await seen();
  await width(0);
  const wide = await seen();
  check("one that is gone does not come back in another width", none.drawn === 0 && narrow.cols < none.cols && wide.cols > narrow.cols && narrow.drawn === 0 && wide.drawn === 0, { none, narrow, wide });
  // Behind another tab meanwhile
  await select();
  await unselect();
  await page.eval(`(async () => { window.__behind = app.workspace.getMostRecentLeaf(); app.workspace.setActiveLeaf(app.workspace.getLeaf("tab"), { focus: true }); await new Promise((r) => setTimeout(r, 400)); return true; })()`);
  await page.send("Emulation.setDeviceMetricsOverride", { width: 900, height: await page.eval("innerHeight"), deviceScaleFactor: 0, mobile: false });
  await sleep(300);
  await page.eval(`(async () => { app.workspace.getMostRecentLeaf().detach(); app.workspace.setActiveLeaf(window.__behind, { focus: true }); delete window.__behind; await new Promise((r) => setTimeout(r, 400)); return true; })()`);
  const back = await seen();
  await page.send("Emulation.clearDeviceMetricsOverride");
  check("nor when the width changed behind another tab", back.drawn === 0 && back.text === "", back);
  // What it typed goes again
  await typed("\x7f\x7f");
};

// One has scrolled up and down again, and then the lines get other breaks and their old ones back
const scrolled = async () => {
  await open("a.md");
  await focusTerminal();
  await enter(`${CLEAR}; node -e "for (let i = 0; i < 40; i++) console.log((i % 4 ? 'line ' : 'long '.repeat(12)) + i)"`);
  await shows(/line 39/);
  const width = (px) => page.eval(`(async () => { ${PANE}.el.style.width = "${px ? `${px}px` : ""}"; await new Promise((done) => setTimeout(done, ${WINDOWS ? 1000 : 300})); return true; })()`);
  const at = () => page.eval(`(() => { const { terminal } = ${PANE}.session, core = terminal._core, { baseY, viewportY } = terminal.buffer.active; return { baseY, viewportY, bar: Math.round(core._viewport._scrollableElement.getScrollPosition().scrollTop / core._renderService.dimensions.css.cell.height), cols: terminal.cols }; })()`);
  const where = await page.eval(`(() => { const r = ${PANE}.session.el.getBoundingClientRect(); return { x: r.x + 100, y: r.y + r.height / 2 }; })()`);
  const wheel = async (deltaY) => { await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...where, deltaX: 0, deltaY }); await sleep(300); };
  await width(320);
  await wheel(-300);
  const up = await at();
  await wheel(3000);
  const first = await at();
  await width(0);
  const wide = await at();
  await width(320);
  const again = await at();
  await wheel(-20);
  const turned = await at();
  await width(0);
  check("in another width the scroll bar is where the text is, and the wheel goes on from there", up.viewportY < up.baseY && first.viewportY === first.baseY && [first, wide, again].every(({ viewportY, bar }) => viewportY === bar) && again.viewportY === again.baseY && again.viewportY - turned.viewportY <= 3, { up, first, wide, again, turned });
  await page.eval(`(() => { ${PANE}.session.terminal.scrollToBottom(); return true; })()`);
};

// Turned off in the moment in which a terminal opens
const off = async () => {
  for (const [what, after] of [["add()", 0], ["toggle()", 0], ["add()", 5], ["add()", 60]]) {
    await open("a.md");
    const left = await page.eval(`(async () => {
      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      if (!app.plugins.plugins["${ID}"]) await app.plugins.enablePlugin("${ID}");
      const { panes } = app.plugins.plugins["${ID}"];
      void panes.${what};
      if (${after}) await sleep(${after});
      await app.plugins.disablePlugin("${ID}");
      await sleep(1500);
      return { seen: document.querySelectorAll(".inside-tab-terminal").length, shells: panes.sessions().map((s) => s.shell?.process?.pid ?? null), fonts: [...document.fonts].filter((font) => font.family.startsWith("${ID}")).length };
    })()`);
    check(`turned off ${after} ms after ${what}, the plugin leaves nothing`, left.seen === 0 && left.shells.length === 0 && left.fonts === 0, left);
  }
};

await inObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9365) }, async (opened) => {
  page = opened;
  await shell();
  const parts = { height, moving, maximizing, header, crossing, hotkeys, several, reopening, files, names, find, links, drops, selected, scrolled, widths, look, off };
  for (const name of chosenParts?.split(",") ?? Object.keys(parts)) await parts[name]();
});
