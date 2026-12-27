// Everything that can be decided without a DOM or a network.

/** The app takes over exactly one page, `<server>/dashboard`. Login pages stay untouched. */
export function contextOf(loc, origin) {
  if (loc.origin !== origin) return null;
  const match = /^(.*)\/dashboard\/?$/.exec(loc.pathname);
  return match ? match[1] : null;
}

export const encodePath = (path) => path.split("/").map(encodeURIComponent).join("/");

/** Where a hash such as `#/repo/KEY/slug/files/src?at=main` leads. Unknown ones lead home. */
export function parseRoute(hash) {
  const [path, query = ""] = hash.replace(/^#\/?/, "").split("?");
  const params = new URLSearchParams(query);
  const home = { view: "inbox", tab: "review" };
  let parts;
  try {
    parts = path.split("/").map(decodeURIComponent);
  } catch {
    return home;
  }
  const [kind, project, repo, third, ...rest] = parts;
  if (kind === "mine") return { view: "inbox", tab: "mine" };
  if (kind === "repos") return { view: "repos" };
  if (kind === "search") return { view: "search", query: params.get("q") ?? "" };
  if (kind === "project" && project) return { view: "project", project };
  if (!project || !repo) return home;
  if (kind === "pr" && /^\d+$/.test(third ?? "")) {
    const pr = { project, repo, id: third };
    return rest.length ? { view: "diff", ...pr, path: rest.join("/") } : { view: "pr", ...pr };
  }
  if (kind === "repo") {
    const tab = ["prs", "files"].includes(third) ? third : "branches";
    return { view: "repo", project, repo, tab, path: rest.join("/"), at: params.get("at") };
  }
  return home;
}

const scopeOf = (route) =>
  ["pr", "diff", "repo"].includes(route.view)
    ? `${route.view === "repo" ? "repo" : "pr"} ${route.project}/${route.repo}/${route.id ?? ""}`
    : JSON.stringify(route);

/**
 * How many history entries the Back link of `hash` should go back, given the addresses behind it,
 * oldest first. A file returns to its pull request, everything else to what was open before it.
 * 0 when there is no such entry.
 */
export function stepsBack(hash, trail) {
  const here = parseRoute(hash);
  for (let i = trail.length - 1; i >= 0; i--) {
    const there = parseRoute(trail[i]);
    const same = scopeOf(there) === scopeOf(here);
    if (here.view === "diff" ? same && there.view === "pr" : !same) return trail.length - i;
  }
  return 0;
}

export function prHash({ project, repo, id }, path) {
  const base = `#/pr/${encodeURIComponent(project)}/${encodeURIComponent(repo)}/${id}`;
  return path ? `${base}/${encodePath(path)}` : base;
}

export function repoHash({ project, repo }, tab = "branches", path = "", at = null) {
  const base = `#/repo/${encodeURIComponent(project)}/${encodeURIComponent(repo)}/${tab}`;
  return `${base}${path ? `/${encodePath(path)}` : ""}${at ? `?at=${encodeURIComponent(at)}` : ""}`;
}

export const projectHash = (key) => `#/project/${encodeURIComponent(key)}`;

/** The projects of these repositories, each once, in the same order. */
export const projectsOf = (repos) => [
  ...new Map(repos.map(({ project }) => [project.key, project])).values(),
];

export const repoApi = ({ project, repo }) =>
  `/rest/api/latest/projects/${encodeURIComponent(project)}/repos/${encodeURIComponent(repo)}`;

export const prApi = (pr) => `${repoApi(pr)}/pull-requests/${pr.id}`;

export const refOf = (pr) => ({
  project: pr.toRef.repository.project.key,
  repo: pr.toRef.repository.slug,
  id: String(pr.id),
});

/** One verdict for a commit. A failure outranks a running build, which outranks a success. */
export function buildState(stats) {
  if (!stats) return "unknown";
  if (stats.failed || stats.cancelled) return "failed";
  if (stats.inProgress) return "running";
  if (stats.unknown) return "unknown";
  return stats.successful ? "passed" : "none";
}

export function ago(then, now) {
  const minutes = Math.max(0, Math.floor((now - then) / 60000));
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / 1440)} d`;
}

const pathText = (path) => (typeof path === "string" ? path : (path?.toString ?? ""));

export function changeOf(change) {
  const path = pathText(change.path);
  const from = change.srcPath ? pathText(change.srcPath) : null;
  return { path, from: from === path ? null : from, type: change.type };
}

/** Turns one file of a Bitbucket diff into the rows the diff view prints. */
export function diffRows(diff) {
  const rows = [];
  for (const hunk of diff.hunks ?? []) {
    rows.push({
      kind: "hunk",
      text: `@@ -${hunk.sourceLine},${hunk.sourceSpan} +${hunk.destinationLine},${hunk.destinationSpan} @@`,
    });
    for (const segment of hunk.segments ?? []) {
      const kind = { ADDED: "add", REMOVED: "del" }[segment.type] ?? "ctx";
      for (const line of segment.lines) {
        rows.push({
          kind,
          oldNo: kind === "add" ? null : line.source,
          newNo: kind === "del" ? null : line.destination,
          text: line.line,
          commentIds: line.commentIds ?? [],
        });
      }
    }
  }
  return rows;
}

/** Flattens a comment and its replies, keeping how deep each one sits. */
export function flattenComment(comment, depth = 0) {
  return [
    { ...comment, depth },
    ...(comment.comments ?? []).flatMap((reply) => flattenComment(reply, depth + 1)),
  ];
}

/** Bitbucket lists one activity per comment AND per reply, so keep thread roots only. */
export function threadsOf(activities) {
  const threads = new Map();
  for (const activity of activities) {
    if (activity.action !== "COMMENTED" || activity.commentAction !== "ADDED") continue;
    threads.set(activity.comment.id, {
      where: activity.commentAnchor?.path ? pathText(activity.commentAnchor.path) : null,
      line: activity.commentAnchor?.line ?? null,
      comments: flattenComment(activity.comment),
    });
  }
  for (const thread of [...threads.values()]) {
    for (const reply of thread.comments.slice(1)) threads.delete(reply.id);
  }
  return [...threads.values()];
}

/** Branch facts come from plugins, any of which a server may lack. */
export function branchOf(branch) {
  const find = (name) =>
    Object.entries(branch.metadata ?? {}).find(([key]) => key.endsWith(`:${name}`))?.[1];
  const distance = find("ahead-behind-metadata-provider");
  const builds = find("build-status-metadata");
  const outgoing = find("outgoing-pull-request-metadata")?.pullRequest;
  // From a fork, the pull request lives in the repository it goes to.
  const target = outgoing?.toRef?.repository;
  return {
    name: branch.displayId,
    ref: branch.id,
    isDefault: Boolean(branch.isDefault),
    time: find("latest-commit-metadata")?.committerTimestamp ?? null,
    distance: distance ? `${distance.ahead} ahead, ${distance.behind} behind` : null,
    build: builds ? buildState(builds) : "none",
    pr: outgoing?.id ?? null,
    ...(target?.project && { prRepo: { project: target.project.key, repo: target.slug } }),
  };
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const unescape = (text) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : all;
    const code = parseInt(hex ?? dec, hex ? 16 : 10);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** The search answers with HTML. Cut it into plain pieces, so that it never has to be markup. */
export function hitPieces(html) {
  return html
    .split(/(<em>.*?<\/em>)/)
    .filter(Boolean)
    .map((piece) => {
      const inner = /^<em>(.*)<\/em>$/.exec(piece);
      return { text: unescape(inner ? inner[1] : piece), hit: Boolean(inner) };
    });
}

export const foldersFirst = (entries) =>
  [...entries].sort((a, b) => (b.type === "DIRECTORY") - (a.type === "DIRECTORY"));

/** The name in the `X-AUSERNAME` header, which may come URL-encoded. */
export function userName(header) {
  try {
    return header && decodeURIComponent(header);
  } catch {
    return header;
  }
}

/** Bitbucket takes a user name in any case, and may answer with another one than its lists hold. */
export const isUser = (user, me) => !!me && user.name?.toLowerCase() === me.toLowerCase();

/** What this person has said about a pull request, or null for someone who has no part in it. */
export function verdictOf(pr, me) {
  const everyone = [...pr.reviewers, ...(pr.participants ?? [])];
  return everyone.find((person) => isUser(person.user, me))?.status ?? null;
}

/**
 * The pull request after `hash` in the list you came from: the next one with the verdict that list
 * was filtered by, or without a filter the next one you have not reviewed. Null when none is left,
 * undefined when `hash` is not in the list.
 */
export function nextPr({ prs, verdict }, hash, me) {
  const index = prs.findIndex((pr) => prHash(refOf(pr)) === hash);
  if (index < 0) return undefined;
  const fits = (pr) => {
    const mine = verdictOf(pr, me);
    return verdict ? mine === verdict : mine !== "APPROVED" && mine !== "NEEDS_WORK";
  };
  return prs.slice(index + 1).find((pr) => pr.state === "OPEN" && fits(pr)) ?? null;
}

/** The review buttons that make sense for this person right now, the main one last. */
export function reviewActions(pr, me) {
  if (pr.state !== "OPEN" || !me || isUser(pr.author.user, me)) return [];
  const verdict = verdictOf(pr, me);
  const approve = { label: "Approve", status: "APPROVED", main: true };
  if (verdict === "APPROVED") return [{ label: "Unapprove", status: "UNAPPROVED" }];
  if (verdict === "NEEDS_WORK") {
    return [{ label: "Remove needs work", status: "UNAPPROVED" }, approve];
  }
  const asked = pr.reviewers.some((person) => isUser(person.user, me));
  return asked ? [{ label: "Needs work", status: "NEEDS_WORK" }, approve] : [approve];
}

/** Why the server would not merge this now. Empty when it would. */
export function mergeBlocks({ canMerge, conflicted, vetoes }) {
  if (canMerge) return [];
  const reasons = (vetoes ?? []).map((veto) => veto.summaryMessage || veto.detailedMessage);
  if (conflicted) reasons.unshift("There are conflicts with the target branch.");
  const known = reasons.filter(Boolean);
  return known.length ? known : ["The server does not allow it yet."];
}

/** Everything the server says about a refusal. A veto carries its reasons apart from the message. */
export function refusal(data) {
  const error = data?.errors?.[0];
  const reasons = (error?.vetoes ?? []).flatMap((veto) => [
    veto.summaryMessage,
    veto.detailedMessage,
  ]);
  const sentences = [...new Set(reasons.filter(Boolean))].map((why) =>
    /[.!?]$/.test(why) ? why : `${why}.`,
  );
  return sentences.join(" ") || error?.message;
}

/** The message for a merge, from what the server suggests, or null when it suggests none. */
export function mergeMessage(suggestion) {
  if (!suggestion?.title) return null;
  return [suggestion.title, suggestion.body].filter(Boolean).join("\n\n");
}

/** What to say before approving or merging, or null when the build is fine or there is none. */
export const buildDoubt = (state) =>
  ({
    failed: "The build failed.",
    running: "The build is still running.",
    unknown: "The build state is unknown.",
  })[state] ?? null;

/** Whether a pull request holds every word typed, in any order and place. */
export function matchesPr(pr, typed) {
  const { project, repo, id } = refOf(pr);
  const text = [
    pr.title,
    `${project}/${repo} #${id}`,
    pr.fromRef.displayId,
    pr.toRef.displayId,
    pr.author.user.displayName,
    pr.author.user.name,
  ]
    .join(" ")
    .toLowerCase();
  return typed
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** What an unusable answer means for the person reading it. Bitbucket's own words win when it has some. */
export function explain(status, detail) {
  if (status >= 500) return `The server has a problem (${status}). Try again in a moment.`;
  if (status === 429) return "The server asks for a break. Try again in a moment.";
  if (detail) return detail;
  if (status === 403) return "You do not have access to this.";
  if (status === 404) return "This does not exist, or you may not see it.";
  if (status === 409) return "This has changed in the meantime.";
  return `The server refused this (${status}).`;
}

const MAX_WAIT_MS = 5000;

/** How long to wait before asking again, or null to give up. */
export function retryDelay(attempt, status, retryAfter) {
  if (attempt >= 2 || ![0, 429, 502, 503, 504].includes(status)) return null;
  const asked = Number(retryAfter ?? 0) * 1000;
  // The header may also hold a date. That is never about a few seconds.
  if (Number.isNaN(asked) || asked > MAX_WAIT_MS) return null;
  return asked > 0 ? asked : 500 * 3 ** attempt;
}
