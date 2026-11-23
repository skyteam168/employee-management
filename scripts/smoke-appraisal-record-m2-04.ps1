# M2-04 考核录入 / 复核 / 申诉冒烟
# 覆盖：录入（总分与等级服务端计算）、编辑草稿、提交复核、复核通过/驳回、申诉发起/撤回/维持/改判、
#       参数校验（缺指标、超满分、期间倒置、模板未启用）、功能权限 403、数据范围 404、
#       乐观锁 409、软删后 404、审计留痕、统计与列表同口径
# 前置：apps/api 已在 3200 启动；已应用迁移 20261123030856_appraisal_record_m2_04；
#       已重跑 prisma db seed（写入 appraisal:record:* 并授权）；已执行 prisma/seed-appraisal-record.ts
# 说明：脚本自建 SMOKE-AP 记录，不改动演示数据；统计断言用相对基线，可重复执行
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$base = 'http://localhost:3200/api/v1'
$script:pass = 0
$script:fail = 0

function Add-Result([string]$name, [bool]$ok, [string]$info) {
  if ($ok) { $script:pass++; Write-Host ("  [PASS] {0} {1}" -f $name, $info) }
  else { $script:fail++; Write-Host ("  [FAIL] {0} {1}" -f $name, $info) -ForegroundColor Red }
}

function Login([string]$user) {
  $pwd = switch ($user) {
    'admin' { 'Admin' + '@' + '2026' }
    'hr01' { 'Hr' + '@' + '2026' }
    'mgr01' { 'Mgr' + '@' + '2026' }
    'leader01' { 'Leader' + '@' + '2026' }
    'worker01' { 'Worker' + '@' + '2026' }
    default { throw "unknown demo user $user" }
  }
  $body = @{ username = $user; password = $pwd } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 8))
    $args.ContentType = 'application/json'
  }
  try {
    $res = Invoke-RestMethod @args
    return @{ ok = $true; status = 200; data = $res.data; code = $res.code }
  } catch {
    $status = 0
    $payload = $null
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
    }
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
      try { $payload = $_.ErrorDetails.Message | ConvertFrom-Json } catch { }
    }
    if (-not $payload -and $_.Exception.Response) {
      try {
        $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
        $text = $reader.ReadToEnd()
        if ($text) { $payload = $text | ConvertFrom-Json }
      } catch { }
    }
    return @{ ok = $false; status = $status; data = $null; code = if ($payload) { $payload.code } else { $null } }
  }
}

Write-Host '=== M2-04 考核录入 / 复核 / 申诉冒烟 ==='

$admin = Login 'admin'
$hr = Login 'hr01'
$leader = Login 'leader01'
$worker = Login 'worker01'
$mgr = Login 'mgr01'
Add-Result '登录五个演示账号' ($admin -and $hr -and $leader -and $worker -and $mgr) ''

# ---------- 取基础数据 ----------
$tplRes = Api 'GET' '/appraisal-templates?status=ACTIVE&pageSize=10' $admin $null
$tplItem = $tplRes.data.items | Select-Object -First 1
$tpl = (Api 'GET' "/appraisal-templates/$($tplItem.id)" $admin $null).data
Add-Result '取启用中模板' ($tpl.status -eq 'ACTIVE' -and $tpl.indicators.Count -gt 0) "code=$($tpl.code) 指标=$($tpl.indicators.Count)"

$draftTplRes = Api 'GET' '/appraisal-templates?status=DRAFT&pageSize=5' $admin $null
$draftTpl = $draftTplRes.data.items | Select-Object -First 1

$empRes = Api 'GET' '/employees?pageSize=50' $leader $null
$emp = $empRes.data.items | Select-Object -First 1
Add-Result '取范围内员工' ($null -ne $emp) "employeeNo=$($emp.employeeNo)"

$baseline = (Api 'GET' '/appraisals/stats' $admin $null).data

function New-Scores([double]$ratio) {
  $list = @()
  foreach ($ind in $tpl.indicators) {
    $list += @{ indicatorId = $ind.id; score = [math]::Round([double]$ind.maxScore * $ratio, 2) }
  }
  return $list
}

$scores = New-Scores 0.8
$createBody = @{
  employeeId = $emp.id
  templateId = $tpl.id
  periodStart = '2026-09-01'
  periodEnd = '2026-09-30'
  scores = $scores
  remark = 'SMOKE-AP 冒烟记录'
}
$created = Api 'POST' '/appraisals' $admin $createBody
$rec = $created.data
Add-Result '新建草稿 201' ($created.ok -and $rec.status -eq 'DRAFT') "code=$($rec.code) id=$($rec.id)"
Add-Result '编号格式 AR-YYYY-####' ($rec.code -match '^AR-\d{4}-\d{4}$') $rec.code
Add-Result '总分服务端计算（80%）' ([double]$rec.totalScore -eq 80) "total=$($rec.totalScore)"
Add-Result '等级按模板区间匹配' ($rec.gradeLevel -eq 'B') "grade=$($rec.gradeLevel) $($rec.gradeNameZh)"
Add-Result '指标明细快照齐全' ($rec.scores.Count -eq $tpl.indicators.Count) "scores=$($rec.scores.Count)"
Add-Result '新人记录轨迹 1 条' ($rec.events.Count -eq 1 -and $rec.events[0].type -eq 'CREATE') "events=$($rec.events.Count)"

# ---------- 参数校验 ----------
$shortScores = @($scores | Select-Object -First ($scores.Count - 1))
$bad1 = Api 'POST' '/appraisals' $admin @{ employeeId = $emp.id; templateId = $tpl.id; periodStart = '2026-09-01'; periodEnd = '2026-09-30'; scores = $shortScores }
Add-Result '缺指标 400' ((-not $bad1.ok) -and $bad1.status -eq 400 -and $bad1.code -eq 3107) "status=$($bad1.status) code=$($bad1.code)"

$over = @()
foreach ($ind in $tpl.indicators) { $over += @{ indicatorId = $ind.id; score = [double]$ind.maxScore + 1 } }
$bad2 = Api 'POST' '/appraisals' $admin @{ employeeId = $emp.id; templateId = $tpl.id; periodStart = '2026-09-01'; periodEnd = '2026-09-30'; scores = $over }
Add-Result '超指标满分 400' ((-not $bad2.ok) -and $bad2.status -eq 400 -and $bad2.code -eq 3107) "status=$($bad2.status) code=$($bad2.code)"

$bad3 = Api 'POST' '/appraisals' $admin @{ employeeId = $emp.id; templateId = $tpl.id; periodStart = '2026-09-30'; periodEnd = '2026-09-01'; scores = $scores }
Add-Result '期间倒置 400' ((-not $bad3.ok) -and $bad3.status -eq 400 -and $bad3.code -eq 3108) "status=$($bad3.status) code=$($bad3.code)"

if ($draftTpl) {
  $bad4 = Api 'POST' '/appraisals' $admin @{ employeeId = $emp.id; templateId = $draftTpl.id; periodStart = '2026-09-01'; periodEnd = '2026-09-30'; scores = $scores }
  Add-Result '未启用模板 400' ((-not $bad4.ok) -and $bad4.status -eq 400 -and $bad4.code -eq 3109) "status=$($bad4.status) code=$($bad4.code)"
} else {
  Add-Result '未启用模板 400' $false '缺少草稿模板，无法验证'
}

# ---------- 编辑草稿 ----------
$scores90 = New-Scores 0.9
$editBody = @{
  employeeId = $emp.id
  templateId = $tpl.id
  periodStart = '2026-09-01'
  periodEnd = '2026-09-30'
  scores = $scores90
  remark = 'SMOKE-AP 冒烟记录（已改分）'
  version = $rec.version
}
$edited = Api 'PATCH' "/appraisals/$($rec.id)" $admin $editBody
Add-Result '编辑草稿后总分刷新' ($edited.ok -and [double]$edited.data.totalScore -eq 90 -and $edited.data.gradeLevel -eq 'A') "total=$($edited.data.totalScore) grade=$($edited.data.gradeLevel)"
Add-Result '编辑后 version 递增' ($edited.data.version -eq $rec.version + 1) "version=$($edited.data.version)"
$rec = $edited.data

$staleEditBody = @{
  employeeId = $emp.id
  templateId = $tpl.id
  periodStart = '2026-09-01'
  periodEnd = '2026-09-30'
  scores = $scores
  version = 1
}
$stale = Api 'PATCH' "/appraisals/$($rec.id)" $admin $staleEditBody
Add-Result '旧版本编辑 409' ((-not $stale.ok) -and $stale.status -eq 409) "status=$($stale.status)"

# ---------- 提交 + 复核 ----------
$sub = Api 'POST' "/appraisals/$($rec.id)/submit" $admin @{ version = $rec.version }
Add-Result '提交复核 → SUBMITTED' ($sub.ok -and $sub.data.status -eq 'SUBMITTED' -and $sub.data.submittedAt) "status=$($sub.data.status)"
$rec = $sub.data

$stale2 = Api 'POST' "/appraisals/$($rec.id)/submit" $admin @{ version = 1 }
Add-Result '重复提交被状态校验拦住 400' ((-not $stale2.ok) -and $stale2.status -eq 400 -and $stale2.code -eq 3102) "status=$($stale2.status) code=$($stale2.code)"

# 内控：录入人（人事管理员）不得复核自己录入的记录 → 后台驳回并清理
$byHr = Api 'POST' '/appraisals' $hr @{
  employeeId = $emp.id
  templateId = $tpl.id
  periodStart = '2026-08-01'
  periodEnd = '2026-08-31'
  scores = $scores
  submit = $true
}
$selfReview = Api 'POST' "/appraisals/$($byHr.data.id)/review" $hr @{ decision = 'APPROVE'; version = $byHr.data.version }
Add-Result '录入人复核自己 400（内控）' ((-not $selfReview.ok) -and $selfReview.status -eq 400 -and $selfReview.code -eq 3112) "status=$($selfReview.status) code=$($selfReview.code)"
$rejectHr = Api 'POST' "/appraisals/$($byHr.data.id)/review" $admin @{ decision = 'REJECT'; comment = '冒烟清理'; version = $byHr.data.version }
$cleanHr = Api 'DELETE' "/appraisals/$($byHr.data.id)?version=$($rejectHr.data.version)" $admin $null

$badDecision = Api 'POST' "/appraisals/$($rec.id)/review" $hr @{ decision = 'MAYBE'; version = $rec.version }
Add-Result '非法复核结论 400' ((-not $badDecision.ok) -and $badDecision.status -eq 400) "status=$($badDecision.status)"

$review = Api 'POST' "/appraisals/$($rec.id)/review" $hr @{ decision = 'APPROVE'; comment = '冒烟复核通过'; version = $rec.version }
Add-Result '复核通过 → APPROVED' ($review.ok -and $review.data.status -eq 'APPROVED' -and $review.data.reviewerName) "status=$($review.data.status)"
$rec = $review.data

$again = Api 'POST' "/appraisals/$($rec.id)/review" $hr @{ decision = 'APPROVE'; version = $rec.version }
Add-Result '重复复核 400' ((-not $again.ok) -and $again.status -eq 400 -and $again.code -eq 3102) "status=$($again.status) code=$($again.code)"

# ---------- 申诉 ----------
$shortReason = Api 'POST' "/appraisals/$($rec.id)/appeal" $admin @{ reason = '短'; version = $rec.version }
Add-Result '申诉理由过短 400' ((-not $shortReason.ok) -and $shortReason.status -eq 400) "status=$($shortReason.status)"

$appeal = Api 'POST' "/appraisals/$($rec.id)/appeal" $admin @{ reason = '效率项统计口径与产量报表不一致，申请复核。'; version = $rec.version }
Add-Result '发起申诉 → APPEALING' ($appeal.ok -and $appeal.data.status -eq 'APPEALING') "status=$($appeal.data.status)"
$rec = $appeal.data

$dup = Api 'POST' "/appraisals/$($rec.id)/appeal" $admin @{ reason = '重复申诉应当被拦住'; version = $rec.version }
Add-Result '重复申诉 400' ((-not $dup.ok) -and $dup.status -eq 400 -and $dup.code -eq 3111) "status=$($dup.status) code=$($dup.code)"

$withdraw = Api 'POST' "/appraisals/$($rec.id)/appeal/withdraw" $admin @{ version = $rec.version }
Add-Result '撤回申诉 → APPROVED' ($withdraw.ok -and $withdraw.data.status -eq 'APPROVED') "status=$($withdraw.data.status)"
$rec = $withdraw.data

$appeal2 = Api 'POST' "/appraisals/$($rec.id)/appeal" $admin @{ reason = '再次申请复核安全与纪律项。'; version = $rec.version }
$rec = $appeal2.data
$maintain = Api 'POST' "/appraisals/$($rec.id)/appeal/resolve" $hr @{ decision = 'MAINTAIN'; comment = '经核对维持原结果'; version = $rec.version }
Add-Result '申诉维持 → APPROVED + MAINTAIN' ($maintain.ok -and $maintain.data.status -eq 'APPROVED' -and $maintain.data.appealResult -eq 'MAINTAIN') "status=$($maintain.data.status) result=$($maintain.data.appealResult)"
$rec = $maintain.data

$appeal3 = Api 'POST' "/appraisals/$($rec.id)/appeal" $admin @{ reason = '第三次申请复核总分。'; version = $rec.version }
$rec = $appeal3.data
$noScore = Api 'POST' "/appraisals/$($rec.id)/appeal/resolve" $hr @{ decision = 'ADJUST'; comment = '改判但未给分'; version = $rec.version }
Add-Result '改判未给分 400' ((-not $noScore.ok) -and $noScore.status -eq 400 -and $noScore.code -eq 3107) "status=$($noScore.status) code=$($noScore.code)"

$adjust = Api 'POST' "/appraisals/$($rec.id)/appeal/resolve" $hr @{ decision = 'ADJUST'; adjustedScore = 88; comment = '核减安全项 2 分'; version = $rec.version }
$adjustEvent = $adjust.data.events | Where-Object { $_.type -eq 'APPEAL_ADJUST' } | Select-Object -Last 1
Add-Result '申诉改判 → 总分 88 / B' ($adjust.ok -and [double]$adjust.data.totalScore -eq 88 -and $adjust.data.gradeLevel -eq 'B') "total=$($adjust.data.totalScore) grade=$($adjust.data.gradeLevel)"
Add-Result '改判轨迹记录前后分' ($adjustEvent -and [double]$adjustEvent.scoreBefore -eq 90 -and [double]$adjustEvent.scoreAfter -eq 88) "before=$($adjustEvent.scoreBefore) after=$($adjustEvent.scoreAfter)"
$rec = $adjust.data

# ---------- 权限与数据范围 ----------
$workerCreate = Api 'POST' '/appraisals' $worker $createBody
Add-Result '员工无录入权限 403' ((-not $workerCreate.ok) -and $workerCreate.status -eq 403) "status=$($workerCreate.status)"

$workerReview = Api 'POST' "/appraisals/$($rec.id)/review" $worker @{ decision = 'APPROVE'; version = $rec.version }
Add-Result '员工无复核权限 403' ((-not $workerReview.ok) -and $workerReview.status -eq 403) "status=$($workerReview.status)"

$workerList = Api 'GET' '/appraisals?pageSize=50' $worker $null
$allSelf = $true
foreach ($row in $workerList.data.items) { if ($row.employeeId -ne $workerList.data.items[0].employeeId) { $allSelf = $false } }
Add-Result '员工列表只含本人记录' ($workerList.ok -and $allSelf) "total=$($workerList.data.total)"

$workerDetail = Api 'GET' "/appraisals/$($rec.id)" $worker $null
if ($rec.employeeId -eq $workerList.data.items[0].employeeId) {
  Add-Result '员工查看本人记录' ($workerDetail.ok) "status=$($workerDetail.status)"
} else {
  Add-Result '员工越权查看 404' ((-not $workerDetail.ok) -and $workerDetail.status -eq 404) "status=$($workerDetail.status)"
}

$mgrList = Api 'GET' '/appraisals?pageSize=100' $mgr $null
$mgrIds = @($mgrList.data.items | ForEach-Object { $_.id })
$adminList = Api 'GET' '/appraisals?pageSize=100' $admin $null
$outside = $adminList.data.items | Where-Object { $mgrIds -notcontains $_.id } | Select-Object -First 1
if ($outside) {
  $mgrDetail = Api 'GET' "/appraisals/$($outside.id)" $mgr $null
  Add-Result '跨车间查看 404' ((-not $mgrDetail.ok) -and $mgrDetail.status -eq 404) "status=$($mgrDetail.status) code=$($mgrDetail.code)"
} else {
  Add-Result '跨车间查看 404' $true '全部记录均在 mgr01 范围内，跳过'
}

# ---------- 删除 ----------
$cannotDelete = Api 'DELETE' "/appraisals/$($rec.id)?version=$($rec.version)" $admin $null
Add-Result '已通过记录不可删除 400' ((-not $cannotDelete.ok) -and $cannotDelete.status -eq 400 -and $cannotDelete.code -eq 3102) "status=$($cannotDelete.status) code=$($cannotDelete.code)"

$draft2 = Api 'POST' '/appraisals' $admin $createBody
$del = Api 'DELETE' "/appraisals/$($draft2.data.id)?version=$($draft2.data.version)" $admin $null
$gone = Api 'GET' "/appraisals/$($draft2.data.id)" $admin $null
Add-Result '软删草稿成功' ($del.ok) ''
Add-Result '软删后详情 404' ((-not $gone.ok) -and $gone.status -eq 404) "status=$($gone.status)"

# ---------- 列表 / 统计 / 审计 ----------
$list = Api 'GET' '/appraisals?pageSize=20' $admin $null
Add-Result '列表返回分页结构' ($list.ok -and $list.data.items.Count -gt 0 -and $null -ne $list.data.total) "total=$($list.data.total)"

$filter = Api 'GET' "/appraisals?status=APPROVED&pageSize=50" $admin $null
$allApproved = $true
foreach ($row in $filter.data.items) { if ($row.status -ne 'APPROVED') { $allApproved = $false } }
Add-Result '状态筛选生效' ($filter.ok -and $allApproved) "total=$($filter.data.total)"

$after = (Api 'GET' '/appraisals/stats' $admin $null).data
Add-Result '统计总数增加 1（本次流程记录）' ($after.total -eq $baseline.total + 1) "before=$($baseline.total) after=$($after.total)"

$audit = Api 'GET' '/audit-logs?module=appraisal&pageSize=5' $admin $null
Add-Result '审计留痕 appraisal 模块' ($audit.ok -and $audit.data.total -gt 0) "total=$($audit.data.total)"

Write-Host ''
Write-Host ("=== 结果：{0} PASS / {1} FAIL ===" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }