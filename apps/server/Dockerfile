# syntax=docker/dockerfile:1.7
# YAI-Agent 服务端镜像：Node 22 单容器运行 apps/server/dist/index.js
# 构建（上下文必须是仓库根目录）：
#   docker build -f apps/server/Dockerfile -t yai-server:local .
# 迁移（镜像内置 migrations/ 与编译后的 dist/migrate-cli.js，无需 tsx / pnpm）：
#   docker run --rm -e DATABASE_URL=postgres://yai:yai@host:5432/yai yai-server:local node dist/migrate-cli.js
# 运行：
#   docker run --rm -p 8787:8787 \
#     -e DATABASE_URL=postgres://yai:yai@host:5432/yai \
#     -e AUTH_CODE_SECRET=replace-with-strong-random-secret \
#     -e CORS_ORIGINS=https://your-web-origin yai-server:local

FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# 1) 安装依赖（workspace 使用 hoisted 布局，需带齐各 package.json 以满足 lockfile）
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/mobile/package.json apps/mobile/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile --filter @yai/server...

# 2) 构建服务端产物（tsup 已将 @yai/shared 打入 dist），并生成仅含生产依赖的部署目录
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/server apps/server
RUN pnpm --filter @yai/server build \
 && pnpm --filter @yai/server deploy --prod --legacy /out

# 3) 运行时镜像：非 root、仅生产依赖，无源码与构建工具
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    MIGRATIONS_DIR=/app/migrations
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --chown=node:node apps/server/migrations ./migrations
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/healthz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "dist/index.js"]
