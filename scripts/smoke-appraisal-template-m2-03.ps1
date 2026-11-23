# M2-03 考核模板冒烟
# 覆盖：模板 CRUD、权重合计校验、评分区间连续性/重叠/覆盖校验、编号唯一、
#       启用前结构校验、启用中禁删、权限 403、乐观锁 409、软删后不可见、审计留痕、统计同口径
# 前置：apps/api 已在 3200 启动；已应用迁移 20261123025214_appraisal_template_m2_03；
#       已重跑 prisma db seed（写入考核模板演示数据 AP-2026-*）
# 说明：脚本自建 SMOKE-AP-* 模板，结尾删除（软删），不动演示数据
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$base = 'http://localhost:3200/api/v1'
$script:pass = 0
$script:fail = 0
# 编号在软删后不可复用（repo.codeExists 含已删记录），每次运行用唯一后缀
$stamp = Get-Date -Format 'HHmmss'
function Code([string]$suffix) { return "SMOKE-AP-$suffix-$stamp" }

function Add-Result([string]$name, [bool]$ok, [string]$info) {
  if ($ok) { $script:pass++; Write-Host ("  [PASS] {0} {1}" -f $name, $info) -ForegroundColor Green }
  else { $script:fail++; Write-Host ("  [FAIL] {0} {1}" -f $name, $info) -ForegroundColor Red }
}

function Get-Token([string]$user, [string]$pass) {
  $body = @{ username = $user; password = $pass } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 10))
    $args.ContentType = 'application/json; charset=utf-8'
  }
  try {
    $res = Invoke-WebRequest @args
    $parsed = $null
    if ($res.Content) { $parsed = $res.Content | ConvertFrom-Json }
    return @{ ok = $true; status = $res.StatusCode; body = $parsed }
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    $parsed = $null
    $raw = ''
    if ($_.ErrorDetails -and $_.ErrorDetails.Message) {
      $raw = $_.ErrorDetails.Message
      try { $parsed = $raw | ConvertFrom-Json } catch { $parsed = $null }
    }
    return @{ ok = $false; status = $status; body = $parsed; raw = $raw }
  }
}

$adminT  = Get-Token 'admin'    ('Admin'   + '@' + '2026')
$hrT     = Get-Token 'hr01'     ('Hr'      + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker'  + '@' + '2026')

# 复用的一套合法结构：权重 60/40 合计 100，区间 0–100 连续
function New-Indicators([double]$w1, [double]$w2) {
  return @(
    @{ nameZh = '工作质量'; nameVi = 'Chất lượng'; nameEn = 'Quality'; weight = $w1; maxScore = $w1; sortOrder = 1 },
    @{ nameZh = '工作效率'; nameVi = 'Hiệu suất'; nameEn = 'Efficiency'; weight = $w2; maxScore = $w2; sortOrder = 2 }
  )
}
function New-Grades([double]$aMin) {
  return @(
    @{ level = 'A'; nameZh = '优秀'; nameVi = 'Xuất sắc'; nameEn = 'Excellent'; minScore = $aMin; maxScore = 100; sortOrder = 1 },
    @{ level = 'B'; nameZh = '合格'; nameVi = 'Đạt'; nameEn = 'Pass'; minScore = 0; maxScore = ($aMin - 0.01); sortOrder = 2 }
  )
}
function New-TemplateBody([string]$code, $indicators, $grades, [double]$maxScore = 100) {
  return @{
    code = $code
    nameZh = "冒烟模板 $code"
    nameVi = "Mẫu smoke $code"
    nameEn = "Smoke template $code"
    descZh = '自动化冒烟用模板'
    maxScore = $maxScore
    remark = 'smoke'
    indicators = $indicators
    grades = $grades
  }
}

Write-Host "`n== 0. 清理上次遗留冒烟模板 =="
$old = Api 'Get' '/appraisal-templates?keyword=SMOKE-AP&pageSize=100' $adminT
$removed = 0
if ($old.ok -and $old.body.data.items) {
  foreach ($row in @($old.body.data.items)) {
    $ver = $row.version
    if ($row.status -eq 'ACTIVE') {
      $arch = Api 'Patch' "/appraisal-templates/$($row.id)/status" $adminT @{ status = 'ARCHIVED'; version = $ver }
      if ($arch.ok) { $ver = $arch.body.data.version }
    }
    $del = Api 'Delete' "/appraisal-templates/$($row.id)?version=$ver" $adminT
    if ($del.ok) { $removed++ }
  }
}
Add-Result '清理遗留冒烟模板' $true "removed=$removed"

Write-Host "`n== 1. 权限（read / manage） =="
$wList = Api 'Get' '/appraisal-templates' $workerT
Add-Result '普通员工列表 403' ($wList.status -eq 403) "status=$($wList.status)"
$wCreate = Api 'Post' '/appraisal-templates' $workerT (New-TemplateBody (Code 'DENY') (New-Indicators 60 40) (New-Grades 90))
Add-Result '普通员工新建 403' ($wCreate.status -eq 403) "status=$($wCreate.status)"
$hrList = Api 'Get' '/appraisal-templates?pageSize=5' $hrT
Add-Result 'HR 可读模板列表' ($hrList.status -eq 200) "status=$($hrList.status)"

Write-Host "`n== 2. 演示数据与统计 =="
$seedList = Api 'Get' '/appraisal-templates?keyword=AP-2026&pageSize=50' $adminT
Add-Result '种子模板存在（≥2）' (@($seedList.body.data.items).Count -ge 2) "count=$(@($seedList.body.data.items).Count)"
$seedActive = @($seedList.body.data.items | Where-Object { $_.status -eq 'ACTIVE' }) | Select-Object -First 1
Add-Result '种子含启用模板' ($null -ne $seedActive) "code=$($seedActive.code)"
$stats0 = Api 'Get' '/appraisal-templates/stats' $adminT
Add-Result '统计 active ≥ 1' ($stats0.body.data.active -ge 1) "active=$($stats0.body.data.active) draft=$($stats0.body.data.draft)"
Add-Result '统计启用模板指标数 ≥ 4' ($stats0.body.data.activeIndicators -ge 4) "activeIndicators=$($stats0.body.data.activeIndicators)"

Write-Host "`n== 3. 新建（合法结构） =="
$codeOk = Code 'OK'
$created = Api 'Post' '/appraisal-templates' $adminT (New-TemplateBody $codeOk (New-Indicators 60 40) (New-Grades 90))
Add-Result '新建模板 201' ($created.status -eq 201) "status=$($created.status)"
$tplId = $created.body.data.id
$tplVersion = $created.body.data.version
Add-Result '默认状态 DRAFT' ($created.body.data.status -eq 'DRAFT') "status=$($created.body.data.status)"
Add-Result '权重合计回写 100' ($created.body.data.totalWeight -eq 100) "totalWeight=$($created.body.data.totalWeight)"
Add-Result '结构校验通过' ($created.body.data.structureValid -eq $true) "issues=$($created.body.data.structureIssues -join ';')"
Add-Result '指标按排序返回 2 条' (@($created.body.data.indicators).Count -eq 2) "count=$(@($created.body.data.indicators).Count)"
Add-Result '评分区间按分值倒序返回' (@($created.body.data.grades)[0].level -eq 'A') "first=$(@($created.body.data.grades)[0].level)"

Write-Host "`n== 4. 权重合计校验（60+30=90 应拒绝） =="
$badWeight = Api 'Post' '/appraisal-templates' $adminT (New-TemplateBody (Code 'WEIGHT') (New-Indicators 60 30) (New-Grades 90))
Add-Result '权重不等于 100 → 400' ($badWeight.status -eq 400) "status=$($badWeight.status) raw=$($badWeight.raw)"
Add-Result '权重错误码 3105' ($badWeight.body.code -eq 3105) "code=$($badWeight.body.code)"

Write-Host "`n== 5. 评分区间校验 =="
# 区间留空：A 90–100，B 0–80（80–90 之间空隙）
$gapBody = New-TemplateBody (Code 'GAP') (New-Indicators 60 40) @(
  @{ level = 'A'; nameZh = '优秀'; nameVi = 'Xuất sắc'; minScore = 90; maxScore = 100; sortOrder = 1 },
  @{ level = 'B'; nameZh = '合格'; nameVi = 'Đạt'; minScore = 0; maxScore = 80; sortOrder = 2 }
)
$gap = Api 'Post' '/appraisal-templates' $adminT $gapBody
Add-Result '评分区间有空隙 → 400' ($gap.status -eq 400) "status=$($gap.status)"
Add-Result '区间错误码 3106' ($gap.body.code -eq 3106) "code=$($gap.body.code)"

# 区间重叠：A 80–100，B 0–90
$overlapBody = New-TemplateBody (Code 'OVERLAP') (New-Indicators 60 40) @(
  @{ level = 'A'; nameZh = '优秀'; nameVi = 'Xuất sắc'; minScore = 80; maxScore = 100; sortOrder = 1 },
  @{ level = 'B'; nameZh = '合格'; nameVi = 'Đạt'; minScore = 0; maxScore = 90; sortOrder = 2 }
)
$overlap = Api 'Post' '/appraisal-templates' $adminT $overlapBody
Add-Result '评分区间重叠 → 400' ($overlap.status -eq 400) "status=$($overlap.status)"

# 未覆盖满分：末段只到 89.99
$shortBody = New-TemplateBody (Code 'SHORT') (New-Indicators 60 40) @(
  @{ level = 'A'; nameZh = '优秀'; nameVi = 'Xuất sắc'; minScore = 60; maxScore = 89.99; sortOrder = 1 },
  @{ level = 'B'; nameZh = '合格'; nameVi = 'Đạt'; minScore = 0; maxScore = 59.99; sortOrder = 2 }
)
$short = Api 'Post' '/appraisal-templates' $adminT $shortBody
Add-Result '评分区间未覆盖满分 → 400' ($short.status -eq 400) "status=$($short.status)"

# 等级编码重复
$dupLevelBody = New-TemplateBody (Code 'DUPLEVEL') (New-Indicators 60 40) @(
  @{ level = 'A'; nameZh = '优秀'; nameVi = 'Xuất sắc'; minScore = 50; maxScore = 100; sortOrder = 1 },
  @{ level = 'A'; nameZh = '合格'; nameVi = 'Đạt'; minScore = 0; maxScore = 49.99; sortOrder = 2 }
)
$dupLevel = Api 'Post' '/appraisal-templates' $adminT $dupLevelBody
Add-Result '等级编码重复 → 400' ($dupLevel.status -eq 400) "status=$($dupLevel.status)"

Write-Host "`n== 6. 编号唯一 =="
$dupCode = Api 'Post' '/appraisal-templates' $adminT (New-TemplateBody $codeOk (New-Indicators 60 40) (New-Grades 90))
Add-Result '编号重复 → 409' ($dupCode.status -eq 409) "status=$($dupCode.status)"
Add-Result '编号冲突错误码 3104' ($dupCode.body.code -eq 3104) "code=$($dupCode.body.code)"

Write-Host "`n== 7. 编辑与乐观锁 =="
$updBody = New-TemplateBody $codeOk (New-Indicators 50 50) (New-Grades 80)
$updBody.nameZh = '冒烟模板（已改名）'
$updBody.version = $tplVersion
$upd = Api 'Patch' "/appraisal-templates/$tplId" $adminT $updBody
Add-Result '编辑成功 200' ($upd.status -eq 200) "status=$($upd.status)"
Add-Result '改名生效' ($upd.body.data.nameZh -eq '冒烟模板（已改名）') "nameZh=$($upd.body.data.nameZh)"
Add-Result '权重同步为 50/50' ($upd.body.data.totalWeight -eq 100) "totalWeight=$($upd.body.data.totalWeight)"
Add-Result 'version 自增' ($upd.body.data.version -gt $tplVersion) "version=$($upd.body.data.version)"
Add-Result '编辑后结构仍合法' ($upd.body.data.structureValid -eq $true) "issues=$($upd.body.data.structureIssues -join ';')"
$tplVersion = $upd.body.data.version

$stale = Api 'Patch' "/appraisal-templates/$tplId" $adminT $updBody
Add-Result '旧版本编辑 → 409' ($stale.status -eq 409) "status=$($stale.status)"
Add-Result '冲突错误码 9003' ($stale.body.code -eq 9003) "code=$($stale.body.code)"

Write-Host "`n== 8. 满分口径与状态流转（启用中禁删） =="
# 区间只覆盖 0–100，若模板满分设 120 则覆盖不足 → 拒绝
$maxMismatchBody = New-TemplateBody (Code 'MAX') (New-Indicators 60 40) (New-Grades 60) 120
$maxMismatch = Api 'Post' '/appraisal-templates' $adminT $maxMismatchBody
Add-Result '区间未覆盖模板满分 → 400' ($maxMismatch.status -eq 400) "status=$($maxMismatch.status)"
Add-Result '该场景错误码 3106' ($maxMismatch.body.code -eq 3106) "code=$($maxMismatch.body.code)"

$activate = Api 'Patch' "/appraisal-templates/$tplId/status" $adminT @{ status = 'ACTIVE'; version = $tplVersion }
Add-Result '启用模板 200' ($activate.status -eq 200) "status=$($activate.status)"
Add-Result '状态变 ACTIVE' ($activate.body.data.status -eq 'ACTIVE') "status=$($activate.body.data.status)"
$tplVersion = $activate.body.data.version
$stats1 = Api 'Get' '/appraisal-templates/stats' $adminT
Add-Result '启用后 activeIndicators 增加 2' ($stats1.body.data.activeIndicators -eq ($stats0.body.data.activeIndicators + 2)) "activeIndicators=$($stats1.body.data.activeIndicators)"

$delActive = Api 'Delete' "/appraisal-templates/${tplId}?version=$tplVersion" $adminT
Add-Result '启用中禁删 → 400' ($delActive.status -eq 400) "status=$($delActive.status)"

$archive = Api 'Patch' "/appraisal-templates/$tplId/status" $adminT @{ status = 'ARCHIVED'; version = $tplVersion }
Add-Result '归档模板 200' ($archive.status -eq 200) "status=$($archive.status)"
Add-Result '状态变 ARCHIVED' ($archive.body.data.status -eq 'ARCHIVED') "status=$($archive.body.data.status)"
$tplVersion = $archive.body.data.version
$backDraft = Api 'Patch' "/appraisal-templates/$tplId/status" $adminT @{ status = 'DRAFT'; version = $tplVersion }
Add-Result '归档后可退回草稿' ($backDraft.status -eq 200 -and $backDraft.body.data.status -eq 'DRAFT') "status=$($backDraft.body.data.status)"
$tplVersion = $backDraft.body.data.version

Write-Host "`n== 9. 软删与不可见 =="
$del = Api 'Delete' "/appraisal-templates/${tplId}?version=$tplVersion" $adminT
Add-Result '草稿删除 200' ($del.status -eq 200) "status=$($del.status) version=$tplVersion raw=$($del.raw)"
$afterDel = Api 'Get' "/appraisal-templates/$tplId" $adminT
Add-Result '删除后详情 404' ($afterDel.status -eq 404) "status=$($afterDel.status)"
Add-Result '删除后错误码 3103' ($afterDel.body.code -eq 3103) "code=$($afterDel.body.code)"
$listAfter = Api 'Get' "/appraisal-templates?keyword=$codeOk" $adminT
Add-Result '删除后不在列表' (@($listAfter.body.data.items).Count -eq 0) "count=$(@($listAfter.body.data.items).Count)"
$stats2 = Api 'Get' '/appraisal-templates/stats' $adminT
Add-Result '删除后统计回落' ($stats2.body.data.activeIndicators -eq $stats0.body.data.activeIndicators) "activeIndicators=$($stats2.body.data.activeIndicators)"

Write-Host "`n== 10. 参数校验 =="
$badCode = New-TemplateBody 'bad code!' (New-Indicators 60 40) (New-Grades 90)
$badCodeRes = Api 'Post' '/appraisal-templates' $adminT $badCode
Add-Result '非法编号 → 400' ($badCodeRes.status -eq 400) "status=$($badCodeRes.status)"
$noIndicator = New-TemplateBody (Code 'NOIND') @() (New-Grades 90)
$noIndRes = Api 'Post' '/appraisal-templates' $adminT $noIndicator
Add-Result '无指标 → 400' ($noIndRes.status -eq 400) "status=$($noIndRes.status)"

Write-Host "`n== 11. 审计留痕 =="
$audit = Api 'Get' '/audit-logs?module=appraisal-template&pageSize=50' $adminT
$actions = @($audit.body.data.items | ForEach-Object { $_.action })
Add-Result '审计含 create' ($actions -contains 'create') "actions=$($actions -join ',')"
Add-Result '审计含 update' ($actions -contains 'update') ""
Add-Result '审计含 status' ($actions -contains 'status') ""
Add-Result '审计含 delete' ($actions -contains 'delete') ""

Write-Host ("`n===== 结果：PASS {0} / FAIL {1} =====" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }