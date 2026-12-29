// How smoothly a terminal inside the desktop app of Obsidian gets higher and lower: whether the line stays under the
// mouse in every frame, how long the frames take, what a program is told of it, and what is on the screen after it.
// usage: node e2e/smooth.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port] [how many times slower the computer is made] [parts to run, e.g. empty,lines]
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ID, openObsidian, ready, sleep, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port, slower = "1", chosen] = process.argv.slice(2);
const t = testVault(work, label);
const { write, check, log, failures } = t;
const WINDOWS = process.platform === "win32";
write("short.md", "one\n");
// Blocks of all kinds, as they are in a long note
write("long.md", Array.from({ length: 400 }, (_, i) => `## Part ${i}\n\nSome **words** with \`code\`, a [[short|link]] and 한글도 조금, long enough to be broken into more than one line of the note.\n\n- one\n- two\n\n| a | b |\n| --- | --- |\n| ${i} | x |\n\n\`\`\`js\nconst x = ${i};\n\`\`\`\n`).join("\n"));
// A program with the whole screen, which draws all of it for every size that it is told, and counts them
write("full.mjs", `import { writeFileSync } from "node:fs";
let sizes = 0;
const draw = () => {
  const { columns: w, rows: h } = process.stdout;
  let s = "\\x1b[H";
  for (let y = 1; y <= h; y++) s += "\\x1b[" + y + ";1H\\x1b[3" + (y % 7 + 1) + "m" + (" " + y + " of " + h + " ").padEnd(w, "=").slice(0, w) + "\\x1b[0m";
  process.stdout.write(s);
  writeFileSync("sizes.json", JSON.stringify({ sizes, w, h }));
};
process.stdout.write("\\x1b[?1049h\\x1b[?25l"); process.stdout.on("resize", () => { sizes++; draw(); }); process.stdin.setRawMode(true); draw();
process.stdin.on("data", () => { process.stdout.write("\\x1b[?25h\\x1b[?1049l"); process.exit(); });
`);
const app = openObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9367) });
const PANE = `app.plugins.plugins["${ID}"].panes.panes.get(app.workspace.getMostRecentLeaf())`;

let page;
const wait = (ms) => page.eval(`new Promise((r) => setTimeout(() => r(true), ${ms}))`);
const run = async (line, ms = 700) => { await page.eval(`(() => { ${PANE}.session.typed(${JSON.stringify(`${line}\r`)}); return true; })()`); await sleep(ms); };
const command = (name) => page.eval(`app.commands.executeCommandById("${ID}:${name}")`);

// Watches every frame: when it began, where the top of the pane is once it is laid out, and where the mouse was last
const WATCH = `(() => {
  const pane = ${PANE}, frames = [], watch = window.__watch = { frames, on: true, y: null, told: 0, held: false, stray: 0 };
  const move = (evt) => { watch.y = evt.clientY; };
  const press = (evt) => { watch.held = evt.type === "pointerdown"; };
  // The mouse of the computer itself, which has no button down, ends a drag of this one now and then
  const lost = () => { if (watch.held) watch.stray++; };
  addEventListener("pointermove", move, true);
  addEventListener("pointerdown", press, true);
  addEventListener("pointerup", press, true);
  addEventListener("lostpointercapture", lost, true);
  const { terminal } = pane.session, resized = terminal.onResize(() => watch.told++);
  const channel = new MessageChannel();
  let last;
  // After the frame is laid out and painted: what it took
  channel.port1.onmessage = () => {
    last.took = performance.now() - last.at;
    const { top, height } = pane.el.getBoundingClientRect(), row = terminal.element.querySelectorAll(".xterm-rows > div")[terminal.buffer.active.cursorY + terminal.buffer.active.baseY - terminal.buffer.active.viewportY];
    Object.assign(last, { top, tall: height, text: row?.getBoundingClientRect().top, blank: !terminal.element.querySelector(".xterm-rows").textContent.trim() });
  };
  const frame = (at) => {
    if (!watch.on) { removeEventListener("pointermove", move, true); removeEventListener("pointerdown", press, true); removeEventListener("pointerup", press, true); removeEventListener("lostpointercapture", lost, true); resized.dispose(); return; }
    // Where the line is and where the mouse was last, both now: until the frame is painted, the mouse may have gone on
    last = { at, y: watch.y, line: pane.el.getBoundingClientRect().top };
    frames.push(last);
    channel.port2.postMessage(0);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return true;
})()`;
const metricsNow = async () => Object.fromEntries((await page.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
const watched = async (what) => {
  await page.eval(WATCH);
  await sleep(100);
  const before = await metricsNow();
  await what();
  const after = await metricsNow();
  const { frames, told, stray } = await page.eval(`(() => { const w = window.__watch; w.on = false; return { frames: w.frames, told: w.told, stray: w.stray }; })()`);
  const ms = (name) => (after[name] - before[name]) * 1000 / frames.length;
  return { frames, told, stray, layout: ms("LayoutDuration"), style: ms("RecalcStyleDuration"), script: ms("ScriptDuration"), task: ms("TaskDuration") };
};
const at = (sorted, part) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * part))] ?? 0;
const round = (n) => Math.round(n * 10) / 10;
let beat = 1000 / 60;
const told = ({ frames, told: sizes, layout, style, script, task }) => {
  const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at).sort((a, b) => a - b);
  const took = frames.map((f) => f.took ?? 0).sort((a, b) => a - b);
  // How far the pane moved in a frame, where it moved
  const moves = frames.slice(1).map((f, i) => Math.abs(f.tall - frames[i].tall)).filter((by) => by > 0.01).sort((a, b) => a - b);
  // Text either stays where it is or goes with the top: what it does beside that is seen as a jump
  const jumps = frames.slice(1).map((f, i) => Math.min(Math.abs(f.text - frames[i].text), Math.abs(f.text - f.top - frames[i].text + frames[i].top)) || 0).sort((a, b) => a - b);
  return {
    blank: frames.filter((f) => f.blank).length,
    jolts: jumps.filter((by) => by > 1).length, jolt: round(jumps.at(-1) ?? 0),
    frames: frames.length, mid: round(at(gaps, 0.5)), most: round(at(gaps, 0.95)), longest: round(gaps.at(-1)),
    missed: gaps.reduce((sum, gap) => sum + Math.max(0, Math.round(gap / beat) - 1), 0),
    took: [round(at(took, 0.5)), round(at(took, 0.95)), round(took.at(-1))],
    each: { task: round(task), script: round(script), layout: round(layout), style: round(style) },
    moved: moves.length, jump: round(moves.at(-1) ?? 0), sizes,
  };
};

const box = () => page.eval(`(() => { const r = ${PANE}.el.getBoundingClientRect(), p = ${PANE}.el.parentElement.getBoundingClientRect(); return { x: r.x + r.width / 3, y: r.y, top: p.top, whole: p.height }; })()`);
// Drags as a hand does, 120 times a second and without waiting for the page, up and down for so many seconds
const drag = async (seconds, turns = 2) => {
  const { x, y, whole } = await box(), sent = [];
  const send = (type, to, buttons) => sent.push(page.send("Input.dispatchMouseEvent", { type, x, y: to, button: "left", buttons, clickCount: 1 }));
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none", buttons: 0 });
  send("mousePressed", y, 1);
  const begun = performance.now();
  for (let now = 0; now < seconds; now = (performance.now() - begun) / 1000) {
    send("mouseMoved", y - whole * 0.2 * (1 - Math.cos(now / seconds * turns * 2 * Math.PI)), 1);
    await sleep(8);
  }
  send("mouseMoved", y, 1);
  send("mouseReleased", y, 0);
  await Promise.all(sent);
  await sleep(300);
};
// Holds a key as a keyboard repeats it: after a while, some 30 times a second
const hold = async (key, times) => {
  const event = { key, code: key, windowsVirtualKeyCode: key === "ArrowUp" ? 38 : 40, modifiers: 10 };
  for (let i = 0; i < times; i++) {
    void page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event, autoRepeat: i > 0 });
    await sleep(i === 0 ? 250 : 33);
  }
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
  await sleep(400);
};
const results = {};
const note = (name, seen) => {
  results[name] = seen;
  const { mid, most, longest, missed, frames, took, each, moved, jump, sizes, lag, jolts, jolt, blank } = seen;
  log(name.padEnd(44), `frames ${frames} (${mid}/${most}/${longest} ms, missed ${missed})`, `took ${took.join("/")}`, `task ${each.task} = script ${each.script} + layout ${each.layout} + style ${each.style}`, `moved ${moved}, by ${jump} at most, sizes ${sizes}, text jumped ${jolts} times by ${jolt}, gone in ${blank}`, lag === undefined ? "" : `off the mouse ${lag.join("/")}`);
};
const dragged = async (name, full) => {
  let seen;
  for (let i = 0; i < 3 && (!seen || seen.stray); i++) seen = await watched(() => drag(2));
  // The top follows the mouse to a pixel, but for what the pane may not go beyond
  const off = seen.frames.filter((f) => f.y !== null).map((f) => Math.abs(f.line - f.y)).sort((a, b) => a - b);
  const all = { ...told(seen), stray: seen.stray, lag: [round(at(off, 0.5)), round(at(off, 0.95)), round(off.at(-1) ?? 0)] };
  note(name, all);
  if (slower === "1") check(`${name}: the line is under the mouse`, all.lag[1] <= 1, all);
  // A program that has the whole screen draws it for its size, and is told of that on the way
  // The console of Windows has empty rows below when it gets higher: there the text goes over from the bottom to the top, little by little
  if (!full) check(`${name}: the text stands still or goes with the line, and the shell hears of its size once`, all.jolt <= (WINDOWS ? 4 : 1.5) && all.sizes <= 2, all);
};

try {
  page = await app.connect();
  await app.hide(page);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.send("Performance.enable");
  await ready(page);
  await page.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await page.eval(`(async () => { app.workspace.leftSplit.collapse(); await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath("short.md")); await app.plugins.plugins["${ID}"].panes.toggle(); await new Promise((r) => setTimeout(r, 2000)); return true; })()`);
  const still = told(await watched(() => sleep(1000)));
  beat = still.mid;
  log("a frame at rest", JSON.stringify(still));
  if (slower !== "1") await page.send("Emulation.setCPUThrottlingRate", { rate: Number(slower) });

  const setPart = (part) => page.eval(`(() => { ${PANE}.setHeight(${part}); return true; })()`);
  const all = async (name, full = false) => {
    await setPart(35);
    await sleep(400);
    await dragged(`${name}: dragged`, full);
    note(`${name}: key held up`, told(await watched(() => hold("ArrowUp", 12))));
    note(`${name}: key held down`, told(await watched(() => hold("ArrowDown", 12))));
    await setPart(35);
    await sleep(300);
    note(`${name}: all of the tab, and back`, told(await watched(async () => { for (let i = 0; i < 4; i++) { await command("maximize"); await sleep(400); } })));
    note(`${name}: hidden and shown`, told(await watched(async () => { for (let i = 0; i < 4; i++) { await command("toggle"); await sleep(400); } })));
    await page.eval(`(() => { ${PANE}.session.focus(); return true; })()`);
  };
  const parts = {
    short: () => all("empty shell, short note"),
    empty: () => all("empty shell, long note"),
    lines: async () => {
      await run(WINDOWS ? "1..10000 | % { \"line $_ of many \" + 'x' * 60 }" : "seq -f 'line %g of many, with some words behind it 한글도' 1 10000", 3000);
      await all("10000 lines, long note");
    },
    rows: async () => {
      if (!WINDOWS) await run("PS1=$'one ─────\\ntwo ─────\\n$ '; clear");
      await all("prompt of rows, long note");
    },
    full: async () => {
      await run("node full.mjs", 1500);
      await all("full screen, long note", true);
    },
  };
  for (const name of chosen?.split(",") ?? Object.keys(parts)) {
    if (name !== "short") await page.eval(`(async () => { await app.workspace.getMostRecentLeaf().openFile(app.vault.getAbstractFileByPath("long.md")); await new Promise((r) => setTimeout(r, 1000)); ${PANE}.session.focus(); return true; })()`);
    await parts[name]();
  }
  writeFileSync(join(work, "smooth.json"), JSON.stringify(results, null, 1));
  const errors = await page.eval("window.__errors");
  check("no errors", errors.length === 0, errors);
} catch (error) {
  failures.push(String(error));
  log("FAIL", error);
} finally {
  page?.close();
  app.stop();
}
log(failures.length === 0 ? "all well" : `${failures.length} failed`);
process.exit(failures.length === 0 ? 0 : 1);
