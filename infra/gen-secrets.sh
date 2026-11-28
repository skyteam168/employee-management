#!/usr/bin/env bash
# ============================================================================
# Flyknit 员工管理系统 —— 生产密钥生成 / 轮换（Linux）
#
#   ./gen-secrets.sh                  # 补齐缺失或仍是开发默认值的密钥（首次部署用）
#   ./gen-secrets.sh --force          # 全部重新生成（轮换，会让旧令牌与旧密文失效，见下方顺序）
#   ./gen-secrets.sh -e ../infra/.env.prod --force
#
# 生成的 5 个密钥（统一 64 位十六进制 = 32 字节随机数）：
#   JWT_SECRET / JWT_REFRESH_SECRET / FIELD_ENCRYPT_KEY / WEBHOOK_SECRET_KEY / MCP_TOKEN_SECRET
#
# ⚠ 轮换顺序（顺序错了会丢数据可读性）：
#   1) ./gen-secrets.sh --force          → 生成新钥，旧文件备份为 .env.prod.bak.<时间戳>
#   2) 用新钥重加密库内密文（见 apps/api/scripts/m6-30-4-rekey.mjs）：
#        node apps/api/scripts/m6-30-4-rekey.mjs \
#             --old-env infra/.env.prod.bak.<时间戳> --new-env infra/.env.prod
#        （先 dry-run 看统计，确认后加 --apply）
#   3) 重建容器：./deploy.sh  或  docker compose -f docker-compose.prod.yml up -d
#   注意：第 2 步之前不要让新钥上线，否则 hr_employee.idCardNo /
#        webhook_subscription.secretCipher 会解不开。
# ============================================================================
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${HERE}/.env.prod"
FORCE=0

while [ $# -gt 0 ]; do
  case "$1" in
    -e|--env) ENV_FILE="$2"; shift 2 ;;
    -f|--force) FORCE=1; shift ;;
    -h|--help) sed -n '2,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "未知参数：$1（用 --help 看用法）" >&2; exit 2 ;;
  esac
done

command -v openssl >/dev/null 2>&1 || { echo "✗ 缺少 openssl，先安装：apt-get install -y openssl" >&2; exit 1; }

[ -f "$ENV_FILE" ] || {
  echo "✗ 找不到 $ENV_FILE" >&2
  echo "  先复制模板：cp ${HERE}/.env.prod.example ${HERE}/.env.prod" >&2
  exit 1
}

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="${ENV_FILE}.bak.${STAMP}"
cp "$ENV_FILE" "$BACKUP"
chmod 600 "$BACKUP"

mask() { # 只显示首尾各 4 位
  local v="$1"
  if [ ${#v} -le 10 ]; then printf '****'; else printf '%s…%s' "${v:0:4}" "${v: -4}"; fi
}

# 现有值是否「够强」：非空、非开发默认、长度够
is_weak() {
  local key="$1" val="$2"
  [ -z "$val" ] && return 0
  case "$val" in
    *em-dev*|*change-me*|*changeme*|*CHANGE_ME*|*example*) return 0 ;;
  esac
  case "$key" in
    FIELD_ENCRYPT_KEY|WEBHOOK_SECRET_KEY)
      [[ "$val" =~ ^[0-9a-fA-F]{64}$ ]] || return 0 ;;
    *)
      [ ${#val} -ge 32 ] || return 0 ;;
  esac
  return 1
}

get_val() { grep -E "^$1=" "$ENV_FILE" | head -n1 | cut -d= -f2- | tr -d '\r' || true; }

# 就地替换键值；键不存在则追加
set_val() {
  local key="$1" val="$2"
  if grep -qE "^${key}=" "$ENV_FILE"; then
    # 用 awk 避免 sed 定界符与值里的特殊字符冲突
    awk -v k="$key" -v v="$val" '
      BEGIN { done = 0 }
      $0 ~ "^" k "=" { print k "=" v; done = 1; next }
      { print }
      END { if (!done) print k "=" v }
    ' "$ENV_FILE" > "${ENV_FILE}.tmp"
    mv "${ENV_FILE}.tmp" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$val" >> "$ENV_FILE"
  fi
}

KEYS="JWT_SECRET JWT_REFRESH_SECRET FIELD_ENCRYPT_KEY WEBHOOK_SECRET_KEY MCP_TOKEN_SECRET"

echo "配置件：$ENV_FILE"
echo "备份    ：$BACKUP"
echo ""

ROTATED=""
for key in $KEYS; do
  cur="$(get_val "$key")"
  if [ "$FORCE" -eq 1 ] || is_weak "$key" "$cur"; then
    new="$(openssl rand -hex 32)"
    set_val "$key" "$new"
    if [ -n "$cur" ]; then
      echo "  ~ $key 已轮换  $(mask "$cur") → $(mask "$new")"
    else
      echo "  + $key 已生成  $(mask "$new")"
    fi
    ROTATED="$ROTATED $key"
  else
    echo "  = $key 保持不变  $(mask "$cur")"
  fi
done

chmod 600 "$ENV_FILE"

# .env.prod 里 webhook 主密钥若曾缺失（由 JWT_SECRET 派生），换 JWT_SECRET 也会改变派生结果，
# 因此 WEBHOOK_SECRET_KEY 必须显式存在——上面已保证。
echo ""
echo "✓ 已写入 $ENV_FILE（权限 600）"

if ! git -C "$HERE/.." check-ignore -q "$ENV_FILE" 2>/dev/null; then
  echo "⚠ 警告：$ENV_FILE 未被 .gitignore 忽略，请立即检查，禁止把密钥提交到 git" >&2
fi

case "$ROTATED" in
  *FIELD_ENCRYPT_KEY*|*WEBHOOK_SECRET_KEY*|*JWT_SECRET*)
    echo ""
    echo "⚠ 本次轮换了加解密/签名相关密钥，按顺序完成："
    echo "   1) 重加密库内密文（先 dry-run，再 --apply）："
    echo "      node apps/api/scripts/m6-30-4-rekey.mjs \\"
    echo "           --old-env $BACKUP --new-env $ENV_FILE"
    echo "   2) 重建容器：./deploy.sh"
    echo "   3) 验证：docker inspect em-api --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E 'JWT_SECRET|FIELD_ENCRYPT_KEY|WEBHOOK_SECRET_KEY|CORS_ORIGINS'"
    echo "   4) 所有人需重新登录（旧 JWT 与 refresh token 已失效）"
    ;;
esac
echo ""
echo "提醒：CORS_ORIGINS 需按实际前端地址填写（同源部署可留空=默认拒绝跨域），示例："
echo "      CORS_ORIGINS=https://192.168.1.20:443,http://192.168.1.20"