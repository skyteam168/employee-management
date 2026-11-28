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
#   5) **打包上传目录（员工照片/谈话附件）** 为同时间戳的 -uploads.tar.gz + .sha256，
#      并用 tar -tzf 验证非空包；上传目录是 bind mount，宿主机直接 tar，不进容器；
#   6) 按 KEEP_DAYS 清理过期备份（.sql.gz 与 -uploads.tar.gz 同时生效）。
#
#   命名与 infra/backup.ps1 对齐（Windows/Linux 两套环境同一口径）：
#     <库名>-<时间戳>.sql.gz            / <库名>-<时间戳>-uploads.tar.gz
#
# 用法：
#   ./infra/backup.sh                          # 默认输出 /var/backups/employee_manager，保留 30 天
#   OUT_DIR=/mnt/backup/em ./infra/backup.sh    # 指定目录（建议另一块盘 / 异地）
#   KEEP_DAYS=60 ./infra/backup.sh
#   NO_CLEANUP=1 ./infra/backup.sh              # 只备份不清理
#   EM_UPLOAD_DIR=/data/em/uploads ./infra/backup.sh   # 指定上传目录（默认取 .env.prod 的 EM_UPLOAD_DIR，其次 infra/uploads）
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
UPLOAD_DIR="${EM_UPLOAD_DIR:-}"

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { printf '[FAIL] %s\n' "$*" >&2; exit 1; }

# 计算 sha256；Git Bash（Windows 测试环境）里 sha256sum 有时报 text/binary mode 错误，退到 openssl
hash256() {
  local f="$1" h=""
  h="$(sha256sum "$f" 2>/dev/null | awk '{print $1}' || true)"
  if [ -z "$h" ] && command -v openssl >/dev/null 2>&1; then
    h="$(openssl dgst -sha256 "$f" 2>/dev/null | awk '{print $NF}' || true)"
  fi
  printf '%s' "$h"
}

# --- 1. 定位环境文件（取第一个含 DATABASE_URL 的）---
# 注意 tr -d '\r'：.env.prod 可能在 Windows 上编辑过（CRLF）。带 \r 的库名会让 mysqldump 报
# Incorrect database name，口令带 CR 也会登录失败。
read_url() { grep -E '^[[:space:]]*DATABASE_URL[[:space:]]*=' "$1" 2>/dev/null | head -1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' | tr -d '\r' || true; }
DB_URL=""
if [ -n "$ENV_FILE" ]; then
  [ -f "$ENV_FILE" ] || die "指定的环境文件不存在：$ENV_FILE"
  DB_URL="$(read_url "$ENV_FILE")"
  [ -n "$DB_URL" ] || die "环境文件 $ENV_FILE 里没有 DATABASE_URL"
else
  for f in "$ROOT_DIR/infra/.env.prod" "$ROOT_DIR/infra/.env" "$ROOT_DIR/apps/api/.env" "$ROOT_DIR/.env"; do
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
# 命名与 infra/backup.ps1 对齐：<库名>-<时间戳>.sql.gz / <库名>-<时间戳>-uploads.tar.gz
RAW_NAME="${DB_NAME}-${TS}.sql"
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

SHA="$(hash256 "$GZ_PATH")"
[ -n "$SHA" ] || die "计算 sha256 失败"
printf '%s  %s\n' "$SHA" "$(basename "$GZ_PATH")" > "$GZ_PATH.sha256"
RAW_BYTES="$(gzip -dc "$GZ_PATH" 2>/dev/null | wc -c | tr -d ' ' || true)"
[ -n "$RAW_BYTES" ] || RAW_BYTES="-"

# --- 5. 打包上传目录（员工照片/谈话附件）---
# 上传目录在 compose 里是 bind mount：${EM_UPLOAD_DIR:-./uploads}:/data/uploads（相对路径基准是 infra/），
# 所以宿主机能直接 tar；不要再 docker run -v 具名卷（旧写法在 bind mount 下只会打出空包）。
if [ -z "$UPLOAD_DIR" ] && [ -n "$ENV_FILE" ] && [ -f "$ENV_FILE" ]; then
  UPLOAD_DIR="$(grep -E '^[[:space:]]*EM_UPLOAD_DIR[[:space:]]*=' "$ENV_FILE" 2>/dev/null | head -1 \
    | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' | tr -d '\r' || true)"
fi
[ -n "$UPLOAD_DIR" ] || UPLOAD_DIR="./uploads"
case "$UPLOAD_DIR" in
  /*) ;;                                                # 绝对路径直接使用
  *)  UPLOAD_DIR="$ROOT_DIR/infra/${UPLOAD_DIR#./}" ;;  # 相对路径以 compose 文件所在目录 infra/ 为基准
esac

UPLOAD_PKG="$OUT_DIR/${DB_NAME}-${TS}-uploads.tar.gz"
UPLOAD_PKG_NAME="-"
UPLOAD_SHA="-"
UPLOAD_COUNT=0
UPLOAD_BYTES=0
UPLOAD_ENTRIES=0
if [ -d "$UPLOAD_DIR" ]; then
  UPLOAD_COUNT="$(find "$UPLOAD_DIR" -type f | wc -l | tr -d ' ')"
  UPLOAD_BYTES="$(find "$UPLOAD_DIR" -type f -printf '%s\n' 2>/dev/null | awk '{s+=$1} END {printf "%d", s+0}' || true)"
  if [ -z "$UPLOAD_BYTES" ] && [ "${UPLOAD_COUNT:-0}" -gt 0 ]; then
    UPLOAD_BYTES="$(du -sb "$UPLOAD_DIR" 2>/dev/null | awk '{print $1}' || true)"
  fi
  UPLOAD_BYTES="${UPLOAD_BYTES:-0}"
  if [ "$UPLOAD_COUNT" -gt 0 ]; then
    TMP_PKG="$UPLOAD_PKG.part"
    set +e
    tar -czf "$TMP_PKG" --warning=no-file-changed -C "$UPLOAD_DIR" .
    TARC=$?
    set -e
    # tar 返回 1 = 打包期间有文件被写入/修改（上传场景常见），内容仍可用；>1 才算真失败
    if [ "$TARC" -gt 1 ]; then rm -f "$TMP_PKG"; die "打包上传目录失败（tar 退出码 $TARC）"; fi
    UPLOAD_ENTRIES="$(tar -tzf "$TMP_PKG" 2>/dev/null | wc -l | tr -d ' ')"
    [ "$UPLOAD_ENTRIES" -gt 0 ] || { rm -f "$TMP_PKG"; die "上传包为空（tar -tzf 无条目）"; }
    mv "$TMP_PKG" "$UPLOAD_PKG"
    chmod 600 "$UPLOAD_PKG"
    UPLOAD_SHA="$(hash256 "$UPLOAD_PKG")"
    [ -n "$UPLOAD_SHA" ] || die "计算 uploads 包 sha256 失败"
    printf '%s  %s\n' "$UPLOAD_SHA" "$(basename "$UPLOAD_PKG")" > "$UPLOAD_PKG.sha256"
    UPLOAD_PKG_NAME="$(basename "$UPLOAD_PKG")"
    log "上传目录已打包：$UPLOAD_COUNT 个文件 / $UPLOAD_BYTES 字节（$UPLOAD_DIR）→ $UPLOAD_PKG_NAME，$UPLOAD_ENTRIES 个条目，sha256 $UPLOAD_SHA"
  else
    log "上传目录为空（$UPLOAD_DIR），跳过打包"
  fi
else
  log "上传目录不存在（$UPLOAD_DIR），跳过打包；迁移前请先确认 STORAGE_LOCAL_DIR 实际落盘位置"
fi

# --- 6. 清理过期（库备份与上传包同时生效）---
REMOVED=0
if [ "$NO_CLEANUP" != "1" ]; then
  while IFS= read -r old; do
    [ -n "$old" ] || continue
    rm -f "$old" "$old.sha256"
    REMOVED=$((REMOVED + 1))
  done < <(find "$OUT_DIR" -maxdepth 1 -type f \
    \( -name "${DB_NAME}-*.sql.gz" -o -name "${DB_NAME}-*-uploads.tar.gz" \) -mtime "+$KEEP_DAYS")
fi

# --- 7. 索引记录（格式与 backup.ps1 对齐：同一套 key=value，避免两套口径）---
log "备份完成：$(basename "$GZ_PATH")，$((BYTES / 1024)) KB，耗时 $((END - START))s，sha256 $SHA；uploads $(basename "$UPLOAD_PKG") $UPLOAD_COUNT 个文件，清理 $REMOVED 个过期文件（保留 ${KEEP_DAYS} 天）"
if [ -f "$UPLOAD_PKG" ]; then UPLOAD_PKG_NAME="$(basename "$UPLOAD_PKG")"; else UPLOAD_PKG_NAME="-"; fi
printf '%s  %s  raw=%s  gz=%s  sha256=%s  uploads=%s/%sB  uploadsPkg=%s\n' "$TS" "$DB_NAME" "$RAW_BYTES" "$BYTES" "$SHA" "$UPLOAD_COUNT" "$UPLOAD_BYTES" "$UPLOAD_PKG_NAME" \
  >> "$OUT_DIR/backup-index.log"
exit 0
