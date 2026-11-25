#requires -Version 5.1
<#
.SYNOPSIS
  M3-07 防作弊（切屏记录 + 题目/选项乱序）冒烟测试。

.DESCRIPTION
  在开发环境验证防作弊两条主线，可重复执行：
    0) 重置冒烟环境（apps/api/scripts/m3-06-smoke-helpers.ts reset），并从
       apps/api/scripts/m3-07-smoke-helpers.ts 读写快照与任务开关
    1) 任务开关默认开启：shuffleQuestions / shuffleOptions = true
    2) 开考落库题序 / 选项序快照；同一份作答两次 session 顺序完全一致（幂等）
    3) 快照 = 种子洗牌结果，题序与 session 一致，选项 key 集合不变
    4) 切屏上报：单条 → 多条累计 switchCount，心跳带回同一次数
    5) 入参校验：空数组 / 21 条 / 非法 kind / 负时长 → 400
    6) 越权：他人上报 4037；员工端查记录 403
    7) 管理端：GET /exam-attempts/:id/events 明细 + 汇总；进度列表含 switchCount
    8) 交卷后上报 → 409 + 4035（不再接受切屏记录）
    9) 关闭两个开关 → 新开考按试卷原序（不洗牌），随后恢复开关

.PARAMETER Base
  API 根地址，默认 http://127.0.0.1:3000/api
#>
param(
  [string]$Base = 'http://127.0.0.1:3200/api/v1'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$apiDir = Join-Path $repoRoot 'apps\api'

$script:pass = 0
$script:fail = 0
$script:failures = @()

function Check {
  param([string]$Name, [bool]$Ok, [string]$Extra = '')
  if ($Ok) {
    $script:pass++
    Write-Host ("PASS  {0}{1}" -f $Name, $(if ($Extra) { " — $Extra" } else { '' })) -ForegroundColor Green
  } else {
    $script:fail++
    $script:failures += $Name
    Write-Host ("FAIL  {0}{1}" -f $Name, $(if ($Extra) { " — $Extra" } else { '' })) -ForegroundColor Red
  }
}

function Invoke-Api {
  param(
    [string]$Method,
    [string]$Path,
    [string]$Token,
    $Body
  )
  $headers = @{}
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $requestArgs = @{
    Method      = $Method
    Uri         = "$Base$Path"
    Headers     = $headers
    ContentType = 'application/json; charset=utf-8'
  }
  if ($null -ne $Body) { $requestArgs['Body'] = ([string](ConvertTo-Json -InputObject $Body -Depth 10 -Compress)) }
  try {
    $response = Invoke-WebRequest @requestArgs -UseBasicParsing
    $envelope = ($response.Content | ConvertFrom-Json)
    return [pscustomobject]@{
      Status   = [int]$response.StatusCode
      Data     = $envelope.data
      Envelope = $envelope
      Raw      = $response.Content
    }
  } catch {
    $status = 0
    $content = ''
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $content = $_.ErrorDetails.Message }
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
      if (-not $content) {
        try {
          $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
          $content = $reader.ReadToEnd()
          $reader.Close()
        } catch { $content = '' }
      }
    }
    $envelope = $(if ($content) { $content | ConvertFrom-Json } else { $null })
    return [pscustomobject]@{
      Status   = $status
      Data     = $(if ($envelope) { $envelope.data } else { $null })
      Envelope = $envelope
      Raw      = $content
    }
  }
}

function Login {
  param([string]$Username, [string]$Password)
  return Invoke-Api -Method 'POST' -Path '/auth/login' -Body @{ username = $Username; password = $Password }
}

function Get-ErrorCode {
  param($Response)
  if ($null -eq $Response) { return $null }
  if ($Response.Envelope -and $Response.Envelope.code) { return [int]$Response.Envelope.code }
  if ($Response.Raw) {
    $match = [regex]::Match($Response.Raw, '"code"\s*:\s*(\d+)')
    if ($match.Success) { return [int]$match.Groups[1].Value }
  }
  return $null
}

function Invoke-Helper {
  param([string[]]$HelperArgs)
  Push-Location $apiDir
  try {
    $raw = & npx tsx scripts/m3-07-smoke-helpers.ts @HelperArgs 2>&1 | Select-Object -Last 1
  } finally {
    Pop-Location
  }
  $parsed = $raw | ConvertFrom-Json
  if ($parsed.error) { throw "helper($($HelperArgs -join ' ')) 失败：$($parsed.error)" }
  return $parsed
}

Write-Host '=== M3-07 防作弊冒烟测试 ===' -ForegroundColor Cyan
Write-Host "API: $Base"

# ---------- 0. 凭据 + 重置 ----------
$script:seedText = Get-Content (Join-Path $apiDir 'prisma\seed.ts') -Raw -Encoding UTF8
$adminMatch = [regex]::Match($script:seedText, "username: 'admin', password: '([^']+)'")
if (-not $adminMatch.Success) { throw '无法从 seed.ts 提取 admin 初始密码' }
$adminPwd = $adminMatch.Groups[1].Value
$workerMatch = [regex]::Match($script:seedText, "WORKER_INIT_PASSWORD = '([^']+)'")
if (-not $workerMatch.Success) { throw '无法从 seed.ts 提取工人初始密码' }
$workerPwd = $workerMatch.Groups[1].Value

Push-Location $apiDir
try {
  $resetRaw = & npx tsx scripts/m3-06-smoke-helpers.ts reset 2>&1 | Select-Object -Last 1
} finally {
  Pop-Location
}
$reset = $resetRaw | ConvertFrom-Json
if ($reset.error) { throw "重置失败：$($reset.error)" }
$taskId = $reset.taskId
$questions = @($reset.questions)
Write-Host ("重置：删除作答 {0} 份；题目 {1} 道；任务 {2}" -f $reset.removedAttempts, $questions.Count, $reset.taskCode)

$admin = Login -Username 'admin' -Password $adminPwd
$tAdmin = $admin.Data.accessToken
if (-not $tAdmin) { $tAdmin = $admin.Data.token }
Check 'admin 登录成功' ($admin.Status -ge 200 -and $admin.Status -lt 300 -and [bool]$tAdmin) "status=$($admin.Status)"

$nv2 = Login -Username 'NV0002' -Password $workerPwd
$t2 = $nv2.Data.accessToken
Check 'NV0002 登录成功' ([bool]$t2) "status=$($nv2.Status)"

$nv3 = Login -Username 'NV0003' -Password $workerPwd
$t3 = $nv3.Data.accessToken
Check 'NV0003 登录成功' ([bool]$t3) "status=$($nv3.Status)"

# ---------- 1. 任务开关默认开启 ----------
$taskInfo = Invoke-Helper @('task', $taskId)
Check '任务乱序开关默认开启（题目 + 选项）' `
  ($taskInfo.task.shuffleQuestions -eq $true -and $taskInfo.task.shuffleOptions -eq $true) `
  "questions=$($taskInfo.task.shuffleQuestions) options=$($taskInfo.task.shuffleOptions)"

# ---------- 2. 开考 + 快照落库 + 顺序幂等 ----------
$open = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t2 -Body @{ taskId = $taskId }
$attemptId = $open.Data.id
if (-not $attemptId) { $attemptId = $open.Data.attemptId }
Check 'NV0002 开考成功' ($open.Status -ge 200 -and $open.Status -lt 300 -and [bool]$attemptId) "status=$($open.Status) id=$attemptId"

$s1 = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId" -Token $t2
$s2 = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId" -Token $t2
Check '续答接口返回 200' ($s1.Status -eq 200 -and $s2.Status -eq 200) "status=$($s1.Status)/$($s2.Status)"

$seq1 = (@($s1.Data.questions | ForEach-Object { $_.paperQuestionId }) -join ',')
$seq2 = (@($s2.Data.questions | ForEach-Object { $_.paperQuestionId }) -join ',')
Check '同一份作答两次 session 题目顺序一致（快照幂等）' ($seq1 -eq $seq2) "题数=$(@($s1.Data.questions).Count)"
Check 'session 返回 switchCount=0' ($s1.Data.switchCount -eq 0) "switchCount=$($s1.Data.switchCount)"

$orders = Invoke-Helper @('snapshot', $attemptId)
Check '题序快照行数 = 题数' (@($orders.orders).Count -eq @($s1.Data.questions).Count) `
  "快照=$(@($orders.orders).Count) 题数=$(@($s1.Data.questions).Count)"

$snapshotSeq = (@($orders.orders | Sort-Object sortOrder | ForEach-Object { $_.paperQuestionId }) -join ',')
Check 'session 题序 = 快照 sortOrder 顺序' ($seq1 -eq $snapshotSeq) "session=$seq1"

# ---------- 3. 快照 = 种子洗牌结果；选项集合不变 ----------
$expect = Invoke-Helper @('expect-orders', $attemptId)
Check '快照与洗牌算法重算结果一致（种子 = 任务|人|次数）' ($expect.matches -eq $true) "seed=$($expect.seed)"

$optionsOk = $true
$optionsDetail = @()
foreach ($question in @($s1.Data.questions)) {
  $row = @($orders.orders | Where-Object { $_.paperQuestionId -eq $question.paperQuestionId })[0]
  $actualKeys = @($question.options | ForEach-Object { $_.key })
  $origin = @($questions | Where-Object { $_.paperQuestionId -eq $question.paperQuestionId })[0]
  $originKeys = @($origin.allKeys)
  if (($actualKeys -join ',') -ne (@($originKeys) -join ',')) {
    # 顺序可以不同，但集合必须相同
    $sortedActual = (@($actualKeys | Sort-Object) -join ',')
    $sortedOrigin = (@($originKeys | Sort-Object) -join ',')
    $optionsDetail += "$($question.type):$($actualKeys -join '')"
    if ($sortedActual -ne $sortedOrigin) { $optionsOk = $false }
  }
  if ($row.optionKeys) {
    if (($actualKeys -join ',') -ne (@($row.optionKeys) -join ',')) { $optionsOk = $false }
  }
}
Check '选项顺序与快照一致，选项 key 集合不变' $optionsOk ("选项序列：" + ($optionsDetail -join ' | '))

$shuffledDiffers = (@($expect.expected | ForEach-Object { $_.paperQuestionId }) -join ',') -ne (@($expect.originalOrder) -join ',')
Write-Host ("信息  本次题序与试卷原序{0}（洗牌按种子，不作断言）" -f $(if ($shuffledDiffers) { '不同' } else { '相同' })) -ForegroundColor DarkGray

# ---------- 4. 切屏上报与累计 ----------
$report1 = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 `
  -Body @{ items = @(@{ kind = 'VISIBILITY_HIDDEN'; durationSeconds = 12 }) }
Check '切屏上报 1 条成功' ($report1.Status -ge 200 -and $report1.Status -lt 300 -and $report1.Data.acceptedCount -eq 1) `
  "status=$($report1.Status) accepted=$($report1.Data.acceptedCount) switchCount=$($report1.Data.switchCount)"
Check '累计 switchCount=1' ($report1.Data.switchCount -eq 1) "switchCount=$($report1.Data.switchCount)"

$report2 = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 `
  -Body @{ items = @(@{ kind = 'WINDOW_BLUR'; durationSeconds = 3 }) }
Check '第二次上报累计 switchCount=2' ($report2.Data.switchCount -eq 2) "switchCount=$($report2.Data.switchCount)"

$hb = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/heartbeat" -Token $t2 -Body @{}
Check '心跳带回 switchCount=2' ($hb.Status -ge 200 -and $hb.Status -lt 300 -and $hb.Data.switchCount -eq 2) "switchCount=$($hb.Data.switchCount)"

# ---------- 5. 入参校验 ----------
$empty = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 -Body @{ items = @() }
Check '空数组被拒（400）' ($empty.Status -eq 400) "status=$($empty.Status) code=$(Get-ErrorCode $empty)"

$many = @()
for ($i = 0; $i -lt 21; $i++) { $many += @{ kind = 'WINDOW_BLUR'; durationSeconds = 1 } }
$tooMany = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 -Body @{ items = $many }
Check '单次超过 20 条被拒（400）' ($tooMany.Status -eq 400) "status=$($tooMany.Status) code=$(Get-ErrorCode $tooMany)"

$badKind = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 `
  -Body @{ items = @(@{ kind = 'SCREENSHOT'; durationSeconds = 1 }) }
Check '非法事件类型被拒（400）' ($badKind.Status -eq 400) "status=$($badKind.Status) code=$(Get-ErrorCode $badKind)"

$badDuration = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 `
  -Body @{ items = @(@{ kind = 'WINDOW_BLUR'; durationSeconds = -5 }) }
Check '负时长被拒（400）' ($badDuration.Status -eq 400) "status=$($badDuration.Status) code=$(Get-ErrorCode $badDuration)"

# ---------- 6. 越权 ----------
$other = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t3 `
  -Body @{ items = @(@{ kind = 'WINDOW_BLUR'; durationSeconds = 1 }) }
Check '他人不能给本作答上报（403 + 4037）' ($other.Status -eq 403 -and (Get-ErrorCode $other) -eq 4037) `
  "status=$($other.Status) code=$(Get-ErrorCode $other)"

$selfRead = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId/events" -Token $t2
Check '员工端查切屏记录被拒（403）' ($selfRead.Status -eq 403) "status=$($selfRead.Status) code=$(Get-ErrorCode $selfRead)"

$anon = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId/events" -Token ''
Check '未登录查切屏记录被拒（401）' ($anon.Status -eq 401) "status=$($anon.Status)"

# ---------- 7. 管理端记录与进度 ----------
$events = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId/events" -Token $tAdmin
Check '管理端切屏记录可访问（exam:attempt:read）' ($events.Status -eq 200) "status=$($events.Status)"
Check '明细 2 条、汇总次数 2、单次最长 12 秒' `
  (@($events.Data.items).Count -eq 2 -and $events.Data.switchCount -eq 2 -and $events.Data.maxDurationSeconds -eq 12 -and $events.Data.totalCount -eq 2) `
  "条数=$(@($events.Data.items).Count) switchCount=$($events.Data.switchCount) max=$($events.Data.maxDurationSeconds)"
Check '明细按时间倒序（最新 WINDOW_BLUR 在前）' (@($events.Data.items)[0].kind -eq 'WINDOW_BLUR') `
  "first=$(@($events.Data.items)[0].kind)"

$progress = Invoke-Api -Method 'GET' -Path "/exam-attempts?taskId=$taskId&keyword=NV0002&pageSize=20" -Token $tAdmin
$row2 = @($progress.Data.items | Where-Object { $_.employeeNo -eq 'NV0002' })[0]
Check '进度列表含 switchCount=2' ($progress.Status -eq 200 -and $row2.switchCount -eq 2) `
  "status=$($progress.Status) switchCount=$($row2.switchCount)"

# ---------- 8. 交卷后不再接受 ----------
$submit = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/submit" -Token $t2 -Body @{}
Check 'NV0002 交卷成功' ($submit.Status -ge 200 -and $submit.Status -lt 300) "status=$($submit.Status)"

$afterSubmit = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/events" -Token $t2 `
  -Body @{ items = @(@{ kind = 'WINDOW_BLUR'; durationSeconds = 1 }) }
Check '交卷后上报被拒（409 + 4035）' `
  ($afterSubmit.Status -eq 409 -and (Get-ErrorCode $afterSubmit) -eq 4035) `
  "status=$($afterSubmit.Status) code=$(Get-ErrorCode $afterSubmit)"

$eventsAfter = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId/events" -Token $tAdmin
Check '交卷后仍可查看切屏记录' ($eventsAfter.Status -eq 200 -and @($eventsAfter.Data.items).Count -eq 2) `
  "条数=$(@($eventsAfter.Data.items).Count)"

# ---------- 9. 关闭开关 → 按原序 ----------
$off = Invoke-Helper @('toggle', $taskId, 'false', 'false')
Check '关闭题目 / 选项乱序' ($off.task.shuffleQuestions -eq $false -and $off.task.shuffleOptions -eq $false) `
  "questions=$($off.task.shuffleQuestions) options=$($off.task.shuffleOptions)"

$open3 = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t3 -Body @{ taskId = $taskId }
$attempt3 = $open3.Data.id
if (-not $attempt3) { $attempt3 = $open3.Data.attemptId }
Check 'NV0003 开考成功（关闭乱序后）' ($open3.Status -ge 200 -and $open3.Status -lt 300 -and [bool]$attempt3) `
  "status=$($open3.Status) id=$attempt3"

$expect3 = Invoke-Helper @('expect-orders', $attempt3)
$seq3 = (@($expect3.actual | Sort-Object sortOrder | ForEach-Object { $_.paperQuestionId }) -join ',')
$originSeq = (@($expect3.originalOrder) -join ',')
$noOptionOrder = @($expect3.actual | Where-Object { $_.optionKeys -ne $null }).Count -eq 0
Check '关闭开关后题序 = 试卷原序' ($seq3 -eq $originSeq) "actual=$seq3"
Check '关闭开关后不写选项序快照' $noOptionOrder "有选项序的题数=$(@($expect3.actual | Where-Object { $_.optionKeys -ne $null }).Count)"
Check '关闭开关后快照与算法重算一致' ($expect3.matches -eq $true) "seed=$($expect3.seed)"

$s3 = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attempt3" -Token $t3
Check 'session 题序 = 试卷原序（关闭乱序）' `
  ((@($s3.Data.questions | ForEach-Object { $_.paperQuestionId }) -join ',') -eq $originSeq) `
  "题数=$(@($s3.Data.questions).Count)"

$submit3 = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attempt3/submit" -Token $t3 -Body @{}
Check 'NV0003 交卷成功（不留在进行中）' ($submit3.Status -ge 200 -and $submit3.Status -lt 300) "status=$($submit3.Status)"

# 恢复开关，避免影响后续手工验证
$on = Invoke-Helper @('toggle', $taskId, 'true', 'true')
Check '恢复乱序开关' ($on.task.shuffleQuestions -eq $true -and $on.task.shuffleOptions -eq $true) `
  "questions=$($on.task.shuffleQuestions) options=$($on.task.shuffleOptions)"

Write-Host ''
Write-Host ("通过 {0} 项，失败 {1} 项" -f $script:pass, $script:fail) -ForegroundColor $(if ($script:fail -gt 0) { 'Red' } else { 'Green' })
if ($script:fail -gt 0) {
  Write-Host ("失败项：" + ($script:failures -join '；')) -ForegroundColor Red
  exit 1
}
exit 0