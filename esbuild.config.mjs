import esbuild from "esbuild";
import { builtinModules } from "node:module";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8").trim().replaceAll("*/", "* /");

const BRAIN_ATTRIBUTION = [
  "Brain mesh (embedded as brain.glb)",
  'Title: "Brain Model"',
  "Author: Nevit Dilmen, via NIH 3D (https://3d.nih.gov/entries/3DPX-002739)",
  "License: Creative Commons Attribution 4.0 International (CC BY 4.0)",
  "License URL: https://creativecommons.org/licenses/by/4.0/",
  "Modifications: decimated by vertex clustering, rotated, rescaled and recentered, and given a per-vertex curvature attribute.",
].join("\n");

const SECTIONS = [
  ["Bot Galaxy (this plugin), MIT License", read("LICENSE")],
  ["three.js, MIT License (bundled library, see also assets/LICENSE-three.txt)", read("assets/LICENSE-three.txt")],
  ["Press Start 2P font (embedded), SIL Open Font License 1.1 (assets/LICENSE-press-start-2p.txt)", read("assets/LICENSE-press-start-2p.txt")],
  ["VT323 font (embedded), SIL Open Font License 1.1 (assets/LICENSE-vt323.txt)", read("assets/LICENSE-vt323.txt")],
  ["Brain mesh attribution (assets/LICENSE-brain.md)", BRAIN_ATTRIBUTION],
  [
    "Intro artwork (embedded as intro-hands.json)",
    'ASCII rendering of a detail of "The Creation of Adam" by Michelangelo Buonarroti (c. 1508-1512), public domain, via Wikimedia Commons.',
  ],
];

const banner = `/*\nTHIRD-PARTY NOTICES AND LICENSES\nSee also NOTICE in the source repository.\n\n${SECTIONS.map(([title, body]) => `==== ${title} ====\n\n${body}`).join("\n\n")}\n*/`;

const production = process.argv[2] === "production";

const context = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: [
    "obsidian",
    "electron",
    "@codemirror/autocomplete",
    "@codemirror/collab",
    "@codemirror/commands",
    "@codemirror/language",
    "@codemirror/lint",
    "@codemirror/search",
    "@codemirror/state",
    "@codemirror/view",
    "@lezer/common",
    "@lezer/highlight",
    "@lezer/lr",
    ...builtinModules,
  ],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  sourcemap: production ? false : "inline",
  treeShaking: true,
  minify: production,
  loader: { ".glb": "binary", ".woff2": "dataurl" },
  banner: { js: banner },
  outfile: "main.js",
});

if (production) {
  await context.rebuild();
  process.exit(0);
}

await context.watch();
