// A small stand-in for Bitbucket Data Center with invented data, so that anyone can try the app.
// It answers what the app asks for and nothing more. It takes a web Request and returns a
// Response.
//
// It keeps nothing. What a visitor approves or merges lives in the visitor's own cookie, which
// is signed with the password: nobody gets in with a cookie they wrote themselves, a new password
// ends every session, and so does a day.
import { createHmac, timingSafeEqual } from "node:crypto";
import { DEMO, PULL_REQUESTS, REPOS, USERS } from "./data.mjs";
import { hunks } from "./diff.mjs";

const COOKIE = "pocket-demo";
const DAY_SECONDS = 86400;
const MAX_BODY = 4096;
const VERDICTS = { A: "APPROVED", N: "NEEDS_WORK", U: "UNAPPROVED" };

const MINUTE_MS = 60000;
const COMMON = {
  "Cache-Control": "no-store",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=()",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

class Refused extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const missing = (what) => new Refused(404, `${what} does not exist.`);

const digest = (key, text) => createHmac("sha256", key).update(text).digest();
/** Takes the same time whether the first or the last character differs. */
const isSame = (a, b) => timingSafeEqual(digest("compare", a), digest("compare", b));
const signatureOf = (value, password) => digest(password, value).toString("base64url");

/** A browser takes a cookie with this prefix only over https, and only from this very host. */
const cookieName = (secure) => (secure ? `__Host-${COOKIE}` : COOKIE);

/** `in1766500000.A42.M23~signature`: since when, 42 approved, 23 merged. Unknown ones are left out. */
function readState(cookies, { password, secure, now }) {
  const found = new RegExp(
    `(?:^|;\\s*)${cookieName(secure)}=(in(\\d{10})((?:\\.[ANUM]\\d{1,4}){0,50}))~([\\w-]{43})(?:;|$)`,
  ).exec(cookies ?? "");
  if (!found || !isSame(found[4], signatureOf(found[1], password))) return null;
  const since = Number(found[2]);
  if (now / 1000 - since > DAY_SECONDS) return null;
  const state = { since, verdicts: new Map(), merged: new Set() };
  for (const [, kind, id] of found[3].matchAll(/\.([ANUM])(\d+)/g)) {
    const pr = PULL_REQUESTS.find((candidate) => candidate.id === Number(id));
    if (pr && kind === "M") state.merged.add(pr.id);
    else if (pr) state.verdicts.set(pr.id, VERDICTS[kind]);
  }
  return state;
}

function cookieOf(state, { secure, password }) {
  const letter = (status) => Object.keys(VERDICTS).find((key) => VERDICTS[key] === status);
  const parts = [
    ...[...state.verdicts].map(([id, status]) => `.${letter(status)}${id}`),
    ...[...state.merged].map((id) => `.M${id}`),
  ];
  const value = `in${state.since}${parts.join("")}`;
  return `${cookieName(secure)}=${value}~${signatureOf(value, password)}; Path=/; Max-Age=${DAY_SECONDS}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`;
}

const repositoryOf = ({ slug, name, project }) => ({ slug, name, project });
const latestCommit = (id) => id.toString(16).padStart(4, "0").repeat(10);
const textOf = (change) => (typeof change === "string" ? change : (change?.text ?? null));

function applied(files, changes) {
  const after = { ...files };
  for (const [path, change] of Object.entries(changes)) {
    if (change?.from) delete after[change.from];
    if (change === null) delete after[path];
    else after[path] = textOf(change);
  }
  return after;
}

/** Everything one visitor sees: the invented data plus what this visitor did to it. */
function world(state, now) {
  const time = (minutes) => now - minutes * MINUTE_MS;
  const prs = PULL_REQUESTS.map((raw) => {
    const merged = state.merged.has(raw.id);
    const mine = state.verdicts.get(raw.id);
    const isMe = (person) => person.user === DEMO;
    const reviewers = raw.reviewers.map((person) =>
      isMe(person) && mine ? { ...person, status: mine } : person,
    );
    const repo = REPOS.find(({ slug }) => slug === raw.repo);
    const all = raw.comments.flatMap((comment) => [comment, ...(comment.replies ?? [])]);
    const tasks = raw.comments.filter((c) => c.severity === "BLOCKER" && c.state === "OPEN");
    return {
      raw,
      repo,
      shown: {
        id: raw.id,
        version: merged ? 1 : 0,
        title: raw.title,
        description: raw.description,
        state: merged ? "MERGED" : "OPEN",
        open: !merged,
        closed: merged,
        draft: false,
        createdDate: time(raw.minutes + 60),
        updatedDate: time(raw.minutes),
        fromRef: {
          id: `refs/heads/${raw.branch}`,
          displayId: raw.branch,
          latestCommit: latestCommit(raw.id),
          repository: repositoryOf(repo),
        },
        toRef: { id: "refs/heads/main", displayId: "main", repository: repositoryOf(repo) },
        author: { user: raw.author, role: "AUTHOR", status: "UNAPPROVED" },
        reviewers: reviewers.map((person) => ({
          ...person,
          role: "REVIEWER",
          approved: person.status === "APPROVED",
        })),
        participants: [],
        properties: { commentCount: all.length, openTaskCount: tasks.length },
      },
    };
  });
  /** The files of a branch, or of the default branch. */
  const filesOf = (repo, at) => {
    const name = at?.replace(/^refs\/heads\//, "") || "main";
    const own = prs.filter((pr) => pr.repo === repo);
    if (name === "main") {
      return own
        .filter((pr) => state.merged.has(pr.raw.id))
        .reduce((files, pr) => applied(files, pr.raw.changes), repo.files);
    }
    const pr = own.find(({ raw }) => raw.branch === name);
    if (!pr) throw missing(`The branch ${name}`);
    return applied(repo.files, pr.raw.changes);
  };
  const commentOf = (comment) => ({
    id: comment.id,
    text: comment.text,
    author: comment.author,
    createdDate: time(comment.minutes),
    severity: comment.severity ?? "NORMAL",
    state: comment.state ?? "OPEN",
    comments: (comment.replies ?? []).map(commentOf),
  });
  return { state, time, prs, filesOf, commentOf };
}

const number = (text, fallback, max) => {
  const value = /^\d{1,6}$/.test(text ?? "") ? Number(text) : fallback;
  return Math.min(value, max);
};

function paged(values, query) {
  const start = number(query.get("start"), 0, 100000);
  const limit = Math.max(1, number(query.get("limit"), 25, 1000));
  const isLastPage = start + limit >= values.length;
  const page = values.slice(start, start + limit);
  const nextPageStart = isLastPage ? null : start + limit;
  return { values: page, size: page.length, start, limit, isLastPage, nextPageStart };
}

const has = (text, part) => text.toLowerCase().includes((part ?? "").toLowerCase());

function browse(files, path, query) {
  if (Object.hasOwn(files, path)) {
    const { values, ...rest } = paged(
      files[path].split("\n").map((text) => ({ text })),
      query,
    );
    return { lines: values, ...rest };
  }
  const prefix = path ? `${path}/` : "";
  const children = new Map();
  for (const file of Object.keys(files).sort()) {
    if (!file.startsWith(prefix)) continue;
    const [name, ...deeper] = file.slice(prefix.length).split("/");
    children.set(name, {
      path: { name, toString: name },
      type: deeper.length ? "DIRECTORY" : "FILE",
    });
  }
  if (!children.size) throw missing(`The path ${path}`);
  return { path: { toString: path }, children: paged([...children.values()], query) };
}

function changesOf({ raw, repo }) {
  return Object.entries(raw.changes).map(([path, change]) => {
    const path_ = { toString: path };
    if (change?.from) return { path: path_, srcPath: { toString: change.from }, type: "MOVE" };
    if (change === null) return { path: path_, type: "DELETE" };
    return { path: path_, type: Object.hasOwn(repo.files, path) ? "MODIFY" : "ADD" };
  });
}

function diffOf({ raw, repo }, path, query, commentOf) {
  if (!Object.hasOwn(raw.changes, path)) throw missing(`The path ${path}`);
  const change = raw.changes[path];
  const before = repo.files[change?.from ?? path] ?? "";
  const notes = raw.comments.filter((comment) => comment.path === path);
  const parts = hunks(before, textOf(change) ?? "", number(query.get("contextLines"), 10, 100));
  for (const { type, lines } of parts.flatMap((hunk) => hunk.segments)) {
    for (const line of type === "REMOVED" ? [] : lines) {
      const here = notes.filter((note) => note.line === line.destination);
      if (here.length) line.commentIds = here.map((note) => note.id);
    }
  }
  return {
    diffs: [{ hunks: parts, lineComments: notes.map(commentOf), truncated: false }],
    truncated: false,
  };
}

function mergeCheck({ shown }) {
  const approved = shown.reviewers.some((person) => person.status === "APPROVED");
  const vetoes = [];
  if (!approved) vetoes.push({ summaryMessage: "Needs one more approval." });
  if (shown.properties.openTaskCount) vetoes.push({ summaryMessage: "There are open tasks." });
  return { canMerge: shown.open && !vetoes.length, conflicted: false, vetoes };
}

function branchesOf(here, repo, query) {
  const builds = (state) => ({ [state]: 1 });
  const branch = (name, minutes, more) => ({
    id: `refs/heads/${name}`,
    displayId: name,
    type: "BRANCH",
    isDefault: name === "main",
    metadata: {
      "demo:latest-commit-metadata": { committerTimestamp: here.time(minutes) },
      ...more,
    },
  });
  const all = here.prs
    .filter((pr) => pr.repo === repo)
    .sort((a, b) => a.raw.minutes - b.raw.minutes)
    .map(({ raw, shown }) =>
      branch(raw.branch, raw.minutes, {
        "demo:ahead-behind-metadata-provider": { ahead: shown.open ? 1 : 0, behind: 0 },
        "demo:build-status-metadata": builds(raw.build),
        "demo:outgoing-pull-request-metadata": { pullRequest: { id: raw.id, state: shown.state } },
      }),
    );
  const main = branch("main", 5000, { "demo:build-status-metadata": builds("successful") });
  const wanted = [main, ...all].filter(({ displayId }) => has(displayId, query.get("filterText")));
  return paged(wanted, query);
}

const escaped = (text) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function searchCode(here, { query, limits }) {
  const typed = typeof query === "string" ? query.trim().slice(0, 100) : "";
  if (!typed) throw new Refused(400, "Type something to search for.");
  const hits = [];
  for (const repo of REPOS) {
    for (const [file, text] of Object.entries(here.filesOf(repo))) {
      const contexts = text.split("\n").flatMap((line, i) => {
        const at = line.toLowerCase().indexOf(typed.toLowerCase());
        if (at < 0) return [];
        const [head, hit] = [line.slice(0, at), line.slice(at, at + typed.length)];
        const tail = line.slice(at + typed.length);
        return [{ line: i + 1, text: `${escaped(head)}<em>${escaped(hit)}</em>${escaped(tail)}` }];
      });
      if (!contexts.length) continue;
      hits.push({ file, repository: repositoryOf(repo), hitContexts: [contexts] });
    }
  }
  const query_ = new URLSearchParams({
    limit: String(Number.isInteger(limits?.primary) ? limits.primary : 25),
  });
  return { code: paged(hits, query_) };
}

async function bodyOf(request) {
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY) {
    throw new Refused(413, "That is too much.");
  }
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Refused(413, "That is too much.");
  return text;
}
async function jsonOf(request) {
  try {
    const data = JSON.parse(await bodyOf(request));
    if (data && typeof data === "object") return data;
  } catch (error) {
    if (error instanceof Refused) throw error;
  }
  throw new Refused(400, "This is not JSON.");
}

async function setVerdict(here, pr, slug, request) {
  const { status, lastReviewedCommit } = await jsonOf(request);
  if (slug !== DEMO.slug) throw new Refused(403, "You can only review as yourself.");
  if (!Object.values(VERDICTS).includes(status)) throw new Refused(400, "Unknown status.");
  if (!pr.shown.open) throw new Refused(409, "This pull request is already merged.");
  if (pr.raw.author === DEMO) throw new Refused(409, "You cannot review your own pull request.");
  if (lastReviewedCommit && lastReviewedCommit !== pr.shown.fromRef.latestCommit) {
    throw new Refused(409, "There is a newer commit.");
  }
  here.state.verdicts.set(pr.raw.id, status);
  return { user: DEMO, role: "REVIEWER", status, approved: status === "APPROVED" };
}

function mergeNow(here, pr, query) {
  if (!pr.shown.open) throw new Refused(409, "This pull request is already merged.");
  if (query.get("version") !== String(pr.shown.version)) {
    throw new Refused(409, "This pull request has changed in the meantime.");
  }
  if (!mergeCheck(pr).canMerge) throw new Refused(409, "This cannot be merged yet.");
  here.state.merged.add(pr.raw.id);
  return { ...pr.shown, state: "MERGED", open: false, closed: true, version: 1 };
}

async function prAnswer(here, repo, rest, request, query) {
  const [id, what, ...more] = rest;
  const pr = here.prs.find(({ raw, repo: home }) => home === repo && String(raw.id) === id);
  if (!pr) throw missing(`Pull request ${id}`);
  const ask = `${request.method} ${what ?? ""}`;
  if (ask === "PUT participants") return setVerdict(here, pr, more[0], request);
  if (ask === "POST merge") return mergeNow(here, pr, query);
  if (request.method !== "GET") throw new Refused(405, "The demo cannot do that.");
  if (!what) return pr.shown;
  if (what === "merge") return mergeCheck(pr);
  if (what === "changes") return paged(changesOf(pr), query);
  if (what === "diff") return diffOf(pr, more.join("/"), query, here.commentOf);
  if (what === "activities") {
    const comments = [...pr.raw.comments].sort((a, b) => a.minutes - b.minutes);
    return paged(
      comments.map((comment) => ({
        id: comment.id,
        action: "COMMENTED",
        commentAction: "ADDED",
        user: comment.author,
        comment: here.commentOf(comment),
        ...(comment.path && { commentAnchor: { path: comment.path, line: comment.line } }),
      })),
      query,
    );
  }
  throw missing("This address");
}

async function restAnswer(here, path, request, query) {
  const shown = (prs) => prs.sort((a, b) => a.raw.minutes - b.raw.minutes).map((pr) => pr.shown);
  const inState = ({ shown: pr }) => [pr.state, "ALL"].includes(query.get("state") ?? "OPEN");

  const repoPath = /^\/rest\/api\/latest\/projects\/([^/]+)\/repos\/([^/]+)\/([^/]+)\/?(.*)$/;
  const [, key, slug, kind, rest] = repoPath.exec(path) ?? [];
  if (kind) {
    const repo = REPOS.find((one) => one.slug === slug && one.project.key === key);
    if (!repo) throw missing(`The repository ${key}/${slug}`);
    const parts = rest.split("/").filter(Boolean);
    if (kind === "pull-requests" && parts.length) {
      return prAnswer(here, repo, parts, request, query);
    }
    if (request.method !== "GET") throw new Refused(405, "The demo cannot do that.");
    if (kind === "pull-requests") {
      return paged(shown(here.prs.filter((pr) => pr.repo === repo && inState(pr))), query);
    }
    if (kind === "branches") return branchesOf(here, repo, query);
    if (kind === "browse") {
      return browse(here.filesOf(repo, query.get("at")), parts.join("/"), query);
    }
    throw missing("This address");
  }

  if (path === "/rest/search/latest/search" && request.method === "POST") {
    return searchCode(here, await jsonOf(request));
  }
  if (request.method !== "GET") throw new Refused(405, "The demo cannot do that.");
  if (path === "/rest/api/latest/dashboard/pull-requests") {
    const isMine = ({ raw }) =>
      query.get("role") === "AUTHOR"
        ? raw.author === DEMO
        : raw.reviewers.some(({ user }) => user === DEMO);
    return paged(shown(here.prs.filter((pr) => isMine(pr) && inState(pr))), query);
  }
  if (path === "/rest/api/latest/profile/recent/repos") {
    return paged(REPOS.map(repositoryOf), query);
  }
  if (path === "/rest/api/latest/repos") {
    const project = query.get("projectkey");
    const found = REPOS.filter(
      (repo) => has(repo.name, query.get("name")) && (!project || repo.project.key === project),
    );
    return paged(found.map(repositoryOf), query);
  }
  if (path === "/rest/api/latest/users") {
    const fits = (user) => has(`${user.name} ${user.displayName}`, query.get("filter"));
    return paged(USERS.filter(fits), query);
  }
  const [, commit] = /^\/rest\/build-status\/latest\/commits\/stats\/(\w+)$/.exec(path) ?? [];
  if (commit) {
    const pr = PULL_REQUESTS.find(({ id }) => latestCommit(id) === commit);
    const none = { successful: 0, failed: 0, inProgress: 0, cancelled: 0, unknown: 0 };
    return pr ? { ...none, [pr.build]: 1 } : none;
  }
  throw missing("This address");
}

const HERE = "/dashboard?pocket";
const LOGIN_HERE = "/login?here";

const PAGE = (title, content) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 26rem; margin: 0 auto; padding: 2rem 1rem; }
  label { display: block; margin: 1rem 0; }
  input, button { box-sizing: border-box; width: 100%; min-height: 44px; padding: 0 .75rem; font: inherit; }
  button { margin-top: .5rem; }
</style>
<h1>${title}</h1>
${content}
<p>This is a demo server for the app
<a href="https://github.com/sapn95/bb-pr-pocket">BB PR Pocket</a>. It is not Bitbucket and has
nothing to do with Atlassian. All people, repositories and pull requests are invented.</p>
</html>
`;

/** From the first page, signing in leads to the interface in the browser, else to the app's page. */
const loginPage = (wrong, here) =>
  PAGE(
    "Demo sign-in",
    `${wrong ? '<p role="alert">That is not the demo user or its password.</p>' : ""}
<form method="post" action="${here ? LOGIN_HERE : "/login"}">
<label>User <input name="j_username" autocapitalize="none" autocorrect="off" autocomplete="off" required></label>
<label>Password <input name="j_password" type="password" autocomplete="off" required></label>
<button>Sign in</button>
</form>`,
  );
const homePage = PAGE(
  "Signed in",
  `<p>Now open this server in the app, or <a href="${HERE}">use it here in the browser</a>. What you
approve or merge is only for you and is forgotten after a day. <a href="/login">Sign in again</a> to
start over.</p>`,
);
// Like the page that the Android app makes for itself.
const INTERFACE = `<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body>
<script src="?pocket.js"></script></body></html>`;
const INTERFACE_POLICY =
  "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const html = (status, body, headers) =>
  new Response(body, {
    status,
    headers: {
      ...COMMON,
      "Content-Type": "text/html; charset=utf-8",
      // The app runs inside this page on iOS, so it has to reach the server.
      "Content-Security-Policy":
        "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      ...headers,
    },
  });
const redirect = (Location, headers) =>
  new Response(null, { status: 302, headers: { ...COMMON, Location, ...headers } });
const json = (status, body, headers) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...COMMON, "Content-Type": "application/json", ...headers },
  });
const problem = ({ status, message }, headers) => json(status, { errors: [{ message }] }, headers);

async function login(request, here, options) {
  if (request.method !== "POST") return html(200, loginPage(false, here));
  const form = new URLSearchParams(await bodyOf(request));
  const isDemo = form.get("j_username")?.trim().toLowerCase() === DEMO.name;
  const isRight = isSame(form.get("j_password") ?? "", options.password);
  if (!isDemo || !isRight) return html(401, loginPage(true, here));
  const since = Math.floor(options.now / 1000);
  const fresh = cookieOf({ since, verdicts: new Map(), merged: new Set() }, options);
  // One of two fixed places, so that nobody can send visitors elsewhere with a link to this page.
  return redirect(here ? HERE : "/dashboard", { "Set-Cookie": fresh });
}

/**
 * `password` is the one of the demo user. `secure` says whether visitors come over https, which a
 * server behind a proxy cannot see. `script` is the interface of the app, for visitors without it.
 */
export async function handle(request, { password, secure = true, now = Date.now(), script }) {
  const options = { password, secure, now };
  const url = new URL(request.url);
  const state = readState(request.headers.get("Cookie"), options);
  const path = url.pathname;
  try {
    if (path === "/healthz") return json(200, { status: "ok" });
    if (path === "/login") return await login(request, url.search === "?here", options);
    if (!path.startsWith("/rest/")) {
      if (path !== "/" && path !== "/dashboard") return html(404, PAGE("Not found", ""));
      if (path === "/") return redirect(state ? HERE : LOGIN_HERE);
      if (!state) return redirect("/login");
      if (url.search === "?pocket.js" && script) {
        return new Response(script, { headers: { ...COMMON, "Content-Type": "text/javascript" } });
      }
      if (url.search === "?pocket" && script) {
        return html(200, INTERFACE, { "Content-Security-Policy": INTERFACE_POLICY });
      }
      return html(200, homePage);
    }
    if (!state) return problem(new Refused(401, "You are not signed in."));
    const before = cookieOf(state, options);
    let parts;
    try {
      parts = decodeURIComponent(path);
    } catch {
      throw new Refused(400, "This address is broken.");
    }
    const body = await restAnswer(world(state, now), parts, request, url.searchParams);
    const after = cookieOf(state, options);
    return json(200, body, {
      "X-AUSERNAME": DEMO.name,
      ...(after !== before && { "Set-Cookie": after }),
    });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return problem(error, state && { "X-AUSERNAME": DEMO.name });
  }
}
