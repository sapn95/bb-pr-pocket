// Runs the demo on a port: `npm run demo`, or with PUBLIC_HTTPS=1 behind a proxy that speaks https.
// DEMO_PASSWORD is the password of the demo user. There is no default, so none can leak from here.
// LISTEN_HOST is the address to listen on, for a proxy that runs somewhere else. Not HOST, because
// some shells set that already, to the name of the computer.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { handle } from "./demo.mjs";

const MAX_BODY = 4096;
const MIN_PASSWORD = 12;
const MAX_CONNECTIONS = 200;
const MAX_WRONG = 10;
const WRONG_MS = 15 * 60000;
const HSTS = { "Strict-Transport-Security": "max-age=31536000" };

async function bodyOf(request) {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    // One byte too many is enough for the demo to refuse it.
    if (size > MAX_BODY) return Buffer.alloc(MAX_BODY + 1, " ");
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** The interface, bundled by `npm run build`. The apps fill in the server, here it is this one. */
export const scriptFrom = (bundle) => bundle.replace('"__POCKET_ORIGIN__"', "location.origin");

/** Counts wrong passwords per address. Ten are plenty for a person and too few for guessing. */
export function guard() {
  const wrong = new Map();
  return {
    isBlocked(address, now = Date.now()) {
      const entry = wrong.get(address);
      if (entry && now - entry.since > WRONG_MS) wrong.delete(address);
      return (wrong.get(address)?.count ?? 0) >= MAX_WRONG;
    },
    fail(address, now = Date.now()) {
      // The oldest goes first, so that a flood of addresses cannot fill the memory.
      if (wrong.size >= 10000) wrong.delete(wrong.keys().next().value);
      const entry = wrong.get(address) ?? { count: 0, since: now };
      wrong.set(address, { ...entry, count: entry.count + 1 });
    },
  };
}

/**
 * Where the demo listens. It speaks plain http, so the password and the session would cross the
 * network as they are: only this computer may reach it, unless LISTEN_HOST names another address.
 */
export const placeFrom = (env) => ({
  port: Number(env.PORT ?? 8080),
  host: env.LISTEN_HOST || "127.0.0.1",
});

/** The host in the link to open. "Every address" is none itself, but it includes this computer. */
export const nameOf = (host) => {
  if (["127.0.0.1", "0.0.0.0", "::"].includes(host)) return "localhost";
  return host.includes(":") ? `[${host}]` : host;
};

export function demoServer(options) {
  const guesses = guard();
  const server = createServer(async (request, response) => {
    try {
      const { method, url, headers } = request;
      const target = URL.parse(url.replace(/^\/+/, "/"), "http://demo.invalid");
      if (method === "TRACE" || !target) {
        response.writeHead(400);
        return response.end();
      }
      const address = headers[options.addressHeader] ?? request.socket.remoteAddress;
      const isGuess = method === "POST" && target.pathname === "/login";
      if (isGuess && guesses.isBlocked(address)) {
        response.writeHead(429, { "Content-Type": "text/plain", "Retry-After": "900" });
        return response.end("Too many wrong passwords. Try again in 15 minutes.");
      }
      const hasBody = !["GET", "HEAD"].includes(method);
      const answer = await handle(
        new Request(target, {
          method,
          headers: { Cookie: headers.cookie ?? "" },
          ...(hasBody && { body: await bodyOf(request) }),
        }),
        options,
      );
      if (isGuess && answer.status === 401) guesses.fail(address);
      response.writeHead(answer.status, {
        ...Object.fromEntries(answer.headers),
        ...(options.secure && HSTS),
      });
      response.end(method === "HEAD" ? undefined : Buffer.from(await answer.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
  server.maxConnections = MAX_CONNECTIONS;
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  return server;
}

/** Starts the demo where `env` says, and prints the address to open. */
export function start(env, options) {
  const place = placeFrom(env);
  const server = demoServer(options).listen(place, () =>
    console.log(`http://${nameOf(place.host)}:${server.address().port}`),
  );
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const secure = process.env.PUBLIC_HTTPS === "1";
  const password = process.env.DEMO_PASSWORD ?? "";
  if (password.length < MIN_PASSWORD) {
    console.error(`Set DEMO_PASSWORD to at least ${MIN_PASSWORD} characters.`);
    process.exit(1);
  }
  // Only for a proxy that always sets this header itself. Otherwise visitors could write it.
  const addressHeader = process.env.ADDRESS_HEADER?.toLowerCase();
  const script = scriptFrom(readFileSync(new URL("../dist/pocket.js", import.meta.url), "utf8"));
  const server = start(process.env, { password, secure, script, addressHeader });
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
    });
  }
}
