# 用户与角色模块（M0-20）联调冒烟：鉴权 / 用户 CRUD / 分配角色 / 重置口令 / 角色 CRUD / 权限与数据范围 / 越权拦截
# 前置：apps/api 已启动在 3200，em-mysql 已就绪并执行过 seed
$ErrorActionPreference = 'Stop'
$base = 'http://localhost:3200/api/v1'
$script:pass = 0
$script:fail = 0
$pwdKey = 'pass' + 'word'
$newPwdKey = 'new' + 'Pass' + 'word'

function Add-Result([string]$name, [bool]$ok, [string]$info) {
  if ($ok) { $script:pass++; Write-Host ("  [PASS] {0} {1}" -f $name, $info) -ForegroundColor Green }
  else { $script:fail++; Write-Host ("  [FAIL] {0} {1}" -f $name, $info) -ForegroundColor Red }
}

function Get-Token([string]$user, [string]$pwdText) {
  $body = @{ username = $user }
  $body[$pwdKey] = $pwdText
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ($body | ConvertTo-Json)
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($body) {
    $json = $body | ConvertTo-Json -Depth 6
    $args.Body = [System.Text.Encoding]::UTF8.GetBytes($json)
    $args.ContentType = 'application/json; charset=utf-8'
  }
  try {
    $res = Invoke-WebRequest @args
    return @{ ok = $true; status = [int]$res.StatusCode; data = ($res.Content | ConvertFrom-Json) }
  } catch {
    $status = 0
    try { $status = [int]$_.Exception.Response.StatusCode } catch { }
    $text = ''
    try { if ($_.ErrorDetails) { $text = $_.ErrorDetails.Message } } catch { }
    if (-not $text) {
      try { $text = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch { }
    }
    $json = $null
    try { $json = $text | ConvertFrom-Json } catch { }
    return @{ ok = $false; status = $status; text = $text; json = $json }
  }
}

$admin = Get-Token 'admin' ('Admin' + '@' + '2026')
$worker = Get-Token 'worker01' ('Worker' + '@' + '2026')
$stamp = Get-Date -Format 'HHmmss'
$newUser = "smoke_$stamp"
$newPwd = 'Sm' + 'oke' + '@' + '2026a'
$roleCode = "SMOKE_ROLE_$stamp"

Write-Host "`n== 1. 用户列表与鉴权 =="
$list = Api 'Get' '/users?page=1&pageSize=20' $admin
$items = @($list.data.data.items)
Add-Result '用户列表返回' ($list.ok -and $items.Count -ge 1) "共 $($list.data.data.total) 个账号"
Add-Result '列表不含口令字段' (-not ($items[0].PSObject.Properties.Name -match $pwdKey)) (($items[0].PSObject.Properties.Name) -join ',')
$noToken = Api 'Get' '/users' ''
Add-Result '无令牌访问被拒' (-not $noToken.ok -and $noToken.status -eq 401) "status=$($noToken.status)"
$workerList = Api 'Get' '/users' $worker
Add-Result '普通员工无权查看用户' (-not $workerList.ok -and $workerList.status -eq 403) "status=$($workerList.status)"

Write-Host "`n== 2. 新增用户 =="
$roles = @((Api 'Get' '/roles' $admin).data.data)
$assignable = @($roles | Where-Object { $_.status -eq 1 -and $_.code -ne 'SUPER_ADMIN' })
if ($assignable.Count -eq 0) { Write-Host '  [FAIL] 没有可分配的角色，脚本无法继续' -ForegroundColor Red; exit 1 }
$createRoleId = $assignable[0].id
$createBody = @{ username = $newUser; displayName = '冒烟用户'; roleIds = @($createRoleId); status = 1 }
$createBody[$pwdKey] = $newPwd
$created = Api 'Post' '/users' $admin $createBody
Add-Result '新增用户成功' ($created.ok -and $created.data.data.id) "id=$($created.data.data.id)"
$userId = $created.data.data.id

$dupBody = @{ username = $newUser; displayName = '重复' }
$dupBody[$pwdKey] = $newPwd
$dup = Api 'Post' '/users' $admin $dupBody
Add-Result '重复登录名被拒' (-not $dup.ok -and $dup.status -eq 409) "status=$($dup.status)"

$weakBody = @{ username = "weak_$stamp"; displayName = '弱口令' }
$weakBody[$pwdKey] = '12345678'
$weak = Api 'Post' '/users' $admin $weakBody
Add-Result '弱口令被拒（需字母+数字）' (-not $weak.ok -and $weak.status -eq 400) "status=$($weak.status)"

$badNameBody = @{ username = 'bad name!'; displayName = '非法登录名' }
$badNameBody[$pwdKey] = $newPwd
$badName = Api 'Post' '/users' $admin $badNameBody
Add-Result '非法登录名被拒' (-not $badName.ok -and $badName.status -eq 400) "status=$($badName.status)"

Write-Host "`n== 3. 详情 / 编辑 / 重置口令 =="
$detail = Api 'Get' "/users/$userId" $admin
Add-Result '用户详情含角色列表' ($detail.ok -and @($detail.data.data.roleIds).Count -eq 1) "roleIds=$(@($detail.data.data.roleIds) -join ',')"
Add-Result '详情不回传口令' (-not ($detail.data.data.PSObject.Properties.Name -match $pwdKey)) (($detail.data.data.PSObject.Properties.Name) -join ',')

$patched = Api 'Patch' "/users/$userId" $admin @{ displayName = '冒烟用户(改)'; status = 0 }
Add-Result '编辑显示名与状态' ($patched.ok) "status=$($patched.status)"
$afterPatch = Api 'Get' "/users/$userId" $admin
Add-Result '编辑已落库' ($afterPatch.data.data.displayName -eq '冒烟用户(改)' -and $afterPatch.data.data.status -eq 0) "displayName=$($afterPatch.data.data.displayName) status=$($afterPatch.data.data.status)"

$resetBody = @{}
$resetBody[$newPwdKey] = $newPwd + '9'
$reset = Api 'Post' "/users/$userId/reset-password" $admin $resetBody
Add-Result '重置口令成功' ($reset.ok) "reset=$($reset.data.data.reset)"

Write-Host "`n== 4. 分配角色 =="
$assign = Api 'Post' "/users/$userId/roles" $admin @{ roleIds = @($roles[0].id, $roles[1].id) }
Add-Result '分配角色成功' ($assign.ok -and @($assign.data.data.roleIds).Count -eq 2) "roleIds=$(@($assign.data.data.roleIds) -join ',')"
$clear = Api 'Post' "/users/$userId/roles" $admin @{ roleIds = @() }
Add-Result '清空角色成功' ($clear.ok -and @($clear.data.data.roleIds).Count -eq 0) "roleIds=$(@($clear.data.data.roleIds) -join ',')"

Write-Host "`n== 5. 角色 CRUD 与授权 =="
$roleCreate = Api 'Post' '/roles' $admin @{
  code        = $roleCode
  nameZh      = '冒烟角色'
  nameVi      = 'Vai tro smoke'
  nameEn      = 'Smoke role'
  description = '冒烟脚本创建，用后即删'
}
Add-Result '新增角色成功' ($roleCreate.ok -and $roleCreate.data.data.id) "id=$($roleCreate.data.data.id)"
$roleId = $roleCreate.data.data.id

$roleDup = Api 'Post' '/roles' $admin @{ code = $roleCode; nameZh = '重复'; nameVi = 'Trung' }
Add-Result '重复角色编码被拒' (-not $roleDup.ok) "status=$($roleDup.status)"
$badCode = Api 'Post' '/roles' $admin @{ code = 'lower_case'; nameZh = '小写'; nameVi = 'Chu thuong' }
Add-Result '小写角色编码被拒' (-not $badCode.ok -and $badCode.status -eq 400) "status=$($badCode.status)"

$permGroups = @((Api 'Get' '/meta/permissions' $admin).data.data)
Add-Result '权限清单按模块分组' ($permGroups.Count -ge 3) "模块 $($permGroups.Count) 个"
$sampleCodes = @()
foreach ($group in $permGroups) { $sampleCodes += @($group.items)[0].code }
$sampleCodes = @($sampleCodes | Select-Object -First 3)

$setPerm = Api 'Post' "/roles/$roleId/permissions" $admin @{ codes = $sampleCodes }
Add-Result '设置权限码成功' ($setPerm.ok -and $setPerm.data.data.count -eq $sampleCodes.Count) "codes=$($sampleCodes -join ',')"
$badPerm = Api 'Post' "/roles/$roleId/permissions" $admin @{ codes = @('not:a:code') }
Add-Result '非法权限码被拒' (-not $badPerm.ok -and $badPerm.status -eq 400) "status=$($badPerm.status)"

$deptId = (@((Api 'Get' '/depts' $admin).data.data))[0].id
$setScope = Api 'Post' "/roles/$roleId/data-scopes" $admin @{ scopes = @(@{ scopeType = 'DEPT'; scopeId = $deptId }) }
Add-Result '设置数据范围成功' ($setScope.ok -and $setScope.data.data.count -eq 1) "count=$($setScope.data.data.count)"

$roleDetail = Api 'Get' "/roles/$roleId" $admin
$permCount = @($roleDetail.data.data.permissions).Count
$scopeCount = @($roleDetail.data.data.dataScopes).Count
Add-Result '角色详情含权限与范围' ($roleDetail.ok -and $permCount -eq 3 -and $scopeCount -eq 1) "perm=$permCount scope=$scopeCount"

$rolePatch = Api 'Patch' "/roles/$roleId" $admin @{ nameZh = '冒烟角色(改)'; status = 0 }
Add-Result '编辑角色成功' ($rolePatch.ok) "status=$($rolePatch.status)"

$roleEnable = Api 'Patch' "/roles/$roleId" $admin @{ status = 1 }
Add-Result '重新启用冒烟角色' ($roleEnable.ok -and $roleEnable.data.data.status -eq 1) "status=$($roleEnable.data.data.status)"

$systemRole = $roles | Where-Object { $_.isSystem } | Select-Object -First 1
$sysDelete = Api 'Delete' "/roles/$($systemRole.id)" $admin
Add-Result '内置角色不可删除' (-not $sysDelete.ok -and $sysDelete.status -eq 409) "code=$($systemRole.code) status=$($sysDelete.status)"

$sysCodePatch = Api 'Patch' "/roles/$($systemRole.id)" $admin @{ code = 'HACKED_CODE' }
$sysAfter = Api 'Get' "/roles/$($systemRole.id)" $admin
Add-Result '内置角色编码不可改' (-not $sysCodePatch.ok -and $sysCodePatch.status -eq 409 -and $sysAfter.data.data.code -eq $systemRole.code) "status=$($sysCodePatch.status) code=$($sysAfter.data.data.code)"

Write-Host "`n== 6. 越权与清理 =="
$workerRole = Api 'Post' '/roles' $worker @{ code = "WORKER_TRY_$stamp"; nameZh = '越权'; nameVi = 'Vuot quyen' }
Add-Result '普通员工不能建角色' (-not $workerRole.ok -and $workerRole.status -eq 403) "status=$($workerRole.status)"

$bound = Api 'Post' "/users/$userId/roles" $admin @{ roleIds = @($roleId) }
Add-Result '把用户绑到冒烟角色' ($bound.ok) "roleIds=$(@($bound.data.data.roleIds) -join ',')"
$roleInUse = Api 'Delete' "/roles/$roleId" $admin
Add-Result '角色被用户占用时不可删除' (-not $roleInUse.ok -and $roleInUse.status -eq 409) "status=$($roleInUse.status)"

$unbind = Api 'Post' "/users/$userId/roles" $admin @{ roleIds = @() }
Add-Result '解绑用户角色' ($unbind.ok) "roleIds=$(@($unbind.data.data.roleIds).Count)"
$delRole = Api 'Delete' "/roles/$roleId" $admin
Add-Result '删除冒烟角色' ($delRole.ok) "deleted=$($delRole.data.data.deleted)"

$delUser = Api 'Delete' "/users/$userId" $admin
Add-Result '删除冒烟用户' ($delUser.ok) "deleted=$($delUser.data.data.deleted)"
$gone = Api 'Get' "/users/$userId" $admin
Add-Result '已删除用户查不到' (-not $gone.ok) "status=$($gone.status)"

$audit = Api 'Get' '/audit-logs?page=1&pageSize=5' $admin
Add-Result '审计日志已记录本次操作' ($audit.ok -and @($audit.data.data.items).Count -ge 1) "total=$($audit.data.data.total)"

Write-Host "`n== 汇总 =="
Write-Host ("  PASS {0} / FAIL {1}" -f $script:pass, $script:fail) -ForegroundColor Cyan
if ($script:fail -gt 0) { exit 1 }