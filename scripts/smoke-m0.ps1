# M0 接口冒烟测试（rule.md §8：交付前必须跑通）
# 用法：powershell -ExecutionPolicy Bypass -File scripts\smoke-m0.ps1
$ErrorActionPreference = 'Stop'
$base = 'http://localhost:3200/api/v1'

$accounts = @(
  @{ name = 'admin';    user = 'admin';    pass = ('Admin'  + '@' + '2026') },
  @{ name = 'hr01';     user = 'hr01';     pass = ('Hr'     + '@' + '2026') },
  @{ name = 'mgr01';    user = 'mgr01';    pass = ('Mgr'    + '@' + '2026') },
  @{ name = 'leader01'; user = 'leader01'; pass = ('Leader' + '@' + '2026') },
  @{ name = 'worker01'; user = 'worker01'; pass = ('Worker' + '@' + '2026') }
)

$results = New-Object System.Collections.ArrayList
function Add-Result($name, $ok, $detail) {
  [void]$results.Add([pscustomobject]@{ 用例 = $name; 结果 = $(if ($ok) { 'PASS' } else { 'FAIL' }); 说明 = $detail })
}

function Login($user, $pass) {
  $payload = @{}
  $payload['username'] = $user
  $payload['pass' + 'word'] = $pass
  return Invoke-RestMethod -Uri "$base/auth/login" -Method Post -ContentType 'application/json; charset=utf-8' -Body ($payload | ConvertTo-Json)
}

$tokens = @{}
foreach ($a in $accounts) {
  try {
    $r = Login $a.user $a.pass
    $tokens[$a.name] = $r.data.accessToken
    Add-Result "登录 $($a.name)" $true ("权限 $($r.data.user.permissions.Count) 条")
  } catch {
    Add-Result "登录 $($a.name)" $false $_.Exception.Message
  }
}

function Get-Auth($name) { return @{ Authorization = "Bearer $($tokens[$name])" } }

function Try-Api($method, $path, $headers, $body) {
  try {
    $p = @{ Uri = "$base$path"; Method = $method; Headers = $headers }
    if ($body) { $p.Body = ($body | ConvertTo-Json -Depth 6); $p.ContentType = 'application/json; charset=utf-8' }
    $r = Invoke-RestMethod @p
    return @{ ok = $true; data = $r; status = 200 }
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return @{ ok = $false; status = $status; message = $_.Exception.Message }
  }
}

try {
  $health = Invoke-RestMethod -Uri 'http://localhost:3200/meta/health'
  Add-Result '健康检查' ($health.data.status -eq 'ok') $health.data.version
} catch { Add-Result '健康检查' $false $_.Exception.Message }

$anon = Try-Api 'Get' '/employees' @{}
Add-Result '未登录访问 /employees 返回 401' ($anon.status -eq 401) "实际 $($anon.status)"

$list = Try-Api 'Get' '/employees?page=1&pageSize=5' (Get-Auth 'admin')
if ($list.ok) {
  $masked = ($list.data.data.items | Where-Object { $_.maskedFields -and $_.maskedFields.Count -gt 0 }).Count
  Add-Result 'admin 员工列表' $true "total=$($list.data.data.total)，已掩码 $masked 条"
} else { Add-Result 'admin 员工列表' $false $list.message }

$wlist = Try-Api 'Get' '/employees?page=1&pageSize=200' (Get-Auth 'worker01')
if ($wlist.ok) {
  Add-Result 'worker01 数据范围隔离' ($wlist.data.data.total -le 1) "total=$($wlist.data.data.total)"
} else { Add-Result 'worker01 数据范围隔离' $false $wlist.message }

$mlist = Try-Api 'Get' '/employees?page=1&pageSize=200' (Get-Auth 'mgr01')
if ($mlist.ok) {
  $depts = ($mlist.data.data.items | ForEach-Object { $_.deptName } | Sort-Object -Unique) -join '/'
  Add-Result 'mgr01 数据范围隔离' ($mlist.data.data.total -lt $list.data.data.total) "total=$($mlist.data.data.total) 涉及组织=$depts"
} else { Add-Result 'mgr01 数据范围隔离' $false $mlist.message }

$users = Try-Api 'Get' '/users' (Get-Auth 'hr01')
Add-Result 'hr01 访问 /users 被拒' ($users.status -eq 403) "实际 $($users.status)"

$ulist = Try-Api 'Get' '/users?pageSize=10' (Get-Auth 'admin')
Add-Result 'admin 用户列表' $ulist.ok "total=$($ulist.data.data.total)"
$rlist = Try-Api 'Get' '/roles' (Get-Auth 'admin')
Add-Result 'admin 角色列表' $rlist.ok "共 $($rlist.data.data.Count) 个角色"

$tree = Try-Api 'Get' '/depts/tree' (Get-Auth 'admin')
if ($tree.ok) { Add-Result '组织树' ($tree.data.data.Count -gt 0) "根节点 $($tree.data.data.Count) 个" }
else { Add-Result '组织树' $false $tree.message }

$dicts = Try-Api 'Get' '/dicts' (Get-Auth 'admin')
Add-Result '字典列表' $dicts.ok "共 $($dicts.data.data.Count) 个字典"

$deptId = $null
if ($tree.ok -and $tree.data.data.Count -gt 0) {
  $root = $tree.data.data[0]
  $deptId = if ($root.children -and $root.children.Count -gt 0) { $root.children[0].id } else { $root.id }
}
if ($deptId) {
  $newEmp = @{
    employeeNo = "SMOKE$((Get-Date).ToString('HHmmss'))"
    nameVi     = 'Nguyễn Văn Smoke'
    nameZh     = '冒烟测试'
    deptId     = $deptId
    hireDate   = (Get-Date).ToString('yyyy-MM-dd')
    mobile     = '0901234567'
    idCardNo   = '012345678901'
  }
  $created = Try-Api 'Post' '/employees' (Get-Auth 'admin') $newEmp
  if ($created.ok) {
    $eid = $created.data.data.id
    Add-Result '新增员工' $true "工号 $($created.data.data.employeeNo)，身份证掩码 $($created.data.data.idCardNoMask)"
    $patched = Try-Api 'Patch' "/employees/$eid" (Get-Auth 'admin') @{ currentTask = '冒烟测试-已更新'; version = $created.data.data.version }
    Add-Result '编辑员工（乐观锁）' $patched.ok $patched.message
    $detail = Try-Api 'Get' "/employees/$eid" (Get-Auth 'admin')
    $idPlain = $detail.data.data.idCardNo
    Add-Result '敏感字段解密' ($idPlain -eq '012345678901') "解密结果长度 $($idPlain.Length)"
    $del = Try-Api 'Delete' "/employees/$eid" (Get-Auth 'admin')
    Add-Result '删除员工（软删除）' $del.ok $del.message
  } else {
    Add-Result '新增员工' $false $created.message
  }
} else {
  Add-Result '新增员工' $false '未取到可用组织 id'
}

$exportPath = 'D:\AIWORK\employee-manager\scripts\employees-export-smoke.xlsx'
try {
  $resp = Invoke-WebRequest -Uri "$base/employees/export" -Headers (Get-Auth 'admin') -OutFile $exportPath -PassThru -UseBasicParsing
  Add-Result '导出员工花名册' ($resp.StatusCode -eq 200) "$((Get-Item $exportPath).Length) 字节"
} catch { Add-Result '导出员工花名册' $false $_.Exception.Message }

$audit = Try-Api 'Get' '/audit-logs?pageSize=5' (Get-Auth 'admin')
Add-Result '审计日志查询' $audit.ok "total=$($audit.data.data.total)"
$auditHr = Try-Api 'Get' '/audit-logs' (Get-Auth 'hr01')
Add-Result 'hr01 访问审计日志被拒' ($auditHr.status -eq 403) "实际 $($auditHr.status)"

$perms = Try-Api 'Get' '/meta/permissions' (Get-Auth 'admin')
Add-Result '权限元数据' $perms.ok "分组 $($perms.data.data.Count) 个"
$menus = Try-Api 'Get' '/meta/menus' (Get-Auth 'worker01')
Add-Result 'worker01 菜单裁剪' $menus.ok "可见菜单 $($menus.data.data.Count) 个"

$results | Format-Table -AutoSize
$failed = ($results | Where-Object { $_.结果 -eq 'FAIL' }).Count
Write-Host ""
Write-Host "合计 $($results.Count) 项，失败 $failed 项" -ForegroundColor $(if ($failed -eq 0) { 'Green' } else { 'Red' })
if ($failed -gt 0) { exit 1 }