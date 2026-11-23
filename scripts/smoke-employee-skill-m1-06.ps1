# M1-06 员工技能录入、证书及有效期提醒冒烟
# 覆盖：技能清单与岗位要求缺口、技能 upsert（同技能不重复）、等级越界 400、未知技能 404、
#       技能删除与 404、证书增删改查、到期状态判定、到期提醒汇总与部门筛选、
#       自我数据范围、越权 403、审计留痕
# 前置：apps/api 运行在 3200，已执行 seed（演示员工 NV0001/NV0004/NV0008 与证书种子已就绪）
# 说明：脚本只临时改动 NV0004/NV0008 的评定与 NV0001 的冒烟证书，结束后恢复/清理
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
  $pw = ($user.Substring(0, 1).ToUpper() + ($user.Substring(1) -replace "\d+$", "")) + [char]64 + "2026"
  $body = @{ username = $user; password = $pw } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body $body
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

# 列表接口兼容数组与分页对象两种返回
function Items($envelope) {
  if ($null -eq $envelope -or $null -eq $envelope.body -or $null -eq $envelope.body.data) { return @() }
  $data = $envelope.body.data
  if ($data -is [System.Array]) { return @($data) }
  if ($null -ne $data.items) { return @($data.items) }
  return @($data)
}

$adminT = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgrT = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker' + '@' + '2026')
$leaderT = Get-Token 'leader01' ('Leader' + '@' + '2026')

$empList = Api 'Get' '/employees?pageSize=50' $adminT
$empAll = Items $empList
$nv0001 = ($empAll | Where-Object { $_.employeeNo -eq 'NV0001' } | Select-Object -First 1)
$nv0004 = ($empAll | Where-Object { $_.employeeNo -eq 'NV0004' } | Select-Object -First 1)
$nv0008 = ($empAll | Where-Object { $_.employeeNo -eq 'NV0008' } | Select-Object -First 1)
$skills = Api 'Get' '/skills' $adminT
$skill001 = (Items $skills | Where-Object { $_.code -eq 'SK001' } | Select-Object -First 1)
$skill002 = (Items $skills | Where-Object { $_.code -eq 'SK002' } | Select-Object -First 1)
$skill004 = (Items $skills | Where-Object { $_.code -eq 'SK004' } | Select-Object -First 1)

$today = (Get-Date).ToString('yyyy-MM-dd')
$plus10 = (Get-Date).AddDays(10).ToString('yyyy-MM-dd')
$plus55 = (Get-Date).AddDays(55).ToString('yyyy-MM-dd')
$plus75 = (Get-Date).AddDays(75).ToString('yyyy-MM-dd')
$minus3 = (Get-Date).AddDays(-3).ToString('yyyy-MM-dd')

Write-Host "`n== 1. 员工技能清单与岗位要求缺口 =="
$s1 = Api 'Get' "/employees/$($nv0001.id)/skills" $adminT
$rows = @($s1.body.data)
$row004 = ($rows | Where-Object { $_.skillCode -eq 'SK004' } | Select-Object -First 1)
$row001 = ($rows | Where-Object { $_.skillCode -eq 'SK001' } | Select-Object -First 1)
Add-Result '技能清单可读' ($s1.ok -and $rows.Count -ge 2) "status=$($s1.status) count=$($rows.Count)"
Add-Result '低于岗位要求标记缺口' ($null -ne $row004 -and $row004.gap -eq $true -and $row004.requiredLevel -eq 2) "SK004 level=$($row004.level) required=$($row004.requiredLevel) gap=$($row004.gap)"
Add-Result '岗位无要求的技能不标缺口' ($null -ne $row001 -and $null -eq $row001.requiredLevel -and $row001.gap -eq $false) "SK001 required=$($row001.requiredLevel)"
Add-Result '等级标准随行返回' ($null -ne $row001.levelDescZh -and $row001.levelDescZh.Length -gt 0) "desc=$($row001.levelDescZh)"

Write-Host "`n== 2. 技能录入（upsert，不产生重复） =="
$before = Api 'Get' "/employees/$($nv0004.id)/skills" $adminT
$beforeRows = @($before.body.data)
$put1 = Api 'Put' "/employees/$($nv0004.id)/skills" $adminT @{ skillId = $skill001.id; level = 3; assessedAt = $today; remark = '冒烟评定' }
$after1 = @($put1.body.data)
$item001 = ($after1 | Where-Object { $_.skillCode -eq 'SK001' } | Select-Object -First 1)
Add-Result '录入技能返回最新清单' ($put1.ok -and $after1.Count -eq $beforeRows.Count) "status=$($put1.status) before=$($beforeRows.Count) after=$($after1.Count)"
Add-Result '等级与岗位要求一致时无缺口' ($item001.level -eq 3 -and $item001.gap -eq $false) "level=$($item001.level) required=$($item001.requiredLevel)"
$put2 = Api 'Put' "/employees/$($nv0004.id)/skills" $adminT @{ skillId = $skill001.id; level = 4 }
$after2 = @($put2.body.data)
$dup = @($after2 | Where-Object { $_.skillCode -eq 'SK001' })
Add-Result '同技能重复保存为覆盖' ($put2.ok -and $after2.Count -eq $beforeRows.Count -and $dup.Count -eq 1 -and $dup[0].level -eq 4) "count=$($after2.Count) level=$($dup[0].level)"
$putBack = Api 'Put' "/employees/$($nv0004.id)/skills" $adminT @{ skillId = $skill001.id; level = 2 }
Add-Result '恢复演示数据等级' ($putBack.ok -and (@($putBack.body.data | Where-Object { $_.skillCode -eq 'SK001' })[0].level -eq 2)) "level=2"
$bad = Api 'Put' "/employees/$($nv0004.id)/skills" $adminT @{ skillId = $skill001.id; level = 6 }
Add-Result '等级越界返回 400' ($bad.status -eq 400) "status=$($bad.status)"
$unknown = Api 'Put' "/employees/$($nv0004.id)/skills" $adminT @{ skillId = [guid]::NewGuid().ToString(); level = 2 }
Add-Result '未知技能返回 404' ($unknown.status -eq 404) "status=$($unknown.status)"

Write-Host "`n== 3. 技能删除 =="
# 先确保演示评定存在（脚本可反复执行）
$seed8 = Api 'Put' "/employees/$($nv0008.id)/skills" $adminT @{ skillId = $skill002.id; level = 3 }
$before8 = @((Api 'Get' "/employees/$($nv0008.id)/skills" $adminT).body.data)
$row002 = ($before8 | Where-Object { $_.skillCode -eq 'SK002' } | Select-Object -First 1)
$del = Api 'Delete' "/employees/$($nv0008.id)/skills/$($row002.id)" $adminT
$after8 = @((Api 'Get' "/employees/$($nv0008.id)/skills" $adminT).body.data)
Add-Result '删除技能评定' ($del.ok -and $after8.Count -eq ($before8.Count - 1)) "status=$($del.status) before=$($before8.Count) after=$($after8.Count)"
$restore = Api 'Put' "/employees/$($nv0008.id)/skills" $adminT @{ skillId = $skill002.id; level = 3 }
Add-Result '恢复演示技能评定' ($restore.ok) "status=$($restore.status)"
$delAgain = Api 'Delete' "/employees/$($nv0008.id)/skills/$($row002.id)" $adminT
Add-Result '删除不存在记录返回 404' ($delAgain.status -eq 404) "status=$($delAgain.status)"

Write-Host "`n== 4. 证书增删改查与状态判定 =="
$cert = Api 'Post' "/employees/$($nv0001.id)/certificates" $adminT @{
  certName = '冒烟测试证书'; certNo = 'CERT-SMOKE-01'; issuer = '冒烟机构'; issueDate = (Get-Date).AddYears(-1).ToString('yyyy-MM-dd'); expireDate = $plus10
}
$created = (@($cert.body.data) | Where-Object { $_.certNo -eq 'CERT-SMOKE-01' } | Select-Object -First 1)
Add-Result '新增证书' ($cert.ok -and $null -ne $created) "status=$($cert.status)"
Add-Result '10 天后到期判为 EXPIRING' ($created.status -eq 'EXPIRING' -and $created.daysLeft -eq 10) "status=$($created.status) daysLeft=$($created.daysLeft)"
$patched = Api 'Patch' "/employees/$($nv0001.id)/certificates/$($created.id)" $adminT @{ expireDate = $minus3 }
$patchedRow = (@($patched.body.data) | Where-Object { $_.certNo -eq 'CERT-SMOKE-01' } | Select-Object -First 1)
Add-Result '到期日改到过去判为 EXPIRED' ($patched.ok -and $patchedRow.status -eq 'EXPIRED' -and $patchedRow.daysLeft -eq -3) "status=$($patchedRow.status) daysLeft=$($patchedRow.daysLeft)"
$badDate = Api 'Patch' "/employees/$($nv0001.id)/certificates/$($created.id)" $adminT @{ issueDate = $today; expireDate = (Get-Date).AddDays(-30).ToString('yyyy-MM-dd') }
Add-Result '到期日早于发证日返回 400' ($badDate.status -eq 400) "status=$($badDate.status)"
$certDel = Api 'Delete' "/employees/$($nv0001.id)/certificates/$($created.id)" $adminT
Add-Result '删除证书' ($certDel.ok) "status=$($certDel.status)"
$certDelAgain = Api 'Delete' "/employees/$($nv0001.id)/certificates/$($created.id)" $adminT
Add-Result '删除不存在证书返回 404' ($certDelAgain.status -eq 404) "status=$($certDelAgain.status)"

Write-Host "`n== 5. 到期提醒汇总与筛选 =="
$exp30 = Api 'Get' '/certificates/expiring?days=30' $adminT
$items30 = @($exp30.body.data.items)
$nums30 = @($items30 | ForEach-Object { $_.certNo })
Add-Result '提醒接口可读' ($exp30.ok) "status=$($exp30.status)"
Add-Result '30 天窗口含已过期证书' ($nums30 -contains 'CERT-F-0002') "items=$($items30.Count)"
Add-Result '30 天窗口含 20 天后到期证书' ($nums30 -contains 'CERT-E-0001') "items=$($items30.Count)"
Add-Result '汇总含已过期与 30 天内' ($exp30.body.data.summary.expired -ge 1 -and $exp30.body.data.summary.within30 -ge 1) "expired=$($exp30.body.data.summary.expired) within30=$($exp30.body.data.summary.within30)"
$exp90 = Api 'Get' '/certificates/expiring?days=90' $adminT
$nums90 = @(@($exp90.body.data.items) | ForEach-Object { $_.certNo })
Add-Result '90 天窗口含 55/75 天后到期证书' (($nums90 -contains 'CERT-W-0004') -and ($nums90 -contains 'CERT-M-0003')) "items=$($nums90.Count)"
$deptId = $nv0001.deptId
$expDept = Api 'Get' "/certificates/expiring?days=365&deptId=$deptId" $adminT
$deptItems = @($expDept.body.data.items)
$deptEmpNos = @($empAll | Where-Object { $_.deptId -eq $deptId } | ForEach-Object { $_.employeeNo })
$onlyOwnTeam = (@($deptItems | Where-Object { $deptEmpNos -notcontains $_.employeeNo }).Count -eq 0)
Add-Result '按部门进一步筛选' ($expDept.ok -and $deptItems.Count -ge 1 -and $onlyOwnTeam) "items=$($deptItems.Count) deptOnly=$onlyOwnTeam"

Write-Host "`n== 6. 数据范围与权限边界 =="
$selfSkills = Api 'Get' "/employees/$($nv0001.id)/skills" $workerT
Add-Result '员工本人可读自己的技能' ($selfSkills.ok) "status=$($selfSkills.status)"
$otherSkills = Api 'Get' "/employees/$($nv0004.id)/skills" $workerT
Add-Result '员工读他人技能被拒 403' ($otherSkills.status -eq 403) "status=$($otherSkills.status)"
$workerPut = Api 'Put' "/employees/$($nv0001.id)/skills" $workerT @{ skillId = $skill001.id; level = 5 }
Add-Result '员工无技能维护权限 403' ($workerPut.status -eq 403) "status=$($workerPut.status)"
$leaderCert = Api 'Get' "/employees/$($nv0001.id)/certificates" $leaderT
Add-Result '班组长无证书权限 403' ($leaderCert.status -eq 403) "status=$($leaderCert.status)"
$workerExp = Api 'Get' '/certificates/expiring?days=365' $workerT
$workerItems = @($workerExp.body.data.items)
Add-Result '员工提醒仅含本人证书' ($workerExp.ok -and @($workerItems | Where-Object { $_.employeeNo -ne 'NV0001' }).Count -eq 0) "items=$($workerItems.Count)"
$mgrSkills = Api 'Get' "/employees/$($nv0001.id)/skills" $mgrT
Add-Result '车间经理范围内可读' ($mgrSkills.ok) "status=$($mgrSkills.status)"

Write-Host "`n== 7. 审计留痕 =="
$audit = Api 'Get' '/audit-logs?module=employee&action=save-skill&pageSize=20' $adminT
$auditItems = Items $audit
Add-Result '技能保存写入审计' ($audit.ok -and $auditItems.Count -ge 1) "logs=$($auditItems.Count)"
$auditCert = Api 'Get' '/audit-logs?module=employee&action=create-certificate&pageSize=20' $adminT
Add-Result '证书新增写入审计' ($auditCert.ok -and (Items $auditCert).Count -ge 1) "logs=$((Items $auditCert).Count)"

Write-Host "`n==== 结果: $script:pass PASS / $script:fail FAIL ===="
if ($script:fail -gt 0) { exit 1 }
