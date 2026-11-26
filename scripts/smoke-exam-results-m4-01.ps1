#requires -Version 5.1
<#
.SYNOPSIS
  M4-01 成绩统计与导出冒烟测试。

.DESCRIPTION
  可重复执行（每次自造数据，不依赖历史作答）：
    0) 重置 T-2026-0002 上 NV0002 / NV0003 的作答（复用 m3-06 helper），提取初始密码
    1) 造两份已发布成绩：NV0002（主观题 0 分）、NV0003（主观题满分），分别发布
    2) 统计接口结构与口径：应考 / 实考 / 已发布 / 通过率 / 平均分 / 参考率
    3) 分布与趋势：分档合计、及格/不及格合计、趋势桶合计 = 已发布数
    4) 任务维度：publishedCount 与总体一致、排序按最近发布
    5) 参数校验：非法区间 4050、跨度上限 4050、不存在/越权任务 4005
    6) 权限：员工无 exam:result:read 403；班组长有 read 无 export
    7) 导出 CSV：编码 BOM、15 列、行数 = 已发布数 + 表头，表头随语言（zh/vi/en 不同）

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
$script:skip = 0

function Skip {
  param([string]$Name, [string]$Reason = '')
  $script:skip++
  Write-Host ("SKIP  {0}{1}" -f $Name, $(if ($Reason) { " — $Reason" } else { '' })) -ForegroundColor Yellow
}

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
    $envelope = $response.Content | ConvertFrom-Json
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

function Login {
  param([string]$Username, [string]$Password)
  return Invoke-Api -Method 'POST' -Path '/auth/login' -Body @{ username = $Username; password = $Password }
}

function Build-Answer {
  param($Question)
  $body = switch ($Question.type) {
    'SINGLE_CHOICE' { @{ keys = @($Question.keys[0]) } }
    'TRUE_FALSE' { @{ keys = @($Question.keys[0]) } }
    'MULTIPLE_CHOICE' { @{ keys = @($Question.keys) } }
    'FILL_BLANK' { @{ fills = @($Question.fills) } }
    'SHORT_ANSWER' { @{ text = 'M4-01 冒烟：发现异常先停机并上报班组长，按标准作业流程复检。' } }
    'PRACTICAL' { @{ text = 'M4-01 冒烟：检查设备 → 按 SOP 操作 → 自检 → 记录。' } }
    default { @{ text = 'M4-01 冒烟答案' } }
  }
  return [pscustomobject]@{
    paperQuestionId = $Question.paperQuestionId
    answeredAt      = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    answerJson      = ([string](ConvertTo-Json -InputObject $body -Depth 6 -Compress))
  }
}

# 造一份「已交卷 + 已判完 + 已发布」的成绩，返回 attemptId / score / passed
function New-PublishedResult {
  param(
    [string]$TaskId,
    [string]$WorkerToken,
    [string]$AdminToken,
    $Questions,
    [double]$ManualRatio,
    [string]$Label
  )
  $open = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Token $WorkerToken -Body @{ taskId = $TaskId }
  $attemptId = $open.Data.id
  if (-not $attemptId) { $attemptId = $open.Data.attemptId }
  Check "$Label 开考成功" ($open.Status -ge 200 -and $open.Status -lt 300 -and [bool]$attemptId) "status=$($open.Status)"
  if (-not $attemptId) { return $null }

  $items = @()
  foreach ($question in $Questions) { $items += (Build-Answer -Question $question) }
  $save = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Token $WorkerToken -Body @{ items = $items }
  Check "$Label 保存作答" ($save.Status -ge 200 -and $save.Status -lt 300) "status=$($save.Status)"
  $submit = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/submit" -Token $WorkerToken -Body @{}
  Check "$Label 交卷" ($submit.Status -ge 200 -and $submit.Status -lt 300) "status=$($submit.Status)"

  # 主观题按比例人工评分（0 或 1 → 0 分 / 满分）
  $detail = Invoke-Api -Method 'GET' -Path "/exam-grades/$attemptId" -Token $AdminToken
  $subjective = @($detail.Data.questions | Where-Object {
      $_.type -notin @('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK')
    })
  foreach ($item in $subjective) {
    $score = [math]::Round([double]$item.score * $ManualRatio, 2)
    $body = @{ items = @(@{ paperQuestionId = $item.paperQuestionId; score = $score; comment = "M4-01 冒烟评分 $Label" }) }
    $res = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptId/scores" -Token $AdminToken -Body $body
    if ($res.Status -lt 200 -or $res.Status -ge 300) {
      Check "$Label 主观题评分" $false "status=$($res.Status) body=$($res.Raw)"
      return $null
    }
  }
  Check "$Label 主观题评分完成（$($subjective.Count) 题 × $ManualRatio）" $true ""

  $pub = Invoke-Api -Method 'POST' -Path "/exam-grades/$attemptId/publish" -Token $AdminToken -Body @{}
  Check "$Label 发布成绩" ($pub.Status -ge 200 -and $pub.Status -lt 300 -and [int]$pub.Data.published -eq 1) `
    "status=$($pub.Status) published=$($pub.Data.published)"

  $row = Invoke-Api -Method 'GET' -Path "/exam-grades/$attemptId" -Token $AdminToken
  return [pscustomobject]@{
    attemptId = $attemptId
    score     = [double]$row.Data.score
    passed    = [bool]$row.Data.passed
  }
}

Write-Host '=== M4-01 成绩统计冒烟测试 ===' -ForegroundColor Cyan
Write-Host "API: $Base"

# ---------- 0. 凭据 + 数据重置 ----------
$script:seedText = Get-Content (Join-Path $apiDir 'prisma\seed.ts') -Raw -Encoding UTF8
$adminMatch = [regex]::Match($script:seedText, "username: 'admin', password: '([^']+)'")
if (-not $adminMatch.Success) { throw '无法从 seed.ts 提取 admin 初始密码' }
$adminPwd = $adminMatch.Groups[1].Value
$workerMatch = [regex]::Match($script:seedText, "WORKER_INIT_PASSWORD = '([^']+)'")
if (-not $workerMatch.Success) { throw '无法从 seed.ts 提取工人初始密码' }
$workerPwd = $workerMatch.Groups[1].Value
$mgrMatch = [regex]::Match($script:seedText, "username: 'mgr01', password: '([^']+)'")
if (-not $mgrMatch.Success) { throw '无法从 seed.ts 提取车间经理初始密码' }
$mgrPwd = $mgrMatch.Groups[1].Value
$empMatch = [regex]::Match($script:seedText, "username: 'worker01', password: '([^']+)'")
if (-not $empMatch.Success) { throw '无法从 seed.ts 提取普通员工初始密码' }
$empPwd = $empMatch.Groups[1].Value

Push-Location $apiDir
try {
  $resetRaw = & npx tsx scripts/m3-06-smoke-helpers.ts reset 2>&1 | Select-Object -Last 1
} finally {
  Pop-Location
}
$reset = $resetRaw | ConvertFrom-Json
if ($reset.error) { throw "重置失败：$($reset.error)" }
$questions = @($reset.questions)
$taskId = $reset.taskId
Write-Host ("重置：{0} 题（客观题 {1} 分 / 主观题 {2} 题 {3} 分），满分 {4} 及格 {5}" -f `
    $questions.Count, $reset.objectiveTotal, $reset.subjectiveCount, $reset.subjectiveTotal, $reset.totalScore, $reset.passScore)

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

# 账号密码可能因历史 seed 版本不同，按候选依次尝试（不改库、不重置用户密码）
function Login-Any {
  param([string]$Username, [string[]]$Passwords)
  foreach ($pwd in $Passwords) {
    if (-not $pwd) { continue }
    $res = Login -Username $Username -Password $pwd
    if ($res.Status -ge 200 -and $res.Status -lt 300) {
      $token = $res.Data.accessToken
      if (-not $token) { $token = $res.Data.token }
      if ($token) { return [pscustomobject]@{ Status = $res.Status; Token = $token } }
    }
  }
  return [pscustomobject]@{ Status = 401; Token = $null }
}

$mgr = Login-Any -Username 'mgr01' -Passwords @($mgrPwd, $workerPwd, $adminPwd)
$tMgr = $mgr.Token
if ($tMgr) { Check 'mgr01（车间经理）登录成功' $true "status=$($mgr.Status)" }
else { Skip 'mgr01（车间经理）登录成功' '数据库中该账号密码与 seed 不同，权限用例跳过（可用 admin 重置后重跑）' }

$emp = Login-Any -Username 'worker01' -Passwords @($empPwd, $workerPwd, $adminPwd)
$tEmp = $emp.Token
if ($tEmp) { Check 'worker01（普通员工）登录成功' $true "status=$($emp.Status)" }
else { Skip 'worker01（普通员工）登录成功' '数据库中该账号密码与 seed 不同，权限用例跳过' }

# ---------- 1. 造两份已发布成绩 ----------
$r2 = New-PublishedResult -TaskId $taskId -WorkerToken $t2 -AdminToken $tAdmin -Questions $questions -ManualRatio 0 -Label 'NV0002'
$r3 = New-PublishedResult -TaskId $taskId -WorkerToken $t3 -AdminToken $tAdmin -Questions $questions -ManualRatio 1 -Label 'NV0003'
if (-not $r2 -or -not $r3) {
  Write-Host '造数失败，后续统计用例无法进行' -ForegroundColor Red
  exit 1
}
$expectedPublished = 2
$expectedAvgScore = [math]::Round(($r2.score + $r3.score) / 2, 2)
$expectedPassed = @(@($r2, $r3) | Where-Object { $_.passed }).Count
$expectedPassRate = [math]::Round($expectedPassed / 2 * 100, 2)
$today = (Get-Date).ToString('yyyy-MM-dd')
Write-Host ("造数：NV0002={0} 分（{1}） / NV0003={2} 分（{3}）；期望平均 {4}、通过率 {5}%" -f `
    $r2.score, $(if ($r2.passed) { '及格' } else { '不及格' }), $r3.score, $(if ($r3.passed) { '及格' } else { '不及格' }), $expectedAvgScore, $expectedPassRate)

# ---------- 2. 统计结构与口径 ----------
$summaryRes = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=$today&to=$today&taskId=$taskId" -Token $tAdmin
Check '统计接口可访问（exam:result:read）' ($summaryRes.Status -eq 200) "status=$($summaryRes.Status)"
$summary = $summaryRes.Data
Check '返回含 range / kpi / distribution / trend / byTask' `
  ([bool]($summary.range -and $summary.kpi -and $summary.distribution -and $summary.trend -and $summary.byTask)) ''

if ($summary) {
  Check '区间回显为请求值' ($summary.range.from -eq $today -and $summary.range.to -eq $today) "range=$($summary.range.from)~$($summary.range.to)"
  Check '单日区间自动按日粒度' ($summary.range.granularity -eq 'day') "granularity=$($summary.range.granularity)"
  Check '已发布成绩数 = 造数份数' ([int]$summary.kpi.publishedCount -eq $expectedPublished) "published=$($summary.kpi.publishedCount)"
  Check '应考人数 ≥ 已发布人数' ([int]$summary.kpi.participantCount -ge $expectedPublished) "participant=$($summary.kpi.participantCount)"
  Check '实考人数 ≥ 已发布人数' ([int]$summary.kpi.attemptedCount -ge $expectedPublished) "attempted=$($summary.kpi.attemptedCount)"
  Check '作答人次 ≥ 2' ([int]$summary.kpi.attemptCount -ge 2) "attemptCount=$($summary.kpi.attemptCount)"
  Check '参考率 = 实考 ÷ 应考（两位小数）' `
    ([double]$summary.kpi.attendanceRate -eq [math]::Round([double]$summary.kpi.attemptedCount / [double]$summary.kpi.participantCount * 100, 2)) `
    "attendance=$($summary.kpi.attendanceRate)%"
  Check '通过率与造数一致' ([double]$summary.kpi.passRate -eq $expectedPassRate) "passRate=$($summary.kpi.passRate)% 预期=$expectedPassRate%"
  Check '平均分与造数一致' ([double]$summary.kpi.avgScore -eq $expectedAvgScore) "avgScore=$($summary.kpi.avgScore) 预期=$expectedAvgScore"
  Check '最高分 / 最低分取自样本' `
    ([double]$summary.kpi.maxScore -eq [math]::Max($r2.score, $r3.score) -and [double]$summary.kpi.minScore -eq [math]::Min($r2.score, $r3.score)) `
    "max=$($summary.kpi.maxScore) min=$($summary.kpi.minScore)"
  Check '待发布数不计入已发布（本次全部已发布 → 0）' ([int]$summary.kpi.pendingPublishCount -eq 0) "pendingPublish=$($summary.kpi.pendingPublishCount)"

  $buckets = @($summary.distribution.scoreRate)
  Check '得分率分布为 5 档固定顺序' `
    (($buckets | ForEach-Object { $_.bucket }) -join ',' -eq 'lt60,b60,b70,b80,b90') "buckets=$((($buckets | ForEach-Object { $_.bucket }) -join ','))"
  Check '分档合计 = 已发布数' ((@($buckets | ForEach-Object { [int]$_.count }) | Measure-Object -Sum).Sum -eq $expectedPublished) `
    "合计=$((@($buckets | ForEach-Object { [int]$_.count }) | Measure-Object -Sum).Sum)"
  Check '及格 / 不及格合计 = 已发布数' `
    ([int]$summary.distribution.pass.passed -eq $expectedPassed -and [int]$summary.distribution.pass.failed -eq ($expectedPublished - $expectedPassed)) `
    "passed=$($summary.distribution.pass.passed) failed=$($summary.distribution.pass.failed)"

  $trend = @($summary.trend)
  Check '趋势按日只有 1 个桶（今天）' ($trend.Count -eq 1 -and $trend[0].bucket -eq $today) "桶=$($trend.Count)"
  Check '趋势桶内已发布数 = 已发布总数' `
    ((@($trend | ForEach-Object { [int]$_.publishedCount }) | Measure-Object -Sum).Sum -eq $expectedPublished) ''
  Check '趋势桶内通过率与 KPI 一致' ([double]$trend[0].passRate -eq $expectedPassRate) "trendPassRate=$($trend[0].passRate)"

  $taskRow = @($summary.byTask | Where-Object { $_.taskId -eq $taskId }) | Select-Object -First 1
  Check '任务维度含该任务' ([bool]$taskRow) "byTask=$(@($summary.byTask).Count)"
  if ($taskRow) {
    Check '任务维度已发布数 = 2' ([int]$taskRow.publishedCount -eq $expectedPublished) "published=$($taskRow.publishedCount)"
    Check '任务维度平均分 = 总体平均分' ([double]$taskRow.avgScore -eq $expectedAvgScore) "avg=$($taskRow.avgScore)"
    Check '任务维度通过率 = 总体通过率' ([double]$taskRow.passRate -eq $expectedPassRate) "passRate=$($taskRow.passRate)"
    Check '任务维度带试卷编号与满分' ([bool]$taskRow.paperCode -and [double]$taskRow.totalScore -gt 0) `
      "paper=$($taskRow.paperCode) total=$($taskRow.totalScore)"
    Check '任务维度有最近发布时间' ([bool]$taskRow.lastPublishedAt) "lastPublishedAt=$($taskRow.lastPublishedAt)"
  }
}

# ---------- 3. 区间与粒度 ----------
$weekRes = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=$today&to=$today&taskId=$taskId&granularity=week" -Token $tAdmin
Check '显式按周粒度生效' ($weekRes.Status -eq 200 -and $weekRes.Data.range.granularity -eq 'week') "status=$($weekRes.Status)"
Check '按周桶键为 ISO 周（含 -W）' (@($weekRes.Data.trend | Where-Object { $_.bucket -match '^\d{4}-W\d{2}$' }).Count -eq @($weekRes.Data.trend).Count) `
  "桶=$((@($weekRes.Data.trend | ForEach-Object { $_.bucket })) -join ',')"

$defaultRes = Invoke-Api -Method 'GET' -Path '/exam-results/summary' -Token $tAdmin
Check '不传区间默认近 90 天且可用' ($defaultRes.Status -eq 200 -and [bool]$defaultRes.Data.range.from) `
  "range=$($defaultRes.Data.range.from)~$($defaultRes.Data.range.to) 粒度=$($defaultRes.Data.range.granularity)"

$badRange = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=2026-12-31&to=2026-01-01" -Token $tAdmin
Check '起止倒置 → 4050' ((Get-ErrorCode $badRange) -eq 4050) "status=$($badRange.Status) code=$(Get-ErrorCode $badRange)"

$tooWide = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=2024-01-01&to=2026-01-01" -Token $tAdmin
Check '跨度超 366 天 → 4050' ((Get-ErrorCode $tooWide) -eq 4050) "status=$($tooWide.Status) code=$(Get-ErrorCode $tooWide)"

$badUuid = Invoke-Api -Method 'GET' -Path "/exam-results/summary?taskId=not-a-uuid" -Token $tAdmin
Check 'taskId 非法格式 → 400 校验失败' ($badUuid.Status -eq 400) "status=$($badUuid.Status)"

$ghostTask = Invoke-Api -Method 'GET' -Path "/exam-results/summary?taskId=00000000-0000-4000-8000-000000000000" -Token $tAdmin
Check '不存在的任务 → 4005' ((Get-ErrorCode $ghostTask) -eq 4005) "status=$($ghostTask.Status) code=$(Get-ErrorCode $ghostTask)"

# ---------- 4. 权限 ----------
$anon = Invoke-Api -Method 'GET' -Path '/exam-results/summary' -Token $null
Check '未登录 → 401' ($anon.Status -eq 401) "status=$($anon.Status)"

if ($tEmp) {
  $empRes = Invoke-Api -Method 'GET' -Path '/exam-results/summary' -Token $tEmp
  Check '普通员工无 exam:result:read → 403' ($empRes.Status -eq 403) "status=$($empRes.Status)"

  $empExport = Invoke-Api -Method 'GET' -Path "/exam-results/export?from=$today&to=$today" -Token $tEmp
  Check '普通员工导出 → 403' ($empExport.Status -eq 403) "status=$($empExport.Status)"
} else {
  Skip '普通员工无 exam:result:read → 403' '缺少员工 token'
  Skip '普通员工导出 → 403' '缺少员工 token'
}

if ($tMgr) {
  $mgrRes = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=$today&to=$today" -Token $tMgr
  Check '车间经理有 exam:result:read → 200' ($mgrRes.Status -eq 200) "status=$($mgrRes.Status)"
  Check '车间经理只看到范围内数据（已发布数 ≤ 全量）' ([int]$mgrRes.Data.kpi.publishedCount -le $expectedPublished) `
    "published=$($mgrRes.Data.kpi.publishedCount)"

  $mgrExport = Invoke-Api -Method 'GET' -Path "/exam-results/export?from=$today&to=$today" -Token $tMgr
  Check '车间经理无 exam:result:export → 403' ($mgrExport.Status -eq 403) "status=$($mgrExport.Status)"

  $mgrTask = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=$today&to=$today&taskId=$taskId" -Token $tMgr
  Check '范围内任务可被统计（任务可见性与作答范围一致）' ($mgrTask.Status -eq 200) "status=$($mgrTask.Status)"
} else {
  Skip '车间经理权限用例（3 项）' '缺少车间经理 token'
}

# ---------- 5. 导出 CSV ----------
function Get-ExportText {
  param([string]$Lang)
  $headers = @{ Authorization = "Bearer $tAdmin" }
  $res = Invoke-WebRequest -Method 'GET' -Uri "$Base/exam-results/export?from=$today&to=$today&taskId=$taskId&lang=$Lang" `
    -Headers $headers -UseBasicParsing
  return [pscustomobject]@{
    Status      = [int]$res.StatusCode
    ContentType = [string]$res.Headers['Content-Type']
    Disposition = [string]$res.Headers['Content-Disposition']
    Text        = [string]$res.Content
  }
}

$zh = Get-ExportText -Lang 'zh-CN'
Check '导出接口 200 且为 text/csv' ($zh.Status -eq 200 -and $zh.ContentType -like 'text/csv*') "status=$($zh.Status) type=$($zh.ContentType)"
Check '导出带 BOM（Excel 直开不乱码）' ($zh.Text.Length -gt 0 -and [int][char]$zh.Text[0] -eq 65279) "首字符码=$(if ($zh.Text.Length) { [int][char]$zh.Text[0] })"
Check '导出为附件下载' ($zh.Disposition -like 'attachment*') "disposition=$($zh.Disposition)"

$zhLines = @($zh.Text.TrimEnd("`r", "`n") -split "`r`n")
Check '导出行数 = 已发布数 + 表头' ($zhLines.Count -eq ($expectedPublished + 1)) "行数=$($zhLines.Count)"
Check '表头 15 列' (($zhLines[0] -split ',').Count -eq 15) "列数=$(($zhLines[0] -split ',').Count)"
Check '表头为中文' ($zhLines[0] -like '*任务编号*') "表头=$($zhLines[0])"

$vi = Get-ExportText -Lang 'vi-VN'
$en = Get-ExportText -Lang 'en-US'
$viLines = @($vi.Text.TrimEnd("`r", "`n") -split "`r`n")
$enLines = @($en.Text.TrimEnd("`r", "`n") -split "`r`n")
Check '越南语表头与中文不同' ($viLines[0] -ne $zhLines[0]) "vi=$($viLines[0])"
Check '英语表头首列为 Task code' ($enLines[0].TrimStart([char]0xFEFF) -like 'Task code,*') "en=$($enLines[0])"
Check '三语导出列数一致（15）' `
  ((($viLines[0] -split ',').Count -eq 15) -and (($enLines[0] -split ',').Count -eq 15)) `
  "vi=$((($viLines[0] -split ',').Count)) en=$((($enLines[0] -split ',').Count))"

$exportRows = @($enLines | Select-Object -Skip 1)
Check '每行都含工号与得分列（非空）' (@($exportRows | Where-Object { ($_ -split ',')[3] -and ($_ -split ',')[7] }).Count -eq $exportRows.Count) `
  "行数=$($exportRows.Count)"

$deptId = $null
$empList = Invoke-Api -Method 'GET' -Path '/employees?keyword=NV0002&page=1&pageSize=1' -Token $tAdmin
if ($empList.Status -eq 200 -and @($empList.Data.items).Count -gt 0) { $deptId = $empList.Data.items[0].deptId }
if ($deptId) {
  $byDept = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=$today&to=$today&deptId=$deptId" -Token $tAdmin
  Check '按部门（子树）筛选可用' ($byDept.Status -eq 200 -and [int]$byDept.Data.kpi.publishedCount -ge 1) `
    "status=$($byDept.Status) published=$($byDept.Data.kpi.publishedCount)"
} else {
  Check '取部门 id 用于筛选用例' $false 'employee list 未返回 deptId'
}

$badDept = Invoke-Api -Method 'GET' -Path "/exam-results/summary?from=$today&to=$today&deptId=00000000-0000-4000-8000-000000000000" -Token $tAdmin
Check '越权/不存在的部门不报错也不泄露（空集）' `
  ($badDept.Status -eq 200 -and [int]$badDept.Data.kpi.publishedCount -eq 0) "status=$($badDept.Status) published=$($badDept.Data.kpi.publishedCount)"

# ---------- 汇总 ----------
Write-Host ''
Write-Host ("通过 {0} 项，失败 {1} 项，跳过 {2} 项" -f $script:pass, $script:fail, $script:skip) -ForegroundColor $(if ($script:fail -eq 0) { 'Green' } else { 'Red' })
if ($script:fail -gt 0) {
  Write-Host '失败项：' -ForegroundColor Red
  $script:failures | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}
exit 0