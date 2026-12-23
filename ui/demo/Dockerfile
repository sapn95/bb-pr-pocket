# The demo server: Node.js and four modules. No build step and no dependency.
FROM docker.io/library/node:26-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f

WORKDIR /app
COPY data.mjs demo.mjs diff.mjs serve.mjs ./

# It always runs behind a proxy that speaks https.
ENV NODE_ENV=production PORT=8080 PUBLIC_HTTPS=1

USER 1000:1000
EXPOSE 8080
ENTRYPOINT ["node", "serve.mjs"]
