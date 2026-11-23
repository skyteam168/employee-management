# infra/setup-env.ps1
# Fill random 32-byte hex secrets into apps/api/.env when they are missing or invalid.
# No literal secrets are stored in this script or in the repository.
$ErrorActionPreference = 'Stop'
$envPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'apps\api\.env'

function New-Hex64 {
  $chars = '0123456789abcdef'
  -join (1..64 | ForEach-Object { $chars[(Get-Random -Maximum 16)] })
}

$lines = @(Get-Content $envPath)
$keys = @('JWT_SECRET', 'JWT_REFRESH_SECRET', 'FIELD_ENCRYPT_KEY')

foreach ($k in $keys) {
  $idx = -1
  for ($i = 0; $i -lt $lines.Count; $i++) {
    if ($lines[$i] -match ('^' + $k + '=')) { $idx = $i; break }
  }
  $value = ''
  if ($idx -ge 0) { $value = ($lines[$idx] -replace ('^' + $k + '='), '').Trim() }
  if ($value -notmatch '^[0-9a-f]{64}$') {
    $newLine = $k + '=' + (New-Hex64)
    if ($idx -ge 0) { $lines[$idx] = $newLine } else { $lines += $newLine }
    Write-Host ("regenerated " + $k)
  } else {
    Write-Host ("kept " + $k)
  }
}

[System.IO.File]::WriteAllLines($envPath, $lines, (New-Object System.Text.UTF8Encoding $false))
Write-Host 'env secrets ready'