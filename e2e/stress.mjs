// The terminal under a heavy load, inside the desktop app of Obsidian: long and endless output, long lines, large pastes, hostile output,
// many terminals, and what is left of them.
// usage: node e2e/stress.mjs <work dir> <folder with main.js, manifest.json, styles.css> <Obsidian program> <label> [cdp port] [parts to run, e.g. speed,finding]
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ID, openObsidian, ready, sleep, stillRun, testVault } from "./obsidian.mjs";

const [work, pluginDir, obsidian, label, port, chosen] = process.argv.slice(2);
const t = testVault(work, label);
const { write, check, log, failures } = t;
const WINDOWS = process.platform === "win32";
const CLEAR = WINDOWS ? "cls" : "clear";
write("a.md", "one\n");
write("b.md", "two\n");
write("lines.mjs", `import { writeSync } from "node:fs";
const [, , count, from = 0] = process.argv;
let s = "";
for (let i = 0; i < count; i++) {
  s += (+from + i) + " \\x1b[32mok\\x1b[0m the quick 한글 brown fox 😀 http://localhost:" + (1000 + i % 9000) + "/a?b=" + i + " a.md:" + (1 + i % 3) + (i % 1000 ? "" : " NEEDLE") + "\\n";
  if (s.length > 60000) { process.stdout.write(s); s = ""; }
}
process.stdout.write(s + "DONE" + count + "\\n");
`);
write("endless.mjs", `let i = 0; const go = () => { let s = ""; for (let k = 0; k < 200; k++) s += i++ + " endless http://a.b/" + i + " 한글\\n"; process.stdout.write(s, () => setTimeout(go, 1)); }; go();\n`);
write("long.mjs", `process.stdout.write("var a=1,b=function(c){return c+a};".repeat(30000) + "\\nDONElong\\n");\n`);
write("huge.mjs", `const pieces = [];
for (const letter of "LMSTIZb") for (const number of ["20000000", ...letter === "b" ? ["2147483647", "99999999999"] : []]) pieces.push("x\\x1b[" + number.slice(0, 4), number.slice(4) + letter);
pieces.push("\\x1b[2J\\x1b[H=\\x1b[9b\\nDONEhuge\\n");
const next = () => { process.stdout.write(pieces.shift()); if (pieces.length > 0) setTimeout(next, 10); };
next();
`);
write("told.mjs", `for (const mark of ["", "x;"]) for (const end of ["\\x07", "\\x1b\\\\"]) process.stdout.write("\\x1b]7777;" + mark + "tty;/dev/null 1" + end + "\\x1b]7777;" + mark + "exit;0" + end);
console.log("DONEtold");
`);
const app = openObsidian(t, { work, pluginDir, obsidian, port: Number(port ?? 9367) });
const PANES = `app.plugins.plugins["${ID}"].panes`, PANE = `${PANES}.panes.get(app.workspace.getMostRecentLeaf())`;

let page, killed;
const type = (text) => page.eval(`(() => { ${PANE}.session.typed(${JSON.stringify(text)}); return true; })()`);
const until = async (what, seconds = 60) => {
  const start = Date.now();
  while (Date.now() - start < seconds * 1000) {
    if (await page.eval(what)) return Date.now() - start;
    await sleep(30);
  }
  return null;
};
const LAST = `(() => { const b = ${PANE}?.session?.terminal?.buffer.active; if (!b) return ""; let s = "\\n"; for (let y = Math.max(0, b.length - 60); y < b.length; y++) s += b.getLine(y).translateToString(true) + "\\n"; return s; })()`;
const shows = (text, seconds) => until(`${LAST}.includes(${JSON.stringify(`\n${text}`)})`, seconds);
// The longest time in which the page did nothing else, in milliseconds, while something is done
const longest = async (what) => {
  await page.eval(`(() => { let last = performance.now(); window.__longest = 0; clearInterval(window.__watch); window.__watch = setInterval(() => { const now = performance.now(); window.__longest = Math.max(window.__longest, now - last); last = now; }, 4); return true; })()`);
  await what();
  await sleep(50);
  return Math.round(await page.eval(`window.__longest`));
};
const find = (words) => page.eval(`(async () => { const p = ${PANE}; if (p.find.el.hasClass("is-hidden")) p.find.open(p.session); const field = p.find.el.querySelector("input"); field.value = ${JSON.stringify(words)}; const start = performance.now(); field.dispatchEvent(new Event("input")); return { took: Math.round(performance.now() - start), count: p.find.el.querySelector("span").textContent }; })()`);
const key = (name, shiftKey = false) => page.eval(`(() => { ${PANE}.find.el.querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: "${name}", shiftKey: ${shiftKey}, bubbles: true, cancelable: true })); return ${PANE}.find.el.querySelector("span").textContent; })()`);
const memory = async () => {
  for (let i = 0; i < 3; i++) await page.send("HeapProfiler.collectGarbage", {});
  return Math.round((await page.send("Runtime.getHeapUsage", {})).usedSize / 1e5) / 10;
};
const speed = async () => {
  const times = [];
  for (let i = 0; i < 5; i++) {
    const start = Date.now();
    await page.eval(`(async () => { await ${PANES}.add(); return true; })()`);
    await until(`${LAST}.trim().length > 1`);
    times.push(Date.now() - start);
  }
  for (let i = 0; i < 4; i++) await page.eval(`(() => { const p = ${PANE}; p.host.done(p.session); return true; })()`);
  await type(`${CLEAR}; node lines.mjs 1000\r`);
  await shows("DONE1000");
  const runs = [];
  for (let i = 0; i < 3; i++) {
    const start = Date.now();
    await type(`${CLEAR}; node lines.mjs 200000 ${i}\r`);
    await sleep(300);
    await shows("DONE200000");
    runs.push(Date.now() - start);
  }
  log(`a terminal opens in ${times.sort((a, b) => a - b)[2]} ms; 200000 lines take ${runs.sort((a, b) => a - b)[1]} ms`);
};

const finding = async () => {
  await type(`${CLEAR}; node lines.mjs 300000\r`);
  check("300000 lines arrive", await shows("DONE300000") !== null);
  const needle = await find("needle"), common = await find("o"), none = await find("nowhere at all"), korean = await find("한글 brown fox 😀");
  check("finding in all that is kept takes no time that one feels", [needle, common, none, korean].every(({ took }) => took < 250) && /^(\d+) \/ \1$/.test(needle.count) && Number(common.count.split(" / ")[1]) > 20000 && none.count === "0 / 0" && Number(korean.count.split(" / ")[1]) > 3000, { needle, common, none, korean });
  log("found in", needle.took, common.took, none.took, korean.took, "ms;", common.count);
  await find("needle");
  const stood = await longest(async () => { for (let i = 0; i < 100; i++) await key("Enter", i % 3 === 0); });
  check("and so does going from one to the next, a hundred times", stood < 250, stood);

  await type(`${CLEAR}; node long.mjs\r`);
  check("a line of a million characters arrives", await shows("DONElong") !== null);
  const long = [await find("a"), await find("nowhere"), await find("return c+a};var a")];
  check("and is no trouble to find in", long.every(({ took }) => took < 400) && long[1].count === "0 / 0" && Number(long[2].count.split(" / ")[1]) > 1000, long);
  const links = await page.eval(`(() => { const { session } = ${PANE}, b = session.terminal.buffer.active, start = performance.now(); for (let y = b.length - 40; y < b.length - 10; y++) session.linksOn(y); return performance.now() - start; })()`);
  check("nor to look for links in", links < 600, links);
};

const pouring = async () => {
  await type(`${CLEAR}; node endless.mjs\r`);
  await sleep(1000);
  await find("endless");
  const counts = [];
  const stood = await longest(async () => {
    for (let i = 0; i < 40; i++) {
      counts.push(await key("Enter"));
      await page.eval(`(() => { const { session } = ${PANE}, b = session.terminal.buffer.active; for (let y = 0; y < session.terminal.rows; y++) session.linksOn(b.viewportY + y + 1); return true; })()`);
      await sleep(50);
    }
  });
  const wrong = await page.eval(`(() => { const { finder, terminal } = ${PANE}.session, b = terminal.buffer.active; finder.read(); return finder.found.filter(({ row, from }) => !b.getLine(row)?.translateToString(true).startsWith("endless", from)).length; })()`);
  const marks = await page.eval(`(() => { const { finder, terminal } = ${PANE}.session, b = terminal.buffer.active; return finder.drawn.filter((d) => !d.isDisposed && !b.getLine(d.marker.line)?.translateToString(true).startsWith("endless", d.options.x)).length; })()`);
  check("while output pours in, one can find, go on, and look at links", stood < 400 && wrong === 0 && marks === 0, { stood, wrong, marks, counts: counts.slice(-3) });
  log("while output pours in the page stood still for", stood, "ms at most");
  await key("Escape");
  await type("\x03");
  await sleep(500);
  await type("echo sto''pped\r");
  check("Ctrl+C still stops it", await shows("stopped", 20) !== null);
};

const pastes = async () => {
  // Lines of letters of all kinds, with nothing that the shell has to end
  const text = Array.from({ length: 4000 }, (_, i) => `${i} 한글 é 😀 $HOME \`x\` "q" 'q' ${"z".repeat(i % 60)}`).join("\n") + "\n";
  await type(WINDOWS ? `${CLEAR}; node -e "let s='';process.stdin.on('data',d=>s+=d);setTimeout(()=>{require('fs').writeFileSync('pasted.txt',s);console.log('DONEpaste');process.exit()},9000)"\r` : `${CLEAR}; cat > pasted.txt; echo DONE''paste\r`);
  await sleep(1500);
  await page.eval(`(() => { ${PANE}.session.paste(${JSON.stringify(text)}); return true; })()`);
  if (!WINDOWS) {
    await until(`${LAST}.includes("3999 ")`, 30);
    await sleep(1000);
    await type("\x04");
  }
  await shows("DONEpaste", 40);
  const got = readFileSync(join(t.vault, "pasted.txt"), "utf8").replace(/\r\n?/g, "\n");
  check("a paste of 4000 lines arrives whole", got === text, { got: got.length, sent: text.length, from: [...text].findIndex((_, i) => text[i] !== got[i]) });
  const long = "x".repeat(20000);
  if (!WINDOWS) {
    await page.eval(`(async () => { await ${PANE}.session.run("clear; printf %s ${long} | wc -c"); return true; })()`);
    check("a line of 20000 letters runs", await until(`/\\n\\s*20000\\b/.test(${LAST})`, 40) !== null);
    // Into a shell that only starts
    await page.eval(`(async () => { await ${PANES}.add(); await ${PANE}.session.run("clear; printf %s ${long.slice(0, 5000)} | wc -c\\necho sec''ond"); return true; })()`);
    check("also in a shell that has just started", await until(`/\\n\\s*5000\\b[^]*\\nsecond/.test(${LAST})`, 40) !== null, await page.eval(LAST));
  }
};

// Screens full of signs that are wider than their cells, each of which has to be fitted
const crowded = async () => {
  const took = await page.eval(`(async () => {
    const { terminal } = ${PANE}.session, out = [], frame = () => new Promise((done) => requestAnimationFrame(done));
    for (const line of ["Xa".repeat(30), "Ⅷa①b∰c".repeat(10)]) {
      const start = performance.now();
      for (let i = 0; i < 60; i++) { terminal.write((line + "\\r\\n").repeat(terminal.rows)); await frame(); }
      await new Promise((done) => terminal.write("", done));
      await frame();
      out.push(Math.round(performance.now() - start));
    }
    return out;
  })()`);
  check("a screen full of signs that are too wide is drawn about as fast as letters", took[1] < 5 * took[0], took);
  await type(`${CLEAR}\r`);
};

// Closed while the shell is still starting, sooner and later
const hasty = async () => {
  const pids = [];
  for (let after = 0; after < 1500; after += 50) {
    pids.push(await page.eval(`(async () => {
      await ${PANES}.add();
      const pane = ${PANE}, { session } = pane;
      for (let i = 0; i < 200 && !session.shell?.process?.pid; i++) await new Promise((done) => setTimeout(done, 5));
      const { pid } = session.shell.process;
      await new Promise((done) => setTimeout(done, ${after}));
      pane.host.done(session);
      return pid;
    })()`));
  }
  const start = Date.now();
  while (stillRun(pids).length > 0 && Date.now() - start < (WINDOWS ? 20000 : 2000)) await sleep(200);
  const stay = stillRun(pids);
  check(`${pids.length} terminals that were closed while they started leave no process`, stay.length === 0, stay);
};

const many = async () => {
  const before = await memory();
  const pids = [];
  for (let i = 0; i < 12; i++) {
    await page.eval(`(async () => { for (let i = 0; i < 4; i++) await ${PANES}.add(); const p = ${PANE}; p.find.open(p.session); return true; })()`);
    pids.push(...await page.eval(`${PANE}.sessions.map((s) => s.shell?.process.pid).filter(Boolean)`));
    await page.eval(`(() => { const p = ${PANE}; while (p.sessions.length > 1) p.host.done(p.session); return true; })()`);
  }
  await page.eval(`(async () => { for (let i = 0; i < 101; i++) await ${PANES}.toggle(); return true; })()`);
  await page.eval(`(async () => { if (!${PANE}.shown || !${PANE}.hasFocus()) await ${PANES}.toggle(); return true; })()`);
  const kept = await page.eval(`${PANES}.sessions().map((s) => s.shell?.process.pid)`);
  const closed = [...new Set(pids)].filter((pid) => !kept.includes(pid)), start = Date.now();
  // Windows takes its time to end that many
  while (stillRun(closed).length > 0 && Date.now() - start < (WINDOWS ? 30000 : 2000)) await sleep(100);
  log("the last of them ended after", Date.now() - start, "ms");
  const stay = stillRun(closed), after = await memory();
  check("48 terminals that were opened and closed leave no process", new Set(pids).size >= 48 && stay.length === 0, { pids: pids.length, stay });
  check("and little memory", after - before < 15, { before, after });
  log(`memory ${before} MB, then ${after} MB`);
  await type(`${CLEAR}; echo sti''ll\r`);
  check("the one that was shown and hidden a hundred times still works", await shows("still", 10) !== null, await page.eval(`({ shown: ${PANE}?.shown, sessions: ${PANE}?.sessions.length, focus: ${PANE}?.hasFocus(), last: ${LAST} })`));
};

const moved = async () => {
  // When its size changes, the console of Windows may drop a line
  const all = ({ count }) => (WINDOWS ? [99, 100] : [100]).some((many) => count.endsWith(`/ ${many}`));
  await type(`${CLEAR}; node lines.mjs 100\r`);
  await shows("DONE100");
  const shell = await page.eval(`${PANE}.session.shell.process.pid`);
  await page.eval(`(async () => { const leaf = app.workspace.getMostRecentLeaf(); const other = app.workspace.createLeafBySplit(leaf, "vertical"); await other.openFile(app.vault.getAbstractFileByPath("b.md")); other.parent.insertChild(0, leaf); app.workspace.setActiveLeaf(leaf, { focus: true }); await new Promise((r) => setTimeout(r, 600)); return true; })()`);
  const there = await find("quick");
  check("a tab that is moved to another part of the window keeps its shell, and one can find in it", all(there) && await page.eval(`${PANE}.session.shell.process.pid`) === shell, { ...there, first: await page.eval(`Array.from({ length: 6 }, (_, y) => ${PANE}.session.terminal.buffer.active.getLine(y)?.translateToString(true))`) });
  await key("Escape");
  await page.eval(`(async () => { app.workspace.moveLeafToPopout(app.workspace.getMostRecentLeaf()); await new Promise((r) => setTimeout(r, 2500)); return true; })()`);
  const pane = `[...${PANES}.panes.values()].find((p) => p.el.ownerDocument !== document)`;
  const away = await page.eval(`(async () => {
    const p = ${pane};
    if (!p) return null;
    require("electron").remote.BrowserWindow.getAllWindows().forEach((w) => w.setOpacity(0));
    p.find.open(p.session);
    const field = p.find.el.querySelector("input");
    field.value = "quick";
    field.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 500));
    const { terminal } = p.session, { width } = terminal._core._renderService.dimensions.css.cell;
    return { count: p.find.el.querySelector("span").textContent, pid: p.session.shell.process.pid, marks: p.session.finder.drawn.length, links: p.session.linksOn(p.session.terminal.buffer.active.viewportY + 2).length, fits: terminal.cols * width <= p.session.el.clientWidth };
  })()`);
  check("and so does one that is moved into a window of its own", away?.pid === shell && all(away) && away.marks > 0 && away.links > 0 && away.fits, away);
};

// What a file that is shown by mistake may have in it
const hostile = async () => {
  await type(`${CLEAR}\r`);
  await sleep(500);
  const stood = await longest(async () => {
    await type("node huge.mjs\r");
    await shows("==========\nDONEhuge", 200);
  });
  check("numbers far too large in control codes do not hold the page up", stood < 500 && await shows("==========\nDONEhuge", 1) !== null, { stood, last: await page.eval(LAST) });
  const before = await page.eval(`({ sessions: ${PANES}.sessions().length, pid: ${PANE}.session.shell.process.pid })`);
  await type(`${CLEAR}; node told.mjs\r`);
  await shows("DONEtold", 20);
  await sleep(1500);
  await type("echo sti''ll\r");
  const still = await shows("still", 10), after = await page.eval(`({ sessions: ${PANES}.sessions().length, pid: ${PANE}?.session?.shell?.process?.pid })`);
  check("what a program prints does not end a terminal in the name of its shell", still !== null && JSON.stringify(after) === JSON.stringify(before), { before, after });
};

// A closed tab whose terminal goes on out of sight, writing without end
const away = async () => {
  // Obsidian takes more than a second in a window of its own that is not in front
  const undo = async () => { await page.eval(`app.commands.executeCommandById("workspace:undo-close-pane")`); await until(`${PANES}.kept.size === 0 && !!${PANE}`); await sleep(300); };
  const detach = () => page.eval(`(async () => { app.workspace.getMostRecentLeaf().detach(); await new Promise((r) => setTimeout(r, 300)); return true; })()`);
  await page.eval(`(async () => { const { workspace } = app; if (activeDocument !== document) window.focus(); const leaf = workspace.getLeaf("tab"); await leaf.openFile(app.vault.getAbstractFileByPath("b.md")); workspace.setActiveLeaf(leaf, { focus: true }); await ${PANES}.add(); return true; })()`);
  await until(`${LAST}.trim().length > 1`);
  await type(`${CLEAR}; node endless.mjs\r`);
  await until(`${LAST}.includes("endless")`);
  await sleep(500);
  const written = `(() => { const s = [...${PANES}.kept.values()][0]?.pane.session, b = s?.terminal.buffer.active; return b ? parseInt(b.getLine(b.length - 3).translateToString(true)) : null; })()`;
  await detach();
  const first = await page.eval(written), before = await memory();
  const stood = await longest(() => sleep(5000));
  const second = await page.eval(written), after = await memory();
  check("while a closed tab's terminal writes without end, the page is as quick as ever, and takes no more memory", second > first + 1000 && stood < 100 && after - before < 15, { first, second, stood, before, after });
  log("a closed tab wrote", second - first, "lines in 5 s, the page stood still for", stood, "ms at most; memory", before, "MB, then", after, "MB");
  await undo();
  await type("\x03");
  await sleep(500);
  await type("echo ba''ck\r");
  check("opened again, it can be stopped and goes on", await shows("back", 20) !== null, await page.eval(LAST));
  // One that is out of sight when Obsidian is killed
  await type("sleep 600\r");
  await sleep(300);
  await detach();
  check("and it is kept once more", await page.eval(`${PANES}.kept.size`) === 1);
  await page.eval(`(async () => { const leaf = app.workspace.getMostRecentLeaf(); app.workspace.setActiveLeaf(leaf, { focus: true }); if (!${PANE}) await ${PANES}.add(); return true; })()`);
};

try {
  page = await app.connect();
  await app.hide(page);
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await ready(page);
  await page.eval(`(async () => { await app.workspace.getLeaf(false).openFile(app.vault.getAbstractFileByPath("a.md")); return true; })()`);
  await page.eval(`(async () => { await ${PANES}.add(); return true; })()`);
  await until(`${LAST}.trim().length > 1`);
  const parts = { speed, finding, pouring, pastes, crowded, hostile, many, hasty, moved, away };
  for (const name of chosen?.split(",") ?? Object.keys(parts)) await parts[name]();
  const shells = await page.eval(`${PANES}.sessions().map((s) => s.shell?.process.pid).filter(Boolean)`);
  // One that is still busy, too
  await type("sleep 600\r");
  await sleep(300);
  killed = async () => {
    await sleep(WINDOWS ? 4000 : 1500);
    check("an Obsidian that is killed leaves no shell", shells.length > 0 && stillRun(shells).length === 0, stillRun(shells));
  };
  const errors = await page.eval(`window.__errors`);
  check("no error on the page", errors.length === 0, errors);
} catch (error) {
  failures.push(String(error));
  log("FAIL", error);
} finally {
  page?.close();
  app.stop();
}
await killed?.();
log(failures.length === 0 ? "ALL OK" : `${failures.length} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
