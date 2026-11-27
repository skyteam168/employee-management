#!/usr/bin/env bash
# =============================================================================
# M6-02 生产恢复脚本（Linux + Docker Compose 部署环境）
#
# 用途：把 backup.sh / backup.ps1 产出的 .sql.gz 恢复到一个【全新的临时库】并逐表比对行数，
#      验证完可自动销毁；不覆盖正式库（正式库回滚请按《部署与配置手册》走维护窗口流程）。
#
# 为什么用同一个容器里的临时库：不需要另起实例、不需要额外端口，全程不影响 employee_manager。
# 建/删临时库需要 root 口令：取 MYSQL_ROOT_PWD，或环境文件的 DB_ROOT_PWD / MYSQL_ROOT_PASSWORD。
# 比对源库只读，用 DATABASE_URL 里的应用账号（只需 SELECT）。
#
# 用法：
#   MYSQL_ROOT_PWD=xxx ./infra/restore.sh /var/backups/employee_manager/xxx.sql.gz
#   ./infra/restore.sh xxx.sql.gz                      # 口令从 infra/.env 的 DB_ROOT_PWD 读
#   TARGET_DB=em_restore_check ./infra/restore.sh xxx.sql.gz --keep   # 保留恢复库供人工核验
#   SRC_CONTAINER=other-db ./infra/restore.sh xxx.sql.gz              # 源库在另一个容器（默认同容器）
#
# 退出码：0 = 恢复成功且逐表行数一致；1 = 失败或有差异
# =============================================================================
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTAINER="${MYSQL_CONTAINER:-em-mysql}"
SRC_CONTAINER="${SRC_CONTAINER:-$CONTAINER}"
ENV_FILE="${ENV_FILE:-}"
TABLE_FILTER="${TABLE_FILTER:-}"      # 只比对部分表：TABLE_FILTER="user,employee"
KEEP=0

BACKUP=""
for arg in "$@"; do
  case "$arg" in
    --keep) KEEP=1 ;;
    -*) printf '[FAIL] 未知参数：%s\n' "$arg" >&2; exit 1 ;;
    *) BACKUP="$arg" ;;
  esac
done

log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { printf '[FAIL] %s\n' "$*" >&2; exit 1; }

[ -n "$BACKUP" ] || die "用法：restore.sh <备份文件.sql.gz> [--keep]"
[ -f "$BACKUP" ] || die "备份文件不存在：$BACKUP"
command -v docker >/dev/null 2>&1 || die "未找到 docker 命令"
for c in "$CONTAINER" "$SRC_CONTAINER"; do
  docker inspect -f '{{.State.Running}}' "$c" 2>/dev/null | grep -q true \
    || die "容器 $c 不存在或未运行"
done

# --- 源库连接信息（从 DATABASE_URL 解析，口令不打印）---
if [ -n "$ENV_FILE" ]; then
  [ -f "$ENV_FILE" ] || die "指定的环境文件不存在：$ENV_FILE"
  _envs=("$ENV_FILE")
else
  _envs=("$ROOT_DIR/infra/.env" "$ROOT_DIR/apps/api/.env")
fi

DB_URL=""
for f in "${_envs[@]}"; do
  [ -f "$f" ] || continue
  DB_URL="$(grep -E '^[[:space:]]*DATABASE_URL[[:space:]]*=' "$f" 2>/dev/null | head -1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' || true)"
  [ -n "$DB_URL" ] && break
done
[ -n "$DB_URL" ] || die "读不到 DATABASE_URL"

_rest="${DB_URL#mysql://}"
DB_USER="${_rest%%:*}"
_after_user="${_rest#*:}"
DB_PASS="${_after_user%%@*}"
_host_db="${_after_user#*@}"
SRC_DB="${_host_db#*/}"; SRC_DB="${SRC_DB%%\?*}"
[ -n "$SRC_DB" ] && [ -n "$DB_USER" ] || die "DATABASE_URL 解析失败"

# --- root 口令（建/删临时库用）---
if [ -z "${MYSQL_ROOT_PWD:-}" ]; then
  for f in "${_envs[@]}"; do
    [ -f "$f" ] || continue
    v="$(grep -E '^[[:space:]]*(DB_ROOT_PWD|MYSQL_ROOT_PASSWORD)[[:space:]]*=' "$f" 2>/dev/null | head -1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' || true)"
    if [ -n "$v" ]; then MYSQL_ROOT_PWD="$v"; break; fi
  done
fi
[ -n "${MYSQL_ROOT_PWD:-}" ] || die "缺少 root 口令（设置 MYSQL_ROOT_PWD，或在环境文件写 DB_ROOT_PWD）"

TARGET_DB="${TARGET_DB:-em_restore_check_$(date '+%Y%m%d%H%M%S')}"

# 口令经 -e 传入容器进程环境，不进宿主机命令行；SQL 走 stdin，绕开多层引号
TGT=(docker exec -e "MYSQL_PWD=$MYSQL_ROOT_PWD" -i $CONTAINER mysql -h127.0.0.1 -uroot -N -B --default-character-set=utf8mb4)
SRC=(docker exec -e "MYSQL_PWD=$DB_PASS" -i $SRC_CONTAINER mysql -h127.0.0.1 -u$DB_USER -N -B --default-character-set=utf8mb4)

# --- 0. 备份完整性预检 ---
log "预检备份文件：$BACKUP"
gzip -t "$BACKUP" || die "gzip 完整性校验失败：$BACKUP"
gzip -dc "$BACKUP" | tail -5 | grep -q "Dump completed" || die "备份尾部缺少 Dump completed，文件可能被截断"

# --- 1. 建临时库 ---
log "创建临时库 $TARGET_DB（容器 $CONTAINER）"
"${TGT[@]}" -e "DROP DATABASE IF EXISTS \`$TARGET_DB\`; CREATE DATABASE \`$TARGET_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;"

# --- 2. 导入并计时 ---
log "导入中..."
START=$(date +%s)
if ! gzip -dc "$BACKUP" | sed -E '/^CREATE DATABASE /d; /^USE `/d' | "${TGT[@]}" "$TARGET_DB"; then
  die "导入失败（临时库 $TARGET_DB 已保留，便于排查）"
fi
END=$(date +%s)
log "导入完成，耗时 $((END - START))s（即 RTO 实测值的恢复部分）"

# --- 3. 逐表比对行数（源库只读，应用账号）---
list_tables() { "${SRC[@]}" -e "SELECT table_name FROM information_schema.tables WHERE table_schema='$1' AND table_type='BASE TABLE' ORDER BY table_name;"; }

build_sql() {
  local tables="$1" sql=""
  while IFS= read -r t; do
    [ -n "$t" ] || continue
    if [ -n "$TABLE_FILTER" ]; then
      case ",$TABLE_FILTER," in *",$t,"*) ;; *) continue ;; esac
    fi
    sql+="SELECT '$t', COUNT(*) FROM \`$t\` UNION ALL "
  done <<< "$tables"
  printf '%s' "${sql% UNION ALL }"
}

TABLES="$(list_tables "$SRC_DB")"
[ -n "$TABLES" ] || die "源库 $SRC_DB 中没有表"

log "比对行数：$SRC_DB（容器 $SRC_CONTAINER） vs $TARGET_DB"
"${SRC[@]}" "$SRC_DB" <<< "$(build_sql "$TABLES")" | sort > /tmp/em-src-counts.$$
grep -v '^$' /tmp/em-src-counts.$$ > /tmp/em-src-counts2.$$ && mv /tmp/em-src-counts2.$$ /tmp/em-src-counts.$$
"${TGT[@]}" "$TARGET_DB" <<< "$(build_sql "$TABLES")" | sort > /tmp/em-dst-counts.$$
grep -v '^$' /tmp/em-dst-counts.$$ > /tmp/em-dst-counts2.$$ && mv /tmp/em-dst-counts2.$$ /tmp/em-dst-counts.$$

TOTAL_TABLES=$(wc -l < /tmp/em-src-counts.$$ | tr -d ' ')
TOTAL_ROWS=$(awk -F'\t' '{s+=$2} END {print s+0}' /tmp/em-src-counts.$$)
if diff -q /tmp/em-src-counts.$$ /tmp/em-dst-counts.$$ >/dev/null; then
  log "行数一致：$TOTAL_TABLES 张表 / 共 $TOTAL_ROWS 行"
  RESULT=0
else
  echo "存在差异的表："
  diff /tmp/em-src-counts.$$ /tmp/em-dst-counts.$$ | sed 's/^/    /'
  RESULT=1
fi
rm -f /tmp/em-src-counts.$$ /tmp/em-dst-counts.$$

# --- 4. 收尾 ---
if [ "$KEEP" = "1" ] || [ "$RESULT" != "0" ]; then
  log "临时库 $TARGET_DB 已保留（--keep 或存在差异）"
  printf '    核验完删除：docker exec -e MYSQL_PWD=<root口令> %s mysql -h127.0.0.1 -uroot -e "DROP DATABASE `%s`;"\n' "$CONTAINER" "$TARGET_DB"
else
  "${TGT[@]}" -e "DROP DATABASE IF EXISTS \`$TARGET_DB\`;"
  log "临时库 $TARGET_DB 已销毁"
fi
exit "$RESULT"
