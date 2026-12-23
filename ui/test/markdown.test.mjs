import assert from "node:assert/strict";
import { test } from "node:test";
import { linkTarget, markdown } from "../src/markdown.mjs";

const server = "https://git.example.com/bitbucket";
const render = (source) => markdown(source, server);
const p = (...children) => ["p", {}, children];

test("links: in the app, in the browser, or not at all", () => {
  assert.equal(
    linkTarget(`${server}/projects/EX/repos/demo/pull-requests/7/overview`, server),
    "#/pr/EX/demo/7",
  );
  assert.equal(linkTarget("projects/EX/repos/demo", server), "#/repo/EX/demo/branches");
  assert.equal(
    linkTarget(`${server}/users/me/repos/demo/browse?at=x`, server),
    "#/repo/~me/demo/branches",
  );
  assert.equal(
    linkTarget("https://e.com/?a=1&amp;b=2", server),
    "pocket://open?url=https%3A%2F%2Fe.com%2F%3Fa%3D1%26b%3D2",
  );
  assert.match(linkTarget(`${server}/projects/%E0/repos/demo`, server), /^pocket:/);
  // The same words on another host are another page.
  assert.match(
    linkTarget("https://git.example.com.evil.org/projects/EX/repos/demo", server),
    /^pocket:/,
  );
  for (const bad of [
    "javascript:alert(1)",
    "java&#115;cript:alert(1)",
    "data:text/html,x",
    "pocket://server",
    "https://[",
  ]) {
    assert.equal(linkTarget(bad, server), null);
  }
});

test("text styles", () => {
  assert.deepEqual(render("# T\n\na &amp; **b** *c* ~~d~~ `e<f` \\*\ng"), [
    ["h3", {}, ["T"]],
    p(
      "a & ",
      ["strong", {}, ["b"]],
      " ",
      ["em", {}, ["c"]],
      " ",
      ["del", {}, ["d"]],
      " ",
      ["code", {}, ["e<f"]],
      " ",
      "*",
      ["br", {}, []],
      "g",
    ),
  ]);
  assert.deepEqual(render("```js\n1<2\n```\n\n---\n\n> q"), [
    ["pre", {}, [["code", {}, ["1<2"]]]],
    ["hr", {}, []],
    ["blockquote", {}, [p("q")]],
  ]);
});

test("lists and tasks", () => {
  assert.deepEqual(render("- [x] a\n- [ ] b"), [
    [
      "ul",
      {},
      [
        ["li", { class: "task" }, ["☑ ", "a"]],
        ["li", { class: "task" }, ["☐ ", "b"]],
      ],
    ],
  ]);
  assert.deepEqual(render("3. a\n   - b"), [
    ["ol", { start: 3 }, [["li", {}, ["a", ["ul", {}, [["li", {}, ["b"]]]]]]]],
  ]);
});

test("tables lose the columns that hold only badges", () => {
  const badge = "[![age](https://b.example/x){height=20}{height=20}](https://b.example)";
  const [[, , [[, , [head, body]]]]] = render(
    `| P | Age |\n|---|---|\n| [a](https://e.com) | ${badge} |`,
  );
  assert.deepEqual(head, ["thead", {}, [["tr", {}, [["th", {}, ["P"]]]]]]);
  assert.equal(body[2][0][2].length, 1);
  assert.deepEqual(render(`| Age |\n|---|\n| ${badge} |`), []);
});

test("images are named and never loaded, HTML only leaves its text", () => {
  assert.deepEqual(render("![chart](https://x.example/a.png){width=5}"), [
    p(["span", { class: "dim" }, ["[chart]"]]),
  ]);
  assert.deepEqual(render("![](https://x.example/a.png)"), [["p", {}, []]]);
  assert.deepEqual(render("<!-- hidden -->"), []);
  assert.deepEqual(render("<details><summary>More</summary>\n\nx\n\n</details>"), [
    p("More"),
    p("x"),
  ]);
  assert.deepEqual(render("a <b>x</b>"), [p("a ", "x")]);
  assert.deepEqual(render("[x](javascript:alert(1))"), [p("x")]);
});

test("a file, a commit or anything else the app has no page for opens in the browser", () => {
  const repo = `${server}/projects/EX/repos/demo`;
  for (const page of ["", "/", "/browse", "/branches"]) {
    assert.equal(linkTarget(`${repo}${page}`, server), "#/repo/EX/demo/branches");
  }
  for (const page of ["/overview", "/diff#a.txt", "/commits", "?commentId=1"]) {
    assert.equal(linkTarget(`${repo}/pull-requests/7${page}`, server), "#/pr/EX/demo/7");
  }
  for (const page of [
    "/browse/README.md",
    "/commits/abc",
    "/pull-requests",
    "/pull-requests/7/commits/abc",
    "/compare/diff",
  ]) {
    assert.match(linkTarget(`${repo}${page}`, server), /^pocket:\/\/open/, page);
  }
});
