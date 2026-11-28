#!/usr/bin/env bash
# =============================================================================
# M6-02 生产恢复脚本（Linux + Docker Compose 部署环境）
#
# 用途：把 backup.sh / backup.ps1 产出的 .sql.gz 恢复到一个【全新的临时库】并逐表比对行数，
#      验证完可自动销毁；不覆盖正式库（正式库回滚请按《部署与配置手册》走维护窗口流程）。
#
# M6-30-2 起同时处理上传文件（员工照片/谈话附件）：
#   默认按同名规则找 <备份同名>-uploads.tar.gz，解包到临时目录并与现有上传目录逐文件比 sha256；
#   --apply-uploads 才把内容写入上传目录（写前先把现有目录整份备份成 .bak.<时间戳>）。
#   上传目录是 bind mount（${EM_UPLOAD_DIR:-./uploads}:/data/uploads），宿主机直接解包，不进容器。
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
#   ./infra/restore.sh xxx.sql.gz --uploads xxx-uploads.tar.gz        # 显式指定上传包（默认自动同名探测）
#   ./infra/restore.sh xxx.sql.gz --apply-uploads                     # 校验通过后真正写回上传目录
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
UPLOAD_PKG=""
APPLY_UPLOADS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --keep) KEEP=1; shift ;;
    --uploads) [ $# -ge 2 ] || { printf '[FAIL] --uploads 需要一个 -uploads.tar.gz 路径\n' >&2; exit 1; }; UPLOAD_PKG="$2"; shift 2 ;;
    --uploads=*) UPLOAD_PKG="${1#*=}"; shift ;;
    --apply-uploads) APPLY_UPLOADS=1; shift ;;
    -*) printf '[FAIL] 未知参数：%s\n' "$1" >&2; exit 1 ;;
    *) BACKUP="$1"; shift ;;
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
  _envs=("$ROOT_DIR/infra/.env.prod" "$ROOT_DIR/infra/.env" "$ROOT_DIR/apps/api/.env")
fi

DB_URL=""
for f in "${_envs[@]}"; do
  [ -f "$f" ] || continue
  # tr -d '\r'：.env.prod 若在 Windows 上编辑过（CRLF），带 \r 的库名/口令会让 mysql 报错
  DB_URL="$(grep -E '^[[:space:]]*DATABASE_URL[[:space:]]*=' "$f" 2>/dev/null | head -1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' | tr -d '\r' || true)"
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
    v="$(grep -E '^[[:space:]]*(DB_ROOT_PWD|MYSQL_ROOT_PASSWORD)[[:space:]]*=' "$f" 2>/dev/null | head -1 | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' | tr -d '\r' || true)"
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

# --- 4. 上传文件（员工照片/谈话附件）校验与恢复 ---
# 目录口径与 backup.sh / docker-compose.prod.yml 一致：EM_UPLOAD_DIR（相对路径基准 infra/），默认 infra/uploads
UPLOAD_DIR="${EM_UPLOAD_DIR:-}"
if [ -z "$UPLOAD_DIR" ] && [ -n "$ENV_FILE" ] && [ -f "$ENV_FILE" ]; then
  UPLOAD_DIR="$(grep -E '^[[:space:]]*EM_UPLOAD_DIR[[:space:]]*=' "$ENV_FILE" 2>/dev/null | head -1 \
    | sed -E 's/^[^=]*=[[:space:]]*//; s/^"//; s/"$//' | tr -d '\r' || true)"
fi
[ -n "$UPLOAD_DIR" ] || UPLOAD_DIR="./uploads"
case "$UPLOAD_DIR" in
  /*) ;;
  *) UPLOAD_DIR="$ROOT_DIR/infra/${UPLOAD_DIR#./}" ;;
esac

# 未显式指定时按同名规则探测：<备份同名>-uploads.tar.gz
if [ -z "$UPLOAD_PKG" ]; then
  _cand="${BACKUP%.sql.gz}-uploads.tar.gz"
  if [ -f "$_cand" ]; then UPLOAD_PKG="$_cand"; fi
fi

UPLOAD_MISSING=0
UPLOAD_MISMATCH=0
UPLOAD_EXTRA=0
if [ -n "$UPLOAD_PKG" ]; then
  [ -f "$UPLOAD_PKG" ] || die "上传包不存在：$UPLOAD_PKG"
  gzip -t "$UPLOAD_PKG" || die "上传包 gzip 完整性校验失败：$UPLOAD_PKG"
  PKG_FILES=$(tar -tzf "$UPLOAD_PKG" 2>/dev/null | grep -v '/$' | wc -l | tr -d ' ')
  [ "$PKG_FILES" -gt 0 ] || die "上传包为空（tar -tzf 无文件条目）：$UPLOAD_PKG"
  PKG_BYTES=$(tar -xzf "$UPLOAD_PKG" -O 2>/dev/null | wc -c | tr -d ' ' || true)
  log "上传包预检：$PKG_FILES 个文件 / ${PKG_BYTES:-0} 字节（$(basename "$UPLOAD_PKG")）"

  # 暂存目录带时间戳（可用 EM_UPLOADS_STAGE 覆盖）：每次新建，脚本不做递归删除，核对完按日志路径自行清理
  STAGE="${EM_UPLOADS_STAGE:-${TMPDIR:-/tmp}/em-uploads-restore-$(date '+%Y%m%d-%H%M%S')}"
  STAGE_LIST="$STAGE.filelist"
  mkdir -p "$STAGE"
  tar -xzf "$UPLOAD_PKG" -C "$STAGE" --no-same-owner
  ( cd "$STAGE" && find . -type f -print ) | sed 's|^\./||' > "$STAGE_LIST"
  STAGE_FILES=$(wc -l < "$STAGE_LIST" | tr -d ' ')
  [ "$STAGE_FILES" -eq "$PKG_FILES" ] || die "解包文件数（$STAGE_FILES）与包内条目数（$PKG_FILES）不一致"
  log "解包校验：$STAGE_FILES 个文件 → $STAGE"

  hash_file() {
    local h
    h="$(sha256sum "$1" 2>/dev/null | awk '{print $1}' || true)"
    if [ -z "$h" ] && command -v openssl >/dev/null 2>&1; then
      h="$(openssl dgst -sha256 "$1" 2>/dev/null | awk '{print $NF}' || true)"
    fi
    printf '%s' "$h"
  }

  if [ -d "$UPLOAD_DIR" ]; then
    # 只比「包里有的文件」：现有目录里比包里多的文件属于新上传，不算差异
    while IFS= read -r rel; do
      [ -n "$rel" ] || continue
      if [ ! -f "$UPLOAD_DIR/$rel" ]; then
        UPLOAD_MISSING=$((UPLOAD_MISSING + 1))
        [ "$UPLOAD_MISSING" -le 5 ] && log "  缺失：$rel"
        continue
      fi
      if [ "$(hash_file "$STAGE/$rel")" != "$(hash_file "$UPLOAD_DIR/$rel")" ]; then
        UPLOAD_MISMATCH=$((UPLOAD_MISMATCH + 1))
        [ "$UPLOAD_MISMATCH" -le 5 ] && log "  内容不一致：$rel"
      fi
    done < "$STAGE_LIST"
    CUR_FILES=$(find "$UPLOAD_DIR" -type f | wc -l | tr -d ' ')
    UPLOAD_EXTRA=$((CUR_FILES - PKG_FILES + UPLOAD_MISSING))
    [ "$UPLOAD_EXTRA" -lt 0 ] && UPLOAD_EXTRA=0
    log "与现有上传目录比对（$UPLOAD_DIR，$CUR_FILES 个文件）：缺失 $UPLOAD_MISSING，内容不一致 $UPLOAD_MISMATCH，现有独有约 $UPLOAD_EXTRA"
  else
    log "现有上传目录不存在（$UPLOAD_DIR），跳过比对；--apply-uploads 会新建"
  fi

  if [ "$APPLY_UPLOADS" = "1" ]; then
    if [ -d "$UPLOAD_DIR" ]; then
      BAK="$UPLOAD_DIR.bak.$(date '+%Y%m%d-%H%M%S')"
      cp -a "$UPLOAD_DIR" "$BAK"
      log "现有上传目录已整份备份 → $BAK"
    fi
    mkdir -p "$UPLOAD_DIR"
    tar -xzf "$UPLOAD_PKG" -C "$UPLOAD_DIR" --no-same-owner
    log "上传文件已写回：$UPLOAD_DIR（$PKG_FILES 个文件）"
  else
    log "仅校验未写回（加 --apply-uploads 才恢复上传文件）"
  fi
  log "暂存目录保留供核对：$STAGE（确认后可自行删除）"
  [ "$UPLOAD_MISSING" -eq 0 ] && [ "$UPLOAD_MISMATCH" -eq 0 ] || RESULT=1
else
  log "未找到上传包（$UPLOAD_PKG），只校验数据库；迁移前请确认照片/附件是否需要一并核对"
fi

# --- 5. 收尾 ---
if [ "$KEEP" = "1" ] || [ "$RESULT" != "0" ]; then
  log "临时库 $TARGET_DB 已保留（--keep 或存在差异）"
  printf '    核验完删除：docker exec -e MYSQL_PWD=<root口令> %s mysql -h127.0.0.1 -uroot -e "DROP DATABASE `%s`;"\n' "$CONTAINER" "$TARGET_DB"
else
  "${TGT[@]}" -e "DROP DATABASE IF EXISTS \`$TARGET_DB\`;"
  log "临时库 $TARGET_DB 已销毁"
fi
exit "$RESULT"
