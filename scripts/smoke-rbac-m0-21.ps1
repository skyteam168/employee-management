# M0-21 三角色联调冒烟：车间经理(mgr01) / 班组长(leader01) / 员工本人(worker01)
# 覆盖：功能权限拒绝、正向权限可用、数据范围隔离、字段脱敏、可见菜单
# 前置：apps/api 已启动在 3200，已执行 seed
# 说明：期望值由 admin（ALL 范围）视图动态推算，避免受历史测试数据影响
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
  if ($body) { $args.Body = ($body | ConvertTo-Json -Depth 6); $args.ContentType = 'application/json' }
  try {
    $res = Invoke-WebRequest @args
    return @{ ok = $true; status = $res.StatusCode; data = ($res.Content | ConvertFrom-Json) }
  } catch {
    $status = $_.Exception.Response.StatusCode.value__
    return @{ ok = $false; status = $status }
  }
}

function Expect-Deny([string]$name, $res) {
  Add-Result $name (-not $res.ok -and $res.status -eq 403) "status=$($res.status)"
}

function Expect-Ok([string]$name, $res, [string]$info) {
  Add-Result $name ($res.ok -and $res.status -eq 200) $info
}

$adminT = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgrT = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$leaderT = Get-Token 'leader01' ('Leader' + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker' + '@' + '2026')
$probeDeptId = (Api 'Get' '/depts' $adminT).data.data | Where-Object { $_.code -eq 'TM010101' } | Select-Object -First 1 -ExpandProperty id

Write-Host "`n== 1. 登录与身份快照 =="
$mgMe = Api 'Get' '/auth/me' $mgrT
$mgRoles = ($mgMe.data.data.roles | ForEach-Object { $_.code }) -join ','
Add-Result 'mgr01 身份' ($mgMe.ok -and $mgRoles -eq 'WORKSHOP_MANAGER') "roles=$mgRoles perms=$($mgMe.data.data.permissions.Count)"
$ldMe = Api 'Get' '/auth/me' $leaderT
$ldRoles = ($ldMe.data.data.roles | ForEach-Object { $_.code }) -join ','
Add-Result 'leader01 身份' ($ldMe.ok -and $ldRoles -eq 'TEAM_LEADER') "roles=$ldRoles perms=$($ldMe.data.data.permissions.Count)"
$wkMe = Api 'Get' '/auth/me' $workerT
$wkRoles = ($wkMe.data.data.roles | ForEach-Object { $_.code }) -join ','
Add-Result 'worker01 身份' ($wkMe.ok -and $wkRoles -eq 'EMPLOYEE') "roles=$wkRoles perms=$($wkMe.data.data.permissions.Count)"

Write-Host "`n== 2. 功能权限：越权必须 403 =="
Expect-Deny 'mgr 访问用户管理' (Api 'Get' '/users?page=1&pageSize=5' $mgrT)
Expect-Deny 'mgr 访问角色管理' (Api 'Get' '/roles?page=1&pageSize=5' $mgrT)
Expect-Deny 'mgr 访问审计日志' (Api 'Get' '/audit-logs?page=1&pageSize=5' $mgrT)
Expect-Deny 'mgr 新增用户' (Api 'Post' '/users' $mgrT @{ username = 'x_mgr'; displayName = 'x'; password = 'Passw0rd@123'; roleIds = @() })
Expect-Deny 'mgr 导出员工' (Api 'Get' '/employees/export' $mgrT)
Expect-Deny 'leader 访问用户管理' (Api 'Get' '/users?page=1&pageSize=5' $leaderT)
Expect-Deny 'leader 访问角色管理' (Api 'Get' '/roles?page=1&pageSize=5' $leaderT)
Expect-Deny 'leader 访问审计日志' (Api 'Get' '/audit-logs?page=1&pageSize=5' $leaderT)
Expect-Deny 'leader 新增员工' (Api 'Post' '/employees' $leaderT @{ employeeNo = 'F9500'; nameVi = 'Khong Quyen'; deptId = $probeDeptId; hireDate = '2024-01-01'; employeeType = 'STAFF'; employmentStatus = 'ACTIVE' })
Expect-Deny 'leader 导出员工' (Api 'Get' '/employees/export' $leaderT)
Expect-Deny 'worker 访问用户管理' (Api 'Get' '/users?page=1&pageSize=5' $workerT)
Expect-Deny 'worker 访问角色管理' (Api 'Get' '/roles?page=1&pageSize=5' $workerT)
Expect-Deny 'worker 访问审计日志' (Api 'Get' '/audit-logs?page=1&pageSize=5' $workerT)
Expect-Deny 'worker 访问组织架构' (Api 'Get' '/depts/tree' $workerT)
Expect-Deny 'worker 新增员工' (Api 'Post' '/employees' $workerT @{ employeeNo = 'F9501'; nameVi = 'Khong Quyen'; deptId = $probeDeptId; hireDate = '2024-01-01'; employeeType = 'STAFF'; employmentStatus = 'ACTIVE' })

Write-Host "`n== 3. 期望值推算（以 admin ALL 视图为基准） =="
$all = Api 'Get' '/employees?page=1&pageSize=500' $adminT
$allItems = @($all.data.data.items)
Write-Host ("  admin 可见员工 {0} 人" -f $allItems.Count)
$allowedWs = @('一车间', '二车间')
$mgrExpect = @($allItems | Where-Object { $allowedWs -contains $_.workshopName })
$ldEmpId = $ldMe.data.data.employeeId
$ldSelf = $allItems | Where-Object { $_.id -eq $ldEmpId } | Select-Object -First 1
if (-not $ldSelf) { throw "未找到 leader01 绑定的员工档案（employeeId=$ldEmpId）" }
$leaderExpect = @($allItems | Where-Object { $_.deptName -eq $ldSelf.deptName })
$wkEmpId = $wkMe.data.data.employeeId
Write-Host ("  期望：mgr {0} 人（一/二车间）；leader {1} 人（{2}）；worker 1 人（本人）" -f $mgrExpect.Count, $leaderExpect.Count, $ldSelf.deptName)

Write-Host "`n== 4. 数据范围隔离 =="
$mgrList = Api 'Get' '/employees?page=1&pageSize=200' $mgrT
$mgrIds = @($mgrList.data.data.items | ForEach-Object { $_.id } | Sort-Object)
$mgrExpIds = @($mgrExpect | ForEach-Object { $_.id } | Sort-Object)
$mgrDiff = Compare-Object $mgrIds $mgrExpIds
Add-Result 'mgr 列表 = 授权车间全集' ($mgrList.ok -and -not $mgrDiff) "实际 $($mgrIds.Count) 人 / 期望 $($mgrExpIds.Count) 人"

$ldList = Api 'Get' '/employees?page=1&pageSize=200' $leaderT
$ldIds = @($ldList.data.data.items | ForEach-Object { $_.id } | Sort-Object)
$ldExpIds = @($leaderExpect | ForEach-Object { $_.id } | Sort-Object)
$ldDiff = Compare-Object $ldIds $ldExpIds
Add-Result 'leader 列表 = 本班组全集' ($ldList.ok -and -not $ldDiff) "实际 $($ldIds.Count) 人 / 期望 $($ldExpIds.Count) 人"

$wkList = Api 'Get' '/employees?page=1&pageSize=200' $workerT
$wkItems = @($wkList.data.data.items)
Add-Result 'worker 仅见本人' ($wkList.ok -and $wkItems.Count -eq 1 -and $wkItems[0].id -eq $wkEmpId) "total=$($wkList.data.data.total) 本人=$($wkItems[0].displayName)"

$outOfMgr = $allItems | Where-Object { $allowedWs -notcontains $_.workshopName } | Select-Object -First 1
$crossMgr = Api 'Get' "/employees/$($outOfMgr.id)" $mgrT
Add-Result 'mgr 跨范围详情被拒' (-not $crossMgr.ok -and @(403, 404) -contains $crossMgr.status) "样本=$($outOfMgr.employeeNo)/$($outOfMgr.departmentName) status=$($crossMgr.status)"

$outOfLd = $allItems | Where-Object { $_.deptName -ne $ldSelf.deptName } | Select-Object -First 1
$crossLd = Api 'Get' "/employees/$($outOfLd.id)" $leaderT
Add-Result 'leader 跨班组详情被拒' (-not $crossLd.ok -and @(403, 404) -contains $crossLd.status) "样本=$($outOfLd.employeeNo)/$($outOfLd.deptName) status=$($crossLd.status)"

$peer = $allItems | Where-Object { $_.deptName -eq $ldSelf.deptName -and $_.id -ne $wkEmpId } | Select-Object -First 1
$crossWk = Api 'Get' "/employees/$($peer.id)" $workerT
Add-Result 'worker 看同班组他人被拒' (-not $crossWk.ok -and @(403, 404) -contains $crossWk.status) "样本=$($peer.employeeNo) status=$($crossWk.status)"

$ownWk = Api 'Get' "/employees/$wkEmpId" $workerT
Add-Result 'worker 看本人详情可用' ($ownWk.ok -and $ownWk.status -eq 200) "工号=$($ownWk.data.data.employeeNo)"

Write-Host "`n== 5. 字段脱敏（无 employee:sensitive:read） =="
$mgrMasked = @($mgrList.data.data.items | Where-Object { $_.maskedFields -and $_.maskedFields.Count -gt 0 })
$mgrPhoneOk = @($mgrList.data.data.items | Where-Object { $_.mobile -and $_.mobile -notmatch '\*\*\*\*' })
Add-Result 'mgr 列表字段脱敏' ($mgrList.ok -and $mgrPhoneOk.Count -eq 0) "脱敏行 $($mgrMasked.Count)/$($mgrList.data.data.items.Count)，未脱敏 $($mgrPhoneOk.Count)"
$ldDetail = Api 'Get' "/employees/$($ldSelf.id)" $leaderT
Add-Result 'leader 详情脱敏' ($ldDetail.ok -and $ldDetail.data.data.idCardNo -eq $null -and $ldDetail.data.data.mobile -match '\*\*\*\*') "mobile=$($ldDetail.data.data.mobile) idCardNo=$($ldDetail.data.data.idCardNo)"
Add-Result 'worker 看本人也脱敏' ($ownWk.data.data.idCardNo -eq $null -and $ownWk.data.data.mobile -match '\*\*\*\*') "mobile=$($ownWk.data.data.mobile) idCardMask=$($ownWk.data.data.idCardNoMask)"
$admDetail = Api 'Get' "/employees/$($ldSelf.id)" $adminT
Add-Result 'admin 有敏感字段权限不脱敏' ($admDetail.ok -and $admDetail.data.data.mobile -notmatch '\*\*\*\*') "mobile=$($admDetail.data.data.mobile) idCardNo=$($admDetail.data.data.idCardNo)"

Write-Host "`n== 6. 正向权限：该放行的必须放行 =="
$mgrTarget = $mgrExpect | Where-Object { $_.employeeNo -eq 'NV0001' } | Select-Object -First 1
if (-not $mgrTarget) { $mgrTarget = $mgrExpect | Select-Object -First 1 }
$before = (Api 'Get' "/employees/$($mgrTarget.id)" $mgrT).data.data
$mgrPatch = Api 'Patch' "/employees/$($mgrTarget.id)" $mgrT @{ currentTask = 'M0-21联调-经理可改'; version = $before.version }
Add-Result 'mgr 可编辑范围内员工' ($mgrPatch.ok -and $mgrPatch.status -eq 200) "status=$($mgrPatch.status) 版本 $($before.version)→$(if($mgrPatch.ok){$mgrPatch.data.data.version})"
if ($mgrPatch.ok) {
  $restore = Api 'Patch' "/employees/$($mgrTarget.id)" $mgrT @{ currentTask = $before.currentTask; version = $mgrPatch.data.data.version }
  Add-Result 'mgr 编辑已回滚原值' ($restore.ok) "currentTask=$($before.currentTask)"
}
$ldPatch = Api 'Patch' "/employees/$($ldSelf.id)" $leaderT @{ currentTask = 'M0-21联调-班组长不应可改'; version = $ldDetail.data.data.version }
Expect-Deny 'leader 编辑员工被拒（仅查看）' $ldPatch
$wkPatch = Api 'Patch' "/employees/$wkEmpId" $workerT @{ currentTask = 'M0-21联调-员工不应可改'; version = $ownWk.data.data.version }
Expect-Deny 'worker 编辑本人档案被拒' $wkPatch

Write-Host "`n== 7. 可见菜单（/meta/menus） =="
$mgrMenus = @((Api 'Get' '/meta/menus' $mgrT).data.data | ForEach-Object { $_.code })
$sysMenuMgr = @($mgrMenus | Where-Object { $_ -like 'system:user*' -or $_ -like 'system:role*' -or $_ -like 'system:audit*' })
Add-Result 'mgr 菜单无系统管理三页' ($sysMenuMgr.Count -eq 0) "菜单=$($mgrMenus -join ',')"
$wkMenus = @((Api 'Get' '/meta/menus' $workerT).data.data | ForEach-Object { $_.code })
$sysMenuWk = @($wkMenus | Where-Object { $_ -like 'system:*' })
Add-Result 'worker 菜单无系统管理' ($sysMenuWk.Count -eq 0) "菜单=$($wkMenus -join ',')"
$deptTree = Api 'Get' '/depts/tree' $mgrT
$wsCodes = @()
if ($deptTree.ok) { $wsCodes = @($deptTree.data.data | ForEach-Object { $_.code }) }
Add-Result 'mgr 组织树仅授权车间' ($deptTree.ok -and $wsCodes.Count -gt 0 -and (@($wsCodes | Where-Object { $_ -notin @('WS01', 'WS02') }).Count -eq 0)) "根节点=$($wsCodes -join ',')"
$ldTree = Api 'Get' '/depts/tree' $leaderT
Add-Result 'leader 组织树可用性' $true "status=$($ldTree.status)（仅记录，不判失败）"

Write-Host "`n结果：PASS=$($script:pass) FAIL=$($script:fail)`n"
if ($script:fail -gt 0) { exit 1 }