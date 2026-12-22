// Joins the two source files into the one script that both apps inject.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const read = (name) => readFileSync(new URL(`src/${name}`, import.meta.url), "utf8");
const core = read("core.mjs").replace(/^export /gm, "");
const app = read("app.mjs").replace(/^import [\s\S]*? from "\.\/core\.mjs";\n/m, "");
if (/^\s*(import|export) /m.test(core + app)) throw new Error("module syntax left in the bundle");

mkdirSync(new URL("dist/", import.meta.url), { recursive: true });
writeFileSync(
  new URL("dist/pocket.js", import.meta.url),
  `(() => {\n"use strict";\n${core}\n${app}\n})();\n`,
);
