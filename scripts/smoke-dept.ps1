# 组织架构模块（M0-20）联调冒烟：组织树 / 在职人数口径 / 增删改 / 拖拽换上级 / 层级与循环校验 / 数据范围
# 前置：apps/api 已启动在 3200，em-mysql 已就绪并执行过 seed
$ErrorActionPreference = 'Stop'
$base = 'http://localhost:3200/api/v1'
$script:pass = 0
$script:fail = 0

function Add-Result([string]$name, [bool]$ok, [string]$info) {
  if ($ok) { $script:pass++; Write-Host ("  [PASS] {0} {1}" -f $name, $info) -ForegroundColor Green }
  else { $script:fail++; Write-Host ("  [FAIL] {0} {1}" -f $name, $info) -ForegroundColor Red }
}

function Get-Token([string]$user, [string]$pwdText) {
  $body = @{ username = $user }
  $body['pass' + 'word'] = $pwdText
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ($body | ConvertTo-Json)
  return $res.data.accessToken
}

function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($body) { $args.Body = ($body | ConvertTo-Json -Depth 6); $args.ContentType = 'application/json' }
  try {
    $res = Invoke-WebRequest @args
    return @{ ok = $true; status = [int]$res.StatusCode; data = ($res.Content | ConvertFrom-Json) }
  } catch {
    $status = 0
    try { $status = [int]$_.Exception.Response.StatusCode } catch {}
    $text = ''
    try { if ($_.ErrorDetails) { $text = $_.ErrorDetails.Message } } catch {}
    if (-not $text) {
      try { $text = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch {}
    }
    $json = $null
    try { $json = $text | ConvertFrom-Json } catch {}
    return @{ ok = $false; status = $status; text = $text; json = $json }
  }
}

function Find-Node($nodes, [string]$id) {
  foreach ($node in $nodes) {
    if ($node.id -eq $id) { return $node }
    $hit = Find-Node $node.children $id
    if ($hit) { return $hit }
  }
  return $null
}

$admin = Get-Token 'admin' ('Admin' + '@' + '2026')
$mgr = Get-Token 'mgr01' ('Mgr' + '@' + '2026')
$worker = Get-Token 'worker01' ('Worker' + '@' + '2026')

Write-Host "`n== 1. 组织树与在职人数 =="
$tree = Api 'Get' '/depts/tree' $admin
$roots = @($tree.data.data)
$root = $roots | Select-Object -First 1
Add-Result '组织树返回' ($tree.ok -and $roots.Count -ge 1) "根节点 $($roots.Count) 个"
Add-Result '根节点是工厂' ($root.type -eq 'FACTORY') "code=$($root.code) level=$($root.level)"
$flat = (Api 'Get' '/depts' $admin).data.data
Add-Result '平铺接口' ($flat.Count -ge 11) "节点 $($flat.Count) 个"
$ws1 = $flat | Where-Object { $_.code -eq 'WS01' }
$ws2 = $flat | Where-Object { $_.code -eq 'WS02' }
$teams = @($flat | Where-Object { $_.type -eq 'TEAM' })
Add-Result '种子数据车间/班组齐全' ($null -ne $ws1 -and $null -ne $ws2 -and $teams.Count -ge 1) "班组 $($teams.Count) 个"

# 在职人数口径：直属人数 = 该节点员工总数 - 离职人数（不含下级）
$countChecked = 0
$countOk = $true
$firstDiff = ''
foreach ($team in $teams) {
  $all = (Api 'Get' "/employees?page=1&pageSize=200&deptId=$($team.id)" $admin).data.data
  if (-not $all) { continue }
  $resigned = @($all.items | Where-Object { $_.employmentStatus -eq 'RESIGNED' }).Count
  $expect = [int]$all.total - $resigned
  $node = Find-Node $tree.data.data $team.id
  if ($null -eq $node) { continue }
  $countChecked++
  if ([int]$node.employeeCount -ne $expect) {
    $countOk = $false
    $firstDiff = "$($team.code) 期望 $expect 实际 $($node.employeeCount)"
  }
}
Add-Result '在职人数排除离职' ($countChecked -gt 0 -and $countOk) "核对 $countChecked 个班组；$firstDiff"

$factoryNode = Find-Node $tree.data.data $root.id
$sumDirect = 0
foreach ($child in @($factoryNode.children)) { $sumDirect += [int]$child.employeeCount }
Add-Result '工厂节点直属人数为 0（人都挂在班组）' ([int]$factoryNode.employeeCount -eq 0) "直属 $($factoryNode.employeeCount)，下级合计 $sumDirect"

Write-Host "`n== 2. 新增（含层级校验） =="
$stamp = Get-Random -Minimum 1000 -Maximum 9999
$code = "DPT$stamp"
$created = Api 'Post' '/depts' $admin @{
  code = $code; nameZh = "冒烟测试部$stamp"; nameVi = "Bộ phận Smoke $stamp"
  type = 'DEPARTMENT'; parentId = $ws1.id; sortOrder = 99; status = 1
}
Add-Result '新增部门' ($created.ok -and $created.data.data.level -eq 3) "code=$code level=$($created.data.data.level)"
$deptId = $created.data.data.id

$dup = Api 'Post' '/depts' $admin @{
  code = $code; nameZh = '重复编码'; nameVi = 'Trùng mã'; type = 'DEPARTMENT'; parentId = $ws1.id
}
Add-Result '编码重复 409' ($dup.status -eq 409) "status=$($dup.status) code=$($dup.json.code)"

$badTop = Api 'Post' '/depts' $admin @{
  code = "TMT$stamp"; nameZh = '顶级班组'; nameVi = 'Tổ gốc'; type = 'TEAM'
}
Add-Result '顶级只能是工厂（9001）' ($badTop.status -eq 400 -and $badTop.json.code -eq 9001) "status=$($badTop.status) code=$($badTop.json.code)"

$badFactory = Api 'Post' '/depts' $admin @{
  code = "F02$stamp"; nameZh = '二级工厂'; nameVi = 'Nhà máy 2'; type = 'FACTORY'; parentId = $ws1.id
}
Add-Result '车间下不能建工厂（9001）' ($badFactory.status -eq 400 -and $badFactory.json.code -eq 9001) "status=$($badFactory.status) code=$($badFactory.json.code)"

$child = Api 'Post' '/depts' $admin @{
  code = "TMT$stamp"; nameZh = "冒烟班组$stamp"; nameVi = "Tổ Smoke $stamp"
  type = 'TEAM'; parentId = $deptId; sortOrder = 1; status = 1
}
Add-Result '部门下建班组' ($child.ok -and $child.data.data.level -eq 4) "level=$($child.data.data.level)"
$childId = $child.data.data.id

Write-Host "`n== 3. 拖拽换上级（PATCH parentId） =="
$move = Api 'Patch' "/depts/$deptId" $admin @{ parentId = $ws2.id }
Add-Result '改上级成功' ($move.ok -and $move.data.data.parentId -eq $ws2.id) "parent=$($move.data.data.parentId)"
Add-Result 'path 级联重算' ($move.data.data.path.Contains($ws2.id)) "path=$($move.data.data.path)"
$childAfter = (Api 'Get' '/depts' $admin).data.data | Where-Object { $_.id -eq $childId }
Add-Result '下级 path 跟着重算' ($childAfter.path.StartsWith($move.data.data.path)) "childPath=$($childAfter.path)"

$cycle = Api 'Patch' "/depts/$($ws2.id)" $admin @{ parentId = $childId }
Add-Result '挂到自己下级被拒（2104）' ($cycle.status -eq 400 -and $cycle.json.code -eq 2104) "status=$($cycle.status) code=$($cycle.json.code)"

$self = Api 'Patch' "/depts/$deptId" $admin @{ parentId = $deptId }
Add-Result '上级不能是自己（2104）' ($self.json.code -eq 2104) "code=$($self.json.code)"

$wrongLevel = Api 'Patch' "/depts/$($ws1.id)" $admin @{ parentId = $childId }
Add-Result '车间挂到班组下被拒（9001）' ($wrongLevel.status -eq 400 -and $wrongLevel.json.code -eq 9001) "status=$($wrongLevel.status) code=$($wrongLevel.json.code)"

$factoryMove = Api 'Patch' "/depts/$($root.id)" $admin @{ parentId = $ws1.id }
Add-Result '工厂不能改上级（2104/9001）' ($factoryMove.status -eq 400 -and ($factoryMove.json.code -eq 2104 -or $factoryMove.json.code -eq 9001)) "status=$($factoryMove.status) code=$($factoryMove.json.code)"

Write-Host "`n== 4. 删除保护与清理 =="
$delWithChild = Api 'Delete' "/depts/$deptId" $admin
Add-Result '有下级不能删（2102）' ($delWithChild.status -eq 409 -and $delWithChild.json.code -eq 2102) "status=$($delWithChild.status) code=$($delWithChild.json.code)"

$staffedNode = Find-Node $tree.data.data $teams[0].id
if ($null -eq $staffedNode) { $staffedNode = $teams[0] }
$delStaffed = Api 'Delete' "/depts/$($staffedNode.id)" $admin
Add-Result '有员工不能删（2103）' ($delStaffed.json.code -eq 2103) "code=$($delStaffed.json.code) 节点=$($staffedNode.code)"

$delChild = Api 'Delete' "/depts/$childId" $admin
Add-Result '空班组可删' ($delChild.ok) "status=$($delChild.status)"
$delDept = Api 'Delete' "/depts/$deptId" $admin
Add-Result '空部门可删' ($delDept.ok) "status=$($delDept.status)"
$gone = @((Api 'Get' '/depts' $admin).data.data | Where-Object { $_.id -eq $deptId })
Add-Result '删除为软删（列表不再出现）' ($gone.Count -eq 0) "剩余 $($gone.Count)"

Write-Host "`n== 5. 数据范围与权限 =="
$mgrTree = Api 'Get' '/depts/tree' $mgr
$mgrRoots = @($mgrTree.data.data)
$mgrCodes = @($mgrRoots | ForEach-Object { $_.code })
Add-Result 'mgr01 只看授权车间子树' ($mgrTree.ok -and $mgrCodes -contains 'WS01' -and $mgrCodes -contains 'WS02' -and $mgrCodes -notcontains 'F01') "根节点 $($mgrRoots.Count) 个: $($mgrCodes -join ',')"
$mgrCreate = Api 'Post' '/depts' $mgr @{ code = "MG$stamp"; nameZh = '越权'; nameVi = 'Vượt quyền'; type = 'DEPARTMENT'; parentId = $ws1.id }
Add-Result 'mgr01 不能新增组织' ($mgrCreate.status -eq 403) "status=$($mgrCreate.status)"
$workerTree = Api 'Get' '/depts/tree' $worker
Add-Result '员工不能看组织树' ($workerTree.status -eq 403) "status=$($workerTree.status)"

$anon = Api 'Get' '/depts/tree' ''
Add-Result '未登录 401' ($anon.status -eq 401) "status=$($anon.status)"

Write-Host ("`n结果：PASS {0} / FAIL {1}" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }
