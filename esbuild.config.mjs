import { readFile } from "node:fs/promises";
import { builtinModules } from "node:module";
import esbuild from "esbuild";

// `node esbuild.config.mjs production` builds once. Without the argument it rebuilds on every change.
const production = process.argv[2] === "production";

// Two defects of @xterm/xterm 6.0.0 are mended in the build. A build with another version, in which they read
// otherwise, fails here.
const MENDED = [
  // The width of a letter was taken in whole pixels: far to the right, text stood a few pixels beside its cell.
  ["i.offsetWidth/32}", "i.getBoundingClientRect().width/32}"],
  // Inverse text was made readable by the color of plain text, not its own, and came out gray.
  ["default:this._applyMinimumContrast(f,it,p.foreground,", "default:this._applyMinimumContrast(f,it,fi?p.background:p.foreground,"],
];
const mendXterm = {
  name: "mend-xterm",
  setup(build) {
    build.onLoad({ filter: /@xterm[\\/]xterm[\\/]lib[\\/]xterm\.mjs$/ }, async ({ path }) => {
      let contents = await readFile(path, "utf8");
      for (const [is, better] of MENDED) {
        if (contents.split(is).length !== 2) throw new Error(`xterm.mjs has no ${is}`);
        contents = contents.replace(is, better);
      }
      return { contents };
    });
  },
};

// The font of font/ goes with its license, which main.js has to have in it: a plugin is three files.
const fontLicense = await readFile("font/OFL.txt", "utf8");

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  outfile: "main.js",
  bundle: true,
  format: "cjs",
  target: "es2020",
  plugins: [mendXterm],
  // Without a Buffer, @xterm/addon-unicode-graphemes unpacks its table as in a browser. One of Node.js may lie anywhere
  // in a block of memory, which the addon does not know, and it then never ends.
  define: { Buffer: "undefined" },
  loader: { ".woff2": "dataurl" },
  banner: { js: `/*!\nThe letters of Korean in this file are those of D2Coding, under another name (font/hangul.py):\n\n${fontLicense}*/` },
  external: ["obsidian", "electron", "@codemirror/view", ...builtinModules.map((name) => `node:${name}`)],
  minify: production,
  sourcemap: production ? false : "inline",
  logLevel: "info",
});

if (production) {
  await context.rebuild();
  await context.dispose();
} else {
  await context.watch();
}
