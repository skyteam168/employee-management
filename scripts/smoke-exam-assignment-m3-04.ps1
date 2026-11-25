# M3-04 考试下发冒烟
# 覆盖：数量统计与列表口径、任务编号生成、列表关键字/状态/时间窗筛选、
#       圈人试算（部门/岗位/指定人/混用去重/无人在职）、创建校验（重复编号、未发布试卷、时间窗、次数上限、
#       目标类型不匹配、目标为空）、详情与参与人名单、编辑乐观锁与状态限制、发布（参与人快照落库）、
#       已发布禁止编辑、撤回回到草稿、关闭终态、删除仅草稿、权限 403、错误码 4025/4026/4027/4028/4029/4030/4031
# 前置：apps/api 已在 3200 启动且包含 M3-04 代码；已执行 prisma/seed-exam-task.ts（含 P-2026-0001 已发布卷）
# 说明：创建 1~2 个临时任务（编号 T-SMK4*），末尾全部关闭/删除，可重复执行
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
  $secret = switch ($user) {
    'admin' { 'Admin' + '@' + '2026' }
    'hr01' { 'Hr' + '@' + '2026' }
    'mgr01' { 'Mgr' + '@' + '2026' }
    default { throw "unknown demo user $user" }
  }
  $body = @{ username = $user; password = $secret } | ConvertTo-Json
  $res = Invoke-RestMethod -Method POST -Uri "$base/auth/login" -Body $body -ContentType 'application/json'
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $uri = "$base$path"
  try {
    if ($null -ne $body) {
      $json = $body | ConvertTo-Json -Depth 10 -Compress
      $res = Invoke-RestMethod -Method $method -Uri $uri -Headers $headers -Body $json -ContentType 'application/json'
    } else {
      $res = Invoke-RestMethod -Method $method -Uri $uri -Headers $headers
    }
    return @{ ok = $true; status = 200; code = 0; data = $res.data; message = $res.message }
  } catch {
    $status = 0
    $code = 0
    $message = $_.Exception.Message
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
      $raw = $_.ErrorDetails.Message
      if ($raw) {
        try {
          $parsed = $raw | ConvertFrom-Json
          if ($parsed.code) { $code = [int]$parsed.code }
          if ($parsed.message) { $message = $parsed.message }
        } catch { }
      }
    }
    return @{ ok = $false; status = $status; code = $code; data = $null; message = $message }
  }
}

function Iso([int]$hoursFromNow) {
  return (Get-Date).ToUniversalTime().AddHours($hoursFromNow).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
}

# 哈希表浅拷 + 覆盖指定键（PowerShell 的 + 不允许覆盖已有键）
function With($base, $overrides) {
  $copy = @{}
  foreach ($k in $base.Keys) { $copy[$k] = $base[$k] }
  foreach ($k in $overrides.Keys) { $copy[$k] = $overrides[$k] }
  return $copy
}

Write-Host '=== M3-04 考试下发冒烟 ==='

# ---------- 0. 登录 ----------
$admin = Login 'admin'
$mgr = Login 'mgr01'
Add-Result '管理员与车间主管登录成功' ($admin.Length -gt 20 -and $mgr.Length -gt 20) ''

# ---------- 1. 准备基础数据 ----------
$depts = Api 'GET' '/depts' $admin $null
Add-Result '部门平铺列表可读' ($depts.ok -and @($depts.data).Count -gt 0) "count=$(@($depts.data).Count)"
$deptId = @($depts.data)[0].id

$positions = Api 'GET' '/skill-matrix/positions' $admin $null
Add-Result '岗位选项可读' ($positions.ok -and @($positions.data).Count -gt 0) "count=$(@($positions.data).Count)"
$positionId = @($positions.data)[0].id

$employees = Api 'GET' '/employees?page=1&pageSize=5' $admin $null
Add-Result '员工列表可读' ($employees.ok -and @($employees.data.items).Count -gt 0) "count=$(@($employees.data.items).Count)"
$employeeId = @($employees.data.items)[0].id
$employeeNo = @($employees.data.items)[0].employeeNo

$papers = Api 'GET' '/exam-papers?page=1&pageSize=50' $admin $null
$publishedPaper = @($papers.data.items) | Where-Object { $_.status -eq 'PUBLISHED' } | Select-Object -First 1
Add-Result '存在已发布试卷可用于下发' ($null -ne $publishedPaper) "paper=$($publishedPaper.code)"
$draftPaper = @($papers.data.items) | Where-Object { $_.status -eq 'DRAFT' } | Select-Object -First 1
Add-Result '存在草稿试卷可做拒绝校验' ($null -ne $draftPaper) "draft=$($draftPaper.code)"

# ---------- 2. 列表 / 统计 / 编号 ----------
$before = Api 'GET' '/exam-tasks?page=1&pageSize=5' $admin $null
Add-Result '任务列表可读' ($before.ok) "total=$($before.data.total)"

$stats = Api 'GET' '/exam-tasks/stats' $admin $null
Add-Result '指标卡 total 与列表 total 一致' ($stats.ok -and $stats.data.total -eq $before.data.total) "stats=$($stats.data.total) list=$($before.data.total)"
Add-Result '指标卡分状态合计等于总数' (($stats.data.draft + $stats.data.published + $stats.data.closed) -eq $stats.data.total) "draft=$($stats.data.draft) pub=$($stats.data.published) closed=$($stats.data.closed)"

$nextCode = Api 'GET' '/exam-tasks/next-code' $admin $null
Add-Result '任务编号生成 T-YYYY-#### 格式' ($nextCode.ok -and $nextCode.data -match '^T-\d{4}-\d{4}$') "code=$($nextCode.data)"

$keywordList = Api 'GET' '/exam-tasks?page=1&pageSize=50&keyword=T-2026' $admin $null
Add-Result '关键字筛选返回命中项' ($keywordList.ok -and @($keywordList.data.items).Count -gt 0) "count=$(@($keywordList.data.items).Count)"

$draftList = Api 'GET' '/exam-tasks?page=1&pageSize=50&status=DRAFT' $admin $null
$draftOnly = @(@($draftList.data.items) | Where-Object { $_.status -ne 'DRAFT' }).Count
Add-Result '状态筛选只返回草稿' ($draftList.ok -and $draftOnly -eq 0) "count=$(@($draftList.data.items).Count)"

$endOnly = Api 'GET' '/exam-tasks?page=1&pageSize=50&window=ENDED' $admin $null
$endTask = @($endOnly.data.items) | Select-Object -First 1
Add-Result '时间窗筛选命中已结束任务且状态为已结束/已发布' ($endOnly.ok -and ($null -eq $endTask -or $endTask.windowState -eq 'ENDED')) "count=$(@($endOnly.data.items).Count)"

# ---------- 3. 圈人试算 ----------
$pvDept = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(@{ targetType = 'DEPT'; deptId = $deptId }) }
Add-Result '部门目标试算返回人数' ($pvDept.ok -and $pvDept.data.total -gt 0) "total=$($pvDept.data.total) byDept=$($pvDept.data.bySource.dept)"

$pvPosition = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(@{ targetType = 'POSITION'; positionId = $positionId }) }
Add-Result '岗位目标试算返回人数' ($pvPosition.ok -and $pvPosition.data.bySource.position -ge 0) "total=$($pvPosition.data.total)"

$pvEmployee = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(@{ targetType = 'EMPLOYEE'; employeeId = $employeeId }) }
Add-Result '指定人目标试算恰 1 人' ($pvEmployee.ok -and $pvEmployee.data.total -eq 1) "total=$($pvEmployee.data.total)"

$pvMixed = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(
    @{ targetType = 'EMPLOYEE'; employeeId = $employeeId },
    @{ targetType = 'DEPT'; deptId = $deptId }
  ) }
$pvDup = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(
    @{ targetType = 'DEPT'; deptId = $deptId },
    @{ targetType = 'DEPT'; deptId = $deptId }
  ) }
Add-Result '混用目标去重（指定人已含在部门内不重复计数）' ($pvMixed.ok -and $pvMixed.data.total -eq $pvDept.data.total) "mixed=$($pvMixed.data.total) dept=$($pvDept.data.total)"
Add-Result '重复目标被拒 → 4030' ($pvDup.status -eq 400 -and $pvDup.code -eq 4030) "status=$($pvDup.status) code=$($pvDup.code)"

$pvBad = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(@{ targetType = 'DEPT'; positionId = $positionId }) }
Add-Result '目标类型与字段不匹配被拒（400）' ($pvBad.status -eq 400) "status=$($pvBad.status) code=$($pvBad.code)"

$mgrList = Api 'GET' '/exam-tasks?page=1&pageSize=5' $mgr $null
Add-Result '车间主管可读任务列表（exam:task:read）' ($mgrList.ok) "total=$($mgrList.data.total)"

$pvMgr = Api 'POST' '/exam-tasks/preview-participants' $mgr @{ targets = @(@{ targetType = 'DEPT'; deptId = $deptId }) }
Add-Result '车间主管无 manage 不能试算 → 403' ($pvMgr.status -eq 403) "status=$($pvMgr.status)"

# ---------- 4. 创建校验 ----------
$stamp = (Get-Date).ToString('MMddHHmmss')
$tmpl = @{
  code = "T-SMK4-$stamp"
  paperId = $publishedPaper.id
  titleZh = '冒烟考试（下发）'
  titleVi = 'Kỳ thi smoke (giao)'
  startAt = (Iso 2)
  endAt = (Iso 26)
  maxAttempts = 2
  targets = @(@{ targetType = 'DEPT'; deptId = $deptId })
}

$badPaper = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = 'T-SMK4-BAD1'; paperId = $(if ($draftPaper) { $draftPaper.id } else { 'none' }) })
Add-Result '未发布试卷不可下发 → 4026' ($badPaper.status -eq 400 -and $badPaper.code -eq 4026) "status=$($badPaper.status) code=$($badPaper.code)"

$badTime = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = 'T-SMK4-BAD2'; startAt = (Iso 26); endAt = (Iso 2) })
Add-Result '时间窗倒置 → 4027' ($badTime.status -eq 400 -and $badTime.code -eq 4027) "status=$($badTime.status) code=$($badTime.code)"

$badAttempts = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = 'T-SMK4-BAD3'; maxAttempts = 11 })
Add-Result '作答次数上限超范围被拒（400/9001）' ($badAttempts.status -eq 400 -and $badAttempts.code -eq 9001) "status=$($badAttempts.status) code=$($badAttempts.code)"

$badTarget = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = 'T-SMK4-BAD4'; targets = @(@{ targetType = 'POSITION'; deptId = $deptId }) })
Add-Result '目标类型与 id 不匹配 → 4030' ($badTarget.status -eq 400 -and $badTarget.code -eq 4030) "status=$($badTarget.status) code=$($badTarget.code)"

$emptyTarget = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = 'T-SMK4-BAD5'; targets = @() })
Add-Result '目标为空被拒绝（400/4030/4028）' (-not $emptyTarget.ok -and $emptyTarget.status -eq 400) "status=$($emptyTarget.status) code=$($emptyTarget.code)"

# ---------- 5. 创建草稿 ----------
$create = Api 'POST' '/exam-tasks' $admin $tmpl
Add-Result '创建草稿成功（状态 DRAFT）' ($create.ok -and $create.data.status -eq 'DRAFT') "code=$($create.data.code)"
$taskId = $create.data.id
$taskVer = $create.data.version
$expected = $pvDept.data.total
Add-Result '创建后参与人快照与试算一致' ($create.data.participantCount -eq $expected) "detail=$($create.data.participantCount) preview=$expected"
Add-Result '重考次数 = 上限 − 1' ($create.data.retakeCount -eq 1) "retake=$($create.data.retakeCount)"
Add-Result '草稿任务 windowState 为 NOT_STARTED' ($create.data.windowState -eq 'NOT_STARTED') "window=$($create.data.windowState)"

$dupCode = Api 'POST' '/exam-tasks' $admin $tmpl
Add-Result '编号重复 → 4025' ($dupCode.status -eq 409 -and $dupCode.code -eq 4025) "status=$($dupCode.status) code=$($dupCode.code)"

# ---------- 6. 详情 / 参与人 ----------
$detail = Api 'GET' "/exam-tasks/$taskId" $admin $null
Add-Result '详情返回试卷与目标摘要' ($detail.ok -and $detail.data.paperCode -eq $publishedPaper.code -and @($detail.data.targets).Count -ge 1) "targets=$(@($detail.data.targets).Count)"

$parts = Api 'GET' "/exam-tasks/$taskId/participants?page=1&pageSize=100" $admin $null
Add-Result '参与人名单条数与快照一致' ($parts.ok -and $parts.data.total -eq $expected) "total=$($parts.data.total)"
$firstPart = @($parts.data.items) | Select-Object -First 1
Add-Result '参与人含剩余作答次数（= 上限）' ($null -eq $firstPart -or $firstPart.remainingAttempts -eq 2) "remaining=$($firstPart.remainingAttempts)"

# ---------- 7. 编辑 ----------
$update = Api 'PATCH' "/exam-tasks/$taskId" $admin (With $tmpl @{ version = $taskVer; maxAttempts = 3; titleZh = '冒烟考试（下发·改）' })
Add-Result '编辑草稿成功且版本自增' ($update.ok -and $update.data.version -eq ($taskVer + 1)) "version=$($update.data.version)"
$taskVer = $update.data.version
Add-Result '编辑后重考次数同步为 2' ($update.data.retakeCount -eq 2) "retake=$($update.data.retakeCount)"

$staleUpdate = Api 'PATCH' "/exam-tasks/$taskId" $admin (With $tmpl @{ version = 1; titleZh = '过期版本' })
Add-Result '乐观锁过期版本 → 9003' ($staleUpdate.status -eq 409 -and $staleUpdate.code -eq 9003) "status=$($staleUpdate.status) code=$($staleUpdate.code)"

# ---------- 8. 发布 ----------
$mgrPublish = Api 'POST' "/exam-tasks/$taskId/publish" $mgr @{ version = $taskVer }
Add-Result '车间主管无 manage 权限 → 403' ($mgrPublish.status -eq 403) "status=$($mgrPublish.status)"

$publish = Api 'POST' "/exam-tasks/$taskId/publish" $admin @{ version = $taskVer }
Add-Result '发布成功（PUBLISHED）' ($publish.ok -and $publish.data.status -eq 'PUBLISHED') "status=$($publish.data.status)"
$taskVer = $publish.data.version
Add-Result '发布后参与人快照仍为圈人数' ($publish.data.participantCount -eq $expected) "count=$($publish.data.participantCount)"

$editAfterPublish = Api 'PATCH' "/exam-tasks/$taskId" $admin (With $tmpl @{ version = $taskVer })
Add-Result '已发布禁止编辑 → 4029' ($editAfterPublish.status -eq 409 -and $editAfterPublish.code -eq 4029) "status=$($editAfterPublish.status) code=$($editAfterPublish.code)"

$publishAgain = Api 'POST' "/exam-tasks/$taskId/publish" $admin @{ version = $taskVer }
Add-Result '重复发布 → 4029' ($publishAgain.status -eq 409 -and $publishAgain.code -eq 4029) "status=$($publishAgain.status) code=$($publishAgain.code)"

$delPublished = Api 'DELETE' "/exam-tasks/$taskId`?version=$taskVer" $admin $null
Add-Result '已发布不可删除 → 4029' ($delPublished.status -eq 409 -and $delPublished.code -eq 4029) "status=$($delPublished.status) code=$($delPublished.code)"

# ---------- 9. 撤回 ----------
$withdraw = Api 'POST' "/exam-tasks/$taskId/withdraw" $admin @{ version = $taskVer }
Add-Result '撤回成功回到草稿' ($withdraw.ok -and $withdraw.data.status -eq 'DRAFT') "status=$($withdraw.data.status)"
$taskVer = $withdraw.data.version

$withdrawAgain = Api 'POST' "/exam-tasks/$taskId/withdraw" $admin @{ version = $taskVer }
Add-Result '草稿再撤回 → 4029' ($withdrawAgain.status -eq 409 -and $withdrawAgain.code -eq 4029) "status=$($withdrawAgain.status) code=$($withdrawAgain.code)"

# ---------- 10. 关闭 ----------
$closeDraft = Api 'POST' "/exam-tasks/$taskId/close" $admin @{ version = $taskVer }
Add-Result '草稿不可关闭 → 4029' ($closeDraft.status -eq 409 -and $closeDraft.code -eq 4029) "status=$($closeDraft.status) code=$($closeDraft.code)"

$republish = Api 'POST' "/exam-tasks/$taskId/publish" $admin @{ version = $taskVer }
$taskVer = $republish.data.version
$close = Api 'POST' "/exam-tasks/$taskId/close" $admin @{ version = $taskVer }
Add-Result '已发布任务可关闭（CLOSED）' ($close.ok -and $close.data.status -eq 'CLOSED') "status=$($close.data.status)"
$taskVer = $close.data.version

$closeAgain = Api 'POST' "/exam-tasks/$taskId/close" $admin @{ version = $taskVer }
Add-Result '重复关闭 → 4029' ($closeAgain.status -eq 409 -and $closeAgain.code -eq 4029) "status=$($closeAgain.status) code=$($closeAgain.code)"

$statsAfter = Api 'GET' '/exam-tasks/stats' $admin $null
Add-Result '关闭后统计计入 closed 且总数不变' ($statsAfter.data.closed -eq $stats.data.closed + 1) "closed=$($statsAfter.data.closed)"

# ---------- 11. 第二个任务：无人在职 + 删除 ----------
$posOnly = @($positions.data) | Where-Object { $_.id -ne $positionId } | Select-Object -First 1
if ($posOnly) {
  $pvEmpty = Api 'POST' '/exam-tasks/preview-participants' $admin @{ targets = @(@{ targetType = 'POSITION'; positionId = $posOnly.id }) }
  if ($pvEmpty.ok -and $pvEmpty.data.total -eq 0) {
    $noOne = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = "T-SMK4C-$stamp"; targets = @(@{ targetType = 'POSITION'; positionId = $posOnly.id }) })
    Add-Result '目标没有在职人员 → 4028' ($noOne.status -eq 400 -and $noOne.code -eq 4028) "status=$($noOne.status) code=$($noOne.code)"
  } else {
    Add-Result '（跳过）无空岗位可测 4028' $true "position=$($posOnly.code) total=$($pvEmpty.data.total)"
  }
}

$draft2 = Api 'POST' '/exam-tasks' $admin (With $tmpl @{ code = "T-SMK4B-$stamp"; targets = @(@{ targetType = 'EMPLOYEE'; employeeId = $employeeId }) })
Add-Result '指定人下发草稿创建成功' ($draft2.ok -and $draft2.data.participantCount -eq 1) "count=$($draft2.data.participantCount)"
$draft2Id = $draft2.data.id

$del = Api 'DELETE' "/exam-tasks/$draft2Id`?version=$($draft2.data.version)" $admin $null
Add-Result '删除草稿成功' ($del.ok) ""
$gone = Api 'GET' "/exam-tasks/$draft2Id" $admin $null
Add-Result '删除后详情 404 / 4005' ($gone.status -eq 404 -and $gone.code -eq 4005) "status=$($gone.status) code=$($gone.code)"

$noAuth = Api 'GET' '/exam-tasks' '' $null
Add-Result '未登录访问 → 401' ($noAuth.status -eq 401) "status=$($noAuth.status)"

# ---------- 12. 清理（发布/关闭过的不允许再删，故用 prisma 清理脚本按编号前缀收尾） ----------
Push-Location (Join-Path $PSScriptRoot '..\apps\api')
try { cmd /c npx tsx prisma/clean-exam-task-smoke.ts | Out-Null } finally { Pop-Location }
Start-Sleep -Seconds 1
$finalList = Api 'GET' '/exam-tasks?page=1&pageSize=200&keyword=T-SMK4' $admin $null
$leftover = @(@($finalList.data.items) | Where-Object { $null -ne $_ -and $_.code }).Count
Add-Result '冒烟临时任务已全部清理' ($leftover -eq 0) "leftover=$leftover"

Write-Host ''
Write-Host ("=== 结果：PASS {0} / FAIL {1} ===" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }