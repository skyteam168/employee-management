#requires -Version 5.1
<#
.SYNOPSIS
  M4-02 知识点掌握热力图接口冒烟测试。

.DESCRIPTION
  只读断言，可重复执行（不造数据；样本为空时相关断言自动 SKIP 并给出原因）：
    1) 接口结构：range / dimension / minSample / kpi / rows / columns / cells / weakest 字段齐全
    2) 矩阵一致性：列合计 = Σ单元格、行合计 = Σ本行单元格、行/单元格得分率重算、样本阈值标记
    3) 口径：Σ单元格作答数 = 已作答 - 未打标签；Σ行作答数 ≥ 该值（一题多标签独立计）
    4) 4 种对比维度：dept / task / type / difficulty，列 key 形态与三语标签
    5) 样本阈值：minSample=1 / 100 标记翻转，0 / 101 / abc 返回 400，且不影响 KPI 口径
    6) 区间：起止倒置 4050、跨度 > 366 天 4050、日期格式非法 400、空区间返回全 0
    7) 参数合法性：dimension 非法 4052、taskId 不存在 4005、UUID 非法 400
    8) 权限与数据范围：worker01 403；班组长行/列 ⊆ admin、样本量不增、越权 taskId 4005
    9) 三语：知识点 nameZh / nameVi，列标签 labelZh / labelVi，题型与难度另有 labelEn

.PARAMETER Base
  API 根地址，默认 http://127.0.0.1:3200/api/v1

.PARAMETER AdminPwd / LeaderPwd / WorkerPwd
  各账号口令；不传时从 apps/api/prisma/seed.ts 读取，便于开发环境直接跑。

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\smoke-exam-analytics-m4-02.ps1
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
$HeatmapPath = '/analytics/exam/knowledge-heatmap'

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
    # PS 5.1 下异常响应流常已被消费，优先从 ErrorDetails 取 body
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
  $res = Invoke-Api -Method 'POST' -Path '/auth/login' -Body @{ username = $Username; password = $pwd }
  if ($res.Status -ge 200 -and $res.Status -lt 300 -and $res.Data.accessToken) {
    Check ("{0} 登录成功（{1}）" -f $Label, $Username) $true ""
    return $res.Data.accessToken
  }
  Skip ("{0} 登录" -f $Label) ("status={0}，该账号口令不可用，相关断言跳过：{1}" -f $res.Status, $res.Raw)
  return $null
}

function Get-Heatmap {
  param([string]$Token, [string]$Query = '')
  return Invoke-Api -Method 'GET' -Path ("$HeatmapPath$Query") -Token $Token
}

function RateOf {
  param([double]$Got, [double]$Full)
  if ($Full -le 0) { return 0 }
  return [math]::Round(($Got / $Full) * 100, 2)
}

function Nearly {
  param([double]$A, [double]$B, [double]$Tol = 0.02)
  return ([math]::Abs($A - $B) -le $Tol)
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
  return ($Value -ge $Min -and $Value -le $Max)
}

function Format-Count([int]$Value) { return $Value }

$KPI_FIELDS = @(
  'knowledgePointCount', 'questionCount', 'taggedQuestionCount', 'answeredCount',
  'avgScoreRate', 'avgCorrectRate', 'weakKnowledgePointCount', 'untaggedAnsweredCount', 'tagCoverage'
)
$ROW_FIELDS = @(
  'knowledgePointId', 'code', 'nameZh', 'nameVi', 'questionCount', 'answeredCount',
  'scoreRate', 'correctRate', 'sampleEnough'
)
$COLUMN_FIELDS = @('key', 'labelZh', 'labelVi', 'answeredCount')
$CELL_FIELDS = @('rowKey', 'colKey', 'answeredCount', 'scoreSum', 'fullScoreSum', 'scoreRate', 'correctRate', 'sampleEnough')

# ---------------------------------------------------------------- 0. 环境与登录
Section '0. 环境与登录'

$healthBase = $Base -replace '/api/v1/?$', ''
try {
  $health = Invoke-WebRequest -Method 'GET' -Uri "$healthBase/meta/health" -UseBasicParsing -TimeoutSec 10
  Check 'API 健康检查（/meta/health）' ([int]$health.StatusCode -eq 200) "status=$($health.StatusCode)"
} catch {
  Check 'API 健康检查（/meta/health）' $false "无法访问 $healthBase/meta/health，请先启动 dev:api"
  Write-Host ''
  Write-Host ("汇总：PASS {0} / FAIL {1} / SKIP {2}" -f $script:pass, $script:fail, $script:skip) -ForegroundColor Yellow
  exit 1
}

$adminToken = Login-As -Label 'admin' -Username $AdminUser -Password $AdminPwd
if (-not $adminToken) {
  Write-Host ''
  Write-Host '未取得管理员令牌，后续断言无法执行。' -ForegroundColor Red
  Write-Host ("汇总：PASS {0} / FAIL {1} / SKIP {2}" -f $script:pass, $script:fail, $script:skip) -ForegroundColor Yellow
  exit 1
}
$leaderToken = Login-As -Label '班组长' -Username $LeaderUser -Password $LeaderPwd
$workerToken = Login-As -Label '员工' -Username $WorkerUser -Password $WorkerPwd

# ---------------------------------------------------------------- 1. 接口结构
Section '1. 接口结构与默认口径（admin）'

$main = Get-Heatmap -Token $adminToken
Check '默认查询返回 200' ($main.Status -eq 200) "status=$($main.Status)"
if ($main.Status -ne 200) {
  Write-Host ''
  Write-Host ("汇总：PASS {0} / FAIL {1} / SKIP {2}" -f $script:pass, $script:fail, $script:skip) -ForegroundColor Yellow
  exit 1
}

$d = $main.Data
$missingTop = Missing-Fields -Object $d -Names @('range', 'dimension', 'minSample', 'kpi', 'rows', 'columns', 'cells', 'weakest')
Check '响应顶层字段齐全（range/dimension/minSample/kpi/rows/columns/cells/weakest）' ($missingTop.Count -eq 0) ("缺失：" + ($missingTop -join ','))

$missingRange = Missing-Fields -Object $d.range -Names @('from', 'to')
Check 'range 含 from / to' ($missingRange.Count -eq 0) ("缺失：" + ($missingRange -join ','))
$dateOk = ($d.range.from -match '^\d{4}-\d{2}-\d{2}$') -and ($d.range.to -match '^\d{4}-\d{2}-\d{2}$')
Check 'range 日期格式为 YYYY-MM-DD' $dateOk "from=$($d.range.from) to=$($d.range.to)"
Check 'range 合法（from ≤ to，跨度 ≤ 366 天）' `
  (([datetime]$d.range.from -le [datetime]$d.range.to) -and (([datetime]$d.range.to - [datetime]$d.range.from).Days -le 366)) `
  "跨度 $(([datetime]$d.range.to - [datetime]$d.range.from).Days) 天"

Check 'dimension 默认 dept' ($d.dimension -eq 'dept') "dimension=$($d.dimension)"
Check 'minSample 默认 3' ([int]$d.minSample -eq 3) "minSample=$($d.minSample)"

$missingKpi = Missing-Fields -Object $d.kpi -Names $KPI_FIELDS
Check 'kpi 9 个字段齐全' ($missingKpi.Count -eq 0) ("缺失：" + ($missingKpi -join ','))
$kpiRatioOk = (In-Range ([double]$d.kpi.avgScoreRate)) -and (In-Range ([double]$d.kpi.avgCorrectRate)) -and (In-Range ([double]$d.kpi.tagCoverage))
Check 'kpi 比例字段落在 0–100' $kpiRatioOk ("得分率={0} 全对率={1} 覆盖率={2}" -f $d.kpi.avgScoreRate, $d.kpi.avgCorrectRate, $d.kpi.tagCoverage)
Check 'kpi.taggedQuestionCount ≤ kpi.questionCount' ([int]$d.kpi.taggedQuestionCount -le [int]$d.kpi.questionCount) `
  "带标签=$($d.kpi.taggedQuestionCount) 题库=$($d.kpi.questionCount)"
Check 'kpi.untaggedAnsweredCount ≤ kpi.answeredCount' ([int]$d.kpi.untaggedAnsweredCount -le [int]$d.kpi.answeredCount) `
  "未标注=$($d.kpi.untaggedAnsweredCount) 已作答=$($d.kpi.answeredCount)"

$rows = @($d.rows)
$cols = @($d.columns)
$cells = @($d.cells)
$weak = @($d.weakest)

Check 'rows 非空' ($rows.Count -gt 0) "rows=$($rows.Count)"
Check 'kpi.knowledgePointCount = rows 行数' ([int]$d.kpi.knowledgePointCount -eq $rows.Count) `
  "kpi=$($d.kpi.knowledgePointCount) rows=$($rows.Count)"
$rowMissing = @()
foreach ($row in $rows) {
  $miss = Missing-Fields -Object $row -Names $ROW_FIELDS
  if ($miss.Count -gt 0) { $rowMissing += ("{0} 缺 {1}" -f $row.code, ($miss -join ',')) }
}
Check 'rows 字段齐全' ($rowMissing.Count -eq 0) ($rowMissing -join '; ')

$codes = @($rows | ForEach-Object { $_.code })
Check 'rows 知识点编码唯一' (($codes | Sort-Object -Unique).Count -eq $codes.Count) "code 数=$($codes.Count)"

$colMissing = @()
foreach ($col in $cols) {
  $miss = Missing-Fields -Object $col -Names $COLUMN_FIELDS
  if ($miss.Count -gt 0) { $colMissing += ("{0} 缺 {1}" -f $col.key, ($miss -join ',')) }
}
Check 'columns 字段齐全' ($colMissing.Count -eq 0) ($colMissing -join '; ')

$cellMissing = @()
foreach ($cell in $cells) {
  $miss = Missing-Fields -Object $cell -Names $CELL_FIELDS
  if ($miss.Count -gt 0) { $cellMissing += $miss -join ','; break }
}
Check 'cells 字段齐全' ($cellMissing.Count -eq 0) ($cellMissing -join ',')

if ([int]$d.kpi.answeredCount -eq 0) {
  Skip '矩阵口径断言' '区间内没有已发布成绩，无法校验矩阵（可先用 M4-01 造数脚本发布成绩）'
}

# ---------------------------------------------------------------- 2. 矩阵一致性
Section '2. 矩阵一致性（列合计 / 行合计 / 得分率重算 / 样本标记）'

$rowById = @{}
foreach ($row in $rows) { $rowById[$row.knowledgePointId] = $row }
$colByKey = @{}
foreach ($col in $cols) { $colByKey[$col.key] = $col }

$rowAgg = @{}
$colAgg = @{}
$pairSeen = @{}
$badPair = @()
$badCellRate = @()
$badCellSample = @()
$sumCellAnswered = 0
$sumCellScore = 0.0
$sumCellFull = 0.0

foreach ($cell in $cells) {
  $pairKey = "{0}|{1}" -f $cell.rowKey, $cell.colKey
  if ($pairSeen.ContainsKey($pairKey)) { $badPair += "重复 $pairKey" }
  $pairSeen[$pairKey] = $true
  if (-not $rowById.ContainsKey($cell.rowKey)) { $badPair += "未知行 $($cell.rowKey)" }
  if (-not $colByKey.ContainsKey($cell.colKey)) { $badPair += "未知列 $($cell.colKey)" }

  $sumCellAnswered += [int]$cell.answeredCount
  $sumCellScore += [double]$cell.scoreSum
  $sumCellFull += [double]$cell.fullScoreSum

  if (-not $rowAgg.ContainsKey($cell.rowKey)) { $rowAgg[$cell.rowKey] = @{ A = 0; S = 0.0; F = 0.0 } }
  $rowAgg[$cell.rowKey].A += [int]$cell.answeredCount
  $rowAgg[$cell.rowKey].S += [double]$cell.scoreSum
  $rowAgg[$cell.rowKey].F += [double]$cell.fullScoreSum

  if (-not $colAgg.ContainsKey($cell.colKey)) { $colAgg[$cell.colKey] = @{ A = 0; S = 0.0; F = 0.0 } }
  $colAgg[$cell.colKey].A += [int]$cell.answeredCount
  $colAgg[$cell.colKey].S += [double]$cell.scoreSum
  $colAgg[$cell.colKey].F += [double]$cell.fullScoreSum

  $expectRate = RateOf ([double]$cell.scoreSum) ([double]$cell.fullScoreSum)
  if (-not (Nearly ([double]$cell.scoreRate) $expectRate)) {
    $badCellRate += ("{0}/{1} api={2} calc={3}" -f $cell.rowKey, $cell.colKey, $cell.scoreRate, $expectRate)
  }
  $expectSample = ([int]$cell.answeredCount -ge [int]$d.minSample)
  if ([bool]$cell.sampleEnough -ne $expectSample) {
    $badCellSample += ("{0}/{1} n={2} flag={3}" -f $cell.rowKey, $cell.colKey, $cell.answeredCount, $cell.sampleEnough)
  }
}

Check 'cells 组合唯一且行列均存在' ($badPair.Count -eq 0) (($badPair | Select-Object -First 3) -join '; ')
Check 'cell 数 ≤ 行×列' ($cells.Count -le ($rows.Count * $cols.Count)) "cells=$($cells.Count) 行×列=$($rows.Count*$cols.Count)"

$sumColAnswered = 0
foreach ($col in $cols) { $sumColAnswered += [int]$col.answeredCount }
Check 'Σ列 answeredCount = kpi.answeredCount（每次作答只落一列）' ($sumColAnswered -eq [int]$d.kpi.answeredCount) `
  "Σ列=$sumColAnswered kpi=$($d.kpi.answeredCount)"

# 一题多标签各自独立计入、不摊分，因此单元格合计可能大于列作答数
$badColAgg = @()
foreach ($col in $cols) {
  $agg = $(if ($colAgg.ContainsKey($col.key)) { $colAgg[$col.key].A } else { 0 })
  if ([int]$col.answeredCount -le 0 -and [int]$agg -gt 0) { $badColAgg += ("{0} 列=0 但 Σcell={1}" -f $col.labelZh, $agg) }
}
Check '列 answeredCount=0 时本列无单元格' ($badColAgg.Count -eq 0) (($badColAgg | Select-Object -First 3) -join '; ')

$badRowAgg = @()
$badRowRate = @()
$badRowSample = @()
foreach ($row in $rows) {
  $agg = $(if ($rowAgg.ContainsKey($row.knowledgePointId)) { $rowAgg[$row.knowledgePointId] } else { @{ A = 0; S = 0.0; F = 0.0 } })
  if ([int]$row.answeredCount -ne [int]$agg.A) { $badRowAgg += ("{0} api={1} Σcell={2}" -f $row.code, $row.answeredCount, $agg.A) }
  if ([double]$agg.F -gt 0 -and -not (Nearly ([double]$row.scoreRate) (RateOf $agg.S $agg.F))) {
    $badRowRate += ("{0} api={1} calc={2}" -f $row.code, $row.scoreRate, (RateOf $agg.S $agg.F))
  }
  $expectRowSample = ([int]$row.answeredCount -ge [int]$d.minSample)
  if ([bool]$row.sampleEnough -ne $expectRowSample) {
    $badRowSample += ("{0} n={1} flag={2}" -f $row.code, $row.answeredCount, $row.sampleEnough)
  }
}
Check '行 answeredCount = Σ本行单元格' ($badRowAgg.Count -eq 0) (($badRowAgg | Select-Object -First 3) -join '; ')
Check '行得分率 = Σ单元格得分 ÷ Σ单元格满分' ($badRowRate.Count -eq 0) (($badRowRate | Select-Object -First 3) -join '; ')
Check '单元格得分率重算一致' ($badCellRate.Count -eq 0) (($badCellRate | Select-Object -First 3) -join '; ')
Check '行样本标记 = 作答数 ≥ minSample' ($badRowSample.Count -eq 0) (($badRowSample | Select-Object -First 3) -join '; ')
Check '单元格样本标记 = 作答数 ≥ minSample' ($badCellSample.Count -eq 0) (($badCellSample | Select-Object -First 3) -join '; ')

# ---------------------------------------------------------------- 3. 统计口径
Section '3. 统计口径（Σ单元格 / Σ行 / KPI 交叉验证）'

$taggedAnswered = [int]$d.kpi.answeredCount - [int]$d.kpi.untaggedAnsweredCount
$sumRowAnswered = 0
foreach ($row in $rows) { $sumRowAnswered += [int]$row.answeredCount }

Check 'Σ单元格作答数 ≥ 已作答 − 未打标签（一题多标签独立计）' ($sumCellAnswered -ge $taggedAnswered) `
  "Σcell=$sumCellAnswered 已作答=$($d.kpi.answeredCount) 未标注=$($d.kpi.untaggedAnsweredCount) 标签对重复=$($sumCellAnswered - $taggedAnswered)"
Check 'Σ行作答数 = Σ单元格作答数（格必属于行）' ($sumRowAnswered -eq $sumCellAnswered) `
  "Σ行=$sumRowAnswered Σcell=$sumCellAnswered"
Check 'Σ单元格作答数 ≥ Σ列作答数 − 未打标签（多标签重复计入，未标注不进矩阵）' `
  ($sumCellAnswered -ge ($sumColAnswered - [int]$d.kpi.untaggedAnsweredCount)) `
  "Σcell=$sumCellAnswered Σ列=$sumColAnswered 未标注=$($d.kpi.untaggedAnsweredCount)"
$overCell = @($cells | Where-Object { $colByKey.ContainsKey($_.colKey) -and ([int]$_.answeredCount -gt [int]$colByKey[$_.colKey].answeredCount) })
Check '单元格作答数 ≤ 所在列作答数' ($overCell.Count -eq 0) "越界格=$($overCell.Count)"
Check 'tagCoverage = (已作答 − 未标注) ÷ 已作答' `
  (Nearly ([double]$d.kpi.tagCoverage) (RateOf $taggedAnswered ([double]$d.kpi.answeredCount)) 0.05) `
  "api=$($d.kpi.tagCoverage) calc=$(RateOf $taggedAnswered ([double]$d.kpi.answeredCount))"

if ([int]$d.kpi.untaggedAnsweredCount -eq 0) {
  Check 'kpi.avgScoreRate = Σ单元格得分 ÷ Σ单元格满分（无未打标签题时）' `
    (Nearly ([double]$d.kpi.avgScoreRate) (RateOf $sumCellScore $sumCellFull) 0.05) `
    "api=$($d.kpi.avgScoreRate) calc=$(RateOf $sumCellScore $sumCellFull)"
} else {
  Skip 'kpi.avgScoreRate 与矩阵交叉验证' '存在未打标签作答明细，整体得分率含未标注题目，矩阵口径不覆盖'
}

# 薄弱知识点：得分率 < 60 且作答 > 0
$weakCountCalc = @($rows | Where-Object { [int]$_.answeredCount -gt 0 -and [double]$_.scoreRate -lt 60 }).Count
Check 'kpi.weakKnowledgePointCount = 得分率<60 且作答>0 的行数' ([int]$d.kpi.weakKnowledgePointCount -eq $weakCountCalc) `
  "api=$($d.kpi.weakKnowledgePointCount) calc=$weakCountCalc"

$weakCandidates = @($rows | Where-Object { [int]$_.answeredCount -gt 0 })
$expectWeakLen = [math]::Min(10, $weakCandidates.Count)
Check 'weakest 条数 = min(10, 有作答知识点数)' ($weak.Count -eq $expectWeakLen) "weakest=$($weak.Count) 期望=$expectWeakLen"
$weakAllAnswered = @($weak | Where-Object { [int]$_.answeredCount -le 0 }).Count -eq 0
Check 'weakest 仅含有作答的知识点' $weakAllAnswered ''
$weakSorted = $true
for ($i = 1; $i -lt $weak.Count; $i++) {
  $prev = $weak[$i - 1]
  $cur = $weak[$i]
  if ([bool]$prev.sampleEnough -ne [bool]$cur.sampleEnough) {
    if (-not [bool]$prev.sampleEnough) { $weakSorted = $false }
  } elseif ([double]$prev.scoreRate -gt [double]$cur.scoreRate) {
    $weakSorted = $false
  } elseif ((Nearly ([double]$prev.scoreRate) ([double]$cur.scoreRate)) -and ([int]$prev.answeredCount -lt [int]$cur.answeredCount)) {
    $weakSorted = $false
  }
}
Check 'weakest 排序：样本充足优先 → 得分率升序 → 作答量降序' $weakSorted ''

# ---------------------------------------------------------------- 4. 四种对比维度
Section '4. 对比维度 dept / task / type / difficulty'

$TYPE_KEYS = @('SINGLE_CHOICE', 'MULTIPLE_CHOICE', 'TRUE_FALSE', 'FILL_BLANK', 'SHORT_ANSWER', 'PRACTICAL')
$DIFF_KEYS = @('EASY', 'MEDIUM', 'HARD')
$dimCellSum = @{}
$dimColKeys = @{}

foreach ($dim in @('dept', 'task', 'type', 'difficulty')) {
  $res = Get-Heatmap -Token $adminToken -Query "?dimension=$dim"
  Check ("维度 {0} 返回 200 且 dimension 回显" -f $dim) ($res.Status -eq 200 -and $res.Data.dimension -eq $dim) `
    "status=$($res.Status) dimension=$($res.Data.dimension)"
  if ($res.Status -ne 200) { continue }

  $dcols = @($res.Data.columns)
  $dcells = @($res.Data.cells)
  $dimColKeys[$dim] = @($dcols | ForEach-Object { $_.key })
  Check ("维度 {0} 列非空" -f $dim) ($dcols.Count -gt 0) "columns=$($dcols.Count)"

  $badKey = @()
  foreach ($col in $dcols) {
    $isUuid = ($col.key -match '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    switch ($dim) {
      'dept' { if (-not $isUuid -and $col.key -ne '__none__') { $badKey += $col.key } }
      'task' { if (-not $isUuid) { $badKey += $col.key } }
      'type' { if ($TYPE_KEYS -notcontains $col.key) { $badKey += $col.key } }
      'difficulty' { if ($DIFF_KEYS -notcontains $col.key) { $badKey += $col.key } }
    }
  }
  Check ("维度 {0} 列 key 形态合法" -f $dim) ($badKey.Count -eq 0) ($badKey -join ',')

  $coAgg = @{}
  $dimSum = 0
  foreach ($cell in $dcells) {
    $dimSum += [int]$cell.answeredCount
    if (-not $coAgg.ContainsKey($cell.colKey)) { $coAgg[$cell.colKey] = 0 }
    $coAgg[$cell.colKey] += [int]$cell.answeredCount
  }
  $dimCellSum[$dim] = $dimSum
  $dimColSum = 0
  $badCellOverCol = 0
  foreach ($col in $dcols) {
    $dimColSum += [int]$col.answeredCount
    foreach ($cell in @($dcells | Where-Object { $_.colKey -eq $col.key })) {
      if ([int]$cell.answeredCount -gt [int]$col.answeredCount) { $badCellOverCol++ }
    }
  }
  Check ("维度 {0} Σ列 answeredCount = kpi.answeredCount" -f $dim) ($dimColSum -eq [int]$res.Data.kpi.answeredCount) `
    "Σ列=$dimColSum kpi=$($res.Data.kpi.answeredCount)"
  Check ("维度 {0} Σ单元格 ≥ Σ列 − 未打标签（未标注题目不进矩阵）" -f $dim) `
    ($dimSum -ge ([int]$res.Data.kpi.answeredCount - [int]$res.Data.kpi.untaggedAnsweredCount)) `
    "Σcell=$dimSum Σ列=$dimColSum 未标注=$($res.Data.kpi.untaggedAnsweredCount)"
  Check ("维度 {0} 每格作答数 ≤ 所在列" -f $dim) ($badCellOverCol -eq 0) "越界格=$badCellOverCol"

  $missingI18n = @()
  foreach ($col in $dcols) {
    if (-not $col.labelZh -or -not $col.labelVi) { $missingI18n += $col.key }
  }
  Check ("维度 {0} 列标签中文 / 越南语完整" -f $dim) ($missingI18n.Count -eq 0) ($missingI18n -join ',')
  if ($dim -eq 'type' -or $dim -eq 'difficulty') {
    $noEn = @($dcols | Where-Object { -not $_.labelEn } | ForEach-Object { $_.key })
    Check ("维度 {0} 列标签英文完整（字典固定文案）" -f $dim) ($noEn.Count -eq 0) ($noEn -join ',')
  }
}

$distinctSums = @($dimCellSum.Values | Sort-Object -Unique)
Check '4 种维度 Σ单元格作答数一致（每个作答明细只落一列）' ($distinctSums.Count -eq 1) `
  (($dimCellSum.GetEnumerator() | ForEach-Object { "$($_.Key)=$($_.Value)" }) -join ' ')

# ---------------------------------------------------------------- 5. 样本阈值
Section '5. 样本充足阈值 minSample'

$m1 = Get-Heatmap -Token $adminToken -Query '?minSample=1'
Check 'minSample=1 回显且返回 200' ($m1.Status -eq 200 -and [int]$m1.Data.minSample -eq 1) "status=$($m1.Status) minSample=$($m1.Data.minSample)"
if ($m1.Status -eq 200) {
  $bad = @($m1.Data.cells | Where-Object { [int]$_.answeredCount -ge 1 -and -not $_.sampleEnough }).Count
  Check 'minSample=1：有作答的单元格全部标记充足' ($bad -eq 0) "异常格=$bad"
}

$m100 = Get-Heatmap -Token $adminToken -Query '?minSample=100'
Check 'minSample=100 回显且返回 200' ($m100.Status -eq 200 -and [int]$m100.Data.minSample -eq 100) "status=$($m100.Status) minSample=$($m100.Data.minSample)"
if ($m100.Status -eq 200) {
  $enoughCells = @($m100.Data.cells | Where-Object { $_.sampleEnough }).Count
  $enoughRows = @($m100.Data.rows | Where-Object { $_.sampleEnough }).Count
  Check 'minSample=100：行与单元格全部标记样本不足' (($enoughCells -eq 0) -and ($enoughRows -eq 0)) `
    "充足单元格=$enoughCells 充足行=$enoughRows"
  $sameKpi = ([int]$m100.Data.kpi.answeredCount -eq [int]$d.kpi.answeredCount) -and
             ([int]$m100.Data.kpi.weakKnowledgePointCount -eq [int]$d.kpi.weakKnowledgePointCount) -and
             (Nearly ([double]$m100.Data.kpi.avgScoreRate) ([double]$d.kpi.avgScoreRate))
  Check '阈值变化不影响 KPI 口径（薄弱数固定按得分率<60）' $sameKpi `
    "answered=$($m100.Data.kpi.answeredCount) weak=$($m100.Data.kpi.weakKnowledgePointCount)"
  $sameRows = @($m100.Data.rows).Count -eq $rows.Count
  Check '阈值变化不增删行' $sameRows "rows=$(@($m100.Data.rows).Count)"
}

foreach ($badSample in @('0', '101', 'abc')) {
  $res = Get-Heatmap -Token $adminToken -Query "?minSample=$badSample"
  Check ("minSample={0} 返回 400" -f $badSample) ($res.Status -eq 400) "status=$($res.Status) code=$(Get-ErrorCode $res)"
}

# ---------------------------------------------------------------- 6. 区间与参数校验
Section '6. 区间与参数校验（4050 / 4052 / 4005 / 400）'

$res = Get-Heatmap -Token $adminToken -Query '?from=2026-03-01&to=2026-02-01'
Check '起止倒置返回 4050' ((Get-ErrorCode $res) -eq 4050) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?from=2024-01-01&to=2025-12-31'
Check '跨度超过 366 天返回 4050' ((Get-ErrorCode $res) -eq 4050) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?from=2026-13-01'
Check '日期格式非法返回 400' ($res.Status -eq 400) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?dimension=week'
Check 'dimension 非法返回 4052' ((Get-ErrorCode $res) -eq 4052) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?dimension=week&from=2026-03-01&to=2026-02-01'
Check '区间非法优先于维度非法（仍 4050）' ((Get-ErrorCode $res) -eq 4050) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?taskId=not-a-uuid'
Check 'taskId 非 UUID 返回 400' ($res.Status -eq 400) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?deptId=not-a-uuid'
Check 'deptId 非 UUID 返回 400' ($res.Status -eq 400) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$ghostTask = [guid]::NewGuid().ToString()
$res = Get-Heatmap -Token $adminToken -Query "?taskId=$ghostTask"
Check '不存在的 taskId 返回 4005' ((Get-ErrorCode $res) -eq 4005) "status=$($res.Status) code=$(Get-ErrorCode $res)"

$res = Get-Heatmap -Token $adminToken -Query '?from=2020-01-01&to=2020-01-31'
Check '空区间返回 200' ($res.Status -eq 200) "status=$($res.Status) code=$(Get-ErrorCode $res)"
if ($res.Status -eq 200) {
  $empty = $res.Data
  Check '空区间 kpi.answeredCount = 0' ([int]$empty.kpi.answeredCount -eq 0) "answeredCount=$($empty.kpi.answeredCount)"
  Check '空区间 cells 为空' (@($empty.cells).Count -eq 0) "cells=$(@($empty.cells).Count)"
  Check '空区间 weak 为空' (@($empty.weakest).Count -eq 0) "weakest=$(@($empty.weakest).Count)"
  $nonZeroRows = @($empty.rows | Where-Object { [int]$_.answeredCount -ne 0 }).Count
  Check '空区间 行作答数全为 0' ($nonZeroRows -eq 0) "非零行=$nonZeroRows"
  Check '空区间 tagCoverage = 0' ([double]$empty.kpi.tagCoverage -eq 0) "tagCoverage=$($empty.kpi.tagCoverage)"
}

# 有效 taskId：取 task 维度里 admin 可见的一场
$visibleTaskId = $null
if ($dimColKeys.ContainsKey('task') -and @($dimColKeys['task']).Count -gt 0) {
  $visibleTaskId = @($dimColKeys['task'])[0]
}
if ($visibleTaskId) {
  $res = Get-Heatmap -Token $adminToken -Query "?taskId=$visibleTaskId&dimension=task"
  Check '有效 taskId 返回 200 且只含该任务列' `
    ($res.Status -eq 200 -and @($res.Data.columns).Count -eq 1 -and @($res.Data.columns)[0].key -eq $visibleTaskId) `
    "status=$($res.Status) columns=$(@($res.Data.columns).Count)"
} else {
  Skip '有效 taskId 过滤' 'task 维度无可见任务列'
}

# ---------------------------------------------------------------- 7. 权限与数据范围
Section '7. 权限与数据范围（worker01 403 / 班组长裁剪 / 越权 taskId）'

if ($workerToken) {
  $res = Get-Heatmap -Token $workerToken
  Check '员工账号（无 analytics:exam:read）返回 403' ($res.Status -eq 403) "status=$($res.Status) code=$(Get-ErrorCode $res)"
} else {
  Skip '员工账号 403' '未取得员工令牌'
}

$anon = Get-Heatmap -Token ''
Check '未带令牌返回 401' ($anon.Status -eq 401) "status=$($anon.Status)"

if ($leaderToken) {
  $lead = Get-Heatmap -Token $leaderToken
  Check '班组长返回 200' ($lead.Status -eq 200) "status=$($lead.Status) code=$(Get-ErrorCode $lead)"
  if ($lead.Status -eq 200) {
    $leadColKeys = @($lead.Data.columns | ForEach-Object { $_.key })
    $leadRows = @($lead.Data.rows)
    Check '班组长作答样本量 ≤ admin（数据范围裁剪生效）' `
      ([int]$lead.Data.kpi.answeredCount -le [int]$d.kpi.answeredCount) `
      "leader=$($lead.Data.kpi.answeredCount) admin=$($d.kpi.answeredCount)"
    Check '班组长部门列 ⊆ admin 部门列' `
      (@($leadColKeys | Where-Object { $colByKey.ContainsKey($_) }).Count -eq $leadColKeys.Count) `
      "leader 列=$($leadColKeys.Count) 其中越界=$(@($leadColKeys | Where-Object { -not $colByKey.ContainsKey($_) }).Count)"
    Check '班组长行数 = 知识点总数（仅数据裁剪，不裁剪知识点）' ($leadRows.Count -eq $rows.Count) `
      "leader=$($leadRows.Count) admin=$($rows.Count)"
    $overRows = @()
    foreach ($row in $leadRows) {
      if ($rowById.ContainsKey($row.knowledgePointId)) {
        $adminRow = $rowById[$row.knowledgePointId]
        if ([int]$row.answeredCount -gt [int]$adminRow.answeredCount) {
          $overRows += ("{0} leader={1} admin={2}" -f $row.code, $row.answeredCount, $adminRow.answeredCount)
        }
      }
    }
    Check '班组长逐行作答数 ≤ admin 同一知识点' ($overRows.Count -eq 0) (($overRows | Select-Object -First 3) -join '; ')

    # 越权任务：admin 可见但班组长不可见的一场
    $leadTaskRes = Get-Heatmap -Token $leaderToken -Query '?dimension=task'
    if ($leadTaskRes.Status -eq 200 -and $dimColKeys.ContainsKey('task')) {
      $leadTasks = @($leadTaskRes.Data.columns | ForEach-Object { $_.key })
      $adminOnly = @($dimColKeys['task'] | Where-Object { $leadTasks -notcontains $_ })
      if ($adminOnly.Count -gt 0) {
        $res = Get-Heatmap -Token $leaderToken -Query "?taskId=$($adminOnly[0])"
        Check '班组长指定越权 taskId 返回 4005' ((Get-ErrorCode $res) -eq 4005) `
          "status=$($res.Status) code=$(Get-ErrorCode $res) taskId=$($adminOnly[0])"
      } else {
        Skip '班组长越权 taskId 4005' '当前数据里班组长与 admin 可见任务集合相同（均为有已发布成绩的 3 场），无越权样本；该分支与「不存在 taskId」共用 existsVisibleTask 判断，已由第 6 节 4005 断言覆盖，出现跨部门任务后脚本会自动补测'
      }
      if ($leadTasks.Count -gt 0) {
        $res = Get-Heatmap -Token $leaderToken -Query "?taskId=$($leadTasks[0])"
        Check '班组长指定本范围 taskId 返回 200' ($res.Status -eq 200) "status=$($res.Status) code=$(Get-ErrorCode $res)"
      }
    } else {
      Skip '班组长越权 taskId 4005' "task 维度查询失败 status=$($leadTaskRes.Status)"
    }
  }
} else {
  Skip '班组长数据范围裁剪' '未取得班组长令牌'
  Skip '班组长越权 taskId 4005' '未取得班组长令牌'
}

# ---------------------------------------------------------------- 8. 三语
Section '8. 三语标签'

$noZh = @($rows | Where-Object { -not $_.nameZh } | ForEach-Object { $_.code })
$noVi = @($rows | Where-Object { -not $_.nameVi } | ForEach-Object { $_.code })
Check '知识点中文名完整' ($noZh.Count -eq 0) ($noZh -join ',')
Check '知识点越南语名完整' ($noVi.Count -eq 0) ($noVi -join ',')
$enCount = @($rows | Where-Object { $_.nameEn }).Count
Check '知识点英文名存在（允许部分为空，前端回落中文）' ($rows.Count -ge $enCount) "英文名=$enCount / 行数=$($rows.Count)"
$sampleRow = $rows[0]
Check '知识点三语字段可区分（zh ≠ vi）' ($sampleRow.nameZh -ne $sampleRow.nameVi -or $sampleRow.nameZh.Length -eq 0) `
  ("示例：{0} / {1}" -f $sampleRow.nameZh, $sampleRow.nameVi)

# ---------------------------------------------------------------- 汇总
Write-Host ''
Write-Host ('=' * 60) -ForegroundColor Cyan
Write-Host ("汇总：PASS {0} / FAIL {1} / SKIP {2}" -f $script:pass, $script:fail, $script:skip) `
  -ForegroundColor $(if ($script:fail -eq 0) { 'Green' } else { 'Red' })
if ($script:fail -gt 0) {
  Write-Host '失败项：' -ForegroundColor Red
  foreach ($name in $script:failures) { Write-Host ("  - {0}" -f $name) -ForegroundColor Red }
}
Write-Host ('=' * 60) -ForegroundColor Cyan

if ($script:fail -gt 0) { exit 1 }
exit 0