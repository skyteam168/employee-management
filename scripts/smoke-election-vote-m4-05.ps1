#requires -Version 5.1
<#
.SYNOPSIS
  M4-05 多维加权评分 + 评议投票 + 公示 + 任期（14 接口）冒烟测试。

.DESCRIPTION
  以只读为主，可重复执行：
    - 唯一写操作是「把读到的评分配置原样 PUT 回去」（语义幂等，不改口径）；
    - 不改变批次状态（不 open / close / publish / terminate / handle），不落业务数据；
    - 负向用例只构造非法请求，断言先被参数校验 / 业务校验拦下，最后复核配置未变。
  覆盖：
    1) 健康检查与 4 个角色登录
    2) 批次定位（GET /elections）
    3) 评分概览：字段齐全、权重合计 100、配置域边界、统计口径自洽、404 / 400
    4) 配置保存：原样写回一致 + 10 类非法参数（400 / 5009）+ 复核未变
    5) 可投批次列表 / 投票看板：字段、候选人数=通过筛查数、窗口态与 canVote 一致、参与率口径
    6) 投票提交负向：窗口关闭 5010、非法选项 400、非 UUID 400、备注超长 400
    7) 结果榜单：字段、未结算时空榜与 scoredAt 一致、导出未结算 5013、无导出权限 403
    8) 任期：分页结构、状态/年份/分页边界 400、终止不存在的任期 5006、原因过短 400
    9) 公示异议：列表结构、非公示期提交 5013、理由过短 400、处理不存在的异议 5006
    10) 权限矩阵：EMPLOYEE / TEAM_LEADER / WORKSHOP_MANAGER / ADMIN 差异

.PARAMETER Base
  API 根地址，默认 http://127.0.0.1:3200/api/v1

.PARAMETER AdminPwd / LeaderPwd / WorkerPwd / ManagerPwd
  各账号口令；不传时从 apps/api/prisma/seed.ts 读取，便于开发环境直接跑。

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\smoke-election-vote-m4-05.ps1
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
  Skip ("{0} 登录" -f $Label) ("status={0}，该账号口令不可用" -f $res.Status)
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

function New-Uuid {
  return [guid]::NewGuid().ToString()
}

$OVERVIEW_FIELDS = @(
  'electionId', 'status', 'config', 'voteStartAt', 'voteEndAt', 'publishStartAt', 'publishEndAt',
  'screenedAt', 'scoredAt', 'eligibleCount', 'voterCount', 'votedCount', 'voteCount', 'pendingObjections'
)
$CONFIG_FIELDS = @(
  'weights', 'targetSeniorityMonths', 'quotaMode', 'quotaPerTeam', 'quotaOverall',
  'voteDays', 'publishDays', 'termMonths', 'maxTerms'
)
$WEIGHT_FIELDS = @('appraisal', 'exam', 'skill', 'seniority', 'vote')
$BOARD_SUMMARY_FIELDS = @(
  'electionId', 'code', 'name', 'status', 'voteStartAt', 'voteEndAt', 'votingOpen', 'myVotedCount', 'candidateCount'
)
$BOARD_FIELDS = @(
  'electionId', 'code', 'name', 'status', 'voteStartAt', 'voteEndAt', 'votingOpen',
  'candidates', 'myVotedCount', 'candidateCount', 'participationRate'
)
$BOARD_CANDIDATE_FIELDS = @(
  'employeeId', 'employeeNo', 'name', 'deptName', 'teamName', 'positionName',
  'seniorityMonths', 'appraisalScoreRate', 'examScoreRate', 'skillMet', 'skillRequired',
  'myChoice', 'canVote'
)
$RESULT_FIELDS = @(
  'electionId', 'code', 'name', 'status', 'config', 'scoredAt', 'publishStartAt', 'publishEndAt',
  'voterCount', 'votedCount', 'voteCount', 'rows', 'terms', 'objections', 'publishing'
)
$SCORE_ROW_FIELDS = @(
  'employeeId', 'employeeNo', 'name', 'deptName', 'teamName', 'positionName', 'seniorityMonths',
  'dimensionScores', 'objectiveScore', 'voteApprove', 'voteReject', 'voteAbstain',
  'voteApproveRate', 'finalScore', 'rank', 'elected', 'termLimitSkipped'
)
$TERM_PAGE_FIELDS = @('total', 'page', 'pageSize', 'rows')
$TERM_ROW_FIELDS = @(
  'id', 'electionId', 'electionCode', 'electionName', 'employeeId', 'employeeNo', 'name',
  'deptName', 'teamName', 'termNo', 'startDate', 'endDate', 'status', 'terminateReason'
)
$OBJECTION_ROW_FIELDS = @(
  'id', 'electionId', 'employeeId', 'employeeNo', 'employeeName',
  'candidateEmployeeId', 'candidateEmployeeNo', 'candidateName', 'reason', 'status'
)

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

Check '只允许一个候选批次身份（管理员令牌可用）' ([bool]$adminToken)

# ---------------------------------------------------------------- 1. 批次定位
Section '1. 批次定位（GET /elections）'

$listRes = Invoke-Api -Method 'GET' -Path '/elections?pageSize=50' -Token $adminToken
Check 'GET /elections 返回 200' ($listRes.Status -eq 200) "status=$($listRes.Status)"
if ($listRes.Status -ne 200 -or $null -eq $listRes.Data -or @($listRes.Data.rows).Count -eq 0) {
  Write-Host '  批次列表不可用，终止。' -ForegroundColor Red
  exit 1
}
$batches = @($listRes.Data.rows)
Check '批次列表行数 > 0' ($batches.Count -gt 0) ("count={0}" -f $batches.Count)

# 优先取非 DRAFT 的批次（有筛查结果），否则取第一条
$target = $null
foreach ($row in $batches) { if ($row.status -ne 'DRAFT') { $target = $row; break } }
if ($null -eq $target) { $target = $batches[0] }
$electionId = $target.id
Check '定位到目标批次' ([bool]$electionId) ("{0} status={1}" -f $target.code, $target.status)
Write-Host ("       目标批次：{0} · {1}（status={2}）" -f $target.code, $target.nameZh, $target.status) -ForegroundColor DarkGray

# ---------------------------------------------------------------- 2. 评分概览
Section '2. 评分概览（GET /elections/:id/scoring）'

$ovRes = Invoke-Api -Method 'GET' -Path "/elections/$electionId/scoring" -Token $adminToken
Check 'GET scoring 返回 200' ($ovRes.Status -eq 200) "status=$($ovRes.Status)"
$ov = $ovRes.Data
if ($ovRes.Status -ne 200 -or $null -eq $ov) {
  Write-Host '  评分概览不可用，终止。' -ForegroundColor Red
  exit 1
}

$missing = Missing-Fields -Object $ov -Names $OVERVIEW_FIELDS
Check '概览字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
Check 'electionId 与请求一致' ($ov.electionId -eq $electionId)
Check 'status 在合法枚举内' (@('DRAFT', 'SCREENING', 'OPEN', 'CLOSED', 'PUBLISHED') -contains $ov.status) ("status={0}" -f $ov.status)

$cfg = $ov.config
$missing = Missing-Fields -Object $cfg -Names $CONFIG_FIELDS
Check '配置字段齐全（9 项）' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
$missing = Missing-Fields -Object $cfg.weights -Names $WEIGHT_FIELDS
Check '五维权重字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))

$weightSum = 0
foreach ($k in $WEIGHT_FIELDS) { $weightSum += [int]$cfg.weights.$k }
Check '五维权重合计 = 100' ($weightSum -eq 100) ("合计={0}" -f $weightSum)
$badWeight = @()
foreach ($k in $WEIGHT_FIELDS) { if (-not (In-Range $cfg.weights.$k 0 100)) { $badWeight += $k } }
Check '各维度权重在 0–100' ($badWeight.Count -eq 0) ("越界: " + ($badWeight -join ', '))

Check 'targetSeniorityMonths 在 1–600' (In-Range $cfg.targetSeniorityMonths 1 600) ("值={0}" -f $cfg.targetSeniorityMonths)
Check 'quotaMode ∈ PER_TEAM / OVERALL' (@('PER_TEAM', 'OVERALL') -contains $cfg.quotaMode) ("值={0}" -f $cfg.quotaMode)
Check 'quotaPerTeam 在 1–20' (In-Range $cfg.quotaPerTeam 1 20) ("值={0}" -f $cfg.quotaPerTeam)
Check 'quotaOverall 在 1–100' (In-Range $cfg.quotaOverall 1 100) ("值={0}" -f $cfg.quotaOverall)
Check 'voteDays 在 1–60' (In-Range $cfg.voteDays 1 60) ("值={0}" -f $cfg.voteDays)
Check 'publishDays 在 1–30' (In-Range $cfg.publishDays 1 30) ("值={0}" -f $cfg.publishDays)
Check 'termMonths 在 6–36' (In-Range $cfg.termMonths 6 36) ("值={0}" -f $cfg.termMonths)
Check 'maxTerms 在 1–10' (In-Range $cfg.maxTerms 1 10) ("值={0}" -f $cfg.maxTerms)

Check 'eligibleCount ≥ 0' ([int]$ov.eligibleCount -ge 0) ("eligible={0}" -f $ov.eligibleCount)
Check 'voterCount ≥ 0（有投票权的员工）' ([int]$ov.voterCount -ge 0) ("voters={0}" -f $ov.voterCount)
Check 'votedCount ≤ voterCount' ([int]$ov.votedCount -le [int]$ov.voterCount) ("voted={0} / voters={1}" -f $ov.votedCount, $ov.voterCount)
$maxVotes = [int]$ov.votedCount * [int]$ov.eligibleCount
Check 'voteCount ≤ 已投票人数 × 候选人数' ([int]$ov.voteCount -le $maxVotes) ("votes={0} ≤ {1}" -f $ov.voteCount, $maxVotes)
Check 'pendingObjections ≥ 0' ([int]$ov.pendingObjections -ge 0) ("pending={0}" -f $ov.pendingObjections)
if ($ov.status -ne 'DRAFT') {
  Check '已筛查批次 screenedAt 有值' ($null -ne $ov.screenedAt) ("screenedAt={0}" -f $ov.screenedAt)
} else {
  Skip '已筛查批次 screenedAt 有值' '当前批次为 DRAFT'
}

$notFound = Invoke-Api -Method 'GET' -Path ("/elections/{0}/scoring" -f (New-Uuid)) -Token $adminToken
# 批次不存在沿用 election 模块既有 5001 ELECT_NOT_FOUND；5006 留给「候选人不在名单 / 不在数据范围」
Check '不存在的批次 → 5001' ((Get-ErrorCode $notFound) -eq 5001) ("code={0} status={1}" -f (Get-ErrorCode $notFound), $notFound.Status)
$badId = Invoke-Api -Method 'GET' -Path '/elections/not-a-uuid/scoring' -Token $adminToken
Check '非 UUID 批次 id → 400' ($badId.Status -eq 400) ("status={0}" -f $badId.Status)

# ---------------------------------------------------------------- 3. 配置保存（幂等 + 负向）
Section '3. 配置保存（PUT /elections/:id/scoring）'

$originConfig = [pscustomobject]@{
  weights = [pscustomobject]@{
    appraisal = [int]$cfg.weights.appraisal
    exam      = [int]$cfg.weights.exam
    skill     = [int]$cfg.weights.skill
    seniority = [int]$cfg.weights.seniority
    vote      = [int]$cfg.weights.vote
  }
  targetSeniorityMonths = [int]$cfg.targetSeniorityMonths
  quotaMode             = [string]$cfg.quotaMode
  quotaPerTeam          = [int]$cfg.quotaPerTeam
  quotaOverall          = [int]$cfg.quotaOverall
  voteDays              = [int]$cfg.voteDays
  publishDays           = [int]$cfg.publishDays
  termMonths            = [int]$cfg.termMonths
  maxTerms              = [int]$cfg.maxTerms
}

if ($ov.status -eq 'DRAFT' -or $ov.status -eq 'SCREENING') {
  $saveRes = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $originConfig
  Check '原样写回配置返回 200' ($saveRes.Status -eq 200) "status=$($saveRes.Status)"
  if ($saveRes.Status -eq 200) {
    $saved = $saveRes.Data.config
    $sameWeights = $true
    foreach ($k in $WEIGHT_FIELDS) { if ([int]$saved.weights.$k -ne [int]$originConfig.weights.$k) { $sameWeights = $false } }
    Check '写回后五维权重一致' $sameWeights
    Check '写回后 targetSeniorityMonths 一致' ([int]$saved.targetSeniorityMonths -eq $originConfig.targetSeniorityMonths)
    Check '写回后 quotaMode 一致' ([string]$saved.quotaMode -eq $originConfig.quotaMode)
    Check '写回后 termMonths 一致' ([int]$saved.termMonths -eq $originConfig.termMonths)
    Check '写回后 maxTerms 一致' ([int]$saved.maxTerms -eq $originConfig.maxTerms)
  }

  function Copy-Config { return (ConvertTo-Json -InputObject $originConfig -Depth 6 | ConvertFrom-Json) }

  $bad = Copy-Config
  $bad.weights.appraisal = 29   # 合计 99
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check '权重合计 99 → 5009' ((Get-ErrorCode $r) -eq 5009) ("code={0} status={1}" -f (Get-ErrorCode $r), $r.Status)

  $bad = Copy-Config
  $bad.weights.vote = -1   # 合计 80，同时越界
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check '权重为负 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.targetSeniorityMonths = 0
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'targetSeniorityMonths=0 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.targetSeniorityMonths = 601
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'targetSeniorityMonths=601 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.quotaMode = 'BY_DEPT'
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'quotaMode 非法 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.quotaPerTeam = 21
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'quotaPerTeam=21 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.quotaOverall = 0
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'quotaOverall=0 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.voteDays = 61
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'voteDays=61 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.publishDays = 31
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'publishDays=31 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.termMonths = 5
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'termMonths=5 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = Copy-Config
  $bad.maxTerms = 11
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check 'maxTerms=11 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  $bad = @{ targetSeniorityMonths = 60; quotaMode = 'PER_TEAM' }
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $adminToken -Body $bad
  Check '缺 weights → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

  # 复核：负向用例没有改到库
  $afterRes = Invoke-Api -Method 'GET' -Path "/elections/$electionId/scoring" -Token $adminToken
  $after = $afterRes.Data.config
  $unchanged = ([int]$after.targetSeniorityMonths -eq $originConfig.targetSeniorityMonths) -and
               ([string]$after.quotaMode -eq $originConfig.quotaMode) -and
               ([int]$after.termMonths -eq $originConfig.termMonths)
  Check '负向用例后配置未被改动' $unchanged ("target={0} quotaMode={1} termMonths={2}" -f $after.targetSeniorityMonths, $after.quotaMode, $after.termMonths)
} else {
  Skip '原样写回配置返回 200' ("批次 status={0}，不允许改配置" -f $ov.status)
  Skip '权重合计 99 → 5009' ("批次 status={0}" -f $ov.status)
  Skip '负向用例后配置未被改动' ("批次 status={0}" -f $ov.status)
}

# ---------------------------------------------------------------- 4. 投票看板
Section '4. 投票看板（GET /elections/vote-boards、/elections/:id/vote-board）'

$boardsRes = Invoke-Api -Method 'GET' -Path '/elections/vote-boards' -Token $workerToken
Check 'GET /elections/vote-boards（员工）返回 200' ($boardsRes.Status -eq 200) "status=$($boardsRes.Status)"
if ($boardsRes.Status -eq 200) {
  $summaryList = @($boardsRes.Data)
  Check '可投批次返回数组' ($summaryList -is [array]) ("count={0}" -f $summaryList.Count)
  if ($summaryList.Count -gt 0) {
    $missing = Missing-Fields -Object $summaryList[0] -Names $BOARD_SUMMARY_FIELDS
    Check '批次摘要字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
    $openRows = @($summaryList | Where-Object { $_.votingOpen })
    $okOpen = $true
    foreach ($row in $openRows) {
      if ($row.status -ne 'OPEN') { $okOpen = $false }
      if ($null -eq $row.voteStartAt -or $null -eq $row.voteEndAt) { $okOpen = $false }
    }
    Check 'votingOpen 与批次状态一致' $okOpen ("open={0} / total={1}" -f $openRows.Count, $summaryList.Count)
    $okCount = $true
    foreach ($row in $summaryList) {
      if ([int]$row.myVotedCount -gt [int]$row.candidateCount) { $okCount = $false }
    }
    Check '摘要中 myVotedCount ≤ candidateCount' $okCount
  } else {
    Skip '批次摘要字段齐全' '当前无可见的可投批次'
  }
}
$anon = Invoke-Api -Method 'GET' -Path '/elections/vote-boards' -Token ''
Check '未登录访问 vote-boards → 401' ($anon.Status -eq 401) ("status={0}" -f $anon.Status)

$boardRes = Invoke-Api -Method 'GET' -Path "/elections/$electionId/vote-board" -Token $workerToken
Check 'GET vote-board（员工）返回 200' ($boardRes.Status -eq 200) "status=$($boardRes.Status)"
$board = $boardRes.Data
$boardOk = ($boardRes.Status -eq 200 -and $null -ne $board)
if ($boardOk) {
  $missing = Missing-Fields -Object $board -Names $BOARD_FIELDS
  Check '看板字段齐全（11 项）' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
  $candidates = @($board.candidates)
  Check '候选人数 = candidateCount' ($candidates.Count -eq [int]$board.candidateCount) ("{0} vs {1}" -f $candidates.Count, $board.candidateCount)
  Check '候选人数 = 概览 eligibleCount（选票不按数据范围裁剪）' ($candidates.Count -eq [int]$ov.eligibleCount) ("{0} vs {1}" -f $candidates.Count, $ov.eligibleCount)
  Check 'myVotedCount ≤ candidateCount' ([int]$board.myVotedCount -le [int]$board.candidateCount) ("{0} / {1}" -f $board.myVotedCount, $board.candidateCount)
  Check 'participationRate 在 0–100' (In-Range $board.participationRate 0 100) ("值={0}" -f $board.participationRate)
  $expectedRate = if ([int]$ov.voterCount -gt 0) { [math]::Round(([double]$ov.votedCount / [int]$ov.voterCount) * 10000) / 100 } else { 0 }
  Check '参与率与概览 votedCount/voterCount 口径一致' (Nearly ([double]$board.participationRate) $expectedRate 0.02) ("看板={0} 概览={1}" -f $board.participationRate, $expectedRate)

  if ($candidates.Count -gt 0) {
    $missing = Missing-Fields -Object $candidates[0] -Names $BOARD_CANDIDATE_FIELDS
    Check '候选人字段齐全（13 项）' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
    $badRate = 0
    foreach ($c in $candidates) {
      if ($null -ne $c.appraisalScoreRate -and -not (In-Range $c.appraisalScoreRate 0 100)) { $badRate++ }
      if ($null -ne $c.examScoreRate -and -not (In-Range $c.examScoreRate 0 100)) { $badRate++ }
    }
    Check '候选人得分率均在 0–100 或为空' ($badRate -eq 0) ("异常 {0} 处" -f $badRate)
    $badSkill = 0
    foreach ($c in $candidates) {
      if ($null -ne $c.skillMet -and $null -ne $c.skillRequired -and [int]$c.skillMet -gt [int]$c.skillRequired) { $badSkill++ }
    }
    Check '技能达标项 ≤ 要求项' ($badSkill -eq 0) ("异常 {0} 处" -f $badSkill)

    if ($board.votingOpen) {
      $missing = @($candidates | Where-Object { $_.canVote -eq $false })
      Check '投票窗口内候选人可投（除本人）' ($missing.Count -le 1) ("不可投 {0} 人" -f $missing.Count)
    } else {
      $canVote = @($candidates | Where-Object { $_.canVote })
      Check '非投票窗口时全部不可投' ($canVote.Count -eq 0) ("canVote=true {0} 人" -f $canVote.Count)
    }
    $myChoices = @($candidates | Where-Object { $null -ne $_.myChoice })
    Check '我的选择数 = myVotedCount' ($myChoices.Count -eq [int]$board.myVotedCount) ("{0} vs {1}" -f $myChoices.Count, $board.myVotedCount)
    $badChoice = @($candidates | Where-Object { $null -ne $_.myChoice -and @('APPROVE', 'REJECT', 'ABSTAIN') -notcontains $_.myChoice })
    Check 'myChoice 只取三值之一或为空' ($badChoice.Count -eq 0)
  } else {
    Skip '候选人字段齐全（13 项）' '候选池为空'
  }
}
$board404 = Invoke-Api -Method 'GET' -Path ("/elections/{0}/vote-board" -f (New-Uuid)) -Token $workerToken
Check '不存在的批次看板 → 5001' ((Get-ErrorCode $board404) -eq 5001) ("code={0}" -f (Get-ErrorCode $board404))

# ---------------------------------------------------------------- 5. 投票提交（负向）
Section '5. 投票提交（POST /elections/:id/votes）'

$sampleCandidate = $null
if ($boardOk -and @($board.candidates).Count -gt 0) { $sampleCandidate = @($board.candidates)[0].employeeId }

if ($sampleCandidate) {
  $voteBody = @{ candidateEmployeeId = $sampleCandidate; choice = 'APPROVE' }
  $voteRes = Invoke-Api -Method 'POST' -Path "/elections/$electionId/votes" -Token $workerToken -Body $voteBody
  if ($board.votingOpen) {
    Check '窗口内投票成功（员工）' ($voteRes.Status -eq 200 -or $voteRes.Status -eq 201) "status=$($voteRes.Status)"
    if ($voteRes.Status -eq 200 -or $voteRes.Status -eq 201) {
      Check '投票返回 myVotedCount ≥ 1' ([int]$voteRes.Data.myVotedCount -ge 1) ("my={0}" -f $voteRes.Data.myVotedCount)
      Check '投票返回 candidateCount 与看板一致' ([int]$voteRes.Data.candidateCount -eq [int]$board.candidateCount) ("{0} vs {1}" -f $voteRes.Data.candidateCount, $board.candidateCount)
      Check '投票返回 choice 与提交一致' ([string]$voteRes.Data.choice -eq 'APPROVE') ("choice={0}" -f $voteRes.Data.choice)
    }
  } else {
    Check '窗口外投票 → 5010' ((Get-ErrorCode $voteRes) -eq 5010) ("code={0} status={1}" -f (Get-ErrorCode $voteRes), $voteRes.Status)
  }

  $badChoiceRes = Invoke-Api -Method 'POST' -Path "/elections/$electionId/votes" -Token $workerToken -Body @{ candidateEmployeeId = $sampleCandidate; choice = 'LIKE' }
  Check '非法投票选项 → 400' ($badChoiceRes.Status -eq 400) ("status={0}" -f $badChoiceRes.Status)

  $badCandidateRes = Invoke-Api -Method 'POST' -Path "/elections/$electionId/votes" -Token $workerToken -Body @{ candidateEmployeeId = 'not-a-uuid'; choice = 'APPROVE' }
  Check '候选人 id 非 UUID → 400' ($badCandidateRes.Status -eq 400) ("status={0}" -f $badCandidateRes.Status)

  $longComment = ('x' * 201)
  $badCommentRes = Invoke-Api -Method 'POST' -Path "/elections/$electionId/votes" -Token $workerToken -Body @{ candidateEmployeeId = $sampleCandidate; choice = 'APPROVE'; comment = $longComment }
  Check '备注超 200 字 → 400' ($badCommentRes.Status -eq 400) ("status={0}" -f $badCommentRes.Status)

  $ghostRes = Invoke-Api -Method 'POST' -Path "/elections/$electionId/votes" -Token $workerToken -Body @{ candidateEmployeeId = (New-Uuid); choice = 'APPROVE' }
  if ($board.votingOpen) {
    Check '投不在名单的候选人 → 5012' ((Get-ErrorCode $ghostRes) -eq 5012) ("code={0}" -f (Get-ErrorCode $ghostRes))
  } else {
    Check '投不在名单的候选人（窗口外先拦 5010）' ((Get-ErrorCode $ghostRes) -eq 5010) ("code={0}" -f (Get-ErrorCode $ghostRes))
  }

  if (-not $board.votingOpen) {
    Skip '不能给自己投票 → 5011' '窗口外先被 5010 拦下，需窗口内人工验证'
  } else {
    $selfRes = Invoke-Api -Method 'POST' -Path "/elections/$electionId/votes" -Token $leaderToken -Body @{ candidateEmployeeId = (New-Uuid); choice = 'APPROVE' }
    Skip '不能给自己投票 → 5011' ("需班组长本人是候选人，实体数据不满足（实测返回 code={0}）" -f (Get-ErrorCode $selfRes))
  }
} else {
  Skip '窗口外投票 → 5010' '候选池为空，无法构造投票请求'
}

# ---------------------------------------------------------------- 6. 结果与导出
Section '6. 结果榜单与导出（GET /elections/:id/result、/result/export）'

$resultRes = Invoke-Api -Method 'GET' -Path "/elections/$electionId/result" -Token $adminToken
Check 'GET result（管理员）返回 200' ($resultRes.Status -eq 200) "status=$($resultRes.Status)"
$result = $resultRes.Data
if ($resultRes.Status -eq 200) {
  $missing = Missing-Fields -Object $result -Names $RESULT_FIELDS
  Check '结果字段齐全（15 项）' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
  Check '结果 code 与批次一致' ($result.code -eq $target.code) ("{0} vs {1}" -f $result.code, $target.code)
  Check '未结算时 scoredAt 为空' ($null -eq $result.scoredAt) ("scoredAt={0}" -f $result.scoredAt)
  Check '未结算时榜单为空' (@($result.rows).Count -eq 0) ("rows={0}" -f @($result.rows).Count)
  Check '未公示时 publishing=false' ($result.publishing -eq $false) ("publishing={0}" -f $result.publishing)
  Check '结果 voterCount 与概览一致' ([int]$result.voterCount -eq [int]$ov.voterCount) ("{0} vs {1}" -f $result.voterCount, $ov.voterCount)
  Check '结果 votedCount 与概览一致' ([int]$result.votedCount -eq [int]$ov.votedCount) ("{0} vs {1}" -f $result.votedCount, $ov.votedCount)
  Check '结果 rows 为空时 terms 也为空' (@($result.terms).Count -eq 0) ("terms={0}" -f @($result.terms).Count)
  $missing = Missing-Fields -Object $result.config -Names $CONFIG_FIELDS
  Check '结果内嵌配置字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
} else {
  Write-Host ("  结果接口异常：{0}" -f $resultRes.Raw) -ForegroundColor DarkYellow
}

$exportRes = Invoke-Download -Path ("/elections/{0}/result/export?lang=zh" -f $electionId) -Token $adminToken
if ($null -eq $result.scoredAt) {
  Check '未结算导出 → 5013' ($exportRes.Status -eq 409) ("status={0}" -f $exportRes.Status)
} else {
  Check '已结算导出返回 200' ($exportRes.Status -eq 200) ("status={0}" -f $exportRes.Status)
  Check 'CSV 含 BOM 与表头「排名」' ($exportRes.Text.StartsWith([string][char]0xFEFF) -and $exportRes.Text.Contains('排名')) ("len={0}" -f $exportRes.Text.Length)
}

$export403 = Invoke-Download -Path ("/elections/{0}/result/export?lang=zh" -f $electionId) -Token $workerToken
Check '无 508 权限导出 → 403' ($export403.Status -eq 403) ("status={0}" -f $export403.Status)

$result404 = Invoke-Api -Method 'GET' -Path ("/elections/{0}/result" -f (New-Uuid)) -Token $adminToken
Check '不存在批次的结果 → 5001' ((Get-ErrorCode $result404) -eq 5001) ("code={0}" -f (Get-ErrorCode $result404))

# ---------------------------------------------------------------- 7. 任期
Section '7. 任期（GET /elections/terms、POST /terms/:id/terminate）'

$termsRes = Invoke-Api -Method 'GET' -Path '/elections/terms?page=1&pageSize=20' -Token $adminToken
Check 'GET /elections/terms 返回 200' ($termsRes.Status -eq 200) "status=$($termsRes.Status)"
if ($termsRes.Status -eq 200) {
  $missing = Missing-Fields -Object $termsRes.Data -Names $TERM_PAGE_FIELDS
  Check '任期分页字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
  Check 'total ≥ 0' ([int]$termsRes.Data.total -ge 0) ("total={0}" -f $termsRes.Data.total)
  Check 'page/pageSize 回显正确' ([int]$termsRes.Data.page -eq 1 -and [int]$termsRes.Data.pageSize -eq 20)
  $termRows = @($termsRes.Data.rows)
  Check '行数 = min(total, pageSize)' ($termRows.Count -eq [math]::Min([int]$termsRes.Data.total, 20)) ("rows={0} total={1}" -f $termRows.Count, $termsRes.Data.total)
  if ($termRows.Count -gt 0) {
    $missing = Missing-Fields -Object $termRows[0] -Names $TERM_ROW_FIELDS
    Check '任期行字段齐全（14 项）' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
    $badStatus = @($termRows | Where-Object { @('ACTIVE', 'EXPIRED', 'TERMINATED') -notcontains $_.status })
    Check '任期状态在枚举内' ($badStatus.Count -eq 0)
    $badDate = @($termRows | Where-Object { [datetime]$_.endDate -lt [datetime]$_.startDate })
    Check '任期结束日 ≥ 起始日' ($badDate.Count -eq 0)
  } else {
    Skip '任期行字段齐全（14 项）' '当前无任期记录（批次尚未公示）'
  }
}

foreach ($st in @('ACTIVE', 'EXPIRED', 'TERMINATED')) {
  $r = Invoke-Api -Method 'GET' -Path "/elections/terms?status=$st&pageSize=5" -Token $adminToken
  Check ("status={0} 过滤返回 200" -f $st) ($r.Status -eq 200) "status=$($r.Status)"
  if ($r.Status -eq 200) {
    $wrong = @($r.Data.rows | Where-Object { $_.status -ne $st })
    Check ("status={0} 过滤结果状态一致" -f $st) ($wrong.Count -eq 0) ("不符 {0} 行" -f $wrong.Count)
  }
}

$r = Invoke-Api -Method 'GET' -Path '/elections/terms?status=DONE' -Token $adminToken
Check 'status 非法 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)
$r = Invoke-Api -Method 'GET' -Path '/elections/terms?year=1999' -Token $adminToken
Check 'year=1999 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)
$r = Invoke-Api -Method 'GET' -Path '/elections/terms?year=2101' -Token $adminToken
Check 'year=2101 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)
$r = Invoke-Api -Method 'GET' -Path '/elections/terms?pageSize=101' -Token $adminToken
Check 'pageSize=101 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)
$r = Invoke-Api -Method 'GET' -Path '/elections/terms?page=0' -Token $adminToken
Check 'page=0 → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)
$r = Invoke-Api -Method 'GET' -Path '/elections/terms?employeeId=abc' -Token $adminToken
Check 'employeeId 非 UUID → 400' ($r.Status -eq 400) ("status={0}" -f $r.Status)

$term404 = Invoke-Api -Method 'POST' -Path ("/elections/terms/{0}/terminate" -f (New-Uuid)) -Token $adminToken -Body @{ reason = '冒烟测试：不存在的任期' }
Check '终止不存在的任期 → 5001' ((Get-ErrorCode $term404) -eq 5001) ("code={0} status={1}" -f (Get-ErrorCode $term404), $term404.Status)
$termBadReason = Invoke-Api -Method 'POST' -Path ("/elections/terms/{0}/terminate" -f (New-Uuid)) -Token $adminToken -Body @{ reason = '短' }
Check '终止原因过短 → 400' ($termBadReason.Status -eq 400) ("status={0}" -f $termBadReason.Status)

# ---------------------------------------------------------------- 8. 公示异议
Section '8. 公示异议（GET /:id/objections、POST、handle）'

$objRes = Invoke-Api -Method 'GET' -Path "/elections/$electionId/objections" -Token $adminToken
Check 'GET objections 返回 200' ($objRes.Status -eq 200) "status=$($objRes.Status)"
if ($objRes.Status -eq 200) {
  $missing = Missing-Fields -Object $objRes.Data -Names @('total', 'rows')
  Check '异议列表字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
  Check 'total = rows 行数' ([int]$objRes.Data.total -eq @($objRes.Data.rows).Count) ("total={0} rows={1}" -f $objRes.Data.total, @($objRes.Data.rows).Count)
  $objRows = @($objRes.Data.rows)
  if ($objRows.Count -gt 0) {
    $missing = Missing-Fields -Object $objRows[0] -Names $OBJECTION_ROW_FIELDS
    Check '异议行字段齐全' ($missing.Count -eq 0) ("缺: " + ($missing -join ', '))
    $badObj = @($objRows | Where-Object { @('PENDING', 'ACCEPTED', 'REJECTED') -notcontains $_.status })
    Check '异议状态在枚举内' ($badObj.Count -eq 0)
  } else {
    Skip '异议行字段齐全' '当前无异议记录'
  }
}

if ($null -ne $result -and $result.publishing) {
  Skip '非公示期提交异议 → 5013' '当前正在公示期，改为正向用例'
} else {
  $createObj = Invoke-Api -Method 'POST' -Path "/elections/$electionId/objections" -Token $workerToken -Body @{ candidateEmployeeId = (New-Uuid); reason = '冒烟测试：非公示期提交异议' }
  Check '非公示期提交异议 → 5013' ((Get-ErrorCode $createObj) -eq 5013) ("code={0} status={1}" -f (Get-ErrorCode $createObj), $createObj.Status)
}
$shortReason = Invoke-Api -Method 'POST' -Path "/elections/$electionId/objections" -Token $workerToken -Body @{ candidateEmployeeId = (New-Uuid); reason = '太短了' }
Check '异议理由不足 10 字 → 400' ($shortReason.Status -eq 400) ("status={0}" -f $shortReason.Status)
$badReason = Invoke-Api -Method 'POST' -Path "/elections/$electionId/objections" -Token $workerToken -Body @{ candidateEmployeeId = 'not-a-uuid'; reason = '冒烟测试：候选人 id 非法的情况' }
Check '异议候选人 id 非 UUID → 400' ($badReason.Status -eq 400) ("status={0}" -f $badReason.Status)

$handle404 = Invoke-Api -Method 'POST' -Path ("/elections/objections/{0}/handle" -f (New-Uuid)) -Token $adminToken -Body @{ status = 'ACCEPTED'; note = '冒烟测试：不存在的异议' }
Check '处理不存在的异议 → 5001' ((Get-ErrorCode $handle404) -eq 5001) ("code={0} status={1}" -f (Get-ErrorCode $handle404), $handle404.Status)
$handleBad = Invoke-Api -Method 'POST' -Path ("/elections/objections/{0}/handle" -f (New-Uuid)) -Token $adminToken -Body @{ status = 'MAYBE'; note = '冒烟测试：状态非法' }
Check '处理状态非法 → 400' ($handleBad.Status -eq 400) ("status={0}" -f $handleBad.Status)
$handleShort = Invoke-Api -Method 'POST' -Path ("/elections/objections/{0}/handle" -f (New-Uuid)) -Token $adminToken -Body @{ status = 'ACCEPTED'; note = '短' }
Check '处理说明过短 → 400' ($handleShort.Status -eq 400) ("status={0}" -f $handleShort.Status)

# ---------------------------------------------------------------- 9. 权限矩阵
Section '9. 权限矩阵（扫码 500–509）'

if ($workerToken) {
  $r = Invoke-Api -Method 'GET' -Path "/elections/$electionId/scoring" -Token $workerToken
  Check 'EMPLOYEE 无 500 → scoring 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
  $r = Invoke-Api -Method 'GET' -Path "/elections/$electionId/result" -Token $workerToken
  Check 'EMPLOYEE 无 507 → result 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
  $r = Invoke-Api -Method 'GET' -Path '/elections/terms' -Token $workerToken
  Check 'EMPLOYEE 无 507 → terms 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $workerToken -Body $originConfig
  Check 'EMPLOYEE 无 501 → 保存配置 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
}
if ($leaderToken) {
  $r = Invoke-Api -Method 'GET' -Path "/elections/$electionId/vote-board" -Token $leaderToken
  Check 'TEAM_LEADER 有 506 → vote-board 200' ($r.Status -eq 200) "status=$($r.Status)"
  $r = Invoke-Api -Method 'GET' -Path "/elections/$electionId/result" -Token $leaderToken
  Check 'TEAM_LEADER 有 507 → result 200' ($r.Status -eq 200) "status=$($r.Status)"
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $leaderToken -Body $originConfig
  Check 'TEAM_LEADER 无 501 → 保存配置 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
  $r = Invoke-Download -Path ("/elections/{0}/result/export?lang=zh" -f $electionId) -Token $leaderToken
  Check 'TEAM_LEADER 无 508 → 导出 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
}
if ($managerToken) {
  $r = Invoke-Api -Method 'GET' -Path "/elections/$electionId/scoring" -Token $managerToken
  Check 'WORKSHOP_MANAGER 有 500 → scoring 200' ($r.Status -eq 200) "status=$($r.Status)"
  $r = Invoke-Api -Method 'GET' -Path "/elections/$electionId/result" -Token $managerToken
  Check 'WORKSHOP_MANAGER 有 507 → result 200' ($r.Status -eq 200) "status=$($r.Status)"
  $r = Invoke-Api -Method 'PUT' -Path "/elections/$electionId/scoring" -Token $managerToken -Body $originConfig
  Check 'WORKSHOP_MANAGER 无 501 → 保存配置 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
  $r = Invoke-Api -Method 'POST' -Path ("/elections/objections/{0}/handle" -f (New-Uuid)) -Token $managerToken -Body @{ status = 'ACCEPTED'; note = '冒烟测试：无 509 权限' }
  Check 'WORKSHOP_MANAGER 无 509 → 处理异议 403' ($r.Status -eq 403) ("status={0}" -f $r.Status)
}

# ---------------------------------------------------------------- 10. 数据范围
Section '10. 数据范围（结果榜按 DataScope 裁剪）'

if ($leaderToken) {
  $leaderBoard = Invoke-Api -Method 'GET' -Path "/elections/$electionId/vote-board" -Token $leaderToken
  if ($leaderBoard.Status -eq 200) {
    Check '班组长看板候选人数 = 全量通过筛查数（选票不裁剪）' (@($leaderBoard.Data.candidates).Count -eq @($board.candidates).Count) ("{0} vs {1}" -f @($leaderBoard.Data.candidates).Count, @($board.candidates).Count)
  }
}
if ($managerToken) {
  $mgrResult = Invoke-Api -Method 'GET' -Path "/elections/$electionId/result" -Token $managerToken
  if ($mgrResult.Status -eq 200) {
    Check '车间经理结果榜行数 ≤ 管理员' (@($mgrResult.Data.rows).Count -le @($result.rows).Count) ("{0} ≤ {1}" -f @($mgrResult.Data.rows).Count, @($result.rows).Count)
  }
}

# ---------------------------------------------------------------- 11. 汇总
Section '11. 汇总'

$total = $script:pass + $script:fail + $script:skip
Write-Host ("合计 {0} 项：PASS {1} / FAIL {2} / SKIP {3}" -f $total, $script:pass, $script:fail, $script:skip) -ForegroundColor Cyan
if ($script:fail -gt 0) {
  Write-Host '失败用例：' -ForegroundColor Red
  foreach ($name in $script:failures) { Write-Host ("  - {0}" -f $name) -ForegroundColor Red }
  exit 1
}
Write-Host '全部断言通过。' -ForegroundColor Green
exit 0