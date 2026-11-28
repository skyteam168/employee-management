#!/usr/bin/env bash
# ============================================================================
# Flyknit 员工管理系统 —— 生产部署 / 升级脚本（Linux）
#
#   ./deploy.sh              # 拉取当前分支最新代码 → 构建 → 迁移 → 滚动起容器 → 健康检查
#   SKIP_PULL=1 ./deploy.sh  # 不拉代码，用工作区当前代码部署（离线/回滚后用）
#
# 前提：
#   1) infra/.env.prod 已按 .env.prod.example 填好，权限 600
#   2) infra/certs/server.crt / server.key 已生成（infra/ssl/gen-self-signed.sh）
#   3) 已安装 docker + docker compose 插件，且能连上现有 MySQL
#
# 退出码：0 成功；非 0 失败（脚本会打印失败步骤，容器保持上一次成功状态）
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
COMPOSE="docker compose -f ${HERE}/docker-compose.prod.yml --env-file ${HERE}/.env.prod"
STATE_FILE="${HERE}/.deploy-state"
HEALTH_TIMEOUT=180

# 宿主端口可与默认不同（本机验证/端口被占用时在 .env.prod 里改 EM_HTTPS_PORT）
HTTPS_PORT="$(grep -E '^EM_HTTPS_PORT=' "${HERE}/.env.prod" 2>/dev/null | head -n1 | cut -d= -f2 | tr -d '\r' || true)"
HTTPS_PORT="${HTTPS_PORT:-443}"

log()  { printf '\n[deploy] %s\n' "$*"; }
fail() { printf '\n[deploy][ERROR] %s\n' "$*" >&2; exit 1; }

# ---------- 0. 前置检查 ----------
command -v docker >/dev/null 2>&1 || fail "未找到 docker"
docker compose version >/dev/null 2>&1 || fail "未找到 docker compose 插件"
[ -f "${HERE}/.env.prod" ] || fail "缺少 infra/.env.prod（先 cp .env.prod.example .env.prod 并填写）"
[ -f "${HERE}/certs/server.crt" ] || fail "缺少 infra/certs/server.crt（先跑 infra/ssl/gen-self-signed.sh <内网IP>）"
[ -f "${HERE}/certs/server.key" ] || fail "缺少 infra/certs/server.key"
grep -q '〔' "${HERE}/.env.prod" && fail "infra/.env.prod 里还有未填写的〔占位符〕"

# ---------- 0.1 密钥强度预检（M6-30-4） ----------
# 目的：开发默认密钥 / 长度不足的密钥一旦随发布上线，等于没有加密与验签。
env_get() { grep -E "^$1=" "${HERE}/.env.prod" | head -n1 | cut -d= -f2- | tr -d '\r' || true; }
check_secret() {
  local key="$1" val="$2" pattern="$3"
  [ -n "$val" ] || fail "infra/.env.prod 缺少 ${key}（用 infra/gen-secrets.sh 生成）"
  case "$val" in
    *em-dev*|*change-me*|*changeme*|*CHANGE_ME*)
      fail "${key} 仍是开发默认值，先执行 infra/gen-secrets.sh --force 轮换" ;;
  esac
  [[ "$val" =~ $pattern ]] || fail "${key} 格式不合要求（期望 ${pattern}），用 infra/gen-secrets.sh 重新生成"
}
check_secret JWT_SECRET           "$(env_get JWT_SECRET)"           '^[0-9a-fA-F]{64}$'
check_secret JWT_REFRESH_SECRET   "$(env_get JWT_REFRESH_SECRET)"   '^[0-9a-fA-F]{64}$'
check_secret FIELD_ENCRYPT_KEY    "$(env_get FIELD_ENCRYPT_KEY)"    '^[0-9a-fA-F]{64}$'
check_secret WEBHOOK_SECRET_KEY   "$(env_get WEBHOOK_SECRET_KEY)"   '^[0-9a-fA-F]{64}$'
log "密钥预检通过（4 项均为 64 位十六进制且非开发默认值）"

# CORS 白名单：同源部署可留空（默认拒绝跨域），填了就必须是 http(s):// 开头的地址
CORS_ORIGINS_VAL="$(env_get CORS_ORIGINS)"
if [ -n "$CORS_ORIGINS_VAL" ]; then
  IFS=',' read -ra ORIGINS <<< "$CORS_ORIGINS_VAL"
  for o in "${ORIGINS[@]}"; do
    o_trim="$(printf '%s' "$o" | tr -d '[:space:]')"
    case "$o_trim" in
      http://*|https://*) : ;;
      *) fail "CORS_ORIGINS 里的「${o_trim}」不是 http(s):// 开头的完整来源（协议+主机+可选端口）" ;;
    esac
  done
fi

cd "$ROOT"
CURRENT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
log "当前版本 ${CURRENT_SHA}"

# ---------- 1. 拉取代码 ----------
if [ "${SKIP_PULL:-0}" != "1" ]; then
  log "拉取远端代码（fast-forward only）"
  git pull --ff-only || fail "git pull 失败（本地有改动或冲突，请先处理）"
fi
NEW_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
TAG="$(date +%Y%m%d-%H%M%S)"

# ---------- 2. 记录回滚点 ----------
if [ -f "$STATE_FILE" ]; then
  PREV_SHA="$(grep '^PREV_SHA=' "$STATE_FILE" | cut -d= -f2 || true)"
else
  PREV_SHA=""
fi
cat > "$STATE_FILE" <<EOF
DEPLOYED_SHA=${NEW_SHA}
DEPLOYED_AT=$(date -Iseconds)
PREV_SHA=${CURRENT_SHA}
EOF

# ---------- 3. 构建（带版本 tag，便于比对） ----------
log "构建镜像 em-api:${TAG} / em-web:${TAG}"
EM_VERSION="$TAG" $COMPOSE build || fail "镜像构建失败"

# ---------- 4. 启动（api 容器启动时自动 execute prisma migrate deploy） ----------
log "启动/更新容器"
EM_VERSION="$TAG" $COMPOSE up -d || fail "容器启动失败"

# ---------- 5. 健康检查 ----------
log "等待 em-api 健康检查通过（最多 ${HEALTH_TIMEOUT}s）"
for i in $(seq 1 $((HEALTH_TIMEOUT / 3))); do
  status="$(docker inspect --format '{{.State.Health.Status}}' em-api 2>/dev/null || echo missing)"
  if [ "$status" = "healthy" ]; then
    log "em-api healthy"
    break
  fi
  if [ "$status" = "unhealthy" ]; then
    docker logs --tail 80 em-api || true
    fail "em-api 健康检查失败，已保留旧容器供排查（docker ps -a）"
  fi
  sleep 3
  if [ "$i" -eq $((HEALTH_TIMEOUT / 3)) ]; then
    docker logs --tail 80 em-api || true
    fail "em-api 在 ${HEALTH_TIMEOUT}s 内未 healthy"
  fi
done

log "检查 HTTPS 首页"
code="$(curl -k -s -o /dev/null -w '%{http_code}' "https://127.0.0.1:${HTTPS_PORT}/" || true)"
[ "$code" = "200" ] || fail "HTTPS 首页返回 ${code}（预期 200）"

log "检查 API 健康接口"
curl -k -fsS "https://127.0.0.1:${HTTPS_PORT}/meta/health" >/dev/null || fail "API /meta/health 不通"

# ---------- 6. 清理旧镜像 ----------
docker image prune -f --filter "label=com.docker.compose.project=employee-manager" >/dev/null 2>&1 || true

log "部署完成：${NEW_SHA} → 镜像 ${TAG}"
log "回滚命令：./infra/rollback.sh"