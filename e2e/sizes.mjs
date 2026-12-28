// The look of a terminal inside the desktop app of Obsidian, whatever size it gets: every character stands in its
// cell, there are as many cells as there is room for, the shell knows of them, and the screen is as it was before when
// the size is.
// usage: node e2e/sizes.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port]
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ID, openObsidian, ready, sleep, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port] = process.argv.slice(2);
const t = testVault(work, label);
const { write, check, log, failures } = t;
const MAC = process.platform === "darwin";
const WINDOWS = process.platform === "win32";
write("a.md", "one\n");
write("b.md", "two\n");
// Letters of all kinds, in colors and shapes
write("mixed.txt", [
  "┌──────────────┬──────────┐ ╭─ round ─╮  ███▓▓▒▒░░ ▁▂▃▄▅▆▇█",
  "│ 한글 이름    │ ✅ 됨    │ │ 1234567 │  \x1b[1mbold 굵게\x1b[0m \x1b[3mitalic 기울임\x1b[0m",
  "├──────────────┼──────────┤ │ ⚠️ warn │  \x1b[4munderline 밑줄\x1b[0m \x1b[7minverse 뒤집음\x1b[0m",
  "│ emoji 😀🚀   │ 👨‍👩‍👧 👍🏽 🇰🇷 │ ╰─────────╯  \x1b[31mred\x1b[32mgreen\x1b[34mblue\x1b[0m \x1b[41;97m on red \x1b[0m",
  "└──────────────┴──────────┘ mmmmmmmmmmiiiiiiiiii.,:;'\"`~^ fi fl => != 0O1lI ⠋⠙⠹",
  "가나다라마바사아자차카타파하 ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz",
].join("\n") + "\n");
// A program that has the whole screen, and draws a frame around it whenever its size is another one
write("mixed.mjs", `import { readFileSync } from "node:fs"; process.stdout.write(readFileSync("mixed.txt") + "\\x1b[?25l");
`);
write("frame.mjs", `const draw = () => {
  const { columns: w, rows: h } = process.stdout, line = (l, m, r) => l + m.repeat(Math.max(0, w - 2)) + r;
  const words = " 한글 ✅ " + w + "x" + h + " ";
  let s = "\\x1b[2J\\x1b[H" + line("┌", "─", "┐");
  for (let y = 2; y < h; y++) s += "\\x1b[" + y + ";1H│\\x1b[" + y + ";" + w + "H│";
  s += "\\x1b[" + h + ";1H" + line("└", "─", "┘");
  if (w > 24 && h > 2) s += "\\x1b[2;3H" + words;
  process.stdout.write(s);
};
process.stdout.write("\\x1b[?1049h\\x1b[?25l"); process.stdout.on("resize", draw); process.stdin.setRawMode(true); draw();
process.stdin.on("data", () => { process.stdout.write("\\x1b[?25h\\x1b[?1049l"); process.exit(); });
`);
const app = openObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9366) });
const PANE = `app.plugins.plugins["${ID}"].panes.panes.get(app.workspace.getMostRecentLeaf())`;

let page, shots = 0;
const run = async (line) => { await page.eval(`(() => { ${PANE}.session.typed(${JSON.stringify(`${line}\r`)}); return true; })()`); await sleep(700); };
// The screen with letters of all kinds, below them a prompt, and no cursor
const mixed = async (prompt = "$ ") => {
  await run(WINDOWS ? `function prompt { '${prompt}' }; clear; node mixed.mjs` : `PS1='${prompt}'; clear; node mixed.mjs`);
  if (WINDOWS) await sleep(500);
};
const shot = (name) => page.screenshot(join(work, `${String(++shots).padStart(2, "0")}-${name}.png`));

// What is wrong with the screen, in words; nothing when all is well
const WRONG = `(() => {
  const { session } = ${PANE}, { terminal } = session, wrong = [];
  const { width, height } = terminal._core._renderService.dimensions.css.cell, element = terminal.element, style = getComputedStyle(element);
  const room = { x: element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), y: element.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) };
  const { cols, rows, buffer: { active } } = terminal, box = element.querySelector(".xterm-screen").getBoundingClientRect(), outer = session.el.getBoundingClientRect();
  if (cols * width > room.x + 0.5 && cols > 2) wrong.push("wider than its room: " + cols * width + " in " + room.x);
  if ((cols + 1) * width + 15 < room.x) wrong.push("room for more columns: " + cols * width + " in " + room.x);
  if (rows * height > room.y + 0.5 && rows > 1) wrong.push("higher than its room: " + rows * height + " in " + room.y);
  if ((rows + 1) * height < room.y - 0.5) wrong.push("room for more rows: " + rows * height + " in " + room.y);
  if (box.right > outer.right + 0.5) wrong.push("it goes over the edge");
  const elements = element.querySelectorAll(".xterm-rows > div");
  if (elements.length !== rows) wrong.push(elements.length + " rows are drawn, of " + rows);
  const range = document.createRange();
  for (let y = 0; y < Math.min(rows, elements.length); y++) {
    const line = active.getLine(active.viewportY + y);
    if (!line) continue;
    const top = elements[y].getBoundingClientRect();
    if (Math.abs(top.top - box.top - y * height) > 0.6 || Math.abs(top.height - height) > 0.6) wrong.push("row " + y + " is not at its height");
    // Each run of characters of one look begins at the cell of its first one
    let x = 0;
    for (const span of elements[y].children) {
      const at = span.getBoundingClientRect(), text = span.textContent;
      if (Math.abs(at.left - box.left - x * width) > 0.6) { wrong.push("row " + y + ": " + JSON.stringify(text.slice(0, 12)) + " is at " + (at.left - box.left).toFixed(1) + ", not at " + (x * width).toFixed(1)); break; }
      for (let done = 0; done < text.length && x < cols;) {
        const cell = line.getCell(x);
        done += (cell.getChars() || " ").length;
        x += cell.getWidth() || 1;
      }
    }
  }
  const field = document.querySelector(".inside-tab-terminal-find:not(.is-hidden)")?.getBoundingClientRect(), pane = ${PANE}.el.getBoundingClientRect();
  if (field && (field.right > pane.right + 0.5 || field.left < pane.left - 0.5 || field.bottom > box.top + 0.5)) wrong.push("the field to find words does not fit");
  return { wrong: wrong.slice(0, 4), cols, rows, device: session.shell?.device, room, cell: [width, height] };
})()`;
const sound = async (what, name) => {
  await sleep(500);
  let seen = await page.eval(WRONG);
  // A window that is out of the way may not be drawn until its picture is taken
  for (let i = 0; i < 3 && seen.wrong.length > 0; i++) {
    await picture();
    seen = await page.eval(WRONG);
  }
  // The shell of a Mac and of Linux: what it would read
  const size = seen.device ? execFileSync("stty", [MAC ? "-f" : "-F", seen.device, "size"]).toString().trim() : null;
  check(`${what}: every character in its cell, as many as fit (${seen.cols} x ${seen.rows}), and the shell knows`, seen.wrong.length === 0 && (size === null || size === `${seen.rows} ${seen.cols}`), { ...seen, size });
  if (name) await shot(name);
  return seen;
};
// The picture of the terminal alone, without the scroll bar, which comes and goes
const picture = async () => {
  await sleep(500);
  const clip = await page.eval(`(() => { document.querySelector(".status-bar").style.visibility = "hidden"; const r = ${PANE}.session.el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width - 24, height: r.height, scale: 1 }; })()`);
  const { data } = await page.send("Page.captureScreenshot", { format: "png", clip });
  await page.eval(`(() => { document.querySelector(".status-bar").style.visibility = ""; return true; })()`);
  return data;
};
const same = async (what, before) => {
  // The console of Windows drops what does not fit in a lower one
  if (WINDOWS) await mixed();
  const now = await picture();
  // By how much a dot differs at most, of 255
  const differs = await page.eval(`(async () => {
    const [one, other] = await Promise.all(${JSON.stringify([before, now])}.map(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height).data;
    }));
    return one.length === other.length ? one.reduce((most, value, i) => Math.max(most, Math.abs(value - other[i])), 0) : 255;
  })()`);
  check(`${what} the picture is the same`, differs <= 2, differs);
  if (differs > 2) for (const [name, data] of [["before", before], ["after", now]]) writeFileSync(join(work, `${String(shots).padStart(2, "0")}-${name}.png`), Buffer.from(data, "base64"));
};
// In how many dots from the first row to the last one the line at the left edge of the frame is missing
// (one in each row is no fault on Linux, where Chromium draws letters up to one dot higher than where they are, nor on
// Windows, where the dots of the test are not those of its screen)
const gaps = async () => {
  const data = await picture();
  return page.eval(`(async () => {
    const { session } = ${PANE}, { terminal } = session, { width, height } = terminal._core._renderService.dimensions.css.cell;
    const outer = session.el.getBoundingClientRect(), box = terminal.element.querySelector(".xterm-screen").getBoundingClientRect();
    const image = new Image();
    image.src = "data:image/png;base64,${data}";
    await image.decode();
    const canvas = document.createElement("canvas"), ratio = image.width / (outer.width - 24);
    Object.assign(canvas, { width: image.width, height: image.height });
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    let missing = 0;
    for (let y = Math.ceil((box.y - outer.y + height * 0.6) * ratio); y < (box.y - outer.y + height * (terminal.rows - 0.6)) * ratio; y++) {
      const { data } = context.getImageData(Math.round((box.x - outer.x) * ratio), y, Math.ceil(width * ratio), 1), light = [];
      for (let i = 0; i < data.length; i += 4) light.push((data[i] + data[i + 1] + data[i + 2]) / 3);
      if (Math.max(...light) - Math.min(...light) < 40) missing++;
    }
    return ${!MAC} && missing <= terminal.rows ? 0 : missing;
  })()`);
};
const height = async (percent) => { await page.eval(`(() => { ${PANE}.setHeight(${percent}); return true; })()`); };
const dragTo = async (parts, pause) => {
  const grip = () => page.eval(`(() => { const r = ${PANE}.el.querySelector(".inside-tab-terminal-grip").getBoundingClientRect(), p = ${PANE}.el.parentElement.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 4, top: p.top, whole: p.height }; })()`);
  const from = await grip();
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", clickCount: 1 });
  let y = from.y;
  for (const part of parts) {
    y = from.top + from.whole * (1 - part);
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y, button: "left", buttons: 1 });
    if (pause) await sleep(pause);
  }
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: from.x, y, button: "left", clickCount: 1 });
};
const metrics = (width, tall, ratio) => page.send("Emulation.setDeviceMetricsOverride", { width, height: tall, deviceScaleFactor: ratio, mobile: false });

try {
  page = await app.connect();
  await app.hide(page);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await ready(page);
  await metrics(1100, 800, 2);
  await page.eval(`(async () => { app.workspace.leftSplit.collapse(); await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath("a.md")); await app.plugins.plugins["${ID}"].panes.toggle(); await new Promise((r) => setTimeout(r, 1500)); return true; })()`);
  await mixed();
  await page.eval(`(() => { ${PANE}.session.terminal.options.cursorBlink = false; ${PANE}.session.terminal.blur(); return true; })()`);
  await sound("as it opens", "first");

  // Heights and widths
  await height(35);
  const before = await picture();
  for (const [part, name] of [[10, "lowest"], [12], [17], [50], [73], [90, "highest"]]) {
    await height(part);
    await sound(`${part}% high`, name);
  }
  await dragTo([0.9, 0.1, 0.5, 0.2, 0.8, 0.35], 60);
  await sound("dragged slowly");
  await dragTo(Array.from({ length: 200 }, (_, i) => 0.5 + 0.38 * Math.sin(i / 3)), 0);
  await sound("dragged fast to and fro");
  await height(35);
  await same("back at its height", before);
  for (const wide of [1099, 1000.5, 777, 480, 320]) {
    await metrics(Math.round(wide), 800, 2);
    await sound(`a window ${Math.round(wide)} wide`, wide === 320 ? "narrow" : undefined);
  }
  for (let i = 0; i < 40; i++) await metrics(500 + (i * 137) % 700, 500 + (i * 71) % 400, 2);
  await sound("a window that was resized fast");
  await metrics(1100, 800, 2);
  await mixed();
  await same("back at its width, drawn again,", before);

  // A prompt that is longer than a row, and what was printed before it
  await mixed("somebody@computer:/a/long/way/to/some/folder/of/the/vault$ ");
  for (const wide of [900, 700, 500, 400, 600, 800, 1100]) { await metrics(wide, 800, 2); await sleep(250); }
  await sound("a long prompt after many widths", "prompt");
  await mixed();

  // Beside others, and while it is not seen
  await page.eval(`(async () => { app.workspace.leftSplit.expand(); app.workspace.rightSplit.expand(); await new Promise((r) => setTimeout(r, 600)); return true; })()`);
  await sound("between both side panels", "panels");
  await page.eval(`(async () => { app.workspace.leftSplit.collapse(); app.workspace.rightSplit.collapse(); window.__leaf = app.workspace.getMostRecentLeaf(); const other = app.workspace.createLeafBySplit(window.__leaf, "vertical"); await other.openFile(app.vault.getAbstractFileByPath("b.md")); app.workspace.setActiveLeaf(window.__leaf, { focus: false }); return true; })()`);
  await sound("in half of the window", "split");
  await page.eval(`(async () => { app.workspace.getLeavesOfType("markdown").find((l) => l !== window.__leaf).detach(); app.workspace.setActiveLeaf(window.__leaf); await app.workspace.getLeaf("tab").openFile(app.vault.getAbstractFileByPath("b.md")); return true; })()`);
  await metrics(700, 600, 2);
  await sleep(300);
  await page.eval(`(() => { app.workspace.setActiveLeaf(window.__leaf); return true; })()`);
  await sound("after the window changed while another tab was seen");
  await page.eval(`(async () => { ${PANE}.show(false); return true; })()`);
  await metrics(1100, 800, 2);
  await sleep(300);
  await page.eval(`(async () => { await app.plugins.plugins["${ID}"].panes.toggle(); ${PANE}.session.terminal.blur(); return true; })()`);
  await mixed();
  await same("after it changed while the terminal was hidden", before);

  // Screens and zoom
  for (const ratio of [1, 1.25, 1.5, 1.75, 2, 3]) {
    await metrics(1100, 800, ratio);
    await sound(`${ratio} dots a pixel`, `dots-${ratio}`);
  }
  await metrics(1100, 800, 2);
  await same("back on the first screen", before);
  await page.send("Emulation.clearDeviceMetricsOverride", {});
  for (const factor of [0.8, 0.9, 1.1, 1.25, 1.5, 2]) {
    await page.eval(`(() => { require("electron").webFrame.setZoomFactor(${factor}); return true; })()`);
    await sound(`zoomed to ${factor}`, `zoom-${factor}`);
  }
  await page.eval(`(() => { require("electron").webFrame.setZoomFactor(1); return true; })()`);
  await metrics(1100, 800, 2);

  // Fonts
  const settings = (changed) => page.eval(`(async () => { await app.plugins.plugins["${ID}"].changeSettings(${JSON.stringify(changed)}); return true; })()`);
  for (const size of [5, 9, 11, 13, 17, 24, 30]) {
    await settings({ fontSize: size });
    await sound(`letters of ${size} pixels`, size === 30 || size === 5 ? `letters-${size}` : undefined);
  }
  await settings({ fontSize: 14 });

  // Korean: whose letters are drawn, and how much of their cells stays empty, in percent
  await page.send("DOM.enable", {});
  await page.send("CSS.enable", {});
  const seenNow = async (starts) => {
    const seen = await page.eval(`(() => {
      const { session } = ${PANE}, { width } = session.terminal._core._renderService.dimensions.css.cell, row = [...session.el.querySelectorAll(".xterm-rows > div")].findIndex((el) => el.textContent.startsWith(${JSON.stringify(starts)}));
      const span = session.el.querySelectorAll(".xterm-rows > div")[row].firstElementChild;
      return { row, empty: 100 * parseFloat(getComputedStyle(span).letterSpacing || 0) / (2 * width), family: session.terminal.options.fontFamily.split(",")[0] };
    })()`);
    const { root } = await page.send("DOM.getDocument", { depth: 0 });
    const { nodeIds } = await page.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: `.inside-tab-terminal-screen:not(.is-hidden) .xterm-rows > div:nth-child(${seen.row + 1}) > span:first-child` });
    const { fonts } = await page.send("CSS.getPlatformFontsForNode", { nodeId: nodeIds[0] });
    return { ...seen, fonts: fonts.map(({ familyName, glyphCount }) => `${familyName} ${glyphCount}`) };
  };
  // The console of Windows draws the rows once more a while after a change, and a row is gone while it is looked at
  const korean = async (starts = "가나다") => {
    for (let left = 10; ; left--) {
      try { return await seenNow(starts); } catch (error) { if (!left) throw error; }
      await sleep(200);
    }
  };
  const OWN = "Inside Tab Terminal Hangul 14";
  for (const family of ["", "Courier New", "Monaco", "Consolas", "DejaVu Sans Mono"]) {
    await settings({ fontFamily: family });
    const seen = await korean();
    check(`Korean stands close together in the font ${family || "of Obsidian"}, ${seen.empty.toFixed(1)}% of its cells left empty`, seen.fonts.includes(OWN) && seen.empty > -1 && seen.empty < 15, seen);
  }
  await settings({ fontFamily: "" });
  // The parts of three syllables, as a Mac writes the names of files
  const parts = "각난닭".normalize("NFD");
  write("parts.mjs", `process.stdout.write(${JSON.stringify(`${parts}\n`)});`);
  await run("node parts.mjs");
  const whole = await korean(parts);
  check("syllables that are written as their parts are put together", whole.fonts.join() === OWN.replace("14", "3") && Math.abs(whole.empty) < 15, whole);
  await shot("korean");
  await mixed();
  // A font that has letters of Korean in the right width keeps them
  for (const family of ["Noto Sans Mono CJK KR", "GulimChe", "D2Coding", "NanumGothicCoding"]) {
    if (!await page.eval(`(() => { const c = document.createElement("canvas").getContext("2d"), w = (f) => { c.font = "100px " + f; return c.measureText("Wi").width; }; return w("'${family}', serif") !== w("serif") && w("'${family}', serif") === 100; })()`)) continue;
    await settings({ fontFamily: family });
    const seen = await korean();
    check(`the font ${family} keeps its own Korean`, !seen.fonts.includes(OWN) && Math.abs(seen.empty) < 5, seen);
  }
  await settings({ fontFamily: "" });

  for (const family of ["Courier New", "Monaco", "Georgia", "No Such Font", "Menlo, D2Coding"]) {
    await settings({ fontFamily: family });
    await sound(`the font ${family}`, `font-${family.replace(/\W+/g, "-")}`);
  }
  await settings({ fontFamily: "" });
  await same("back in the first font", before);

  // A program that has the whole screen
  await run("node frame.mjs");
  const CORNERS = `(() => { const { terminal } = ${PANE}.session, b = terminal.buffer.active, at = (y, x) => b.getLine(b.viewportY + y).getCell(x).getChars(); return at(0, 0) + at(0, terminal.cols - 1) + at(terminal.rows - 1, 0) + at(terminal.rows - 1, terminal.cols - 1); })()`;
  for (const [part, wide] of [[35, 1100], [80, 1100], [15, 600], [60, 420], [35, 1100]]) {
    await height(part);
    await metrics(wide, 800, 2);
    await sound(`a program with the whole screen, ${part}% high and ${wide} wide`, `frame-${part}-${wide}`);
    const corners = await page.eval(CORNERS), missing = await gaps();
    check("and its frame is whole, without a gap between two rows", corners === "┌┐└┘" && missing === 0, { corners, missing });
  }
  for (const family of ["Menlo", ...(WINDOWS ? [] : ["Courier New"]), ""]) {
    await settings({ fontFamily: family });
    const missing = await gaps();
    check(`nor in the font ${family || "of Obsidian"}`, missing === 0, missing);
  }
  for (const ratio of [1, 1.25, 1.5]) {
    await metrics(1100, 800, ratio);
    const missing = await gaps();
    check(`nor with ${ratio} dots a pixel`, missing === 0, missing);
  }
  await metrics(1100, 800, 2);
  await run("q");
  await height(35);

  // What is new above it
  await mixed();
  await page.eval(`(() => { const p = ${PANE}; p.find.open(p.session); const f = p.find.el.querySelector("input"); f.value = "한글"; f.dispatchEvent(new Event("input")); return true; })()`);
  for (const theme of ["obsidian", "moonstone"]) {
    await page.eval(`(() => { app.changeTheme("${theme}"); return true; })()`);
    for (const [wide, part] of [[1100, 35], [320, 35], [320, 10]]) {
      await metrics(wide, 800, 2);
      await height(part);
      await sound(`finding in ${theme}, ${wide} wide and ${part}% high`, `find-${theme}-${wide}-${part}`);
    }
  }
  await metrics(1100, 800, 2);
  for (const part of [10, 35]) {
    await height(part);
    await page.eval(`(() => { ${PANE}.session.el.addClass("is-dropped-on"); return true; })()`);
    await sleep(200);
    await shot(`drop-${part}`);
  }
} catch (error) {
  failures.push(String(error));
  log("FAIL", error);
} finally {
  page?.close();
  app.stop();
}
log(failures.length === 0 ? "ALL OK" : `${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
