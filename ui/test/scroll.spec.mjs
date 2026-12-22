import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";

// A phone has a touch screen, and with one Chromium loads the original page over ours.
test.use({ hasTouch: true });

const source = readFileSync(new URL("../dist/pocket.js", import.meta.url), "utf8");
const repos = Array.from({ length: 40 }, (_, i) => ({
  name: `Repo ${i}`,
  slug: `repo-${i}`,
  project: { key: `P${i % 2}`, name: `Project ${i % 2}` },
}));

let server;
let origin;
test.beforeAll(async () => {
  server = createServer((request, response) => {
    const rest = request.url.startsWith("/rest/");
    response.writeHead(200, { "Content-Type": rest ? "application/json" : "text/html" });
    const only = /projectkey=(\w+)/.exec(request.url)?.[1];
    const values = repos.filter((repo) => !only || repo.project.key === only);
    const page = "<!doctype html><html><head></head><body><p>original</p></body></html>";
    response.end(rest ? JSON.stringify({ values, isLastPage: true }) : page);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  origin = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test("only the list scrolls, and projects lead to their repositories", async ({ page }) => {
  await page.addInitScript({
    content: source.replace('"__POCKET_ORIGIN__"', JSON.stringify(origin)),
  });
  await page.goto(`${origin}/dashboard#/repos`, { waitUntil: "commit" });
  await expect(page.getByText("Repo 39")).toHaveCount(1);
  await expect(page.getByText("original")).toHaveCount(0);

  const header = page.getByRole("heading", { name: "Repositories", exact: true });
  const before = await header.boundingBox();
  await page.getByText("Repo 39").scrollIntoViewIfNeeded();
  await expect(page.getByText("Repo 39")).toBeInViewport();
  await expect(page.getByText("Project 0")).not.toBeInViewport();
  expect(await header.boundingBox()).toEqual(before);
  await expect(page.getByRole("link", { name: "Search", exact: true })).toBeInViewport();
  const { height, inner } = await page.evaluate(() => ({
    height: document.documentElement.scrollHeight,
    inner: window.innerHeight,
  }));
  expect(height).toBeLessThanOrEqual(inner);

  await page.getByText("Project 1").click();
  await expect(page.getByText("Repo 39")).toHaveCount(1);
  await expect(page.getByText("Repo 38")).toHaveCount(0);
});
