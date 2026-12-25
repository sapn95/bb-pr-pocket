import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PULL_REQUESTS, REPOS } from "../demo/data.mjs";
import { handle } from "../demo/demo.mjs";
import { hunks } from "../demo/diff.mjs";
import { demoServer, guard, nameOf, placeFrom, scriptFrom, start } from "../demo/serve.mjs";

const PASSWORD = "only-for-this-test";
const FORM = `j_username=demo&j_password=${PASSWORD}`;
const API = "/rest/api/latest";
const CHECKOUT = `${API}/projects/SHOP/repos/checkout-api`;
const STORE = `${API}/projects/SHOP/repos/storefront`;

const signedIn = await handle(
  new Request("https://demo.invalid/login", { method: "POST", body: FORM }),
  { password: PASSWORD },
);
const SESSION = signedIn.headers.get("Set-Cookie").split(";")[0];

/** Someone with a cookie jar, signed in unless told otherwise. */
function visitor(cookie = SESSION, options = {}) {
  const jar = { cookie };
  const send = async (path, method = "GET", body) => {
    const response = await handle(
      new Request(`https://demo.invalid${path}`, {
        method,
        headers: jar.cookie ? { Cookie: jar.cookie } : {},
        body: body && (typeof body === "string" ? body : JSON.stringify(body)),
      }),
      { password: PASSWORD, ...options },
    );
    const set = response.headers.get("Set-Cookie");
    if (set) jar.cookie = set.split(";")[0];
    const isJson = response.headers.get("Content-Type") === "application/json";
    return { status: response.status, response, data: isJson ? await response.json() : null };
  };
  return { jar, send, get: async (path) => (await send(path)).data };
}

test("signing in needs the demo password and always ends on the dashboard", async () => {
  const { jar, send } = visitor("");
  assert.equal((await send(`${API}/repos`)).status, 401);
  assert.equal((await send("/dashboard")).response.headers.get("Location"), "/login");
  assert.equal((await send("/login")).status, 200);
  assert.equal((await send("/login", "POST", "j_username=demo&j_password=no")).status, 401);
  assert.equal(jar.cookie, "");
  const form = `j_username=Demo&j_password=${PASSWORD}`;
  const { status, response } = await send("/login?next=https://example.org", "POST", form);
  assert.equal(status, 302);
  assert.equal(response.headers.get("Location"), "/dashboard");
  assert.match(response.headers.get("Set-Cookie"), /HttpOnly; SameSite=Lax; Secure$/);
  assert.equal((await send("/dashboard")).status, 200);
  assert.equal((await send(`${API}/repos`)).response.headers.get("X-AUSERNAME"), "demo");
});

test("a broken cookie signs nobody in, and unknown entries do nothing", async () => {
  assert.equal((await visitor("__Host-pocket-demo=<b>").send("/dashboard")).status, 302);
  const { get } = visitor(`a=b; ${SESSION}`);
  assert.equal((await get(`${CHECKOUT}/pull-requests/57`)).reviewers[0].status, "UNAPPROVED");
});

test("a cookie counts only as this server signed it, and only for this password", async () => {
  const signature = SESSION.split("~")[1];
  const [value] = SESSION.split("~");
  const forged = [value, `${value}~${"A".repeat(43)}`, `${value}.A57~${signature}`];
  for (const cookie of forged) {
    assert.equal((await visitor(cookie).send(`${API}/repos`)).status, 401, cookie);
  }
  assert.equal((await visitor(SESSION).send(`${API}/repos`)).status, 200);
  const later = visitor(SESSION, { password: "another-password" });
  assert.equal((await later.send(`${API}/repos`)).status, 401);
});

test("a session ends after a day, whatever the browser keeps", async () => {
  const after = (hours) => visitor(SESSION, { now: Date.now() + hours * 3600000 });
  assert.equal((await after(23).send(`${API}/repos`)).status, 200);
  assert.equal((await after(25).send(`${API}/repos`)).status, 401);
});

test("wrong passwords are counted per address, and forgotten again", () => {
  const { isBlocked, fail } = guard();
  for (let i = 0; i < 10; i++) {
    assert.equal(isBlocked("one", 0), false);
    fail("one", 0);
  }
  assert.equal(isBlocked("one", 0), true);
  assert.equal(isBlocked("other", 0), false);
  assert.equal(isBlocked("one", 16 * 60000), false);
});

test("no page tells the password", async () => {
  for (const [cookie, path] of [
    ["", "/login"],
    ["", "/login?here"],
    [SESSION, "/dashboard"],
  ]) {
    const { response } = await visitor(cookie).send(path);
    const text = await response.text();
    assert.match(text, /demo server/);
    assert.ok(!text.includes(PASSWORD));
  }
});

test("the first page leads to the interface in the browser", async () => {
  const { send } = visitor("", { script: "the interface" });
  const to = async (...request) => (await send(...request)).response.headers.get("Location");
  assert.equal(await to("/dashboard?pocket"), "/login");
  assert.equal(await to("/dashboard?pocket.js"), "/login");
  assert.equal(await to("/"), "/login?here");
  assert.match(await (await send("/login?here")).response.text(), /action="\/login\?here"/);
  assert.equal(await to("/login?here", "POST", FORM), "/dashboard?pocket");
  assert.equal(await to("/"), "/dashboard?pocket");
  const page = (await send("/dashboard?pocket")).response;
  assert.match(page.headers.get("Content-Security-Policy"), /script-src 'self'/);
  assert.match(await page.text(), /src="\?pocket\.js"/);
  assert.equal(await (await send("/dashboard?pocket.js")).response.text(), "the interface");
  assert.equal(scriptFrom('go("__POCKET_ORIGIN__")'), "go(location.origin)");
});

test("a verdict is kept for this visitor only", async () => {
  const [one, other] = [visitor(), visitor()];
  const path = `${CHECKOUT}/pull-requests/57`;
  const { fromRef } = await one.get(path);
  const say = (status, commit = fromRef.latestCommit) =>
    one.send(`${path}/participants/demo`, "PUT", { status, lastReviewedCommit: commit });
  assert.equal((await one.get(`${path}/merge`)).canMerge, false);
  assert.equal((await say("APPROVED")).data.approved, true);
  assert.equal((await one.get(path)).reviewers[0].status, "APPROVED");
  assert.equal((await one.get(`${path}/merge`)).canMerge, true);
  assert.equal((await other.get(path)).reviewers[0].status, "UNAPPROVED");
  assert.equal((await say("UNAPPROVED")).status, 200);
  assert.equal((await one.get(path)).reviewers[0].status, "UNAPPROVED");
  assert.equal((await say("APPROVED", "abc")).status, 409);
  assert.equal((await say("GREAT")).status, 400);
});

test("a verdict on your own work, for someone else or without JSON is refused", async () => {
  const { send } = visitor();
  const body = { status: "APPROVED" };
  const other = `${CHECKOUT}/pull-requests/57/participants`;
  assert.equal(
    (await send(`${STORE}/pull-requests/64/participants/demo`, "PUT", body)).status,
    409,
  );
  assert.equal((await send(`${other}/noah`, "PUT", body)).status, 403);
  assert.equal((await send(`${other}/demo`, "PUT", "{")).status, 400);
  assert.equal((await send(`${other}/demo`, "PUT", "x".repeat(5000))).status, 413);
});

test("a merge changes the default branch and happens once", async () => {
  const { send, get } = visitor();
  const handbook = `${API}/projects/OPS/repos/handbook`;
  const merge = (version) =>
    send(`${handbook}/pull-requests/23/merge?version=${version}`, "POST", { version });
  const names = async () =>
    (await get(`${handbook}/browse/?limit=100`)).children.values.map(({ path }) => path.name);
  assert.ok((await names()).includes("on-call.md"));
  assert.equal((await merge(7)).status, 409);
  assert.equal((await merge(0)).data.state, "MERGED");
  assert.equal((await merge(0)).status, 409);
  assert.deepEqual(await names(), ["README.md", "incidents.md", "reviews.md"]);
  const open = await get(`${API}/dashboard/pull-requests?state=OPEN&role=AUTHOR`);
  assert.deepEqual(
    open.values.map(({ id }) => id),
    [64],
  );
  const verdict = await send(`${handbook}/pull-requests/23/participants/demo`, "PUT", {
    status: "APPROVED",
  });
  assert.equal(verdict.status, 409);
});

test("open tasks and missing approvals stop a merge", async () => {
  const { send, get } = visitor();
  const path = `${CHECKOUT}/pull-requests/61`;
  const { vetoes } = await get(`${path}/merge`);
  assert.equal(vetoes.length, 2);
  assert.equal((await send(`${path}/merge?version=0`, "POST", {})).status, 409);
});

test("every pull request has its files, a diff for each and its comments on real lines", async () => {
  const { get } = visitor();
  for (const raw of PULL_REQUESTS) {
    const { project } = REPOS.find(({ slug }) => slug === raw.repo);
    const path = `${API}/projects/${project.key}/repos/${raw.repo}/pull-requests/${raw.id}`;
    const changes = (await get(`${path}/changes?limit=100`)).values;
    assert.equal(changes.length, Object.keys(raw.changes).length);
    for (const change of changes) {
      const { diffs } = await get(`${path}/diff/${change.path.toString}?contextLines=5`);
      const lines = diffs[0].hunks.flatMap((hunk) => hunk.segments.flatMap((s) => s.lines));
      assert.ok(diffs[0].hunks.length > 0, `${raw.id} ${change.path.toString}`);
      const noted = lines.flatMap((line) => line.commentIds ?? []);
      assert.deepEqual(
        noted,
        diffs[0].lineComments.map(({ id }) => id),
      );
    }
    const { values } = await get(`${path}/activities`);
    assert.equal(values.length, raw.comments.length);
  }
});

test("branches, files, repositories, people and code can be found", async () => {
  const { send, get } = visitor();
  const branches = await get(`${STORE}/branches?filterText=DARK`);
  assert.equal(branches.values[0].displayId, "feature/dark-mode");
  const at = encodeURIComponent("refs/heads/feature/dark-mode");
  const file = await get(`${STORE}/browse/src/theme.css?at=${at}&limit=2`);
  assert.deepEqual([file.lines.length, file.isLastPage, file.nextPageStart], [2, false, 2]);
  assert.equal((await get(`${STORE}/browse/`)).children.values.at(-1).type, "DIRECTORY");
  assert.equal((await get(`${STORE}/pull-requests?state=OPEN`)).values.length, 2);
  assert.equal((await get(`${API}/repos?name=book&projectkey=OPS`)).values.length, 1);
  assert.equal((await get(`${API}/repos?name=book&projectkey=SHOP`)).values.length, 0);
  assert.equal((await get(`${API}/users?filter=demo`)).values[0].slug, "demo");
  assert.equal((await get(`${API}/profile/recent/repos`)).values.length, REPOS.length);
  const search = (query) => send("/rest/search/latest/search", "POST", { query });
  const { code } = (await search("<LI>")).data;
  assert.match(code.values[0].hitContexts[0][0].text, /`<em>&lt;li&gt;<\/em>/);
  assert.equal((await search(" ")).status, 400);
});

test("each commit has the build of its pull request", async () => {
  const { get } = visitor();
  const pr = await get(`${CHECKOUT}/pull-requests/61`);
  const stats = "/rest/build-status/latest/commits/stats";
  assert.equal((await get(`${stats}/${pr.fromRef.latestCommit}`)).failed, 1);
  assert.equal((await get(`${stats}/abc`)).failed, 0);
});

test("what it does not know is refused in Bitbucket's shape", async () => {
  const { send } = visitor();
  for (const [status, path, method] of [
    [404, "/rest/other"],
    [404, `${API}/projects/OPS/repos/storefront/branches`],
    [404, `${STORE}/other`],
    [404, `${STORE}/browse/none`],
    [404, `${STORE}/browse/constructor`],
    [404, `${STORE}/browse/?at=none`],
    [404, `${STORE}/pull-requests/57`],
    [404, `${STORE}/pull-requests/42/other`],
    [404, `${STORE}/pull-requests/42/diff/none`],
    [400, "/rest/%E0%A4%A"],
    [405, `${STORE}/branches`, "DELETE"],
    [405, `${STORE}/pull-requests/42`, "DELETE"],
    [405, `${API}/repos`, "POST"],
  ]) {
    const answer = await send(path, method);
    assert.equal(answer.status, status, path);
    assert.ok(answer.data.errors[0].message);
  }
  assert.equal((await send("/other")).status, 404);
});

test("a diff keeps the changed lines apart when they are far from each other", () => {
  const before = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`);
  const after = before.with(1, "changed").toSpliced(24, 1);
  const parts = hunks(before.join("\n"), after.join("\n"), 2);
  assert.deepEqual(
    parts.map(({ sourceLine, sourceSpan, destinationLine, destinationSpan }) => [
      sourceLine,
      sourceSpan,
      destinationLine,
      destinationSpan,
    ]),
    [
      [1, 4, 1, 4],
      [23, 5, 23, 4],
    ],
  );
  assert.deepEqual(hunks("a", "a", 3), []);
  assert.equal(hunks("", "a", 3)[0].segments[0].type, "ADDED");
});

test("only this computer reaches the demo, unless it is told another address", async (t) => {
  assert.deepEqual(placeFrom({}), { port: 8080, host: "127.0.0.1" });
  assert.deepEqual(placeFrom({ PORT: "9000", LISTEN_HOST: "" }), { port: 9000, host: "127.0.0.1" });
  assert.equal(placeFrom({ LISTEN_HOST: "0.0.0.0" }).host, "0.0.0.0");
  // The way `npm run demo` starts it, on any free port.
  const print = t.mock.method(console, "log", () => {});
  const server = start({ PORT: "0" }, { password: PASSWORD, secure: false });
  t.after(() => server.close());
  await new Promise((done) => server.once("listening", done));
  const { address, port } = server.address();
  assert.equal(address, "127.0.0.1");
  assert.deepEqual(print.mock.calls[0].arguments, [`http://localhost:${port}`]);
  // The proxy in front of the image is another container.
  const image = readFileSync(new URL("../demo/Dockerfile", import.meta.url), "utf8");
  assert.match(image, /^ENV .*\bLISTEN_HOST=0\.0\.0\.0\b/m);
});

test("the demo prints an address that a browser can open", () => {
  for (const host of ["127.0.0.1", "0.0.0.0", "::"]) assert.equal(nameOf(host), "localhost");
  // Told one address, it does not answer on localhost.
  for (const host of ["192.0.2.7", "demo.example.com"]) assert.equal(nameOf(host), host);
  assert.equal(nameOf("2001:db8::7"), "[2001:db8::7]");
});

test("the port answers, and survives a large body and an odd address", async () => {
  const server = demoServer({ password: PASSWORD, secure: false });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${origin}/healthz`)).status, 200);
    assert.equal((await fetch(`${origin}/healthz`, { method: "HEAD" })).status, 200);
    assert.equal((await fetch(`${origin}//example.org/x`)).status, 404);
    const big = { method: "POST", body: "x".repeat(100000) };
    assert.equal((await fetch(`${origin}/login`, big)).status, 413);
    assert.equal(
      (await fetch(`${origin}/`, { method: "OPTIONS", redirect: "manual" })).status,
      302,
    );
    const answer = await fetch(`${origin}/login`, {
      method: "POST",
      body: FORM,
      redirect: "manual",
    });
    assert.doesNotMatch(answer.headers.get("Set-Cookie"), /Secure|__Host/);
    // Neither another spelling of the address nor a made-up header gets around the limit.
    const guess = (path, from) =>
      fetch(`${origin}${path}`, {
        method: "POST",
        body: "j_password=no",
        headers: { "CF-Connecting-IP": from },
      });
    for (let i = 0; i < 10; i++) assert.equal((await guess("//login", `192.0.2.${i}`)).status, 401);
    for (const path of ["/login", "//login", "/login?here", "/x/../login"]) {
      assert.equal((await guess(path, "192.0.2.99")).status, 429, path);
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
