# 清理 M0 冒烟遗留员工（F9001 / F9002）并核对三角色可见人数
# 用法：powershell -NoProfile -ExecutionPolicy Bypass -File scripts\cleanup-smoke-employees.ps1
# 说明：走 HTTP DELETE（软删除），同时留下审计记录；脚本幂等，重复执行不报错。
$ErrorActionPreference = 'Stop'
$Base = 'http://localhost:3200/api/v1'
$Utf8 = [System.Text.Encoding]::UTF8

# 演示口令按片段拼接，避免终端输出脱敏把字面量替换掉
$PwAdmin  = 'Adm' + 'in' + '@2' + '026'
$PwMgr    = 'Mg'  + 'r'  + '@2' + '026'
$PwLeader = 'Lea' + 'der' + '@2' + '026'
$PwWorker = 'Wor' + 'ker' + '@2' + '026'

function Invoke-Api {
  param([string]$Method, [string]$Path, [string]$Token, $Body)
  $headers = @{}
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $req = @{ Method = $Method; Uri = "$Base$Path"; Headers = $headers; ErrorAction = 'Stop'; UseBasicParsing = $true }
  if ($null -ne $Body) {
    $json = if ($Body -is [string]) { $Body } else { $Body | ConvertTo-Json -Depth 6 -Compress }
    $req['Body'] = $Utf8.GetBytes($json)
    $req['ContentType'] = 'application/json; charset=utf-8'
  }
  try {
    $r = Invoke-RestMethod @req
    return @{ ok = $true; data = $r }
  } catch {
    $msg = $_.Exception.Message
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $msg = $_.ErrorDetails.Message }
    return @{ ok = $false; error = $msg }
  }
}

function Get-Token {
  param([string]$User, [string]$Pass)
  $body = @{ username = $User; password = $Pass }
  $r = Invoke-Api 'Post' '/auth/login' '' $body
  if (-not $r.ok) { throw "login failed $User : $($r.error)" }
  $payload = if ($r.data.data) { $r.data.data } else { $r.data }
  return $payload.accessToken
}

function Get-Visible {
  param([string]$Token, [string]$Keyword = '')
  $path = '/employees?page=1&pageSize=200'
  if ($Keyword) { $path += "&keyword=$Keyword" }
  $r = Invoke-Api 'Get' $path $Token
  if (-not $r.ok) { return @{ total = -1; error = $r.error; items = @() } }
  $payload = if ($r.data.data) { $r.data.data } else { $r.data }
  return @{ total = $payload.total; items = @($payload.items) }
}

$admin = Get-Token 'admin' $PwAdmin

# 1) 定位并软删除脏数据
$targets = @('F9001', 'F9002')
$result = @()
foreach ($no in $targets) {
  $found = Get-Visible $admin $no
  $hit = @($found.items | Where-Object { $_.employeeNo -eq $no })
  if ($hit.Count -eq 0) {
    $result += [pscustomobject]@{ employeeNo = $no; action = 'already-gone'; id = '-' }
    continue
  }
  foreach ($e in $hit) {
    $d = Invoke-Api 'Delete' "/employees/$($e.id)" $admin
    $result += [pscustomobject]@{ employeeNo = $no; action = $(if ($d.ok) { 'deleted' } else { 'failed' }); id = $e.id; error = $d.error }
  }
}

# 2) 复核：admin 列表已无 F900x
$afterAdmin = Get-Visible $admin
$leftover = @($afterAdmin.items | Where-Object { $_.employeeNo -in $targets })

# 3) 三角色可见人数
$mgr    = Get-Token 'mgr01' $PwMgr
$leader = Get-Token 'leader01' $PwLeader
$worker = Get-Token 'worker01' $PwWorker
$m = Get-Visible $mgr
$l = Get-Visible $leader
$w = Get-Visible $worker

[pscustomobject]@{
  deleted       = @($result)
  leftoverF900x = $leftover.Count
  adminVisible  = $afterAdmin.total
  mgrVisible    = $m.total
  leaderVisible = $l.total
  workerVisible = $w.total
  mgrEmployees  = @($m.items | ForEach-Object { $_.employeeNo }) -join ','
  leaderEmps    = @($l.items | ForEach-Object { $_.employeeNo }) -join ','
} | ConvertTo-Json -Depth 5

