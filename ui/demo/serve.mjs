// Runs the demo on a port: `npm run demo`, or with PUBLIC_HTTPS=1 behind a proxy that speaks https.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { handle } from "./demo.mjs";

const MAX_BODY = 4096;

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

export function demoServer(options) {
  const server = createServer(async (request, response) => {
    try {
      const { method, url, headers } = request;
      const hasBody = !["GET", "HEAD"].includes(method);
      const answer = await handle(
        new Request(new URL(url.replace(/^\/+/, "/"), "http://demo.invalid"), {
          method,
          headers: { Cookie: headers.cookie ?? "" },
          ...(hasBody && { body: await bodyOf(request) }),
        }),
        options,
      );
      response.writeHead(answer.status, Object.fromEntries(answer.headers));
      response.end(method === "HEAD" ? undefined : Buffer.from(await answer.arrayBuffer()));
    } catch (error) {
      console.error(error);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 8080);
  const secure = process.env.PUBLIC_HTTPS === "1";
  const server = demoServer({ secure }).listen(port, () => console.log(`http://localhost:${port}`));
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      server.closeIdleConnections();
    });
  }
}
