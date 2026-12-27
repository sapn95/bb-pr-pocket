import assert from "node:assert/strict";
import { test } from "node:test";
import * as core from "../src/core.mjs";

const at = (href) => new URL(href);

test("takes over the dashboard of the chosen server only", () => {
  const origin = "https://git.example.com";
  assert.equal(core.contextOf(at(`${origin}/dashboard`), origin), "");
  assert.equal(core.contextOf(at(`${origin}/bitbucket/dashboard/`), origin), "/bitbucket");
  assert.equal(core.contextOf(at(`${origin}/login?next=/dashboard`), origin), null);
  assert.equal(core.contextOf(at("https://sso.example.org/dashboard"), origin), null);
});

test("routes survive a round trip, also with awkward names", () => {
  const pr = { project: "~example", repo: "a.b", id: "7" };
  assert.deepEqual(core.parseRoute(core.prHash(pr)), { view: "pr", ...pr });
  const path = "src/a b/100%#?.txt";
  assert.deepEqual(core.parseRoute(core.prHash(pr, path)), {
    view: "diff",
    ...pr,
    path,
  });
});

test("anything that is not a route lands in the inbox", () => {
  for (const hash of ["", "#/", "#/pr/A/b", "#/pr/A/b/x", "#/pr/A/b/1/%E0%A4%A"]) {
    assert.deepEqual(core.parseRoute(hash), { view: "inbox", tab: "review" });
  }
  assert.equal(core.parseRoute("#/mine").tab, "mine");
  assert.equal(core.parseRoute("#/repos").view, "repos");
  assert.equal(core.parseRoute("#/search?q=a%20b").query, "a b");
  assert.equal(core.parseRoute("#/search").query, "");
  assert.equal(core.parseRoute("#/other/A/b").view, "inbox");
});

test("one failed build outranks everything else", () => {
  assert.equal(core.buildState({ successful: 3, failed: 1, inProgress: 1 }), "failed");
  assert.equal(core.buildState({ successful: 3, cancelled: 1 }), "failed");
  assert.equal(core.buildState({ successful: 3, inProgress: 1 }), "running");
  assert.equal(core.buildState({ successful: 3, unknown: 1 }), "unknown");
  assert.equal(core.buildState({ successful: 3 }), "passed");
  assert.equal(core.buildState({}), "none");
  assert.equal(core.buildState(null), "unknown");
});

test("ages", () => {
  const minute = 60000;
  assert.equal(core.ago(10, 5), "now");
  assert.equal(core.ago(0, 59 * minute), "59 min");
  assert.equal(core.ago(0, 60 * minute), "1 h");
  assert.equal(core.ago(0, 49 * 60 * minute), "2 d");
});

test("a rename keeps its old name, a plain edit has none", () => {
  const path = (value) => ({ toString: value });
  assert.deepEqual(core.changeOf({ path: path("b"), srcPath: path("a"), type: "MOVE" }), {
    path: "b",
    from: "a",
    type: "MOVE",
  });
  assert.equal(core.changeOf({ path: path("b"), srcPath: path("b"), type: "MODIFY" }).from, null);
  assert.equal(core.changeOf({ path: "b", type: "ADD" }).from, null);
});

test("diff rows number only the side a line exists on", () => {
  const line = (source, destination, text) => ({
    source,
    destination,
    line: text,
  });
  const rows = core.diffRows({
    hunks: [
      {
        sourceLine: 1,
        sourceSpan: 2,
        destinationLine: 1,
        destinationSpan: 2,
        segments: [
          { type: "CONTEXT", lines: [line(1, 1, "same")] },
          { type: "REMOVED", lines: [line(2, 2, "old")] },
          { type: "ADDED", lines: [{ ...line(2, 2, "new"), commentIds: [5] }] },
        ],
      },
    ],
  });
  assert.equal(rows[0].text, "@@ -1,2 +1,2 @@");
  assert.deepEqual(
    rows.slice(1).map((r) => [r.kind, r.oldNo, r.newNo, r.commentIds]),
    [
      ["ctx", 1, 1, []],
      ["del", 2, null, []],
      ["add", null, 2, [5]],
    ],
  );
  assert.deepEqual(core.diffRows({}), []);
});

test("a reply shows inside its thread and not as a second one", () => {
  const reply = { id: 2, text: "reply" };
  const added = (comment, commentAnchor) => ({
    action: "COMMENTED",
    commentAction: "ADDED",
    comment,
    commentAnchor,
  });
  const threads = core.threadsOf([
    added(reply),
    added({ id: 1, text: "root", comments: [reply] }, { path: "a.txt", line: 3 }),
    { action: "APPROVED" },
  ]);
  assert.equal(threads.length, 1);
  assert.equal(threads[0].where, "a.txt");
  assert.deepEqual(
    threads[0].comments.map((c) => [c.id, c.depth]),
    [
      [1, 0],
      [2, 1],
    ],
  );
});

test("api paths escape every part", () => {
  assert.equal(
    core.prApi({ project: "~x", repo: "a/b", id: "1" }),
    "/rest/api/latest/projects/~x/repos/a%2Fb/pull-requests/1",
  );
  const pr = {
    id: 4,
    toRef: { repository: { slug: "r", project: { key: "P" } } },
  };
  assert.deepEqual(core.refOf(pr), { project: "P", repo: "r", id: "4" });
});

test("a repository route keeps tab, path and branch", () => {
  const ref = { project: "EX", repo: "demo" };
  const at = "refs/heads/feature/a&b";
  assert.deepEqual(core.parseRoute(core.repoHash(ref)), {
    view: "repo",
    ...ref,
    tab: "branches",
    path: "",
    at: null,
  });
  assert.deepEqual(core.parseRoute(core.repoHash(ref, "files", "src/a?.txt", at)), {
    view: "repo",
    ...ref,
    tab: "files",
    path: "src/a?.txt",
    at,
  });
});

test("branch facts are optional", () => {
  assert.deepEqual(core.branchOf({ id: "refs/heads/x", displayId: "x" }), {
    name: "x",
    ref: "refs/heads/x",
    isDefault: false,
    time: null,
    distance: null,
    build: "none",
    pr: null,
  });
  const metadata = {
    "p:ahead-behind-metadata-provider": { ahead: 2, behind: 1 },
    "p:build-status-metadata": { failed: 1 },
    "p:latest-commit-metadata": { committerTimestamp: 5 },
    "p:outgoing-pull-request-metadata": { pullRequest: { id: 9 } },
  };
  const branch = core.branchOf({ id: "a", displayId: "a", isDefault: true, metadata });
  assert.equal(branch.distance, "2 ahead, 1 behind");
  assert.deepEqual(
    [branch.build, branch.time, branch.pr, branch.isDefault],
    ["failed", 5, 9, true],
  );
});

test("search hits become plain text", () => {
  assert.deepEqual(core.hitPieces("a &lt;b&gt; <em>re&amp;try</em>&#x27;&#39;&bogus;&#x110000;"), [
    { text: "a <b> ", hit: false },
    { text: "re&try", hit: true },
    { text: "''&bogus;&#x110000;", hit: false },
  ]);
});

test("folders come first and keep their order", () => {
  const entries = ["FILE a", "DIRECTORY b", "SUBMODULE c", "DIRECTORY d"].map((entry) => {
    const [type, name] = entry.split(" ");
    return { type, name };
  });
  assert.equal(
    core
      .foldersFirst(entries)
      .map((entry) => entry.name)
      .join(""),
    "bdac",
  );
});

test("review buttons follow what you have already said", () => {
  const person = (name, status) => ({ user: { name }, status });
  const pr = (more) => ({ state: "OPEN", author: person("ann"), reviewers: [], ...more });
  const labels = (data, me = "bob") =>
    core.reviewActions(pr(data), me).map((action) => action.label);
  assert.deepEqual(labels({ reviewers: [person("bob", "UNAPPROVED")] }), ["Needs work", "Approve"]);
  assert.deepEqual(labels({ reviewers: [person("bob", "APPROVED")] }), ["Unapprove"]);
  assert.deepEqual(labels({ reviewers: [person("bob", "NEEDS_WORK")] }), [
    "Remove needs work",
    "Approve",
  ]);
  assert.deepEqual(labels({ participants: [person("bob", "APPROVED")] }), ["Unapprove"]);
  assert.deepEqual(labels({}), ["Approve"]);
  assert.deepEqual(labels({}, "ann"), []);
  assert.deepEqual(labels({}, null), []);
  assert.deepEqual(labels({ state: "MERGED", reviewers: [person("bob", "APPROVED")] }), []);
});

test("the next pull request follows the list you came from", () => {
  const entry = (id, status, state = "OPEN") => ({
    id,
    state,
    reviewers: [{ user: { name: "bob" }, status }],
    toRef: { repository: { slug: "demo", project: { key: "EX" } } },
  });
  const prs = [
    entry(1, "UNAPPROVED"),
    entry(2, "APPROVED"),
    entry(3, "NEEDS_WORK"),
    entry(4, "UNAPPROVED", "MERGED"),
    entry(5, "UNAPPROVED"),
    entry(6, "APPROVED"),
  ];
  const after = (id, verdict = null) =>
    core.nextPr({ prs, verdict }, `#/pr/EX/demo/${id}`, "bob")?.id;
  assert.equal(after(1), 5);
  assert.equal(after(3), 5);
  assert.equal(after(1, "APPROVED"), 2);
  assert.equal(after(2, "APPROVED"), 6);
  assert.equal(core.nextPr({ prs, verdict: null }, "#/pr/EX/demo/5", "bob"), null);
  assert.equal(core.nextPr({ prs, verdict: null }, "#/pr/EX/demo/9", "bob"), undefined);
});

test("your own verdict, whatever the case of the user name", () => {
  const pr = (reviewers, participants) => ({ reviewers, participants });
  const person = (name, status) => ({ user: { name }, status });
  assert.equal(core.verdictOf(pr([person("Bob", "APPROVED")]), "bob"), "APPROVED");
  assert.equal(core.verdictOf(pr([], [person("bob", "NEEDS_WORK")]), "BOB"), "NEEDS_WORK");
  assert.equal(core.verdictOf(pr([person("ann", "APPROVED")]), "bob"), null);
  assert.equal(core.verdictOf(pr([person(undefined, "APPROVED")]), null), null);
});

test("what keeps a pull request from being merged", () => {
  assert.deepEqual(core.mergeBlocks({ canMerge: true, vetoes: [] }), []);
  assert.deepEqual(core.mergeBlocks({ canMerge: false }), ["The server does not allow it yet."]);
  assert.deepEqual(
    core.mergeBlocks({
      canMerge: false,
      conflicted: true,
      vetoes: [{ summaryMessage: "Needs 1 approval" }, { detailedMessage: "Open tasks" }, {}],
    }),
    ["There are conflicts with the target branch.", "Needs 1 approval", "Open tasks"],
  );
});

test("a refusal says why, not only that", () => {
  const veto = { summaryMessage: "No issue key", detailedMessage: "Commit abc names no issue." };
  assert.equal(
    core.refusal({ errors: [{ message: "Vetoed.", vetoes: [veto, veto, {}] }] }),
    "No issue key. Commit abc names no issue.",
  );
  assert.equal(core.refusal({ errors: [{ message: "Out of date", vetoes: [] }] }), "Out of date");
  assert.equal(core.refusal({ errors: [] }), undefined);
  assert.equal(core.refusal(null), undefined);
});

test("the merge takes the message that the server suggests", () => {
  assert.equal(
    core.mergeMessage({ title: "Title", body: "approved by Ann" }),
    "Title\n\napproved by Ann",
  );
  assert.equal(core.mergeMessage({ title: "Title", body: "" }), "Title");
  assert.equal(core.mergeMessage({}), null);
  assert.equal(core.mergeMessage(null), null);
});

test("only a build that is not green raises a doubt", () => {
  assert.equal(core.buildDoubt("passed"), null);
  assert.equal(core.buildDoubt("none"), null);
  for (const state of ["failed", "running", "unknown"]) assert.ok(core.buildDoubt(state));
});

test("a pull request matches on every word, wherever it is", () => {
  const pr = {
    id: 12,
    title: "Retry uploads",
    author: { user: { name: "ann", displayName: "Example Author" } },
    fromRef: { displayId: "feature/slow-net" },
    toRef: { displayId: "main", repository: { slug: "shop", project: { key: "EX" } } },
  };
  for (const typed of ["", "RETRY", "uploads retry", "ex/shop #12", "slow author"]) {
    assert.equal(core.matchesPr(pr, typed), true, typed);
  }
  assert.equal(core.matchesPr(pr, "retry other"), false);
});

test("projects: address and order", () => {
  assert.deepEqual(core.parseRoute(core.projectHash("~a b")), { view: "project", project: "~a b" });
  assert.equal(core.parseRoute("#/project").view, "inbox");
  const repos = ["B", "A", "B"].map((key) => ({ project: { key } }));
  assert.deepEqual(core.projectsOf(repos), [{ key: "B" }, { key: "A" }]);
});

test("answers that cannot be used are explained", () => {
  assert.match(core.explain(503, "stack trace"), /problem \(503\)/);
  assert.match(core.explain(429), /break/);
  assert.equal(core.explain(409, "Newer commit"), "Newer commit");
  assert.match(core.explain(403), /access/);
  assert.match(core.explain(404), /not exist/);
  assert.match(core.explain(409), /changed/);
  assert.match(core.explain(418), /418/);
});

test("asking again: soon, not for ever, and not when it cannot help", () => {
  assert.deepEqual(
    [0, 1, 2].map((attempt) => core.retryDelay(attempt, 503)),
    [500, 1500, null],
  );
  assert.equal(core.retryDelay(0, 429, "2"), 2000);
  assert.equal(core.retryDelay(0, 429, "60"), null);
  assert.equal(core.retryDelay(0, 503, "Wed, 21 Oct 2026 07:28:00 GMT"), null);
  assert.equal(core.retryDelay(0, 404), null);
});

test("a user name may come URL-encoded, or not", () => {
  assert.equal(core.userName("ann%40example.org"), "ann@example.org");
  assert.equal(core.userName("ann@example.org"), "ann@example.org");
  assert.equal(core.userName("100%"), "100%");
  assert.equal(core.userName(null), null);
});

test("a branch knows where its pull request goes, if the server says so", () => {
  const branch = (pullRequest) =>
    core.branchOf({ metadata: { "p:outgoing-pull-request-metadata": { pullRequest } } });
  const repository = { slug: "up", project: { key: "UP" } };
  assert.deepEqual(branch({ id: 3, toRef: { repository } }).prRepo, { project: "UP", repo: "up" });
  assert.equal(branch({ id: 3 }).prRepo, undefined);
  assert.equal(branch({ id: 3 }).pr, 3);
});

test("names of object properties are not entities", () => {
  assert.equal(core.unescape("&constructor; &toString; &amp;"), "&constructor; &toString; &");
});

test("how far the Back link goes", () => {
  const list = "#/mine";
  const pr = "#/pr/EX/demo/7";
  assert.equal(core.stepsBack(pr, [list]), 1);
  assert.equal(core.stepsBack(pr, []), 0);
  assert.equal(core.stepsBack(pr, [list, `${pr}/a.txt`]), 2);
  assert.equal(core.stepsBack(`${pr}/b.txt`, [list, pr, `${pr}/a.txt`]), 2);
  assert.equal(core.stepsBack(`${pr}/a.txt`, []), 0);
  assert.equal(core.stepsBack(`${pr}/a.txt`, ["#/pr/EX/demo/8"]), 0);
  const repo = "#/repo/EX/demo/files";
  assert.equal(core.stepsBack(`${repo}/src`, ["#/project/EX", repo]), 2);
});
