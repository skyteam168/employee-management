# M2-02 谈话跟进事项冒烟
# 覆盖：跟进事项增/改/删/完成、待办列表与统计同口径、逾期与剩余天数后端计算、
#       功能权限 403、数据范围（跨车间 404 且列表不串数据）、机密谈话待办遮蔽、
#       乐观锁 409、参数校验 400/404、软删后不可见、审计留痕
# 前置：apps/api 已在 3200 启动；已应用迁移 20261123023413_talk_follow_up_m2_02；
#       已重跑 prisma db seed（写入 talk:followup:read / talk:followup:update 并授权）
# 说明：脚本自建 SMOKE-FU-* 谈话与待办，结尾清理（软删），不动演示数据
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$base = 'http://localhost:3200/api/v1'
$script:pass = 0
$script:fail = 0

function Add-Result([string]$name, [bool]$ok, [string]$info) {
  if ($ok) { $script:pass++; Write-Host ("  [PASS] {0} {1}" -f $name, $info) -ForegroundColor Green }
  else { $script:fail++; Write-Host ("  [FAIL] {0} {1}" -f $name, $info) -ForegroundColor Red }
}

function Get-Token([string]$user, [string]$pass) {
  $body = @{ username = $user; password = $pass } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6))
    $args.ContentType = 'application/json; charset=utf-8'
  }
  try {
    $res = Invoke-WebRequest @args
    $parsed = $null
    if ($res.Content) { $parsed = $res.Content | ConvertFrom-Json }
    return @{ ok = $true; status = $res.StatusCode; body = $parsed }
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return @{ ok = $false; status = $status; body = $null }
  }
}

# 逾期判定以服务器 UTC 当天零点为界，脚本同样用 UTC 日期，避免本地时区偏差
$today = [DateTime]::UtcNow.Date
$overdueDate = $today.AddDays(-3).ToString('yyyy-MM-dd')
$soonDate = $today.AddDays(2).ToString('yyyy-MM-dd')

$adminT  = Get-Token 'admin'    ('Admin'   + '@' + '2026')
$hrT     = Get-Token 'hr01'     ('Hr'      + '@' + '2026')
$mgrT    = Get-Token 'mgr01'    ('Mgr'     + '@' + '2026')
$leaderT = Get-Token 'leader01' ('Leader'  + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker'  + '@' + '2026')

Write-Host "`n== 0. 清理上次遗留冒烟数据 =="
$old = Api 'Get' '/talks?keyword=SMOKE-FU&pageSize=100' $adminT
$removed = 0
if ($old.ok -and $old.body.data.items) {
  foreach ($row in @($old.body.data.items)) {
    $del = Api 'Delete' "/talks/$($row.id)" $adminT
    if ($del.ok) { $removed++ }
  }
}
Add-Result '清理遗留冒烟谈话' $true "removed=$removed"

Write-Host "`n== 1. 准备数据（范围内 / 范围外员工 + 谈话） =="
$adminEmps = @((Api 'Get' '/employees?pageSize=100' $adminT).body.data.items)
$mgrEmps   = @((Api 'Get' '/employees?pageSize=100' $mgrT).body.data.items)
$mgrIds    = @($mgrEmps | ForEach-Object { $_.id })
$inMgr     = $mgrEmps | Select-Object -First 1
$outMgr    = $adminEmps | Where-Object { $mgrIds -notcontains $_.id } | Select-Object -First 1
Add-Result '取到车间经理范围内员工' ($null -ne $inMgr) "in=$($inMgr.employeeNo)"
Add-Result '取到车间经理范围外员工' ($null -ne $outMgr) "out=$($outMgr.employeeNo)"

$talkBody = @{ employeeId = $inMgr.id; talkAt = $today.ToString('yyyy-MM-dd'); type = 'ROUTINE'; secrecy = 'NORMAL'; topic = 'SMOKE-FU-TALK'; content = '冒烟用谈话记录'; talkerName = '冒烟机器人' }
$talk = Api 'Post' '/talks' $adminT $talkBody
Add-Result '范围内谈话创建成功' ($talk.status -eq 201) "status=$($talk.status)"
$talkId = $talk.body.data.id

$outTalkBody = @{ employeeId = $outMgr.id; talkAt = $today.ToString('yyyy-MM-dd'); type = 'ROUTINE'; secrecy = 'NORMAL'; topic = 'SMOKE-FU-TALK-OUT'; content = '范围外冒烟谈话'; talkerName = '冒烟机器人' }
$outTalk = Api 'Post' '/talks' $adminT $outTalkBody
$outTalkId = $outTalk.body.data.id

$secretTalkBody = @{ employeeId = $inMgr.id; talkAt = $today.ToString('yyyy-MM-dd'); type = 'DISCIPLINE'; secrecy = 'CONFIDENTIAL'; topic = 'SMOKE-FU-SECRET-TALK'; content = '机密冒烟内容'; talkerName = '冒烟机器人' }
$secretTalk = Api 'Post' '/talks' $adminT $secretTalkBody
Add-Result '机密谈话创建成功' ($secretTalk.status -eq 201) "status=$($secretTalk.status)"
$secretTalkId = $secretTalk.body.data.id

Write-Host "`n== 2. 新建跟进事项（逾期 + 临期） =="
$fu1 = Api 'Post' "/talks/$talkId/follow-ups" $adminT @{ title = 'SMOKE-FU-1 逾期事项'; ownerId = $inMgr.id; dueDate = $overdueDate; remark = '冒烟逾期' }
Add-Result '新建跟进事项 201' ($fu1.status -eq 201) "status=$($fu1.status)"
$fu1Id = $fu1.body.data.id
Add-Result '逾期天数由后端计算' ($fu1.body.data.overdueDays -eq 3) "overdueDays=$($fu1.body.data.overdueDays) dueDate=$($fu1.body.data.dueDate)"
Add-Result '剩余天数为负（已过期）' ($fu1.body.data.daysLeft -eq -3) "daysLeft=$($fu1.body.data.daysLeft)"
Add-Result '截止日期为 YYYY-MM-DD' ($fu1.body.data.dueDate -match '^\d{4}-\d{2}-\d{2}$') "dueDate=$($fu1.body.data.dueDate)"
Add-Result '默认状态 PENDING 且版本 1' ($fu1.body.data.status -eq 'PENDING' -and $fu1.body.data.version -eq 1) "status=$($fu1.body.data.status) version=$($fu1.body.data.version)"
Add-Result '带出谈话上下文（主题/员工/部门）' ([bool]$fu1.body.data.talkTopic -and [bool]$fu1.body.data.employeeNo) "topic=$($fu1.body.data.talkTopic) emp=$($fu1.body.data.employeeNo)"
Add-Result '责任人姓名回显' ($fu1.body.data.ownerName -eq $inMgr.displayName) "owner=$($fu1.body.data.ownerName)"

$fu2 = Api 'Post' "/talks/$talkId/follow-ups" $adminT @{ title = 'SMOKE-FU-2 临期事项'; ownerId = $inMgr.id; dueDate = $soonDate }
Add-Result '第二条未逾期事项创建成功' ($fu2.status -eq 201 -and $fu2.body.data.overdueDays -eq 0 -and $fu2.body.data.daysLeft -eq 2) "overdue=$($fu2.body.data.overdueDays) left=$($fu2.body.data.daysLeft)"
$fu2Id = $fu2.body.data.id

$secretFu = Api 'Post' "/talks/$secretTalkId/follow-ups" $adminT @{ title = 'SMOKE-FU-SECRET 机密谈话待办'; dueDate = $soonDate }
Add-Result '机密谈话下可建待办' ($secretFu.status -eq 201) "status=$($secretFu.status)"
$secretFuId = $secretFu.body.data.id

$outFu = Api 'Post' "/talks/$outTalkId/follow-ups" $adminT @{ title = 'SMOKE-FU-OUT 范围外待办'; dueDate = $overdueDate }
Add-Result '范围外谈话待办创建成功' ($outFu.status -eq 201) "status=$($outFu.status)"
$outFuId = $outFu.body.data.id

Write-Host "`n== 3. 列表 / 统计同口径 =="
$byTalk = Api 'Get' "/talks/$talkId/follow-ups" $adminT
Add-Result '详情抽屉接口返回该谈话 2 条' ($byTalk.ok -and $byTalk.body.data.Count -eq 2) "count=$($byTalk.body.data.Count)"

$sum = Api 'Get' "/talks/follow-ups/summary?talkId=$talkId" $adminT
Add-Result '统计 total=2' ($sum.body.data.total -eq 2) "total=$($sum.body.data.total)"
Add-Result '统计 pending=2 / overdue=1 / dueSoon=1 / done=0' ($sum.body.data.pending -eq 2 -and $sum.body.data.overdue -eq 1 -and $sum.body.data.dueSoon -eq 1 -and $sum.body.data.done -eq 0) "pending=$($sum.body.data.pending) overdue=$($sum.body.data.overdue) dueSoon=$($sum.body.data.dueSoon) done=$($sum.body.data.done)"

$fuList = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU&page=1&pageSize=50' $adminT
Add-Result '待办列表可读（关键字过滤）' ($fuList.ok -and $fuList.body.data.total -ge 4) "total=$($fuList.body.data.total)"
$pendingOnly = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU&status=PENDING&pageSize=50' $adminT
$pendingLeak = @($pendingOnly.body.data.items | Where-Object { $_.status -ne 'PENDING' }).Count
Add-Result '状态筛选 PENDING 生效' ($pendingOnly.ok -and $pendingLeak -eq 0 -and $pendingOnly.body.data.total -ge 1) "total=$($pendingOnly.body.data.total) leak=$pendingLeak"
$overdueOnly = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU&overdue=true&pageSize=50' $adminT
$overdueOk = @($overdueOnly.body.data.items | Where-Object { $_.overdueDays -le 0 }).Count -eq 0
Add-Result '只看逾期筛选生效' ($overdueOnly.ok -and $overdueOk -and $overdueOnly.body.data.total -ge 2) "total=$($overdueOnly.body.data.total)"
$rangeList = Api 'Get' "/talks/follow-ups?dueFrom=$overdueDate&dueTo=$overdueDate&keyword=SMOKE-FU&pageSize=50" $adminT
Add-Result '截止日期区间筛选生效' (($rangeList.body.data.items | Where-Object { $_.dueDate -ne $overdueDate }).Count -eq 0) "total=$($rangeList.body.data.total)"
$orderOk = $true
$statusSeq = @($byTalk.body.data | ForEach-Object { $_.status })
if ($statusSeq.Count -ge 2 -and $statusSeq[0] -ne 'PENDING') { $orderOk = $false }
Add-Result '待办排在已完成之前' $orderOk "seq=$($statusSeq -join ',')"

Write-Host "`n== 4. 完成 / 撤销完成 =="
$done = Api 'Patch' "/talks/$talkId/follow-ups/$fu1Id" $adminT @{ status = 'DONE'; version = 1 }
Add-Result '标记完成成功并写入完成时间' ($done.ok -and $done.body.data.status -eq 'DONE' -and [bool]$done.body.data.doneAt) "status=$($done.body.data.status) doneAt=$($done.body.data.doneAt)"
Add-Result '版本号自增到 2' ($done.body.data.version -eq 2) "version=$($done.body.data.version)"
Add-Result '完成后逾期天数归零' ($done.body.data.overdueDays -eq 0) "overdueDays=$($done.body.data.overdueDays)"
$sumDone = Api 'Get' "/talks/follow-ups/summary?talkId=$talkId" $adminT
Add-Result '统计随之变化（done=1 / overdue=0）' ($sumDone.body.data.done -eq 1 -and $sumDone.body.data.overdue -eq 0) "done=$($sumDone.body.data.done) overdue=$($sumDone.body.data.overdue)"

$reopen = Api 'Patch' "/talks/$talkId/follow-ups/$fu1Id" $adminT @{ status = 'PENDING'; version = 2 }
Add-Result '撤销完成清空完成时间' ($reopen.ok -and $reopen.body.data.status -eq 'PENDING' -and -not $reopen.body.data.doneAt) "status=$($reopen.body.data.status) doneAt=$($reopen.body.data.doneAt)"
Add-Result '撤销后重新计入逾期' ($reopen.body.data.overdueDays -eq 3) "overdueDays=$($reopen.body.data.overdueDays)"

$edit = Api 'Patch' "/talks/$talkId/follow-ups/$fu2Id" $adminT @{ title = 'SMOKE-FU-2 临期事项（改）'; dueDate = $today.AddDays(10).ToString('yyyy-MM-dd'); version = 1 }
Add-Result '编辑事项与截止日期生效' ($edit.ok -and $edit.body.data.title -like '*改*' -and $edit.body.data.daysLeft -eq 10) "title=$($edit.body.data.title) left=$($edit.body.data.daysLeft)"

Write-Host "`n== 5. 乐观锁与参数校验 =="
$stale = Api 'Patch' "/talks/$talkId/follow-ups/$fu1Id" $adminT @{ title = 'SMOKE-FU-1 stale'; version = 1 }
Add-Result '过期版本号返回 409' ($stale.status -eq 409) "status=$($stale.status)"
$badDate = Api 'Post' "/talks/$talkId/follow-ups" $adminT @{ title = 'SMOKE-FU-BAD-DATE'; dueDate = '2026/12/01' }
Add-Result '非法日期格式返回 400' ($badDate.status -eq 400) "status=$($badDate.status)"
$badStatus = Api 'Patch' "/talks/$talkId/follow-ups/$fu1Id" $adminT @{ status = 'XXX'; version = 3 }
Add-Result '未知状态返回 400' ($badStatus.status -eq 400) "status=$($badStatus.status)"
$badOwner = Api 'Post' "/talks/$talkId/follow-ups" $adminT @{ title = 'SMOKE-FU-BAD-OWNER'; dueDate = $soonDate; ownerId = [guid]::NewGuid().ToString() }
Add-Result '责任人不存在返回 404' ($badOwner.status -eq 404) "status=$($badOwner.status)"
$emptyTitle = Api 'Post' "/talks/$talkId/follow-ups" $adminT @{ title = ''; dueDate = $soonDate }
Add-Result '空事项返回 400' ($emptyTitle.status -eq 400) "status=$($emptyTitle.status)"

Write-Host "`n== 6. 功能权限 =="
Add-Result '员工账号读待办 403' ((Api 'Get' '/talks/follow-ups' $workerT).status -eq 403)
Add-Result '员工账号建待办 403' ((Api 'Post' "/talks/$talkId/follow-ups" $workerT @{ title = 'SMOKE-FU-403'; dueDate = $soonDate }).status -eq 403)
Add-Result '员工账号读谈话待办 403' ((Api 'Get' "/talks/$talkId/follow-ups" $workerT).status -eq 403)
Add-Result '员工账号改待办 403' ((Api 'Patch' "/talks/$talkId/follow-ups/$fu1Id" $workerT @{ status = 'DONE'; version = 3 }).status -eq 403)
Add-Result '员工账号删待办 403' ((Api 'Delete' "/talks/$talkId/follow-ups/$fu1Id" $workerT).status -eq 403)

Write-Host "`n== 7. 数据范围（车间经理） =="
$mgrOutRead = Api 'Get' "/talks/$outTalkId/follow-ups" $mgrT
Add-Result '跨车间读谈话待办 404' ($mgrOutRead.status -eq 404) "status=$($mgrOutRead.status)"
$mgrOutWrite = Api 'Post' "/talks/$outTalkId/follow-ups" $mgrT @{ title = 'SMOKE-FU-X'; dueDate = $soonDate }
Add-Result '跨车间建待办 404' ($mgrOutWrite.status -eq 404) "status=$($mgrOutWrite.status)"
$mgrOutPatch = Api 'Patch' "/talks/$outTalkId/follow-ups/$outFuId" $mgrT @{ title = 'SMOKE-FU-X'; version = 1 }
Add-Result '跨车间改待办 404' ($mgrOutPatch.status -eq 404) "status=$($mgrOutPatch.status)"
$mgrList = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU&pageSize=50' $mgrT
$leak = @($mgrList.body.data.items | Where-Object { $_.talkId -eq $outTalkId }).Count
Add-Result '车间经理列表不串范围外待办' ($mgrList.ok -and $leak -eq 0) "leak=$leak total=$($mgrList.body.data.total)"
$mgrIn = @($mgrList.body.data.items | Where-Object { $_.talkId -eq $talkId }).Count
Add-Result '车间经理可见范围内待办' ($mgrIn -ge 1) "inScope=$mgrIn"
$mgrSummary = Api 'Get' '/talks/follow-ups/summary?keyword=SMOKE-FU' $mgrT
$mgrSumOk = $mgrSummary.ok -and $mgrSummary.body.data.total -eq $mgrList.body.data.total
Add-Result '车间经理统计与列表同口径' $mgrSumOk "summary=$($mgrSummary.body.data.total) list=$($mgrList.body.data.total)"

$leaderList = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU&pageSize=50' $leaderT
$leaderLeak = @($leaderList.body.data.items | Where-Object { $_.talkId -eq $outTalkId }).Count
Add-Result '班组长列表不串范围外待办' ($leaderList.ok -and $leaderLeak -eq 0) "leak=$leaderLeak total=$($leaderList.body.data.total)"

Write-Host "`n== 8. 机密谈话待办遮蔽 =="
$secretByLeader = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU-SECRET&pageSize=50' $leaderT
Add-Result '无敏感权限者列表看不到机密待办' ($secretByLeader.ok -and $secretByLeader.body.data.total -eq 0) "total=$($secretByLeader.body.data.total)"
$secretTalkByLeader = Api 'Get' "/talks/$secretTalkId/follow-ups" $leaderT
Add-Result '无敏感权限者读机密谈话待办 403' ($secretTalkByLeader.status -eq 403) "status=$($secretTalkByLeader.status)"
$secretByAdmin = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU-SECRET&pageSize=50' $adminT
Add-Result '有敏感权限者可读机密待办' ($secretByAdmin.body.data.total -ge 1) "total=$($secretByAdmin.body.data.total)"

Write-Host "`n== 9. 软删除与审计 =="
$delFu = Api 'Delete' "/talks/$talkId/follow-ups/$fu2Id" $adminT
Add-Result '删除跟进事项成功' ($delFu.ok) "status=$($delFu.status)"
$afterDel = Api 'Get' "/talks/$talkId/follow-ups" $adminT
$gone = @($afterDel.body.data | Where-Object { $_.id -eq $fu2Id }).Count
Add-Result '删除后详情不再返回该事项' ($gone -eq 0 -and $afterDel.body.data.Count -eq 1) "remain=$($afterDel.body.data.Count)"
$sumAfterDel = Api 'Get' "/talks/follow-ups/summary?talkId=$talkId" $adminT
Add-Result '删除后统计同步减少' ($sumAfterDel.body.data.total -eq 1) "total=$($sumAfterDel.body.data.total)"
$delAgain = Api 'Delete' "/talks/$talkId/follow-ups/$fu2Id" $adminT
Add-Result '重复删除返回 404' ($delAgain.status -eq 404) "status=$($delAgain.status)"

$audit = Api 'Get' '/audit-logs?module=talk&pageSize=50' $adminT
$actions = @($audit.body.data.items | ForEach-Object { $_.action })
Add-Result '审计含 followup-create' ($actions -contains 'followup-create') "actions=$($actions -join ',')"
Add-Result '审计含 followup-update' ($actions -contains 'followup-update') ""
Add-Result '审计含 followup-delete' ($actions -contains 'followup-delete') ""

Write-Host "`n== 10. 清理 =="
foreach ($tid in @($talkId, $outTalkId, $secretTalkId)) {
  if ($tid) { [void](Api 'Delete' "/talks/$tid" $adminT) }
}
$left = Api 'Get' '/talks/follow-ups?keyword=SMOKE-FU&pageSize=100' $adminT
Add-Result '冒烟数据已清理（软删后列表为空）' ($left.ok -and $left.body.data.total -eq 0) "left=$($left.body.data.total)"

Write-Host ("`n=== M2-02 冒烟结果：{0} PASS / {1} FAIL ===" -f $script:pass, $script:fail) -ForegroundColor Cyan
if ($script:fail -gt 0) { exit 1 }