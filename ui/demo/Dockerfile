# The demo server: Node.js and four modules. No build step and no dependency.
FROM docker.io/library/node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214

WORKDIR /app
COPY data.mjs demo.mjs diff.mjs serve.mjs ./

# It always runs behind a proxy that speaks https.
ENV NODE_ENV=production PORT=8080 PUBLIC_HTTPS=1

USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["node", "serve.mjs"]
