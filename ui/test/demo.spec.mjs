// The real interface against the demo server, the way a visitor uses it.
import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { demoServer, scriptFrom } from "../demo/serve.mjs";

const PASSWORD = "only-for-this-test";
const bundle = readFileSync(new URL("../dist/pocket.js", import.meta.url), "utf8");

const it = test.extend({
  origin: async ({ page }, use) => {
    const server = demoServer({ password: PASSWORD, secure: false });
    await new Promise((done) => server.listen(0, "127.0.0.1", done));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.addInitScript(bundle.replace('"__POCKET_ORIGIN__"', JSON.stringify(origin)));
    await page.goto(`${origin}/dashboard`, { waitUntil: "commit" });
    await page.getByLabel("User").fill("demo");
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await use(origin);
    server.closeAllConnections();
    server.close();
  },
});

it("sign in, approve and merge", async ({ page, origin }) => {
  expect(origin).toBeTruthy();
  await expect(page.getByRole("button", { name: "All 4" })).toBeVisible();
  await page.getByRole("button", { name: "Not reviewed 2" }).click();
  await page.getByText("Never charge less than nothing").click();
  await expect(page.getByText("Needs one more approval.")).toBeVisible();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unapprove" })).toBeVisible();
  await page.getByRole("button", { name: "Merge", exact: true }).click();
  await page.getByRole("button", { name: "Merge now" }).click();
  await expect(page.getByText("merged", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("button", { name: "All 3" })).toBeVisible();
});

it("diff with a comment, files of a branch and code search", async ({ page, origin }) => {
  await page.getByText("Follow the dark mode of the device").click();
  await page.getByRole("link", { name: "src/theme.css modify" }).click();
  await expect(page.getByText("+ @media (prefers-color-scheme: dark) {")).toBeVisible();
  await expect(page.getByText("Is #111 dark enough for you?")).toBeVisible();
  await page.goto(`${origin}/dashboard#/repo/SHOP/storefront/branches`);
  await page.getByRole("link", { name: "feature/dark-mode" }).click();
  await page.getByRole("link", { name: "src/" }).click();
  await page.getByRole("link", { name: "theme.css" }).click();
  await expect(page.getByText("color-scheme: light dark;")).toBeVisible();
  await page.getByRole("link", { name: "Search", exact: true }).click();
  await page.getByLabel("Search repositories and code").fill("voucher");
  await expect(page.getByText("checkout/total.py")).toBeVisible();
});

test("works in a plain browser, without the app around it", async ({ page }) => {
  const script = scriptFrom(bundle);
  const server = demoServer({ password: PASSWORD, secure: false, script });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const failures = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.getByLabel("User").fill("demo");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByText("Follow the dark mode of the device").click();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  expect(failures).toEqual([]);
  server.closeAllConnections();
  server.close();
});
