<#
.SYNOPSIS
  Flyknit 员工管理系统 —— 生产密钥生成 / 轮换（Windows PowerShell 版）

.DESCRIPTION
  生成 5 个 64 位十六进制（32 字节）密钥写入 infra/.env.prod：
    JWT_SECRET / JWT_REFRESH_SECRET / FIELD_ENCRYPT_KEY / WEBHOOK_SECRET_KEY / MCP_TOKEN_SECRET

  默认只补齐「缺失或仍是开发默认值」的密钥（首次部署用）；
  -Force 全部重新生成（轮换）。

  ⚠ 轮换顺序（顺序错了会丢数据可读性）：
    1) .\gen-secrets.ps1 -Force              生成新钥，旧文件备份为 .env.prod.bak.<时间戳>
    2) node apps/api/scripts/m6-30-4-rekey.mjs --old-env <备份> --new-env <新文件> [--apply]
                                            用新钥重加密库内密文
    3) 重建容器：infra\deploy.ps1 或 docker compose -f docker-compose.prod.yml up -d
    注意：第 2 步之前不要让新钥上线，否则 hr_employee.idCardNo /
         webhook_subscription.secretCipher 会解不开。

.EXAMPLE
  .\gen-secrets.ps1
  .\gen-secrets.ps1 -Force
  .\gen-secrets.ps1 -EnvFile D:\temp\.env.prod -Force
#>
[CmdletBinding()]
param(
  [string]$EnvFile = '',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

# $PSScriptRoot 在 param 默认值里可能取不到（旧版/嵌套调用），挪到函数体内解析
$scriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
if ([string]::IsNullOrEmpty($EnvFile)) { $EnvFile = Join-Path $scriptDir '.env.prod' }

if (-not (Test-Path -LiteralPath $EnvFile)) {
  Write-Host "✗ 找不到 $EnvFile" -ForegroundColor Red
  Write-Host "  先复制模板：Copy-Item '$scriptDir\.env.prod.example' '$scriptDir\.env.prod'"
  exit 1
}

# 密码学安全随机数：32 字节 → 64 位十六进制
function New-HexSecret {
  $bytes = New-Object 'byte[]' 32
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {
    $rng.GetBytes($bytes)
  } finally {
    $rng.Dispose()
  }
  return (-join ($bytes | ForEach-Object { $_.ToString('x2') }))
}

function Mask-Secret([string]$value) {
  if ([string]::IsNullOrEmpty($value)) { return '****' }
  if ($value.Length -le 10) { return '****' }
  return $value.Substring(0, 4) + '…' + $value.Substring($value.Length - 4)
}

# 现有值是否「够强」
function Test-Weak([string]$key, [string]$value) {
  if ([string]::IsNullOrWhiteSpace($value)) { return $true }
  if ($value -match 'em-dev|change-me|changeme|CHANGE_ME|example') { return $true }
  if ($key -in @('FIELD_ENCRYPT_KEY', 'WEBHOOK_SECRET_KEY')) {
    return -not ($value -match '^[0-9a-fA-F]{64}$')
  }
  return ($value.Length -lt 32)
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = "$EnvFile.bak.$stamp"
Copy-Item -LiteralPath $EnvFile -Destination $backup -Force
Write-Host "配置件：$EnvFile"
Write-Host "备份  ：$backup"
Write-Host ''

$lines = [System.Collections.Generic.List[string]]::new()
Get-Content -LiteralPath $EnvFile -Encoding UTF8 | ForEach-Object { $lines.Add($_) }

function Get-EnvValue([string]$key) {
  $m = $lines | Where-Object { $_ -match "^$([regex]::Escape($key))=" } | Select-Object -First 1
  if (-not $m) { return $null }
  return $m.Substring($m.IndexOf('=') + 1).Trim()
}

function Set-EnvValue([string]$key, [string]$value) {
  $found = $false
  for ($i = 0; $i -lt $lines.Count; $i += 1) {
    if ($lines[$i] -match "^$([regex]::Escape($key))=") {
      $lines[$i] = "$key=$value"
      $found = $true
      break
    }
  }
  if (-not $found) { $lines.Add("$key=$value") }
}

$keys = @('JWT_SECRET', 'JWT_REFRESH_SECRET', 'FIELD_ENCRYPT_KEY', 'WEBHOOK_SECRET_KEY', 'MCP_TOKEN_SECRET')
$rotated = @()

foreach ($key in $keys) {
  $cur = Get-EnvValue $key
  if ($Force -or (Test-Weak $key $cur)) {
    $new = New-HexSecret
    Set-EnvValue $key $new
    if ([string]::IsNullOrEmpty($cur)) {
      Write-Host ("  + {0} 已生成  {1}" -f $key, (Mask-Secret $new))
    } else {
      Write-Host ("  ~ {0} 已轮换  {1} → {2}" -f $key, (Mask-Secret $cur), (Mask-Secret $new))
    }
    $rotated += $key
  } else {
    Write-Host ("  = {0} 保持不变  {1}" -f $key, (Mask-Secret $cur))
  }
}

# 写回（UTF-8 无 BOM，保留原有注释行顺序）
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllLines($EnvFile, $lines, $utf8NoBom)

# Windows 上检查 ACL：不做强制改写（避免误伤文件访问权限），仅提示
try {
  $acl = Get-Acl -LiteralPath $EnvFile
  $wide = $acl.Access | Where-Object {
    $_.IdentityReference -match 'Everyone|Users|Authenticated Users' -and
    $_.FileSystemRights -match 'Read|FullControl|Modify'
  }
  if ($wide) {
    Write-Host "⚠ $EnvFile 对 Everyone/Users 可读，建议手工收紧为仅运维账号：" -ForegroundColor Yellow
    Write-Host "   icacls `"$EnvFile`" /inheritance:r /grant:r `"$($env:USERNAME):(F)`""
  }
} catch {
  Write-Host '（ACL 检查失败，跳过）' -ForegroundColor DarkGray
}

Write-Host ''
Write-Host "✓ 已写入 $EnvFile" -ForegroundColor Green

# 是否被 git 忽略
Push-Location (Split-Path $scriptDir -Parent)
try {
  git check-ignore -q $EnvFile 2>$null
  if ($LASTEXITCODE -ne 0) {
    Write-Host "⚠ 警告：$EnvFile 未被 .gitignore 忽略，禁止把密钥提交到 git" -ForegroundColor Red
  }
} catch {
  Write-Host '（未检测到 git，跳过忽略检查）' -ForegroundColor DarkGray
} finally {
  Pop-Location
}

if ($rotated | Where-Object { $_ -in @('FIELD_ENCRYPT_KEY', 'WEBHOOK_SECRET_KEY', 'JWT_SECRET') }) {
  Write-Host ''
  Write-Host '⚠ 本次轮换了加解密/签名相关密钥，按顺序完成：' -ForegroundColor Yellow
  Write-Host '   1) 重加密库内密文（先 dry-run，再 --apply）：'
  Write-Host "      node apps/api/scripts/m6-30-4-rekey.mjs --old-env `"$backup`" --new-env `"$EnvFile`""
  Write-Host '   2) 重建容器：infra\deploy.ps1'
  Write-Host '   3) 验证：docker inspect em-api --format "{{range .Config.Env}}{{println .}}{{end}}" | Select-String "JWT_SECRET|FIELD_ENCRYPT_KEY|WEBHOOK_SECRET_KEY|CORS_ORIGINS"'
  Write-Host '   4) 所有人需重新登录（旧 JWT 与 refresh token 已失效）'
}
Write-Host ''
Write-Host '提醒：CORS_ORIGINS 按实际前端地址填写（同源部署可留空=默认拒绝跨域），示例：'
Write-Host '      CORS_ORIGINS=https://192.168.1.20:443,http://192.168.1.20'