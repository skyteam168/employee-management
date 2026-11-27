#!/usr/bin/env bash
# =============================================================================
# M6-02 生产备份脚本（Linux + Docker Compose 部署环境）
#
# 与 infra/backup.ps1（Windows 开发机）等价，供生产机 cron 调用。
#
# 行为：
#   1) 从环境文件（默认 infra/.env，其次 apps/api/.env）解析 DATABASE_URL，口令不出现在命令行；
#   2) docker exec 进 MySQL 容器执行 mysqldump（--single-transaction 一致性快照，不锁表）；
#   3) 输出 gzip 压缩包 + .sha256 校验文件 + backup-index.log 索引行；
#   4) 校验：gzip -t 通过 + 解压尾部含 "Dump completed"（截断检测）；
#   5) 按 KEEP_DAYS 清理过期备份。
#
# 用法：
#   ./infra/backup.sh                          # 默认输出 /var/backups/employee_manager，保留 30 天
#   OUT_DIR=/mnt/backup/em ./infra/backup.sh    # 指定目录（建议另一块盘 / 异地）
#   KEEP_DAYS=60 ./infra/backup.sh
#   NO_CLEANUP=1 ./infra/backup.sh              # 只备份不清理
#
# 退出码：0 成功；1 失败（cron 可直接据此告警）
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-}"
CONTAINER="${MYSQL_CONTAINER:-em-mysql}"
OUT_DIR="${OUT_DIR:-/var/backups/employee_manager}"
KEEP_DAYS="${KEEP_DAYS:-30}"
NO_CLEANUP="${NO_CLEANUP:-0}"

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { printf '[FAIL] %s\n' "$*" >&2; exit 1; }

# --- 1. 定位环境文件（取第一个含 DATABASE_URL 的）---
read_url() { grep -E '^[[:space:]]*DATABASE_URL[[:space:]]*=' "$1" 2>/dev/null | head -1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' || true; }
DB_URL=""
if [ -n "$ENV_FILE" ]; then
  [ -f "$ENV_FILE" ] || die "指定的环境文件不存在：$ENV_FILE"
  DB_URL="$(read_url "$ENV_FILE")"
  [ -n "$DB_URL" ] || die "环境文件 $ENV_FILE 里没有 DATABASE_URL"
else
  for f in "$ROOT_DIR/infra/.env" "$ROOT_DIR/apps/api/.env" "$ROOT_DIR/.env"; do
    [ -f "$f" ] || continue
    DB_URL="$(read_url "$f")"
    if [ -n "$DB_URL" ]; then ENV_FILE="$f"; break; fi
  done
  [ -n "$DB_URL" ] || die "找不到含 DATABASE_URL 的环境文件（可用 ENV_FILE=... 指定）"
fi
[ -n "$DB_URL" ] || die "环境文件 $ENV_FILE 里没有 DATABASE_URL"

# mysql://user:pass@host:port/db?params
_db_rest="${DB_URL#mysql://}"
DB_USER="${_db_rest%%:*}"
_after_user="${_db_rest#*:}"
DB_PASS="${_after_user%%@*}"
_host_db="${_after_user#*@}"
DB_NAME="${_host_db#*/}"
DB_NAME="${DB_NAME%%\?*}"
[ -n "$DB_NAME" ] && [ -n "$DB_USER" ] || die "DATABASE_URL 解析失败"

# --- 2. 前置检查 ---
command -v docker >/dev/null 2>&1 || die "未找到 docker 命令"
docker inspect -f '{{.State.Running}}' "$CONTAINER" 2>/dev/null | grep -q true \
  || die "容器 $CONTAINER 不存在或未运行"
mkdir -p "$OUT_DIR"

TS="$(date '+%Y%m%d-%H%M%S')"
RAW_NAME="employee_manager-$TS.sql"
GZ_PATH="$OUT_DIR/$RAW_NAME.gz"
TMP_GZ="$GZ_PATH.part"

# --- 3. 导出 ---
log "开始备份：容器 $CONTAINER 库 $DB_NAME → $GZ_PATH"
START=$(date +%s)
# 口令通过 -e 传入容器进程环境，不出现在宿主机 ps 里
if ! docker exec -e "MYSQL_PWD=$DB_PASS" "$CONTAINER" sh -c \
   "mysqldump -h127.0.0.1 -u'$DB_USER' --single-transaction --quick --routines --triggers --events \
     --no-tablespaces --set-gtid-purged=OFF --default-character-set=utf8mb4 '$DB_NAME'" \
   | gzip -9 > "$TMP_GZ"; then
  rm -f "$TMP_GZ"
  die "mysqldump 执行失败"
fi
END=$(date +%s)
BYTES=$(wc -c < "$TMP_GZ" | tr -d ' ')
[ "$BYTES" -gt 1024 ] || { rm -f "$TMP_GZ"; die "备份文件只有 ${BYTES} 字节，判定失败"; }

# --- 4. 校验 ---
gzip -t "$TMP_GZ" || { rm -f "$TMP_GZ"; die "gzip 完整性校验失败"; }
if ! gzip -dc "$TMP_GZ" | tail -5 | grep -q "Dump completed"; then
  rm -f "$TMP_GZ"
  die "备份尾部缺少 Dump completed，判定为截断"
fi
mv "$TMP_GZ" "$GZ_PATH"
chmod 600 "$GZ_PATH"

SHA="$(sha256sum "$GZ_PATH" 2>/dev/null | awk '{print $1}' || true)"
if [ -z "$SHA" ] && command -v openssl >/dev/null 2>&1; then
  # Git Bash（Windows 测试环境）里 sha256sum 有时报 text/binary mode 错误，退到 openssl
  SHA="$(openssl dgst -sha256 "$GZ_PATH" 2>/dev/null | awk '{print $NF}' || true)"
fi
[ -n "$SHA" ] || die "计算 sha256 失败"
printf '%s  %s\n' "$SHA" "$(basename "$GZ_PATH")" > "$GZ_PATH.sha256"

# --- 5. 清理过期 ---
REMOVED=0
if [ "$NO_CLEANUP" != "1" ]; then
  while IFS= read -r old; do
    [ -n "$old" ] || continue
    rm -f "$old" "$old.sha256"
    REMOVED=$((REMOVED + 1))
  done < <(find "$OUT_DIR" -maxdepth 1 -name 'employee_manager-*.sql.gz' -type f -mtime "+$KEEP_DAYS")
fi

# --- 6. 索引记录 ---
log "备份完成：$(basename "$GZ_PATH")，$(echo "scale=1; $BYTES/1024" | bc 2>/dev/null || echo "$((BYTES / 1024))") KB，耗时 $((END - START))s，sha256 $SHA，清理 $REMOVED 个过期文件"
printf '%s\t%s\t%s\t%s\t%s\t%s\n' "$(date '+%F %T')" "$(basename "$GZ_PATH")" "$BYTES" "$((END - START))" "$SHA" "$DB_NAME" \
  >> "$OUT_DIR/backup-index.log"
exit 0