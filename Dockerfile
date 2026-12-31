FROM node:22-alpine AS builder
WORKDIR /app

RUN corepack enable && corepack prepare pnpm@11.1.3 --activate

COPY package.json tsconfig.json astro.config.mjs ./
RUN pnpm install --no-frozen-lockfile

COPY src ./src
COPY scripts ./scripts
COPY public ./public

ARG BUILD_VISIBILITY=team
ENV BUILD_VISIBILITY=${BUILD_VISIBILITY}
RUN pnpm build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4321

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/src/data/rbac ./src/data/rbac
COPY --from=builder /app/src/data/projects ./src/data/projects
COPY --from=builder /app/src/data/taxonomy.json ./src/data/taxonomy.json
COPY --from=builder /app/src/data/resources.json ./src/data/resources.json
COPY --from=builder /app/src/data/tasks.json ./src/data/tasks.json
COPY --from=builder /app/src/data/pages ./src/data/pages
COPY --from=builder /app/src/data/generated/ide-bundle.json ./src/data/generated/ide-bundle.json
COPY server ./server
COPY papers ./papers
COPY scripts/bootstrap-rbac.mjs ./scripts/bootstrap-rbac.mjs
COPY package.json ./package.json

RUN mkdir -p /app/data/auth-runtime /app/papers && chown -R node:node /app
USER node

EXPOSE 4321
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4321/api/health || exit 1

CMD ["node", "server/index.mjs"]
