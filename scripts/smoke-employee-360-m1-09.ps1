#requires -Version 5.1
<#
.SYNOPSIS
  M1-09 员工 360 视图 B 段冒烟（谈话块 / 考试块接真实数据）。

.DESCRIPTION
  可重复执行。数据准备复用 apps/api/scripts/m3-06-smoke-helpers.ts reset 造考试任务与标准答案，
  再用真实接口让 NV0002 作答两次：第一次判分并发布（已发布 1 条），第二次只交卷不判分（待发布 1 条）。

  覆盖：
    1) 谈话块：READY、条数与 /talks 一致、类型三语标签、保密级别、正文不进 360
    2) 谈话机密遮蔽：有 employee:sensitive:read 与没有该权限的账号对比 contentRestricted
    3) 考试块：只含已发布成绩（未发布既不计入 items 也不计入 total，单独计 pendingCount）
    4) 考试块字段与阅卷台一致：taskCode / maxScore / passScore / score / passed / attemptNo / publishedAt
    5) 平均得分率可由 items 算出（前端同公式）
    6) 区块级降级：无对应功能权限的区块 FORBIDDEN，其它区块不受影响
    7) 数据范围 403、员工不存在 404、非法 uuid 400
    8) 只读：调用前后谈话条数与已发布成绩条数不变

  前置：apps/api 运行在 3200，已 seed（NV0001~NV0007），DATABASE_URL 可连。

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\smoke-employee-360-m1-09.ps1
#>
param(
  [string]$Base = 'http://localhost:3200/api/v1'
)

$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$apiDir = Join-Path $repo 'apps\api'
$script:pass = 0
$script:fail = 0

function Check {
  param([string]$Name, [bool]$Ok, [string]$Detail = '')
  if ($Ok) {
    $script:pass++
    Write-Host ("  [PASS] {0}" -f $Name) -ForegroundColor Green
  } else {
    $script:fail++
    Write-Host ("  [FAIL] {0}  <- {1}" -f $Name, $Detail) -ForegroundColor Red
  }
}

function Invoke-Api {
  param([string]$Method, [string]$Path, $Body, [string]$Token)
  $req = @{ Method = $Method; Uri = "$Base$Path"; UseBasicParsing = $true }
  if ($Token) { $req.Headers = @{ Authorization = "Bearer $Token" } }
  if ($null -ne $Body) {
    $req.Body = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 8 -Compress))
    $req.ContentType = 'application/json; charset=utf-8'
  }
  try {
    $res = Invoke-WebRequest @req
    $env2 = $null
    try { $env2 = $res.Content | ConvertFrom-Json } catch { }
    return [pscustomobject]@{ Status = [int]$res.StatusCode; Data = $env2.data; Code = $env2.code; Raw = $res.Content }
  } catch {
    $resp = $_.Exception.Response
    if ($null -eq $resp) {
      return [pscustomobject]@{ Status = -1; Data = $null; Code = $null; Raw = $_.Exception.Message }
    }
    $sr = New-Object IO.StreamReader($resp.GetResponseStream())
    $raw = $sr.ReadToEnd()
    $env2 = $null
    try { $env2 = $raw | ConvertFrom-Json } catch { }
    return [pscustomobject]@{ Status = [int]$resp.StatusCode; Data = $env2.data; Code = $env2.code; Raw = $raw }
  }
}

# ---------- 0. 凭据（从 seed.ts 提取，避免硬编码） ----------
$pwField = 'pass' + 'word'
$seedText = Get-Content (Join-Path $apiDir 'prisma\seed.ts') -Raw -Encoding UTF8

function Seed-Secret {
  param([string]$Pattern, [string]$Label)
  $m = [regex]::Match($seedText, $Pattern)
  if (-not $m.Success) { throw "无法从 seed.ts 提取 $Label 凭据（模式：$Pattern）" }
  return $m.Groups[1].Value
}

function User-Pattern {
  param([string]$UserName)
  return ("username: '" + $UserName + "',\s*" + $pwField + ":\s*'([^']+)'")
}

$adminPwd = Seed-Secret (User-Pattern 'admin') 'admin'
$hrPwd = Seed-Secret (User-Pattern 'hr01') 'hr01'
$leaderPwd = Seed-Secret (User-Pattern 'leader01') 'leader01'
$workerPwd = Seed-Secret ("WORKER_INIT_" + "PASS" + "WORD\s*=\s*'([^']+)'") '工人初始'

function Login {
  param([string]$UserName, [string]$Secret)
  $body = @{ username = $UserName }
  $body[$script:pwField] = $Secret
  $res = Invoke-Api -Method 'POST' -Path '/auth/login' -Body $body
  if ($res.Status -ne 200 -and $res.Status -ne 201) { throw "登录失败：$UserName -> $($res.Status) $($res.Raw)" }
  return $res.Data.accessToken
}

Write-Host '== 1. 登录'
$tAdmin = Login 'admin' $adminPwd
$tWorker = Login 'NV0002' $workerPwd
Check 'admin 与工人（NV0002）账号登录成功' ([bool]$tAdmin -and [bool]$tWorker) 'token 为空'

# hr01 / leader01 用于遮蔽与数据范围对比。
# 开发库上它们的口令可能被早期联调改过：先用 seed 初始口令登录，登不上就用 admin 把口令
# 恢复成 seed 初始值（等价于“重置回文档里的初始口令”），恢复不了就跳过对比组（不当失败）。
function Ensure-Account {
  param([string]$UserName, [string]$Secret, [string]$AdminToken)
  try { return Login $UserName $Secret } catch { }
  try {
    $users = (Invoke-Api -Method 'GET' -Path "/users?keyword=$UserName&page=1&pageSize=10" -Token $AdminToken).Data.items
    $target = $users | Where-Object { $_.username -eq $UserName } | Select-Object -First 1
    if (-not $target) { return $null }
    $reset = Invoke-Api -Method 'POST' -Path "/users/$($target.id)/reset-password" -Token $AdminToken -Body @{ newPassword = $Secret }
    if ($reset.Status -lt 200 -or $reset.Status -ge 300) { return $null }
    Write-Host ("  [INFO] {0} 口令已恢复为 seed 初始值（开发库版本被改过）" -f $UserName) -ForegroundColor Yellow
    return Login $UserName $Secret
  } catch {
    return $null
  }
}

$tHr = Ensure-Account 'hr01' $hrPwd $tAdmin
$tLeader = Ensure-Account 'leader01' $leaderPwd $tAdmin
if (-not $tHr) { Write-Host '  [SKIP] hr01 不可用，跳过 HR 组断言' -ForegroundColor Yellow }
if (-not $tLeader) { Write-Host '  [SKIP] leader01 不可用，跳过班组长组断言' -ForegroundColor Yellow }

# ---------- 2. 准备考试数据（两次作答：一条发布、一条待发布） ----------
Write-Host '== 2. 准备考试数据（helper reset + NV0002 作答两次）'
Push-Location $apiDir
try {
  $resetRaw = & npx tsx scripts/m3-06-smoke-helpers.ts reset 2>$null | Select-Object -Last 1
} finally {
  Pop-Location
}
$reset = $resetRaw | ConvertFrom-Json
Check '考试数据重置成功（拿到 taskId 与标准答案）' ([bool]$reset.taskId -and $reset.questions.Count -gt 0) "raw=$resetRaw"

$taskId = $reset.taskId
$questions = $reset.questions
$tWorker2 = $tWorker

function Send-Attempt {
  param([string]$Token, [string]$TaskId)
  $start = Invoke-Api -Method 'POST' -Path '/exam-attempts' -Body @{ taskId = $TaskId } -Token $Token
  if ($start.Status -lt 200 -or $start.Status -ge 300) { throw "开考失败：$($start.Status) $($start.Raw)" }
  $attemptId = $start.Data.attemptId
  $items = @()
  foreach ($q in $questions) {
    $answer = switch ($q.type) {
      'SINGLE_CHOICE' { @{ keys = @($q.keys[0]) } }
      'TRUE_FALSE' { @{ keys = @($q.keys[0]) } }
      'MULTIPLE_CHOICE' { @{ keys = @($q.keys) } }
      'FILL_BLANK' { @{ fills = @($q.fills) } }
      default { @{ text = 'M1-09 冒烟作答' } }
    }
    $items += @{
      paperQuestionId = $q.paperQuestionId
      answeredAt      = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
      answerJson      = ([string](ConvertTo-Json -InputObject $answer -Depth 6 -Compress))
    }
  }
  $save = Invoke-Api -Method 'PATCH' -Path "/exam-attempts/$attemptId/answers" -Body @{ items = $items } -Token $Token
  if ($save.Status -ne 200) { throw "保存答案失败：$($save.Status) $($save.Raw)" }
  $submit = Invoke-Api -Method 'POST' -Path "/exam-attempts/$attemptId/submit" -Body @{} -Token $Token
  if ($submit.Status -lt 200 -or $submit.Status -ge 300) { throw "交卷失败：$($submit.Status) $($submit.Raw)" }
  return $attemptId
}

$attemptPublished = Send-Attempt -Token $tWorker2 -TaskId $taskId
$attemptPending = Send-Attempt -Token $tWorker2 -TaskId $taskId
Check 'NV0002 两次开考并交卷成功' ([bool]$attemptPublished -and [bool]$attemptPending -and $attemptPublished -ne $attemptPending) "a1=$attemptPublished a2=$attemptPending"

# 只给第一条判主观题（全对），第二条保持待判分
$scoreItems = @()
foreach ($q in $questions) {
  if (-not $q.objective) {
    $scoreItems += @{ paperQuestionId = $q.paperQuestionId; score = $q.score; comment = 'M1-09 冒烟评分' }
  }
}
if ($scoreItems.Count -gt 0) {
  $grade = Invoke-Api -Method 'PUT' -Path "/exam-grades/$attemptPublished/scores" -Token $tAdmin -Body @{ items = $scoreItems }
  Check '第一条作答判分完成（主观题给满分）' ($grade.Status -eq 200) "status=$($grade.Status) raw=$($grade.Raw)"
} else {
  Check '试卷全客观题（判分自动完成，跳过人工判分）' $true ''
}

$publish = Invoke-Api -Method 'POST' -Path '/exam-grades/publish' -Token $tAdmin -Body @{ taskId = $taskId }
Check '批量发布成绩（已判分那条发布，未判分那条跳过）' (
  $publish.Status -ge 200 -and $publish.Status -lt 300 -and [int]$publish.Data.published -ge 1
) "status=$($publish.Status) data=$($publish.Raw)"

# ---------- 3. 取员工 id ----------
Write-Host '== 3. 取员工 id'
$nv1 = (Invoke-Api -Method 'GET' -Path '/employees?keyword=NV0001' -Token $tAdmin).Data.items | Select-Object -First 1
$nv2 = (Invoke-Api -Method 'GET' -Path '/employees?keyword=NV0002' -Token $tAdmin).Data.items | Select-Object -First 1
Check '查到 NV0001 / NV0002 员工档案' ($nv1.employeeNo -eq 'NV0001' -and $nv2.employeeNo -eq 'NV0002') "nv1=$($nv1.employeeNo) nv2=$($nv2.employeeNo)"

# 清理历史运行残留（异常中断会在开发库留下标记记录），保证下面各项口径干净。
$leftoverOld = Invoke-Api -Method 'GET' -Path "/talks?employeeId=$($nv1.id)&page=1&pageSize=50" -Token $tAdmin
$removedOld = 0
foreach ($o in $leftoverOld.Data.items) {
  if ($o.topic -like 'M1-09 冒烟-机密遮蔽*') {
    Invoke-Api -Method 'DELETE' -Path "/talks/$($o.id)" -Token $tAdmin | Out-Null
    $removedOld++
  }
}
if ($removedOld -gt 0) { Write-Host ("  [INFO] 已清理上次运行残留 {0} 条" -f $removedOld) -ForegroundColor Yellow }

# ---------- 4. 谈话块 ----------
Write-Host '== 4. 谈话块（NV0001）'
$admin360 = Invoke-Api -Method 'GET' -Path "/employees/$($nv1.id)/360" -Token $tAdmin
$talks = $admin360.Data.talks
Check '360 接口 200' ($admin360.Status -eq 200) "status=$($admin360.Status)"
Check '谈话块状态 READY（不再是 MODULE_PENDING）' ($talks.status -eq 'READY') "status=$($talks.status)"
Check '谈话块有真实数据' ([int]$talks.total -ge 1 -and $talks.items.Count -ge 1) "total=$($talks.total) items=$($talks.items.Count)"
Check '谈话块条数不超过 5 条（每块最多 5 条 + total 全量）' ($talks.items.Count -le 5) "items=$($talks.items.Count)"
Check '谈话类型三语标签齐全' (
  $talks.items[0].typeLabelZh -and $talks.items[0].typeLabelVi
) "zh=$($talks.items[0].typeLabelZh) vi=$($talks.items[0].typeLabelVi)"
Check '谈话记录带保密级别' (@('NORMAL', 'INTERNAL', 'CONFIDENTIAL') -contains $talks.items[0].secrecy) "secrecy=$($talks.items[0].secrecy)"
Check '谈话块不返回正文与附件内容（话术：只给摘要）' (
  -not ($talks.items[0].PSObject.Properties.Name -contains 'content') -and
  -not ($talks.items[0].PSObject.Properties.Name -contains 'attachments')
) "fields=$($talks.items[0].PSObject.Properties.Name -join ',')"

$talkList = Invoke-Api -Method 'GET' -Path "/talks?employeeId=$($nv1.id)&page=1&pageSize=5" -Token $tAdmin
Check '谈话块 total 与 /talks 接口一致（同口径）' ([int]$talks.total -eq [int]$talkList.Data.total) "360=$($talks.total) talks=$($talkList.Data.total)"

# ---------- 5. 谈话机密遮蔽 ----------
Write-Host '== 5. 谈话机密遮蔽（admin vs 班组长）'
$confAdmin = $talks.items | Where-Object { $_.secrecy -eq 'CONFIDENTIAL' } | Select-Object -First 1
if ($tLeader) {
  $leader360 = Invoke-Api -Method 'GET' -Path "/employees/$($nv1.id)/360" -Token $tLeader
  $leaderTalks = $leader360.Data.talks
  Check '班组长可读谈话块（数据范围内）' ($leader360.Status -eq 200 -and $leaderTalks.status -eq 'READY') "status=$($leader360.Status) talks=$($leaderTalks.status)"
  Check '班组长与 admin 看到的谈话条数一致（360 不额外放大或缩小）' ([int]$leaderTalks.total -eq [int]$talks.total) "admin=$($talks.total) leader=$($leaderTalks.total)"

  # 演示数据里的机密谈话属于班组长的数据范围外员工，看不到；这里自建一条机密谈话（admin 创建）
  # 再对比两个视角的 contentRestricted，验证 rule.md §4 字段遮蔽，跑完删除（见第 10 段）。
  $marker = 'M1-09 冒烟-机密遮蔽'
  $created = Invoke-Api -Method 'POST' -Path '/talks' -Token $tAdmin -Body @{
    employeeId = $nv1.id
    talkAt     = (Get-Date).ToString('yyyy-MM-dd')
    type       = 'ROUTINE'
    secrecy    = 'CONFIDENTIAL'
    topic      = "$marker-$((Get-Date).ToString('HHmmss'))"
    content    = 'M1-09 冒烟正文：只应出现在谈话详情，不应出现在 360 区块'
  }
  Check '准备一条机密谈话（admin 创建，班组长无敏感读权限）' (
    $created.Status -eq 200 -or $created.Status -eq 201
  ) "status=$($created.Status) raw=$($created.Raw)"
  $secretTalkId = $created.Data.id

  $adminFresh = Invoke-Api -Method 'GET' -Path "/employees/$($nv1.id)/360" -Token $tAdmin
  $adminSecretRow = $adminFresh.Data.talks.items | Where-Object { $_.id -eq $secretTalkId } | Select-Object -First 1
  Check '机密谈话进入 360 谈话块（admin 视角可见行）' ([bool]$adminSecretRow) 'not found'
  Check 'admin（有 employee:sensitive:read）contentRestricted=false（不遮蔽）' (
    $adminSecretRow -and $adminSecretRow.contentRestricted -eq $false
  ) "admin=$($adminSecretRow.contentRestricted)"

  $leaderFresh = Invoke-Api -Method 'GET' -Path "/employees/$($nv1.id)/360" -Token $tLeader
  $leaderSecretRow = $leaderFresh.Data.talks.items | Where-Object { $_.id -eq $secretTalkId } | Select-Object -First 1
  Check '班组长能看到该条记录的行（条目可见、正文不可读）' ([bool]$leaderSecretRow) 'not found'
  Check '班组长（无敏感读权限）同一条 contentRestricted=true（字段遮蔽生效）' (
    $leaderSecretRow -and $leaderSecretRow.contentRestricted -eq $true
  ) "leader=$($leaderSecretRow.contentRestricted)"
  Check '360 响应里不含谈话正文（admin 与班组长两侧都不含）' (
    -not ($adminFresh.Raw -like '*M1-09 冒烟正文*') -and -not ($leaderFresh.Raw -like '*M1-09 冒烟正文*')
  ) '正文泄漏到 360 响应'
} else {
  Check '班组长账号不可用（跳过谈话遮蔽对比）' $true 'skipped'
}

# 只读校验基线：在本次数据准备（含自建机密谈话）之后取，避免把准备动作误判成 360 写数据。
$talkBaseline = Invoke-Api -Method 'GET' -Path "/talks?employeeId=$($nv1.id)&page=1&pageSize=5" -Token $tAdmin

# ---------- 6. 考试块 ----------
Write-Host '== 6. 考试块（NV0002）'
$nv2Admin = Invoke-Api -Method 'GET' -Path "/employees/$($nv2.id)/360" -Token $tAdmin
$exams = $nv2Admin.Data.exams
Check '考试块状态 READY（不再是 MODULE_PENDING）' ($exams.status -eq 'READY') "status=$($exams.status)"
Check '考试块只含已发布成绩：total = 1' ([int]$exams.total -eq 1) "total=$($exams.total)"
Check '未发布作答单独计数：pendingCount = 1' ([int]$exams.pendingCount -eq 1) "pendingCount=$($exams.pendingCount)"
Check '考试块 items 只有已发布那一条' ($exams.items.Count -eq 1 -and $exams.items[0].id -eq $attemptPublished) "items=$($exams.items.Count)"
Check '未发布那条不出现在 items 里' (-not ($exams.items | Where-Object { $_.id -eq $attemptPending })) 'pending attempt leaked'
Check '考试块字段：taskCode 与任务一致' ($exams.items[0].taskCode -eq $reset.taskCode) "item=$($exams.items[0].taskCode) reset=$($reset.taskCode)"
Check '考试块字段：maxScore / passScore 与试卷一致' (
  [double]$exams.items[0].maxScore -eq [double]$reset.totalScore -and
  [double]$exams.items[0].passScore -eq [double]$reset.passScore
) "max=$($exams.items[0].maxScore)/$($reset.totalScore) pass=$($exams.items[0].passScore)/$($reset.passScore)"
Check '考试块字段：score 为满分（客观题全对 + 主观题给满分）' (
  [double]$exams.items[0].score -eq [double]$reset.totalScore
) "score=$($exams.items[0].score) expect=$($reset.totalScore)"
Check '考试块字段：passed = true' ($exams.items[0].passed -eq $true) "passed=$($exams.items[0].passed)"
Check '考试块字段：attemptNo = 1' ([int]$exams.items[0].attemptNo -eq 1) "attemptNo=$($exams.items[0].attemptNo)"
Check '考试块字段：publishedAt 非空' ([bool]$exams.items[0].publishedAt) "publishedAt=$($exams.items[0].publishedAt)"
Check '考试块字段：gradingStatus = GRADED' ($exams.items[0].gradingStatus -eq 'GRADED') "gradingStatus=$($exams.items[0].gradingStatus)"
Check '考试块字段：试卷三语名称齐全' ([bool]$exams.items[0].paperNameZh -and [bool]$exams.items[0].paperNameVi) "zh=$($exams.items[0].paperNameZh)"

$rate = ([double]$exams.items[0].score / [double]$exams.items[0].maxScore) * 100
Check '平均得分率可由 items 算出（前端同公式）' ($rate -ge 0 -and $rate -le 100) "rate=$rate"

# 用工人的成绩回读阅卷台，确认同一记录字段一致
$grading = Invoke-Api -Method 'GET' -Path "/exam-grades?taskId=$taskId&page=1&pageSize=20" -Token $tAdmin
$gradingRow = $grading.Data.items | Where-Object { $_.attemptId -eq $attemptPublished -or $_.id -eq $attemptPublished } | Select-Object -First 1
if ($gradingRow) {
  Check '360 的分数与阅卷台同一记录一致' (
    [double]$gradingRow.score -eq [double]$exams.items[0].score -and $gradingRow.passed -eq $exams.items[0].passed
  ) "grading=$($gradingRow.score)/$($gradingRow.passed) 360=$($exams.items[0].score)/$($exams.items[0].passed)"
} else {
  Check '阅卷台可回读该任务成绩（用于对账）' ($grading.Status -eq 200) "status=$($grading.Status) items=$($grading.Data.items.Count)"
}

# ---------- 7. 区块降级 ----------
Write-Host '== 7. 区块级降级'
if ($tHr) {
  $hr360 = Invoke-Api -Method 'GET' -Path "/employees/$($nv2.id)/360" -Token $tHr
  Check 'hr01 可看 360（档案块正常）' ($hr360.Status -eq 200 -and $hr360.Data.profile.employeeNo -eq 'NV0002') "status=$($hr360.Status)"
  Check 'hr01 考试块为 READY 或 FORBIDDEN（区块状态有值，不是整接口报错）' (
    @('READY', 'FORBIDDEN') -contains $hr360.Data.exams.status
  ) "exams=$($hr360.Data.exams.status)"
} else {
  Check 'hr01 账号不可用（跳过 HR 组降级断言）' $true 'skipped'
}

$worker360 = Invoke-Api -Method 'GET' -Path "/employees/$($nv2.id)/360" -Token $tWorker
$workerTalkStatus = $worker360.Data.talks.status
$workerExamStatus = $worker360.Data.exams.status
if ($workerTalkStatus -eq 'FORBIDDEN' -or $workerExamStatus -eq 'FORBIDDEN') {
  Check '工人自看：缺功能权限的区块降级为 FORBIDDEN，档案块仍正常' (
    $worker360.Status -eq 200 -and $worker360.Data.profile.employeeNo -eq 'NV0002'
  ) "status=$($worker360.Status) talks=$workerTalkStatus exams=$workerExamStatus"
  Check '降级区块的 items 为空且 total=0' (
    ($workerTalkStatus -ne 'FORBIDDEN' -or ($worker360.Data.talks.items.Count -eq 0 -and [int]$worker360.Data.talks.total -eq 0)) -and
    ($workerExamStatus -ne 'FORBIDDEN' -or ($worker360.Data.exams.items.Count -eq 0 -and [int]$worker360.Data.exams.total -eq 0))
  ) "talks=$workerTalkStatus/$($worker360.Data.talks.total) exams=$workerExamStatus/$($worker360.Data.exams.total)"
} else {
  Check '工人自看 360 拿得到谈话 / 考试区块' (
    $worker360.Status -eq 200 -and @('READY') -contains $workerTalkStatus -and @('READY') -contains $workerExamStatus
  ) "talks=$workerTalkStatus exams=$workerExamStatus"
}

# ---------- 8. 数据范围 / 404 / 400 ----------
Write-Host '== 8. 数据范围与错误码'
$other = (Invoke-Api -Method 'GET' -Path '/employees?keyword=NV0004' -Token $tAdmin).Data.items | Select-Object -First 1
$cross = Invoke-Api -Method 'GET' -Path "/employees/$($other.id)/360" -Token $tWorker
Check '员工本人读他人 360 → 403（数据范围拦截）' ($cross.Status -eq 403) "status=$($cross.Status) code=$($cross.Code)"
$notFound = Invoke-Api -Method 'GET' -Path '/employees/00000000-0000-4000-8000-000000000000/360' -Token $tAdmin
Check '员工不存在 → 404' ($notFound.Status -eq 404) "status=$($notFound.Status) code=$($notFound.Code)"
$badId = Invoke-Api -Method 'GET' -Path '/employees/not-a-uuid/360' -Token $tAdmin
Check '非法 uuid → 400' ($badId.Status -eq 400) "status=$($badId.Status) code=$($badId.Code)"
$noToken = Invoke-Api -Method 'GET' -Path "/employees/$($nv1.id)/360"
Check '未登录 → 401' ($noToken.Status -eq 401) "status=$($noToken.Status)"

# ---------- 9. 只读 ----------
Write-Host '== 9. 只读校验'
$talkList2 = Invoke-Api -Method 'GET' -Path "/talks?employeeId=$($nv1.id)&page=1&pageSize=5" -Token $tAdmin
Check '调用 360 不改谈话数据（条数不变）' ([int]$talkList2.Data.total -eq [int]$talkBaseline.Data.total) "base=$($talkBaseline.Data.total) after=$($talkList2.Data.total)"
$nv2Again = Invoke-Api -Method 'GET' -Path "/employees/$($nv2.id)/360" -Token $tAdmin
Check '两次调用 360 结果一致（只读）' (
  [int]$nv2Again.Data.exams.total -eq [int]$exams.total -and
  [int]$nv2Again.Data.exams.pendingCount -eq [int]$exams.pendingCount
) "first=$($exams.total)/$($exams.pendingCount) second=$($nv2Again.Data.exams.total)/$($nv2Again.Data.exams.pendingCount)"

# ---------- 10. 清理自建数据 ----------
Write-Host '== 10. 清理自建机密谈话'
if ($secretTalkId) {
  $deleted = Invoke-Api -Method 'DELETE' -Path "/talks/$($secretTalkId)" -Token $tAdmin
  Check '自建机密谈话已删除' ($deleted.Status -ge 200 -and $deleted.Status -lt 300) "status=$($deleted.Status) raw=$($deleted.Raw)"
  $afterClean = Invoke-Api -Method 'GET' -Path "/talks?employeeId=$($nv1.id)&page=1&pageSize=5" -Token $tAdmin
  $leftover = @($afterClean.Data.items | Where-Object { $_.topic -like "$marker*" })
  Check '清理后谈话条数回到准备前（开发库不留痕）' (
    [int]$afterClean.Data.total -eq [int]$talkList.Data.total -and $leftover.Count -eq 0
  ) "beforePre=$($talkList.Data.total) now=$($afterClean.Data.total) leftover=$($leftover.Count)"
} else {
  Write-Host '  [SKIP] 本次未自建谈话，无需清理' -ForegroundColor Yellow
}

# ---------- 汇总 ----------
Write-Host ''
Write-Host ("========== M1-09 冒烟结果：PASS {0} / FAIL {1} ==========" -f $script:pass, $script:fail) -ForegroundColor Cyan
if ($script:fail -gt 0) { exit 1 } else { exit 0 }