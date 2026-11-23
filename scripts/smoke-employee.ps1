# 员工档案模块（M0-20）联调冒烟：列表/详情/编辑/导出/导入/数据范围与越权
# 前置：apps/api 已启动在 3200，infra 的 em-mysql 已就绪，已执行 seed 与 fixture 生成脚本
$ErrorActionPreference = 'Stop'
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

function Api([string]$method, [string]$path, [string]$token, $body, [string]$outFile) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($body) { $args.Body = ($body | ConvertTo-Json -Depth 6); $args.ContentType = 'application/json' }
  if ($outFile) { $args.OutFile = $outFile }
  try {
    if ($outFile) { Invoke-WebRequest @args | Out-Null; return @{ ok = $true } }
    $res = Invoke-WebRequest @args
    return @{ ok = $true; data = ($res.Content | ConvertFrom-Json) }
  } catch {
    $status = $_.Exception.Response.StatusCode.value__
    $text = ''
    try { $text = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch {}
    return @{ ok = $false; status = $status; text = $text }
  }
}

$admin = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgr = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$worker = Get-Token 'worker01' ('Worker' + '@' + '2026')

Write-Host "`n== 1. 列表与筛选 =="
$list = Api 'Get' '/employees?page=1&pageSize=5' $admin
Add-Result 'admin 列表' $list.ok "total=$($list.data.data.total)，返回 $($list.data.data.items.Count) 行"
$masked = @($list.data.data.items | Where-Object { $_.maskedFields -and $_.maskedFields.Count -gt 0 })
$kw = Api 'Get' '/employees?page=1&pageSize=10&keyword=F9001' $admin
Add-Result '关键字筛选' ($kw.ok -and $kw.data.data.total -ge 1) "命中 $($kw.data.data.total)"
$ws1 = (Api 'Get' '/depts' $admin).data.data | Where-Object { $_.code -eq 'WS01' }
$byDept = Api 'Get' "/employees?page=1&pageSize=50&deptId=$($ws1.id)" $admin
$allInWs = @($byDept.data.data.items | Where-Object { $_.workshopName -ne '一车间' })
Add-Result '按车间（含下级班组）筛选' ($byDept.ok -and $byDept.data.data.total -gt 0 -and $allInWs.Count -eq 0) "一车间 $($byDept.data.data.total) 人"
$resigned = Api 'Get' '/employees?page=1&pageSize=50&employmentStatus=RESIGNED' $admin
Add-Result '在职状态筛选' ($resigned.ok) "离职 $($resigned.data.data.total) 人"

Write-Host "`n== 2. 详情 / 编辑（乐观锁） =="
$target = $kw.data.data.items | Select-Object -First 1
$detail = Api 'Get' "/employees/$($target.id)" $admin
Add-Result '详情' ($detail.ok -and $detail.data.data.employeeNo -eq $target.employeeNo) "工号=$($target.employeeNo)"
$upd = Api 'Patch' "/employees/$($target.id)" $admin @{ currentTask = '冒烟-已更新'; version = $detail.data.data.version }
Add-Result '编辑成功' $upd.ok "version=$($upd.data.data.version)"
$stale = Api 'Patch' "/employees/$($target.id)" $admin @{ currentTask = '冒烟-版本冲突'; version = $detail.data.data.version }
Add-Result '旧版本被拒（409）' ($stale.status -eq 409) "status=$($stale.status)"

Write-Host "`n== 3. 导出 =="
$out = Join-Path $PSScriptRoot '..\artifacts\export-check.xlsx'
Api 'Get' '/employees/export' $admin $null $out | Out-Null
$size = (Get-Item $out).Length
$magic = [System.IO.File]::ReadAllBytes($out)[0..1] -join ' '
Add-Result '导出 xlsx' ($size -gt 4000 -and $magic -eq '80 75') "size=$size magic=$magic"
$mgrExport = Api 'Get' '/employees/export' $mgr
Add-Result 'mgr 无导出权限被拒' (-not $mgrExport.ok) "status=$($mgrExport.status)"

Write-Host "`n== 4. 导入 =="
$fix = Join-Path $PSScriptRoot '..\artifacts\import-fixture.xlsx'
if (-not (Test-Path $fix)) {
  Push-Location (Join-Path $PSScriptRoot '..\apps\api')
  node scripts\make-import-fixture.mjs $fix | Out-Null
  Pop-Location
}
$again = curl.exe -s -X POST "$base/employees/import" -H "Authorization: Bearer $admin" -F "file=@$fix"
$againJson = $again | ConvertFrom-Json
Add-Result '重复导入全部失败（工号唯一）' ($againJson.code -eq 0 -and $againJson.data.created -eq 0 -and $againJson.data.failed -eq 5) "created=$($againJson.data.created) failed=$($againJson.data.failed)"
Add-Result '失败行带行号与原因' ($againJson.data.errors[0].row -gt 1 -and $againJson.data.errors[0].message.Length -gt 4) "首行=$($againJson.data.errors[0].row) 原因=$($againJson.data.errors[0].message)"
$noPerm = curl.exe -s -X POST "$base/employees/import" -H "Authorization: Bearer $mgr" -F "file=@$fix"
$noPermJson = $noPerm | ConvertFrom-Json
Add-Result 'mgr 无导入权限被拒' ($noPermJson.code -ne 0) "code=$($noPermJson.code) $($noPermJson.message)"

Write-Host "`n== 5. 数据范围隔离 =="
$mgrList = Api 'Get' '/employees?page=1&pageSize=100' $mgr
$allowed = @('一车间', '二车间')
$outside = @($mgrList.data.data.items | Where-Object { $allowed -notcontains $_.workshopName })
Add-Result 'mgr 仅见授权车间' ($mgrList.ok -and $outside.Count -eq 0) "mgr total=$($mgrList.data.data.total)"
$allEmp = (Api 'Get' '/employees?page=1&pageSize=200' $admin).data.data.items
$otherEmp = $allEmp | Where-Object { $allowed -notcontains $_.workshopName } | Select-Object -First 1
if ($otherEmp) {
  $cross = Api 'Get' "/employees/$($otherEmp.id)" $mgr
  Add-Result '跨范围查看被拒' (-not $cross.ok -and @(403, 404) -contains $cross.status) "status=$($cross.status)"
} else {
  Add-Result '跨范围查看被拒' $false '未找到范围外样本员工'
}
$workerList = Api 'Get' '/employees?page=1&pageSize=10' $worker
Add-Result 'worker 仅本人范围' ($workerList.ok -and $workerList.data.data.total -le 1) "worker total=$($workerList.data.data.total)"
$workerCreate = Api 'Post' '/employees' $worker @{ employeeNo = 'F9100'; nameVi = 'Không Quyền'; deptId = $ws1.id; hireDate = '2024-01-01'; employeeType = 'STAFF'; employmentStatus = 'ACTIVE' }
Add-Result 'worker 新增被拒' (-not $workerCreate.ok) "status=$($workerCreate.status)"

Write-Host "`n结果：PASS=$($script:pass) FAIL=$($script:fail)`n"
if ($script:fail -gt 0) { exit 1 }