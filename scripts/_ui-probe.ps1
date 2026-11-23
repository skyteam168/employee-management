# UI 验收探测账号辅助脚本：create / list / cleanup
# 用途：新增用户对话框的初始口令不能由 AI 代填，改用接口建号，再用前端验编辑/分配角色/删除
param(
  [ValidateSet('create','show','cleanup','assign')]
  [string]$Action = 'create'
)

$ErrorActionPreference = 'Stop'
$Base = 'http://localhost:3200/api/v1'
$Utf8 = [System.Text.Encoding]::UTF8

function Invoke-Api {
  param([string]$Method, [string]$Path, [string]$Token, $Body)
  $headers = @{}
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $args = @{ Method = $Method; Uri = "$Base$Path"; Headers = $headers; ErrorAction = 'Stop' }
  if ($null -ne $Body) {
    $json = if ($Body -is [string]) { $Body } else { $Body | ConvertTo-Json -Depth 6 -Compress }
    $args['Body'] = $Utf8.GetBytes($json)
    $args['ContentType'] = 'application/json; charset=utf-8'
  }
  try {
    $r = Invoke-RestMethod @args
    return @{ ok = $true; data = $r }
  } catch {
    $msg = $_.Exception.Message
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $msg = $_.ErrorDetails.Message }
    return @{ ok = $false; error = $msg }
  }
}

$login = Invoke-Api 'Post' '/auth/login' '' (@{ username = 'admin'; password = 'Admin@2026' })
if (-not $login.ok) { Write-Host "LOGIN FAIL: $($login.error)"; exit 1 }
$token = if ($login.data.data) { $login.data.data.accessToken } else { $login.data.accessToken }
if (-not $token) { Write-Host "LOGIN OK but no token: $($login.data | ConvertTo-Json -Depth 4)"; exit 1 }

switch ($Action) {
  'create' {
    $body = @{ username = 'ui_probe02'; password = 'Probe@2026'; displayName = 'UI 验收探测账号'; status = 1 }
    $r = Invoke-Api 'Post' '/users' $token $body
    if ($r.ok) { Write-Host "CREATE OK id=$($r.data.data.id)"; Write-Host ($r.data.data | ConvertTo-Json -Depth 5) }
    else { Write-Host "CREATE FAIL: $($r.error)" }
  }
  'show' {
    $r = Invoke-Api 'Get' '/users?page=1&pageSize=50' $token $null
    if ($r.ok) {
      $rows = $r.data.data.items
      if (-not $rows) { $rows = $r.data.data.list }
      $rows | Where-Object { $_.username -like 'ui_probe*' -or $_.username -like 'smoke*' } |
        ConvertTo-Json -Depth 5
      Write-Host "TOTAL=$($r.data.data.total)"
    } else { Write-Host "LIST FAIL: $($r.error)" }
  }
  'cleanup' {
    $r = Invoke-Api 'Get' '/users?page=1&pageSize=50' $token $null
    $rows = $r.data.data.items; if (-not $rows) { $rows = $r.data.data.list }
    foreach ($u in ($rows | Where-Object { $_.username -like 'ui_probe*' })) {
      $d = Invoke-Api 'Delete' "/users/$($u.id)" $token $null
      Write-Host "DELETE $($u.username) => $($d.ok)"
    }
  }
  'assign' {
    $r = Invoke-Api 'Get' '/users?page=1&pageSize=50' $token $null
    $rows = $r.data.data.items; if (-not $rows) { $rows = $r.data.data.list }
    $u = $rows | Where-Object { $_.username -eq 'ui_probe02' } | Select-Object -First 1
    if (-not $u) { Write-Host 'PROBE USER NOT FOUND'; exit 1 }
    $rr = Invoke-Api 'Get' '/roles' $token $null
    $roleRows = $rr.data.data.items; if (-not $roleRows) { $roleRows = $rr.data.data }
    $pick = $roleRows | Where-Object { $_.code -in @('EMPLOYEE', 'AUDITOR') }
    $ids = @($pick | ForEach-Object { $_.id })
    Write-Host ("ROLES=" + (($pick | ForEach-Object { $_.code }) -join ','))
    $a = Invoke-Api 'Post' "/users/$($u.id)/roles" $token @{ roleIds = $ids }
    if ($a.ok) { Write-Host ("ASSIGN OK roleIds=" + (@($a.data.data.roleIds) -join ',')) }
    else { Write-Host "ASSIGN FAIL: $($a.error)" }
  }
}
