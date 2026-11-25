#requires -Version 5.1
<#
.SYNOPSIS
  M3-06 判分与成绩发布冒烟测试。

.DESCRIPTION
  在开发环境跑通判分三条主路径，可重复执行：
    0) 重置 T-2026-0002 上 NV0002 / NV0003 的作答（apps/api/scripts/m3-06-smoke-helpers.ts reset），并取标准答案
    1) 员工按标准答案作答并交卷（NV0002）        POST /exam-attempts/:id/ ...
    2) 交卷即自动判分：客观题满分、主观题待评     GET  /exam-grades?taskId=
    3) 阅卷详情含标准答案与解析（考官权限）       GET  /exam-grades/:id
    4) 评分入参校验：越界 4042 / 客观题 4043 / 员工越权 403
    5) 部分评分仍待判分，评完即 GRADED 且总分正确 PUT  /exam-grades/:id/scores
    6) 发布前员工端不可见分数                     GET  /exam-attempts/mine
    7) 单份发布 + 重复发布 4045                   POST /exam-grades/:id/publish
    8) 发布后员工端可见分数、评分锁定              GET  /exam-attempts/mine、PUT scores
    9) 未判分不能发布 4044，按任务批量发布幂等     POST /exam-grades/publish

.PARAMETER Base
  API 根地址，默认 http://127.0.0.1:3000/api
#>
param(
  [string]$Base = 'http://127.0.0.1:3000/api'
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$apiDir = Join-Path $repoRoot 'apps\api'
$TaskCode = 'T-2026-0002'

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
    # PS 5.1 下异常响应流常已被消费，优先从 ErrorDetails 取 body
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

function Build-Answer {
  param($Question)
  $body = switch ($Question.type) {
    'SINGLE_CHOICE' { @{ keys = @($Question.keys[0]) } }
    'TRUE_FALSE' { @{ keys = @($Question.keys[0]) } }
    'MULTIPLE_CHOICE' { @{ keys = @($Question.keys) } }
    'FILL_BLANK' { @{ fills = @($Question.fills) } }
    'SHORT_ANSWER' { @{ text = 'M3-06 冒烟：发现异常先停机并上报班组长，按标准作业流程复检。' } }
    'PRACTICAL' { @{ text = 'M3-06 冒烟：检查设备 → 按 SOP 操作 → 自检 → 记录。' } }
    default { @{ text = 'M3-06 冒烟答案' } }
  }
  return [pscustomobject]@{
    paperQuestionId = $Question.paperQuestionId
    answeredAt      = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    answerJson      = ([string](ConvertTo-Json -InputObject $body -Depth 6 -Compress))
  }
}

Write-Host '=== M3-06 判分与成绩发布冒烟测试 ===' -ForegroundColor Cyan
Write-Host "API: $Base"

# ---------- 0. 凭据 + 数据重置 ----------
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
$questions = @($reset.questions)
Write-Host ("重置：删除作答 {0} 份 / 答案 {1} 条；题目 {2} 道（客观题合计 {3} 分，主观题 {4} 道 {5} 分），满分 {6} 及格 {7}" -f `
    $reset.removedAttempts, $reset.removedAnswers, $questions.Count, $reset.objectiveTotal, `
    $reset.subjectiveCount, $reset.subjectiveTotal, $reset.totalScore, $reset.passScore)

$admin = Login -Username 'admin' -Password $adminPwd
$tAdmin = $admin.Data.accessToken
if (-not $tAdmin) { $tAdmin = $admin.Data.token }
Check 'admin 登录成功' ($admin.Status -ge 200 -and $admin.Status -lt 300 -and [bool]$tAdmin) "status=$($admin.Status)"

$nv2 = Login -Username 'NV0002' -Password $workerPwd
$t2 = $nv2.Data.accessToken
if (-not $t2) { $t2 = $nv2.Data.token }
Check 'NV0002 登录成功' ([bool]$t2) "status=$($nv2.Status)"

$nv3 = Login -Username 'NV0003' -Password $workerPwd
$t3 = $nv3.Data.accessToken
if (-not $t3) { $t3 = $nv3.Data.token }
Check 'NV0003 登录成功' ([bool]$t3) "status=$($nv3.Status)"

# ---------- 1. 开考 + 全对作答 + 交卷 ----------
$open = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t2 -Body @{ taskId = $reset.taskId }
$attemptId = $open.Data.id
if (-not $attemptId) { $attemptId = $open.Data.attemptId }
Check 'NV0002 开考成功' ($open.Status -ge 200 -and $open.Status -lt 300 -and [bool]$attemptId) "status=$($open.Status) id=$attemptId"

$items = @()
foreach ($question in $questions) { $items += (Build-Answer -Question $question) }
$save = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $t2 -Body @{ items = $items }
Check '按标准答案一次性保存全部作答' ($save.Status -ge 200 -and $save.Status -lt 300) "status=$($save.Status) 题数=$($items.Count)"

$submit = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/submit" -Token $t2 -Body @{}
Check 'NV0002 交卷成功' ($submit.Status -ge 200 -and $submit.Status -lt 300) "status=$($submit.Status)"
$submitFields = ($submit.Data.PSObject.Properties.Name) -join ','
Check '交卷响应不泄露分数' ($submit.Data.scoreVisible -eq $false -and -not ($submitFields -match 'score[^V]') -and -not ($submitFields -match 'passed')) "字段：$submitFields"

# ---------- 2. 阅卷列表：交卷即自动判分 ----------
$list = Invoke-Api -Method 'GET' -Path "/exam-grades?taskId=$($reset.taskId)" -Token $tAdmin
Check '阅卷列表可访问（exam:attempt:read）' ($list.Status -eq 200) "status=$($list.Status)"
$row = @($list.Data.items | Where-Object { $_.attemptId -eq $attemptId }) | Select-Object -First 1
Check '列表包含该份作答' ([bool]$row) "total=$($list.Data.total)"
if ($row) {
  Check '客观题自动判分＝满分' ([double]$row.objectiveScore -eq [double]$reset.objectiveTotal) `
    "objectiveScore=$($row.objectiveScore) 预期=$($reset.objectiveTotal)"
  Check '主观题待评题数正确' ([int]$row.pendingManualCount -eq [int]$reset.subjectiveCount) `
    "pendingManual=$($row.pendingManualCount) 预期=$($reset.subjectiveCount)"
  Check '判分状态为待判分（PENDING）' ($row.gradingStatus -eq 'PENDING') "gradingStatus=$($row.gradingStatus)"
  Check '未判完不显示总分' ($null -eq $row.score) "score=$($row.score)"
}
Check '指标卡：已交卷 ≥ 1' ([int]$list.Data.summary.submittedCount -ge 1) "submitted=$($list.Data.summary.submittedCount)"
Check '指标卡：待判分 ≥ 1' ([int]$list.Data.summary.pendingCount -ge 1) "pending=$($list.Data.summary.pendingCount)"

$filtered = Invoke-Api -Method 'GET' -Path "/exam-grades?taskId=$($reset.taskId)&status=PENDING" -Token $tAdmin
Check '按判分状态筛选（PENDING）只含待判分' `
  (@($filtered.Data.items | Where-Object { $_.gradingStatus -ne 'PENDING' -or $_.publishedAt }).Count -eq 0) `
  "items=$(@($filtered.Data.items).Count)"

# ---------- 3. 阅卷详情 ----------
$detail = Invoke-Api -Method 'GET' -Path "/exam-grades/$attemptId" -Token $tAdmin
Check '阅卷详情可访问（exam:attempt:grade）' ($detail.Status -eq 200) "status=$($detail.Status)"
$dq = @($detail.Data.questions)
Check '详情题目数与试卷一致' ($dq.Count -eq $questions.Count) "detail=$($dq.Count) 试卷=$($questions.Count)"
$objectiveItems = @($dq | Where-Object { $_.type -in @('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK') })
$subjectiveItems = @($dq | Where-Object { $_.type -notin @('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK') })
Check '客观题全部拿到自动分（等值本题分值）' `
  (@($objectiveItems | Where-Object { [double]$_.gotScore -ne [double]$_.score }).Count -eq 0) `
  "题数=$($objectiveItems.Count)"
Check '主观题尚无分数' (@($subjectiveItems | Where-Object { $null -ne $_.gotScore }).Count -eq 0) "题数=$($subjectiveItems.Count)"
Check '详情含标准答案（教师侧数据）' `
  (@($dq | Where-Object {
        ($_.standardAnswer.keys -and @($_.standardAnswer.keys).Count -gt 0) -or
        ($_.standardAnswer.fills -and @($_.standardAnswer.fills).Count -gt 0) -or
        $_.standardAnswer.text
      }).Count -eq $dq.Count) "标准答案题数=$($dq.Count)"
Check '详情回填学员作答' (@($dq | Where-Object { $null -ne $_.answer }).Count -eq $dq.Count) "作答回填=$(@($dq | Where-Object { $null -ne $_.answer }).Count)"
Check '详情区分自动判分与人工评分' `
  (@($objectiveItems | Where-Object { $_.autoGraded -ne $true }).Count -eq 0) "autoGraded 题数=$($objectiveItems.Count)"

$forbidden = Invoke-Api -Method 'GET' -Path "/exam-grades/$attemptId" -Token $t2
Check '员工无阅卷权限：详情 403' ($forbidden.Status -eq 403) "status=$($forbidden.Status)"

# ---------- 4. 评分入参校验 ----------
$firstSubjective = $subjectiveItems | Select-Object -First 1
Check '试卷含主观题（后续评分用例前提）' ([bool]$firstSubjective) "主观题=$($subjectiveItems.Count)"

if ($firstSubjective) {
  $over = @{ items = @(@{ paperQuestionId = $firstSubjective.paperQuestionId; score = [double]$firstSubjective.score + 1 }) }
  $overRes = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptId/scores" -Token $tAdmin -Body $over
  Check '超出本题分值 → 4042' ((Get-ErrorCode $overRes) -eq 4042) "status=$($overRes.Status) code=$(Get-ErrorCode $overRes)"

  $negative = @{ items = @(@{ paperQuestionId = $firstSubjective.paperQuestionId; score = -1 }) }
  $negRes = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptId/scores" -Token $tAdmin -Body $negative
  Check '负分 → 400 校验失败' ($negRes.Status -eq 400) "status=$($negRes.Status) code=$(Get-ErrorCode $negRes)"

  if ($objectiveItems.Count -gt 0) {
    $onObjective = @{ items = @(@{ paperQuestionId = $objectiveItems[0].paperQuestionId; score = 0 }) }
    $objRes = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptId/scores" -Token $tAdmin -Body $onObjective
    Check '对客观题人工改分 → 4043' ((Get-ErrorCode $objRes) -eq 4043) "status=$($objRes.Status) code=$(Get-ErrorCode $objRes)"
  }
}

# ---------- 5. 部分评分 → 全部评分 ----------
$expectedManual = 0
$scoredCount = 0
foreach ($item in $subjectiveItems) {
  $half = [math]::Round([double]$item.score / 2, 2)
  $expectedManual += $half
  $scoredCount++
  $body = @{ items = @(@{ paperQuestionId = $item.paperQuestionId; score = $half; comment = "M3-06 冒烟评分 #$scoredCount" }) }
  $res = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptId/scores" -Token $tAdmin -Body $body
  if ($res.Status -lt 200 -or $res.Status -ge 300) {
    Check "第 $scoredCount 题评分保存失败" $false "status=$($res.Status) body=$($res.Raw)"
    break
  }
  if ($scoredCount -lt $subjectiveItems.Count) {
    Check "部分评分后仍待判分（已评 $scoredCount/$($subjectiveItems.Count)）" `
      ($res.Data.gradingStatus -eq 'PENDING' -and [int]$res.Data.pendingManualCount -eq ($subjectiveItems.Count - $scoredCount)) `
      "gradingStatus=$($res.Data.gradingStatus) pending=$($res.Data.pendingManualCount)"
  } else {
    $expectedTotal = [double]$reset.objectiveTotal + [double]$expectedManual
    Check '全部评完 → GRADED' ($res.Data.gradingStatus -eq 'GRADED' -and $res.Data.graded -eq $true) `
      "gradingStatus=$($res.Data.gradingStatus) pending=$($res.Data.pendingManualCount)"
    Check '总分＝客观题 + 人工分' ([double]$res.Data.score -eq [double]$expectedTotal) `
      "score=$($res.Data.score) 预期=$expectedTotal"
    $expectPassed = ([double]$expectedTotal -ge [double]$reset.passScore)
    Check '及格判定与及格线一致' ($res.Data.passed -eq $expectPassed) `
      "passed=$($res.Data.passed) 总分=$expectedTotal 及格线=$($reset.passScore)"
  }
}

# ---------- 6. 发布前员工端不可见 ----------
$mine = Invoke-Api -Method 'GET' -Path '/exam-attempts/mine' -Token $t2
$mineRow = @($mine.Data | Where-Object { $_.taskId -eq $reset.taskId }) | Select-Object -First 1
Check '发布前员工端 gradeVisible=false' ($mineRow.gradeVisible -eq $false) "gradeVisible=$($mineRow.gradeVisible)"
Check '发布前员工端 score=null' ($null -eq $mineRow.score) "score=$($mineRow.score)"

# ---------- 7. 单份发布 ----------
$pub = Invoke-Api -Method 'POST' -Path "/exam-grades/$attemptId/publish" -Token $tAdmin -Body @{}
Check '单份发布成功' ($pub.Status -ge 200 -and $pub.Status -lt 300 -and [int]$pub.Data.published -eq 1) `
  "status=$($pub.Status) published=$($pub.Data.published)"
$pubAgain = Invoke-Api -Method 'POST' -Path "/exam-grades/$attemptId/publish" -Token $tAdmin -Body @{}
Check '重复发布 → 4045' ((Get-ErrorCode $pubAgain) -eq 4045) "status=$($pubAgain.Status) code=$(Get-ErrorCode $pubAgain)"

# ---------- 8. 发布后：员工可见 + 评分锁定 ----------
$mine2 = Invoke-Api -Method 'GET' -Path '/exam-attempts/mine' -Token $t2
$mineRow2 = @($mine2.Data | Where-Object { $_.taskId -eq $reset.taskId }) | Select-Object -First 1
$expectedFinal = [double]$reset.objectiveTotal + [double]$expectedManual
Check '发布后员工端 gradeVisible=true' ($mineRow2.gradeVisible -eq $true) "gradeVisible=$($mineRow2.gradeVisible)"
Check '发布后员工端可见总分' ([double]$mineRow2.score -eq $expectedFinal) "score=$($mineRow2.score) 预期=$expectedFinal"
Check '发布后员工端可见及格结果' ($mineRow2.passed -eq ($expectedFinal -ge [double]$reset.passScore)) "passed=$($mineRow2.passed)"
Check '员工端不含标准答案字段' (-not ($mineRow2.PSObject.Properties.Name -contains 'standardAnswer')) ''

if ($firstSubjective) {
  $locked = @{ items = @(@{ paperQuestionId = $firstSubjective.paperQuestionId; score = 0 }) }
  $lockedRes = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptId/scores" -Token $tAdmin -Body $locked
  Check '发布后改分 → 4045' ((Get-ErrorCode $lockedRes) -eq 4045) "status=$($lockedRes.Status) code=$(Get-ErrorCode $lockedRes)"
}

# ---------- 9. 未判分不能发布 + 批量发布幂等 ----------
$open3 = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $t3 -Body @{ taskId = $reset.taskId }
$attempt3 = $open3.Data.id
if (-not $attempt3) { $attempt3 = $open3.Data.attemptId }
Check 'NV0003 开考成功' ([bool]$attempt3) "status=$($open3.Status) id=$attempt3"

$firstObjective = $objectiveItems | Select-Object -First 1
if ($firstObjective) {
  # 用合法但错误的选项作答（真正的错选项，不是不存在的键）
  $sourceQuestion = @($questions | Where-Object { $_.paperQuestionId -eq $firstObjective.paperQuestionId }) | Select-Object -First 1
  $wrongKey = @($sourceQuestion.allKeys | Where-Object { $sourceQuestion.keys -notcontains $_ }) | Select-Object -First 1
  if (-not $wrongKey) { $wrongKey = 'A' }
  $answerOne = @{ items = @(@{
        paperQuestionId = $firstObjective.paperQuestionId
        answeredAt      = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
        answerJson      = ([string](ConvertTo-Json -InputObject @{ keys = @($wrongKey) } -Compress))
      }) }
  $saveOne = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attempt3/answers" -Token $t3 -Body $answerOne
  Check 'NV0003 保存 1 题作答（错选项）' ($saveOne.Status -ge 200 -and $saveOne.Status -lt 300) "status=$($saveOne.Status) key=$wrongKey"
}
$submit3 = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attempt3/submit" -Token $t3 -Body @{}
Check 'NV0003 交卷成功' ($submit3.Status -ge 200 -and $submit3.Status -lt 300) "status=$($submit3.Status)"

if ($firstObjective) {
  $listAfter = Invoke-Api -Method 'GET' -Path "/exam-grades?taskId=$($reset.taskId)" -Token $tAdmin
  $row3 = @($listAfter.Data.items | Where-Object { $_.attemptId -eq $attempt3 }) | Select-Object -First 1
  Check '答错客观题得 0 分（NV0003）' ([double]$row3.objectiveScore -eq 0) "objectiveScore=$($row3.objectiveScore)"
}

$pubIncomplete = Invoke-Api -Method 'POST' -Path "/exam-grades/$attempt3/publish" -Token $tAdmin -Body @{}
Check '未判分就发布 → 4044' ((Get-ErrorCode $pubIncomplete) -eq 4044) "status=$($pubIncomplete.Status) code=$(Get-ErrorCode $pubIncomplete)"

$batch = Invoke-Api -Method 'POST' -Path '/exam-grades/publish' -Token $tAdmin -Body @{ taskId = $reset.taskId }
Check '按任务批量发布可访问' ($batch.Status -ge 200 -and $batch.Status -lt 300) "status=$($batch.Status)"
Check '批量发布跳过已发布 / 未判分' ([int]$batch.Data.published -eq 0 -and [int]$batch.Data.skipped -ge 1) `
  "published=$($batch.Data.published) skipped=$($batch.Data.skipped)"

$summaryFinal = Invoke-Api -Method 'GET' -Path "/exam-grades/summary?taskId=$($reset.taskId)" -Token $tAdmin
Check '指标卡：已发布 ≥ 1' ([int]$summaryFinal.Data.publishedCount -ge 1) "published=$($summaryFinal.Data.publishedCount)"
Check '指标卡：平均分与及格率在合理区间' `
  ([double]$summaryFinal.Data.avgScore -ge 0 -and [double]$summaryFinal.Data.avgScore -le [double]$reset.totalScore -and `
    [double]$summaryFinal.Data.passRate -ge 0 -and [double]$summaryFinal.Data.passRate -le 100) `
  "avg=$($summaryFinal.Data.avgScore) passRate=$($summaryFinal.Data.passRate)"

# ---------- 汇总 ----------
Write-Host ''
Write-Host ("结果：PASS {0} / FAIL {1}" -f $script:pass, $script:fail) -ForegroundColor $(if ($script:fail -eq 0) { 'Green' } else { 'Red' })
if ($script:fail -gt 0) {
  Write-Host '失败项：' -ForegroundColor Red
  $script:failures | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}
exit 0