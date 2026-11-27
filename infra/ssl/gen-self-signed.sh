#!/usr/bin/env bash
# ============================================================================
# 生成内网自签证书（HTTPS 用）
#   用法：./gen-self-signed.sh 10.10.1.20 [额外域名或IP...]
#   产物：infra/certs/server.crt / server.key（有效期 10 年）
# 说明：内网使用，浏览器首次访问会提示「证书不受信任」，可按手册第 6 章
#       把 server.crt 导入客户端「受信任的根证书颁发机构」后消除提示。
# ============================================================================
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "用法：$0 <服务器内网IP> [额外域名或IP ...]" >&2
  exit 1
fi

IP="$1"
shift || true

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CERT_DIR="$(cd "$HERE/.." && pwd)/certs"
mkdir -p "$CERT_DIR"

# SAN：IP 必填，额外的主机名/IP 追加
SAN="IP:${IP}"
for extra in "$@"; do
  if [[ "$extra" =~ ^[0-9.]+$ ]]; then
    SAN="${SAN},IP:${extra}"
  else
    SAN="${SAN},DNS:${extra}"
  fi
done

echo "[ssl] 生成自签证书：CN=${IP}  SAN=${SAN}"
openssl req -x509 -nodes -newkey rsa:2048 -sha256 -days 3650 \
  -keyout "$CERT_DIR/server.key" \
  -out "$CERT_DIR/server.crt" \
  -subj "/C=VN/O=Flyknit/OU=IT/CN=${IP}" \
  -addext "subjectAltName=${SAN}" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth" >/dev/null 2>&1

chmod 600 "$CERT_DIR/server.key"
chmod 644 "$CERT_DIR/server.crt"

echo "[ssl] 完成："
echo "      证书 $CERT_DIR/server.crt"
echo "      私钥 $CERT_DIR/server.key"
openssl x509 -in "$CERT_DIR/server.crt" -noout -subject -dates -ext subjectAltName | sed 's/^/      /'