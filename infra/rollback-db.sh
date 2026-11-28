#!/usr/bin/env bash
# =============================================================================
# M6-30-3 按「发版前备份」恢复正式库（迁移回退的兜底路径：以备份恢复替代迁移回滚）
#
# 背景：Prisma migrate deploy 只前进不回退。带破坏性迁移的版本出问题后，
#       只回滚代码/镜像（infra/rollback.sh）库结构仍是新的 → 必须把库恢复到发版前。
#
# 用法：
#   ./infra/rollback-db.sh --dry-run                       # 只校验备份与权限，不动数据
#   ./infra/rollback-db.sh --confirm                       # 用 infra/.deploy-state 记录的发版前备份恢复
#   ./infra/rollback-db.sh --backup /var/backups/employee_manager/xx.sql.gz --confirm
#   ./infra/rollback-db.sh --confirm --uploads             # 同时把上传文件恢复成备份中的状态
#
# 保护措施（为什么这么做）：
#   1) 必须显式 --confirm：恢复会清空并重建正式库的表，不能靠手滑触发；
#   2) 先校验 sha256 + gzip -t + 尾部 Dump completed，坏包不进库；
#   3) 动库前自动再做一次「回退前备份」（NO_PRE_ROLLBACK_BACKUP=1 可跳过）——
#      导入失败时正式库是空的，这份备份是唯一退路；
#   4) 先 stop em-api 再动库（避免恢复过程中有写入），恢复后自动起回来并做健康检查；
#   5) 恢复后对比迁移数与关键表行数（基线来自 .deploy-state 的 PRE_DEPLOY_*）。
#
# 账号：默认用 root（MYSQL_ROOT_PWD / .env 的 DB_ROOT_PWD / MYSQL_ROOT_PASSWORD）；
#       没配 root 时用 DATABASE_URL 的应用账号（需要该库的 ALL PRIVILEGES）。
#
# 退出码：0 = 恢复完成且基线一致；2 = 已恢复但基线不一致（需人工看）；1 = 中止（未动数据）
# =============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
COMPOSE="docker compose -f ${HERE}/docker-compose.prod.yml --env-file ${HERE}/.env.prod"
STATE_FILE="${HERE}/.deploy-state"
ENV_FILE="${HERE}/.env.prod"
HEALTH_TIMEOUT="${HEALTH_TIMEOUT:-120}"

BACKUP=""
CONFIRM=0
DRY_RUN=0
WITH_UPLOADS=0

while [ $# -gt 0 ]; do
  case "$1" in
    --backup) [ $# -ge 2 ] || { printf '[FAIL] --backup 需要一个 .sql.gz 路径\n' >&2; exit 1; }
              BACKUP="$2"; shift 2 ;;
    --backup=*) BACKUP="${1#*=}"; shift ;;
    --confirm) CONFIRM=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --uploads) WITH_UPLOADS=1; shift ;;
    -h|--help) sed -n '2,32p' "$0"; exit 0 ;;
    *) printf '[FAIL] 未知参数：%s\n' "$1" >&2; exit 1 ;;
  esac
done

log()  { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
warn() { printf '[%s][WARN] %s\n' "$(date '+%F %T')" "$*" >&2; }
die()  { printf '[%s][FAIL] %s\n' "$(date '+%F %T')" "$*" >&2; exit 1; }

# --- 0. 前置检查 ---
[ -f "$ENV_FILE" ] || die "缺少 infra/.env.prod"
command -v docker >/dev/null 2>&1 || die "未找到 docker 命令"

env_get() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '\r' || true; }

# --- 1. 确定要恢复的备份 ---
if [ -z "$BACKUP" ]; then
  [ -f "$STATE_FILE" ] || die "缺少 infra/.deploy-state，用 --backup <文件> 显式指定备份"
  BACKUP="$(grep '^PRE_DEPLOY_BACKUP=' "$STATE_FILE" 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '\r' || true)"
  case "$BACKUP" in
    ""|"-"|SKIPPED) die ".deploy-state 里没有可用的发版前备份（当前值：${BACKUP:-空}），用 --backup <文件> 指定" ;;
    FIRST_DEPLOY) die ".deploy-state 显示上次是首次部署（没有发版前备份），用 --backup <文件> 指定" ;;
  esac
fi
[ -f "$BACKUP" ] || die "备份文件不存在：$BACKUP"

BASELINE_MIG="$(grep '^PRE_DEPLOY_MIGRATIONS=' "$STATE_FILE" 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '\r' || true)"
BASELINE_ROWS="$(grep '^PRE_DEPLOY_ROWS=' "$STATE_FILE" 2>/dev/null | head -n1 | cut -d= -f2- | tr -d '\r' || true)"

log "目标备份：$BACKUP"

# --- 2. 校验备份完整性 ---
SHA_FILE="${BACKUP}.sha256"
if [ -f "$SHA_FILE" ]; then
  EXPECT="$(awk '{print $1}' "$SHA_FILE" | head -n1 | tr -d '\r')"
  ACTUAL="$(sha256sum "$BACKUP" | awk '{print $1}')"
  [ -n "$EXPECT" ] || die "校验文件为空：$SHA_FILE"
  [ "$EXPECT" = "$ACTUAL" ] || die "sha256 不一致（记录 ${EXPECT} / 实际 ${ACTUAL}），拒绝恢复"
  log "sha256 校验通过：${ACTUAL}"
else
  warn "缺少 ${SHA_FILE}，只做 gzip 与尾部校验"
fi

gzip -t "$BACKUP" 2>/dev/null || die "gzip 校验失败（文件损坏或不完整）"
gzip -dc "$BACKUP" | tail -n 40 | grep -q 'Dump completed' || die "备份尾部没有 Dump completed（可能被截断），拒绝恢复"
log "gzip 与尾部标记校验通过"

UPLOAD_PKG="${BACKUP%.sql.gz}-uploads.tar.gz"

# --- 3. 解析数据库连接 ---
DB_URL_VAL="$(env_get DATABASE_URL)"
[ -n "$DB_URL_VAL" ] || die "infra/.env.prod 缺少 DATABASE_URL"
if [[ "$DB_URL_VAL" =~ ^mysql://([^:]+):([^@]+)@([^:/]+):([0-9]+)/([^?]+) ]]; then
  DB_USER="${BASH_REMATCH[1]}"; DB_PASS="${BASH_REMATCH[2]}"
  DB_HOST="${BASH_REMATCH[3]}"; DB_PORT="${BASH_REMATCH[4]}"; DB_NAME="${BASH_REMATCH[5]}"
else
  die "DATABASE_URL 格式无法解析（期望 mysql://user:pass@host:port/db）"
fi
CONTAINER="$(env_get MYSQL_CONTAINER)"; CONTAINER="${CONTAINER:-em-mysql}"
BACKUP_DIR="$(env_get EM_BACKUP_DIR)"; BACKUP_DIR="${BACKUP_DIR:-/var/backups/employee_manager}"

# 恢复要 DROP/CREATE 表：优先 root，其次应用账号（需该库 ALL PRIVILEGES）
RPW="$(printenv MYSQL_ROOT_PWD 2>/dev/null || true)"
[ -n "$RPW" ] || RPW="$(env_get MYSQL_ROOT_PWD)"
[ -n "$RPW" ] || RPW="$(env_get DB_ROOT_PWD)"
[ -n "$RPW" ] || RPW="$(printenv MYSQL_ROOT_PASSWORD 2>/dev/null || true)"
if [ -n "$RPW" ]; then
  SQL_USER="root"; SQL_PWD="$RPW"; SQL_ACCOUNT="root"
else
  SQL_USER="$DB_USER"; SQL_PWD="$DB_PASS"; SQL_ACCOUNT="$DB_USER（应用账号）"
  warn "没有 root 口令（MYSQL_ROOT_PWD / DB_ROOT_PWD），改用应用账号 ${DB_USER}，需要该库的 DROP/CREATE 权限"
fi

mysql_admin() { docker exec -i -e "MYSQL_PWD=$SQL_PWD" "$CONTAINER" \
  mysql -h"$DB_HOST" -P"$DB_PORT" -u"$SQL_USER" -N -B "$@"; }
db_scalar() { mysql_admin -e "$1" | tail -n1 | tr -d '\r'; }

log "目标库：${DB_NAME}@${DB_HOST}:${DB_PORT}（容器 ${CONTAINER}，账号 ${SQL_ACCOUNT}）"
PING="$(db_scalar 'SELECT 1' 2>/dev/null || true)"
[ "$PING" = "1" ] || die "连不上数据库（容器 ${CONTAINER}，账号 ${SQL_USER}）：检查容器状态与口令"

CUR_MIG="$(db_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`._prisma_migrations WHERE finished_at IS NOT NULL" 2>/dev/null || echo '?')"
CUR_TABLES="$(db_scalar "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE'" 2>/dev/null || echo '?')"
log "恢复前现状：已应用迁移 ${CUR_MIG} 条 / 表 ${CUR_TABLES} 张"
[ -n "$BASELINE_MIG" ] && log "发版前基线：已应用迁移 ${BASELINE_MIG} 条；关键表行数 ${BASELINE_ROWS:-未知}"

if [ "$DRY_RUN" = "1" ]; then
  log "--dry-run：校验全部通过，未动任何数据。去掉 --dry-run 并加 --confirm 才会真正恢复。"
  exit 0
fi

[ "$CONFIRM" = "1" ] || die "恢复会清空并重建 ${DB_NAME} 的全部表。确认要执行请加 --confirm（先跑一次 --dry-run 看校验结果）"

# --- 4. 回退前备份（唯一退路）---
PRE_ROLLBACK_BACKUP="-"
if [ "${NO_PRE_ROLLBACK_BACKUP:-0}" = "1" ]; then
  warn "NO_PRE_ROLLBACK_BACKUP=1：跳过回退前备份（导入失败将无法回到当前状态）"
else
  log "回退前备份当前库 → ${BACKUP_DIR}"
  OUT_DIR="$BACKUP_DIR" NO_CLEANUP=0 MYSQL_CONTAINER="$CONTAINER" ENV_FILE="$ENV_FILE" \
    bash "${HERE}/backup.sh" || die "回退前备份失败：为安全起见不改动数据库（先修好备份）"
  PRE_ROLLBACK_BACKUP="$(ls -1t "${BACKUP_DIR}"/*.sql.gz 2>/dev/null | head -n1)"
  log "回退前备份已完成：${PRE_ROLLBACK_BACKUP}"
fi

# --- 5. 停 API（避免恢复过程中有写入）---
HTTPS_PORT="$(env_get EM_HTTPS_PORT)"; HTTPS_PORT="${HTTPS_PORT:-443}"
log "停止 em-api（恢复期间不接受写入）"
$COMPOSE stop api >/dev/null 2>&1 || warn "em-api 未在运行或停止失败（继续）"

# --- 6. 清空并导入 ---
log "清空 ${DB_NAME} 现有表（DROP TABLE，不删库）"
DROPS="$(mysql_admin -e "SELECT table_name FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE'" | awk '{printf "DROP TABLE IF EXISTS `%s`;\n", $0}')"
{
  printf 'SET FOREIGN_KEY_CHECKS=0;\n'
  [ -z "$DROPS" ] || printf '%s\n' "$DROPS"
  printf 'SET FOREIGN_KEY_CHECKS=1;\n'
} | mysql_admin "$DB_NAME" || {
  warn "清表失败（表结构与当前库不一致，或权限不足）";
  warn "当前库可能处于不完整状态，可用的退路：${PRE_ROLLBACK_BACKUP}";
  exit 1;
}

log "导入备份：$(basename "$BACKUP")"
if ! gzip -dc "$BACKUP" | mysql_admin "$DB_NAME"; then
  warn "导入失败。当前库不完整，请立即用回退前备份再跑一次恢复："
  warn "  ./infra/rollback-db.sh --backup ${PRE_ROLLBACK_BACKUP} --confirm"
  exit 1
fi
log "导入完成"

# --- 7. 校验是否回到发版前 ---
NEW_MIG="$(db_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`._prisma_migrations WHERE finished_at IS NOT NULL" 2>/dev/null || echo '?')"
NEW_TABLES="$(db_scalar "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${DB_NAME}' AND table_type='BASE TABLE'" 2>/dev/null || echo '?')"
NEW_ROWS=""
for t in sys_user hr_employee exam_attempt; do
  n="$(db_scalar "SELECT COUNT(*) FROM \`${DB_NAME}\`.\`${t}\`" 2>/dev/null || true)"
  case "$n" in ''|*[!0-9]*) n="?" ;; esac
  NEW_ROWS="${NEW_ROWS}${t}=${n},"
done
NEW_ROWS="${NEW_ROWS%,}"

log "恢复后：已应用迁移 ${NEW_MIG} 条 / 表 ${NEW_TABLES} 张 / 行数 ${NEW_ROWS}"
MISMATCH=0
if [ -n "$BASELINE_MIG" ] && [ "$BASELINE_MIG" != "-" ] && [ "$NEW_MIG" != "$BASELINE_MIG" ]; then
  warn "迁移条数与发版前基线不一致（基线 ${BASELINE_MIG} / 现在 ${NEW_MIG}）"; MISMATCH=1
fi
if [ -n "$BASELINE_ROWS" ] && [ "$BASELINE_ROWS" != "-" ] && [ "$NEW_ROWS" != "$BASELINE_ROWS" ]; then
  warn "关键表行数与发版前基线不一致（基线 ${BASELINE_ROWS} / 现在 ${NEW_ROWS}）"; MISMATCH=1
fi
[ "$MISMATCH" = "0" ] && log "基线比对通过：库已回到发版前状态"

# --- 8. 起 API 并做健康检查 ---
log "启动 em-api"
$COMPOSE up -d api >/dev/null 2>&1 || warn "em-api 启动失败，请手动 $COMPOSE up -d"
for i in $(seq 1 $((HEALTH_TIMEOUT / 3))); do
  status="$(docker inspect --format '{{.State.Health.Status}}' em-api 2>/dev/null || echo missing)"
  [ "$status" = "healthy" ] && { log "em-api healthy"; break; }
  if [ "$i" -eq $((HEALTH_TIMEOUT / 3)) ]; then
    warn "em-api 在 ${HEALTH_TIMEOUT}s 内未 healthy（docker logs --tail 80 em-api 查看）"
    break
  fi
  sleep 3
done

code="$(curl -k -s -o /dev/null -w '%{http_code}' "https://127.0.0.1:${HTTPS_PORT}/meta/health" || true)"
[ "$code" = "200" ] && log "API 健康接口 200" || warn "API 健康接口返回 ${code}"

# --- 9. 上传文件（可选）---
if [ "$WITH_UPLOADS" = "1" ]; then
  if [ -f "$UPLOAD_PKG" ]; then
    log "恢复上传文件：$(basename "$UPLOAD_PKG")（先恢复临时库比行数，再写回上传目录）"
    bash "${HERE}/restore.sh" "$BACKUP" --uploads "$UPLOAD_PKG" --apply-uploads \
      || warn "上传文件恢复失败，按上面 restore.sh 输出处理"
  else
    warn "找不到同批次上传包 ${UPLOAD_PKG}，上传文件未恢复"
  fi
else
  [ -f "$UPLOAD_PKG" ] && warn "只回退了数据库：上传文件仍是回退前的，需要一起回退请加 --uploads"
fi

if [ "$MISMATCH" = "1" ]; then
  log "恢复完成，但基线比对有差异，需人工核对（退出码 2）"
  exit 2
fi
log "回退到发版前完成（代码回退另跑 ./infra/rollback.sh <上一版本SHA>）"