#requires -Version 5.1
<#
.SYNOPSIS
  M3-05 作答端冒烟测试（设计文档第 5 步）。

.DESCRIPTION
  在开发环境跑通作答端 6 条主路径，可重复执行：
    0) 重置 T-2026-0002 上 NV0002 / NV0003 / NV0008 的作答记录（apps/api/scripts/m3-05-smoke-helpers.ts reset）
    1) 我的考试列表          GET  /exam-attempts/mine
    2) 开考 + 幂等           POST /exam-attempts
    3) 续答 + 答案落库       GET  /exam-attempts/{id} ・ PATCH /exam-attempts/{id}/answers
    4) 心跳校准              POST /exam-attempts/{id}/heartbeat
    5) 交卷（不回分数、交卷后封卷、拒写）  POST /exam-attempts/{id}/submit
    6) 管理端进度 + 越权      GET  /exam-attempts/progress ・ 员工无权限被拒
    7) 惰性超时 EXPIRED      （把 deadlineAt 改到过去后读取，答案仍保存 → 4035）

  依赖：API 已启动在 3200（默认 http://localhost:3200/api/v1），MySQL 可用。
  脚本不打印任何明文密码；密码从 prisma/seed.ts 现场提取。

.EXAMPLE
  pwsh -File scripts/smoke-exam-attempt-m3-05.ps1
  pwsh -File scripts/smoke-exam-attempt-m3-05.ps1 -Base http://localhost:3200/api/v1
#>
[CmdletBinding()]
param(
  [string]$Base = 'http://localhost:3200/api/v1',
  [string]$TaskCode = 'T-2026-0002'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$apiDir = Join-Path $repoRoot 'apps\api'

$script:pass = 0
$script:fail = 0
$failures = @()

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
  $params = @{
    Method      = $Method
    Uri         = "$Base$Path"
    Headers     = $headers
    ContentType = 'application/json; charset=utf-8'
  }
  if ($null -ne $Body) { $params['Body'] = ($Body | ConvertTo-Json -Depth 10 -Compress) }
  try {
    $response = Invoke-WebRequest @params -UseBasicParsing
    $json = $null
    try { $json = $response.Content | ConvertFrom-Json } catch { $json = $null }
    return [pscustomobject]@{ Status = [int]$response.StatusCode; Body = $json; Data = $json.data }
  } catch {
    # 4xx/5xx：优先按 UTF-8 读响应流（PS 5.1 的 ErrorDetails.Message 可能为空或编码错乱）
    $status = 0
    $text = $null
    $resp = $_.Exception.Response
    if ($resp) {
      try { $status = [int]$resp.StatusCode } catch { $status = 0 }
      try {
        $stream = $resp.GetResponseStream()
        if ($stream) {
          $reader = New-Object System.IO.StreamReader($stream, (New-Object System.Text.UTF8Encoding($false)))
          $text = $reader.ReadToEnd()
          $reader.Close()
        }
      } catch { $text = $null }
    }
    if (-not $text -and $_.ErrorDetails) { $text = [string]$_.ErrorDetails.Message }
    $json = $null
    if ($text) { try { $json = $text | ConvertFrom-Json } catch { $json = $null } }
    $data = if ($json) { $json.data } else { $null }
    return [pscustomobject]@{ Status = $status; Body = $json; Data = $data }
  }
}

function Get-SeedPassword {
  param([string]$Pattern, [string]$Label)
  $match = [regex]::Match($script:seedText, $Pattern)
  if (-not $match.Success) { throw "无法从 seed.ts 提取 $Label" }
  return $match.Groups[1].Value
}

function Login {
  param([string]$Username, [string]$Password)
  $result = Invoke-Api -Method 'POST' -Path '/auth/login' -Body @{ username = $Username; password = $Password }
  $token = if ($result.Data.accessToken) { $result.Data.accessToken } else { $result.Body.accessToken }
  return [pscustomobject]@{ Status = $result.Status; Token = $token }
}

function Build-Answer {
  param($Question)
  $answeredAt = (Get-Date).AddSeconds(-2).ToString('o')
  switch ($Question.type) {
    'SINGLE_CHOICE' { $json = @{ keys = @($Question.options[0].key) } }
    'TRUE_FALSE' { $json = @{ keys = @($Question.options[0].key) } }
    'MULTIPLE_CHOICE' { $json = @{ keys = @($Question.options[0].key, $Question.options[1].key) } }
    'FILL_BLANK' {
      $fillCount = if ($Question.fillCount) { $Question.fillCount } else { 1 }
      $fills = @()
      for ($i = 1; $i -le $fillCount; $i++) { $fills += "answer-$i" }
      $json = @{ fills = $fills }
    }
    'SHORT_ANSWER' { $json = @{ text = 'M3-05 冒烟脚本答案' } }
    default { return $null }
  }
  return [pscustomobject]@{
    paperQuestionId = $Question.paperQuestionId
    answeredAt      = $answeredAt
    answerJson      = ($json | ConvertTo-Json -Depth 6 -Compress)
  }
}

Write-Host '=== M3-05 作答端冒烟测试 ===' -ForegroundColor Cyan
Write-Host "API: $Base"

# ---------- 0. 前置：凭据 + 数据重置 ----------
$script:seedText = Get-Content (Join-Path $apiDir 'prisma\seed.ts') -Raw -Encoding UTF8
$adminPwd = Get-SeedPassword -Pattern "username: 'admin', password: '([^']+)'" -Label 'admin 初始凭据'
$workerPwd = Get-SeedPassword -Pattern "WORKER_INIT_PASSWORD = '([^']+)'" -Label '工人初始凭据'

Push-Location $apiDir
try {
  $resetRaw = & npx tsx scripts/m3-05-smoke-helpers.ts reset 2>&1 | Select-Object -Last 1
  $reset = $resetRaw | ConvertFrom-Json
  Check '重置测试作答记录' ($null -ne $reset.taskId) ("删除作答={0} 删除答案={1}" -f $reset.removedAttempts, $reset.removedAnswers)
} finally {
  Pop-Location
}

# ---------- 登录 ----------
$admin = Login -Username 'admin' -Password $adminPwd
Check 'admin 登录成功' ($admin.Status -ge 200 -and $admin.Status -lt 300 -and $admin.Token) "status=$($admin.Status)"
$nv2 = Login -Username 'NV0002' -Password $workerPwd
$nv3 = Login -Username 'NV0003' -Password $workerPwd
$nv8 = Login -Username 'NV0008' -Password $workerPwd
Check '参与人 NV0002 / NV0003 / NV0008 登录成功' ($nv2.Token -and $nv3.Token -and $nv8.Token) "status=$($nv2.Status)/$($nv3.Status)/$($nv8.Status)"

$t2 = $nv2.Token
$t3 = $nv3.Token
$t8 = $nv8.Token
$ta = $admin.Token

# ---------- 1. 我的考试 ----------
$mine = Invoke-Api -Method 'GET' -Path '/exam-attempts/mine' -Token $t2
Check '我的考试列表可访问' ($mine.Status -eq 200 -and $null -ne $mine.Data) "status=$($mine.Status)"
$target = $mine.Data | Where-Object { $_.taskCode -eq $TaskCode } | Select-Object -First 1
Check "列表含已发布任务 $TaskCode" ($null -ne $target)
Check '重置后状态为 NOT_STARTED' ($target.state -eq 'NOT_STARTED') "state=$($target.state)"
Check '未开考剩余秒数为 0' ($target.remainingSeconds -eq 0) "remaining=$($target.remainingSeconds)"
$taskId = $target.taskId

# ---------- 2. 开考 + 幂等 ----------
$open1 = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t2 -Body @{ taskId = $taskId }
$session = $open1.Data
Check '开考成功' ($open1.Status -eq 200 -or $open1.Status -eq 201) "status=$($open1.Status) code=$($open1.Body.code)"
Check '开考返回 IN_PROGRESS' ($session.status -eq 'IN_PROGRESS') "status=$($session.status)"
Check '题目快照有题' (($session.questions | Measure-Object).Count -gt 0) "题数=$(($session.questions | Measure-Object).Count)"
Check '剩余秒数 > 0' ($session.remainingSeconds -gt 0) "remaining=$($session.remainingSeconds)"
Check '新卷已存答案为空' (($session.answers | Measure-Object).Count -eq 0)
$rawOpen = $session | ConvertTo-Json -Depth 12 -Compress
Check '未下发 isCorrect' (-not $rawOpen.Contains('isCorrect'))
Check '未下发 fillAnswers / 参考答案' ((-not $rawOpen.Contains('fillAnswers')) -and (-not $rawOpen.Contains('answerZh')) -and (-not $rawOpen.Contains('answerVi')))

$open2 = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t2 -Body @{ taskId = $taskId }
Check '重复开考幂等' ($open2.Data.attemptId -eq $session.attemptId)
$attemptId = $session.attemptId

# ---------- 3. 续答 + 保存答案 ----------
$resumed = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId" -Token $t2
Check '续答可访问' ($resumed.Status -eq 200) "status=$($resumed.Status)"
$answerable = @($resumed.Data.questions | Where-Object { $_.type -ne 'PRACTICAL' })
Check '存在可作答题' ($answerable.Count -ge 2) "可答=$($answerable.Count)"

$save1 = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $t2 -Body @{ items = @((Build-Answer -Question $answerable[0])) }
Check '保存第一题答案' ($save1.Status -eq 200 -and $save1.Data.savedCount -eq 1) "saved=$($save1.Data.savedCount)"
$save2 = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $t2 -Body @{ items = @((Build-Answer -Question $answerable[1])) }
Check '保存第二题答案' ($save2.Data.savedCount -eq 1) "saved=$($save2.Data.savedCount)"
$stale = Build-Answer -Question $answerable[0]
$stale.answeredAt = (Get-Date).AddMinutes(-30).ToString('o')
$save3 = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $t2 -Body @{ items = @($stale) }
Check '旧 answeredAt 乱序补传被跳过' ($save3.Data.skippedCount -eq 1) "skipped=$($save3.Data.skippedCount)"
Check '已作答题数 = 2' ($save3.Data.answeredCount -eq 2) "answered=$($save3.Data.answeredCount)"

# 用「格式合法但不在本卷」的 UUID：DTO 校验通过后由服务端判定为 4038
$bad = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $t2 -Body @{ items = @(@{ paperQuestionId = [guid]::NewGuid().ToString(); answeredAt = (Get-Date).ToString('o'); answerJson = '{"keys":["A"]}' }) }
Check '非法题位 → 4038' ($bad.Body.code -eq 4038) "code=$($bad.Body.code)"

# ---------- 4. 心跳 ----------
$heartbeat = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/heartbeat" -Token $t2
Check '心跳可访问' ($heartbeat.Status -eq 201 -or $heartbeat.Status -eq 200) "status=$($heartbeat.Status)"
Check '心跳返回剩余秒数与状态' ($heartbeat.Data.remainingSeconds -gt 0 -and $heartbeat.Data.status -eq 'IN_PROGRESS') "remaining=$($heartbeat.Data.remainingSeconds)"
Check '心跳返回服务器时间' ($null -ne $heartbeat.Data.serverNow)

# ---------- 5. 越权 + 交卷 ----------
$other = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId" -Token $t3
Check '他人作答记录 → 4037' ($other.Body.code -eq 4037) "code=$($other.Body.code)"

$submit = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/submit" -Token $t2 -Body @{ items = @() }
Check '交卷成功' ($submit.Status -eq 200 -or $submit.Status -eq 201) "status=$($submit.Status)"
Check '交卷后状态 SUBMITTED' ($submit.Data.status -eq 'SUBMITTED') "status=$($submit.Data.status)"
Check '交卷不返回分数' ($submit.Data.scoreVisible -eq $false)
Check '交卷返回题目总数' ($submit.Data.questionCount -eq ($session.questions | Measure-Object).Count) "questionCount=$($submit.Data.questionCount)"

$afterSubmit = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attemptId" -Token $t2
Check '交卷后仍可读状态' ($afterSubmit.Status -eq 200 -and $afterSubmit.Data.status -eq 'SUBMITTED')
Check '交卷后不再下发题目' (($afterSubmit.Data.questions | Measure-Object).Count -eq 0) "题数=$(($afterSubmit.Data.questions | Measure-Object).Count)"
Check '交卷后不再下发答案' (($afterSubmit.Data.answers | Measure-Object).Count -eq 0)
$writeAfter = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $t2 -Body @{ items = @((Build-Answer -Question $answerable[0])) }
Check '交卷后拒写 → 4035' ($writeAfter.Body.code -eq 4035) "code=$($writeAfter.Body.code)"
$submitAgain = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/submit" -Token $t2 -Body @{ items = @() }
Check '重复交卷幂等' ($submitAgain.Data.status -eq 'SUBMITTED') "status=$($submitAgain.Data.status)"

# ---------- 6. 管理端进度 ----------
$progress = Invoke-Api -Method 'GET' -Path "/exam-attempts?taskId=$taskId&page=1&pageSize=20" -Token $ta
Check '管理端进度可访问' ($progress.Status -eq 200 -and $progress.Body.code -eq 0) "status=$($progress.Status)"
Check '进度指标卡有统计' ($progress.Data.summary.total -gt 0) ("total={0} submitted={1}" -f $progress.Data.summary.total, $progress.Data.summary.submitted)
$nv2Row = $progress.Data.items | Where-Object { $_.employeeNo -eq 'NV0002' } | Select-Object -First 1
Check 'NV0002 进度行为已交卷' ($nv2Row.status -eq 'SUBMITTED' -and $nv2Row.answeredCount -eq 2) "status=$($nv2Row.status) answered=$($nv2Row.answeredCount)"
$forbidden = Invoke-Api -Method 'GET' -Path "/exam-attempts?taskId=$taskId" -Token $t2
Check '员工无 exam:attempt:read → 拒绝' ($forbidden.Status -eq 403 -and $forbidden.Body.code -eq 1005) "status=$($forbidden.Status) code=$($forbidden.Body.code)"

# ---------- 7. 惰性超时 ----------
$open8 = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t8 -Body @{ taskId = $taskId }
Check 'NV0008 开考成功' ($open8.Status -eq 200 -or $open8.Status -eq 201) "status=$($open8.Status)"
$attempt8 = $open8.Data.attemptId
$q8 = @($open8.Data.questions | Where-Object { $_.type -ne 'PRACTICAL' })[0]
$save8 = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attempt8/answers" -Token $t8 -Body @{ items = @((Build-Answer -Question $q8)) }
Check '超时前答案已落库' ($save8.Data.savedCount -eq 1) "saved=$($save8.Data.savedCount)"

Push-Location $apiDir
try {
  & npx tsx scripts/m3-05-smoke-helpers.ts expire $attempt8 *> $null
} finally {
  Pop-Location
}
$expired = Invoke-Api -Method 'GET' -Path "/exam-attempts/$attempt8" -Token $t8
Check '超时后读取 → EXPIRED' ($expired.Data.status -eq 'EXPIRED') "status=$($expired.Data.status)"
Check '超时记录剩余秒数为 0' ($expired.Data.remainingSeconds -eq 0) "remaining=$($expired.Data.remainingSeconds)"
Check 'EXPIRED 的 submittedAt = deadlineAt' ($null -ne $expired.Data.deadlineAt)
$writeExpired = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attempt8/answers" -Token $t8 -Body @{ items = @((Build-Answer -Question $q8)) }
Check '超时后拒写 → 4035' ($writeExpired.Body.code -eq 4035) "code=$($writeExpired.Body.code)"

# ---------- 汇总 ----------
$total = $script:pass + $script:fail
Write-Host ''
Write-Host ("结果：PASS {0} / FAIL {1}（共 {2} 项）" -f $script:pass, $script:fail, $total) -ForegroundColor $(if ($script:fail -eq 0) { 'Green' } else { 'Red' })
if ($script:fail -gt 0) {
  Write-Host ("失败项：" + ($failures -join '、')) -ForegroundColor Red
  exit 1
}
Write-Host 'M3-05 作答端冒烟通过。' -ForegroundColor Green
exit 0