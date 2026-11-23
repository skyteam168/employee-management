# M1-04 员工 360 视图（A 段）冒烟
# 覆盖：聚合接口 200 / 404 / 400、档案块与员工列表一致、
#       技能块条数与缺口统计与 /skills 接口一致、证书块条数与到期汇总与 /certificates 一致、
#       考核 / 谈话 / 考试三块固定 MODULE_PENDING 占位、
#       区块级权限降级（无功能权限的账号得到 FORBIDDEN 而不是整接口报错）、
#       数据范围 403、只读（调用前后技能/证书条数不变）
# 前置：apps/api 运行在 3200，已执行 seed（演示员工 NV0001 / NV0004 / NV0008 就绪）
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$base = 'http://localhost:3200/api/v1'
$script:pass = 0
$script:fail = 0

function Add-Result([string]$name, [bool]$ok, [string]$info) {
  if ($ok) { $script:pass++; Write-Host ("  [PASS] {0} {1}" -f $name, $info) -ForegroundColor Green }
  else { $script:fail++; Write-Host ("  [FAIL] {0} {1}" -f $name, $info) -ForegroundColor Red }
}

function Get-Token([string]$user, [string]$pw) {
  $body = @{ username = $user; password = $pw } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body $body
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $req = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $req.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6))
    $req.ContentType = 'application/json; charset=utf-8'
  }
  try {
    $res = Invoke-WebRequest @req
    $parsed = $null
    if ($res.Content) { $parsed = $res.Content | ConvertFrom-Json }
    return @{ ok = $true; status = [int]$res.StatusCode; body = $parsed }
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return @{ ok = $false; status = $status; body = $null }
  }
}

# 兼容数组与分页对象两种返回
function Items($envelope) {
  if ($null -eq $envelope -or $null -eq $envelope.body -or $null -eq $envelope.body.data) { return @() }
  $data = $envelope.body.data
  if ($data -is [System.Array]) { return @($data) }
  if ($null -ne $data.items) { return @($data.items) }
  return @($data)
}

function Calc-Summary($certItems) {
  $expired = @($certItems | Where-Object { $_.status -eq 'EXPIRED' }).Count
  $within = {
    param($n)
    @($certItems | Where-Object { $null -ne $_.daysLeft -and $_.daysLeft -ge 0 -and $_.daysLeft -le $n }).Count
  }
  return @{
    expired = $expired
    within30 = (& $within 30)
    within60 = (& $within 60)
    within90 = (& $within 90)
  }
}

$adminT = Get-Token 'admin' (('Admin') + '@' + '2026')
$hrT = Get-Token 'hr01' (('Hr') + '@' + '2026')
$mgrT = Get-Token 'mgr01' (('Mgr') + '@' + '2026')
$leaderT = Get-Token 'leader01' (('Leader') + '@' + '2026')
$workerT = Get-Token 'worker01' (('Worker') + '@' + '2026')

$empAll = Items (Api 'Get' '/employees?pageSize=100' $adminT)
function Find-Emp([string]$no) { return $empAll | Where-Object { $_.employeeNo -eq $no } | Select-Object -First 1 }
$nv0001 = Find-Emp 'NV0001'
$nv0004 = Find-Emp 'NV0004'
$nv0008 = Find-Emp 'NV0008'
if (-not $nv0001 -or -not $nv0004 -or -not $nv0008) { throw '演示员工 NV0001/NV0004/NV0008 缺失，请先执行 pnpm db:seed' }

Write-Host "`n== 1. 聚合结构与档案块 =="
$view = Api 'Get' "/employees/$($nv0001.id)/360" $adminT
Add-Result '聚合接口返回 200' ($view.ok -and $view.status -eq 200) "status=$($view.status)"
$d = $view.body.data
Add-Result '档案块与员工列表一致' ($null -ne $d.profile -and $d.profile.id -eq $nv0001.id -and $d.profile.employeeNo -eq 'NV0001') "employeeNo=$($d.profile.employeeNo) dept=$($d.profile.deptName)"
Add-Result '档案块含部门/岗位/入职日期' ($null -ne $d.profile.deptName -and $null -ne $d.profile.hireDate) "dept=$($d.profile.deptName) hire=$($d.profile.hireDate)"
Add-Result 'generatedAt 为有效时间' (-not [string]::IsNullOrWhiteSpace($d.generatedAt) -and $null -ne ([datetime]$d.generatedAt)) "generatedAt=$($d.generatedAt)"
Add-Result '五块结构齐全' ($null -ne $d.skills -and $null -ne $d.certificates -and $null -ne $d.talks -and $null -ne $d.appraisals -and $null -ne $d.exams) 'skills/certificates/talks/appraisals/exams'

Write-Host "`n== 2. 技能块 / 证书块与既有接口同源 =="
foreach ($no in @('NV0001', 'NV0004', 'NV0008')) {
  $emp = Find-Emp $no
  $v = Api 'Get' "/employees/$($emp.id)/360" $adminT
  $skillItems = @(Items (Api 'Get' "/employees/$($emp.id)/skills" $adminT))
  $certItems = @(Items (Api 'Get' "/employees/$($emp.id)/certificates" $adminT))
  $vd = $v.body.data
  $gap = @($skillItems | Where-Object { $_.gap }).Count
  $req = @($skillItems | Where-Object { $null -ne $_.requiredLevel }).Count
  $sum = Calc-Summary $certItems

  Add-Result "$no 技能块条数一致" ($vd.skills.status -eq 'READY' -and $vd.skills.total -eq $skillItems.Count) "360=$($vd.skills.total) api=$($skillItems.Count)"
  Add-Result "$no 技能缺口统计一致" ($vd.skills.gapCount -eq $gap -and $vd.skills.requiredCount -eq $req) "gap=$($vd.skills.gapCount)/$gap req=$($vd.skills.requiredCount)/$req"
  Add-Result "$no 证书块条数一致" ($vd.certificates.status -eq 'READY' -and $vd.certificates.total -eq $certItems.Count) "360=$($vd.certificates.total) api=$($certItems.Count)"
  $cs = $vd.certificates.summary
  Add-Result "$no 到期汇总口径一致" ($cs.expired -eq $sum.expired -and $cs.within30 -eq $sum.within30 -and $cs.within60 -eq $sum.within60 -and $cs.within90 -eq $sum.within90) "expired=$($cs.expired) 30=$($cs.within30) 60=$($cs.within60) 90=$($cs.within90)"
  Add-Result "$no 考核/谈话/考试为未上线占位" ($vd.talks.status -eq 'MODULE_PENDING' -and $vd.appraisals.status -eq 'MODULE_PENDING' -and $vd.exams.status -eq 'MODULE_PENDING' -and $vd.talks.total -eq 0 -and $vd.appraisals.total -eq 0 -and $vd.exams.total -eq 0) "talks/appraisals/exams=$($vd.talks.status)/$($vd.appraisals.status)/$($vd.exams.status)"
}

Write-Host "`n== 3. 异常与数据范围 =="
$notFound = Api 'Get' '/employees/00000000-0000-4000-8000-000000000000/360' $adminT
Add-Result '不存在的员工返回 404' (-not $notFound.ok -and $notFound.status -eq 404) "status=$($notFound.status)"
$badUuid = Api 'Get' '/employees/not-a-uuid/360' $adminT
Add-Result '非法员工 id 返回 400' (-not $badUuid.ok -and $badUuid.status -eq 400) "status=$($badUuid.status)"
$workerOther = Api 'Get' "/employees/$($nv0004.id)/360" $workerT
Add-Result '员工本人读他人 360 返回 403' (-not $workerOther.ok -and $workerOther.status -eq 403) "status=$($workerOther.status)"
$workerSelf = Api 'Get' "/employees/$($nv0001.id)/360" $workerT
Add-Result '员工本人读自己 360 可看技能与证书' ($workerSelf.ok -and $workerSelf.body.data.skills.status -eq 'READY' -and $workerSelf.body.data.certificates.status -eq 'READY') "skills=$($workerSelf.body.data.skills.status) certs=$($workerSelf.body.data.certificates.status)"

Write-Host "`n== 4. 区块级权限降级（不使整个接口失败） =="
$leaderView = Api 'Get' "/employees/$($nv0001.id)/360" $leaderT
Add-Result '班组长可看档案块（数据范围内）' ($leaderView.ok -and $leaderView.status -eq 200 -and $leaderView.body.data.profile.employeeNo -eq 'NV0001') "status=$($leaderView.status)"
Add-Result '无技能权限时技能块降级为 FORBIDDEN' ($leaderView.ok -and $leaderView.body.data.skills.status -eq 'FORBIDDEN' -and $leaderView.body.data.skills.total -eq 0) "skills=$($leaderView.body.data.skills.status)"
Add-Result '无证书权限时证书块降级为 FORBIDDEN' ($leaderView.ok -and $leaderView.body.data.certificates.status -eq 'FORBIDDEN' -and $leaderView.body.data.certificates.summary.expired -eq 0) "certs=$($leaderView.body.data.certificates.status)"
$mgrView = Api 'Get' "/employees/$($nv0001.id)/360" $mgrT
Add-Result '车间经理技能/证书块为 READY' ($mgrView.ok -and $mgrView.body.data.skills.status -eq 'READY' -and $mgrView.body.data.certificates.status -eq 'READY') "skills=$($mgrView.body.data.skills.status) certs=$($mgrView.body.data.certificates.status)"
$hrView = Api 'Get' "/employees/$($nv0008.id)/360" $hrT
Add-Result '人事管理员跨车间可读 360' ($hrView.ok -and $hrView.status -eq 200 -and $hrView.body.data.profile.employeeNo -eq 'NV0008') "status=$($hrView.status)"

Write-Host "`n== 5. 只读校验（360 不改数据） =="
$before = (Api 'Get' '/certificates/expiring?days=90' $adminT).body.data.summary
$null = Api 'Get' "/employees/$($nv0001.id)/360" $adminT
$after = (Api 'Get' '/certificates/expiring?days=90' $adminT).body.data.summary
Add-Result '调用 360 前后证书提醒汇总不变' ($before.expired -eq $after.expired -and $before.within30 -eq $after.within30 -and $before.within60 -eq $after.within60 -and $before.within90 -eq $after.within90) "before=$($before.expired)/$($before.within30)/$($before.within60)/$($before.within90) after=$($after.expired)/$($after.within30)/$($after.within60)/$($after.within90)"

Write-Host "`n==== 结果：$script:pass PASS / $script:fail FAIL ===="
if ($script:fail -gt 0) { exit 1 }