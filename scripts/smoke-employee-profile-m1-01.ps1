# M1-01 员工子表冒烟：教育经历 / 合同 / 厂内调动 / 紧急联系人
# 覆盖：四类子表 CRUD、数据范围隔离(403)、无写权限 403、审计留痕、调动同步主档部门
# 前置：apps/api 已启动在 3200，已执行 seed（admin / mgr01 / worker01 可用）
# 说明：脚本自己创建数据并清理，不动演示数据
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
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body $body
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) { $args.Body = ($body | ConvertTo-Json -Depth 6); $args.ContentType = 'application/json' }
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

function Expect-Ok([string]$name, $res, [string]$info) {
  Add-Result $name ($res.ok -and ($res.status -eq 200 -or $res.status -eq 201)) "status=$($res.status) $info"
}

$adminT = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgrT = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker' + '@' + '2026')

# 取 admin 可见员工（第一条）作为被测对象
$adminList = (Api 'Get' '/employees?page=1&pageSize=50' $adminT).body.data
$target = $adminList.items[0]
Write-Host "`n被测员工：$($target.nameZh) / $($target.employeeNo) deptId=$($target.deptId)"

Write-Host "`n== 1. 教育经历 CRUD =="
$edu = Api 'Post' "/employees/$($target.id)/educations" $adminT @{
  school = 'Trường THPT Lê Quý Đôn'; major = '机械加工'; degree = '高中'
  startDate = '2018-09-01'; endDate = '2021-06-30'; graduated = $true; remark = 'M1-01 冒烟'
}
Expect-Ok '新增教育经历' $edu ''
$eduId = $edu.body.data.id
$eduList = Api 'Get' "/employees/$($target.id)/educations" $adminT
Add-Result '教育经历列表含新记录' (@($eduList.body.data | Where-Object { $_.id -eq $eduId }).Count -eq 1) "count=$($eduList.body.data.Count)"
$eduUpd = Api 'Patch' "/employees/$($target.id)/educations/$eduId" $adminT @{ school = 'Trường THPT Lê Quý Đôn (updated)' }
Add-Result '修改教育经历' ($eduUpd.ok -and $eduUpd.body.data.school -like '*updated*') "school=$($eduUpd.body.data.school)"

Write-Host "`n== 2. 合同 CRUD =="
$ct = Api 'Post' "/employees/$($target.id)/contracts" $adminT @{
  contractNo = 'HD-SMOKE-0001'; contractType = '劳动合同'
  startDate = '2026-01-01'; endDate = '2028-12-31'; signDate = '2025-12-25'; status = 'ACTIVE'
}
Expect-Ok '新增合同' $ct "no=$($ct.body.data.contractNo)"
$ctId = $ct.body.data.id
$ctUpd = Api 'Patch' "/employees/$($target.id)/contracts/$ctId" $adminT @{ status = 'EXPIRED' }
Add-Result '修改合同状态' ($ctUpd.ok -and $ctUpd.body.data.status -eq 'EXPIRED') "status=$($ctUpd.body.data.status)"

Write-Host "`n== 3. 厂内调动（含部门同步）=="
$before = (Api 'Get' "/employees/$($target.id)" $adminT).body.data
$opts = Api 'Get' '/employee-options/transfer-depts' $adminT
Add-Result '调动部门下拉可读' ($opts.ok -and $opts.body.data.Count -gt 0) "options=$($opts.body.data.Count)"
$sameDept = $opts.body.data | Where-Object { $_.id -eq $before.deptId } | Select-Object -First 1
$tr = Api 'Post' "/employees/$($target.id)/transfers" $adminT @{
  toDeptId = $sameDept.id; transferDate = '2026-03-01'; reason = 'M1-01 冒烟（同部门不改变主档）'
}
Expect-Ok '新增调动记录' $tr "from=$($tr.body.data.fromDeptName) to=$($tr.body.data.toDeptName)"
$trId = $tr.body.data.id
$after = (Api 'Get' "/employees/$($target.id)" $adminT).body.data
Add-Result '调动后主档部门一致' ($after.deptId -eq $before.deptId -and $after.version -gt $before.version) "dept=$($after.deptId) version=$($before.version)->$($after.version)"
$trList = Api 'Get' "/employees/$($target.id)/transfers" $adminT
Add-Result '调动历史含新记录' (@($trList.body.data | Where-Object { $_.id -eq $trId }).Count -eq 1) "count=$($trList.body.data.Count)"

Write-Host "`n== 4. 紧急联系人 CRUD =="
$em = Api 'Post' "/employees/$($target.id)/emergencies" $adminT @{
  contactName = 'Nguyễn Thị Smoke'; relation = '配偶'; phone = '0900000000'; address = 'TP.HCM'
}
Expect-Ok '新增紧急联系人' $em "name=$($em.body.data.contactName)"
$emId = $em.body.data.id
$emUpd = Api 'Patch' "/employees/$($target.id)/emergencies/$emId" $adminT @{ phone = '0911111111' }
Add-Result '修改紧急联系人' ($emUpd.ok -and $emUpd.body.data.phone -eq '0911111111') "phone=$($emUpd.body.data.phone)"

Write-Host "`n== 5. 权限与数据范围 =="
$mgrList = (Api 'Get' '/employees?page=1&pageSize=200' $mgrT).body.data
$mgrIds = @($mgrList.items | ForEach-Object { $_.id })
$outOfScope = $adminList.items | Where-Object { $mgrIds -notcontains $_.id } | Select-Object -First 1
if ($outOfScope) {
  $deny = Api 'Get' "/employees/$($outOfScope.id)/educations" $mgrT
  Add-Result 'mgr 读范围外员工子表 403' ((-not $deny.ok) -and $deny.status -eq 403) "status=$($deny.status) emp=$($outOfScope.employeeNo)"
  $denyWrite = Api 'Post' "/employees/$($outOfScope.id)/contracts" $mgrT @{ contractNo = 'X'; contractType = 'X'; startDate = '2026-01-01' }
  Add-Result 'mgr 写范围外员工子表 403' ((-not $denyWrite.ok) -and $denyWrite.status -eq 403) "status=$($denyWrite.status)"
} else {
  Add-Result 'mgr 读范围外员工子表 403' $false '未找到范围外员工，无法构造用例'
}
$wkWrite = Api 'Post' "/employees/$($target.id)/educations" $workerT @{ school = 'X' }
Add-Result 'worker 无写权限 403' ((-not $wkWrite.ok) -and $wkWrite.status -eq 403) "status=$($wkWrite.status)"
$badDept = Api 'Post' "/employees/$($target.id)/transfers" $adminT @{ toDeptId = '00000000-0000-0000-0000-000000000000'; transferDate = '2026-03-01' }
Add-Result '调入部门不存在 → 404' ((-not $badDept.ok) -and $badDept.status -eq 404) "status=$($badDept.status)"

Write-Host "`n== 6. 审计留痕 =="
$logs = Api 'Get' '/audit-logs?module=employee&pageSize=50' $adminT
$actions = @($logs.body.data.items | ForEach-Object { $_.action })
$hit = @('create-education','update-education','create-contract','update-contract','create-emergency','update-emergency','create-transfer') |
  Where-Object { $actions -contains $_ }
Add-Result '子表写操作已入审计' ($hit.Count -ge 6) "命中=$($hit -join ',')"

Write-Host "`n== 7. 清理 =="
$d1 = Api 'Delete' "/employees/$($target.id)/educations/$eduId" $adminT
$d2 = Api 'Delete' "/employees/$($target.id)/contracts/$ctId" $adminT
$d3 = Api 'Delete' "/employees/$($target.id)/transfers/$trId" $adminT
$d4 = Api 'Delete' "/employees/$($target.id)/emergencies/$emId" $adminT
Add-Result '删除四类子记录' ($d1.ok -and $d2.ok -and $d3.ok -and $d4.ok) "edu=$($d1.status) ct=$($d2.status) tr=$($d3.status) em=$($d4.status)"
$afterClean = Api 'Get' "/employees/$($target.id)/educations" $adminT
Add-Result '删除后列表不含残留' (($afterClean.body.data | Where-Object { $_.id -eq $eduId }).Count -eq 0) "count=$($afterClean.body.data.Count)"
$dupDel = Api 'Delete' "/employees/$($target.id)/educations/$eduId" $adminT
Add-Result '重复删除 → 404' ((-not $dupDel.ok) -and $dupDel.status -eq 404) "status=$($dupDel.status)"

Write-Host "`n结果：PASS=$($script:pass) FAIL=$($script:fail)"
if ($script:fail -gt 0) { exit 1 }