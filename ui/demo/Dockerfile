# The demo server: Node.js, four modules and the interface of the app. The context is ui/.
FROM --platform=$BUILDPLATFORM docker.io/library/node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS interface

WORKDIR /ui
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY build.mjs ./
COPY src ./src
RUN npm run build

FROM docker.io/library/node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214

WORKDIR /app
COPY --from=interface /ui/dist/pocket.js ./dist/pocket.js
COPY demo/data.mjs demo/demo.mjs demo/diff.mjs demo/serve.mjs ./demo/

# It always runs behind a proxy that speaks https. The proxy is another container, so the demo
# listens on every IPv4 address of its own. DEMO_PASSWORD comes from whoever runs it.
ENV NODE_ENV=production PORT=8080 PUBLIC_HTTPS=1 LISTEN_HOST=0.0.0.0

USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["node", "demo/serve.mjs"]
