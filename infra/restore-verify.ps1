#requires -Version 5.1
<#
.SYNOPSIS
  M6-02 备份恢复演练：把 .sql.gz 恢复到一个临时 MySQL 实例，逐表比对行数，验证完销毁。

.DESCRIPTION
  为什么用临时实例而不是原地建库：
    正式库的应用账号 em_app 只有 employee_manager 的 DML 权限，没有 CREATE/DROP DATABASE；
    容器 root 是 MYSQL_RANDOM_ROOT_PASSWORD 随机口令。原地建库需 DBA 授权，
    而临时实例（本机已在的 mysql:8.0 镜像）能完整验证「备份可恢复 + 数据一致 + 恢复耗时」，
    且完全不触碰正式库。

  流程：
    1) 解析 apps/api/.env 的 DATABASE_URL 取源库连接信息（口令不打印）；
    2) docker run 起临时实例 em-restore-test（映射 3309，独立卷）；
    3) 等实例就绪；
    4) 解压备份 → 拷入临时实例 → 导入并计时（导入耗时即 RTO 实测值）；
    5) 逐表比对源库与恢复库 COUNT(*)（默认全部业务表）；
    6) 默认销毁临时实例（-KeepContainer 则保留供人工验证）。

  用法：
    pwsh -File infra/restore-verify.ps1 -BackupFile infra/backups/xxx.sql.gz
    pwsh -File infra/restore-verify.ps1 -BackupFile ... -KeepContainer
    pwsh -File infra/restore-verify.ps1 -BackupFile ... -Tables employee,user
    pwsh -File infra/restore-verify.ps1 -BackupFile ... -AppCheck    # 额外验登录与菜单接口

  -AppCheck 会做应用层验证（可选，推荐演练时加上）：
    在临时实例中把 admin 口令临时改为运行时随机口令（仅临时库，用完即毁），
    再接 DATABASE_URL 指向临时实例另起一个 API 实例（默认 3201），
    跑真实登录 + /meta/menus，证恢复后的库能被应用正常读写。正式库全程不动。

  退出码：0 = 全部表行数一致；1 = 有差异或执行失败。
#>
param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [string]$EnvFile = "apps/api/.env",
  [string]$Container = "em-restore-test",
  [int]$HostPort = 3309,
  [string[]]$Tables = @(),
  [switch]$KeepContainer,
  [switch]$AppCheck,
  [int]$AppCheckPort = 3201
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$Message) { Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $Message) }
function Fail([string]$Message) { Write-Host ("[FAIL] " + $Message) -ForegroundColor Red; exit 1 }

if (-not (Test-Path $BackupFile)) { Fail "找不到备份文件 $BackupFile" }

# ---------- 源库连接信息 ----------
$line = Get-Content $EnvFile -Encoding UTF8 | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' } | Select-Object -First 1
if (-not $line) { Fail "$EnvFile 里没有 DATABASE_URL" }
$url = ($line -replace '^\s*DATABASE_URL\s*=\s*', '').Trim().Trim('"').Trim("'")
if ($url -notmatch '^mysql://(?<u>[^:/@]+)(:(?<p>[^@]*))?@(?<h>[^:/@]+)(:(?<port>\d+))?/(?<db>[^?]+)') { Fail "DATABASE_URL 无法解析" }
$srcUser = $Matches.u
$srcPass = $Matches.p
$srcDb = $Matches.db

$srcContainer = (docker ps --format '{{.Names}}' | Where-Object { $_ -match 'mysql' -and $_ -ne $Container } | Select-Object -First 1)
if (-not $srcContainer) { Fail "未找到运行中的正式 MySQL 容器" }

function Invoke-SrcSql([string]$Sql) {
  $cmd = 'MYSQL_PWD=' + [char]39 + $srcPass + [char]39 + ' mysql -h127.0.0.1 -u' + $srcUser + ' --default-character-set=utf8mb4 -N -B ' + $srcDb + ' -e ' + [char]39 + ($Sql -replace "'", "'\''") + [char]39
  $out = docker exec $srcContainer sh -c $cmd
  if ($LASTEXITCODE -ne 0) { throw "源库查询失败：$Sql" }
  return $out
}

# ---------- 待比对表 ----------
if (-not $Tables -or $Tables.Count -eq 0) {
  $tableOut = Invoke-SrcSql "SELECT table_name FROM information_schema.tables WHERE table_schema='$srcDb' AND table_type='BASE TABLE' ORDER BY table_name"
  $Tables = @($tableOut | Where-Object { $_ -and $_.Trim() } | ForEach-Object { $_.Trim() })
}
if ($Tables.Count -eq 0) { Fail "源库 $srcDb 没有可比对的表" }
Write-Step ("源库 {0}（容器 {1}），待比对表 {2} 张" -f $srcDb, $srcContainer, $Tables.Count)

# ---------- 起临时实例 ----------
$tmpRootPwd = [Guid]::NewGuid().ToString('N').Substring(0, 16)
$existing = docker ps -a --format '{{.Names}}' | Where-Object { $_ -eq $Container }
if ($existing) {
  Write-Step "清理同名旧容器 $Container"
  docker rm -f $Container | Out-Null
}
Write-Step "启动临时实例 $Container（mysql:8.0，端口 $HostPort，不影响正式库）"
docker run -d --name $Container -p "${HostPort}:3306" -e "MYSQL_ROOT_PASSWORD=$tmpRootPwd" -e "MYSQL_ROOT_HOST=%" -e "MYSQL_DATABASE=$srcDb" mysql:8.0 | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "临时实例启动失败" }

function Invoke-TmpSql([string]$Sql, [string]$Db) {
  $dbArg = if ($Db) { ' ' + $Db } else { '' }
  $cmd = 'MYSQL_PWD=' + [char]39 + $tmpRootPwd + [char]39 + ' mysql -h127.0.0.1 -uroot -N -B --default-character-set=utf8mb4' + $dbArg + ' -e ' + [char]39 + ($Sql -replace "'", "'\''") + [char]39
  # 实例未就绪时 mysql 会把错误写到 stderr；PS 5.1 在 ErrorActionPreference=Stop 下会把原生程序 stderr 当成终止性错误，这里临时放宽
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $out = docker exec $Container sh -c $cmd 2>&1
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $prev }
  return @{ Out = $out; Code = $code }
}

Write-Step "等待实例就绪..."
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 1
  $r = Invoke-TmpSql 'SELECT 1' ''
  if ($r.Code -eq 0) { $ready = $true; break }
}
if (-not $ready) {
  docker logs --tail 20 $Container
  Fail "临时实例 60s 内未就绪"
}
Write-Step ("实例就绪（{0}s）" -f ($i + 1))

# ---------- 解压 ----------
$tmpDir = Join-Path (Get-Location).Path 'infra/backups/_restore-tmp'
New-Item -ItemType Directory -Path $tmpDir -Force | Out-Null
$sqlHost = Join-Path $tmpDir 'restore.sql'
Write-Step "解压备份..."
$inStream = [IO.File]::OpenRead((Resolve-Path $BackupFile))
try {
  $gz = New-Object IO.Compression.GZipStream($inStream, [IO.Compression.CompressionMode]::Decompress)
  try {
    $outStream = [IO.File]::Create($sqlHost)
    try { $gz.CopyTo($outStream) } finally { $outStream.Dispose() }
  } finally { $gz.Dispose() }
} finally { $inStream.Dispose() }
$sqlSize = (Get-Item $sqlHost).Length
Write-Step ("解压完成 {0:N1} MB" -f ($sqlSize / 1MB))

# ---------- 导入（计时 = RTO 实测） ----------
$containerSql = '/tmp/restore.sql'
docker cp $sqlHost "${Container}:$containerSql" | Out-Null
if ($LASTEXITCODE -ne 0) { Fail "备份文件拷入临时实例失败" }

Write-Step "导入中..."
$sw = [Diagnostics.Stopwatch]::StartNew()
$importCmd = 'MYSQL_PWD=' + [char]39 + $tmpRootPwd + [char]39 + ' mysql -h127.0.0.1 -uroot --default-character-set=utf8mb4 ' + $srcDb + ' < ' + $containerSql
$prevEap = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
try {
  docker exec $Container sh -c $importCmd
  $importExit = $LASTEXITCODE
} finally { $ErrorActionPreference = $prevEap }
$sw.Stop()
docker exec $Container rm -f $containerSql | Out-Null
if ($importExit -ne 0) { Fail "导入失败（退出码 $importExit）" }
$restoreSeconds = [Math]::Round($sw.Elapsed.TotalSeconds, 1)
Write-Step ("导入完成，耗时 {0}s（RTO 实测值）" -f $restoreSeconds)

# ---------- 行数比对 ----------
$rows = @()
$mismatch = @()
foreach ($table in $Tables) {
  $q = "SELECT COUNT(*) FROM ``$table``"
  $srcCount = [int](Invoke-SrcSql $q | Select-Object -First 1)
  $tmpRes = Invoke-TmpSql $q $srcDb
  $dstCount = if ($tmpRes.Code -eq 0) { [int]($tmpRes.Out | Select-Object -First 1) } else { -1 }
  $rows += [pscustomobject]@{ Table = $table; Source = $srcCount; Restored = $dstCount; Match = ($srcCount -eq $dstCount) }
  if ($srcCount -ne $dstCount) { $mismatch += $table }
}
$rows | Format-Table -AutoSize | Out-String | Write-Host

# ---------- 应用层验证（可选）----------
if ($AppCheck) {
  $repoRoot = (Get-Location).Path
  Write-Step "应用层验证：临时库上改 admin 口令（一次性），另起 API 实例连恢复库"

  $probePass = 'Restore' + [guid]::NewGuid().ToString('N').Substring(0, 10)
  Push-Location (Join-Path $repoRoot 'apps/api')
  try { $hash = (& node -e "console.log(require('bcryptjs').hashSync(process.argv[1],10))" $probePass) | Select-Object -Last 1 }
  finally { Pop-Location }
  if (-not $hash -or $hash.Trim() -notmatch '^\$2[aby]\$') { Fail "生成 bcrypt 口令失败" }
  $hash = $hash.Trim()

  $upd = Invoke-TmpSql ("UPDATE sys_user SET password='{0}', loginFailCount=0, lockedUntil=NULL, status=1 WHERE username='admin'" -f $hash) $srcDb
  if ($upd.Code -ne 0) { Fail "临时库覆盖 admin 口令失败：$($upd.Out)" }

  $tmpLog = Join-Path $repoRoot 'infra/backups/_restore-tmp'
  New-Item -ItemType Directory -Path $tmpLog -Force | Out-Null
  $outLog = Join-Path $tmpLog "appcheck-$AppCheckPort.out.log"
  $errLog = Join-Path $tmpLog "appcheck-$AppCheckPort.err.log"

  $oldDb = $env:DATABASE_URL; $oldPort = $env:PORT; $oldNodeEnv = $env:NODE_ENV
  $env:DATABASE_URL = "mysql://root:$tmpRootPwd@127.0.0.1:$HostPort/$srcDb"
  $env:PORT = "$AppCheckPort"
  $env:NODE_ENV = 'production'
  $proc = $null
  try {
    $proc = Start-Process -FilePath 'node' -ArgumentList 'dist/main.js' -WorkingDirectory (Join-Path $repoRoot 'apps/api') `
      -PassThru -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog
    $baseUrl = "http://127.0.0.1:$AppCheckPort"
    $ready2 = $false
    for ($j = 0; $j -lt 60; $j++) {
      Start-Sleep -Seconds 1
      try { $h = Invoke-RestMethod -Uri "$baseUrl/meta/health" -TimeoutSec 2; if ($h.code -eq 0) { $ready2 = $true; break } } catch { }
      if ($proc.HasExited) { break }
    }
    if (-not $ready2) {
      Get-Content $errLog -Tail 20 -ErrorAction SilentlyContinue | Write-Host
      Fail "恢复库上的 API 实例 60s 内未就绪（端口 $AppCheckPort）"
    }
    Write-Step "API 实例已就绪（$baseUrl，连临时实例 $Container）"

    $body = @{ username = 'admin'; password = $probePass } | ConvertTo-Json -Compress
    $login = Invoke-RestMethod -Uri "$baseUrl/api/v1/auth/login" -Method Post -Body $body -ContentType 'application/json' -TimeoutSec 20
    $token = $login.data.accessToken
    if (-not $token) { Fail "恢复库上的登录未返回 accessToken" }
    Write-Step "登录成功：admin（恢复库中的账号/角色数据可用）"

    $menus = Invoke-RestMethod -Uri "$baseUrl/api/v1/meta/menus" -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 20
    $menuCount = @($menus.data).Count
    if ($menuCount -lt 20) { Fail "菜单接口只返回 $menuCount 条，恢复库权限数据可能不完整" }
    Write-Step "菜单接口 /meta/menus 返回 $menuCount 条（恢复库权限数据可用）"
    $appCheckResult = "登录 OK / 菜单 $menuCount 条 / 端口 $AppCheckPort"
  } finally {
    if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
    $env:DATABASE_URL = $oldDb; $env:PORT = $oldPort; $env:NODE_ENV = $oldNodeEnv
  }
}

# ---------- 收尾 ----------
Remove-Item (Join-Path (Get-Location).Path 'infra/backups/_restore-tmp/restore.sql') -Force -ErrorAction SilentlyContinue
if (-not $KeepContainer) {
  docker rm -f $Container | Out-Null
  Write-Step "已销毁临时实例 $Container"
} else {
  Write-Step "已保留临时实例 $Container（端口 $HostPort，验证完请手动 docker rm -f）"
}

$totalRows = ($rows | Measure-Object -Property Source -Sum).Sum
Write-Host ""
Write-Host ("比对结果：{0} 张表 / 共 {1} 行；恢复耗时 {2}s" -f $rows.Count, $totalRows, $restoreSeconds)
if ($mismatch.Count -gt 0) {
  Write-Host ("不一致的表：{0}" -f ($mismatch -join ', ')) -ForegroundColor Red
  exit 1
}
if ($appCheckResult) { Write-Host ("应用层验证：{0}" -f $appCheckResult) }
Write-Host "全部表行数一致 ✅" -ForegroundColor Green
exit 0