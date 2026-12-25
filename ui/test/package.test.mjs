import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// The bundle runs in the apps, with the session of whoever is signed in. A library in it that is
// listed as a development dependency is left out by `npm audit --omit=dev` and by every other
// tool that tells what ships from what only builds.
test("the dependencies are the libraries the interface is made of", () => {
  const bundled = new Set();
  for (const file of readdirSync(new URL("../src/", import.meta.url))) {
    const imports = read(`../src/${file}`).matchAll(/\b(?:from|import)\s*\(?\s*"([^"]+)"/g);
    for (const [, name] of imports) {
      if (/^[./]/.test(name)) continue;
      // "@scope/name/file" and "name/file" both belong to a package.
      bundled.add(
        name
          .split("/")
          .slice(0, name.startsWith("@") ? 2 : 1)
          .join("/"),
      );
    }
  }
  const { dependencies = {} } = JSON.parse(read("../package.json"));
  assert.deepEqual([...bundled].sort(), Object.keys(dependencies).sort());
});
