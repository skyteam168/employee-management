# M2-05 考核结果与员工档案联动冒烟
# 覆盖：员工 360 考核块接真实数据（只含已通过/申诉中、最近 5 条、total 口径）、
#       员工列表「最近考核」批量接口（批量取数、数据范围、参数校验、越权不泄露）、
#       考核详情跳 360 的前置接口（员工档案可读）、无结果员工返回空数组
# 前置：apps/api 已在 3200 启动且包含 M2-05 代码；已执行 prisma db seed 与
#       prisma/seed-appraisal-record.ts（有已通过 / 申诉中的演示记录）
# 说明：只读校验，不写任何数据，可重复执行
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
  $pwd = switch ($user) {
    'admin' { 'Admin' + '@' + '2026' }
    'hr01' { 'Hr' + '@' + '2026' }
    'mgr01' { 'Mgr' + '@' + '2026' }
    'leader01' { 'Leader' + '@' + '2026' }
    'worker01' { 'Worker' + '@' + '2026' }
    default { throw "unknown demo user $user" }
  }
  $body = @{ username = $user; password = $pwd } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 8))
    $args.ContentType = 'application/json'
  }
  try {
    $res = Invoke-RestMethod @args
    return @{ ok = $true; status = 200; data = $res.data; code = $res.code }
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return @{ ok = $false; status = $status; data = $null; code = $null }
  }
}

Write-Host '=== M2-05 考核结果与员工档案联动冒烟 ==='

$admin = Login 'admin'
$hr = Login 'hr01'
$leader = Login 'leader01'
$worker = Login 'worker01'
Add-Result '登录四个演示账号' ($admin -and $hr -and $leader -and $worker) ''

# ---------- 准备：找出有「已通过 / 申诉中」结果的员工 ----------
$approved = (Api 'GET' '/appraisals?status=APPROVED&pageSize=50' $admin $null).data
$appealing = (Api 'GET' '/appraisals?status=APPEALING&pageSize=50' $admin $null).data
$resultRows = @($approved.items) + @($appealing.items)
Add-Result '存在已通过/申诉中演示记录' ($resultRows.Count -gt 0) "approved=$($approved.total) appealing=$($appealing.total)"

$targetId = $resultRows[0].employeeId
$targetEmp = (Api 'GET' "/employees/$targetId" $admin $null).data
Add-Result '取目标员工档案' ($targetEmp.id -eq $targetId) "employeeNo=$($targetEmp.employeeNo)"

# ---------- 批量最近考核接口 ----------
$uniqueIds = @($resultRows | ForEach-Object { $_.employeeId } | Select-Object -Unique)
$batchIds = @($uniqueIds | Select-Object -First 5)
$latestRes = Api 'GET' ("/appraisals/latest?employeeIds=" + ($batchIds -join ',')) $admin $null
$latest = @($latestRes.data)
Add-Result '批量最近考核返回 200' ($latestRes.ok) "请求 $($batchIds.Count) 人，返回 $($latest.Count) 条"
Add-Result '返回员工均在请求列表内' (@($latest | Where-Object { $batchIds -notcontains $_.employeeId }).Count -eq 0) ''
Add-Result '每个员工最多一条' (@($latest | Group-Object employeeId | Where-Object { $_.Count -gt 1 }).Count -eq 0) ''
Add-Result '只返回已通过/申诉中' (@($latest | Where-Object { $_.status -notin @('APPROVED', 'APPEALING') }).Count -eq 0) (($latest | ForEach-Object { $_.status } | Select-Object -Unique) -join '/')

$one = $latest[0]
Add-Result '期间格式为 YYYY-MM 或区间' ($one.period -match '^\d{4}-\d{2}($| ~ )') "period=$($one.period)"
Add-Result '期间起止为 YYYY-MM-DD' ($one.periodStart -match '^\d{4}-\d{2}-\d{2}$' -and $one.periodEnd -match '^\d{4}-\d{2}-\d{2}$') "$($one.periodStart)~$($one.periodEnd)"
Add-Result '总分/满分/等级齐全' ($one.totalScore -gt 0 -and $one.maxScore -gt 0 -and $one.gradeLevel) "score=$($one.totalScore)/$($one.maxScore) grade=$($one.gradeLevel)"
Add-Result '模板三语名称齐全' ($one.templateNameZh -and $one.templateNameVi -and $one.templateNameEn) $one.templateNameZh

# ---------- 员工 360 考核块 ----------
$view = (Api 'GET' "/employees/$targetId/360" $admin $null).data
Add-Result '360 考核块 READY' ($view.appraisals.status -eq 'READY') "status=$($view.appraisals.status)"
$items = @($view.appraisals.items)
Add-Result '360 最多返回 5 条' ($items.Count -le 5) "items=$($items.Count) total=$($view.appraisals.total)"
Add-Result '360 只含已通过/申诉中' (@($items | Where-Object { $_.status -notin @('APPROVED', 'APPEALING') }).Count -eq 0) ''
$targetBatch = @($latest | Where-Object { $_.employeeId -eq $targetId })[0]
Add-Result '360 总分与批量接口一致' ($null -ne $targetBatch -and $items[0].score -eq $targetBatch.totalScore) "360=$($items[0].score) 批量=$($targetBatch.totalScore)"
Add-Result '360 考核字段齐全' ($items[0].period -and $items[0].score -gt 0 -and $items[0].grade -and $items[0].templateNameZh -and $items[0].assessedAt) "assessedAt=$($items[0].assessedAt)"

# total 口径：与该员工已通过 + 申诉中条数一致
$empAll = @((Api 'GET' "/appraisals?employeeId=$targetId&pageSize=100" $admin $null).data.items)
$empResultCount = @($empAll | Where-Object { $_.status -in @('APPROVED', 'APPEALING') }).Count
Add-Result '360 total 与结果条数一致' ($view.appraisals.total -eq $empResultCount) "total=$($view.appraisals.total) 期望=$empResultCount"

# 草稿不进档案
$draftEmp = @($empAll | Where-Object { $_.status -notin @('APPROVED', 'APPEALING') })
$draftIds = @($draftEmp | ForEach-Object { $_.id })
$leaked = @($items | Where-Object { $draftIds -contains $_.id })
Add-Result '草稿/待复核/驳回不进 360' ($leaked.Count -eq 0) "非结果记录=$($draftIds.Count)"

# 无结果员工：返回 READY + 空数组 + total=0
$allEmps = @((Api 'GET' '/employees?pageSize=100' $admin $null).data.items)
$withResult = @($empAll | ForEach-Object { $_.employeeId })
$noResultEmp = $allEmps | Where-Object { $resultRows.employeeId -notcontains $_.id } | Select-Object -First 1
if ($noResultEmp) {
  $view2 = (Api 'GET' "/employees/$($noResultEmp.id)/360" $admin $null).data
  Add-Result '无结果员工 360 为空' ($view2.appraisals.status -eq 'READY' -and @($view2.appraisals.items).Count -eq 0 -and $view2.appraisals.total -eq 0) "employeeNo=$($noResultEmp.employeeNo)"
  $empty = Api 'GET' ("/appraisals/latest?employeeIds=" + $noResultEmp.id) $admin $null
  Add-Result '无结果员工批量接口返回空数组' ($empty.ok -and @($empty.data).Count -eq 0) ''
} else {
  Add-Result '无结果员工 360 为空' $false '未找到无考核结果的员工'
}

# ---------- 参数校验 ----------
$noParam = Api 'GET' '/appraisals/latest' $admin $null
Add-Result '缺 employeeIds 返回 400' ($noParam.status -eq 400) "status=$($noParam.status)"

$badUuid = Api 'GET' '/appraisals/latest?employeeIds=not-a-uuid' $admin $null
Add-Result '非法 uuid 返回 400' ($badUuid.status -eq 400) "status=$($badUuid.status)"

$many = @(1..51 | ForEach-Object { $targetId })
$tooMany = Api 'GET' ("/appraisals/latest?employeeIds=" + ($many -join ',')) $admin $null
Add-Result '超过 50 个返回 400' ($tooMany.status -eq 400) "status=$($tooMany.status)"

# ---------- 数据范围 ----------
$workerEmp = (Api 'GET' '/employees?pageSize=5' $worker $null).data.items | Select-Object -First 1
Add-Result 'worker 取到本人档案' ($null -ne $workerEmp) "employeeNo=$($workerEmp.employeeNo)"
$workerSelf = Api 'GET' ("/appraisals/latest?employeeIds=" + $workerEmp.id) $worker $null
Add-Result 'worker 查本人返回 200' ($workerSelf.ok) "count=$(@($workerSelf.data).Count)"
$workerOther = Api 'GET' ("/appraisals/latest?employeeIds=" + $targetId) $worker $null
$workerOtherList = @($workerOther.data)
Add-Result 'worker 查他人返回空不泄露' ($workerOther.ok -and @($workerOtherList | Where-Object { $_.employeeId -ne $workerEmp.id }).Count -eq 0) "count=$($workerOtherList.Count)"

$leaderEmps = @((Api 'GET' '/employees?pageSize=100' $leader $null).data.items)
$leaderIds = @($leaderEmps | ForEach-Object { $_.id })
$leaderLatest = Api 'GET' ("/appraisals/latest?employeeIds=" + (($leaderIds | Select-Object -First 50) -join ',')) $leader $null
$leaderOut = @($leaderLatest.data | Where-Object { $leaderIds -notcontains $_.employeeId })
Add-Result 'leader 批量只回范围内员工' ($leaderLatest.ok -and $leaderOut.Count -eq 0) "count=$(@($leaderLatest.data).Count)"

$outsider = $allEmps | Where-Object { $leaderIds -notcontains $_.id } | Select-Object -First 1
if ($outsider) {
  $leaderOutsider = Api 'GET' ("/appraisals/latest?employeeIds=" + $outsider.id) $leader $null
  Add-Result 'leader 查范围外员工返回空' ($leaderOutsider.ok -and @($leaderOutsider.data).Count -eq 0) "employeeNo=$($outsider.employeeNo)"
  $view3 = Api 'GET' "/employees/$($outsider.id)/360" $leader $null
  Add-Result 'leader 查范围外员工 360 被拦' ($view3.status -in @(403, 404)) "status=$($view3.status)"
} else {
  Add-Result 'leader 查范围外员工返回空' $false '未找到范围外员工'
}

$notFound = Api 'GET' '/employees/00000000-0000-4000-8000-000000000000/360' $admin $null
Add-Result '不存在员工 360 返回 404' ($notFound.status -eq 404) "status=$($notFound.status)"

Write-Host ''
Write-Host ("=== 合计 {0} PASS / {1} FAIL ===" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }