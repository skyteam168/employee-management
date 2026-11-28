#!/usr/bin/env bash
# ============================================================================
# Flyknit 员工管理系统 —— 回滚脚本（Linux）
#
#   ./rollback.sh                 # 回滚到上一次成功部署的 commit（重新构建该版本）
#   ./rollback.sh <commit-sha>    # 回滚到指定版本
#
# 重要说明：
#   1) 代码/镜像回滚不会撤销数据库迁移（Prisma migrate deploy 只前进不回退）。
#      本次发版前 deploy.sh 已强制备份，并把备份路径/基线写进 infra/.deploy-state；含迁移的
#      坏版本必须先判可逆性再决定恢复方式：
#        a) 查迁移可逆性：docs/M6-30-3发版备份与迁移回退预案.md（可逆/不可逆分类 + 回退 SQL 模板）
#        b) 连数据库一起回退：./infra/rollback-db.sh --dry-run   →   ./infra/rollback-db.sh --confirm
#      只跑本脚本不恢复库时，若旧代码依赖旧列/旧表，会直接报错（Unknown column 等），此时必须走 b)。
#   2) 回滚完成后本机 git 处于 detached HEAD，请勿在该状态继续开发；
#      下次正常发布时 deploy.sh 会拉取分支最新代码。
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
COMPOSE="docker compose -f ${HERE}/docker-compose.prod.yml --env-file ${HERE}/.env.prod"
STATE_FILE="${HERE}/.deploy-state"

log()  { printf '\n[rollback] %s\n' "$*"; }
fail() { printf '\n[rollback][ERROR] %s\n' "$*" >&2; exit 1; }

[ -f "${HERE}/.env.prod" ] || fail "缺少 infra/.env.prod"

HTTPS_PORT="$(grep -E '^EM_HTTPS_PORT=' "${HERE}/.env.prod" 2>/dev/null | head -n1 | cut -d= -f2 | tr -d '\r' || true)"
HTTPS_PORT="${HTTPS_PORT:-443}"

TARGET="${1:-}"
if [ -z "$TARGET" ]; then
  [ -f "$STATE_FILE" ] || fail "没有 ${STATE_FILE}，请手动指定要回滚到的 commit：./rollback.sh <sha>"
  TARGET="$(grep '^PREV_SHA=' "$STATE_FILE" | cut -d= -f2 || true)"
  [ -n "$TARGET" ] || fail "回滚记录里没有 PREV_SHA，请手动指定 commit"
fi

cd "$ROOT"
git rev-parse --verify "$TARGET" >/dev/null 2>&1 || fail "commit ${TARGET} 不存在"

CURRENT="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
log "当前 ${CURRENT} → 回滚目标 ${TARGET}"

# 当前工作区必须干净，避免丢失未提交改动
if [ -n "$(git status --porcelain)" ]; then
  fail "工作区有未提交改动，请先提交或 stash 后再回滚"
fi

git checkout "$TARGET"
TAG="rollback-$(date +%Y%m%d-%H%M%S)"

# 回滚点改为「回滚前那次部署」，便于再次回滚
cat > "$STATE_FILE" <<EOF
DEPLOYED_SHA=${TARGET}
DEPLOYED_AT=$(date -Iseconds)
PREV_SHA=${CURRENT}
EOF

log "重新构建 ${TARGET}"
EM_VERSION="$TAG" $COMPOSE build || fail "构建失败（已 checkout ${TARGET}，可手工排查）"

log "重启容器"
EM_VERSION="$TAG" $COMPOSE up -d --force-recreate || fail "容器启动失败"

log "等待 em-api healthy"
for i in $(seq 1 60); do
  status="$(docker inspect --format '{{.State.Health.Status}}' em-api 2>/dev/null || echo missing)"
  [ "$status" = "healthy" ] && break
  [ "$status" = "unhealthy" ] && { docker logs --tail 80 em-api || true; fail "回滚后 em-api 不健康"; }
  sleep 3
  [ "$i" -eq 60 ] && fail "回滚后 em-api 在 180s 内未 healthy"
done

curl -k -fsS "https://127.0.0.1:${HTTPS_PORT}/meta/health" >/dev/null || fail "回滚后 API 健康接口不通"

log "回滚完成：现在运行 ${TARGET}（镜像 ${TAG}）"
log "注意：当前处于 detached HEAD；下次发布前执行 git checkout <分支名>"