// A stand-in Bitbucket for the emulator: enough answers to open the app and scroll.
// Give it a key, a certificate and, if 8443 is taken, a port.
import { readFileSync } from "node:fs";
import { createServer } from "node:https";

const [key, cert] = process.argv.slice(2, 4).map((path) => readFileSync(path));
const repository = { slug: "demo", name: "Demo", project: { key: "EX", name: "Example" } };
const pr = (id) => ({
  id,
  title: `Pull request number ${id} with a title that needs a second line`,
  state: "OPEN",
  updatedDate: Date.now(),
  author: { user: { name: "ann", displayName: "Example Author" } },
  reviewers: [{ user: { name: "me", slug: "me", displayName: "Example Me" }, status: "UNAPPROVED" }],
  fromRef: { displayId: `feature/${id}`, latestCommit: "abc" },
  toRef: { displayId: "main", repository },
});
const page = `<!doctype html><title>Original</title><h1>Original page</h1>
  <script src="/original.js"></script>${"<p>Original text</p>".repeat(300)}`;

createServer({ key, cert }, (request, response) => {
  const { pathname } = new URL(request.url, "https://x");
  console.log(request.method, request.url);
  const signedIn = request.headers.cookie?.includes("session=1");
  if (pathname === "/login") {
    response.writeHead(302, { "Set-Cookie": "session=1; Secure; HttpOnly; Max-Age=3600", Location: "/dashboard" });
    return response.end();
  }
  if (pathname.startsWith("/rest/") && !signedIn) {
    // Late, so that run.sh can make Android rebuild the app while the first page still waits.
    return setTimeout(() => {
      response.writeHead(401, { "Content-Type": "application/json" });
      response.end("{}");
    }, 8000);
  }
  if (!pathname.startsWith("/rest/")) {
    response.writeHead(200, { "Content-Type": "text/html" });
    return response.end(pathname.endsWith(".js") ? "" : page);
  }
  const list = pathname.endsWith("/dashboard/pull-requests")
    ? Array.from({ length: 30 }, (_, i) => pr(i + 1))
    : pathname.endsWith("/recent/repos")
      ? Array.from({ length: 25 }, (_, i) => ({ ...repository, slug: `r${i}`, name: `Repo ${i}` }))
      : [];
  const body = pathname.includes("/stats/")
    ? { successful: 1 }
    : /pull-requests\/\d+$/.test(pathname)
      ? pr(1)
      : { values: list, isLastPage: true };
  response.writeHead(200, { "Content-Type": "application/json", "X-AUSERNAME": "me" });
  response.end(JSON.stringify(body));
}).listen(Number(process.argv[4] ?? 8443));
