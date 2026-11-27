# ============================================================================
# Flyknit 员工管理系统 —— API 生产镜像
# 构建上下文必须是仓库根目录：
#   docker build -f apps/api/Dockerfile -t em-api:latest .
# 说明：pnpm workspace 的 node_modules 含符号链接，运行时整段复制 /app，
#       保证 prisma 引擎与 @em/shared 产物可用；镜像偏大但零配置风险。
# ============================================================================
FROM node:22-bookworm-slim AS build

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable

WORKDIR /app

# 先只拷清单，最大化利用层缓存
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

# 再拷源码并构建（shared → prisma client → api）
COPY packages packages
COPY apps/api apps/api
RUN pnpm build:shared \
 && pnpm --filter @em/api exec prisma generate \
 && pnpm --filter @em/api build

# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime

RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates curl tini \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3200 \
    TZ=Asia/Ho_Chi_Minh

WORKDIR /app
COPY --from=build /app /app

# 上传文件目录（compose 里挂卷持久化）
RUN mkdir -p /data/uploads && chown -R node:node /data

USER node
WORKDIR /app/apps/api

EXPOSE 3200

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3200/meta/health || exit 1

ENTRYPOINT ["/usr/bin/tini", "--"]
# 启动前跑迁移（幂等），再起服务
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main.js"]