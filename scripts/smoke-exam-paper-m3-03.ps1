# M3-03 组卷（试卷）冒烟
# 覆盖：列表与关键字/方式/状态筛选、统计口径、试卷编号生成、详情（题目分值与随机规则）、
#       随机规则试算、手动组卷（重复题/未发布题/空卷拒绝）、随机组卷（规则抽题/题量不足/规则非法）、
#       总分与及格线服务端计算与校验、编号唯一、编辑乐观锁、发布/撤回/已发布冻结、删除仅草稿、
#       权限 403、错误码 4003/4019/4020/4021/4022/4023/4024
# 前置：apps/api 已在 3200 启动且包含 M3-03 代码；已执行 prisma/seed-exam-paper.ts
# 说明：创建 1 个临时草稿题 + 2 张临时试卷，末尾全部删除，可重复执行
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

function Sum-Score($items) {
  $sum = 0.0
  foreach ($it in @($items)) { $sum += [double]$it.score }
  return [math]::Round($sum, 2)
}

Write-Host '=== M3-03 组卷（试卷）冒烟 ==='

$admin = Login 'admin'
$hr = Login 'hr01'
$mgr = Login 'mgr01'
Add-Result '登录 admin / hr01 / mgr01' ($admin -and $hr -and $mgr) ''

$createdPaperIds = @()
$tempQuestionId = $null

# ---------- 1. 列表、筛选、统计、编号 ----------
$list = Api 'GET' '/exam-papers?page=1&pageSize=50' $admin $null
$items = @($list.data.items)
Add-Result '试卷列表可取（≥2 张演示试卷）' ($list.ok -and $items.Count -ge 2) "total=$($list.data.total)"
$first = $items[0]
Add-Result '列表字段完整（编号/三语标题/方式/状态/总分/及格线/时长/题数/版本）' (
  $first.code -and $first.titleZh -and $first.titleVi -and $first.mode -and $first.status -and
  ($null -ne $first.totalScore) -and ($null -ne $first.passScore) -and ($null -ne $first.durationMinutes) -and
  ($null -ne $first.questionCount) -and $first.version -ge 1
) "code=$($first.code) status=$($first.status) q=$($first.questionCount)"

$kw = Api 'GET' '/exam-papers?keyword=P-2026-0001' $admin $null
Add-Result '编号关键字筛选命中唯一试卷' ($kw.ok -and @($kw.data.items).Count -eq 1 -and @($kw.data.items)[0].code -eq 'P-2026-0001') "count=$(@($kw.data.items).Count)"

$pubList = @((Api 'GET' '/exam-papers?status=PUBLISHED&pageSize=100' $admin $null).data.items)
Add-Result 'state=PUBLISHED 只返回已发布' (@($pubList | Where-Object { $_.status -ne 'PUBLISHED' }).Count -eq 0 -and $pubList.Count -ge 1) "count=$($pubList.Count)"

$randList = @((Api 'GET' '/exam-papers?mode=RANDOM&pageSize=100' $admin $null).data.items)
Add-Result 'mode=RANDOM 只返回随机组卷' (@($randList | Where-Object { $_.mode -ne 'RANDOM' }).Count -eq 0 -and $randList.Count -ge 1) "count=$($randList.Count)"

$stats = Api 'GET' '/exam-papers/stats' $admin $null
$s = $stats.data
$statsOk = $stats.ok -and $s.total -eq ($s.draft + $s.published) -and $s.total -eq ($s.manual + $s.random) -and $s.avgPassRate -gt 0 -and $s.avgPassRate -le 100
Add-Result '统计口径自洽（总量=草稿+已发布=手动+随机，及格率 0–100%）' $statsOk "total=$($s.total) draft=$($s.draft) pub=$($s.published) rate=$($s.avgPassRate)%"

$code = Api 'GET' '/exam-papers/next-code' $admin $null
$codeOk = $code.ok -and ($code.data -match '^P-\d{4}-\d{4}$')
Add-Result '下一个试卷编号形如 P-YYYY-####' $codeOk "next=$($code.data)"

$hrCode = Api 'GET' '/exam-papers/next-code' $hr $null
Add-Result 'HR（exam:paper:manage）可读编号' ($hrCode.ok -and ($hrCode.data -match '^P-\d{4}-\d{4}$')) "next=$($hrCode.data)"

# ---------- 2. 详情：手动卷题目分值与随机卷规则 ----------
$demoManual = $items | Where-Object { $_.code -eq 'P-2026-0001' } | Select-Object -First 1
$mDetail = Api 'GET' "/exam-papers/$($demoManual.id)" $admin $null
$mQs = @($mDetail.data.questions)
$mSum = Sum-Score $mQs
Add-Result '手动卷详情：5 题、总分=各题分值合计、及格线≤总分' (
  $mDetail.ok -and $mDetail.data.mode -eq 'MANUAL' -and $mQs.Count -eq 5 -and
  $mSum -eq [double]$mDetail.data.totalScore -and $mDetail.data.passScore -le $mDetail.data.totalScore -and
  @($mDetail.data.rules).Count -eq 0
) "q=$($mQs.Count) sum=$mSum total=$($mDetail.data.totalScore) pass=$($mDetail.data.passScore)"
$sorted = $true
for ($i = 1; $i -lt $mQs.Count; $i++) { if ($mQs[$i].sortOrder -lt $mQs[$i - 1].sortOrder) { $sorted = $false } }
Add-Result '卷内题目按 sortOrder 升序返回且每题带题库默认分值' ($sorted -and ($mQs | Where-Object { $null -eq $_.defaultScore }).Count -eq 0) ""

$demoRandom = $items | Where-Object { $_.code -eq 'P-2026-0002' } | Select-Object -First 1
$rDetail = Api 'GET' "/exam-papers/$($demoRandom.id)" $admin $null
$rRules = @($rDetail.data.rules)
$ruleCountSum = 0
foreach ($r in $rRules) { $ruleCountSum += [int]$r.count }
Add-Result '随机卷详情：规则条数≥1、规则抽题数合计=卷内题数、总分=题数×每题分值' (
  $rDetail.ok -and $rDetail.data.mode -eq 'RANDOM' -and $rRules.Count -ge 1 -and
  $ruleCountSum -eq ($rDetail.data.questionCount) -and
  (Sum-Score @($rDetail.data.questions)) -eq [double]$rDetail.data.totalScore
) "rules=$($rRules.Count) ruleQ=$ruleCountSum paperQ=$($rDetail.data.questionCount) total=$($rDetail.data.totalScore)"

$notFound = Api 'GET' '/exam-papers/11111111-1111-1111-1111-111111111111' $admin $null
Add-Result '不存在的试卷返回 404 / 4003' ($notFound.status -eq 404 -and $notFound.code -eq 4003) "status=$($notFound.status) code=$($notFound.code)"

# ---------- 3. 随机规则试算（不落库） ----------
$prevOk = Api 'POST' '/exam-papers/preview' $admin @{ rules = @(@{ type = 'SINGLE_CHOICE'; count = 1; score = 5 }) }
$p = $prevOk.data
Add-Result '试算：单选抽 1 题、每题 5 分 → 1 题 5 分' (
  $prevOk.ok -and $p.ok -and $p.totalQuestions -eq 1 -and [double]$p.totalScore -eq 5 -and @($p.sample).Count -eq 1 -and @($p.rules).Count -eq 1
) "q=$($p.totalQuestions) score=$($p.totalScore) matched=$(@($p.rules)[0].matched)"

$prevEmpty = Api 'POST' '/exam-papers/preview' $admin @{ rules = @() }
Add-Result '试算：规则为空被拒（400 / 4022）' ($prevEmpty.status -eq 400 -and $prevEmpty.code -eq 4022) "status=$($prevEmpty.status) code=$($prevEmpty.code)"

$prevShort = Api 'POST' '/exam-papers/preview' $admin @{ rules = @(@{ count = 200; score = 2 }) }
$prevShortOk = $prevShort.ok -and $prevShort.data.ok -eq $false -and $prevShort.data.message
Add-Result '试算：题量不足时 ok=false 并给出缺口提示' ([bool]$prevShortOk) "ok=$($prevShort.data.ok) msg=$($prevShort.data.message)"

# ---------- 4. 手动组卷 ----------
$stamp = Get-Date -Format 'HHmmss'
$pubQ = @((Api 'GET' '/exam-questions?status=PUBLISHED&pageSize=100' $admin $null).data.items)
Add-Result '题库可取已发布题目（≥2 道，供组卷）' ($pubQ.Count -ge 2) "count=$($pubQ.Count)"

$manualCode = "P-SMK3-$stamp"
$manualBody = @{
  code = $manualCode
  titleZh = '冒烟试卷（手动）'
  titleVi = 'De thi kiem thu (thu cong)'
  titleEn = 'Smoke paper manual'
  mode = 'MANUAL'
  passScore = 6
  durationMinutes = 60
  remark = 'M3-03 冒烟临时数据'
  questions = @(
    @{ questionId = $pubQ[0].id; score = 6; sortOrder = 1 },
    @{ questionId = $pubQ[1].id; score = 4; sortOrder = 2 }
  )
}
$mCreated = Api 'POST' '/exam-papers' $admin $manualBody
$md = $mCreated.data
Add-Result '手动组卷成功：总分 10、题数 2、草稿、版本 1' (
  $mCreated.ok -and $md.status -eq 'DRAFT' -and $md.mode -eq 'MANUAL' -and [double]$md.totalScore -eq 10 -and
  $md.questionCount -eq 2 -and $md.version -eq 1 -and $null -eq $md.publishedAt
) "id=$($md.id) total=$($md.totalScore) q=$($md.questionCount)"
if ($mCreated.ok) { $createdPaperIds += $md.id }
$manualId = $md.id
$manualVer = $md.version

$mRead = Api 'GET' "/exam-papers/$manualId" $admin $null
$mReadQs = @($mRead.data.questions)
Add-Result '手动卷详情固化本卷分值（6 + 4）与顺序' (
  $mReadQs.Count -eq 2 -and [double]$mReadQs[0].score -eq 6 -and [double]$mReadQs[1].score -eq 4 -and
  $mReadQs[0].questionId -eq $pubQ[0].id -and $mReadQs[0].defaultScore -ge 0
) "s1=$($mReadQs[0].score) s2=$($mReadQs[1].score)"

$dupCodeBody = $manualBody.Clone()
$dupCodeBody.code = 'P-2026-0001'
$dupCode = Api 'POST' '/exam-papers' $admin $dupCodeBody
Add-Result '试卷编号重复被拒（409 / 4019）' ($dupCode.status -eq 409 -and $dupCode.code -eq 4019) "status=$($dupCode.status) code=$($dupCode.code)"

$emptyBody = $manualBody.Clone()
$emptyBody.code = "P-SMK3-$stamp-E"
$emptyBody.questions = @()
$emptyRes = Api 'POST' '/exam-papers' $admin $emptyBody
Add-Result '手动组卷空卷被拒（400 / 4021）' ($emptyRes.status -eq 400 -and $emptyRes.code -eq 4021) "status=$($emptyRes.status) code=$($emptyRes.code)"

$dupQBody = $manualBody.Clone()
$dupQBody.code = "P-SMK3-$stamp-D"
$dupQBody.questions = @(
  @{ questionId = $pubQ[0].id; score = 5 },
  @{ questionId = $pubQ[0].id; score = 5 }
)
$dupQRes = Api 'POST' '/exam-papers' $admin $dupQBody
Add-Result '同题重复入卷被拒（400 / 4021）' ($dupQRes.status -eq 400 -and $dupQRes.code -eq 4021) "status=$($dupQRes.status) code=$($dupQRes.code)"

$badIdBody = $manualBody.Clone()
$badIdBody.code = "P-SMK3-$stamp-N"
$badIdBody.questions = @(@{ questionId = '11111111-1111-1111-1111-111111111111'; score = 5 })
$badIdRes = Api 'POST' '/exam-papers' $admin $badIdBody
Add-Result '不存在/未发布的题目被拒（400 / 4021）' ($badIdRes.status -eq 400 -and $badIdRes.code -eq 4021) "status=$($badIdRes.status) code=$($badIdRes.code)"

$passBody = $manualBody.Clone()
$passBody.code = "P-SMK3-$stamp-P"
$passBody.passScore = 50
$passBody.questions = @(
  @{ questionId = $pubQ[0].id; score = 5 },
  @{ questionId = $pubQ[1].id; score = 5 }
)
$passRes = Api 'POST' '/exam-papers' $admin $passBody
Add-Result '及格线超过总分被拒（400 / 4024）' ($passRes.status -eq 400 -and $passRes.code -eq 4024) "status=$($passRes.status) code=$($passRes.code)"

# 临时草稿题（用于验证未发布题不能入卷）
$draftQBody = @{
  code = "Q-SMK3-$stamp"
  type = 'SINGLE_CHOICE'
  contentZh = '冒烟：组卷用草稿题'
  contentVi = 'Smoke: cau hoi nhap'
  score = 5
  options = @(
    @{ key = 'A'; textZh = '选项 A'; textVi = 'Lua chon A'; isCorrect = $true },
    @{ key = 'B'; textZh = '选项 B'; textVi = 'Lua chon B'; isCorrect = $false }
  )
}
$draftQ = Api 'POST' '/exam-questions' $admin $draftQBody
if ($draftQ.ok) { $tempQuestionId = $draftQ.data.id }
$draftBody = $manualBody.Clone()
$draftBody.code = "P-SMK3-$stamp-Q"
$draftBody.questions = @(@{ questionId = $tempQuestionId; score = 5 })
$draftRes = Api 'POST' '/exam-papers' $admin $draftBody
Add-Result '草稿状态题目不能入卷（400 / 4021）' (
  $draftQ.ok -and $draftQ.data.status -eq 'DRAFT' -and $draftRes.status -eq 400 -and $draftRes.code -eq 4021
) "qStatus=$($draftQ.data.status) status=$($draftRes.status) code=$($draftRes.code)"

# ---------- 5. 随机组卷 ----------
$randomCode = "P-SMK3R-$stamp"
$randomBody = @{
  code = $randomCode
  titleZh = '冒烟试卷（随机）'
  titleVi = 'De thi kiem thu (ngau nhien)'
  mode = 'RANDOM'
  passScore = 3
  durationMinutes = 30
  remark = 'M3-03 冒烟临时数据'
  rules = @(
    @{ type = 'SINGLE_CHOICE'; count = 1; score = 4.5 },
    @{ difficulty = 'MEDIUM'; count = 1; score = 5.5 }
  )
}
$rCreated = Api 'POST' '/exam-papers' $admin $randomBody
$rd = $rCreated.data
Add-Result '随机组卷成功：按规则抽 2 题、总分 10、题数 2' (
  $rCreated.ok -and $rd.mode -eq 'RANDOM' -and $rd.status -eq 'DRAFT' -and $rd.questionCount -eq 2 -and
  [double]$rd.totalScore -eq 10 -and @($rd.rules).Count -eq 2
) "id=$($rd.id) total=$($rd.totalScore) q=$($rd.questionCount) rules=$(@($rd.rules).Count)"
if ($rCreated.ok) { $createdPaperIds += $rd.id }
$randomId = $rd.id
$randomVer = $rd.version

$rQs = @($rd.questions)
$rDedup = ($rQs | Select-Object -ExpandProperty questionId | Sort-Object -Unique).Count
Add-Result '随机抽题不重复且卷内分值与规则一致' (
  $rDedup -eq $rQs.Count -and
  @($rQs | Where-Object { [double]$_.score -eq 4.5 }).Count -eq 1 -and
  @($rQs | Where-Object { [double]$_.score -eq 5.5 }).Count -eq 1
) "q=$($rQs.Count) dedup=$rDedup"

$rShortBody = $randomBody.Clone()
$rShortBody.code = "P-SMK3R-$stamp-S"
$rShortBody.passScore = 1
$rShortBody.rules = @(@{ count = 200; score = 1 })
$rShortRes = Api 'POST' '/exam-papers' $admin $rShortBody
Add-Result '随机规则题量不足被拒（409 / 4023）' ($rShortRes.status -eq 409 -and $rShortRes.code -eq 4023) "status=$($rShortRes.status) code=$($rShortRes.code)"

$rEmptyBody = $randomBody.Clone()
$rEmptyBody.code = "P-SMK3R-$stamp-E"
$rEmptyBody.passScore = 1
$rEmptyBody.rules = @()
$rEmptyRes = Api 'POST' '/exam-papers' $admin $rEmptyBody
Add-Result '随机规则为空被拒（400 / 4022）' ($rEmptyRes.status -eq 400 -and $rEmptyRes.code -eq 4022) "status=$($rEmptyRes.status) code=$($rEmptyRes.code)"

$rBadKpBody = $randomBody.Clone()
$rBadKpBody.code = "P-SMK3R-$stamp-K"
$rBadKpBody.passScore = 1
$rBadKpBody.rules = @(@{ knowledgePointId = '11111111-1111-1111-1111-111111111111'; count = 1; score = 1 })
$rBadKpRes = Api 'POST' '/exam-papers' $admin $rBadKpBody
Add-Result '随机规则知识点不存在被拒（400 / 4022）' ($rBadKpRes.status -eq 400 -and $rBadKpRes.code -eq 4022) "status=$($rBadKpRes.status) code=$($rBadKpRes.code)"

$rRuleSum = 0.0
foreach ($rule in @($rd.rules)) { $rRuleSum += [double]$rule.count * [double]$rule.score }
Add-Result '随机卷总分 = Σ(规则数量 × 每题分值)' ([math]::Round($rRuleSum, 2) -eq [double]$rd.totalScore) "calc=$([math]::Round($rRuleSum,2)) total=$($rd.totalScore)"

$rDetail2 = Api 'GET' "/exam-papers/$randomId" $admin $null
$rDetail2Qs = @($rDetail2.data.questions)
Add-Result '随机卷详情回显规则条件与知识点名称字段' (
  @($rDetail2.data.rules).Count -eq 2 -and $rDetail2Qs.Count -eq 2 -and
  (Sum-Score $rDetail2Qs) -eq [double]$rDetail2.data.totalScore
) "rules=$(@($rDetail2.data.rules).Count) q=$($rDetail2Qs.Count)"

# ---------- 6. 编辑（整体覆盖 + 乐观锁） ----------
$patchBody = @{
  code = $manualCode
  titleZh = '冒烟试卷（手动·已改）'
  titleVi = 'De thi kiem thu (da sua)'
  mode = 'MANUAL'
  passScore = 8
  durationMinutes = 45
  version = $manualVer
  questions = @(@{ questionId = $pubQ[0].id; score = 10; sortOrder = 1 })
}
$patched = Api 'PATCH' "/exam-papers/$manualId" $admin $patchBody
$pd = $patched.data
Add-Result '编辑草稿卷成功：总分重算 10、题数 1、版本 +1' (
  $patched.ok -and $pd.version -eq ($manualVer + 1) -and [double]$pd.totalScore -eq 10 -and $pd.questionCount -eq 1 -and
  $pd.titleZh -eq '冒烟试卷（手动·已改）' -and $pd.durationMinutes -eq 45
) "version=$($pd.version) total=$($pd.totalScore) q=$($pd.questionCount)"
$manualVer = $pd.version

$staleBody = $patchBody.Clone()
$staleBody.version = 1
$stale = Api 'PATCH' "/exam-papers/$manualId" $admin $staleBody
Add-Result '过期版本号编辑被拒（409 / 4020）' ($stale.status -eq 409 -and $stale.code -eq 4020) "status=$($stale.status) code=$($stale.code)"

$dupEditBody = $patchBody.Clone()
$dupEditBody.version = $manualVer
$dupEditBody.code = 'P-2026-0001'
$dupEdit = Api 'PATCH' "/exam-papers/$manualId" $admin $dupEditBody
Add-Result '编辑时编号与其他卷冲突被拒（409 / 4019）' ($dupEdit.status -eq 409 -and $dupEdit.code -eq 4019) "status=$($dupEdit.status) code=$($dupEdit.code)"

# ---------- 7. 发布 / 撤回 / 已发布冻结 ----------
$pub = Api 'POST' "/exam-papers/$manualId/publish" $admin @{ version = $manualVer }
Add-Result '发布试卷成功（PUBLISHED、publishedAt 非空、版本 +1）' (
  $pub.ok -and $pub.data.status -eq 'PUBLISHED' -and $pub.data.publishedAt -and $pub.data.version -eq ($manualVer + 1)
) "status=$($pub.data.status) publishedAt=$($pub.data.publishedAt)"
$manualVer = $pub.data.version

$republish = Api 'POST' "/exam-papers/$manualId/publish" $admin @{ version = $manualVer }
Add-Result '重复发布被拒（409 / 4020）' ($republish.status -eq 409 -and $republish.code -eq 4020) "status=$($republish.status) code=$($republish.code)"

$editPublished = Api 'PATCH' "/exam-papers/$manualId" $admin (@{ code = $manualCode; titleZh = '改已发布'; titleVi = 'Sua de da phat hanh'; mode = 'MANUAL'; passScore = 8; version = $manualVer; questions = @(@{ questionId = $pubQ[0].id; score = 10 }) })
Add-Result '已发布卷不可编辑（409 / 4020）' ($editPublished.status -eq 409 -and $editPublished.code -eq 4020) "status=$($editPublished.status) code=$($editPublished.code)"

$delPublished = Api 'DELETE' "/exam-papers/$manualId`?version=$manualVer" $admin $null
Add-Result '已发布卷不可删除（409 / 4020）' ($delPublished.status -eq 409 -and $delPublished.code -eq 4020) "status=$($delPublished.status) code=$($delPublished.code)"

$withdrawStale = Api 'POST' "/exam-papers/$manualId/withdraw" $admin @{ version = 1 }
Add-Result '撤回时版本不符被拒（409 / 4020）' ($withdrawStale.status -eq 409 -and $withdrawStale.code -eq 4020) "status=$($withdrawStale.status) code=$($withdrawStale.code)"

$withdraw = Api 'POST' "/exam-papers/$manualId/withdraw" $admin @{ version = $manualVer }
Add-Result '撤回成功（回 DRAFT、publishedAt 清空、版本 +1）' (
  $withdraw.ok -and $withdraw.data.status -eq 'DRAFT' -and $null -eq $withdraw.data.publishedAt -and $withdraw.data.version -eq ($manualVer + 1)
) "status=$($withdraw.data.status) version=$($withdraw.data.version)"
$manualVer = $withdraw.data.version

$withdrawAgain = Api 'POST' "/exam-papers/$manualId/withdraw" $admin @{ version = $manualVer }
Add-Result '草稿卷不可撤回（409 / 4020）' ($withdrawAgain.status -eq 409 -and $withdrawAgain.code -eq 4020) "status=$($withdrawAgain.status) code=$($withdrawAgain.code)"

# ---------- 8. 权限 ----------
$mgrList = Api 'GET' '/exam-papers' $mgr $null
$mgrStats = Api 'GET' '/exam-papers/stats' $mgr $null
$mgrCreate = Api 'POST' '/exam-papers' $mgr $manualBody
Add-Result '无试卷权限（部门经理）列表/统计/新增均 403' (
  $mgrList.status -eq 403 -and $mgrStats.status -eq 403 -and $mgrCreate.status -eq 403
) "list=$($mgrList.status) stats=$($mgrStats.status) create=$($mgrCreate.status)"

$hrStats = Api 'GET' '/exam-papers/stats' $hr $null
Add-Result 'HR 具备试卷读权限（统计可取）' ($hrStats.ok -and $hrStats.data.total -ge 2) "total=$($hrStats.data.total)"

# ---------- 9. 清理 ----------
$delManual = Api 'DELETE' "/exam-papers/$manualId`?version=$manualVer" $admin $null
Add-Result '删除草稿卷成功（软删）' ($delManual.ok -and $delManual.data.ok) ""
$delManualAgain = Api 'GET' "/exam-papers/$manualId" $admin $null
Add-Result '已删除试卷详情返回 404 / 4003' ($delManualAgain.status -eq 404 -and $delManualAgain.code -eq 4003) "status=$($delManualAgain.status) code=$($delManualAgain.code)"

$delRandom = Api 'DELETE' "/exam-papers/$randomId`?version=$randomVer" $admin $null
Add-Result '删除随机草稿卷成功' ($delRandom.ok) ""

$after = Api 'GET' '/exam-papers?pageSize=100' $admin $null
$leftover = @(@($after.data.items) | Where-Object { $_.code -like "P-SMK3*" }).Count
Add-Result '临时试卷已全部清理（列表无 P-SMK3* 残留）' ($leftover -eq 0) "leftover=$leftover"

if ($tempQuestionId) {
  $dq = Api 'GET' "/exam-questions/$tempQuestionId" $admin $null
  if ($dq.ok) {
    $delQ = Api 'DELETE' "/exam-questions/$tempQuestionId`?version=$($dq.data.version)" $admin $null
    Add-Result '临时草稿题已清理' ($delQ.ok) ""
  }
}

Write-Host ''
Write-Host ("=== 结果：PASS {0} / FAIL {1} ===" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }
