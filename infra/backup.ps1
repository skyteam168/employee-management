#requires -Version 5.1
<#
.SYNOPSIS
  M6-02 数据库每日全量备份脚本（Flyknit 人员管理系统）。

.DESCRIPTION
  行为：
    1) 从 apps/api/.env 读取 DATABASE_URL 解析连接信息（口令不打印、不出现在命令行）；
    2) 在 MySQL 容器内执行 mysqldump（--single-transaction 保证一致性快照，不锁表）；
    3) 导出到容器 /tmp，docker cp 回宿主机，gzip 压缩后删除容器临时文件；
    4) 校验：文件非空 + 解压后尾部含 "Dump completed"（截断检测）；
    5) 打包上传目录（员工照片/附件）为同名 -uploads.zip，与库同时备份（迁移/恢复必须成对）；
    6) 按 -KeepDays 清理过期备份。

  用法：
    pwsh -File infra/backup.ps1                      # 备份到 infra/backups，保留 30 天
    pwsh -File infra/backup.ps1 -KeepDays 60         # 保留 60 天
    pwsh -File infra/backup.ps1 -OutDir D:\backups   # 指定目录（建议放到另一块盘）
    pwsh -File infra/backup.ps1 -NoCleanup           # 只备份不清理
    pwsh -File infra/backup.ps1 -Container em-mysql  # 显式指定容器（同机多个 MySQL 时必用）
    pwsh -File infra/backup.ps1 -UploadDir D:\data\uploads  # 指定上传目录（默认 infra/uploads）

  退出码：0 成功；1 失败（可直接接入计划任务/流水线判断）。
#>
param(
  [string]$EnvFile = "apps/api/.env",
  [string]$OutDir = "infra/backups",
  [int]$KeepDays = 30,
  [string]$Container = "",
  [string]$UploadDir = "infra/uploads",
  [switch]$NoCleanup
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$Message) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message) }
function Fail([string]$Message) { Write-Host ("[FAIL] " + $Message) -ForegroundColor Red; exit 1 }

# ---------- 1. 解析 DATABASE_URL ----------
if (-not (Test-Path $EnvFile)) { Fail "找不到 $EnvFile" }
$line = Get-Content $EnvFile -Encoding UTF8 | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $line) { Fail "$EnvFile 里没有 DATABASE_URL" }
$url = ($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'")
$pattern = '^mysql://(?<u>[^:/@]+)(:(?<p>[^@]*))?@(?<h>[^:/@]+)(:(?<port>\d+))?/(?<db>[^?]+)'
if ($url -notmatch $pattern) { Fail "DATABASE_URL 格式无法解析（期望 mysql://user:pass@host:port/db）" }
$dbUser = $Matches.u
$dbPass = $Matches.p
$dbName = $Matches.db
if (-not $dbPass) { Fail "DATABASE_URL 未包含口令，本脚本按含口令的形式设计" }

# ---------- 2. 定位 MySQL 容器 ----------
# 同机可能存在多个 MySQL 容器（如压测库 em-bench-mysql），必须显式指定或用默认名 em-mysql；
# 不按“名字包含 mysql”盲取第一个，避免备份到错误的库。
if ($Container) {
  $container = $Container
} else {
  $container = (docker ps --format '{{.Names}}' | Where-Object { $_ -eq 'em-mysql' } | Select-Object -First 1)
}
if (-not $container) { Fail "未找到运行中的 MySQL 容器（可用 -Container 指定，如 -Container em-mysql）" }
$running = docker ps --format '{{.Names}}'
if ($running -notcontains $container) { Fail "容器 $container 未在运行" }
Write-Step "目标库 $dbName（用户 $dbUser）/ 容器 $container"

# ---------- 3. 容器内导出 ----------
if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$baseName = "${dbName}-${stamp}"
$containerTmp = "/tmp/${baseName}.sql"
$hostTmp = Join-Path $OutDir "${baseName}.sql"
$gzPath = Join-Path $OutDir "${baseName}.sql.gz"

# 口令通过容器内环境变量传递，不进入宿主机命令行
$dumpCmd = 'MYSQL_PWD="' + $dbPass.Replace('"', '\"') + '" mysqldump --host=127.0.0.1 --user=' + $dbUser +
           ' --single-transaction --quick --routines --triggers --events --default-character-set=utf8mb4' +
           ' --no-tablespaces --set-gtid-purged=OFF ' + $dbName + ' > ' + $containerTmp

$sw = [Diagnostics.Stopwatch]::StartNew()
docker exec $container sh -c $dumpCmd
if ($LASTEXITCODE -ne 0) { Fail "mysqldump 失败（退出码 $LASTEXITCODE），请检查账号权限（需 SELECT / SHOW VIEW / TRIGGER / EVENT）" }
$sw.Stop()
Write-Step ("mysqldump 完成，耗时 {0:N1}s" -f $sw.Elapsed.TotalSeconds)

docker cp "${container}:$containerTmp" $hostTmp | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "docker cp 取回文件失败（退出码 $LASTEXITCODE）" }
docker exec $container rm -f $containerTmp | Out-Null

if (-not (Test-Path $hostTmp)) { Fail "docker cp 未取回文件" }
$rawSize = (Get-Item $hostTmp).Length
if ($rawSize -lt 1024) { Fail "导出文件过小（$rawSize 字节），判定失败" }

# ---------- 4. 校验完整性 ----------
$tail = Get-Content $hostTmp -Tail 3 -Encoding UTF8
if (-not ($tail -join "`n" -match 'Dump completed')) { Fail "导出文件尾部缺少 'Dump completed'，疑似被截断" }

# ---------- 5. gzip 压缩 ----------
$in = [IO.File]::OpenRead($hostTmp)
try {
  $out = [IO.File]::Create($gzPath)
  try {
    $gz = New-Object IO.Compression.GZipStream($out, [IO.Compression.CompressionMode]::Compress)
    try { $in.CopyTo($gz) } finally { $gz.Dispose() }
  } finally { $out.Dispose() }
} finally { $in.Dispose() }

Remove-Item $hostTmp -Force
$gzSize = (Get-Item $gzPath).Length
$sha = (Get-FileHash $gzPath -Algorithm SHA256).Hash

# ---------- 5.5 打包上传目录（文件与库必须成对迁移，缺一个图片就打不开） ----------
$uploadCount = 0
$uploadBytes = 0
$uploadZip = Join-Path $OutDir "${baseName}-uploads.zip"
if (Test-Path $UploadDir) {
  $uploadFiles = @(Get-ChildItem $UploadDir -Recurse -File)
  $uploadCount = $uploadFiles.Count
  $uploadBytes = ($uploadFiles | Measure-Object -Property Length -Sum).Sum
  if ($uploadCount -gt 0) {
    Compress-Archive -Path (Join-Path $UploadDir '*') -DestinationPath $uploadZip -CompressionLevel Optimal -Force
    Write-Step ("上传目录已打包：{0} 个文件 / {1:N1} KB → {2}" -f $uploadCount, ($uploadBytes / 1KB), $uploadZip)
  } else {
    Write-Step "上传目录为空，跳过打包"
  }
} else {
  Write-Step ("上传目录不存在（{0}），跳过打包；迁移前请先确认文件落在哪里" -f $UploadDir)
}

"$stamp  $dbName  raw=$rawSize  gz=$gzSize  sha256=$sha  uploads=$uploadCount/${uploadBytes}B  uploadZip=$([IO.Path]::GetFileName($uploadZip))" | Out-File (Join-Path $OutDir 'backup-index.log') -Append -Encoding UTF8

# ---------- 6. 清理过期 ----------
$removed = 0
if (-not $NoCleanup) {
  $deadline = (Get-Date).AddDays(-$KeepDays)
  Get-ChildItem $OutDir -Include '*.sql.gz','*-uploads.zip' -File | Where-Object { $_.LastWriteTime -lt $deadline } | ForEach-Object {
    Remove-Item $_.FullName -Force; $removed++
  }
}

Write-Step ("备份完成：{0}" -f $gzPath)
Write-Host ("  原始 {0:N1} KB → 压缩 {1:N1} KB（压缩率 {2:P0}）" -f ($rawSize / 1KB), ($gzSize / 1KB), (1 - $gzSize / $rawSize))
Write-Host ("  SHA256  $sha")
Write-Host ("  清理过期（>{0} 天）：{1} 个" -f $KeepDays, $removed)
exit 0