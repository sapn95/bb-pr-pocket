import {
  ago,
  branchOf,
  buildDoubt,
  buildState,
  changeOf,
  contextOf,
  diffRows,
  encodePath,
  explain,
  flattenComment,
  foldersFirst,
  hitPieces,
  isUser,
  matchesPr,
  mergeBlocks,
  mergeMessage,
  nextPr,
  parseRoute,
  prApi,
  prHash,
  projectHash,
  projectsOf,
  refOf,
  refusal,
  repoApi,
  repoHash,
  retryDelay,
  reviewActions,
  stepsBack,
  threadsOf,
  userName,
  verdictOf,
} from "./core.mjs";
import { markdown } from "./markdown.mjs";

// The app that injects this script replaces the placeholder with the origin the
// user typed in. On any other origin, such as a sign-in page, nothing happens.
const context = contextOf(location, "__POCKET_ORIGIN__");
// Android runs the script again when the page is replaced below. Starting again
// would replace it again, without end.
if (context !== null && window.top === window && !window.pocketStarted) {
  window.pocketStarted = true;
  start();
}

function start() {
  const PAGE_LIMIT = 100;
  const MAX_PAGES = 10;
  const LOGIN_RETRY_MS = 15000;
  const TIMEOUT_MS = 20000;
  // A merge can take long, and giving up early leaves you unsure whether it happened.
  const CHANGE_TIMEOUT_MS = 60000;
  const SLOW_MS = 5000;
  const FRESH_MS = 60000;
  const RECONNECT_MS = 5000;
  // Build states asked for at the same time, and how far outside the screen a card counts as near.
  const BUILDS_AT_ONCE = 4;
  const NEAR = "400px 0px";
  // The app around this page answers here with its own list of accounts.
  const ACCOUNTS = "pocket://accounts";
  // The Android app serves an empty page of its own here. Elsewhere this is Bitbucket's page.
  const ownPage = location.search === "?pocket";
  const CSS = `
    :host { all: initial; position: fixed; inset: 0; display: flex; flex-direction: column; color-scheme: light dark;
      --bg: light-dark(#f3f5f7, #0f1317); --card: light-dark(#fff, #171c22); --fg: light-dark(#16191d, #e6eaee);
      --dim: light-dark(#55606b, #9aa6b2); --line: light-dark(#d9dee4, #2a323b); --edge: light-dark(#87929e, #6b7785);
      --link: light-dark(#0b57d0, #7db1ff); --good: light-dark(#1a6b45, #6fd19c); --bad: light-dark(#a8370a, #ff9b73);
      --add: light-dark(#dff3e6, #16361f); --del: light-dark(#fbe3da, #472519); --ref: light-dark(#0b6472, #6fcbd9); --mark: light-dark(#ffe08a, #6b5200);
      background: var(--bg); color: var(--fg); font: 16px/1.4 system-ui, sans-serif; -webkit-text-size-adjust: 100%; }
    * { box-sizing: border-box; }
    .top { flex: none; background: var(--card); }
    header { display: flex; align-items: center; gap: 4px; min-height: 60px; padding: 0 6px 0 16px; border-bottom: 1px solid var(--line); }
    header.sub { padding-left: 6px; } header > div { flex: 1; min-width: 0; }
    h1 { margin: 0; font-size: 20px; line-height: 1.3; } .sub h1 { font-size: 17px; }
    h1, header .mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    h2 { margin: 0; padding: 14px 16px 6px; font-size: 13px; color: var(--dim); }
    svg { display: block; width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    a { color: var(--link); } :focus-visible { outline: 2px solid var(--link); outline-offset: -2px; }
    .icon { display: flex; flex: none; align-items: center; justify-content: center; width: 44px; height: 44px; padding: 0; border: 0; background: none; color: var(--link); cursor: pointer; }
    .btn { display: inline-flex; align-items: center; min-height: 48px; margin: 4px 8px 4px 0; padding: 0 16px; border: 1px solid var(--edge); border-radius: 6px; color: var(--fg); text-decoration: none; }
    .seg { display: flex; border-bottom: 1px solid var(--line); }
    .seg a { display: flex; flex: 1; align-items: center; justify-content: center; min-height: 46px; border-bottom: 3px solid transparent; color: var(--dim); font-size: 15px; text-decoration: none; }
    .seg a[aria-current] { border-color: var(--link); color: var(--fg); font-weight: 600; }
    .tabs { flex: none; display: flex; padding-bottom: env(safe-area-inset-bottom); background: var(--card); border-top: 1px solid var(--line); }
    .tabs a, .tabs > span { display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 56px; color: var(--dim); font-size: 12px; text-decoration: none; }
    .tabs a[aria-current] { color: var(--link); font-weight: 600; } .tabs.step a, .tabs.step > span { font-size: 15px; } .tabs.step a { color: var(--link); }
    .acts { flex-wrap: wrap; gap: 8px; padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); } .acts p { flex: 1 0 100%; max-height: 40vh; margin: 0; overflow-y: auto; overflow-wrap: anywhere; }
    .acts button, .acts a, .acts > span { flex: 1; min-height: 48px; padding: 0 4px; border: 1px solid var(--edge); border-radius: 6px; background: none; color: var(--fg); font: inherit; font-size: 15px; white-space: nowrap; cursor: pointer; }
    .acts > span { border-color: var(--line); color: var(--dim); cursor: default; }
    .acts .main { border-color: var(--link); background: var(--link); color: var(--card); font-weight: 600; }
    main { flex: 1; min-height: 0; padding: 0 max(0px, (100% - 900px) / 2) 16px; overflow: hidden auto; overscroll-behavior: contain; }
    .field { padding: 10px 16px; background: var(--card); border-bottom: 1px solid var(--line); } label { display: block; margin-bottom: 4px; color: var(--dim); font-size: 13px; }
    .chips { display: grid; grid-template-columns: repeat(4, auto); gap: 6px; margin-top: 10px; }
    .chips button { display: flex; flex-direction: column-reverse; align-items: center; justify-content: center; min-height: 50px; padding: 0; border: 1px solid var(--edge); border-radius: 6px; background: none; color: var(--dim); font: inherit; font-size: 12px; cursor: pointer; }
    .chips b { color: var(--fg); font-size: 16px; line-height: 1.2; } .chips [aria-pressed="true"], .chips [aria-pressed="true"] b { border-color: var(--link); background: var(--link); color: var(--card); }
    input { width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--edge); border-radius: 6px; background: var(--card); color: var(--fg); font: inherit; }
    .item { display: block; padding: 11px 16px; background: var(--card); border-bottom: 1px solid var(--line); color: var(--fg); text-decoration: none; overflow-wrap: anywhere; }
    .title { font-weight: 600; } .mono { font-family: ui-monospace, Menlo, monospace; } .title.mono { font-size: 15px; font-weight: 500; }
    .dim { color: var(--dim); font-size: 13px; } .meta { display: flex; flex-wrap: wrap; gap: 2px 12px; margin-top: 4px; }
    .text { margin-top: 8px; font-size: 15px; }
    .text > :first-child { margin-top: 0; } .text > :last-child { margin-bottom: 0; }
    .text p, .text ul, .text ol, .text pre, .text blockquote, .table { margin: 8px 0; } .text h3 { margin: 14px 0 4px; font-size: 15px; }
    .text ul, .text ol { padding-left: 22px; } .text .task { list-style: none; margin-left: -20px; } .text hr { border: 0; border-top: 1px solid var(--line); }
    .text code { padding: 1px 4px; border-radius: 4px; background: var(--bg); font: 0.88em ui-monospace, Menlo, monospace; }
    .text pre { overflow-x: auto; padding: 8px; border-radius: 6px; background: var(--bg); } .text pre code { padding: 0; }
    .text blockquote { margin-left: 0; padding-left: 12px; border-left: 2px solid var(--edge); color: var(--dim); }
    .table { overflow-x: auto; } table { border-collapse: collapse; font-size: 14px; }
    th, td { padding: 6px 10px 6px 0; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
    .fold { max-height: 240px; overflow: hidden; } .more { min-height: 44px; padding: 0 12px 0 0; border: 0; background: none; color: var(--link); font: inherit; cursor: pointer; }
    .more[hidden] { display: none; }
    .wait { display: flex; align-items: center; gap: 10px; } .wait::before { content: ""; flex: none; width: 18px; height: 18px; border: 2px solid var(--line); border-top-color: var(--link); border-radius: 50%; animation: turn 0.8s linear infinite; }
    @keyframes turn { to { transform: rotate(1turn); } } @media (prefers-reduced-motion: reduce) { .wait::before { animation-duration: 4s; } }
    button.btn { background: none; font: inherit; cursor: pointer; } .fail p, .merge p { margin: 0 0 8px; } .merge .msg { padding: 0; } .msg { margin: 0; padding: 16px; color: var(--dim); }
    .ref { color: var(--ref); } .good { color: var(--good); font-weight: 600; } .bad { color: var(--bad); font-weight: 600; }
    .hit { margin-top: 6px; padding: 6px 8px; overflow: hidden; background: var(--bg); border-radius: 4px; font-size: 13px; text-overflow: ellipsis; white-space: pre; }
    mark { background: var(--mark); color: inherit; }
    .code { overflow-x: auto; background: var(--card); border-bottom: 1px solid var(--line); font: 13px/1.7 ui-monospace, Menlo, monospace; }
    .lines { min-width: max-content; } .ln { display: flex; white-space: pre; tab-size: 4; }
    .no { flex: none; width: 5ch; padding-right: 1ch; color: var(--dim); text-align: right; user-select: none; -webkit-user-select: none; }
    .add { background: var(--add); } .del { background: var(--del); } .hunk { padding: 6px 12px; color: var(--dim); }
    .note { position: sticky; left: 12px; width: min(calc(100vw - 24px), 640px); margin: 6px 12px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); font: 14px/1.45 system-ui, sans-serif; white-space: normal; overflow-wrap: anywhere; }
    .note .text, .item .text { font-size: 14px; margin-top: 2px; } .reply { margin: 8px 0 0 12px; }
    h1:focus { outline: none; }
    .text.raw { white-space: pre-wrap; } .notices { flex: none; max-height: 40%; overflow-y: auto; }
  `;

  const mount = document.createElement("div");
  const root = mount.attachShadow({ mode: "open" });
  // A constructed sheet, because the server's CSP may forbid <style> elements.
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  root.adoptedStyleSheets = [sheet];

  /**
   * Replaces Bitbucket's own page before it loads its scripts. Not with window.stop():
   * Chromium then waits for a body that never comes and paints nothing at all.
   */
  function takeOver() {
    if (!ownPage) {
      document.open();
      document.write("<!doctype html><html><head></head><body></body></html>");
      document.close();
    }
    const viewport = document.createElement("meta");
    viewport.name = "viewport";
    viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover";
    document.head.append(viewport);
    document.title = "BB PR Pocket";
    document.body.style.margin = "0";
    document.body.append(mount);
    // open() drops all listeners, so they are added here each time.
    window.addEventListener("popstate", track);
    window.addEventListener("hashchange", () => render(false, true));
    window.addEventListener("online", () => root.querySelector("main > .fail") && render());
    // Chromium can still load the original page over ours. Then take over again.
    for (const event of ["DOMContentLoaded", "load"]) {
      window.addEventListener(event, () => mount.isConnected || takeOver());
    }
  }

  /** Builds an element. Server text only ever becomes a text node, never markup. */
  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props ?? {})) {
      if (key === "onclick") node.addEventListener("click", value);
      else if (value !== null && value !== undefined) node.setAttribute(key, value);
    }
    node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== ""));
    return node;
  }

  class SignedOut extends Error {}
  /** Status 0 means that no answer came. */
  class Failed extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  /** The entry on screen, with the addresses of those of ours behind it in the history. */
  let current = { hash: "", trail: [] };
  function track() {
    const { hash } = location;
    // A new entry has no state yet. A tap on the address already shown replaces the entry.
    const trail =
      history.state?.trail ??
      (hash === current.hash ? current.trail : [...current.trail, current.hash]);
    history.replaceState({ trail }, "");
    current = { hash, trail };
  }

  /** What to put back when an address is shown again. */
  const memories = new Map();
  const keyOf = (hash) => JSON.stringify(parseRoute(hash));
  function memory(key) {
    if (!memories.has(key)) memories.set(key, {});
    return memories.get(key);
  }
  /** The address whose content is on screen, and where its list still has to scroll to. */
  let shown = null;
  let place = 0;
  function settle() {
    const main = root.querySelector("main");
    if (!main || !place) return;
    main.scrollTop = place;
    if (main.scrollTop >= place - 1) place = 0;
  }

  /** Failures of writes whose page you have left. They stay until you dismiss them. */
  const notices = h("div", { class: "notices" });
  function report(route, text) {
    const note = h(
      "div",
      { class: "item fail", role: "alert" },
      h("p", null, `${route.project}/${route.repo} #${route.id}: ${text}`),
      h("a", { class: "btn", href: prHash(route) }, "Open"),
      h("button", { class: "btn", onclick: () => note.remove() }, "Dismiss"),
    );
    notices.append(note);
  }

  /** The name of the signed-in user. Bitbucket puts it on every answer. */
  let me = null;

  /** The only way to the server. What changes something is sent once and never repeated. */
  async function request(path, method = "GET", body, once = method !== "GET") {
    for (let attempt = 0; ; attempt++) {
      let retryAfter;
      try {
        const response = await fetch(context + path, {
          method,
          body: body && JSON.stringify(body),
          credentials: "same-origin",
          headers: {
            Accept: "application/json",
            ...(body && { "Content-Type": "application/json" }),
          },
          // A sign-in proxy answers with a redirect to another origin.
          redirect: "manual",
          signal: AbortSignal.timeout(once ? CHANGE_TIMEOUT_MS : TIMEOUT_MS),
        });
        if (response.type === "opaqueredirect" || response.status === 401) throw new SignedOut();
        me = userName(response.headers.get("X-AUSERNAME")) ?? me;
        retryAfter = response.headers.get("Retry-After");
        const isJson = /json/.test(response.headers.get("Content-Type"));
        const data = isJson ? await response.json() : null;
        if (response.ok && isJson) return data;
        if (response.ok) throw new Failed("The server sent something else than data.", 200);
        throw new Failed(explain(response.status, refusal(data)), response.status);
      } catch (error) {
        if (error instanceof SignedOut) throw error;
        const failure = error instanceof Failed ? error : noAnswer(error);
        const late = error.name === "TimeoutError";
        const wait = late || once ? null : retryDelay(attempt, failure.status, retryAfter);
        if (wait === null) throw failure;
        await pause(wait);
      }
    }
  }

  function noAnswer(error) {
    if (error.name === "TimeoutError") return new Failed("The server did not answer in time.", 0);
    return new Failed("No connection to the server. Check the network or the VPN.", 0);
  }

  /** Answers of the last minute, so that going back does not wait again. */
  const recent = new Map();
  function get(path) {
    const known = recent.get(path);
    if (known && Date.now() - known.at < FRESH_MS) return known.answer;
    const answer = request(path);
    for (const [old, { at }] of recent) if (Date.now() - at >= FRESH_MS) recent.delete(old);
    recent.set(path, { at: Date.now(), answer });
    answer.catch(() => recent.delete(path));
    return answer;
  }
  function reload() {
    recent.clear();
    render();
  }

  /** For each pull request, the commit you last looked at. */
  const seen = new Map();
  /** Keeps the first one, until you are told that there is a newer one. */
  function see(api, pr) {
    if (!seen.has(api)) seen.set(api, pr.fromRef.latestCommit);
  }

  /** Your own verdict on a pull request. `go` says whether it is still wanted. */
  async function review(route, pr, status, go) {
    const everyone = [...pr.reviewers, ...(pr.participants ?? [])];
    let user = everyone.map((person) => person.user).find((candidate) => isUser(candidate, me));
    if (!user) {
      const found = await get(`/rest/api/latest/users?filter=${encodeURIComponent(me)}&limit=100`);
      user = found.values.find((candidate) => isUser(candidate, me));
    }
    if (!user) throw new Error("Your user was not found.");
    // With the commit on screen, the server refuses if a newer one has arrived.
    const lastReviewedCommit = pr.fromRef.latestCommit;
    const path = `${prApi(route)}/participants/${encodeURIComponent(user.slug)}`;
    if (!go()) return;
    try {
      await request(path, "PUT", { status, lastReviewedCommit });
    } finally {
      // Also after a failure: the server may have saved it before the connection broke.
      recent.clear();
    }
  }

  /** The message Bitbucket's own page would fill in, or null where the server has none to offer. */
  const suggestedMessage = (api) =>
    request(`${api}/commit-message-suggestion`).then(mergeMessage, (error) => {
      if (error.status === 404) return null;
      throw error;
    });

  /**
   * Merges exactly the version that was checked. The server refuses if it has changed since.
   * Merge checks may look at the message, and without one the server takes a bare default.
   */
  async function merge(route, { version }, message) {
    const api = prApi(route);
    try {
      await request(`${api}/merge?version=${version}`, "POST", {
        version,
        ...(message && { message, autoSubject: false }),
      });
    } catch (error) {
      if (!(error instanceof SignedOut)) throw error;
      // Bitbucket also says 401 to someone who is signed in but may not merge.
      await request(api);
      throw new Failed("You are not allowed to merge here.", 401);
    } finally {
      recent.clear();
    }
  }

  async function getAll(path) {
    const values = [];
    let next = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      const join = path.includes("?") ? "&" : "?";
      const data = await get(`${path}${join}limit=${PAGE_LIMIT}&start=${next}`);
      values.push(...data.values);
      if (data.isLastPage || data.nextPageStart == null) return { values, complete: true };
      next = data.nextPageStart;
    }
    return { values, complete: false };
  }

  const getBuild = (pr, ask = get) =>
    ask(
      `/rest/build-status/latest/commits/stats/${encodeURIComponent(pr.fromRef.latestCommit)}`,
    ).then(buildState, () => "unknown");

  function signIn() {
    const key = "pocket-sign-in";
    const last = Number(sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < LOGIN_RETRY_MS) return false;
    sessionStorage.setItem(key, String(Date.now()));
    // Signing in ends on the first page. This is the way back to where you were.
    sessionStorage.setItem("pocket-back", location.hash);
    location.assign(`${context}/login?next=/dashboard`);
    return true;
  }

  const ICONS = {
    pr: "M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M6 9v6M18 15V9a3 3 0 0 0-3-3h-3",
    repo: "M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
    find: "M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M20 20l-4-4",
    back: "M15 5l-7 7 7 7",
    person: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 8 0 0 1 16 0",
    reload: "M20 11a8 8 0 1 0-2 6M20 5v6h-6",
  };
  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  const build = (node) =>
    typeof node === "string" ? node : h(node[0], node[1], ...node[2].map(build));
  function rich(text) {
    try {
      return h("div", { class: "text" }, markdown(text, location.origin + context).map(build));
    } catch (error) {
      // Nested deeply enough, a text overflows the stack. The rest of the page must still work.
      console.error(error);
      return h("div", { class: "text raw" }, text);
    }
  }

  /** Cuts a long text, so that what follows stays within reach. */
  function foldable(node) {
    const button = h("button", { class: "more", "aria-expanded": "false", hidden: "" }, "Show all");
    node.classList.add("fold");
    button.addEventListener("click", () => {
      const open = !node.classList.toggle("fold");
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "Show less" : "Show all";
    });
    requestAnimationFrame(() => {
      if (node.scrollHeight > node.clientHeight + 1) button.hidden = false;
    });
    return [node, button];
  }

  const span = (text, tone) => h("span", { class: tone }, text);
  const message = (text) => h("p", { class: "msg" }, text);
  /** Says that something is on its way, and after a while that it takes long. */
  function waiting(text = "Loading …") {
    const label = span(text);
    setTimeout(() => (label.textContent = "Still waiting for the server …"), SLOW_MS);
    return h("p", { class: "msg wait", role: "status" }, label);
  }
  /** What went wrong, and what you can do about it. */
  function failed(error, retry) {
    const signedOut = error instanceof SignedOut;
    // Anything else is a bug in this app, and its text helps to find it.
    const known = signedOut || error instanceof Failed;
    if (!known) console.error(error);
    const text = known ? error.message : `The app made a mistake: ${error.message}`;
    return h(
      "div",
      { class: "item fail", role: "alert" },
      h("p", null, signedOut ? "Signing in did not work." : text),
      h("button", { class: "btn", onclick: retry }, "Try again"),
      signedOut
        ? h("a", { class: "btn", href: `${context}/login?next=/dashboard` }, "Sign in")
        : null,
      signedOut || error.status === 0 ? h("a", { class: "btn", href: ACCOUNTS }, "Accounts") : null,
    );
  }
  const age = (time) => (time ? span(ago(time, Date.now())) : null);
  const incomplete = (list) =>
    list.complete ? null : message(`Only the first ${list.values.length} are shown.`);
  const BUILD = {
    passed: ["good", "✓ Build passed"],
    failed: ["bad", "✗ Build failed"],
    running: [null, "… Build running"],
    none: [null, "No build"],
    unknown: [null, "Build unknown"],
  };
  const buildBadge = (state) => span(BUILD[state][1], BUILD[state][0] ?? "");

  /** Badges that wait for their state, and those of them near the screen. */
  const badges = new WeakMap();
  const near = new Set();
  let watcher;
  let asking = 0;
  /** The last state of each commit, so that a list drawn again keeps the height of its cards. */
  const built = new Map();
  function liveBadge(pr) {
    const known = built.get(pr.fromRef.latestCommit);
    const badge = known ? buildBadge(known) : span("Build …");
    badge.classList.add("build");
    badges.set(badge, pr);
    return badge;
  }
  function askBuilds() {
    for (const badge of near) {
      if (asking >= BUILDS_AT_ONCE) return;
      near.delete(badge);
      if (!badge.isConnected) continue;
      watcher.unobserve(badge);
      badge.classList.remove("build");
      asking++;
      const pr = badges.get(badge);
      getBuild(pr).then((state) => {
        built.set(pr.fromRef.latestCommit, state);
        badge.replaceWith(buildBadge(state));
        asking--;
        askBuilds();
      });
    }
  }
  /** Watches the badges in the list on screen. Call it whenever cards have been added. */
  function watchBuilds() {
    const main = root.querySelector("main");
    if (!main) return;
    // The margin only counts for the box that scrolls, so each list needs its own watcher.
    if (watcher?.root !== main) {
      watcher?.disconnect();
      near.clear();
      watcher = new IntersectionObserver(
        (entries) => {
          for (const { target, isIntersecting } of entries) {
            if (isIntersecting) near.add(target);
            else near.delete(target);
          }
          askBuilds();
        },
        { root: main, rootMargin: NEAR },
      );
    }
    for (const badge of main.querySelectorAll(".build")) watcher.observe(badge);
  }

  function item({ title, href, sub, meta, mono, isRef }, ...more) {
    return h(
      href ? "a" : "div",
      { class: "item", href },
      h("div", { class: `title${mono ? " mono" : ""}${isRef ? " ref" : ""}` }, title),
      sub ? h("div", { class: "dim mono ref" }, sub) : null,
      meta ? h("div", { class: "dim meta" }, meta) : null,
      ...more,
    );
  }

  /** Goes back to where you came from, if that is in the history. Else the link is followed. */
  function goBack(event) {
    const steps = stepsBack(location.hash, current.trail);
    if (!steps) return;
    event.preventDefault();
    history.go(-steps);
  }

  const top = ({ title, sub, back }, tabs) =>
    h(
      "div",
      { class: "top" },
      h(
        "header",
        { class: back ? "sub" : null },
        back
          ? h(
              "a",
              { class: "icon", href: back, "aria-label": "Back", onclick: goBack },
              icon("back"),
            )
          : null,
        h(
          "div",
          null,
          h("h1", { tabindex: "-1" }, title),
          sub ? h("div", { class: "dim mono ref" }, sub) : null,
        ),
        h("button", { class: "icon", onclick: reload, "aria-label": "Reload" }, icon("reload")),
        back
          ? null
          : h("a", { class: "icon", href: ACCOUNTS, "aria-label": "Accounts" }, icon("person")),
      ),
      tabs
        ? h(
            "nav",
            { class: "seg", "aria-label": "Section" },
            tabs.map(([label, href, on]) =>
              h("a", { href, "aria-current": on ? "page" : null }, label),
            ),
          )
        : null,
    );

  const tabBar = (on) =>
    h(
      "nav",
      { class: "tabs", "aria-label": "Main" },
      [
        ["pr", "Pull requests", "#/review"],
        ["repo", "Repositories", "#/repos"],
        ["find", "Search", "#/search"],
      ].map(([key, label, href]) =>
        h("a", { href, "aria-current": key === on ? "page" : null }, icon(key), span(label)),
      ),
    );

  /** A text field with a list under it that follows what is typed. `more` goes under the field. */
  function finder({ label, value, load, more }) {
    const input = h("input", {
      id: "finder",
      type: "search",
      autocapitalize: "none",
      autocorrect: "off",
    });
    // A value that is given comes from the address, which then remembers it.
    const saved = value === undefined ? memory(keyOf(location.hash)) : {};
    input.value = value ?? saved.typed ?? "";
    const list = h("div", { "aria-live": "polite" });
    let turn = 0;
    let timer;
    async function update() {
      const mine = ++turn;
      // The old list under a new word would mislead.
      const slow = setTimeout(() => mine === turn && list.replaceChildren(waiting()), 400);
      let nodes;
      try {
        nodes = await load(input.value.trim());
      } catch (error) {
        if (mine !== turn) return;
        if (error instanceof SignedOut && signIn()) return;
        nodes = [failed(error, update)];
      } finally {
        clearTimeout(slow);
      }
      if (mine !== turn) return;
      list.replaceChildren(...nodes.flat(2).filter(Boolean));
      settle();
      watchBuilds();
    }
    input.addEventListener("input", () => {
      saved.typed = input.value;
      place = 0;
      clearTimeout(timer);
      // Not once the page is gone: the search would then rewrite another page's address.
      timer = setTimeout(() => input.isConnected && update(), 300);
    });
    update();
    const field = h("div", { class: "field" }, h("label", { for: "finder" }, label), input);
    if (more) field.append(more(update));
    return [field, list];
  }

  const VERDICT = {
    UNAPPROVED: [null, "Not reviewed yet"],
    NEEDS_WORK: ["bad", "You: needs work"],
    APPROVED: ["good", "✓ You approved"],
  };
  function myBadge(pr) {
    const [tone, text] = VERDICT[verdictOf(pr, me)] ?? [];
    return text ? span(text, tone) : null;
  }

  function prItem(pr) {
    const ref = refOf(pr);
    const { commentCount = 0, openTaskCount = 0 } = pr.properties ?? {};
    return item({
      title: pr.title,
      href: prHash(ref),
      sub: [`${ref.project}/${ref.repo} #${ref.id}`, h("div", null, pr.fromRef.displayId)],
      meta: [
        span(pr.author.user.displayName),
        age(pr.updatedDate),
        liveBadge(pr),
        myBadge(pr),
        pr.draft ? span("Draft") : null,
        commentCount ? span(`${commentCount} comments`) : null,
        openTaskCount ? span(`${openTaskCount} open tasks`, "bad") : null,
      ],
    });
  }

  /** The verdict to show in the inbox, or null for all. It stays when you come back from a page. */
  let wanted = null;
  /** The inbox as last shown, to go from one pull request to the next without a new request. */
  let queue = { prs: [], verdict: null };
  function verdictChips(prs, update) {
    const choices = [
      ["All", null],
      ["Not reviewed", "UNAPPROVED"],
      ["Needs work", "NEEDS_WORK"],
      ["Approved", "APPROVED"],
    ];
    const buttons = choices.map(([label, verdict]) => {
      const count = prs.filter((pr) => !verdict || verdictOf(pr, me) === verdict).length;
      const onclick = () => {
        wanted = verdict;
        mark();
        update();
      };
      return h("button", { onclick }, span(label), " ", h("b", null, String(count)));
    });
    const mark = () =>
      choices.forEach(([, verdict], i) =>
        buttons[i].setAttribute("aria-pressed", String(verdict === wanted)),
      );
    mark();
    return h("div", { class: "chips", role: "group", "aria-label": "Your review" }, buttons);
  }

  /** Open pull requests with a search field. It filters what is loaded, so it answers at once. */
  function prFinder(list, byVerdict = false, isLatest = () => false) {
    const cards = new Map(list.values.map((pr) => [pr, prItem(pr)]));
    const filtered = byVerdict && me && list.values.length > 0;
    const fits = (pr) => !filtered || !wanted || verdictOf(pr, me) === wanted;
    return finder({
      label: "Search title, repository, branch or person",
      more: filtered ? (update) => verdictChips(list.values, update) : null,
      load: async (typed) => {
        const found = [...cards].filter(([pr]) => fits(pr) && matchesPr(pr, typed));
        if (isLatest()) queue = { prs: found.map(([pr]) => pr), verdict: wanted };
        const none = typed || (filtered && wanted) ? "No match." : "Nothing open here.";
        return [found.length ? found.map(([, card]) => card) : message(none), incomplete(list)];
      },
    });
  }

  const inboxTop = ({ tab }) =>
    top({ title: "Pull requests" }, [
      ["To review", "#/review", tab !== "mine"],
      ["Mine", "#/mine", tab === "mine"],
    ]);

  async function inbox(route) {
    const mine = route.tab === "mine";
    const isLatest = thisRender();
    const list = await getAll(
      `/rest/api/latest/dashboard/pull-requests?state=OPEN&order=NEWEST&role=${mine ? "AUTHOR" : "REVIEWER"}`,
    );
    return [
      inboxTop(route),
      h(
        "main",
        null,
        prFinder(list, !mine, () => !mine && isLatest()),
      ),
      tabBar("pr"),
    ];
  }

  const commentView = (comment) =>
    h(
      "div",
      { class: comment.depth ? "reply" : null },
      h(
        "div",
        { class: "dim" },
        `${comment.author.displayName} · ${ago(comment.createdDate, Date.now())}`,
        comment.severity === "BLOCKER"
          ? ` · Task ${comment.state === "RESOLVED" ? "done" : "open"}`
          : "",
      ),
      rich(comment.text),
    );

  /** Takes the place of this page in the history, so that Back still leads to the list. */
  function goOn(event) {
    event.preventDefault();
    history.replaceState(history.state, "", event.currentTarget.getAttribute("href"));
    track();
    render(false, true);
  }

  /**
   * What you can do with a pull request: the bar at the bottom, and the text on the page that says
   * whether it can be merged and why not. That loads by itself, as it may take long.
   */
  function prActions(route, pr) {
    const api = prApi(route);
    const actions = reviewActions(pr, me);
    const next = nextPr(queue, prHash(route), me);
    const isOpen = pr.state === "OPEN";
    if (!isOpen && !next) return { status: null, bar: tabBar("pr") };
    const decided = !actions.some((action) => action.main);
    const bar = h("div", { class: "tabs acts", role: "group", "aria-label": "Actions" });
    const button = (label, main, onclick) =>
      h("button", { class: main ? "main" : null, onclick }, label);
    const say = (text, tone) => h("p", { class: tone, role: "status" }, text);
    const wait = (text) => h("p", { class: "wait", role: "status" }, text);
    const ask = (...nodes) => bar.replaceChildren(...nodes.flat());
    const onward = next
      ? h(
          "a",
          { class: decided ? "main" : null, href: prHash(refOf(next)), onclick: goOn },
          "Next PR",
        )
      : next === null
        ? span("Next PR")
        : null;
    const box = h("div", { class: "item merge", role: "group", "aria-label": "Merge" });
    // Greyed until the server allows it. It keeps its place, so that nothing moves under your thumb.
    let mergeNode = isOpen ? span("Merge") : null;

    function reset() {
      ask(
        actions.map((action) => button(action.label, action.main, () => choose(action))),
        mergeNode ?? [],
        onward ?? [],
      );
    }
    function offer(check) {
      const blocks = mergeBlocks(check);
      const ready = !blocks.length;
      box.replaceChildren(
        ready ? say("Ready to merge", "good") : say("Cannot be merged yet", "bad"),
        ...blocks.map((why) => say(why)),
      );
      const fresh = ready ? button("Merge", decided, confirmMerge) : span("Merge");
      mergeNode.replaceWith(fresh);
      mergeNode = fresh;
      if (next && decided) onward.className = ready ? "" : "main";
    }

    async function send(status) {
      ask(wait("Sending …"));
      let started = false;
      try {
        // Nothing is sent once you have left the page.
        await review(route, pr, status, () => (started = bar.isConnected));
      } catch (error) {
        const here = bar.isConnected;
        if (!here && !started) return;
        const signedOut = error instanceof SignedOut;
        if (here && signedOut && signIn()) return;
        // Without an answer the review may have arrived all the same.
        const unsure = error.status === 0 || error.status >= 500;
        const why = signedOut ? "you are signed out." : error.message;
        const text = unsure
          ? `${error.message} Reload to see whether your review was saved.`
          : `Not saved: ${why}`;
        if (!here) return report(route, text);
        ask(say(text), button("Reload", true, reload));
        return;
      }
      if (bar.isConnected) render();
    }
    function lookAgain() {
      seen.set(api, pr.fromRef.latestCommit);
      reload();
    }
    async function choose({ status }) {
      if (status !== "APPROVED") return send(status);
      if (seen.get(api) !== pr.fromRef.latestCommit) {
        ask(
          say("New commits arrived since you looked. Look at the changes again."),
          button("Cancel", false, reset),
          button("Look again", true, lookAgain),
        );
        return;
      }
      ask(wait("Checking the build …"));
      // Asked again, because the page may have been open for a while.
      const doubt = buildDoubt(await getBuild(pr, request));
      if (!bar.isConnected) return;
      if (!doubt) return send(status);
      ask(
        say(doubt),
        button("Cancel", false, reset),
        button("Approve anyway", true, () => send(status)),
      );
    }

    function refused(error) {
      if (error instanceof SignedOut && signIn()) return;
      const text = error instanceof SignedOut ? "Signing in did not work." : error.message;
      ask(say(text), button("Reload", true, reload));
    }
    async function confirmMerge() {
      ask(wait("Checking …"));
      try {
        // Asked again, because the page may have been open for a while.
        const [now, check, state, text] = await Promise.all([
          request(api),
          request(`${api}/merge`),
          getBuild(pr, request),
          suggestedMessage(api),
        ]);
        if (!bar.isConnected) return;
        if (now.state !== "OPEN" || now.fromRef.latestCommit !== pr.fromRef.latestCommit) {
          ask(say("This has changed in the meantime."), button("Reload", true, reload));
          return;
        }
        const blocks = mergeBlocks(check);
        if (blocks.length) {
          offer(check);
          ask(
            say("Cannot be merged yet", "bad"),
            blocks.map((why) => say(why)),
            button("OK", true, reset),
          );
          return;
        }
        const doubt = buildDoubt(state);
        ask(
          doubt ? say(doubt, "bad") : [],
          say(`Merge ${now.fromRef.displayId} into ${now.toRef.displayId}?`),
          button("Cancel", false, reset),
          button(doubt ? "Merge anyway" : "Merge now", true, () => sendMerge(now, text)),
        );
      } catch (error) {
        if (bar.isConnected) refused(error);
      }
    }
    async function sendMerge(now, message) {
      ask(wait("Merging …"));
      try {
        await merge(route, now, message);
      } catch (error) {
        const here = bar.isConnected;
        const signedOut = error instanceof SignedOut;
        if (here && signedOut) return refused(error);
        // Without an answer the merge may have happened all the same.
        const unsure = error.status === 0 || error.status === 200 || error.status >= 500;
        const text = unsure
          ? `${error.message} Reload to see whether it was merged.`
          : `Not merged: ${signedOut ? "you are signed out." : error.message}`;
        if (!here) return report(route, text);
        box.replaceChildren(say(unsure ? "Merge not confirmed" : "The merge was refused", "bad"));
        ask(say(text), button("Reload", true, reload));
        return;
      }
      if (bar.isConnected) render();
    }

    reset();
    if (!isOpen) return { status: null, bar };
    box.append(waiting("Checking …"));
    get(`${api}/merge`).then(offer, (error) => {
      if (error instanceof SignedOut && signIn()) return;
      const text = error instanceof SignedOut ? "Signing in did not work." : error.message;
      box.replaceChildren(say(text), h("button", { class: "btn", onclick: reload }, "Reload"));
    });
    return { status: [h("h2", null, "Merge"), box], bar };
  }

  async function pullRequest(route) {
    const api = prApi(route);
    const isLatest = thisRender();
    // The page is still useful without one of the lists, as long as it says so.
    const part = (path) =>
      getAll(path).catch((error) => {
        if (error instanceof SignedOut) throw error;
        return { values: [], complete: true, error };
      });
    const [pr, changes, activities] = await Promise.all([
      get(api),
      part(`${api}/changes`),
      part(`${api}/activities`),
    ]);
    see(api, pr);
    // The list may be older than your review or the merge.
    const here = prHash(route);
    if (isLatest()) queue.prs = queue.prs.map((old) => (prHash(refOf(old)) === here ? pr : old));
    const heading = (name, count, { error }) => [
      h("h2", null, error ? name : `${name} (${count})`),
      error ? failed(error, reload) : null,
    ];
    const threads = threadsOf(activities.values);
    const { status, bar } = prActions(route, pr);
    const STATUS = { APPROVED: ["good", "✓ Approved"], NEEDS_WORK: ["bad", "Needs work"] };
    return [
      top({
        title: pr.title,
        sub: `${route.project}/${route.repo} #${route.id}`,
        back: "#/review",
      }),
      h(
        "main",
        null,
        item(
          {
            title: `${pr.fromRef.displayId} → ${pr.toRef.displayId}`,
            mono: true,
            isRef: true,
            meta: [
              span(pr.author.user.displayName),
              age(pr.updatedDate),
              span(pr.draft ? "Draft" : pr.state.toLowerCase()),
              liveBadge(pr),
            ],
          },
          pr.description ? foldable(rich(pr.description)) : null,
        ),
        status,
        heading("Files", changes.values.length, changes),
        changes.values.map(changeOf).map((change) =>
          item({
            title: change.path,
            href: prHash(route, change.path),
            mono: true,
            meta: [
              span(change.type.toLowerCase()),
              change.from ? span(`from ${change.from}`) : null,
            ],
          }),
        ),
        incomplete(changes),
        h("h2", null, `Reviewers (${pr.reviewers.length})`),
        pr.reviewers.map((reviewer) => {
          const [tone, label] = STATUS[reviewer.status] ?? [null, "Not reviewed yet"];
          return item({ title: reviewer.user.displayName, meta: [span(label, tone)] });
        }),
        heading("Comments", threads.length, activities),
        threads.map((thread) =>
          h(
            "div",
            { class: "item" },
            thread.where
              ? h(
                  "a",
                  { class: "mono dim", href: prHash(route, thread.where) },
                  thread.line ? `${thread.where}:${thread.line}` : thread.where,
                )
              : null,
            thread.comments.map(commentView),
          ),
        ),
        incomplete(activities),
      ),
      bar,
    ];
  }

  const codeLine = (kind, no, text) =>
    h("div", { class: `ln ${kind}` }, h("span", { class: "no" }, String(no)), span(text));
  const codeBox = (rows) => h("div", { class: "code" }, h("div", { class: "lines" }, rows));

  async function fileDiff(route) {
    // Asked before the diff, so that the commit noted is never newer than what is shown.
    await get(prApi(route)).then(
      (pr) => see(prApi(route), pr),
      () => {},
    );
    const changes = (await getAll(`${prApi(route)}/changes`)).values.map(changeOf);
    const index = changes.findIndex((change) => change.path === route.path);
    // Without the old name a rename reads as a new file.
    const from = changes[index]?.from;
    const query = `contextLines=5${from ? `&srcPath=${encodeURIComponent(from)}` : ""}`;
    const data = await get(`${prApi(route)}/diff/${encodePath(route.path)}?${query}`);
    const parts = data.diffs.map((diff) => {
      if (diff.binary) return message("Binary file, no preview.");
      const notes = new Map((diff.lineComments ?? []).map((comment) => [comment.id, comment]));
      const rows = diffRows(diff).map((row) => {
        if (row.kind === "hunk") return h("div", { class: "hunk" }, row.text);
        const sign = { add: "+", del: "-", ctx: " " }[row.kind];
        return [
          codeLine(row.kind, row.newNo ?? row.oldNo, `${sign} ${row.text}`),
          ...row.commentIds
            .filter((id) => notes.has(id))
            .map((id) =>
              h("div", { class: "note" }, flattenComment(notes.get(id)).map(commentView)),
            ),
        ];
      });
      return [
        rows.length ? codeBox(rows.flat()) : message("No line changes."),
        diff.truncated || data.truncated ? message("The server cut this diff short.") : null,
      ];
    });
    const step = (label, change) =>
      change ? h("a", { href: prHash(route, change.path) }, label) : span(label);
    return [
      top({ title: route.path.split("/").pop(), sub: route.path, back: prHash(route) }),
      h("main", null, parts.flat()),
      h(
        "nav",
        { class: "tabs step", "aria-label": "Files" },
        step("Previous", changes[index - 1]),
        span(index < 0 ? "" : `File ${index + 1} of ${changes.length}`),
        step("Next file", index < 0 ? null : changes[index + 1]),
      ),
    ];
  }

  const repoItem = (repo) =>
    item({
      title: repo.name,
      href: repoHash({ project: repo.project.key, repo: repo.slug }),
      sub: repo.project.key,
    });
  const findRepos = (name) =>
    get(`/rest/api/latest/repos?limit=25&name=${encodeURIComponent(name)}`);

  const repoList = (list) => [
    list.values.length ? list.values.map(repoItem) : message("No repository found."),
    list.isLastPage ? null : message("There are more. Type a longer name."),
  ];
  const projectItem = (project) =>
    item({ title: project.name, href: projectHash(project.key), sub: project.key });

  async function repos() {
    const found = finder({
      label: "Find a repository",
      load: async (name) => {
        if (name) return repoList(await findRepos(name));
        // Bitbucket remembers the repositories you opened. The projects follow from them.
        const { values } = await get("/rest/api/latest/profile/recent/repos?limit=25");
        if (!values.length) return [message("Nothing opened yet. Type a name.")];
        return [
          h("h2", null, "Recent projects"),
          projectsOf(values).map(projectItem),
          h("h2", null, "Recent repositories"),
          values.map(repoItem),
        ];
      },
    });
    return [top({ title: "Repositories" }), h("main", null, found), tabBar("repo")];
  }

  async function project({ project: key }) {
    const found = finder({
      label: "Find a repository in this project",
      load: async (name) => {
        const only = `projectkey=${encodeURIComponent(key)}&name=${encodeURIComponent(name)}`;
        return repoList(await get(`/rest/api/latest/repos?limit=100&${only}`));
      },
    });
    return [top({ title: key, back: "#/repos" }), h("main", null, found), tabBar("repo")];
  }

  function branches(route) {
    return finder({
      label: "Find a branch",
      load: async (name) => {
        const filter = name ? `&boostMatches=true&filterText=${encodeURIComponent(name)}` : "";
        const list = await get(
          `${repoApi(route)}/branches?details=true&orderBy=MODIFICATION&limit=50${filter}`,
        );
        return [
          list.values.length
            ? list.values
                .map(branchOf)
                .map((branch) =>
                  h(
                    "div",
                    { class: "item" },
                    h(
                      "a",
                      { class: "title mono ref", href: repoHash(route, "files", "", branch.ref) },
                      branch.name,
                    ),
                    h(
                      "div",
                      { class: "dim meta" },
                      branch.isDefault ? span("Default") : null,
                      age(branch.time),
                      branch.distance ? span(branch.distance) : null,
                      buildBadge(branch.build),
                      branch.pr
                        ? h(
                            "a",
                            { href: prHash({ ...route, ...branch.prRepo, id: branch.pr }) },
                            `#${branch.pr}`,
                          )
                        : null,
                    ),
                  ),
                )
            : message("No branch found."),
          list.isLastPage ? null : message("There are more. Type a name to find them."),
        ];
      },
    });
  }

  async function files(route) {
    const at = route.at ? `&at=${encodeURIComponent(route.at)}` : "";
    const data = await get(`${repoApi(route)}/browse/${encodePath(route.path)}?limit=1000${at}`);
    const place = [route.at?.replace(/^refs\/(heads|tags)\//, "") ?? "Default branch", route.path];
    const rows = [h("h2", { class: "mono" }, place.filter(Boolean).join(" · "))];
    if (route.path) {
      const up = route.path.split("/").slice(0, -1).join("/");
      rows.push(item({ title: "..", href: repoHash(route, "files", up, route.at), mono: true }));
    }
    if (data.binary) return [...rows, message("Binary file, no preview.")];
    if (data.children) {
      rows.push(
        ...foldersFirst(data.children.values).map(({ type, path }) => {
          const name = path.toString;
          const full = route.path ? `${route.path}/${name}` : name;
          return item({
            title: type === "DIRECTORY" ? `${name}/` : name,
            href: type === "SUBMODULE" ? null : repoHash(route, "files", full, route.at),
            mono: true,
          });
        }),
      );
    } else {
      rows.push(codeBox(data.lines.map((line, i) => codeLine("ctx", i + 1, line.text))));
    }
    const last = data.children ?? data;
    return [...rows, last.isLastPage ? null : message("Only the first part is shown.")];
  }

  const repoPrs = async (route) =>
    prFinder(await getAll(`${repoApi(route)}/pull-requests?state=OPEN`));

  const repoTop = (route) =>
    top({ title: route.repo, sub: route.project, back: "#/repos" }, [
      ["Branches", repoHash(route), route.tab === "branches"],
      ["Pull requests", repoHash(route, "prs"), route.tab === "prs"],
      ["Files", repoHash(route, "files"), route.tab === "files"],
    ]);

  async function repo(route) {
    const load = { branches, prs: repoPrs, files }[route.tab];
    return [repoTop(route), h("main", null, await load(route)), tabBar("repo")];
  }

  async function findCode(query) {
    try {
      const body = { query, entities: { code: {} }, limits: { primary: 25 } };
      return (await request("/rest/search/latest/search", "POST", body, false)).code;
    } catch (error) {
      // Without its search server Bitbucket does not know this address.
      if (error.status === 404) return null;
      if (error instanceof SignedOut) throw error;
      return { values: [], isLastPage: true, error };
    }
  }

  async function search(route) {
    const found = finder({
      label: "Search repositories and code",
      value: route.query,
      load: async (query) => {
        // Kept in the address, so that going back from a hit finds the results again.
        const hash = query ? `#/search?q=${encodeURIComponent(query)}` : "#/search";
        history.replaceState(history.state, "", hash);
        current.hash = hash;
        if (shown) shown = keyOf(hash);
        if (query.length < 2) return [message("Type at least two letters.")];
        const [repoList, code] = await Promise.all([findRepos(query), findCode(query)]);
        return [
          h("h2", null, "Repositories"),
          repoList.values.length ? repoList.values.map(repoItem) : message("None."),
          h("h2", null, "Code"),
          code === null ? message("Code search is not available on this server.") : null,
          code?.error ? failed(code.error, reload) : null,
          code?.values.length === 0 && !code.error ? message("None.") : null,
          code?.values.map((hit) => {
            const ref = { project: hit.repository.project.key, repo: hit.repository.slug };
            const line = hit.hitContexts.flat().find((context) => context.text.includes("<em>"));
            return item(
              {
                title: hit.file,
                href: repoHash(ref, "files", hit.file),
                sub: `${ref.project}/${ref.repo}`,
                mono: true,
              },
              line
                ? h(
                    "div",
                    { class: "hit mono" },
                    hitPieces(line.text.trimStart()).map((piece) =>
                      piece.hit ? h("mark", null, piece.text) : piece.text,
                    ),
                  )
                : null,
            );
          }),
          code && !code.isLastPage
            ? message("There are more. Search for something narrower.")
            : null,
        ];
      },
    });
    return [top({ title: "Search" }), h("main", null, found), tabBar("find")];
  }

  /** Header and bar of a page before its content is there, so that you can always leave. */
  function frame(route, content) {
    const { view, project: key, repo: slug, id, path } = route;
    const heads = {
      inbox: () => inboxTop(route),
      pr: () =>
        top({ title: `Pull request ${id}`, sub: `${key}/${slug} #${id}`, back: "#/review" }),
      diff: () => top({ title: path.split("/").pop(), sub: path, back: prHash(route) }),
      repos: () => top({ title: "Repositories" }),
      project: () => top({ title: key, back: "#/repos" }),
      repo: () => repoTop(route),
      search: () => top({ title: "Search" }),
    };
    const section = { inbox: "pr", pr: "pr", diff: "pr", search: "find" }[view] ?? "repo";
    return [heads[view](), h("main", null, content), tabBar(section)];
  }

  const views = { inbox, pr: pullRequest, diff: fileDiff, repos, project, repo, search };
  let latest = 0;
  /** Called at the start of a view, says later whether its page is still the one wanted. */
  function thisRender() {
    const mine = latest;
    return () => mine === latest;
  }

  function paint(nodes) {
    root.replaceChildren(notices, ...nodes);
    watchBuilds();
  }
  const focusHeading = () => root.querySelector("h1")?.focus({ preventScroll: true });

  async function render(quiet = false, moved = false) {
    const mine = ++latest;
    const route = parseRoute(location.hash);
    const old = root.querySelector("main");
    if (old && shown) memory(shown).top = old.scrollTop;
    shown = null;
    place = 0;
    if (!quiet) paint(frame(route, waiting()));
    if (moved) focusHeading();
    let nodes;
    let ok = false;
    try {
      nodes = await views[route.view](route);
      ok = true;
    } catch (error) {
      if (mine !== latest) return;
      if (error instanceof SignedOut && signIn()) return;
      nodes = frame(route, failed(error, reload));
      // A VPN often comes up a little later. The message stays until there is an answer.
      if (error.status === 0) setTimeout(() => mine === latest && render(true), RECONNECT_MS);
    }
    // A slow answer must not paint over the page the user has moved on to.
    if (mine !== latest) return;
    paint(nodes);
    if (moved) focusHeading();
    if (!ok) return;
    shown = keyOf(location.hash);
    place = memory(shown).top ?? 0;
    settle();
  }

  takeOver();
  const back = sessionStorage.getItem("pocket-back");
  sessionStorage.removeItem("pocket-back");
  if (back && !location.hash) history.replaceState(history.state, "", back);
  history.replaceState({ trail: history.state?.trail ?? [] }, "");
  current = { hash: location.hash, trail: history.state.trail };
  render();
}
