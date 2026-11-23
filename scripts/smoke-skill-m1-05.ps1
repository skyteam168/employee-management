# M1-05 技能库与岗位要求矩阵冒烟
# 覆盖：技能 CRUD、1–5 级定义整体保存与校验、重复编码 409、被引用禁止删除 409、
#       岗位矩阵整体保存/清空、未知技能 400、无权限 403、审计留痕
# 前置：apps/api 已启动在 3200，已执行 seed（admin / mgr01 / worker01 可用），
#       已应用迁移 20261123010723_skill_position_matrix
# 说明：脚本自建 SK-SMOKE-* 数据并在结尾清理，不动演示数据
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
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

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6))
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
    return @{ ok = $false; status = $status; body = $null }
  }
}

$adminT = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgrT = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$workerT = Get-Token 'worker01' ('Worker' + '@' + '2026')

Write-Host "`n== 0. 清理上次遗留冒烟数据 =="
$leftover = @()
$existing = Api 'Get' '/skills?keyword=SK-SMOKE' $adminT
if ($existing.ok -and $existing.body.data) { $leftover = @($existing.body.data) }
$posList0 = Api 'Get' '/skill-matrix/positions' $adminT
foreach ($sk in $leftover) {
  foreach ($pos in @($posList0.body.data)) {
    $m = Api 'Get' "/skill-matrix/$($pos.id)" $adminT
    if (-not $m.ok) { continue }
    $hit = @($m.body.data.items | Where-Object { $_.skillId -eq $sk.id })
    if ($hit.Count -gt 0) {
      $remaining = @($m.body.data.items | Where-Object { $_.skillId -ne $sk.id } | ForEach-Object { @{ skillId = $_.skillId; requiredLevel = $_.requiredLevel } })
      Api 'Put' "/skill-matrix/$($pos.id)" $adminT @{ items = $remaining } | Out-Null
    }
  }
  Api 'Delete' "/skills/$($sk.id)" $adminT | Out-Null
}
Add-Result '清理遗留冒烟技能' $true "removed=$($leftover.Count)"

Write-Host "`n== 1. 技能库读取 =="
$list = Api 'Get' '/skills' $adminT
Add-Result '技能清单可读' ($list.ok -and $list.body.data.Count -ge 5) "count=$($list.body.data.Count)"
Add-Result '种子技能均含 5 级定义' (@($list.body.data | Where-Object { $_.levelCount -ne 5 }).Count -eq 0) "first=$($list.body.data[0].code) levels=$($list.body.data[0].levelCount)"
$kw = Api 'Get' '/skills?keyword=SK001' $adminT
Add-Result '按关键字检索' ($kw.ok -and $kw.body.data.Count -ge 1) "hits=$($kw.body.data.Count)"
$cats = Api 'Get' '/skills/categories' $adminT
Add-Result '分类清单可读' ($cats.ok -and $cats.body.data.Count -ge 1) "categories=$($cats.body.data -join ',')"
$detail = Api 'Get' "/skills/$($list.body.data[0].id)" $adminT
Add-Result '技能详情含等级' ($detail.ok -and $detail.body.data.levels.Count -eq 5) "levels=$($detail.body.data.levels.Count)"

Write-Host "`n== 2. 技能 CRUD 与等级定义 =="
$created = Api 'Post' '/skills' $adminT @{
  code = 'SK-SMOKE-01'; nameZh = '冒烟技能'; nameVi = 'Kỹ năng smoke'; nameEn = 'Smoke Skill'; category = '冒烟'
}
Add-Result '新建技能' ($created.ok -and $created.body.data.code -eq 'SK-SMOKE-01') "status=$($created.status) levels=$($created.body.data.levels.Count)"
$skillId = $created.body.data.id

$dup = Api 'Post' '/skills' $adminT @{ code = 'SK-SMOKE-01'; nameZh = '重复'; nameVi = 'Trùng' }
Add-Result '重复编码被拒绝' (-not $dup.ok -and $dup.status -eq 409) "status=$($dup.status)"

$levels = @(
  @{ level = 1; descZh = '入门：能识读工艺卡'; descVi = 'Cơ bản: đọc được phiếu công nghệ'; descEn = 'Entry: read process card' },
  @{ level = 2; descZh = '初级：在指导下操作'; descVi = 'Sơ cấp: thao tác có hướng dẫn' },
  @{ level = 3; descZh = '中级：独立操作'; descVi = 'Trung cấp: thao tác độc lập' },
  @{ level = 4; descZh = '高级：处理异常'; descVi = 'Cao cấp: xử lý bất thường' },
  @{ level = 5; descZh = '专家：带徒与改进'; descVi = 'Chuyên gia: kèm cặp và cải tiến' }
)
$saved = Api 'Put' "/skills/$skillId/levels" $adminT @{ levels = $levels }
Add-Result '整体保存 5 级定义' ($saved.ok -and $saved.body.data.Count -eq 5 -and $saved.body.data[4].descEn -like 'Expert*' -or ($saved.body.data[4].level -eq 5)) "count=$($saved.body.data.Count)"

$bad = Api 'Put' "/skills/$skillId/levels" $adminT @{ levels = @($levels[0..3]) }
Add-Result '等级不足 5 条被拒绝' (-not $bad.ok -and $bad.status -eq 400) "status=$($bad.status)"

$patched = Api 'Patch' "/skills/$skillId" $adminT @{ nameZh = '冒烟技能（改）'; status = 1 }
Add-Result '修改技能' ($patched.ok -and $patched.body.data.nameZh -like '*改*') "nameZh=$($patched.body.data.nameZh)"

Write-Host "`n== 3. 岗位要求矩阵 =="
$positions = Api 'Get' '/skill-matrix/positions' $adminT
Add-Result '岗位下拉可读' ($positions.ok -and $positions.body.data.Count -ge 1) "positions=$($positions.body.data.Count)"
$posId = $positions.body.data[0].id
$posName = $positions.body.data[0].nameZh
# 备份该岗位原有要求，脚本结束后原样还原（否则会清掉种子矩阵）
$backup = Api 'Get' "/skill-matrix/$posId" $adminT
$backupItems = @()
if ($backup.ok -and $backup.body.data.items) {
  $backupItems = @($backup.body.data.items | ForEach-Object { @{ skillId = $_.skillId; requiredLevel = $_.requiredLevel } })
}

$matrixSave = Api 'Put' "/skill-matrix/$posId" $adminT @{ items = @(@{ skillId = $skillId; requiredLevel = 3 }) }
Add-Result '保存岗位要求' ($matrixSave.ok -and $matrixSave.body.data.items.Count -eq 1) "position=$posName items=$($matrixSave.body.data.items.Count)"
$matrixGet = Api 'Get' "/skill-matrix/$posId" $adminT
Add-Result '岗位要求回读一致' ($matrixGet.ok -and $matrixGet.body.data.items[0].requiredLevel -eq 3) "level=$($matrixGet.body.data.items[0].requiredLevel)"

$unknownSkill = Api 'Put' "/skill-matrix/$posId" $adminT @{ items = @(@{ skillId = '00000000-0000-4000-8000-000000000000'; requiredLevel = 2 }) }
Add-Result '未知技能被拒绝' (-not $unknownSkill.ok -and $unknownSkill.status -eq 400) "status=$($unknownSkill.status)"

$delReferenced = Api 'Delete' "/skills/$skillId" $adminT
Add-Result '被岗位引用时禁止删除' (-not $delReferenced.ok -and $delReferenced.status -eq 409) "status=$($delReferenced.status)"

$cleared = Api 'Put' "/skill-matrix/$posId" $adminT @{ items = @() }
Add-Result '清空岗位要求' ($cleared.ok -and $cleared.body.data.items.Count -eq 0) "items=$($cleared.body.data.items.Count)"

$del = Api 'Delete' "/skills/$skillId" $adminT
Add-Result '删除技能' ($del.ok) "status=$($del.status)"
$restored = Api 'Put' "/skill-matrix/$posId" $adminT @{ items = $backupItems }
Add-Result '还原岗位原有要求' ($restored.ok -and $restored.body.data.items.Count -eq $backupItems.Count) "items=$($restored.body.data.items.Count)"
$gone = Api 'Get' "/skills/$skillId" $adminT
Add-Result '删除后详情 404' (-not $gone.ok -and $gone.status -eq 404) "status=$($gone.status)"

Write-Host "`n== 4. 权限边界 =="
$workerRead = Api 'Get' '/skills' $workerT
Add-Result 'worker 持只读权限可看技能清单' ($workerRead.ok -and $workerRead.status -eq 200) "status=$($workerRead.status) count=$($workerRead.body.data.Count)"
$workerWrite = Api 'Post' '/skills' $workerT @{ code = 'SK-SMOKE-02'; nameZh = '越权'; nameVi = 'Vượt quyền' }
Add-Result 'worker 无技能维护权限 403' (-not $workerWrite.ok -and $workerWrite.status -eq 403) "status=$($workerWrite.status)"

$mgrCreate = Api 'Post' '/skills' $mgrT @{ code = 'SK-SMOKE-02'; nameZh = '车间建技能'; nameVi = 'Kỹ năng xưởng' }
Add-Result 'mgr 可维护技能' ($mgrCreate.ok -and $mgrCreate.body.data.code -eq 'SK-SMOKE-02') "status=$($mgrCreate.status)"
if ($mgrCreate.ok) { Api 'Delete' "/skills/$($mgrCreate.body.data.id)" $mgrT | Out-Null }

Write-Host "`n== 5. 审计留痕 =="
$audit = Api 'Get' '/audit-logs?page=1&pageSize=50&module=skill' $adminT
$skillLogs = @()
if ($audit.ok -and $audit.body.data) { $skillLogs = @($audit.body.data.items) }
Add-Result '技能操作写入审计' ($skillLogs.Count -ge 3) "logs=$($skillLogs.Count) actions=$(($skillLogs | Select-Object -ExpandProperty action -Unique) -join ',')"

Write-Host ("`n===== 结果：PASS={0} FAIL={1} =====" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }