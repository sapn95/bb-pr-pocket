// Bundles the shared interface into the one script that both apps inject.
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

await build({
  entryPoints: [at("src/app.mjs")],
  outfile: at("dist/pocket.js"),
  bundle: true,
  format: "iife",
  target: ["chrome111", "safari17.5"],
  charset: "utf8",
  legalComments: "inline",
});
