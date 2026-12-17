ARG NODE_VERSION=26.13.1
FROM node:${NODE_VERSION}-bookworm-slim
ARG NODE_VERSION
RUN node --version | grep -Fqx "v${NODE_VERSION}"

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN npm install --global pnpm@12.18.0

WORKDIR /app

COPY --chown=node:node .node-version pnpm-lock.yaml pnpm-workspace.yaml package.json turbo.json tsconfig.base.json ./
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node skills ./skills
COPY --chown=node:node packages ./packages
COPY --chown=node:node apps ./apps
COPY --chown=node:node examples ./examples
COPY --chown=node:node tooling ./tooling
COPY --chown=node:node tests ./tests
COPY --chown=node:node vendor ./vendor

RUN mkdir -p /app/output /pnpm && chown -R node:node /app /pnpm

USER node

RUN pnpm install --frozen-lockfile

# The Docker context has no Git checkout for a linked-source receipt.
RUN SUPERIMG_SOURCE_TREE_RECEIPT=omit pnpm build:render

ENV NODE_ENV=production

ENTRYPOINT ["node", "packages/superimg-cli/dist/cli.js"]
CMD ["--help"]
