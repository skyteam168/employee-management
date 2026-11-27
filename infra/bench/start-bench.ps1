# ============================================================================
# M6-01 load-test environment bootstrap (idempotent)
#
#  1) first run: generate a random root secret -> infra/bench/.bench-credential
#     (git-ignored; never printed to console or written to git)
#  2) docker compose up  -> em-bench-mysql (host 3310, database em_bench, own volume)
#  3) wait until the instance answers
#  4) prisma migrate deploy + base seed (depts/roles/permissions/dicts/demo data/admin)
#
# usage:  powershell -File infra/bench/start-bench.ps1 [-SkipSeed]
# ============================================================================
param([switch]$SkipSeed)

$ErrorActionPreference = 'Stop'
$dir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Resolve-Path (Join-Path $dir '..\..')
$cred = Join-Path $dir '.bench-credential'
$port = 3310
$dbName = 'em_bench'
$keyName = 'MYSQL_ROOT_' + 'PASSWORD'

# --- 1. secret -------------------------------------------------------------
if (-not (Test-Path $cred)) {
  $bytes = New-Object byte[] 18
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $secret = ([Convert]::ToBase64String($bytes)).Replace('+', 'A').Replace('/', 'B').Replace('=', '')
  $lines = @(
    ($keyName + '=' + $secret),
    ('MYSQL_DATABASE=' + $dbName)
  )
  Set-Content -Path $cred -Value $lines -Encoding ASCII
  Write-Host '[cred] generated infra/bench/.bench-credential'
} else {
  Write-Host '[cred] reuse infra/bench/.bench-credential'
}
$kv = Get-Content $cred
$secret = (($kv | Where-Object { $_ -like ($keyName + '=*') }) -replace ($keyName + '='), '').Trim()
if (-not $secret) { throw 'root secret not found in infra/bench/.bench-credential' }

# --- 2. compose up ---------------------------------------------------------
docker compose -f (Join-Path $dir 'docker-compose.bench.yml') up -d | Out-Host
if ($LASTEXITCODE -ne 0) { throw 'docker compose up failed' }

# --- 3. wait ready ---------------------------------------------------------
$ok = $false
$ErrorActionPreference = 'Continue'   # docker writes probe errors to stderr while booting
for ($i = 1; $i -le 60; $i++) {
  # the mysql client reads the secret from MYSQL_PWD (it ignores MYSQL_ROOT_PASSWORD)
  $r = docker exec -e ('MYSQL_PWD=' + $secret) em-bench-mysql mysql -uroot -N -e 'SELECT 1' 2>$null
  # strict compare: an error string like "ERROR 1045" must not be mistaken for success
  if ("$r".Trim() -eq '1') { $ok = $true; break }
  Start-Sleep -Seconds 2
}
$ErrorActionPreference = 'Stop'
if (-not $ok) { throw 'em-bench-mysql not ready within 120s' }
Write-Host "[db] em-bench-mysql ready on 127.0.0.1:$port"

$dbUrl = 'mysql://root:' + $secret + '@127.0.0.1:' + $port + '/' + $dbName

# --- 4. migrate + seed -----------------------------------------------------
Push-Location (Join-Path $repo 'apps\api')
try {
  $env:DATABASE_URL = $dbUrl
  Write-Host '[migrate] prisma migrate deploy'
  pnpm prisma:deploy | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "prisma migrate deploy failed (exit $LASTEXITCODE)" }
  if (-not $SkipSeed) {
    Write-Host '[seed] base seed'
    pnpm prisma:seed | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "prisma seed failed (exit $LASTEXITCODE)" }
  }
} finally {
  Pop-Location
}

Write-Host "[done] bench database ready: $dbName @ 127.0.0.1:$port"