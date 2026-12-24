# syntax=docker/dockerfile:1.7
# YAI-Agent Web（只读分享页）镜像：Node 22 独立容器运行 next start
# 构建（上下文必须是仓库根目录）：
#   docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_BASE_URL=https://api.example.com -t yai-web:local .
# 运行：
#   docker run --rm -p 3000:3000 yai-web:local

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
RUN pnpm install --frozen-lockfile --filter @yai/web...

# 2) 构建 Next.js 产物（NEXT_PUBLIC_* 在构建期内联，需在此传入），并生成仅含生产依赖的部署目录
FROM deps AS build
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8787
ENV NEXT_PUBLIC_API_BASE_URL=$NEXT_PUBLIC_API_BASE_URL
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @yai/web build \
 && pnpm --filter @yai/web deploy --prod --legacy /out

# 3) 运行时镜像：非 root、仅生产依赖，无源码与构建工具
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/.next ./.next
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/next.config.ts ./next.config.ts
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-H", "0.0.0.0", "-p", "3000"]
