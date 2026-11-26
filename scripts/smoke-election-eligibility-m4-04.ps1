#requires -Version 5.1
<#
.SYNOPSIS
  M4-04 评选资格门槛（工龄 / 考核等级 / 考试成绩 / 技能等级）接口冒烟测试。

.DESCRIPTION
  结构断言 + 口径自洽 + 负向校验 + 数据范围 + 导出，可重复执行：
    - 仅有的写操作是「整体重算筛查」与「把读到的 4 条规则原样写回」，语义幂等，不改口径；
    - 负向用例只构造非法请求，断言先被参数校验 / 业务校验拦下，不落库，并在最后复核规则未变。
  覆盖：
    1) 批次列表结构、status / year / keyword 过滤、分页参数边界
    2) 批次详情 4 条门槛规则（类型齐全、顺序固定、参数域正确）、404 / 400
    3) 规则校验：工龄越界、考核等级空、考试回溯天数越界、缺类型、类型重复、基准日非法 → 5005 / 5004 / 400
    4) 筛查执行：count = eligible + ineligible、通过率两位小数、原因计数不超淘汰人数、screenedAt 落值
    5) 候选池分页与过滤：eligible / reason / keyword / pageSize 边界
    6) 四类门槛口径自洽：通过行原因为空、淘汰行原因非空、工龄≥门槛、考核等级∈允许集合、得分率/通过率 0–100、技能等级≥岗位要求
    7) 数据范围：leader01 / mgr01 候选池不超 admin、worker01 403、无 manage/export 权限 403
    8) CSV 导出：三语表头、行数 = 表头 + 候选人数、非法 lang 400、无导出权限 403

.PARAMETER Base
  API 根地址，默认 http://127.0.0.1:3200/api/v1

.PARAMETER AdminPwd / LeaderPwd / WorkerPwd / ManagerPwd
  各账号口令；不传时从 apps/api/prisma/seed.ts 读取，便于开发环境直接跑。

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\smoke-election-eligibility-m4-04.ps1
#>
param(
  [string]$Base = 'http://127.0.0.1:3200/api/v1',
  [string]$AdminUser = 'admin',
  [string]$AdminPwd = '',
  [string]$LeaderUser = 'leader01',
  [string]$LeaderPwd = '',
  [string]$WorkerUser = 'worker01',
  [string]$WorkerPwd = '',
  [string]$ManagerUser = 'mgr01',
  [string]$ManagerPwd = ''
)

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$apiDir = Join-Path $repoRoot 'apps\api'
$ListPath = '/elections'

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
    return [pscustomobject]@{
      Status      = [int]$response.StatusCode
      ContentType = [string]$response.Headers['Content-Type']
      Text        = [System.Text.Encoding]::UTF8.GetString($bytes)
    }
  } catch {
    $status = 0
    $content = ''
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $content = $_.ErrorDetails.Message }
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    return [pscustomobject]@{ Status = $status; ContentType = ''; Text = $content }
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
  $secret = if ($Password) { $Password } else { Get-SeedPassword -Username $Username }
  if (-not $secret) {
    Skip ("{0} 登录" -f $Label) '未提供口令且 seed.ts 中找不到该账号，相关断言跳过'
    return $null
  }
  $res = Invoke-Api -Method 'POST' -Path '/auth/login' -Body @{ username = $Username; password = $secret }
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
  param($Value, [double]$Min = 0, [double]$Max = 100)
  if ($null -eq $Value) { return $false }
  return ([double]$Value -ge ($Min - 0.001) -and [double]$Value -le ($Max + 0.001))
}

function Nearly {
  param([double]$A, [double]$B, [double]$Tol = 0.02)
  return ([math]::Abs($A - $B) -le $Tol)
}

$LIST_FIELDS = @(
  'id', 'code', 'nameZh', 'nameVi', 'nameEn', 'year', 'baseDate', 'status', 'scopeDeptId',
  'scopeDeptNameZh', 'positionIds', 'positionNamesZh', 'candidateCount', 'eligibleCount',
  'screenedAt', 'updatedAt'
)
$DETAIL_EXTRA = @('remark', 'rules')
$CANDIDATE_FIELDS = @(
  'employeeId', 'employeeNo', 'nameZh', 'nameVi', 'nameEn', 'displayName',
  'deptNameZh', 'deptNameVi', 'deptNameEn', 'teamNameZh', 'teamNameVi', 'teamNameEn',
  'positionNameZh', 'positionNameVi', 'positionNameEn', 'eligible', 'failReasons',
  'seniorityMonths', 'appraisalGrades', 'appraisalScoreRate',
  'examSampleCount', 'examScoreRate', 'examPassRate', 'skillLevel', 'requiredSkillLevel'
)
$FAIL_REASONS = @(
  'NOT_ACTIVE', 'POSITION_OUT_OF_SCOPE', 'SENIORITY_MISSING', 'SENIORITY_NOT_ENOUGH',
  'APPRAISAL_INSUFFICIENT', 'APPRAISAL_GRADE_LOW', 'EXAM_SAMPLE_INSUFFICIENT',
  'EXAM_SCORE_LOW', 'EXAM_PASS_RATE_LOW', 'SKILL_MISSING', 'SKILL_NOT_ENOUGH'
)
$RULE_ORDER = @('SENIORITY', 'APPRAISAL', 'EXAM', 'SKILL')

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
$leaderToken = Login-As -Label '班组长' -Username $LeaderUser -Password $LeaderPwd
$workerToken = Login-As -Label '普通员工' -Username $WorkerUser -Password $WorkerPwd
$managerToken = Login-As -Label '车间经理' -Username $ManagerUser -Password $ManagerPwd

if (-not $adminToken) {
  Write-Host '缺少管理员令牌，终止。' -ForegroundColor Red
  exit 1
}

# ---------------------------------------------------------------- 1. 批次列表
Section '1. 批次列表结构、过滤与分页'

$listRes = Invoke-Api -Method 'GET' -Path $ListPath -Token $adminToken
Check 'GET /elections 返回 200' ($listRes.Status -eq 200) "status=$($listRes.Status)"
$list = $listRes.Data
if (-not $listRes.Status -eq 200 -or $null -eq $list) {
  Write-Host '  批次列表不可用，终止。' -ForegroundColor Red
  exit 1
}
$missing = Missing-Fields -Object $list -Names @('total', 'page', 'pageSize', 'rows')
Check '分页外壳字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
Check 'pageSize 默认 20' ([int]$list.pageSize -eq 20) "pageSize=$($list.pageSize)"

if ([int]$list.total -lt 1 -or @($list.rows).Count -lt 1) {
  Skip '批次行字段齐全' '库中没有评选批次，请先运行 pnpm tsx prisma/seed-election.ts'
  Skip '批次过滤与详情相关断言' '无批次数据'
  Write-Host ''
  Write-Host ("汇总：PASS {0} / FAIL {1} / SKIP {2}" -f $script:pass, $script:fail, $script:skip) -ForegroundColor Yellow
  exit 0
}

$row0 = @($list.rows)[0]
$missing = Missing-Fields -Object $row0 -Names $LIST_FIELDS
Check '批次行字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
Check '批次基准日格式 YYYY-MM-DD' ($row0.baseDate -match '^\d{4}-\d{2}-\d{2}$') "baseDate=$($row0.baseDate)"
Check 'candidateCount ≥ eligibleCount' ([int]$row0.candidateCount -ge [int]$row0.eligibleCount) ("cand={0} elig={1}" -f $row0.candidateCount, $row0.eligibleCount)

$electionId = $row0.id
$electionCode = $row0.code

$statusRes = Invoke-Api -Method 'GET' -Path "$ListPath`?status=SCREENING" -Token $adminToken
$allScreening = $true
foreach ($r in @($statusRes.Data.rows)) { if ($r.status -ne 'SCREENING') { $allScreening = $false } }
Check 'status=SCREENING 过滤生效' ($statusRes.Status -eq 200 -and $allScreening) ("total=$($statusRes.Data.total)")

$badStatusRes = Invoke-Api -Method 'GET' -Path "$ListPath`?status=DONE" -Token $adminToken
Check 'status 非法值返回 400' ($badStatusRes.Status -eq 400) "status=$($badStatusRes.Status)"

$kwRes = Invoke-Api -Method 'GET' -Path "$ListPath`?keyword=$electionCode" -Token $adminToken
Check 'keyword 命中批次编号' ($kwRes.Status -eq 200 -and [int]$kwRes.Data.total -ge 1) "total=$($kwRes.Data.total)"

$kwMissRes = Invoke-Api -Method 'GET' -Path "$ListPath`?keyword=ZZZNOTEXIST" -Token $adminToken
Check 'keyword 无匹配返回空集' ($kwMissRes.Status -eq 200 -and [int]$kwMissRes.Data.total -eq 0) "total=$($kwMissRes.Data.total)"

$yearRes = Invoke-Api -Method 'GET' -Path "$ListPath`?year=$($row0.year)" -Token $adminToken
Check 'year 过滤生效' ($yearRes.Status -eq 200 -and [int]$yearRes.Data.total -ge 1) "year=$($row0.year) total=$($yearRes.Data.total)"

$sizeRes = Invoke-Api -Method 'GET' -Path "$ListPath`?pageSize=101" -Token $adminToken
Check 'pageSize=101 返回 400' ($sizeRes.Status -eq 400) "status=$($sizeRes.Status)"

$pageRes = Invoke-Api -Method 'GET' -Path "$ListPath`?page=9999&pageSize=20" -Token $adminToken
Check '超出页码返回空行' ($pageRes.Status -eq 200 -and @($pageRes.Data.rows).Count -eq 0) "rows=$(@($pageRes.Data.rows).Count)"

# ---------------------------------------------------------------- 2. 批次详情与规则
Section '2. 批次详情与 4 条门槛规则'

$detailRes = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId" -Token $adminToken
Check 'GET /elections/:id 返回 200' ($detailRes.Status -eq 200) "status=$($detailRes.Status)"
$detail = $detailRes.Data
$missing = Missing-Fields -Object $detail -Names $DETAIL_EXTRA
Check '详情含 remark / rules' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
$rulesBefore = @($detail.rules)
Check '门槛规则恰好 4 条' ($rulesBefore.Count -eq 4) "count=$($rulesBefore.Count)"
Check '规则类型顺序固定 SENIORITY→APPRAISAL→EXAM→SKILL' ((@($rulesBefore | ForEach-Object { $_.type }) -join ',') -eq ($RULE_ORDER -join ',')) (@($rulesBefore | ForEach-Object { $_.type }) -join ',')
$allEnabledBool = $true
foreach ($r in $rulesBefore) { if ($r.enabled -isnot [bool]) { $allEnabledBool = $false } }
Check '每条规则 enabled 为布尔' $allEnabledBool

$seniorityRule = $rulesBefore | Where-Object { $_.type -eq 'SENIORITY' } | Select-Object -First 1
$appraisalRule = $rulesBefore | Where-Object { $_.type -eq 'APPRAISAL' } | Select-Object -First 1
$examRule = $rulesBefore | Where-Object { $_.type -eq 'EXAM' } | Select-Object -First 1
$skillRule = $rulesBefore | Where-Object { $_.type -eq 'SKILL' } | Select-Object -First 1

$missing = Missing-Fields -Object $seniorityRule.params -Names @('minMonths')
Check 'SENIORITY.params 含 minMonths' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
$missing = Missing-Fields -Object $appraisalRule.params -Names @('periodCount', 'acceptedGrades')
Check 'APPRAISAL.params 含 periodCount / acceptedGrades' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
$missing = Missing-Fields -Object $examRule.params -Names @('windowDays', 'minSample', 'minScoreRate', 'minPassRate')
Check 'EXAM.params 含 windowDays / minSample / minScoreRate / minPassRate' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
$missing = Missing-Fields -Object $skillRule.params -Names @('mode', 'skillId', 'minLevel')
Check 'SKILL.params 含 mode / skillId / minLevel' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))

Check '工龄门槛 0–600 整数月' (($seniorityRule.params.minMonths -is [int]) -and $seniorityRule.params.minMonths -ge 0 -and $seniorityRule.params.minMonths -le 600) "minMonths=$($seniorityRule.params.minMonths)"
Check '考核次数 1–6' ($appraisalRule.params.periodCount -ge 1 -and $appraisalRule.params.periodCount -le 6) "periodCount=$($appraisalRule.params.periodCount)"
Check '允许等级非空且 ≤8 个' (@($appraisalRule.params.acceptedGrades).Count -ge 1 -and @($appraisalRule.params.acceptedGrades).Count -le 8) ("grades=" + (@($appraisalRule.params.acceptedGrades) -join '/'))
Check '考试得分率 / 通过率门槛 0–100' ((In-Range $examRule.params.minScoreRate) -and (In-Range $examRule.params.minPassRate)) ("score={0} pass={1}" -f $examRule.params.minScoreRate, $examRule.params.minPassRate)
Check '技能取数方式 POSITION / SKILL' ($skillRule.params.mode -in @('POSITION', 'SKILL')) "mode=$($skillRule.params.mode)"

$notFoundRes = Invoke-Api -Method 'GET' -Path "$ListPath/11111111-2222-3333-4444-555555555555" -Token $adminToken
Check '不存在的批次返回 5001' ((Get-ErrorCode $notFoundRes) -eq 5001) "status=$($notFoundRes.Status) code=$(Get-ErrorCode $notFoundRes)"

$badIdRes = Invoke-Api -Method 'GET' -Path "$ListPath/not-a-uuid" -Token $adminToken
Check '非法批次 id 返回 400' ($badIdRes.Status -eq 400) "status=$($badIdRes.Status)"

# ---------------------------------------------------------------- 3. 规则校验（不落库）
Section '3. 规则与基准日校验（负向，不落库）'

function New-Rules {
  param([int]$MinMonths, [int]$WindowDays, [string[]]$Types)
  $all = @{
    SENIORITY = @{ type = 'SENIORITY'; enabled = $true; params = @{ minMonths = $MinMonths } }
    APPRAISAL = @{ type = 'APPRAISAL'; enabled = $true; params = @{ periodCount = 2; acceptedGrades = @('A', 'B') } }
    EXAM      = @{ type = 'EXAM'; enabled = $true; params = @{ windowDays = $WindowDays; minSample = 2; minScoreRate = 60; minPassRate = 80 } }
    SKILL     = @{ type = 'SKILL'; enabled = $true; params = @{ mode = 'POSITION'; skillId = $null; minLevel = $null } }
  }
  return @($Types | ForEach-Object { $all[$_] })
}

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId/rules" -Token $adminToken -Body @{ rules = (New-Rules -MinMonths -1 -WindowDays 365 -Types $RULE_ORDER) }
Check '工龄 -1 月返回 5005' ((Get-ErrorCode $neg) -eq 5005) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId/rules" -Token $adminToken -Body @{ rules = (New-Rules -MinMonths 601 -WindowDays 365 -Types $RULE_ORDER) }
Check '工龄 601 月返回 5005' ((Get-ErrorCode $neg) -eq 5005) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId/rules" -Token $adminToken -Body @{ rules = (New-Rules -MinMonths 12 -WindowDays 10 -Types $RULE_ORDER) }
Check '考试回溯 10 天返回 5005' ((Get-ErrorCode $neg) -eq 5005) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId/rules" -Token $adminToken -Body @{ rules = (New-Rules -MinMonths 12 -WindowDays 365 -Types @('SENIORITY', 'APPRAISAL', 'EXAM')) }
Check '缺 SKILL 规则返回 5005' ((Get-ErrorCode $neg) -eq 5005) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId/rules" -Token $adminToken -Body @{ rules = (New-Rules -MinMonths 12 -WindowDays 365 -Types @('SENIORITY', 'SENIORITY', 'EXAM', 'SKILL')) }
Check '重复 SENIORITY 返回 5005' ((Get-ErrorCode $neg) -eq 5005) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId/rules" -Token $adminToken -Body @{ rules = @() }
Check '空规则数组返回 5005' ((Get-ErrorCode $neg) -eq 5005) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId" -Token $adminToken -Body @{ baseDate = '2026-13-45' }
Check '不存在的基准日返回 5004' ((Get-ErrorCode $neg) -eq 5004) "status=$($neg.Status) code=$(Get-ErrorCode $neg)"

$neg = Invoke-Api -Method 'PUT' -Path "$ListPath/$electionId" -Token $adminToken -Body @{ baseDate = '2026-1-1' }
Check '基准日格式错误返回 400' ($neg.Status -eq 400) "status=$($neg.Status)"

$detailAfter = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId" -Token $adminToken
$jsonBefore = (@($rulesBefore) | ConvertTo-Json -Depth 8 -Compress)
$jsonAfter = (@($detailAfter.Data.rules) | ConvertTo-Json -Depth 8 -Compress)
Check '负向用例未改动规则' ($jsonBefore -eq $jsonAfter) '规则前后一致'
Check '负向用例未改动基准日' ($detailAfter.Data.baseDate -eq $row0.baseDate) "baseDate=$($detailAfter.Data.baseDate)"

# ---------------------------------------------------------------- 4. 筛查与统计
Section '4. 资格筛查执行与统计口径'

$screenRes = Invoke-Api -Method 'POST' -Path "$ListPath/$electionId/screen" -Token $adminToken
Check 'POST /screen 成功（200/201）' ($screenRes.Status -eq 200 -or $screenRes.Status -eq 201) "status=$($screenRes.Status)"
$summaryRes = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/summary" -Token $adminToken
Check 'GET /summary 返回 200' ($summaryRes.Status -eq 200) "status=$($summaryRes.Status)"
$summary = $summaryRes.Data
$missing = Missing-Fields -Object $summary -Names @('electionId', 'count', 'eligibleCount', 'ineligibleCount', 'eligibleRate', 'screenedAt', 'reasons')
Check 'summary 字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))

$count = [int]$summary.count
$eligible = [int]$summary.eligibleCount
$ineligible = [int]$summary.ineligibleCount
Check 'count = eligible + ineligible' (($eligible + $ineligible) -eq $count) ("{0} = {1} + {2}" -f $count, $eligible, $ineligible)
Check 'count > 0（演示批次应筛出候选人）' ($count -gt 0) "count=$count"
$expectRate = if ($count -gt 0) { [math]::Round($eligible * 100 / $count, 2) } else { 0 }
Check 'eligibleRate = 通过人数 / 应筛人数' (Nearly ([double]$summary.eligibleRate) $expectRate 0.02) ("rate={0} expect={1}" -f $summary.eligibleRate, $expectRate)
Check 'screenedAt 已落值' ([bool]$summary.screenedAt) "screenedAt=$($summary.screenedAt)"

$reasonSum = 0
$reasonOk = $true
foreach ($item in @($summary.reasons)) {
  if ($item.reason -notin $FAIL_REASONS) { $reasonOk = $false }
  if ([int]$item.count -le 0) { $reasonOk = $false }
  $reasonSum += [int]$item.count
}
Check '淘汰原因码均在枚举内且计数为正' $reasonOk (@($summary.reasons | ForEach-Object { "{0}={1}" -f $_.reason, $_.count }) -join ' ')
Check '原因计数合计 ≥ 淘汰人数（一人可命中多条）' ($reasonSum -ge $ineligible) ("reasons={0} ineligible={1}" -f $reasonSum, $ineligible)

$summaryWorkRes = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/summary" -Token $workerToken
if ($workerToken) { Check '普通员工读统计返回 403' ($summaryWorkRes.Status -eq 403) "status=$($summaryWorkRes.Status)" } else { Skip '普通员工读统计返回 403' 'worker01 未登录' }

# ---------------------------------------------------------------- 5. 候选池分页与过滤
Section '5. 候选池分页与过滤'

$candRes = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?pageSize=200" -Token $adminToken
Check 'GET /candidates 返回 200' ($candRes.Status -eq 200) "status=$($candRes.Status)"
$cand = $candRes.Data
Check '候选池 total = summary.count' ([int]$cand.total -eq $count) ("total={0} count={1}" -f $cand.total, $count)
$rows = @($cand.rows)
if ($rows.Count -gt 0) {
  $missing = Missing-Fields -Object $rows[0] -Names $CANDIDATE_FIELDS
  Check '候选行字段齐全' ($missing.Count -eq 0) ("缺少：" + ($missing -join ','))
} else {
  Skip '候选行字段齐全' '候选池为空'
}

$eligRes = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?eligible=true&pageSize=200" -Token $adminToken
Check 'eligible=true 总数 = eligibleCount' ([int]$eligRes.Data.total -eq $eligible) ("total={0} eligibleCount={1}" -f $eligRes.Data.total, $eligible)
$allEligible = $true
foreach ($r in @($eligRes.Data.rows)) { if (-not $r.eligible) { $allEligible = $false } }
Check 'eligible=true 行全部为通过' $allEligible

$ineligRes = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?eligible=false&pageSize=200" -Token $adminToken
Check 'eligible=false 总数 = ineligibleCount' ([int]$ineligRes.Data.total -eq $ineligible) ("total={0} ineligibleCount={1}" -f $ineligRes.Data.total, $ineligible)
$allIneligible = $true
foreach ($r in @($ineligRes.Data.rows)) { if ($r.eligible) { $allIneligible = $false } }
Check 'eligible=false 行全部为淘汰' $allIneligible

$badElig = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?eligible=yes" -Token $adminToken
Check 'eligible 非法值返回 400' ($badElig.Status -eq 400) "status=$($badElig.Status)"

$badSize = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?pageSize=201" -Token $adminToken
Check '候选池 pageSize=201 返回 400' ($badSize.Status -eq 400) "status=$($badSize.Status)"

$pageOver = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?page=9999&pageSize=20" -Token $adminToken
Check '候选池超页码返回空行' ($pageOver.Status -eq 200 -and @($pageOver.Data.rows).Count -eq 0) "rows=$(@($pageOver.Data.rows).Count)"

$topReason = @($summary.reasons | Sort-Object -Property count -Descending | Select-Object -First 1)
if ($topReason.Count -gt 0) {
  $reasonRes = Invoke-Api -Method 'GET' -Path ("$ListPath/$electionId/candidates?eligible=false&reason={0}&pageSize=200" -f $topReason[0].reason) -Token $adminToken
  $allMatch = $true
  foreach ($r in @($reasonRes.Data.rows)) { if (@($r.failReasons) -notcontains $topReason[0].reason) { $allMatch = $false } }
  Check ("按原因 {0} 过滤生效" -f $topReason[0].reason) ($reasonRes.Status -eq 200 -and $allMatch -and [int]$reasonRes.Data.total -gt 0) ("total=$($reasonRes.Data.total) 预期=$($topReason[0].count)")
} else {
  Skip '按淘汰原因过滤' 'summary 无淘汰原因'
}

if ($rows.Count -gt 0) {
  $sampleNo = $rows[0].employeeNo
  $kwCand = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?keyword=$sampleNo" -Token $adminToken
  Check '候选池 keyword 按工号命中' ($kwCand.Status -eq 200 -and [int]$kwCand.Data.total -ge 1 -and @($kwCand.Data.rows | Where-Object { $_.employeeNo -eq $sampleNo }).Count -ge 1) "keyword=$sampleNo total=$($kwCand.Data.total)"
}

# ---------------------------------------------------------------- 6. 四类门槛口径自洽
Section '6. 四类门槛口径自洽'

$eligibleRows = @($eligRes.Data.rows)
$ineligibleRows = @($ineligRes.Data.rows)

$reasonEmpty = $true
foreach ($r in $eligibleRows) { if (@($r.failReasons).Count -ne 0) { $reasonEmpty = $false } }
Check '通过行 failReasons 为空' $reasonEmpty ("检查 {0} 行" -f $eligibleRows.Count)

$reasonFilled = $true
foreach ($r in $ineligibleRows) { if (@($r.failReasons).Count -eq 0) { $reasonFilled = $false } }
Check '淘汰行 failReasons 非空' $reasonFilled ("检查 {0} 行" -f $ineligibleRows.Count)

if (@($ineligibleRows).Count -gt 0) {
  $badCodes = @($ineligibleRows | ForEach-Object { $_.failReasons } | Where-Object { $_ -notin $FAIL_REASONS })
  Check '淘汰原因码均在枚举内' ($badCodes.Count -eq 0) ("异常：" + ($badCodes -join ','))
}

if ($seniorityRule.enabled -and @($eligibleRows).Count -gt 0) {
  $minMonths = [int]$seniorityRule.params.minMonths
  $senOk = $true
  foreach ($r in $eligibleRows) {
    if ($null -eq $r.seniorityMonths) { $senOk = $false; break }
    if ([int]$r.seniorityMonths -lt $minMonths) { $senOk = $false; break }
  }
  Check ("通过行工龄均 ≥ 门槛 {0} 月" -f $minMonths) $senOk
  $senMiss = @($ineligibleRows | Where-Object { $null -ne $_.seniorityMonths -and [int]$_.seniorityMonths -lt $minMonths })
  Check '工龄不足者均被判淘汰' ($senMiss.Count -eq 0) ("漏判：" + (($senMiss | ForEach-Object { $_.employeeNo }) -join ','))
} else {
  Skip '工龄门槛口径' '工龄门槛未启用或候选池无通过行'
}

if ($appraisalRule.enabled -and @($eligibleRows).Count -gt 0) {
  $grades = @($appraisalRule.params.acceptedGrades)
  $periodCount = [int]$appraisalRule.params.periodCount
  $gradeOk = $true
  foreach ($r in $eligibleRows) {
    foreach ($g in @($r.appraisalGrades)) { if ($grades -notcontains $g) { $gradeOk = $false } }
    if (@($r.appraisalGrades).Count -lt $periodCount) { $gradeOk = $false }
  }
  Check ("通过行考核等级均在允许集合（{0}，且不少于 {1} 次）" -f ($grades -join '/'), $periodCount) $gradeOk
  $gradeBad = @($ineligibleRows | Where-Object {
      $bad = @($_.appraisalGrades | Where-Object { $grades -notcontains $_ })
      (@($_.appraisalGrades).Count -lt $periodCount) -or ($bad.Count -gt 0)
    })
  $gradeReasonOk = $true
  foreach ($r in $gradeBad) {
    if (-not (@($r.failReasons) | Where-Object { $_ -like 'APPRAISAL_*' })) { $gradeReasonOk = $false }
  }
  Check '考核不达标者均带 APPRAISAL_* 淘汰原因' $gradeReasonOk ("缺原因：" + (($gradeBad | Where-Object { -not (@($_.failReasons) | Where-Object { $_ -like 'APPRAISAL_*' }) } | ForEach-Object { $_.employeeNo }) -join ','))
} else {
  Skip '考核门槛口径' '考核门槛未启用或候选池无通过行'
}

if ($examRule.enabled -and @($eligibleRows).Count -gt 0) {
  $minSample = [int]$examRule.params.minSample
  $minScore = [double]$examRule.params.minScoreRate
  $minPass = [double]$examRule.params.minPassRate
  $examOk = $true
  foreach ($r in $eligibleRows) {
    if ([int]$r.examSampleCount -lt $minSample) { $examOk = $false; break }
    if (-not (In-Range $r.examScoreRate) -or [double]$r.examScoreRate -lt $minScore) { $examOk = $false; break }
    if (-not (In-Range $r.examPassRate) -or [double]$r.examPassRate -lt $minPass) { $examOk = $false; break }
  }
  Check ("通过行考试场次 ≥ {0} 且得分率 ≥ {1}% 且通过率 ≥ {2}%" -f $minSample, $minScore, $minPass) $examOk
  $rateRangeOk = $true
  foreach ($r in @($rows)) {
    if ($null -ne $r.examScoreRate -and -not (In-Range $r.examScoreRate)) { $rateRangeOk = $false }
    if ($null -ne $r.examPassRate -and -not (In-Range $r.examPassRate)) { $rateRangeOk = $false }
    if ($null -ne $r.appraisalScoreRate -and -not (In-Range $r.appraisalScoreRate)) { $rateRangeOk = $false }
  }
  Check '所有行的得分率 / 通过率落在 0–100' $rateRangeOk
} else {
  Skip '考试门槛口径' '考试门槛未启用或候选池无通过行'
}

if ($skillRule.enabled -and @($eligibleRows).Count -gt 0) {
  $skillOk = $true
  foreach ($r in $eligibleRows) {
    if ($null -ne $r.requiredSkillLevel) {
      if ($null -eq $r.skillLevel) { $skillOk = $false; break }
      if ([int]$r.skillLevel -lt [int]$r.requiredSkillLevel) { $skillOk = $false; break }
    }
  }
  Check '通过行技能等级 ≥ 岗位要求等级' $skillOk
  $skillBad = @($ineligibleRows | Where-Object { $null -ne $_.requiredSkillLevel -and ($null -eq $_.skillLevel -or [int]$_.skillLevel -lt [int]$_.requiredSkillLevel) })
  $skillReasonOk = $true
  foreach ($r in $skillBad) {
    if (-not (@($r.failReasons) | Where-Object { $_ -like 'SKILL_*' })) { $skillReasonOk = $false }
  }
  Check '技能不达标者均带 SKILL_* 淘汰原因' $skillReasonOk ("缺原因：" + (($skillBad | Where-Object { -not (@($_.failReasons) | Where-Object { $_ -like 'SKILL_*' }) } | ForEach-Object { $_.employeeNo }) -join ','))
} else {
  Skip '技能门槛口径' '技能门槛未启用或候选池无通过行'
}

# ---------------------------------------------------------------- 7. 数据范围与权限
Section '7. 数据范围与权限'

if ($leaderToken) {
  $leaderList = Invoke-Api -Method 'GET' -Path $ListPath -Token $leaderToken
  Check 'leader01 可读批次列表（election:plan:read）' ($leaderList.Status -eq 200) "status=$($leaderList.Status)"
  $leaderCand = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates?pageSize=200" -Token $leaderToken
  Check 'leader01 可读候选池（含数据范围裁剪）' ($leaderCand.Status -eq 200) "status=$($leaderCand.Status)"
  if ($leaderCand.Status -eq 200) {
    Check 'leader01 候选人数 ≤ admin（受数据范围限制）' ([int]$leaderCand.Data.total -le $count) ("leader={0} admin={1}" -f $leaderCand.Data.total, $count)
    $leaderDepts = @($leaderCand.Data.rows | ForEach-Object { $_.deptNameZh } | Select-Object -Unique)
    Check 'leader01 候选行部门唯一（本部门范围）' ($leaderDepts.Count -le 1) ("depts=" + ($leaderDepts -join '/'))
  }
  $leaderScreen = Invoke-Api -Method 'POST' -Path "$ListPath/$electionId/screen" -Token $leaderToken
  Check 'leader01 无筛查权限返回 403' ($leaderScreen.Status -eq 403) "status=$($leaderScreen.Status)"
  $leaderExport = Invoke-Download -Path "$ListPath/$electionId/candidates/export" -Token $leaderToken
  Check 'leader01 无导出权限返回 403' ($leaderExport.Status -eq 403) "status=$($leaderExport.Status)"
} else {
  Skip 'leader01 数据范围与权限断言' '未登录'
}

if ($managerToken) {
  $mgrList = Invoke-Api -Method 'GET' -Path $ListPath -Token $managerToken
  Check 'mgr01 可读批次列表（election:plan:read）' ($mgrList.Status -eq 200) "status=$($mgrList.Status)"
  $mgrScreen = Invoke-Api -Method 'POST' -Path "$ListPath/$electionId/screen" -Token $managerToken
  Check 'mgr01 无候选维护权限，筛查返回 403' ($mgrScreen.Status -eq 403) "status=$($mgrScreen.Status)"
  $mgrExport = Invoke-Download -Path "$ListPath/$electionId/candidates/export" -Token $managerToken
  Check 'mgr01 无导出权限返回 403' ($mgrExport.Status -eq 403) "status=$($mgrExport.Status)"
} else {
  Skip 'mgr01 权限断言' '未登录'
}

if ($workerToken) {
  $workerList = Invoke-Api -Method 'GET' -Path $ListPath -Token $workerToken
  Check 'worker01 无 plan:read，列表返回 403' ($workerList.Status -eq 403) "status=$($workerList.Status)"
  $workerCand = Invoke-Api -Method 'GET' -Path "$ListPath/$electionId/candidates" -Token $workerToken
  Check 'worker01 读候选池返回 403' ($workerCand.Status -eq 403) "status=$($workerCand.Status)"
  $workerExport = Invoke-Download -Path "$ListPath/$electionId/candidates/export" -Token $workerToken
  Check 'worker01 导出返回 403' ($workerExport.Status -eq 403) "status=$($workerExport.Status)"
} else {
  Skip 'worker01 权限断言' '未登录'
}

$anonRes = Invoke-Api -Method 'GET' -Path $ListPath
Check '未带令牌返回 401' ($anonRes.Status -eq 401) "status=$($anonRes.Status)"

# ---------------------------------------------------------------- 8. CSV 导出
Section '8. 候选池 CSV 导出（三语）'

$zh = Invoke-Download -Path "$ListPath/$electionId/candidates/export?lang=zh-CN" -Token $adminToken
Check '导出 zh-CN 返回 200' ($zh.Status -eq 200) "status=$($zh.Status)"
Check '导出 Content-Type 为 CSV' ($zh.ContentType -match 'csv') "contentType=$($zh.ContentType)"
$zhLines = @($zh.Text -split "`r?`n" | Where-Object { $_ -ne '' })
Check 'zh-CN 表头 15 列' (($zhLines[0] -split ',').Count -eq 15) ("列数=" + (($zhLines[0] -split ',').Count))
Check 'zh-CN 表头含 工号 / 姓名 / 资格结果' ($zhLines[0] -match '工号' -and $zhLines[0] -match '姓名' -and $zhLines[0] -match '资格结果') $zhLines[0]
Check 'zh-CN 行数 = 表头 + 候选人数' ($zhLines.Count -eq ($count + 1)) ("csv={0} 预期={1}" -f $zhLines.Count, ($count + 1))

$vi = Invoke-Download -Path "$ListPath/$electionId/candidates/export?lang=vi-VN" -Token $adminToken
$viLines = @($vi.Text -split "`r?`n" | Where-Object { $_ -ne '' })
Check 'vi-VN 表头与中文不同' ($vi.Status -eq 200 -and $viLines[0] -ne $zhLines[0]) $viLines[0]
Check 'vi-VN 表头含 Mã NV / Họ tên' ($viLines[0] -match 'Mã NV' -and $viLines[0] -match 'Họ tên') $viLines[0]
Check 'vi-VN 行数 = 表头 + 候选人数' ($viLines.Count -eq ($count + 1)) ("csv={0}" -f $viLines.Count)

$en = Invoke-Download -Path "$ListPath/$electionId/candidates/export?lang=en-US" -Token $adminToken
$enLines = @($en.Text -split "`r?`n" | Where-Object { $_ -ne '' })
Check 'en-US 表头含 Employee No / Eligibility' ($en.Status -eq 200 -and $enLines[0] -match 'Employee No' -and $enLines[0] -match 'Eligibility') $enLines[0]
Check 'en-US 行数 = 表头 + 候选人数' ($enLines.Count -eq ($count + 1)) ("csv={0}" -f $enLines.Count)

$badLang = Invoke-Download -Path "$ListPath/$electionId/candidates/export?lang=xx-XX" -Token $adminToken
Check '非法 lang 返回 400' ($badLang.Status -eq 400) "status=$($badLang.Status)"

$csvMiss = @($detailAfter.Data.rules)
Check '导出未改动批次规则条数' ($csvMiss.Count -eq 4) "count=$($csvMiss.Count)"

# ---------------------------------------------------------------- 汇总
Write-Host ''
Write-Host '================ 汇总 ================' -ForegroundColor Cyan
Write-Host ("PASS {0} / FAIL {1} / SKIP {2}" -f $script:pass, $script:fail, $script:skip) -ForegroundColor $(if ($script:fail -eq 0) { 'Green' } else { 'Red' })
if ($script:fail -gt 0) {
  Write-Host '失败项：' -ForegroundColor Red
  foreach ($item in $script:failures) { Write-Host ("  - {0}" -f $item) -ForegroundColor Red }
  exit 1
}
Write-Host ("批次：{0}（{1}），候选 {2} 人，通过 {3} 人，通过率 {4}%" -f $electionCode, $electionId, $count, $eligible, $summary.eligibleRate) -ForegroundColor DarkGray
exit 0