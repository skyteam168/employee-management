# M1-07 技能矩阵看板冒烟
# 覆盖：概览口径自洽（汇总=各行之和、覆盖率、单元格各级之和、列合计）、技能/车间筛选、
#       无匹配空态、参数校验 400、未登录 401、三种数据范围下的可见行数
# 前置：apps/api 运行在 3200，已执行 seed（演示员工 NV0001/NV0004/NV0008 评定已就绪）
# 说明：纯只读脚本，不写任何数据，跑完无需还原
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

function Api([string]$method, [string]$path, [string]$token) {
  $args = @{ Method = $method; Uri = "$base$path"; UseBasicParsing = $true }
  if ($token) { $args.Headers = @{ Authorization = "Bearer $token" } }
  try {
    $res = Invoke-WebRequest @args
    return @{ ok = $true; status = $res.StatusCode; body = ($res.Content | ConvertFrom-Json) }
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return @{ ok = $false; status = $status; body = $null }
  }
}

$adminT = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgrT = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker' + '@' + '2026')

Write-Host "`n== 1. 概览与口径自洽（admin） =="
$r = Api 'Get' '/skill-board' $adminT
$d = $r.body.data
$rows = @($d.workshops)
$skills = @($d.skills)
Add-Result '概览可读' ($r.ok -and $null -ne $d) "status=$($r.status)"

$sumEmp = ($rows | Measure-Object -Property employeeCount -Sum).Sum
$sumAssessed = ($rows | Measure-Object -Property assessedEmployeeCount -Sum).Sum
$sumGap = ($rows | Measure-Object -Property gapEmployeeCount -Sum).Sum
Add-Result '汇总在职工数=各行之和' ($d.summary.employeeCount -eq $sumEmp) "summary=$($d.summary.employeeCount) rows=$sumEmp"
Add-Result '汇总已评定=各行之和' ($d.summary.assessedEmployeeCount -eq $sumAssessed) "summary=$($d.summary.assessedEmployeeCount) rows=$sumAssessed"
Add-Result '汇总缺口=各行之和' ($d.summary.gapEmployeeCount -eq $sumGap) "summary=$($d.summary.gapEmployeeCount) rows=$sumGap"
$expectRate = 0
if ($sumEmp -gt 0) { $expectRate = [math]::Round($sumAssessed / $sumEmp * 100, 1) }
Add-Result '覆盖率=已评定/在职（一位小数）' ($d.summary.coverageRate -eq $expectRate) "api=$($d.summary.coverageRate) expect=$expectRate"
Add-Result '技能列数=种子 5 项' ($skills.Count -eq 5) "count=$($skills.Count)"
Add-Result '存在已评定数据（看板非空）' ($sumAssessed -gt 0 -and $d.summary.assessmentCount -gt 0) "assessed=$sumAssessed records=$($d.summary.assessmentCount)"

$mismatch = @($rows | Where-Object { @($_.cells).Count -ne $skills.Count })
Add-Result '每行单元格数=技能列数' ($mismatch.Count -eq 0) "rows=$($rows.Count) skills=$($skills.Count) bad=$($mismatch.Count)"

$cellBad = 0
foreach ($row in $rows) {
  $cells = @($row.cells)
  for ($i = 0; $i -lt $cells.Count; $i++) {
    $levels = @($cells[$i].levelCounts)
    $sum = 0
    foreach ($n in $levels) { $sum += [int]$n }
    if ($levels.Count -ne 5) { $cellBad++ }
    if ($sum -ne [int]$cells[$i].holders) { $cellBad++ }
    if ($sum -gt 0 -and $null -eq $cells[$i].avgLevel) { $cellBad++ }
    if ($sum -eq 0 -and $null -ne $cells[$i].avgLevel) { $cellBad++ }
  }
}
Add-Result '单元格：5 级分布完整、持有人数=各级之和、均级有无一致' ($cellBad -eq 0) "bad=$cellBad"

$colBad = 0
for ($i = 0; $i -lt $skills.Count; $i++) {
  $expectHolders = 0
  $expectLevels = @(0, 0, 0, 0, 0)
  foreach ($row in $rows) {
    $cell = @($row.cells)[$i]
    $expectHolders += [int]$cell.holders
    $levels = @($cell.levelCounts)
    for ($k = 0; $k -lt 5; $k++) { $expectLevels[$k] += [int]$levels[$k] }
  }
  if ([int]$skills[$i].totalHolders -ne $expectHolders) { $colBad++ }
  $apiLevels = @($skills[$i].levelCounts)
  for ($k = 0; $k -lt 5; $k++) {
    if ([int]$apiLevels[$k] -ne $expectLevels[$k]) { $colBad++ }
  }
}
Add-Result '列合计=各行相加（人数与 1–5 级分布）' ($colBad -eq 0) "bad=$colBad"
Add-Result '缺口人数不超过已评定人数' ($d.summary.gapEmployeeCount -le $d.summary.assessedEmployeeCount) "gap=$($d.summary.gapEmployeeCount) assessed=$($d.summary.assessedEmployeeCount)"
Add-Result '行头带车间编码与名称' (@($rows | Where-Object { $_.workshopId -and $_.workshopCode -and $_.workshopNameZh }).Count -ge 1) "rows=$($rows.Count)"

Write-Host "`n== 2. 技能与车间筛选 =="
$kw = Api 'Get' '/skill-board?keyword=SK001' $adminT
$kwSkills = @($kw.body.data.skills)
Add-Result '关键字 SK001 只留 1 列' ($kw.ok -and $kwSkills.Count -eq 1 -and $kwSkills[0].code -eq 'SK001') "status=$($kw.status) count=$($kwSkills.Count)"
$kwRows = @($kw.body.data.workshops)
Add-Result '技能筛选后行数不变、单元格同步裁剪' ($kwRows.Count -eq $rows.Count -and @(@($kwRows[0].cells).Count) -eq 1) "rows=$($kwRows.Count)"

$cat = $skills[0].category
if ($cat) {
  $catRes = Api 'Get' ("/skill-board?category={0}" -f [uri]::EscapeDataString($cat)) $adminT
  $catSkills = @($catRes.body.data.skills)
  $bad = @($catSkills | Where-Object { $_.category -ne $cat })
  Add-Result '分类筛选只留该类技能' ($catRes.ok -and $catSkills.Count -gt 0 -and $bad.Count -eq 0) "category=$cat count=$($catSkills.Count)"
} else {
  Add-Result '分类筛选只留该类技能' $false '种子技能无分类，无法验证'
}

$wsRow = @($rows | Where-Object { $_.workshopId })[0]
$wsRes = Api 'Get' ("/skill-board?workshopId={0}" -f $wsRow.workshopId) $adminT
$wsRows = @($wsRes.body.data.workshops)
Add-Result '车间筛选只返回该车间 1 行' ($wsRes.ok -and $wsRows.Count -eq 1 -and $wsRows[0].workshopId -eq $wsRow.workshopId) "status=$($wsRes.status) rows=$($wsRows.Count)"
Add-Result '车间筛选后汇总口径随行收窄' ($wsRes.body.data.summary.employeeCount -eq $wsRow.employeeCount) "summary=$($wsRes.body.data.summary.employeeCount) row=$($wsRow.employeeCount)"

$none = Api 'Get' '/skill-board?keyword=NOSUCHSKILL999' $adminT
$noneSkills = @($none.body.data.skills)
$noneRows = @($none.body.data.workshops)
$noneCellsOk = @($noneRows | Where-Object { @($_.cells).Count -ne 0 }).Count -eq 0
Add-Result '无匹配技能返回空列与空单元格' ($none.ok -and $noneSkills.Count -eq 0 -and $noneRows.Count -eq $rows.Count -and $noneCellsOk) "skills=$($noneSkills.Count) rows=$($noneRows.Count)"

Write-Host "`n== 3. 参数校验与鉴权 =="
$bad1 = Api 'Get' '/skill-board?workshopId=not-a-uuid' $adminT
Add-Result '车间 id 非 UUID 返回 400' ($bad1.status -eq 400) "status=$($bad1.status)"
$longKw = 'a' * 80
$bad2 = Api 'Get' ("/skill-board?keyword={0}" -f $longKw) $adminT
Add-Result '关键字超 60 字返回 400' ($bad2.status -eq 400) "status=$($bad2.status)"
$anon = Api 'Get' '/skill-board' $null
Add-Result '未登录返回 401' ($anon.status -eq 401) "status=$($anon.status)"

Write-Host "`n== 4. 数据范围（mgr01 / worker01） =="
$mgr = Api 'Get' '/skill-board' $mgrT
$mgrD = $mgr.body.data
$mgrRows = @($mgrD.workshops)
Add-Result 'mgr01 概览可读' ($mgr.ok -and $null -ne $mgrD) "status=$($mgr.status)"
Add-Result 'mgr01 在职工数不超过 admin' ($mgrD.summary.employeeCount -le $d.summary.employeeCount -and $mgrD.summary.employeeCount -gt 0) "mgr=$($mgrD.summary.employeeCount) admin=$($d.summary.employeeCount)"
$adminWsIds = @($rows | Where-Object { $_.workshopId } | ForEach-Object { $_.workshopId })
$mgrOutOfScope = @($mgrRows | Where-Object { $_.workshopId -and ($adminWsIds -notcontains $_.workshopId) })
Add-Result 'mgr01 只看到自己范围内的车间' ($mgrOutOfScope.Count -eq 0) "rows=$($mgrRows.Count)"
Add-Result 'mgr01 覆盖率按自己范围重算' ($mgrD.summary.coverageRate -eq [math]::Round($mgrD.summary.assessedEmployeeCount / $mgrD.summary.employeeCount * 100, 1)) "rate=$($mgrD.summary.coverageRate)"

$worker = Api 'Get' '/skill-board' $workerT
$wD = $worker.body.data
Add-Result 'worker01 概览可读' ($worker.ok -and $null -ne $wD) "status=$($worker.status)"
Add-Result 'worker01 数据范围只含本人' ($wD.summary.employeeCount -eq 1) "employeeCount=$($wD.summary.employeeCount)"
Add-Result 'worker01 技能列仍返回（列头全量）' (@($wD.skills).Count -eq 5) "skills=$(@($wD.skills).Count)"

Write-Host ("`n===== M1-07 技能矩阵看板冒烟：{0} PASS / {1} FAIL =====" -f $script:pass, $script:fail) -ForegroundColor Cyan
if ($script:fail -gt 0) { exit 1 }