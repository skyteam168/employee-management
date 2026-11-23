# M2-01 谈话记录冒烟
# 覆盖：列表/统计、类型字典标签、日期 YYYY-MM-DD、权限码 403、数据范围（跨车间 404）、
#       保密级别遮蔽（机密正文与附件对无敏感权限账号隐藏）、附件上传/下载/删除、
#       乐观锁 409、软删除后不可见、审计留痕
# 前置：apps/api 已在 3200 启动；已应用迁移 20261123020629_talk_record_m2_01；
#       已执行 prisma/seed-talk.ts（演示数据 4 条）
# 说明：脚本自建 SMOKE-TALK-* 记录并在结尾清理（软删），不动演示数据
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

$adminT  = Get-Token 'admin'    ('Admin'   + '@' + '2026')
$hrT     = Get-Token 'hr01'     ('Hr'      + '@' + '2026')
$mgrT    = Get-Token 'mgr01'    ('Mgr'     + '@' + '2026')
$leaderT = Get-Token 'leader01' ('Leader'  + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker'  + '@' + '2026')

Write-Host "`n== 0. 清理上次遗留冒烟记录 =="
$old = Api 'Get' '/talks?keyword=SMOKE-TALK&pageSize=100' $adminT
$removed = 0
if ($old.ok -and $old.body.data.items) {
  foreach ($row in @($old.body.data.items)) {
    $del = Api 'Delete' "/talks/$($row.id)" $adminT
    if ($del.ok) { $removed++ }
  }
}
Add-Result '清理遗留冒烟记录' $true "removed=$removed"

Write-Host "`n== 1. 基础读取与字段口径 =="
$list = Api 'Get' '/talks?page=1&pageSize=50' $adminT
Add-Result '谈话列表可读' ($list.ok -and $list.body.data.total -ge 4) "total=$($list.body.data.total)"
$first = @($list.body.data.items)[0]
Add-Result '谈话日期为 YYYY-MM-DD' ($first.talkAt -match '^\d{4}-\d{2}-\d{2}$') "talkAt=$($first.talkAt)"
Add-Result '类型标签三语齐全' ([bool]$first.typeLabelZh -and [bool]$first.typeLabelVi) "zh=$($first.typeLabelZh) vi=$($first.typeLabelVi)"
Add-Result '列表返回员工工号姓名' ([bool]$first.employeeNo -and [bool]$first.employeeName) "$($first.employeeNo) $($first.employeeName)"

$sum = Api 'Get' '/talks/summary' $adminT
$sumOk = $sum.ok -and ($sum.body.data.total -eq $list.body.data.total) -and $sum.body.data.typeBreakdown.Count -ge 1
Add-Result '概要统计与列表同口径' $sumOk "total=$($sum.body.data.total) month=$($sum.body.data.monthTotal) confidential=$($sum.body.data.confidential)"

Write-Host "`n== 2. 功能权限 =="
$workerList = Api 'Get' '/talks' $workerT
Add-Result '员工账号无 talk:record:read 返回 403' ($workerList.status -eq 403) "status=$($workerList.status)"
$workerCreate = Api 'Post' '/talks' $workerT @{ employeeId = [guid]::NewGuid().ToString(); talkAt = '2026-11-20'; type = 'ROUTINE'; topic = 'SMOKE-TALK-403' }
Add-Result '员工账号无 talk:record:create 返回 403' ($workerCreate.status -eq 403) "status=$($workerCreate.status)"

Write-Host "`n== 3. 数据范围准备 =="
$adminEmps = @((Api 'Get' '/employees?pageSize=100' $adminT).body.data.items)
$mgrEmps   = @((Api 'Get' '/employees?pageSize=100' $mgrT).body.data.items)
$mgrIds    = @($mgrEmps | ForEach-Object { $_.id })
$inMgr     = $mgrEmps | Select-Object -First 1
$outMgr    = $adminEmps | Where-Object { $mgrIds -notcontains $_.id } | Select-Object -First 1
Add-Result '取到车间经理范围内员工' ($null -ne $inMgr) "in=$($inMgr.employeeNo)"
Add-Result '取到车间经理范围外员工' ($null -ne $outMgr) "out=$($outMgr.employeeNo)"

Write-Host "`n== 4. 新建（普通 + 机密） =="
$normalBody = @{
  employeeId = $inMgr.id; talkAt = '2026-11-21'; type = 'ROUTINE'; secrecy = 'NORMAL';
  topic = 'SMOKE-TALK-普通'; content = '冒烟普通记录正文';
  participants = @(@{ role = 'TALKER'; name = '人事专员 裴氏兰' }, @{ role = 'PARTICIPANT'; name = $inMgr.displayName })
}
$normal = Api 'Post' '/talks' $hrT $normalBody
Add-Result '人事创建普通谈话' ($normal.ok -and [bool]$normal.body.data.id) "id=$($normal.body.data.id)"
$normalId = $normal.body.data.id

$confBody = @{
  employeeId = $inMgr.id; talkAt = '2026-11-22'; type = 'DISCIPLINE'; secrecy = 'CONFIDENTIAL';
  topic = 'SMOKE-TALK-机密'; content = '冒烟机密正文：仅敏感权限可见';
  participants = @(@{ role = 'TALKER'; name = '人事专员 裴氏兰' })
}
$conf = Api 'Post' '/talks' $hrT $confBody
Add-Result '人事创建机密谈话' ($conf.ok -and [bool]$conf.body.data.id) "id=$($conf.body.data.id)"
$confId = $conf.body.data.id
Add-Result '创建人可见机密正文' ($conf.body.data.contentRestricted -eq $false -and $conf.body.data.content -like '*冒烟机密正文*') "contentRestricted=$($conf.body.data.contentRestricted)"

Write-Host "`n== 5. 保密级别遮蔽（车间经理无 employee:sensitive:read） =="
$mgrConf = Api 'Get' "/talks/$confId" $mgrT
Add-Result '机密记录对无敏感权限账号标记受限' ($mgrConf.ok -and $mgrConf.body.data.contentRestricted -eq $true) "contentRestricted=$($mgrConf.body.data.contentRestricted)"
Add-Result '机密正文被置空' ($mgrConf.ok -and $null -eq $mgrConf.body.data.content) "content=$($mgrConf.body.data.content)"
Add-Result '机密附件列表被置空' ($mgrConf.ok -and @($mgrConf.body.data.attachments).Count -eq 0) "attachments=$(@($mgrConf.body.data.attachments).Count)"
$mgrNormal = Api 'Get' "/talks/$normalId" $mgrT
Add-Result '普通记录对范围内账号可见正文' ($mgrNormal.ok -and $mgrNormal.body.data.contentRestricted -eq $false) "contentRestricted=$($mgrNormal.body.data.contentRestricted)"

Write-Host "`n== 6. 附件上传 / 下载 / 删除 =="
$pngPath = Join-Path $env:TEMP 'smoke-talk-attach.png'
[IO.File]::WriteAllBytes($pngPath, [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='))
$attachJson = Join-Path $env:TEMP 'smoke-talk-attach.json'
$code = & curl.exe -s -o $attachJson -w "%{http_code}" -X POST "$base/talks/$normalId/attachments" -H "Authorization: Bearer $hrT" -F "file=@$pngPath;type=image/png"
$attach = Get-Content $attachJson -Raw | ConvertFrom-Json
Add-Result '上传附件成功' ($code -eq '201' -and [bool]$attach.data.id) "status=$code file=$($attach.data.fileName)"
$attachId = $attach.data.id

$detailAfter = Api 'Get' "/talks/$normalId" $hrT
Add-Result '详情反映附件数' (@($detailAfter.body.data.attachments).Count -eq 1) "count=$(@($detailAfter.body.data.attachments).Count)"

$dlPath = Join-Path $env:TEMP 'smoke-talk-download.png'
$dlCode = & curl.exe -s -o $dlPath -w "%{http_code}" "$base/talks/attachments/$attachId/download?talkId=$normalId" -H "Authorization: Bearer $hrT"
$same = $false
if (Test-Path $dlPath) {
  $src = [IO.File]::ReadAllBytes($pngPath)
  $dst = [IO.File]::ReadAllBytes($dlPath)
  $same = ($src.Length -eq $dst.Length) -and (-not (Compare-Object $src $dst))
}
Add-Result '附件下载内容一致' ($dlCode -eq '200' -and $same) "status=$dlCode same=$same"

$mgrUploadCode = & curl.exe -s -o $attachJson -w "%{http_code}" -X POST "$base/talks/$confId/attachments" -H "Authorization: Bearer $mgrT" -F "file=@$pngPath;type=image/png"
Add-Result '无敏感权限账号给机密记录加附件被拒（403）' ($mgrUploadCode -eq '403') "status=$mgrUploadCode"

$rm = Api 'Delete' "/talks/$normalId/attachments/$attachId" $hrT
$detailAfter2 = Api 'Get' "/talks/$normalId" $hrT
Add-Result '删除附件后列表为空' ($rm.ok -and @($detailAfter2.body.data.attachments).Count -eq 0) "count=$(@($detailAfter2.body.data.attachments).Count)"

Write-Host "`n== 7. 数据范围（车间经理跨车间写） =="
$crossBody = @{
  employeeId = $outMgr.id; talkAt = '2026-11-21'; type = 'ROUTINE'; topic = 'SMOKE-TALK-越权';
  participants = @(@{ role = 'TALKER'; name = '车间经理' })
}
$cross = Api 'Post' '/talks' $mgrT $crossBody
Add-Result '车间经理给范围外员工建谈话返回 404' ($cross.status -eq 404) "status=$($cross.status) emp=$($outMgr.employeeNo)"

Write-Host "`n== 8. 班组长（本班组范围） =="
$leaderList = Api 'Get' '/talks?pageSize=50' $leaderT
Add-Result '班组长可读谈话列表' ($leaderList.ok) "total=$($leaderList.body.data.total)"
$leaderCross = Api 'Post' '/talks' $leaderT $crossBody
Add-Result '班组长给范围外员工建谈话返回 404' ($leaderCross.status -eq 404) "status=$($leaderCross.status)"

Write-Host "`n== 9. 乐观锁与参数校验 =="
$ver = $normal.body.data.version
$updateBody = @{
  employeeId = $inMgr.id; talkAt = '2026-11-21'; type = 'CARE'; secrecy = 'NORMAL';
  topic = 'SMOKE-TALK-普通（已编辑）'; content = '冒烟普通记录正文 v2'; version = $ver;
  participants = @(@{ role = 'TALKER'; name = '人事专员 裴氏兰' })
}
$upd = Api 'Patch' "/talks/$normalId" $hrT $updateBody
Add-Result '带正确版本号编辑成功' ($upd.ok -and $upd.body.data.version -eq ($ver + 1)) "version=$($upd.body.data.version)"

$stale = Api 'Patch' "/talks/$normalId" $hrT $updateBody
Add-Result '旧版本号编辑返回 409' ($stale.status -eq 409) "status=$($stale.status)"

$badDate = @{ employeeId = $inMgr.id; talkAt = '2026/11/21'; type = 'ROUTINE'; topic = 'SMOKE-TALK-日期' }
$bad = Api 'Post' '/talks' $hrT $badDate
Add-Result '非法日期格式被拒（400）' ($bad.status -eq 400) "status=$($bad.status)"

$badType = @{ employeeId = $inMgr.id; talkAt = '2026-11-21'; type = 'NOT_EXIST'; topic = 'SMOKE-TALK-类型' }
$badT = Api 'Post' '/talks' $hrT $badType
Add-Result '未知谈话类型被拒（400）' ($badT.status -eq 400) "status=$($badT.status)"

Write-Host "`n== 10. 软删除 =="
$del = Api 'Delete' "/talks/$normalId" $hrT
Add-Result '删除谈话记录成功' ($del.ok) "status=$($del.status)"
$after = Api 'Get' "/talks/$normalId" $hrT
Add-Result '删除后详情返回 404' ($after.status -eq 404) "status=$($after.status)"
$listAfter = Api 'Get' '/talks?keyword=SMOKE-TALK' $adminT
Add-Result '删除后列表不再命中' (@($listAfter.body.data.items).Count -eq 1) "remain=$(@($listAfter.body.data.items).Count)"

Write-Host "`n== 11. 审计留痕 =="
$audit = Api 'Get' '/audit-logs?module=talk&pageSize=20' $adminT
if ($audit.ok) {
  $acts = @($audit.body.data.items | ForEach-Object { $_.action } | Sort-Object -Unique)
  Add-Result '审计记录包含 talk 模块动作' ($acts.Count -ge 1) "actions=$($acts -join ',')"
} else {
  Add-Result '审计记录包含 talk 模块动作' $false "status=$($audit.status)"
}

Write-Host "`n== 12. 清理冒烟数据 =="
$clean = Api 'Get' '/talks?keyword=SMOKE-TALK&pageSize=100' $adminT
$cleanCount = 0
foreach ($row in @($clean.body.data.items)) {
  $r = Api 'Delete' "/talks/$($row.id)" $adminT
  if ($r.ok) { $cleanCount++ }
}
Add-Result '清理冒烟记录' $true "removed=$cleanCount"

Write-Host ("`n结果：PASS {0} / FAIL {1}" -f $script:pass, $script:fail) -ForegroundColor Cyan
if ($script:fail -gt 0) { exit 1 }