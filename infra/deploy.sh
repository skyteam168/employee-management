#!/usr/bin/env bash
# ============================================================================
# Flyknit 员工管理系统 —— 生产部署 / 升级脚本（Linux）
#
#   ./deploy.sh              # 拉取当前分支最新代码 → 发版前备份(强制) → 构建 → 迁移 → 滚动起容器 → 健康检查
#   SKIP_PULL=1 ./deploy.sh  # 不拉代码，用工作区当前代码部署（离线/回滚后用）
#   SKIP_PRE_DEPLOY_BACKUP=1 ./deploy.sh   # 【应急】跳过发版前备份（会打印警告，慎用）
#
# M6-30-3 起：构建前强制调用 infra/backup.sh 并校验产物 sha256，备份失败即中止（不构建、不重启容器），
# 同时把发版前备份路径/基线迁移数写进 infra/.deploy-state，供 infra/rollback-db.sh 一键回到发版前。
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
# 注意：这里只读取上一版状态，不写文件。状态在备份 + 校验都成功后才写（2.2 段），
# 否则「备份失败中止」时会留下 DEPLOYED_SHA=新版本 这种与实际不符的记录，误导回滚判断。

# ---------- 2.1 发版前强制备份（M6-30-3）----------
# 为什么必须在构建前：api 容器一启动就跑 prisma migrate deploy，而迁移只前进不回退；
# 没有发版前快照，带迁移的坏版本回滚后库结构仍然是新的。
MYSQL_CONTAINER_NAME="$(env_get MYSQL_CONTAINER)"; MYSQL_CONTAINER_NAME="${MYSQL_CONTAINER_NAME:-em-mysql}"
BACKUP_DIR="$(env_get EM_BACKUP_DIR)"; BACKUP_DIR="${BACKUP_DIR:-/var/backups/employee_manager}"
BACKUP_KEEP_DAYS="$(env_get BACKUP_KEEP_DAYS)"; BACKUP_KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"

DB_URL_VAL="$(env_get DATABASE_URL)"
[ -n "$DB_URL_VAL" ] || fail "infra/.env.prod 缺少 DATABASE_URL，无法做发版前备份"
if [[ "$DB_URL_VAL" =~ ^mysql://([^:]+):([^@]+)@([^:/]+):([0-9]+)/([^?]+) ]]; then
  DB_USER="${BASH_REMATCH[1]}"; DB_PASS="${BASH_REMATCH[2]}"
  DB_HOST="${BASH_REMATCH[3]}"; DB_PORT="${BASH_REMATCH[4]}"; DB_NAME="${BASH_REMATCH[5]}"
else
  fail "DATABASE_URL 格式无法解析（期望 mysql://user:pass@host:port/db）"
fi

# 口令只经 MYSQL_PWD 传入，不出现在命令行与日志
db_query()  { docker exec -e MYSQL_PWD="$DB_PASS" "$MYSQL_CONTAINER_NAME" \
  mysql -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" -N -B -e "$1"; }
db_scalar() { db_query "$1" | tail -n1 | tr -d '\r'; }

log "探测数据库 ${DB_NAME}@${DB_HOST}:${DB_PORT} 是否有存量数据"
PING="$(db_scalar 'SELECT 1' 2>/dev/null || true)"
[ "$PING" = "1" ] || fail "连不上数据库（容器 ${MYSQL_CONTAINER_NAME} / 账号 ${DB_USER} / 库 ${DB_NAME}）：没有备份不允许发版。先修连接；确需应急用 SKIP_PRE_DEPLOY_BACKUP=1"

DB_HAS_USER_TABLE="$(db_scalar "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_name='sys_user'" 2>/dev/null || echo 0)"
PRE_DEPLOY_BACKUP="-"
PRE_DEPLOY_BACKUP_SHA="-"
PRE_DEPLOY_UPLOADS="-"
PRE_DEPLOY_MIGRATIONS="-"
PRE_DEPLOY_ROWS="-"

if [ "${SKIP_PRE_DEPLOY_BACKUP:-0}" = "1" ]; then
  printf '\n[deploy][WARN] SKIP_PRE_DEPLOY_BACKUP=1：本次跳过发版前备份。\n' >&2
  printf '[deploy][WARN] 若含不可逆迁移，坏版本回滚后库结构仍是新的，只能靠手工备份恢复。\n\n' >&2
  PRE_DEPLOY_BACKUP="SKIPPED"
elif [ "${DB_HAS_USER_TABLE:-0}" = "0" ]; then
  log "库内还没有 sys_user 表 → 视为首次部署，跳过发版前备份（无存量数据）"
  PRE_DEPLOY_BACKUP="FIRST_DEPLOY"
else
  log "发版前备份（强制）：OUT_DIR=${BACKUP_DIR}"
  BEFORE_LIST="$(ls -1 "${BACKUP_DIR}"/*.sql.gz 2>/dev/null | sort || true)"
  OUT_DIR="$BACKUP_DIR" KEEP_DAYS="$BACKUP_KEEP_DAYS" NO_CLEANUP=0 \
    MYSQL_CONTAINER="$MYSQL_CONTAINER_NAME" ENV_FILE="${HERE}/.env.prod" \
    bash "${HERE}/backup.sh" \
    || fail "发版前备份失败：已中止，未构建、未重启容器（修好备份再发版；应急跳过用 SKIP_PRE_DEPLOY_BACKUP=1）"
  AFTER_LIST="$(ls -1 "${BACKUP_DIR}"/*.sql.gz 2>/dev/null | sort || true)"
  PRE_DEPLOY_BACKUP="$(comm -13 <(printf '%s\n' "$BEFORE_LIST" | sed '/^$/d') <(printf '%s\n' "$AFTER_LIST" | sed '/^$/d') | tail -n1)"
  [ -n "$PRE_DEPLOY_BACKUP" ] || fail "备份命令返回成功，但没找到本次新增的 .sql.gz（检查 ${BACKUP_DIR} 写权限）"
  [ -f "${PRE_DEPLOY_BACKUP}.sha256" ] || fail "备份缺少 .sha256 校验文件：${PRE_DEPLOY_BACKUP}.sha256"
  PRE_DEPLOY_BACKUP_SHA="$(awk '{print $1}' "${PRE_DEPLOY_BACKUP}.sha256" | head -n1 | tr -d '\r')"
  ACTUAL_SHA="$(sha256sum "$PRE_DEPLOY_BACKUP" | awk '{print $1}')"
  [ "$PRE_DEPLOY_BACKUP_SHA" = "$ACTUAL_SHA" ] \
    || fail "发版前备份 sha256 校验不一致（记录 ${PRE_DEPLOY_BACKUP_SHA} / 实际 ${ACTUAL_SHA}），已中止"
  UPLOAD_CAND="${PRE_DEPLOY_BACKUP%.sql.gz}-uploads.tar.gz"
  if [ -f "$UPLOAD_CAND" ]; then
    PRE_DEPLOY_UPLOADS="$UPLOAD_CAND"
    if [ -f "${UPLOAD_CAND}.sha256" ]; then
      UP_EXPECT="$(awk '{print $1}' "${UPLOAD_CAND}.sha256" | head -n1 | tr -d '\r')"
      UP_ACTUAL="$(sha256sum "$UPLOAD_CAND" | awk '{print $1}')"
      [ "$UP_EXPECT" = "$UP_ACTUAL" ] || fail "上传文件包 sha256 校验不一致：$UPLOAD_CAND"
    fi
  fi
  PRE_DEPLOY_MIGRATIONS="$(db_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`._prisma_migrations WHERE finished_at IS NOT NULL" 2>/dev/null || true)"
  case "$PRE_DEPLOY_MIGRATIONS" in ''|*[!0-9]*) PRE_DEPLOY_MIGRATIONS="-" ;; esac
  log "发版前备份就绪：$(basename "$PRE_DEPLOY_BACKUP")  sha256=${PRE_DEPLOY_BACKUP_SHA}"
  [ "$PRE_DEPLOY_UPLOADS" = "-" ] || log "上传文件包：$(basename "$PRE_DEPLOY_UPLOADS")"
  # 基线行数：回退后逐表比对用（rollback-db.sh 用来验证恢复结果真的回到了发版前）
  ROWS=""
  for t in sys_user hr_employee exam_attempt; do
    n="$(db_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`.\`${t}\`" 2>/dev/null || true)"
    case "$n" in ''|*[!0-9]*) n="?" ;; esac
    ROWS="${ROWS}${t}=${n},"
  done
  PRE_DEPLOY_ROWS="${ROWS%,}"
  log "发版前基线：已应用迁移 ${PRE_DEPLOY_MIGRATIONS} 条；关键表行数 ${PRE_DEPLOY_ROWS}"
fi

# ---------- 2.2 写 .deploy-state（含发版前备份与基线，供 rollback-db.sh 使用）----------
cat > "$STATE_FILE" <<EOF
DEPLOYED_SHA=${NEW_SHA}
DEPLOYED_AT=$(date -Iseconds)
PREV_SHA=${CURRENT_SHA}
PRE_DEPLOY_BACKUP=${PRE_DEPLOY_BACKUP}
PRE_DEPLOY_BACKUP_SHA=${PRE_DEPLOY_BACKUP_SHA}
PRE_DEPLOY_UPLOADS=${PRE_DEPLOY_UPLOADS}
PRE_DEPLOY_DB=${DB_NAME}
PRE_DEPLOY_MIGRATIONS=${PRE_DEPLOY_MIGRATIONS}
PRE_DEPLOY_ROWS=${PRE_DEPLOY_ROWS}
EOF

# 失败时统一打印回退预案（代码 + 数据库两条路）
rollback_hint() {
  printf '\n[deploy][回退预案] 本次发版前备份：%s\n' "${PRE_DEPLOY_BACKUP:-（未备份）}"
  if [ "${PRE_DEPLOY_BACKUP_SHA:-}" != "-" ] && [ -n "${PRE_DEPLOY_BACKUP_SHA:-}" ]; then
    printf '          sha256：%s\n' "$PRE_DEPLOY_BACKUP_SHA"
  fi
  printf '  1) 只回退代码/镜像：./infra/rollback.sh %s\n' "${CURRENT_SHA:-<上一版本>}"
  printf '  2) 连数据库一起回退：./infra/rollback-db.sh --confirm（读 .deploy-state 里的发版前备份）\n'
  printf '  3) 迁移可逆性判定与各类回退 SQL：docs/M6-30-3发版备份与迁移回退预案.md\n'
}
fail_deploy() { rollback_hint; fail "$*"; }

# ---------- 3. 构建（带版本 tag，便于比对） ----------
log "构建镜像 em-api:${TAG} / em-web:${TAG}"
EM_VERSION="$TAG" $COMPOSE build || fail_deploy "镜像构建失败"

# ---------- 4. 启动（api 容器启动时自动 execute prisma migrate deploy） ----------
log "启动/更新容器"
EM_VERSION="$TAG" $COMPOSE up -d || fail_deploy "容器启动失败"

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
    fail_deploy "em-api 健康检查失败，已保留旧容器供排查（docker ps -a）"
  fi
  sleep 3
  if [ "$i" -eq $((HEALTH_TIMEOUT / 3)) ]; then
    docker logs --tail 80 em-api || true
    fail_deploy "em-api 在 ${HEALTH_TIMEOUT}s 内未 healthy"
  fi
done

log "检查 HTTPS 首页"
code="$(curl -k -s -o /dev/null -w '%{http_code}' "https://127.0.0.1:${HTTPS_PORT}/" || true)"
[ "$code" = "200" ] || fail "HTTPS 首页返回 ${code}（预期 200）"

log "检查 API 健康接口"
curl -k -fsS "https://127.0.0.1:${HTTPS_PORT}/meta/health" >/dev/null || fail "API /meta/health 不通"

# ---------- 5.5 首次部署初始化管理员（M6-30-1，一次性）----------
# 只有带 RUN_SEED=1 才执行：建「权限基线 + 超级管理员角色 + 一个管理员账号」，不导入任何演示数据。
# 账号与口令取 infra/.env.prod 的 INIT_ADMIN_USERNAME / INIT_ADMIN_PASSWORD / INIT_ADMIN_DISPLAY_NAME。
# 幂等：账号已存在时不动口令（确需重置须显式 INIT_ADMIN_FORCE_RESET=1）。
if [ "${RUN_SEED:-0}" = "1" ]; then
  log "初始化管理员（一次性，RUN_SEED=1）"
  $COMPOSE run --rm --no-deps --entrypoint node api scripts/init-admin.mjs \
    || fail "初始化管理员失败（服务已就绪，修好 .env.prod 后可重跑：RUN_SEED=1 ./infra/deploy.sh）"
  log "管理员初始化完成；后续发版不要再带 RUN_SEED=1"
else
  log "跳过管理员初始化（未带 RUN_SEED=1）；首次部署请按手册第 5 章执行"
fi

# ---------- 6. 清理旧镜像 ----------
docker image prune -f --filter "label=com.docker.compose.project=employee-manager" >/dev/null 2>&1 || true

log "部署完成：${NEW_SHA} → 镜像 ${TAG}"
log "回滚命令：./infra/rollback.sh"