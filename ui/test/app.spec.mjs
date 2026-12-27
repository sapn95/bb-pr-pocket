import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { expect, test } from "@playwright/test";

const bundle = readFileSync(new URL("../dist/pocket.js", import.meta.url), "utf8");
const user = (displayName) => ({ user: { displayName } });
const project = { key: "EX" };
const repository = { slug: "demo", name: "Demo", project };
const last = (values) => ({ values, isLastPage: true });
const file = (name) => ({ toString: name });
const pr = {
  id: 7,
  title: "Add <img src=x onerror=alert(1)> support",
  description: [
    "<script>window.hacked = 1</script><img src=x onerror=window.hacked=2>",
    "[bad](javascript:window.hacked=3) [other](https://git.example.org/a)",
    "| Package | Age |\n|---|---|\n| `left-pad` | ![age](https://badge.example.org/a){height=20} |",
    ...Array.from({ length: 20 }, (_, i) => `Paragraph ${i}`),
  ].join("\n\n"),
  state: "OPEN",
  updatedDate: Date.now() - 3600000,
  author: user("Example Author"),
  reviewers: [{ ...user("Example Reviewer"), status: "APPROVED" }],
  fromRef: { displayId: "feature/x", latestCommit: "abc" },
  toRef: { displayId: "main", repository },
  properties: { commentCount: 2, openTaskCount: 1 },
};
const comment = {
  id: 1,
  text: "Please rename",
  author: { displayName: "Example Reviewer" },
  createdDate: Date.now(),
};
const line = { source: 0, destination: 1, line: "hello", commentIds: [1] };
const hunk = { sourceLine: 1, sourceSpan: 0, destinationLine: 1, destinationSpan: 1 };
const repo = "/rest/api/latest/projects/EX/repos/demo";
const base = `${repo}/pull-requests/7`;
const answers = {
  "/rest/api/latest/dashboard/pull-requests": last([pr]),
  "/rest/api/latest/profile/recent/repos": last([repository]),
  "/rest/api/latest/repos": last([repository]),
  "/rest/build-status/latest/commits/stats/abc": { successful: 1 },
  "/rest/search/latest/search": {
    code: last([
      {
        file: "src/new.txt",
        repository,
        hitContexts: [[{ line: 1, text: "say &lt;b&gt; <em>hello</em>" }]],
      },
    ]),
  },
  [`${repo}/branches`]: last([
    {
      id: "refs/heads/feature/x",
      displayId: "feature/x",
      metadata: { "p:outgoing-pull-request-metadata": { pullRequest: { id: 7 } } },
    },
  ]),
  [`${repo}/browse/`]: { children: last([{ type: "DIRECTORY", path: file("src") }]) },
  [`${repo}/browse/src`]: { children: last([{ type: "FILE", path: file("new.txt") }]) },
  [`${repo}/browse/src/new.txt`]: { lines: [{ text: "file content" }], isLastPage: true },
  [`${repo}/pull-requests`]: last([pr]),
  [base]: pr,
  [`${base}/merge`]: { canMerge: false, vetoes: [{ summaryMessage: "Needs 1 approval" }] },
  [`${base}/changes`]: last([
    { path: file("src/new.txt"), srcPath: file("src/old.txt"), type: "MOVE" },
    { path: file("z.txt"), type: "ADD" },
  ]),
  [`${base}/activities`]: last([
    {
      action: "COMMENTED",
      commentAction: "ADDED",
      comment,
      commentAnchor: { path: "src/new.txt", line: 1 },
    },
  ]),
  [`${base}/diff/src/new.txt`]: {
    diffs: [
      {
        lineComments: [comment],
        hunks: [{ ...hunk, segments: [{ type: "ADDED", lines: [line] }] }],
      },
    ],
  },
  [`${base}/diff/z.txt`]: { diffs: [{ binary: true }] },
};

const reviewed = (status) => ({
  ...pr,
  reviewers: [{ user: { displayName: "Example Me", name: "me", slug: "me-slug" }, status }],
});

// A stand-in server with a strict CSP and a page of its own, which must never run.
const it = test.extend({
  server: async ({ page }, use) => {
    const state = {
      seen: [],
      bodies: [],
      signedOut: null,
      missing: new Set(),
      override: {},
      refuse: false,
      user: "me",
      hook: () => false,
    };
    const server = createServer((request, response) => {
      const url = new URL(request.url, "http://localhost");
      state.seen.push(`${request.method} ${url.pathname}${url.search}`);
      const json = (status, body) => {
        response.writeHead(status, {
          "Content-Type": "application/json",
          "X-AUSERNAME": state.user,
        });
        response.end(JSON.stringify(body));
      };
      if (url.pathname.startsWith("/rest/")) {
        if (state.hook({ request, response, path: url.pathname, json })) return;
        if (state.signedOut === 302) {
          response.writeHead(302, {
            Location: `http://localhost:${server.address().port}/authorize`,
          });
          return response.end();
        }
        if (state.signedOut) return json(state.signedOut, {});
        if (request.method === "PUT") {
          let body = "";
          request.on("data", (chunk) => (body += chunk));
          request.on("end", () => {
            state.bodies.push(JSON.parse(body));
            if (state.refuse) return json(409, { errors: [{ message: "Newer commit" }] });
            state.override[base] = reviewed(JSON.parse(body).status);
            json(200, {});
          });
          return;
        }
        const answer = state.override[url.pathname] ?? answers[url.pathname];
        return answer && !state.missing.has(url.pathname) ? json(200, answer) : json(404, {});
      }
      if (url.pathname === "/original.js") {
        response.writeHead(200, { "Content-Type": "text/javascript" });
        return response.end("window.originalRan = true;");
      }
      response.writeHead(200, {
        "Content-Type": "text/html",
        "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'",
      });
      response.end(`<!doctype html><title>x</title><h1>Original page</h1>
        <script src="/original.js"></script>`);
    });
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    state.origin = `http://127.0.0.1:${port}`;
    state.other = `http://localhost:${port}`;
    await page.addInitScript(bundle.replace('"__POCKET_ORIGIN__"', JSON.stringify(state.origin)));
    // The app stops the original page, so its load event never comes.
    state.open = (hash = "") =>
      page.goto(`${state.origin}/dashboard${hash}`, { waitUntil: "commit" });
    await use(state);
    server.closeAllConnections();
    server.close();
  },
});

it("inbox, pull request and diff", async ({ page, server }) => {
  const dialogs = [];
  page.on("dialog", (dialog) => dialogs.push(dialog.message()));
  await server.open();
  await expect(page.getByText(pr.title)).toBeVisible();
  await expect(page.getByText("Build passed")).toBeVisible();
  await expect(page.getByText("Original page")).toHaveCount(0);
  // Chromium may still preload the script. It must not run.
  expect(await page.evaluate(() => window.originalRan)).toBeUndefined();
  // An engine that holds back painting also holds back animation frames.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  // The style has to survive the CSP.
  await expect(page.locator("a.item")).toHaveCSS("padding-left", "16px");

  // What it is about and who wrote it must not look the same.
  const colour = (text) => page.getByText(text).evaluate((node) => getComputedStyle(node).color);
  expect(await colour("EX/demo #7")).not.toBe(await colour("Example Author"));
  const field = page.getByLabel("Search title, repository, branch or person");
  await field.fill("nothing like it");
  await expect(page.getByText("No match.")).toBeVisible();
  await field.fill("author demo");
  await expect(page.getByText(pr.title)).toBeVisible();

  // The label belongs right under its icon.
  const tab = page.getByRole("link", { name: "Search", exact: true });
  const icon = await tab.locator("svg").boundingBox();
  const label = await tab.locator("span").boundingBox();
  expect(label.y - (icon.y + icon.height)).toBeLessThan(6);

  await page.getByText(pr.title).click();
  await expect(page.getByText("✓ Approved")).toBeVisible();
  await expect(page.locator("td")).toHaveText(["left-pad"]);
  await expect(page.getByRole("link", { name: "bad" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "other" })).toHaveAttribute(
    "href",
    "pocket://open?url=https%3A%2F%2Fgit.example.org%2Fa",
  );
  // The policy above would block the scripts anyway, so no element of theirs may exist at all.
  await expect(page.locator("header img, main img, main script")).toHaveCount(0);
  await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
  await expect(page.getByText("Paragraph 19")).not.toBeInViewport();
  await page.getByRole("button", { name: "Show all" }).click();
  await page.getByText("Paragraph 19").scrollIntoViewIfNeeded();
  await expect(page.getByText("Paragraph 19")).toBeInViewport();
  await page.getByRole("link", { name: "src/new.txt move from src/old.txt" }).click();
  await expect(page.getByText("+ hello")).toBeVisible();
  await expect(page.getByText("Please rename")).toBeVisible();
  expect(server.seen.some((s) => s.includes("srcPath=src%2Fold.txt"))).toBe(true);
  await page.getByRole("link", { name: "Next file" }).click();
  await expect(page.getByText("Binary file")).toBeVisible();

  await page.goBack({ waitUntil: "commit" });
  await expect(page.getByText("+ hello")).toBeVisible();
  await page.goBack({ waitUntil: "commit" });
  await expect(page.getByText("✓ Approved")).toBeVisible();

  expect(dialogs).toEqual([]);
  expect(server.seen.filter((s) => !s.startsWith("GET "))).toEqual([]);
});

it("the inbox shows your own verdict and can filter by it", async ({ page, server }) => {
  const mine = (id, status) => ({ ...reviewed(status), id, title: `Change ${id}` });
  server.override["/rest/api/latest/dashboard/pull-requests"] = last([
    mine(1, "UNAPPROVED"),
    mine(2, "NEEDS_WORK"),
    mine(3, "APPROVED"),
    mine(4, "UNAPPROVED"),
  ]);
  server.override[`${repo}/pull-requests/4`] = mine(4, "UNAPPROVED");
  await server.open();
  const cards = page.locator("a.item");
  const chip = (name) => page.getByRole("button", { name });
  await expect(cards).toHaveCount(4);
  await expect(cards.filter({ hasText: "Change 1" })).toContainText("Not reviewed yet");
  await expect(cards.filter({ hasText: "Change 2" })).toContainText("You: needs work");
  await expect(cards.filter({ hasText: "Change 3" })).toContainText("You approved");
  await chip("Approved 1").click();
  await expect(page.locator("a.item .title")).toHaveText(["Change 3"]);
  await chip("Needs work 1").click();
  await expect(page.locator("a.item .title")).toHaveText(["Change 2"]);
  await chip("Not reviewed 2").click();
  await expect(page.locator("a.item .title")).toHaveText(["Change 1", "Change 4"]);
  await page.getByLabel("Search title").fill("change 4");
  await expect(cards).toHaveCount(1);

  // The choice is still there on the way back.
  await cards.click();
  await expect(page.getByRole("button", { name: "Needs work" })).toBeVisible();
  await page.goBack({ waitUntil: "commit" });
  await expect(chip("Not reviewed 2")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Search title")).toHaveValue("change 4");
  await expect(cards).toHaveCount(1);

  // Your own pull requests have no verdict of yours.
  await page.getByRole("link", { name: "Mine" }).click();
  await expect(page.getByRole("link", { name: "Mine" })).toHaveAttribute("aria-current", "page");
  await expect(chip("Approved 1")).toHaveCount(0);
});

it("approve and take it back", async ({ page, server }) => {
  server.override[base] = reviewed("UNAPPROVED");
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByRole("button", { name: "Needs work" })).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("button", { name: "Unapprove" }).click();
  await expect(page.getByRole("button", { name: "Needs work" })).toBeVisible();
  expect(server.bodies).toEqual([
    { status: "APPROVED", lastReviewedCommit: "abc" },
    { status: "UNAPPROVED", lastReviewedCommit: "abc" },
  ]);
  expect(server.seen).toContain(`PUT ${base}/participants/me-slug`);
});

it("a build that is not green asks first, and a refusal is shown", async ({ page, server }) => {
  server.override[base] = reviewed("UNAPPROVED");
  server.override["/rest/build-status/latest/commits/stats/abc"] = { successful: 1, inProgress: 1 };
  server.refuse = true;
  await server.open("#/pr/EX/demo/7");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("The build is still running.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(server.bodies).toEqual([]);
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByRole("button", { name: "Approve anyway" }).click();
  await expect(page.getByText("Not saved: Newer commit")).toBeVisible();
});

// Answers a merge like the server does, and counts what the page sends.
function mergeable({ page, server }, answer) {
  const sent = [];
  server.override[base] = { ...pr, version: 3 };
  server.override[`${base}/merge`] = { canMerge: true, vetoes: [] };
  page.on("request", (request) => {
    if (request.method() === "POST") sent.push(request.url().replace(server.origin, ""));
  });
  server.hook = ({ request, path, json }) => {
    if (request.method !== "POST" || path !== `${base}/merge`) return false;
    answer({ request, json });
    return true;
  };
  return sent;
}

it("merging asks first, and then the page shows it", async ({ page, server }) => {
  const sent = mergeable({ page, server }, ({ json }) => {
    server.override[base] = { ...pr, version: 4, state: "MERGED" };
    json(200, {});
  });
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByText("Ready to merge")).toBeVisible();
  await page.getByRole("button", { name: "Merge" }).click();
  await expect(page.getByText("Merge feature/x into main?")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Merge" }).click();
  await page.getByRole("button", { name: "Merge now" }).click();
  await expect(page.getByText("merged", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Merge/ })).toHaveCount(0);
  expect(sent).toEqual([`${base}/merge?version=3`]);
});

it("the merge carries the message that the server suggests", async ({ page, server }) => {
  const bodies = [];
  mergeable({ page, server }, ({ json }) => json(200, {}));
  page.on("request", (request) => {
    if (request.method() === "POST") bodies.push(request.postDataJSON());
  });
  const suggestion = `${base}/commit-message-suggestion`;
  const merge = async () => {
    await page.getByRole("button", { name: "Merge" }).click();
    await page.getByRole("button", { name: "Merge now" }).click();
  };
  server.override[suggestion] = { title: "Example (by a bot)", body: "approved by Ann" };
  await server.open("#/pr/EX/demo/7");
  await merge();
  await expect.poll(() => bodies.length).toBe(1);
  const message = "Example (by a bot)\n\napproved by Ann";
  expect(bodies[0]).toEqual({ version: 3, message, autoSubject: false });

  // An older server does not know the question, and then its own default has to do.
  delete server.override[suggestion];
  server.missing.add(suggestion);
  await merge();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]).toEqual({ version: 3 });
});

it("Merge waits in the bar at the bottom and moves nothing there", async ({ page, server }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  server.override[base] = reviewed("UNAPPROVED");
  const bar = page.getByRole("group", { name: "Actions" });
  const approve = bar.getByRole("button", { name: "Approve", exact: true });
  const hold = held(server, "GET", "/merge");
  await server.open("#/pr/EX/demo/7");
  await expect(bar.getByText("Merge")).toBeVisible();
  await expect(bar.getByRole("button", { name: "Merge" })).toHaveCount(0);
  const before = await approve.boundingBox();
  await expect.poll(() => hold.answer !== null).toBe(true);
  hold.answer(200, { canMerge: true, vetoes: [] });
  await expect(bar.getByRole("button", { name: "Merge" })).toBeInViewport();
  expect(await approve.boundingBox()).toEqual(before);
});

it("what the server vetoes has no merge button", async ({ page, server }) => {
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByText("Needs 1 approval")).toBeVisible();
  await expect(page.getByRole("button", { name: /Merge/ })).toHaveCount(0);
});

it("a commit that came in the meantime stops the merge", async ({ page, server }) => {
  const sent = mergeable({ page, server }, ({ json }) => json(200, {}));
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByText("Ready to merge")).toBeVisible();
  server.override[base] = { ...pr, version: 4, fromRef: { ...pr.fromRef, latestCommit: "def" } };
  await page.getByRole("button", { name: "Merge" }).click();
  await expect(page.getByText("This has changed in the meantime.")).toBeVisible();
  expect(sent).toEqual([]);
});

for (const [name, answer, text] of [
  [
    "a veto",
    ({ json }) =>
      json(409, {
        errors: [
          { message: "Merging has been vetoed.", vetoes: [{ summaryMessage: "No issue key" }] },
        ],
      }),
    "Not merged: No issue key.",
  ],
  [
    "a refusal",
    ({ json }) => json(409, { errors: [{ message: "Out of date" }] }),
    "Not merged: Out of date",
  ],
  // Bitbucket says 401 here, which must not lead to the sign-in page.
  [
    "a missing right",
    ({ json }) => json(401, {}),
    "Not merged: You are not allowed to merge here.",
  ],
  ["a server error", ({ json }) => json(503, {}), "Reload to see whether it was merged."],
  [
    "a lost connection",
    ({ request }) => request.socket.destroy(),
    "Reload to see whether it was merged.",
  ],
]) {
  it(`${name} while merging is shown and nothing is sent twice`, async ({ page, server }) => {
    const sent = mergeable({ page, server }, answer);
    server.override["/rest/build-status/latest/commits/stats/abc"] = { failed: 1 };
    await server.open("#/pr/EX/demo/7");
    await page.getByRole("button", { name: "Merge" }).click();
    await expect(page.getByText("The build failed.")).toBeVisible();
    await page.getByRole("button", { name: "Merge anyway" }).click();
    await expect(page.getByText(text)).toBeVisible();
    await expect(page.getByText("Ready to merge")).toHaveCount(0);
    await page.waitForTimeout(1000);
    expect(sent).toHaveLength(1);
  });
}

it("repository, branches and files", async ({ page, server }) => {
  await server.open();
  await page.getByRole("link", { name: "Repositories" }).click();
  await page.getByRole("link", { name: "Demo EX" }).click();
  await expect(page.getByRole("link", { name: "#7" })).toBeVisible();
  await page.getByLabel("Find a branch").fill("fea");
  await expect.poll(() => server.seen.some((s) => s.includes("filterText=fea"))).toBe(true);
  await page.getByRole("link", { name: "feature/x" }).click();
  await page.getByRole("link", { name: "src/" }).click();
  await page.getByRole("link", { name: "new.txt" }).click();
  await expect(page.getByText("file content")).toBeVisible();
  expect(server.seen.at(-1)).toContain("at=refs%2Fheads%2Ffeature%2Fx");
});

it("search shows hits as text and keeps them for the way back", async ({ page, server }) => {
  await server.open("#/search");
  await page.getByLabel("Search repositories and code").fill("hello");
  await expect(page.locator("mark")).toHaveText("hello");
  await expect(page.getByText("say <b> hello")).toBeVisible();
  await page.getByRole("link", { name: /src\/new.txt/ }).click();
  await expect(page.getByText("file content")).toBeVisible();
  await page.goBack({ waitUntil: "commit" });
  await expect(page.locator("mark")).toHaveText("hello");
  const sent = server.seen.filter((s) => !s.startsWith("GET "));
  expect(new Set(sent)).toEqual(new Set(["POST /rest/search/latest/search"]));
});

it("a server without code search still finds repositories", async ({ page, server }) => {
  server.missing.add("/rest/search/latest/search");
  await server.open("#/search?q=demo");
  await expect(page.getByText("Code search is not available")).toBeVisible();
  await expect(page.getByRole("link", { name: "Demo EX" })).toBeVisible();
});

it("a page that is not the dashboard is left alone", async ({ page, server }) => {
  for (const url of [`${server.origin}/login`, `${server.other}/dashboard`]) {
    await page.goto(url);
    await expect(page.getByText("Original page")).toBeVisible();
    expect(await page.evaluate(() => window.originalRan)).toBe(true);
  }
});

it("the accounts are one tap away on the main pages", async ({ page, server }) => {
  for (const hash of ["#/review", "#/repos", "#/search"]) {
    await server.open(hash);
    const link = page.getByRole("banner").getByRole("link", { name: "Accounts" });
    await expect(link).toHaveAttribute("href", "pocket://accounts");
  }
});

for (const scheme of ["dark", "light"]) {
  it(`${scheme} mode follows the phone`, async ({ page, server }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await server.open();
    const colour = scheme === "dark" ? "rgb(23, 28, 34)" : "rgb(255, 255, 255)";
    await expect(page.locator("a.item")).toHaveCSS("background-color", colour);
  });
}

for (const [name, status] of [
  ["a 401", 401],
  ["a redirect to a sign-in proxy", 302],
]) {
  it(`${name} leads to the login page, and a second one does not loop`, async ({
    page,
    server,
  }) => {
    server.signedOut = status;
    await server.open();
    await page.waitForURL(`${server.origin}/login?next=/dashboard`);
    await server.open();
    await expect(page.getByText("Signing in did not work.")).toBeVisible();
    await expect(page.getByRole("alert").getByRole("link", { name: "Accounts" })).toBeVisible();
  });
}

it("a short hiccup is not shown, a longer one can be tried again", async ({ page, server }) => {
  let failures = 1;
  server.hook = ({ path, json }) => {
    if (!path.endsWith("/dashboard/pull-requests") || failures-- <= 0) return false;
    json(503, {});
    return true;
  };
  await server.open();
  await expect(page.getByText(pr.title)).toBeVisible();

  failures = 3;
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByRole("alert")).toContainText("The server has a problem (503).");
  await expect(page.getByRole("link", { name: "Repositories" })).toBeVisible();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText(pr.title)).toBeVisible();
});

it("while waiting you can go elsewhere", async ({ page, server }) => {
  server.hook = ({ path }) => path.endsWith("/dashboard/pull-requests");
  await server.open();
  await expect(page.getByRole("status")).toHaveText("Loading …");
  await expect(page.getByRole("status")).toHaveText("Still waiting for the server …", {
    timeout: 8000,
  });
  await page.getByRole("link", { name: "Repositories" }).click();
  await expect(page.getByText("Recent repositories")).toBeVisible();
});

it("no connection says so, and the app does not repeat a review", async ({ page, server }) => {
  server.override[base] = reviewed("UNAPPROVED");
  server.hook = ({ request }) => {
    if (request.method === "PUT") request.socket.destroy();
    return request.method === "PUT";
  };
  // Counted in the page: Chromium itself repeats a PUT when a kept connection breaks.
  let sent = 0;
  page.on("request", (request) => (sent += request.method() === "PUT" ? 1 : 0));
  await server.open("#/pr/EX/demo/7");
  await page.getByRole("button", { name: "Needs work" }).click();
  await expect(page.getByText("No connection to the server.")).toContainText("Reload to see");
  await page.waitForTimeout(1000);
  expect(sent).toBe(1);
});

it("the page comes by itself once the server can be reached", async ({ page, server }) => {
  let down = true;
  server.hook = ({ request }) => {
    if (down) request.socket.destroy();
    return down;
  };
  await server.open();
  await expect(page.getByRole("alert")).toContainText("No connection to the server.");
  down = false;
  await expect(page.getByText(pr.title)).toBeVisible({ timeout: 9000 });
});

it("a sign-in that covers only a part does not loop", async ({ page, server }) => {
  server.hook = ({ path, json }) => {
    if (path === `${base}/activities`) json(401, {});
    return path === `${base}/activities`;
  };
  await server.open("#/pr/EX/demo/7");
  await page.waitForURL(`${server.origin}/login?next=/dashboard`);
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByText("Signing in did not work.")).toBeVisible();
});

it("a pull request without its comments says so", async ({ page, server }) => {
  server.missing.add(`${base}/activities`);
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByRole("alert")).toContainText("This does not exist");
  await expect(page.getByRole("link", { name: /src\/new.txt move from/ })).toBeVisible();
});

it("running the script twice starts the app once", async ({ page, server }) => {
  await server.open();
  await expect(page.getByText(pr.title)).toBeVisible();
  await page.evaluate(bundle.replace('"__POCKET_ORIGIN__"', JSON.stringify(server.origin)));
  await expect(page.locator("header")).toHaveCount(1);
  expect(server.seen.filter((line) => line.includes("/dashboard/pull-requests"))).toHaveLength(1);
});

it("going back does not ask the server again", async ({ page, server }) => {
  await server.open();
  await page.getByText(pr.title).click();
  await expect(page.getByText("Reviewers (")).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByText(pr.title)).toBeVisible();
  const asked = server.seen.filter((line) => line.includes("/dashboard/pull-requests"));
  expect(asked).toHaveLength(1);
});

/** Holds back the answer of one request until it is told what to say. */
function held(server, method, ending) {
  const hold = { answer: null };
  server.hook = ({ request, path, json }) => {
    if (request.method !== method || !path.endsWith(ending)) return false;
    hold.answer = json;
    return true;
  };
  return hold;
}
const back = (page) => page.getByRole("link", { name: "Back" }).click();

for (const [name, ending] of [
  ["the build is checked", "/commits/stats/abc"],
  ["your user is looked up", "/rest/api/latest/users"],
]) {
  it(`leaving while ${name} sends no approval`, async ({ page, server }) => {
    // Without yourself among the reviewers, your user has to be looked up first.
    server.override[base] = ending.endsWith("users") ? pr : reviewed("UNAPPROVED");
    await server.open("#/pr/EX/demo/7");
    const approve = page.getByRole("button", { name: "Approve" });
    await expect(approve).toBeVisible();
    await expect(page.getByText("Build passed")).toBeVisible();
    const hold = held(server, "GET", ending);
    await approve.click();
    await expect.poll(() => hold.answer !== null).toBe(true);
    await back(page);
    await expect(page.getByRole("heading", { name: "Pull requests" })).toBeVisible();
    hold.answer(200, ending.endsWith("users") ? last([{ name: "me", slug: "me" }]) : {});
    await page.waitForTimeout(500);
    expect(server.seen.filter((line) => line.startsWith("PUT"))).toEqual([]);
  });
}

it("a review that fails after you left is still reported", async ({ page, server }) => {
  server.override[base] = reviewed("UNAPPROVED");
  await server.open("#/pr/EX/demo/7");
  const hold = held(server, "PUT", "/participants/me-slug");
  await page.getByRole("button", { name: "Needs work" }).click();
  await expect.poll(() => hold.answer !== null).toBe(true);
  await back(page);
  await expect(page.getByRole("heading", { name: "Pull requests" })).toBeVisible();
  hold.answer(409, { errors: [{ message: "Newer commit" }] });
  await expect(page.getByRole("alert")).toContainText("EX/demo #7: Not saved: Newer commit");
  await page.getByRole("link", { name: "Repositories" }).click();
  await expect(page.getByRole("alert")).toContainText("Not saved: Newer commit");
  await page.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

it("a merge that fails after you left is still reported", async ({ page, server }) => {
  server.override[base] = { ...pr, version: 3 };
  server.override[`${base}/merge`] = { canMerge: true, vetoes: [] };
  await server.open("#/pr/EX/demo/7");
  await page.getByRole("button", { name: "Merge" }).click();
  const hold = held(server, "POST", "/merge");
  await page.getByRole("button", { name: "Merge now" }).click();
  await expect.poll(() => hold.answer !== null).toBe(true);
  await back(page);
  await expect(page.getByRole("heading", { name: "Pull requests" })).toBeVisible();
  hold.answer(409, { errors: [{ message: "Out of date" }] });
  await expect(page.getByRole("alert")).toContainText("EX/demo #7: Not merged: Out of date");
});

for (const [name, start] of [
  ["the pull request", "#/pr/EX/demo/7"],
  ["a file", "#/pr/EX/demo/7/src/new.txt"],
]) {
  it(`after ${name}, a newer commit has to be looked at before approving`, async ({
    page,
    server,
  }) => {
    server.override[base] = reviewed("UNAPPROVED");
    await server.open(start);
    await expect(page.locator(start.endsWith("txt") ? ".code" : ".acts")).toBeVisible();
    server.override[base] = {
      ...reviewed("UNAPPROVED"),
      fromRef: { ...pr.fromRef, latestCommit: "def" },
    };
    server.override["/rest/build-status/latest/commits/stats/def"] = { successful: 1 };
    // Past the minute for which answers are kept.
    await page.evaluate(() => {
      const now = Date.now;
      Date.now = () => now() + 61000;
    });
    if (start.endsWith("txt")) await back(page);
    else await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByText("Reviewers (")).toBeVisible();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByText("New commits arrived since you looked.")).toBeVisible();
    expect(server.bodies).toEqual([]);
    await page.getByRole("button", { name: "Look again" }).click();
    await page.getByRole("button", { name: "Approve" }).click();
    await expect(page.getByRole("button", { name: "Unapprove" })).toBeVisible();
    expect(server.bodies).toEqual([{ status: "APPROVED", lastReviewedCommit: "def" }]);
  });
}

it("a text nested too deeply is shown as it is, and the page still works", async ({
  page,
  server,
}) => {
  server.override[base] = {
    ...reviewed("UNAPPROVED"),
    description: `${">".repeat(30000)} deep`,
  };
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
  await expect(page.locator(".text.raw")).toContainText(">>>");
});

it("an encoded user name is still you", async ({ page, server }) => {
  server.override[base] = {
    ...pr,
    reviewers: [{ user: { displayName: "Me", name: "me@example.org", slug: "me" } }],
  };
  server.user = "me%40example.org";
  await server.open("#/pr/EX/demo/7");
  // Only a reviewer can say that it needs work.
  await expect(page.getByRole("button", { name: "Needs work" })).toBeVisible();
});

it("a branch of a fork links to the pull request where it goes", async ({ page, server }) => {
  const to = { toRef: { repository: { slug: "upstream", project: { key: "UP" } } } };
  server.override[`${repo}/branches`] = last([
    {
      id: "refs/heads/x",
      displayId: "x",
      metadata: { "p:outgoing-pull-request-metadata": { pullRequest: { id: 3, ...to } } },
    },
  ]);
  await server.open("#/repo/EX/demo/branches");
  await expect(page.getByRole("link", { name: "#3" })).toHaveAttribute(
    "href",
    "#/pr/UP/upstream/3",
  );
});

it("only the cards near the screen ask for their build, a few at a time", async ({
  page,
  server,
}) => {
  const many = Array.from({ length: 60 }, (_, i) => ({
    ...pr,
    id: i + 1,
    title: `Change ${i + 1}`,
    fromRef: { displayId: "f", latestCommit: `c${i + 1}` },
  }));
  server.override["/rest/api/latest/dashboard/pull-requests"] = last(many);
  const open = [];
  let answering = false;
  server.hook = ({ path, json }) => {
    if (!path.includes("/commits/stats/")) return false;
    if (answering) json(200, { successful: 1 });
    else open.push(json);
    return true;
  };
  const asked = () => server.seen.filter((line) => line.includes("/commits/stats/"));
  await server.open();
  await expect.poll(() => open.length).toBe(4);
  await page.waitForTimeout(500);
  expect(asked()).toHaveLength(4);
  answering = true;
  for (const json of open) json(200, { successful: 1 });
  const card = (n) => page.locator("a.item").nth(n - 1);
  await expect(card(1)).toContainText("Build passed");
  await page.waitForTimeout(500);
  expect(asked().length).toBeLessThan(30);
  expect(asked().join()).not.toContain("/c60");
  await card(60).scrollIntoViewIfNeeded();
  await expect(card(60)).toContainText("Build passed");
});

const scrolled = (page) => page.locator("main").evaluate((node) => node.scrollTop);
const scrollTo = (page, top) =>
  page.locator("main").evaluate((node, value) => (node.scrollTop = value), top);

it("back from a long page returns to the same place", async ({ page, server }) => {
  server.override["/rest/api/latest/dashboard/pull-requests"] = last(
    Array.from({ length: 30 }, (_, i) => ({ ...pr, title: `Change ${i}` })),
  );
  await server.open();
  await expect(page.locator("a.item")).toHaveCount(30);
  await scrollTo(page, 1500);
  // Cards grow when their build state arrives, so leave only once those on screen have it.
  await expect(page.locator("a.item").nth(15)).toContainText("Build passed");
  await page.waitForTimeout(300);
  const top = await scrolled(page);
  expect(top).toBeGreaterThan(1000);
  await page
    .locator("a.item")
    .nth(15)
    .evaluate((node) => node.click());
  await expect(page.getByText("Reviewers (")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await back(page);
  await expect(page.locator("a.item")).toHaveCount(30);
  await expect.poll(() => scrolled(page)).toBe(top);
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
});

it("the Back link goes where you came from, and adds nothing to the history", async ({
  page,
  server,
}) => {
  const at = () => page.evaluate(() => location.hash);
  await server.open("#/mine");
  await page.getByText(pr.title).click();
  await page.getByRole("link", { name: /src\/new.txt move/ }).click();
  await page.getByRole("link", { name: "Next file" }).click();
  await expect(page.getByText("Binary file")).toBeVisible();
  await back(page);
  await expect.poll(at).toBe("#/pr/EX/demo/7");
  await expect(page.getByText("Reviewers (")).toBeVisible();
  await back(page);
  await expect.poll(at).toBe("#/mine");
  // Forward again, so nothing was pushed on top of the pull request.
  await page.goForward({ waitUntil: "commit" });
  await expect.poll(at).toBe("#/pr/EX/demo/7");
});

it("a search that is still waiting to start leaves the next page's address alone", async ({
  page,
  server,
}) => {
  await server.open("#/search");
  const field = page.getByLabel("Search repositories and code");
  await field.fill("demo");
  await expect(page.getByRole("link", { name: "Demo EX" })).toBeVisible();
  await field.fill("demox");
  await page.getByRole("link", { name: "Demo EX" }).click();
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => location.hash)).toBe("#/repo/EX/demo/branches");
});

it("from one pull request to the next, and back to the list", async ({ page, server }) => {
  const entry = (id, title, status = "UNAPPROVED") => ({ ...reviewed(status), id, title });
  const list = "/rest/api/latest/dashboard/pull-requests";
  const others = [
    entry(8, "Second one"),
    entry(9, "Done before", "APPROVED"),
    entry(10, "Last one"),
  ];
  server.override[base] = reviewed("UNAPPROVED");
  server.override[list] = last([reviewed("UNAPPROVED"), ...others]);
  for (const other of others) {
    const api = `${repo}/pull-requests/${other.id}`;
    server.override[api] = other;
    server.override[`${api}/merge`] = { canMerge: true };
    for (const part of ["changes", "activities"]) server.override[`${api}/${part}`] = last([]);
  }
  const heading = (name) => page.getByRole("heading", { level: 1, name });
  const next = page.getByRole("link", { name: "Next PR" });

  await server.open();
  await page.getByText(pr.title).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("button", { name: "Unapprove" })).toBeVisible();
  const asked = server.seen.filter((line) => line.includes(list)).length;
  const depth = await page.evaluate(() => history.length);

  await next.click();
  await expect(heading("Second one")).toBeVisible();
  // Going on without a verdict skips what you have already reviewed.
  await next.click();
  await expect(heading("Last one")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(next).toHaveCount(0);
  await expect(page.getByText("Next PR")).toBeVisible();
  expect(server.seen.filter((line) => line.includes(list)).length).toBe(asked);
  expect(await page.evaluate(() => history.length)).toBe(depth);

  await page.getByRole("link", { name: "Back" }).click();
  await expect(heading("Pull requests")).toBeVisible();
});

it("after a merge the next pull request is one tap away", async ({ page, server }) => {
  const second = { ...reviewed("UNAPPROVED"), id: 8, title: "Second one" };
  server.override["/rest/api/latest/dashboard/pull-requests"] = last([
    reviewed("UNAPPROVED"),
    second,
  ]);
  server.override[base] = reviewed("UNAPPROVED");
  await server.open();
  await page.getByText(pr.title).click();
  await expect(page.getByRole("link", { name: "Next PR" })).toBeVisible();
  server.override[base] = { ...reviewed("UNAPPROVED"), state: "MERGED" };
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByText("merged", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Next PR" })).toHaveAttribute(
    "href",
    "#/pr/EX/demo/8",
  );
});

it("a pull request that is not from the inbox has no next one", async ({ page, server }) => {
  server.override[base] = reviewed("UNAPPROVED");
  await server.open("#/pr/EX/demo/7");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
  await expect(page.getByText("Next PR")).toHaveCount(0);
});

it("a late answer to an older inbox does not change what comes next", async ({ page, server }) => {
  const list = "/rest/api/latest/dashboard/pull-requests";
  const second = { ...reviewed("UNAPPROVED"), id: 8, title: "Second one" };
  server.override[base] = reviewed("UNAPPROVED");
  server.override[list] = last([reviewed("UNAPPROVED"), second]);
  let answerFirst;
  server.hook = ({ path, response }) => {
    if (path !== list || answerFirst) return false;
    // The headers go out at once, or Chromium holds back the second request for the same address.
    response.writeHead(200, {
      "Content-Type": "application/json",
      "X-AUSERNAME": "me",
      "Cache-Control": "no-store",
    });
    response.flushHeaders();
    answerFirst = () => response.end(JSON.stringify(last([second])));
    return true;
  };
  await server.open();
  await expect.poll(() => !!answerFirst).toBe(true);
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page.getByText("Second one")).toBeVisible();
  const arrived = page.waitForEvent("requestfinished", (request) => request.url().includes(list));
  answerFirst();
  await arrived;
  await page.getByText(pr.title).click();
  await expect(page.getByRole("link", { name: "Next PR" })).toBeVisible();
});
