# Tessera 单镜像：Express 服务同时提供 REST、/mcp、提醒调度和前端页面。
# 构建上下文为仓库根目录：docker build -f deploy/Dockerfile .

ARG NODE_IMAGE=node:26-bookworm-slim

# ---------- 构建前端 ----------
FROM ${NODE_IMAGE} AS web
RUN npm install -g pnpm@12.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/core/package.json packages/core/
RUN pnpm install --frozen-lockfile --filter "@tessera/web..." --filter tessera
COPY tsconfig.json vite.config.ts ./
COPY apps/web apps/web
RUN pnpm --filter @tessera/web build

# ---------- 服务端运行依赖 ----------
FROM ${NODE_IMAGE} AS deps
# better-sqlite3 没有匹配的预编译包时需要本地编译
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
RUN npm install -g pnpm@12.15.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/core/package.json packages/core/
RUN pnpm install --frozen-lockfile --prod --filter "@tessera/server..." \
  && node -e "require('/app/packages/core/node_modules/better-sqlite3')"

# ---------- 运行镜像 ----------
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    TESSERA_DATA_DIR=/data \
    TESSERA_WEB_DIST=/app/apps/web/dist
WORKDIR /app
COPY --from=deps /app ./
COPY packages/core/src packages/core/src
COPY packages/core/drizzle packages/core/drizzle
COPY apps/server/src apps/server/src
COPY --from=web /app/apps/web/dist apps/web/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/server/src/index.ts"]
