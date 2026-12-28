// The look of a terminal inside the desktop app of Obsidian, whatever size it gets: every character stands in its
// cell, there are as many cells as there is room for, the shell knows of them, and the screen is as it was before when
// the size is.
// usage: node e2e/sizes.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port] [strokes:<dots a pixel>[=font,font]]
// With `strokes`: only whether the letters and the frames are whole on such a screen, in these fonts or in every one for a terminal that the system has.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ID, openObsidian, ready, sleep, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port, only] = process.argv.slice(2);
const t = testVault(work, label);
const { write, check, log, failures } = t;
const [, scale, fonts] = /^strokes:([\d.]+)=?(.*)$/.exec(only ?? "") ?? [];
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
const app = openObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9366), scale });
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
  let missing = await gapsNow();
  // The program draws it once more in another size, and that takes a while
  for (let left = 5; missing > 0 && left > 0; left--) missing = await gapsNow();
  return missing;
};
const gapsNow = async () => {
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
// The letters whose strokes go lowest and highest, and how much of each is seen, in parts of the whole one: alone, above
// a row with a color behind it, on such a color, turned round, and selected
const STROKES = "_gjpqy,;|()[]{}Qß뷁값를ÅÊ";
const strokes = async () => {
  const lines = [[2, ""], [4, ""], [5, "\x1b[41;97m"], [7, "\x1b[7m"], [9, "\x1b[4m"], [11, ""]];
  await page.eval(`(async () => {
    const { terminal } = ${PANE}.session, text = [...${JSON.stringify(STROKES)}].join(" ");
    await new Promise((done) => terminal.write("\\x1b[0m\\x1b[2J\\x1b[H\\x1b[?25l" + ${JSON.stringify(lines)}.map(([row, look]) => "\\x1b[" + row + ";1H" + look + " " + text + " \\x1b[0m").join(""), done));
    terminal.select(0, terminal.buffer.active.viewportY + 10, terminal.cols);
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return true;
  })()`);
  const look = async () => {
    const clip = await page.eval(`(() => { document.querySelector(".status-bar").style.visibility = "hidden"; const r = ${PANE}.session.el.querySelector(".xterm-screen").getBoundingClientRect(), whole = (v) => Math.floor(v * devicePixelRatio) / devicePixelRatio; return Object.assign({ scale: 1 }, ...Object.entries({ x: whole(r.x), y: whole(r.y), width: r.width, height: r.height }).map(([side, v]) => ({ [side]: v * require("electron").webFrame.getZoomFactor() }))); })()`);
    return (await page.send("Page.captureScreenshot", { format: "png", clip })).data;
  };
  const seen = await look();
  // The whole letters: the same with nothing cut off
  await page.eval(`(async () => { const style = document.head.createEl("style", { attr: { id: "whole" }, text: ".xterm .xterm-rows > div { overflow: visible !important; }" }); await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); return !!style; })()`);
  const whole = await look();
  return page.eval(`(async () => {
    document.getElementById("whole").remove();
    const { terminal } = ${PANE}.session, { width, height } = terminal._core._renderService.dimensions.css.cell, box = terminal.element.querySelector(".xterm-screen").getBoundingClientRect(), ratio = devicePixelRatio;
    // Where a height of the terminal is in the picture, which begins at a whole dot, as its rows are drawn
    const dot = (y) => Math.round((box.y + y) * ratio) - Math.floor(box.y * ratio);
    const [seen, whole] = await Promise.all(${JSON.stringify([seen, whole])}.map(async (data) => {
      const image = new Image();
      image.src = "data:image/png;base64," + data;
      await image.decode();
      const context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d");
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, image.width, image.height);
    }));
    // How much ink there is between two heights, in dots, by how far each dot is from the color behind it to that of the letters
    const ink = ({ data, width: wide }, x, cells, from, to, fore, back) => {
      const far = fore.map((v, i) => v - back[i]), full = far.reduce((sum, v) => sum + v * v, 0);
      let sum = 0;
      for (let v = dot(from); v < dot(to); v++) for (let u = Math.round((x - 0.4) * width * ratio); u < Math.round((x + cells + 0.4) * width * ratio); u++) {
        const at = 4 * (v * wide + u);
        sum += Math.max(0, far.reduce((sum, v, i) => sum + v * (data[at + i] - back[i]), 0) / full);
      }
      return sum;
    };
    const colorsOf = (row) => {
      const span = terminal.element.querySelectorAll(".xterm-rows > div")[row - 1].firstElementChild, style = getComputedStyle(span), numbers = (color) => color.match(/[\\d.]+/g).map(Number);
      const back = numbers(style.backgroundColor), page = numbers(getComputedStyle(${PANE}.el).backgroundColor);
      return [numbers(style.color).slice(0, 3), (back[3] === 0 ? page : back).slice(0, 3)];
    };
    const out = {};
    for (const [name, row] of Object.entries({ alone: 2, "above a color": 4, "on a color": 5, inverse: 7, selected: 11 })) {
      let x = 1;
      const plain = colorsOf(2), own = colorsOf(row), top = (row - 1) * height, cut = [];
      for (const letter of ${JSON.stringify(STROKES)}) {
        const cells = letter > "\\u1100" ? 2 : 1, inkOf = ink(whole, x, cells, 0, 3 * height, ...plain);
        // A color of its own ends with the row; without one, a stroke may go over its edge, except onto the color of the next
        const over = own[1].join() === plain[1].join() ? height : 0, under = name === "above a color" ? 0 : over;
        const part = ink(seen, x, cells, top - over, top + height + under, ...own) / inkOf;
        if (part < (over > 0 ? 0.9 : 0.7)) cut.push(letter + " " + part.toFixed(2));
        x += cells + 1;
      }
      if (cut.length > 0) out[name] = cut;
    }
    terminal.clearSelection();
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    return out;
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
const settings = (changed) => page.eval(`(async () => { await app.plugins.plugins["${ID}"].changeSettings(${JSON.stringify(changed)}); return true; })()`);
// In which sizes a letter is cut off, by where it stands
const cutNow = async () => {
  const cut = {};
  for (let fontSize = 10; fontSize <= 22; fontSize++) {
    await settings({ fontSize });
    await sleep(WINDOWS ? 600 : 150);
    let now;
    // The console of Windows may draw its own rows over those of the test
    for (let left = WINDOWS ? 5 : 0; ; left--) {
      try { now = await strokes(); } catch (error) { if (!left) throw error; }
      if (now) break;
    }
    if (Object.keys(now).length > 0) cut[`${fontSize} pixels`] = now;
  }
  await settings({ fontSize: 14 });
  return cut;
};
const metrics = (width, tall, ratio) => page.send("Emulation.setDeviceMetricsOverride", { width, height: tall, deviceScaleFactor: ratio, mobile: false });

all: try {
  page = await app.connect();
  await app.hide(page);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await ready(page);
  await metrics(1100, 800, 2);
  await page.eval(`(async () => { app.workspace.leftSplit.collapse(); await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath("a.md")); await app.plugins.plugins["${ID}"].panes.toggle(); await new Promise((r) => setTimeout(r, 1500)); return true; })()`);
  await mixed();
  await page.eval(`(() => { ${PANE}.session.terminal.options.cursorBlink = false; ${PANE}.session.terminal.blur(); return true; })()`);
  if (scale) {
    // 0: the dots of the screen itself
    await metrics(900, 900, 0);
    await height(80);
    check(`there are ${scale} dots a pixel`, await page.eval("devicePixelRatio") === Number(scale), await page.eval("devicePixelRatio"));
    for (const family of fonts ? fonts.split(",") : ["", "DejaVu Sans Mono", "Ubuntu Mono", "Ubuntu Sans Mono", "Liberation Mono", "Noto Sans Mono", "Noto Sans Mono CJK KR", "Hack", "Menlo", "Monaco", "SF Mono", "Courier New", "Cascadia Mono", "Consolas", "Lucida Console", "D2Coding"]) {
      if (family && !await page.eval(`(() => { const c = document.createElement("canvas").getContext("2d"), w = (f) => { c.font = "100px " + f; return c.measureText("Wi_g").width; }; return ["serif", "sans-serif", "monospace"].some((other) => w("'${family}', " + other) !== w(other)); })()`)) continue;
      await settings({ fontFamily: family });
      const cut = await cutNow();
      check(`letters are whole in the font ${family || "of Obsidian"}`, Object.keys(cut).length === 0, cut);
      await run("node frame.mjs");
      const broken = {};
      for (let fontSize = 10; fontSize <= 22; fontSize++) {
        await settings({ fontSize });
        // In some fonts the line itself is not as high as a row
        const whole = await page.eval(`(() => { const { terminal } = ${PANE}.session, { height } = terminal._core._renderService.dimensions.css.cell, c = document.createElement("canvas").getContext("2d"); c.font = terminal.options.fontSize * devicePixelRatio + "px " + terminal.options.fontFamily; const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = c.measureText("│"); return up + down >= height * devicePixelRatio; })()`);
        const missing = whole ? await gaps() : 0;
        if (missing > 0) broken[fontSize] = missing;
      }
      await settings({ fontSize: 14 });
      await run("q");
      check(`and a frame has no gap between two rows`, Object.keys(broken).length === 0, broken);
      writeFileSync(join(work, `strokes-${family.replace(/\W+/g, "-") || "own"}-${scale}.json`), JSON.stringify(cut, null, 1));
    }
    break all;
  }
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
  // Letters of two cells, in every font and size: more than an eighth of the cells left empty takes a word apart
  const WIDE = ["가나다뷁", "漢字語鬱", "かなカナ", "「」、。", "ＡＢ（！"];
  const has = (family) => page.eval(`(() => { const c = document.createElement("canvas").getContext("2d"), w = (f) => { c.font = "100px " + f; return c.measureText("Wi_g").width; }; return ["serif", "sans-serif", "monospace"].some((other) => w("'${family}', " + other) !== w(other)); })()`);
  for (const ratio of [1, 2]) {
    await metrics(1100, 800, ratio);
    for (const family of ["", "Courier New", "DejaVu Sans Mono", "Ubuntu Mono", "Ubuntu Sans Mono", "Noto Mono", "Noto Sans Mono", "Hack", "Menlo", "Monaco", "SF Mono", "Andale Mono", "PT Mono", "Cascadia Mono", "Consolas", "Lucida Console", "D2Coding"]) {
      if (family && !await has(family)) continue;
      const apart = [];
      let most = 0;
      for (const fontSize of [10, 11, 12, 13, 14, 15, 16, 18, 20, 24]) {
        await settings({ fontFamily: family, fontSize });
        const empty = await page.eval(`(async () => {
          const { session } = ${PANE}, { terminal } = session, { width } = terminal._core._renderService.dimensions.css.cell;
          await new Promise((done) => terminal.write("\\x1b[2J\\x1b[H" + ${JSON.stringify(WIDE)}.join("\\r\\n"), done));
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          const rows = [...session.el.querySelectorAll(".xterm-rows > div")];
          return ${JSON.stringify(WIDE)}.map((text, row) => [...rows[row].children].filter((span) => /[^\\s\\w]/.test(span.textContent)).map((span) => 100 * (parseFloat(getComputedStyle(span).letterSpacing) || 0) / (2 * width)));
        })()`);
        WIDE.forEach((text, i) => {
          const far = empty[i].length > 0 ? Math.max(...empty[i]) : NaN;
          most = Math.max(most, far);
          if (!(far < 13) || Math.min(...empty[i]) < -1) apart.push(`${text} at ${fontSize}: ${empty[i].map((v) => v.toFixed(1))}`);
        });
      }
      check(`letters of two cells stand close together in the font ${family || "of Obsidian"} with ${ratio} dots a pixel, at most ${most.toFixed(1)}% left empty`, apart.length === 0, apart);
    }
  }
  // Emoji fill their two cells as well, whatever they are made of, and nothing is cut off. Signs of one cell are none of them: as an emoji, one would be twice as wide.
  // The font of Windows has no flags, only the letters of the land
  const EMOJI = ["😀", "✅", "🚀", "⚠️", "❤️", "☑️", "👨‍👩‍👧", "👍🏽", ...(WINDOWS ? [] : ["🇰🇷"]), "1️⃣", "⌚"], SIGNS = ["1", "#", "©", "▶", "✔", "❤"];
  const seen = async (clip) => (await page.send("Page.captureScreenshot", { format: "png", clip })).data;
  const uncut = async (look) => {
    await page.eval(`(() => { const style = document.createElement("style"); style.id = "uncut"; style.textContent = ".inside-tab-terminal-screen .xterm-rows > div { overflow: visible !important; }"; document.head.append(style); return true; })()`);
    try { return await look(); } finally { await page.eval(`(() => { document.getElementById("uncut").remove(); return true; })()`); }
  };
  const drawn = await page.eval(`new FontFace("emoji", 'local("Apple Color Emoji"), local("AppleColorEmoji"), local("Segoe UI Emoji"), local("SegoeUIEmoji"), local("Noto Color Emoji"), local("NotoColorEmoji")').load().then(() => true, () => false)`);
  if (!drawn) console.log("no font for emoji here, so nothing about them");
  else for (const ratio of [1, 2]) {
    await metrics(1100, 800, ratio);
    for (const family of ["", "Courier New", "DejaVu Sans Mono", "Ubuntu Mono", "Menlo", "Monaco", "Cascadia Mono", "Consolas"]) {
      if (family && !await has(family)) continue;
      const wrong = [];
      let most = 0;
      for (const fontSize of [10, 11, 12, 13, 14, 15, 16, 18, 20, 24]) {
        await settings({ fontFamily: family, fontSize });
        // The console of Windows draws its own rows once more in a new size
        if (WINDOWS) await sleep(600);
        // As many at once as there are rows in the largest font
        for (const some of [SIGNS, EMOJI.slice(0, 6), EMOJI.slice(6)]) {
          const { spans, clip } = await page.eval(`(async () => {
            const { session } = ${PANE}, { terminal } = session, { width, height } = terminal._core._renderService.dimensions.css.cell, all = ${JSON.stringify(some)};
            const rows = () => [...session.el.querySelectorAll(".xterm-rows > div")];
            // Again when the shell wrote its line into it, as it does in a new size
            for (let left = 20; ; left--) {
              await new Promise((done) => terminal.write("\\x1b[2J\\x1b[H\\x1b[?25l" + all.map((sign) => "\\x1b[2K" + sign + "|").join("\\r\\n"), () => requestAnimationFrame(() => requestAnimationFrame(done))));
              if (all.every((sign, i) => rows()[i]?.textContent.trimEnd() === sign + "|")) break;
              if (!left) throw new Error("not shown: " + rows().slice(0, all.length).map((row) => row.textContent).join(" "));
              await new Promise((done) => setTimeout(done, 50));
            }
            const buffer = terminal.buffer.active, { x, y } = rows()[0].getBoundingClientRect();
            return {
              spans: all.map((sign, i) => {
                const cells = buffer.getLine(buffer.viewportY + i).getCell(0).getWidth();
                return { sign, cells, empty: 100 * (parseFloat(getComputedStyle(rows()[i].firstElementChild).letterSpacing) || 0) / (cells * width) };
              }),
              clip: { x, y, width: 2 * width, height: (all.length + 1) * height, scale: 1 },
            };
          })()`);
          for (const { sign, cells, empty } of spans) {
            const two = EMOJI.includes(sign);
            if (two) most = Math.max(most, empty);
            if (cells !== (two ? 2 : 1) || (two ? !(empty < 13 && empty > -5) : !(empty > -90))) wrong.push(`${sign} at ${fontSize}: ${cells} cells, ${empty.toFixed(1)}%`);
          }
          // The same picture when a row cuts nothing off
          let cut = true;
          // What is cut off is so every time, and what a shell writes meanwhile is not
          for (let left = 3; cut && left > 0; left--) cut = await seen(clip) !== await uncut(() => seen(clip));
          if (cut) wrong.push(`cut off at ${fontSize}`);
        }
      }
      check(`emoji fill their two cells in the font ${family || "of Obsidian"} with ${ratio} dots a pixel, at most ${most.toFixed(1)}% left empty, and none is cut off`, wrong.length === 0, wrong);
    }
  }
  // Signs of one cell that a font has wider stay off what stands behind them, and are as large as they are where nothing does
  const NARROW = ["✔", "❤", "☀", "★", "Ⅷ", "①", "∰", "㏇"];
  await metrics(1100, 800, 2);
  for (const family of ["", "Courier New", "DejaVu Sans Mono", "Ubuntu Mono", "Menlo", "Cascadia Mono", "Consolas"]) {
    if (family && !await has(family)) continue;
    await settings({ fontFamily: family, fontSize: 14 });
    if (WINDOWS) await sleep(600);
    const seen = await page.eval(`(async () => {
      const { session } = ${PANE}, { terminal } = session, { width } = terminal._core._renderService.dimensions.css.cell, out = [];
      const frames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      for (const sign of ${JSON.stringify(NARROW)}) for (const [what, text] of [["a letter", sign + "x"], ["itself", sign + sign], ["a color", sign + "\\x1b[41m \\x1b[0m"], ["nothing", sign + " x"]]) {
        await new Promise((done) => terminal.write("\\x1b[0m\\x1b[2J\\x1b[H\\x1b[?25l" + text, done));
        await frames();
        const buffer = terminal.buffer.active;
        if (buffer.getLine(buffer.viewportY).getCell(0).getWidth() !== 1) continue;
        // Drawn again by what is no output
        terminal.select(0, buffer.viewportY + 5, 1); await frames(); terminal.clearSelection(); await frames();
        const span = session.el.querySelector(".xterm-rows > div > span"), style = getComputedStyle(span), spacing = parseFloat(style.letterSpacing) || 0;
        const right = [...session.el.querySelector(".xterm-rows > div").children].reduce((sum, el) => sum + el.getBoundingClientRect().width, 0);
        out.push({ sign, what, size: parseFloat(style.fontSize), over: 100 * -spacing / width, moved: Math.abs(right / width - Math.round(right / width)) });
      }
      // Letters whose strokes go over their cells keep their size
      await new Promise((done) => terminal.write("\\x1b[2J\\x1b[H\\x1b[1;3mfjWQ\\x1b[0;3mfjWQ\\x1b[0;1mfjWQ\\x1b[0mfjWQ한글x", done));
      await frames();
      for (const span of session.el.querySelectorAll(".xterm-rows > div:first-child > span")) out.push({ sign: span.textContent, what: "nothing", size: parseFloat(getComputedStyle(span).fontSize), over: 0, moved: 0 });
      return out;
    })()`);
    // The ink itself: how far that of each goes into the next cell, which has a sign of Braille without a dot
    const clip = await page.eval(`(async () => {
      const { session } = ${PANE}, { terminal } = session, { width, height } = terminal._core._renderService.dimensions.css.cell;
      await new Promise((done) => terminal.write("\\x1b[2J\\x1b[H\\x1b[?25l" + ${JSON.stringify(NARROW)}.map((sign) => sign + "\\u2800").join("\\r\\n"), () => requestAnimationFrame(() => requestAnimationFrame(done))));
      const { x, y } = session.el.querySelector(".xterm-rows").getBoundingClientRect();
      return { x, y, width: 2 * width, height: ${NARROW.length} * height, scale: 1 };
    })()`);
    const { data } = await page.send("Page.captureScreenshot", { format: "png", clip });
    const inks = await page.eval(`(async () => {
      const image = await createImageBitmap(await (await fetch("data:image/png;base64,${data}")).blob()), context = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d");
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height), row = image.height / ${NARROW.length}, back = [0, 1, 2].map((i) => data[4 * (image.width - 1) + i]);
      return ${JSON.stringify(NARROW)}.map((sign, i) => {
        let end = 0;
        for (let y = Math.round(i * row) + 2; y < Math.round((i + 1) * row) - 2; y++) for (let x = end; x < image.width; x++) if (back.some((v, k) => Math.abs(data[4 * (y * image.width + x) + k] - v) > 60)) end = x + 1;
        return { sign, into: 100 * (2 * end / image.width - 1) };
      });
    })()`);
    // What has two cells may fill the second one
    const one = new Set(seen.map(({ sign }) => sign)), far = inks.filter(({ sign, into }) => one.has(sign) && into > 12);
    check(`and nor does their ink go over it in the font ${family || "of Obsidian"}`, far.length === 0, inks.map(({ sign, into }) => `${sign} ${into.toFixed(0)}`));
    const wrong = seen.filter(({ what, size, over, moved }) => moved > 0.05 || (what === "nothing" ? size !== 14 : over > 6));
    check(`signs that are wider than a cell stay off what stands behind them in the font ${family || "of Obsidian"}, ${new Set(seen.filter(({ what, size, over }) => what !== "nothing" && (size !== 14 || over > 6)).map(({ sign }) => sign)).size} of ${NARROW.length}`, wrong.length === 0, wrong.map(({ sign, what, size, over }) => `${sign} before ${what}: ${size.toFixed(1)}, ${over.toFixed(0)}% over`));
  }
  await settings({ fontFamily: "", fontSize: 14 });
  await mixed();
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
  await page.eval(`(() => { ${PANE}.session.el.removeClass("is-dropped-on"); ${PANE}.find.close(); ${PANE}.session.terminal.blur(); return true; })()`);

  // Letters, at the end: where one was chosen, xterm.js draws the color of it again when the size changes
  await height(80);
  await metrics(1100, 800, 1);
  const cut = await cutNow();
  check("in no size a letter is cut off", Object.keys(cut).length === 0, cut);
  await metrics(1700, 1200, 1);
  for (const factor of [0.9, 1.1, 1.25, 1.5]) {
    await page.eval(`(() => { require("electron").webFrame.setZoomFactor(${factor}); return true; })()`);
    const cut = await cutNow();
    check(`nor zoomed to ${factor}`, Object.keys(cut).length === 0, cut);
  }
  await page.eval(`(() => { require("electron").webFrame.setZoomFactor(1); return true; })()`);
} catch (error) {
  failures.push(String(error));
  log("FAIL", error);
} finally {
  page?.close();
  app.stop();
}
log(failures.length === 0 ? "ALL OK" : `${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
