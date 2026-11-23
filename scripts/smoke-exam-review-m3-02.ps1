# M3-02 知识点 / 难度 / 审核发布冒烟
# 覆盖：知识点列表与筛选、新增/编辑/停用/删除与引用保护、题目难度默认值与筛选、
#       状态机（DRAFT→PENDING→PUBLISHED/REJECTED、PENDING/PUBLISHED 可撤回、编辑回草稿）、
#       驳回必填意见、非待审核不可审核、统计口径、权限 403
# 前置：apps/api 已在 3200 启动且包含 M3-02 代码；已执行 prisma/seed-exam-knowledge-point.ts
# 说明：创建 2 个临时知识点与 1 道临时题目，末尾全部删除，可重复执行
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
  $secret = switch ($user) {
    'admin' { 'Admin' + '@' + '2026' }
    'hr01' { 'Hr' + '@' + '2026' }
    'mgr01' { 'Mgr' + '@' + '2026' }
    default { throw "unknown demo user $user" }
  }
  $body = @{ username = $user; password = $secret } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $res.data.accessToken
}

# 返回 @{ ok; status; code; data }；code 为业务错误码，便于断言具体错误
function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $params = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $params.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 10))
    $params.ContentType = 'application/json'
  }
  try {
    $res = Invoke-RestMethod @params
    return @{ ok = $true; status = 200; code = $res.code; data = $res.data }
  } catch {
    $status = 0
    $biz = $null
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
      $raw = $_.ErrorDetails.Message
      if ($raw) { try { $biz = ($raw | ConvertFrom-Json).code } catch { } }
    }
    return @{ ok = $false; status = $status; code = $biz; data = $null }
  }
}

Write-Host '=== M3-02 知识点 / 难度 / 审核发布冒烟 ==='

$admin = Login 'admin'
$hr = Login 'hr01'
$mgr = Login 'mgr01'
Add-Result '登录 admin / hr01 / mgr01' ($admin -and $hr -and $mgr) ''

# ---------- 1. 知识点列表与筛选 ----------
$kpList = (Api 'GET' '/exam-knowledge-points' $admin $null).data
$kpArr = @($kpList)
Add-Result '知识点列表可取（≥6 个演示标签）' ($kpArr.Count -ge 6) "count=$($kpArr.Count)"
$kpFirst = $kpArr[0]
Add-Result '知识点含编号/中越名称/启用/引用题数/版本' (
  $kpFirst.code -and $kpFirst.nameZh -and $kpFirst.nameVi -and
  ($null -ne $kpFirst.enabled) -and ($null -ne $kpFirst.questionCount) -and $kpFirst.version -ge 1
) "code=$($kpFirst.code) refs=$($kpFirst.questionCount)"

$kpKw = @((Api 'GET' '/exam-knowledge-points?keyword=KP-2026-001' $admin $null).data)
Add-Result '知识点关键字筛选命中唯一编号' ($kpKw.Count -eq 1 -and $kpKw[0].code -eq 'KP-2026-001') "count=$($kpKw.Count)"

$kpEnabled = @((Api 'GET' '/exam-knowledge-points?enabled=true' $admin $null).data)
$kpAllEnabled = @($kpEnabled | Where-Object { -not $_.enabled }).Count -eq 0
Add-Result 'enabled=true 只返回启用的知识点' ($kpAllEnabled -and $kpEnabled.Count -ge 1) "count=$($kpEnabled.Count)"

$refSum = 0
foreach ($kp in $kpArr) { $refSum += [int]$kp.questionCount }
Add-Result '知识点引用题数合计 > 0（种子已回填）' ($refSum -gt 0) "refs=$refSum"

# ---------- 2. 知识点新增 / 编辑 / 错误码 ----------
$stamp = Get-Date -Format 'HHmmss'
$kpBody = @{
  code = "KP-SMK-$stamp"
  nameZh = '冒烟知识点'
  nameVi = 'Nhan kiem thu'
  nameEn = 'Smoke tag'
  description = 'M3-02 冒烟临时数据'
}
$kpCreated = Api 'POST' '/exam-knowledge-points' $admin $kpBody
Add-Result '新增知识点成功（版本 1、引用 0）' ($kpCreated.ok -and $kpCreated.data.version -eq 1 -and $kpCreated.data.questionCount -eq 0) "id=$($kpCreated.data.id)"
$kpId = $kpCreated.data.id
$kpVer = $kpCreated.data.version

$kpDup = Api 'POST' '/exam-knowledge-points' $admin $kpBody
Add-Result '知识点编号重复被拒（409 / 4014）' ($kpDup.status -eq 409 -and $kpDup.code -eq 4014) "status=$($kpDup.status) code=$($kpDup.code)"

$kpNoVi = @{ code = "KP-SMK-$stamp-B"; nameZh = '缺越南语' }
$kpBadVi = Api 'POST' '/exam-knowledge-points' $admin $kpNoVi
Add-Result '缺越南语名称被拒（400）' ($kpBadVi.status -eq 400) "status=$($kpBadVi.status)"

$kpEdit = @{ code = $kpBody.code; nameZh = '冒烟知识点（改）'; nameVi = $kpBody.nameVi; version = 99 }
$kpStale = Api 'PATCH' "/exam-knowledge-points/$kpId" $admin $kpEdit
Add-Result '知识点版本过期被拒（404 / 4013）' ($kpStale.status -eq 404 -and $kpStale.code -eq 4013) "status=$($kpStale.status) code=$($kpStale.code)"

$kpEdit.version = $kpVer
$kpUpdated = Api 'PATCH' "/exam-knowledge-points/$kpId" $admin $kpEdit
Add-Result '编辑知识点成功且版本 +1' ($kpUpdated.ok -and $kpUpdated.data.version -eq ($kpVer + 1) -and $kpUpdated.data.nameZh -eq '冒烟知识点（改）') "version=$($kpUpdated.data.version)"
$kpVer = $kpUpdated.data.version

# ---------- 3. 题目难度默认值 / 指定值 / 知识点关联 ----------
$qBody = @{
  code = "Q-SMK-$stamp"
  type = 'SINGLE_CHOICE'
  contentZh = '冒烟：飞织机台点检顺序'
  contentVi = 'Smoke: thu tu kiem tra may'
  score = 5
  options = @(
    @{ key = 'A'; textZh = '按点检表逐项确认'; textVi = 'Theo bang kiem tra'; isCorrect = $true },
    @{ key = 'B'; textZh = '凭经验跳过'; textVi = 'Bo qua theo kinh nghiem'; isCorrect = $false }
  )
}
$q1 = Api 'POST' '/exam-questions' $admin $qBody
Add-Result '未传难度默认 MEDIUM、状态默认 DRAFT' ($q1.ok -and $q1.data.difficulty -eq 'MEDIUM' -and $q1.data.status -eq 'DRAFT') "difficulty=$($q1.data.difficulty) status=$($q1.data.status)"
$q1Id = $q1.data.id
$q1Ver = $q1.data.version

$qBody2 = $qBody.Clone()
$qBody2.code = "Q-SMK-$stamp-H"
$qBody2.difficulty = 'HARD'
$qBody2.knowledgePointIds = @($kpId)
$q2 = Api 'POST' '/exam-questions' $admin $qBody2
$q2KpOk = @($q2.data.knowledgePoints).Count -eq 1 -and @($q2.data.knowledgePoints)[0].id -eq $kpId
Add-Result '指定难度 HARD 与知识点关联生效' ($q2.ok -and $q2.data.difficulty -eq 'HARD' -and $q2KpOk) "difficulty=$($q2.data.difficulty) kps=$(@($q2.data.knowledgePoints).Count)"
$q2Id = $q2.data.id
$q2Ver = $q2.data.version

$badDiff = $qBody.Clone()
$badDiff.code = "Q-SMK-$stamp-X"
$badDiff.difficulty = 'VERY_HARD'
$diffRes = Api 'POST' '/exam-questions' $admin $badDiff
Add-Result '非法难度被拒（400）' ($diffRes.status -eq 400) "status=$($diffRes.status)"

$badUuid = $qBody.Clone()
$badUuid.code = "Q-SMK-$stamp-U"
$badUuid.knowledgePointIds = @('not-a-uuid')
$uuidRes = Api 'POST' '/exam-questions' $admin $badUuid
Add-Result '知识点 id 格式错误被拒（400）' ($uuidRes.status -eq 400) "status=$($badUuid.status)"

# ---------- 4. 列表筛选与统计口径 ----------
$hardList = (Api 'GET' '/exam-questions?difficulty=HARD&pageSize=100' $admin $null).data
$hardAll = @($hardList.items | Where-Object { $_.difficulty -ne 'HARD' }).Count -eq 0
Add-Result '难度筛选只返回 HARD 且 ≥1' ($hardAll -and $hardList.total -ge 1) "total=$($hardList.total)"

$kpFilter = (Api 'GET' "/exam-questions?knowledgePointId=$kpId" $admin $null).data
Add-Result '按知识点筛选命中刚建的题目' ($kpFilter.total -eq 1 -and @($kpFilter.items)[0].id -eq $q2Id) "total=$($kpFilter.total)"

$draftList = (Api 'GET' '/exam-questions?status=DRAFT&pageSize=100' $admin $null).data
$draftAll = @($draftList.items | Where-Object { $_.status -ne 'DRAFT' }).Count -eq 0
Add-Result '状态筛选只返回 DRAFT' ($draftAll -and $draftList.total -ge 1) "total=$($draftList.total)"

$stats = (Api 'GET' '/exam-questions/stats' $admin $null).data
$diffSum = [int]$stats.byDifficulty.EASY + [int]$stats.byDifficulty.MEDIUM + [int]$stats.byDifficulty.HARD
Add-Result '统计难度三档齐全且合计 = 总数' ($diffSum -eq $stats.total -and ($null -ne $stats.byDifficulty.HARD)) "sum=$diffSum total=$($stats.total)"
$pendingList = (Api 'GET' '/exam-questions?status=PENDING&pageSize=100' $admin $null).data
$publishedList = (Api 'GET' '/exam-questions?status=PUBLISHED&pageSize=100' $admin $null).data
$rejectedList = (Api 'GET' '/exam-questions?status=REJECTED&pageSize=100' $admin $null).data
Add-Result '统计待审核/已发布数与状态筛选一致' (
  $stats.pending -eq $pendingList.total -and $stats.published -eq $publishedList.total
) "pending=$($stats.pending)/$($pendingList.total) published=$($stats.published)/$($publishedList.total)"
$statusSum = $draftList.total + $pendingList.total + $publishedList.total + $rejectedList.total
Add-Result '四状态题数之和 = 统计总数' ($statusSum -eq $stats.total) "sum=$statusSum total=$($stats.total)"

# ---------- 5. 状态机：提交 / 驳回 / 编辑回草稿 / 通过发布 / 撤回 ----------
$submit = Api 'POST' "/exam-questions/$q2Id/submit" $admin @{ version = $q2Ver }
Add-Result '提交审核：DRAFT → PENDING' ($submit.ok -and $submit.data.status -eq 'PENDING') "status=$($submit.data.status)"
$q2Ver = $submit.data.version

$submitAgain = Api 'POST' "/exam-questions/$q2Id/submit" $admin @{ version = $q2Ver }
Add-Result '重复提交被拒（409 / 4012）' ($submitAgain.status -eq 409 -and $submitAgain.code -eq 4012) "status=$($submitAgain.status) code=$($submitAgain.code)"

$editPending = $qBody2.Clone()
$editPending.version = $q2Ver
$editPending.contentZh = '冒烟：待审核期间编辑'
$editRes = Api 'PATCH' "/exam-questions/$q2Id" $admin $editPending
Add-Result '待审核题目不可编辑（409 / 4012）' ($editRes.status -eq 409 -and $editRes.code -eq 4012) "status=$($editRes.status) code=$($editRes.code)"

$rejectNoRemark = Api 'POST' "/exam-questions/$q2Id/review" $hr @{ version = $q2Ver; action = 'REJECT' }
Add-Result '驳回未填意见被拒（400 / 4016）' ($rejectNoRemark.status -eq 400 -and $rejectNoRemark.code -eq 4016) "status=$($rejectNoRemark.status) code=$($rejectNoRemark.code)"

$reject = Api 'POST' "/exam-questions/$q2Id/review" $hr @{ version = $q2Ver; action = 'REJECT'; remark = '选项表述需再确认' }
Add-Result '驳回成功（REJECTED + 审核意见 + 无发布时间）' (
  $reject.ok -and $reject.data.status -eq 'REJECTED' -and $reject.data.reviewRemark -eq '选项表述需再确认' -and ($null -eq $reject.data.publishedAt)
) "status=$($reject.data.status) remark=$($reject.data.reviewRemark)"
$q2Ver = $reject.data.version

$editRejected = $qBody2.Clone()
$editRejected.version = $q2Ver
$editRejected.contentZh = '冒烟：按意见修改后的题干'
$editRes2 = Api 'PATCH' "/exam-questions/$q2Id" $admin $editRejected
Add-Result '已驳回可编辑且回到 DRAFT、清空审核轨迹' (
  $editRes2.ok -and $editRes2.data.status -eq 'DRAFT' -and ($null -eq $editRes2.data.reviewRemark)
) "status=$($editRes2.data.status)"
$q2Ver = $editRes2.data.version

$submit2 = Api 'POST' "/exam-questions/$q2Id/submit" $admin @{ version = $q2Ver }
$q2Ver = $submit2.data.version
$approve = Api 'POST' "/exam-questions/$q2Id/review" $hr @{ version = $q2Ver; action = 'APPROVE'; remark = '同意发布' }
Add-Result '审核通过即发布（PUBLISHED + publishedAt + 审核人）' (
  $approve.ok -and $approve.data.status -eq 'PUBLISHED' -and $approve.data.publishedAt -and $approve.data.reviewedBy
) "status=$($approve.data.status) publishedAt=$($approve.data.publishedAt)"
$q2Ver = $approve.data.version

$deletePublished = Api 'DELETE' "/exam-questions/$q2Id`?version=$q2Ver" $admin $null
Add-Result '已发布题目不可删除（409 / 4012）' ($deletePublished.status -eq 409 -and $deletePublished.code -eq 4012) "status=$($deletePublished.status) code=$($deletePublished.code)"

$reviewDraft = Api 'POST' "/exam-questions/$q1Id/review" $hr @{ version = $q1Ver; action = 'APPROVE' }
Add-Result '草稿状态不可审核（409 / 4012）' ($reviewDraft.status -eq 409 -and $reviewDraft.code -eq 4012) "status=$($reviewDraft.status) code=$($reviewDraft.code)"

$withdraw = Api 'POST' "/exam-questions/$q2Id/withdraw" $admin @{ version = $q2Ver }
Add-Result '撤回已发布题目 → DRAFT 并清空发布时间' (
  $withdraw.ok -and $withdraw.data.status -eq 'DRAFT' -and ($null -eq $withdraw.data.publishedAt)
) "status=$($withdraw.data.status)"
$q2Ver = $withdraw.data.version

$withdrawAgain = Api 'POST' "/exam-questions/$q2Id/withdraw" $admin @{ version = $q2Ver }
Add-Result 'DRAFT 无需撤回（409 / 4012）' ($withdrawAgain.status -eq 409 -and $withdrawAgain.code -eq 4012) "status=$($withdrawAgain.status) code=$($withdrawAgain.code)"

# ---------- 6. 知识点引用保护 ----------
$kpInUse = @((Api 'GET' "/exam-knowledge-points?keyword=$($kpBody.code)" $admin $null).data)[0]
Add-Result '知识点引用题数随题目关联更新（=1）' ($kpInUse.questionCount -eq 1) "refs=$($kpInUse.questionCount)"
$kpVer = $kpInUse.version

$disableBody = @{ code = $kpBody.code; nameZh = '冒烟知识点（改）'; nameVi = $kpBody.nameVi; version = $kpVer; enabled = $false }
$disableRes = Api 'PATCH' "/exam-knowledge-points/$kpId" $admin $disableBody
Add-Result '被引用的知识点不可停用（409 / 4015）' ($disableRes.status -eq 409 -and $disableRes.code -eq 4015) "status=$($disableRes.status) code=$($disableRes.code)"

$deleteInUse = Api 'DELETE' "/exam-knowledge-points/$kpId`?version=$kpVer" $admin $null
Add-Result '被引用的知识点不可删除（409 / 4015）' ($deleteInUse.status -eq 409 -and $deleteInUse.code -eq 4015) "status=$($deleteInUse.status) code=$($deleteInUse.code)"

# 停用的知识点不能再挂到题目上
$kp2Body = @{ code = "KP-SMK-$stamp-2"; nameZh = '冒烟停用标签'; nameVi = 'Nhan ngung dung' }
$kp2 = Api 'POST' '/exam-knowledge-points' $admin $kp2Body
$kp2Id = $kp2.data.id
$kp2Off = @{ code = $kp2Body.code; nameZh = $kp2Body.nameZh; nameVi = $kp2Body.nameVi; version = $kp2.data.version; enabled = $false }
$kp2Disabled = Api 'PATCH' "/exam-knowledge-points/$kp2Id" $admin $kp2Off
Add-Result '无引用知识点可停用' ($kp2Disabled.ok -and $kp2Disabled.data.enabled -eq $false) "enabled=$($kp2Disabled.data.enabled)"

$attachDisabled = $qBody.Clone()
$attachDisabled.code = "Q-SMK-$stamp-D"
$attachDisabled.knowledgePointIds = @($kp2Id)
$attachRes = Api 'POST' '/exam-questions' $admin $attachDisabled
Add-Result '停用知识点不能关联题目（409 / 4017）' ($attachRes.status -eq 409 -and $attachRes.code -eq 4017) "status=$($attachRes.status) code=$($attachRes.code)"

# ---------- 7. 权限 ----------
$mgrKpList = Api 'GET' '/exam-knowledge-points' $mgr $null
Add-Result '车间经理无知识点权限（403）' ($mgrKpList.status -eq 403) "status=$($mgrKpList.status)"
$mgrKpCreate = Api 'POST' '/exam-knowledge-points' $mgr @{ code = "KP-SMK-$stamp-M"; nameZh = '越权'; nameVi = 'Vuot quyen' }
Add-Result '车间经理不能维护知识点（403）' ($mgrKpCreate.status -eq 403) "status=$($mgrKpCreate.status)"
$mgrReview = Api 'POST' "/exam-questions/$q1Id/review" $mgr @{ version = $q1Ver; action = 'APPROVE' }
Add-Result '车间经理不能审核题目（403）' ($mgrReview.status -eq 403) "status=$($mgrReview.status)"

# ---------- 8. 清理 ----------
$q1Del = Api 'DELETE' "/exam-questions/$q1Id`?version=$q1Ver" $admin $null
Add-Result '临时题目1删除成功' ($q1Del.ok -and $q1Del.data.ok) ''
$q2Del = Api 'DELETE' "/exam-questions/$q2Id`?version=$q2Ver" $admin $null
Add-Result '临时题目2删除成功' ($q2Del.ok -and $q2Del.data.ok) ''

$kpNow = @((Api 'GET' "/exam-knowledge-points?keyword=$($kpBody.code)" $admin $null).data)[0]
$kpDel = Api 'DELETE' "/exam-knowledge-points/$kpId`?version=$($kpNow.version)" $admin $null
Add-Result '解除引用后知识点可删除' ($kpDel.ok -and $kpDel.data.id -eq $kpId) ''
$kp2Now = @((Api 'GET' "/exam-knowledge-points?keyword=$($kp2Body.code)" $admin $null).data)[0]
$kp2Del = Api 'DELETE' "/exam-knowledge-points/$kp2Id`?version=$($kp2Now.version)" $admin $null
Add-Result '停用知识点可删除' ($kp2Del.ok) ''
$kpLeft = @((Api 'GET' "/exam-knowledge-points?keyword=$($kpBody.code)" $admin $null).data)
Add-Result '删除后知识点列表不再出现' ($kpLeft.Count -eq 0) "count=$($kpLeft.Count)"

$qLeft = (Api 'GET' "/exam-questions?keyword=Q-SMK-$stamp" $admin $null).data
Add-Result '删除后题目列表不再出现临时题' ($qLeft.total -eq 0) "total=$($qLeft.total)"

Write-Host ''
Write-Host ("=== 结果：PASS {0} / FAIL {1} ===" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }