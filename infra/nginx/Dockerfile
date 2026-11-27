# ============================================================================
# Flyknit 员工管理系统 —— Web（Nginx 静态托管 + API 反向代理）
# 构建上下文必须是仓库根目录：
#   docker build -f infra/nginx/Dockerfile -t em-web:latest .
# ============================================================================
FROM node:22-bookworm-slim AS build

ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=1

RUN corepack enable

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

COPY packages packages
COPY apps/web apps/web
# 前端生产环境用 VITE_API_BASE_URL=/api/v1（同源反代），无需按环境注入
RUN pnpm build:shared && pnpm --filter @em/web build

# ---------------------------------------------------------------------------
FROM nginx:1.27-alpine

RUN rm -f /etc/nginx/conf.d/default.conf
COPY infra/nginx/nginx.conf /etc/nginx/conf.d/employee-manager.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80 443
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q --no-check-certificate -O /dev/null https://127.0.0.1/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]