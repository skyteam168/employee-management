#requires -Version 5.1
<#
.SYNOPSIS
  M4-03 车间/班组排名与个人成长曲线接口冒烟测试。

.DESCRIPTION
  只读断言，可重复执行（不造数据；样本为空时相关断言自动 SKIP 并给出原因）：
    1) 接口结构：range / dimension / minSample / kpi / rows / employees 字段齐全
    2) 口径：rank 连续、样本不足不排名、得分率与通过率取值域、KPI 与行数据自洽
    3) 维度：dimension=workshop 全部为车间行（parentId 为空）；team 全部为班组行（parentId 非空）
    4) 钻取：parentId 过滤后所有行 parentId 一致，且行数不超过全厂班组数
    5) 参数合法性：dimension 非法 4053、minSample 0/101 4055、minSample=abc 400、from>to 4050
    6) 个人成长曲线：points 按 endedAt 升序、趋势字段自洽、员工不存在 4054
    7) 权限：worker01 403
    8) CSV 导出：表头随 lang 切换、行数 = 表头 + 组织行 + 个人行、无导出权限 403

.PARAMETER Base
  API 根地址，默认 http://127.0.0.1:3200/api/v1

.PARAMETER AdminPwd / LeaderPwd / WorkerPwd
  各账号口令；不传时从 apps/api/prisma/seed.ts 读取，便于开发环境直接跑。

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\smoke-employee-ranking-m4-03.ps1
#>
param(
  [string]$Base = 'http://127.0.0.1:3200/api/v1',
  [string]$AdminUser = 'admin',
  [string]$AdminPwd = '',
  [string]$LeaderUser = 'leader01',
  [string]$LeaderPwd = '',
  [string]$WorkerUser = 'worker01',
  [string]$WorkerPwd = ''
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$apiDir = Join-Path $repoRoot 'apps\api'
$RankingPath = '/analytics/employee/ranking'
$GrowthPath = '/analytics/employee/growth'
$ExportPath = '/analytics/employee/ranking/export'

$script:pass = 0
$script:fail = 0
$script:skip = 0
$script:failures = @()

function Check {
  param([string]$Name, [bool]$Ok, [string]$Extra = '')
  if ($Ok) {
    $script:pass++
    Write-Host ("PASS  {0}{1}" -f $Name, $(if ($Extra) { " — $Extra" } else { '' })) -ForegroundColor Green
  } else {
    $script:fail++
    $script:failures += $Name
    Write-Host ("FAIL  {0}{1}" -f $Name, $(if ($Extra) { " — $Extra" } else { '' })) -ForegroundColor Red
  }
}

function Skip {
  param([string]$Name, [string]$Reason = '')
  $script:skip++
  Write-Host ("SKIP  {0}{1}" -f $Name, $(if ($Reason) { " — $Reason" } else { '' })) -ForegroundColor Yellow
}

function Section {
  param([string]$Title)
  Write-Host ""
  Write-Host ("=== {0} ===" -f $Title) -ForegroundColor Cyan
}

function Invoke-Api {
  param(
    [string]$Method,
    [string]$Path,
    [string]$Token,
    $Body
  )
  $headers = @{}
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  $requestArgs = @{
    Method      = $Method
    Uri         = "$Base$Path"
    Headers     = $headers
    ContentType = 'application/json; charset=utf-8'
  }
  if ($null -ne $Body) { $requestArgs['Body'] = ([string](ConvertTo-Json -InputObject $Body -Depth 10 -Compress)) }
  try {
    $response = Invoke-WebRequest @requestArgs -UseBasicParsing
    $envelope = $response.Content | ConvertFrom-Json
    return [pscustomobject]@{
      Status   = [int]$response.StatusCode
      Data     = $envelope.data
      Envelope = $envelope
      Raw      = $response.Content
    }
  } catch {
    $status = 0
    $content = ''
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $content = $_.ErrorDetails.Message }
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
      if (-not $content) {
        try {
          $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
          $content = $reader.ReadToEnd()
          $reader.Close()
        } catch { $content = '' }
      }
    }
    $envelope = $(if ($content) { $content | ConvertFrom-Json } else { $null })
    return [pscustomobject]@{
      Status   = $status
      Data     = $(if ($envelope) { $envelope.data } else { $null })
      Envelope = $envelope
      Raw      = $content
    }
  }
}

function Invoke-Download {
  param([string]$Path, [string]$Token)
  $headers = @{}
  if ($Token) { $headers['Authorization'] = "Bearer $Token" }
  try {
    $response = Invoke-WebRequest -Method 'GET' -Uri "$Base$Path" -Headers $headers -UseBasicParsing
    $bytes = $response.RawContentStream.ToArray()
    $text = [System.Text.Encoding]::UTF8.GetString($bytes)
    return [pscustomobject]@{
      Status      = [int]$response.StatusCode
      ContentType = [string]$response.Headers['Content-Type']
      Text        = $text
      Raw         = $text
    }
  } catch {
    $status = 0
    $content = ''
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $content = $_.ErrorDetails.Message }
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return [pscustomobject]@{ Status = $status; ContentType = ''; Text = $content; Raw = $content }
  }
}

function Get-ErrorCode {
  param($Response)
  if ($null -eq $Response) { return $null }
  if ($Response.Envelope -and $Response.Envelope.code) { return [int]$Response.Envelope.code }
  if ($Response.Raw) {
    $match = [regex]::Match($Response.Raw, '"code"\s*:\s*(\d+)')
    if ($match.Success) { return [int]$match.Groups[1].Value }
  }
  return $null
}

function Get-SeedPassword {
  param([string]$Username)
  $seedPath = Join-Path $apiDir 'prisma\seed.ts'
  if (-not (Test-Path $seedPath)) { return $null }
  $text = Get-Content $seedPath -Raw -Encoding UTF8
  $pattern = "username:\s*'{0}',\s*password:\s*'([^']+)'" -f [regex]::Escape($Username)
  $match = [regex]::Match($text, $pattern)
  if ($match.Success) { return $match.Groups[1].Value }
  return $null
}

function Login-As {
  param([string]$Label, [string]$Username, [string]$Password)
  $pwd = if ($Password) { $Password } else { Get-SeedPassword -Username $Username }
  if (-not $pwd) {
    Skip ("{0} 登录" -f $Label) '未提供口令且 seed.ts 中找不到该账号，相关断言跳过'
    return $null
  }
  $res = Invoke-Api -Method 'POST' -Path '/auth/login' -Body @{ username = $Username; password = $pwd }
  if ($res.Status -ge 200 -and $res.Status -lt 300 -and $res.Data.accessToken) {
    Write-Host ("       {0} 登录成功（{1}）" -f $Label, $Username) -ForegroundColor DarkGray
    return $res.Data.accessToken
  }
  Skip ("{0} 登录" -f $Label) ("status={0}，该账号口令不可用：{1}" -f $res.Status, $res.Raw)
  return $null
}

function Has-Field {
  param($Object, [string]$Name)
  if ($null -eq $Object) { return $false }
  return ($Object.PSObject.Properties.Name -contains $Name)
}

function Missing-Fields {
  param($Object, [string[]]$Names)
  $missing = @()
  foreach ($name in $Names) { if (-not (Has-Field -Object $Object -Name $name)) { $missing += $name } }
  return $missing
}

function In-Range {
  param([double]$Value, [double]$Min = 0, [double]$Max = 100)
  return ($Value -ge ($Min - 0.001) -and $Value -le ($Max + 0.001))
}

function Nearly {
  param([double]$A, [double]$B, [double]$Tol = 0.02)
  return ([math]::Abs($A - $B) -le $Tol)
}

function Get-Ranking {
  param([string]$Token, [string]$Query = '')
  return Invoke-Api -Method 'GET' -Path ("$RankingPath$Query") -Token $Token
}

$SUMMARY_FIELDS = @('range', 'dimension', 'minSample', 'kpi', 'rows', 'employees')
$KPI_FIELDS = @('orgCount', 'rankedOrgCount', 'employeeCount', 'sampleCount', 'avgScoreRate', 'topOrgId')
$ROW_FIELDS = @(
  'id', 'code', 'nameZh', 'nameVi', 'nameEn', 'level', 'parentId', 'parentNameZh', 'rank',
  'notEnoughSample', 'sampleCount', 'employeeCount', 'scoreRate', 'avgScore', 'passRate',
  'participationRate', 'appraisalAvgScore'
)
$PERSON_FIELDS = @(
  'employeeId', 'employeeNo', 'displayName', 'teamNameZh', 'workshopNameZh', 'rank',
  'sampleCount', 'scoreRate', 'avgScore', 'passRate', 'latestPublishedAt'
)
$POINT_FIELDS = @('taskId', 'taskCode', 'titleZh', 'titleVi', 'titleEn', 'endedAt', 'score', 'maxScore', 'scoreRate', 'passed', 'rankInTeam', 'teamSampleCount')
$TREND_FIELDS = @('delta', 'max', 'min', 'upStreak', 'downStreak', 'vsTeam')

# ---------------------------------------------------------------- 0. 环境与登录
Section '0. 环境与登录'

$healthBase = $Base -replace '/api/v1/?$', ''
try {
  $health = Invoke-WebRequest -Method 'GET' -Uri "$healthBase/meta/health" -UseBasicParsing -TimeoutSec 10
  Check 'API 健康检查（/meta/health）' ([int]$health.StatusCode -eq 200) "status=$($health.StatusCode)"
} catch {
  Check 'API 健康检查（/meta/health）' $false "无法访问 $healthBase/meta/health，请先启动 dev:api"
  Write-Host '接口未就绪，后续断言无法执行。' -ForegroundColor Red
  exit 1
}

$adminToken = Login-As -Label '管理员' -Username $AdminUser -Password $AdminPwd
$leaderToken = Login-As -Label '部门主管' -Username $LeaderUser -Password $LeaderPwd
$workerToken = Login-As -Label '普通员工' -Username $WorkerUser -Password $WorkerPwd

if (-not $adminToken) {
  Write-Host '缺少管理员令牌，终止。' -ForegroundColor Red
  exit 1
}

# ---------------------------------------------------------------- 1. 结构
Section '1. 排名接口结构（workshop 默认）'

$rankRes = Get-Ranking -Token $adminToken
Check 'GET ranking 返回 200' ($rankRes.Status -eq 200) "status=$($rankRes.Status)"
$summary = $rankRes.Data
if (-not $summary) {
  Write-Host '  ranking 无数据体，终止。' -ForegroundColor Red
  exit 1
}
$missing = Missing-Fields -Object $summary -Names $SUMMARY_FIELDS
Check '响应顶层字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
$missing = Missing-Fields -Object $summary.range -Names @('from', 'to')
Check 'range.from / range.to 齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
$missing = Missing-Fields -Object $summary.kpi -Names $KPI_FIELDS
Check 'kpi 字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
Check 'dimension 默认 workshop' ($summary.dimension -eq 'workshop') "dimension=$($summary.dimension)"
Check 'minSample 默认 3' ([int]$summary.minSample -eq 3) "minSample=$($summary.minSample)"

$rows = @($summary.rows)
$persons = @($summary.employees)
if ($rows.Count -gt 0) {
  $missing = Missing-Fields -Object $rows[0] -Names $ROW_FIELDS
  Check '组织行字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
} else {
  Skip '组织行字段齐全' '当前区间无组织数据'
}
if ($persons.Count -gt 0) {
  $missing = Missing-Fields -Object $persons[0] -Names $PERSON_FIELDS
  Check '个人行字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
} else {
  Skip '个人行字段齐全' '当前区间无个人数据'
}

# ---------------------------------------------------------------- 2. 口径
Section '2. 排名口径自洽'

$workshopRows = @($rows | Where-Object { $_.level -eq 'WORKSHOP' })
Check 'workshop 维度下全部为车间行' ($workshopRows.Count -eq $rows.Count) ("车间行 {0} / 共 {1}" -f $workshopRows.Count, $rows.Count)
Check 'workshop 行 parentId 为空' (@($rows | Where-Object { $null -ne $_.parentId }).Count -eq 0) ''

$ranked = @($rows | Where-Object { $null -ne $_.rank })
$notEnough = @($rows | Where-Object { $_.notEnoughSample -eq $true })
Check '有名次行数 = kpi.rankedOrgCount' ($ranked.Count -eq [int]$summary.kpi.rankedOrgCount) ("行 {0} / kpi {1}" -f $ranked.Count, $summary.kpi.rankedOrgCount)
Check '组织行数 = kpi.orgCount' ($rows.Count -eq [int]$summary.kpi.orgCount) ("行 {0} / kpi {1}" -f $rows.Count, $summary.kpi.orgCount)
Check '样本不足行都没有名次' (@($notEnough | Where-Object { $null -ne $_.rank }).Count -eq 0) ("样本不足 {0} 行" -f $notEnough.Count)
Check '样本不足行样本量都低于门槛' (@($notEnough | Where-Object { [int]$_.sampleCount -ge [int]$summary.minSample }).Count -eq 0) ("门槛 {0}" -f $summary.minSample)

if ($ranked.Count -gt 0) {
  $ranks = @($ranked | ForEach-Object { [int]$_.rank } | Sort-Object)
  $expected = 1..$ranks.Count
  Check '名次从 1 连续无断层' (($ranks -join ',') -eq ($expected -join ',')) ($ranks -join ',')
  $ordered = $true
  for ($i = 1; $i -lt $ranked.Count; $i++) {
    if ([double]$ranked[$i - 1].scoreRate -lt [double]$ranked[$i].scoreRate - 0.001) { $ordered = $false }
  }
  Check '有名次行按得分率降序' $ordered ''
  $ratesOk = @($rows | Where-Object { -not (In-Range ([double]$_.scoreRate)) }).Count -eq 0
  Check '得分率取值域 0–100' $ratesOk ''
  $passOk = @($rows | Where-Object { -not (In-Range ([double]$_.passRate)) }).Count -eq 0
  Check '通过率取值域 0–100' $passOk ''
  $partOk = @($rows | Where-Object { -not (In-Range ([double]$_.participationRate)) }).Count -eq 0
  Check '参与率取值域 0–100' $partOk ''
  Check 'kpi.topOrgId 指向第 1 名' ([string]$summary.kpi.topOrgId -eq [string](@($ranked | Where-Object { [int]$_.rank -eq 1 })[0].id)) "topOrgId=$($summary.kpi.topOrgId)"
  Check 'kpi.avgScoreRate 取值域 0–100' (In-Range ([double]$summary.kpi.avgScoreRate)) "avg=$($summary.kpi.avgScoreRate)"

  $personRanks = @($persons | ForEach-Object { [int]$_.rank } | Sort-Object)
  Check '个人榜名次从 1 连续' (($personRanks -join ',') -eq ((1..$personRanks.Count) -join ',')) ("个人 {0} 人" -f $persons.Count)
  $personOrdered = $true
  for ($i = 1; $i -lt $persons.Count; $i++) {
    if ([double]$persons[$i - 1].scoreRate -lt [double]$persons[$i].scoreRate - 0.001) { $personOrdered = $false }
  }
  Check '个人榜按得分率降序' $personOrdered ''
} else {
  Skip '名次与排序断言' '当前区间没有达到门槛的组织'
}

$sumSamples = ($rows | Measure-Object -Property sampleCount -Sum).Sum
if ($null -eq $sumSamples) { $sumSamples = 0 }
Check 'kpi.sampleCount ≤ Σ行样本量' ([int]$summary.kpi.sampleCount -le ($sumSamples + 0)) ("kpi {0} / 行合计 {1}" -f $summary.kpi.sampleCount, $sumSamples)

# ---------------------------------------------------------------- 3. 维度与钻取
Section '3. team 维度与钻取'

$teamRes = Get-Ranking -Token $adminToken -Query '?dimension=team'
Check 'GET ranking?dimension=team 返回 200' ($teamRes.Status -eq 200) "status=$($teamRes.Status)"
$teamRows = @($teamRes.Data.rows)
if ($teamRows.Count -gt 0) {
  Check 'team 维度下全部为班组行' (@($teamRows | Where-Object { $_.level -ne 'TEAM' }).Count -eq 0) ("班组行 {0}" -f $teamRows.Count)
  Check 'team 行 parentId 都非空' (@($teamRows | Where-Object { $null -eq $_.parentId }).Count -eq 0) ''
  Check 'team 行三语名称齐全（zh/vi）' (@($teamRows | Where-Object { -not $_.nameZh -or -not $_.nameVi }).Count -eq 0) ''
} else {
  Skip 'team 维度断言' '当前区间无班组数据'
}

if ($workshopRows.Count -gt 0) {
  $target = $workshopRows[0]
  $drillRes = Get-Ranking -Token $adminToken -Query ("?dimension=team&parentId={0}" -f $target.id)
  # 逐个车间钻取，取班组最多的车间做主断言（有的车间下暂无班组，属数据现状）
  foreach ($w in $workshopRows) {
    $r = Get-Ranking -Token $adminToken -Query ("?dimension=team&parentId={0}" -f $w.id)
    if ($r.Status -eq 200 -and @($r.Data.rows).Count -gt @($drillRes.Data.rows).Count) {
      $target = $w
      $drillRes = $r
    }
  }
  Check '钻取车间返回 200' ($drillRes.Status -eq 200) "status=$($drillRes.Status)"
  $drillRows = @($drillRes.Data.rows)
  Check '钻取结果全部属于该车间' (@($drillRows | Where-Object { [string]$_.parentId -ne [string]$target.id }).Count -eq 0) ("{0} → {1} 个班组" -f $target.nameZh, $drillRows.Count)
  Check '钻取行数不超过全厂班组数' ($drillRows.Count -le $teamRows.Count) ("钻取 {0} / 全厂 {1}" -f $drillRows.Count, $teamRows.Count)
  Check '钻取响应保留 parentId 维度' ($drillRes.Data.dimension -eq 'team') "dimension=$($drillRes.Data.dimension)"
} else {
  Skip '钻取断言' '当前区间无车间数据'
}

# ---------------------------------------------------------------- 4. 参数合法性
Section '4. 参数合法性'

$res = Get-Ranking -Token $adminToken -Query '?dimension=section'
Check 'dimension 非法 → 4053（400）' ((Get-ErrorCode $res) -eq 4053 -and $res.Status -eq 400) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
$res = Get-Ranking -Token $adminToken -Query '?minSample=0'
Check 'minSample=0 → 4055（400）' ((Get-ErrorCode $res) -eq 4055 -and $res.Status -eq 400) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
$res = Get-Ranking -Token $adminToken -Query '?minSample=101'
Check 'minSample=101 → 4055（400）' ((Get-ErrorCode $res) -eq 4055 -and $res.Status -eq 400) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
$res = Get-Ranking -Token $adminToken -Query '?minSample=abc'
Check 'minSample=abc → 400' ($res.Status -eq 400) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
$res = Get-Ranking -Token $adminToken -Query ("?from={0}&to={1}" -f $summary.range.to, $summary.range.from)
Check '起止倒置 → 4050（400）' ((Get-ErrorCode $res) -eq 4050 -and $res.Status -eq 400) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
$res = Get-Ranking -Token $adminToken -Query '?from=2020-01-01&to=2021-12-31'
Check '跨度超 366 天 → 4050（400）' ((Get-ErrorCode $res) -eq 4050 -and $res.Status -eq 400) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
$res = Get-Ranking -Token $adminToken -Query ("?minSample={0}" -f [int]$summary.minSample)
Check 'minSample 合法值回显一致' ([int]$res.Data.minSample -eq [int]$summary.minSample) "minSample=$($res.Data.minSample)"

# ---------------------------------------------------------------- 5. 个人成长曲线
Section '5. 个人成长曲线'

if ($persons.Count -gt 0) {
  $person = $persons[0]
  $g = Invoke-Api -Method 'GET' -Path ("{0}?employeeId={1}" -f $GrowthPath, $person.employeeId) -Token $adminToken
  Check 'GET growth 返回 200' ($g.Status -eq 200) "status=$($g.Status)"
  $curve = $g.Data
  $missing = Missing-Fields -Object $curve -Names @('employee', 'teamBaseline', 'factoryBaseline', 'range', 'points', 'trend', 'insufficient')
  Check '成长曲线顶层字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
  $missing = Missing-Fields -Object $curve.trend -Names $TREND_FIELDS
  Check 'trend 字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
  Check 'employee.id 与请求一致' ([string]$curve.employee.id -eq [string]$person.employeeId) "id=$($curve.employee.id)"

  $points = @($curve.points)
  if ($points.Count -gt 0) {
    $missing = Missing-Fields -Object $points[0] -Names $POINT_FIELDS
    Check '曲线数据点字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
    $ascending = $true
    for ($i = 1; $i -lt $points.Count; $i++) {
      if ([datetime]$points[$i - 1].endedAt -gt [datetime]$points[$i].endedAt) { $ascending = $false }
    }
    Check '数据点按 endedAt 升序' $ascending ("{0} 个点" -f $points.Count)
    Check '数据点得分率取值域 0–100' (@($points | Where-Object { -not (In-Range ([double]$_.scoreRate)) }).Count -eq 0) ''
    $recalc = $true
    foreach ($p in $points) {
      if ([double]$p.maxScore -gt 0) {
        $expect = [math]::Round(([double]$p.score / [double]$p.maxScore) * 100, 2)
        if (-not (Nearly ([double]$p.scoreRate) $expect 0.05)) { $recalc = $false }
      }
    }
    Check '得分率 = 得分 ÷ 满分' $recalc ''
    Check '数据点不足 2 个时 insufficient=true' (($points.Count -lt 2) -eq [bool]$curve.insufficient) ("points={0} insufficient={1}" -f $points.Count, $curve.insufficient)
    if ($points.Count -ge 2) {
      $first = [double]$points[0].scoreRate
      $last = [double]$points[$points.Count - 1].scoreRate
      Check 'trend.delta = 末点 − 首点' (Nearly ([double]$curve.trend.delta) ($last - $first) 0.05) ("delta={0} 计算={1}" -f $curve.trend.delta, [math]::Round($last - $first, 2))
      $maxRate = ($points | Measure-Object -Property scoreRate -Maximum).Maximum
      $minRate = ($points | Measure-Object -Property scoreRate -Minimum).Minimum
      Check 'trend.max / min 与数据点一致' ((Nearly ([double]$curve.trend.max) ([double]$maxRate) 0.05) -and (Nearly ([double]$curve.trend.min) ([double]$minRate) 0.05)) ("max={0}/{1} min={2}/{3}" -f $curve.trend.max, $maxRate, $curve.trend.min, $minRate)
    }
    $pointIds = @($points | ForEach-Object { [string]$_.taskId })
    $teamIds = @($curve.teamBaseline | ForEach-Object { [string]$_.taskId })
    Check '班组基准 taskId ⊆ 数据点 taskId' (@($teamIds | Where-Object { $pointIds -notcontains $_ }).Count -eq 0) ("基准 {0} / 数据点 {1}" -f $teamIds.Count, $pointIds.Count)
    Check '全厂基准 taskId ⊆ 数据点 taskId' (@(@($curve.factoryBaseline | ForEach-Object { [string]$_.taskId }) | Where-Object { $pointIds -notcontains $_ }).Count -eq 0) ''
  } else {
    Skip '数据点断言' '该员工当前区间没有已发布成绩'
  }

  $fakeId = '00000000-0000-4000-8000-000000000000'
  $res = Invoke-Api -Method 'GET' -Path ("{0}?employeeId={1}" -f $GrowthPath, $fakeId) -Token $adminToken
  Check '员工不存在 → 4054（404）' ((Get-ErrorCode $res) -eq 4054 -and $res.Status -eq 404) ("status={0} code={1}" -f $res.Status, (Get-ErrorCode $res))
  $res = Invoke-Api -Method 'GET' -Path ("{0}?employeeId=not-a-uuid" -f $GrowthPath) -Token $adminToken
  Check 'employeeId 非法 → 400' ($res.Status -eq 400) ("status={0}" -f $res.Status)
} else {
  Skip '个人成长曲线断言' '当前区间无个人数据'
}

# ---------------------------------------------------------------- 6. CSV 导出
Section '6. CSV 导出'

$csv = Invoke-Download -Path ("{0}?lang=zh-CN" -f $ExportPath) -Token $adminToken
Check '导出 200' ($csv.Status -eq 200) "status=$($csv.Status)"
if ($csv.Status -eq 200) {
  Check '导出 Content-Type 为 CSV' ($csv.ContentType -like '*csv*') $csv.ContentType
  $lines = @($csv.Text -split "`r?`n" | Where-Object { $_ -ne '' })
  $expectLines = 1 + $rows.Count + $persons.Count
  Check 'CSV 行数 = 表头 + 组织行 + 个人行' ($lines.Count -eq $expectLines) ("实际 {0} / 期望 {1}" -f $lines.Count, $expectLines)
  Check 'zh-CN 表头首列「层级」' ($lines[0].StartsWith('层级')) $lines[0]
  $csvEn = Invoke-Download -Path ("{0}?lang=en-US" -f $ExportPath) -Token $adminToken
  $linesEn = @($csvEn.Text -split "`r?`n" | Where-Object { $_ -ne '' })
  Check 'en-US 表头随 lang 切换' ($csvEn.Status -eq 200 -and $linesEn[0].StartsWith('Level')) $linesEn[0]
}

if ($workerToken) {
  $res = Get-Ranking -Token $workerToken
  Check 'worker01 查排名 → 403' ($res.Status -eq 403) ("status={0}" -f $res.Status)
  if ($persons.Count -gt 0) {
    $res = Invoke-Api -Method 'GET' -Path ("{0}?employeeId={1}" -f $GrowthPath, $persons[0].employeeId) -Token $workerToken
    Check 'worker01 查成长曲线 → 403' ($res.Status -eq 403) ("status={0}" -f $res.Status)
  }
  $res = Invoke-Download -Path $ExportPath -Token $workerToken
  Check 'worker01 导出 → 403' ($res.Status -eq 403) ("status={0}" -f $res.Status)
} else {
  Skip 'worker01 权限断言' '未取得 worker01 令牌'
}

if ($leaderToken) {
  $res = Get-Ranking -Token $leaderToken
  Check 'leader01 查排名 → 200' ($res.Status -eq 200) ("status={0}" -f $res.Status)
  if ($res.Status -eq 200) {
    $leaderRows = @($res.Data.rows)
    Check 'leader01 组织行数不超过 admin' ($leaderRows.Count -le $rows.Count) ("leader {0} / admin {1}" -f $leaderRows.Count, $rows.Count)
    Check 'leader01 覆盖人数不超过 admin' ([int]$res.Data.kpi.employeeCount -le [int]$summary.kpi.employeeCount) ("leader {0} / admin {1}" -f $res.Data.kpi.employeeCount, $summary.kpi.employeeCount)
    $leaderPersons = @($res.Data.employees)
    $adminIds = @($persons | ForEach-Object { [string]$_.employeeId })
    if ($adminIds.Count -gt 0 -and $leaderPersons.Count -gt 0) {
      Check 'leader01 个人榜 ⊆ admin 个人榜' (@($leaderPersons | Where-Object { $adminIds -notcontains [string]$_.employeeId }).Count -eq 0) ''
    }
  }
  $res = Invoke-Download -Path $ExportPath -Token $leaderToken
  Check 'leader01 导出无权限 → 403' ($res.Status -eq 403) ("status={0}" -f $res.Status)
} else {
  Skip 'leader01 权限断言' '未取得 leader01 令牌'
}

# ---------------------------------------------------------------- 汇总
Section '汇总'
Write-Host ("通过 {0} / 失败 {1} / 跳过 {2}" -f $script:pass, $script:fail, $script:skip) -ForegroundColor Cyan
if ($script:fail -gt 0) {
  Write-Host ("失败项：{0}" -f ($script:failures -join '；')) -ForegroundColor Red
  exit 1
}
Write-Host 'M4-03 冒烟全部通过。' -ForegroundColor Green
exit 0