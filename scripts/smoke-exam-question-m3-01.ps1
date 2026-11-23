# M3-01 题库冒烟
# 覆盖：列表分页与题型/关键字筛选、统计与列表同口径、六题型详情结构、结构校验错误码
#       （编号重复 409 / 选项答案不符 400 / 评分表合计不符 400 / 乐观锁 409 / 软删后 404）、越权 403
# 前置：apps/api 已在 3200 启动且包含 M3-01 代码；已执行 prisma/seed-exam-question.ts（9 道演示题）
# 说明：会创建 3 道临时题目并在末尾删除（软删），可重复执行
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
  $pwd = switch ($user) {
    'admin' { 'Admin' + '@' + '2026' }
    'hr01' { 'Hr' + '@' + '2026' }
    'mgr01' { 'Mgr' + '@' + '2026' }
    default { throw "unknown demo user $user" }
  }
  $body = @{ username = $user; password = $pwd } | ConvertTo-Json
  $res = Invoke-RestMethod -Method Post -Uri "$base/auth/login" -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($body))
  return $res.data.accessToken
}

# 返回 @{ ok; status; code; data }；code 为业务错误码，便于断言具体错误
function Api([string]$method, [string]$path, [string]$token, $body) {
  $headers = @{ Authorization = "Bearer $token" }
  $args = @{ Method = $method; Uri = "$base$path"; Headers = $headers; UseBasicParsing = $true }
  if ($null -ne $body) {
    $args.Body = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 10))
    $args.ContentType = 'application/json'
  }
  try {
    $res = Invoke-RestMethod @args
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

Write-Host '=== M3-01 题库冒烟 ==='

$admin = Login 'admin'
$hr = Login 'hr01'
$mgr = Login 'mgr01'
Add-Result '登录 admin / hr01 / mgr01' ($admin -and $hr -and $mgr) ''

# ---------- 1. 列表与筛选 ----------
$list = (Api 'GET' '/exam-questions?page=1&pageSize=20' $admin $null).data
Add-Result '题库列表可取（≥9 道演示题）' ($list.total -ge 9 -and @($list.items).Count -gt 0) "total=$($list.total) items=$(@($list.items).Count)"
$first = @($list.items)[0]
Add-Result '列表项含 optionCount / rubricCount / score' ($null -ne $first.optionCount -and $null -ne $first.rubricCount -and $null -ne $first.score) "code=$($first.code)"

$practicalList = (Api 'GET' '/exam-questions?type=PRACTICAL&pageSize=50' $admin $null).data
$allPractical = @($practicalList.items | Where-Object { $_.type -ne 'PRACTICAL' }).Count -eq 0
Add-Result '题型筛选只返回实操题' ($allPractical -and $practicalList.total -ge 2) "total=$($practicalList.total)"

$kwList = (Api 'GET' '/exam-questions?keyword=Q-2026-0001' $admin $null).data
Add-Result '关键字筛选命中唯一编号' ($kwList.total -eq 1 -and @($kwList.items)[0].code -eq 'Q-2026-0001') "total=$($kwList.total)"

$pageSize3 = (Api 'GET' '/exam-questions?page=2&pageSize=3' $admin $null).data
Add-Result '分页生效（第 2 页 3 条）' (@($pageSize3.items).Count -eq 3 -and $pageSize3.page -eq 2) "items=$(@($pageSize3.items).Count)"

$badType = Api 'GET' '/exam-questions?type=NOT_A_TYPE' $admin $null
Add-Result '非法题型被拒（400）' ($badType.status -eq 400) "status=$($badType.status)"

# ---------- 2. 统计与列表同口径 ----------
$stats = (Api 'GET' '/exam-questions/stats' $admin $null).data
$typeSum = $stats.byType.SINGLE_CHOICE + $stats.byType.MULTIPLE_CHOICE + $stats.byType.TRUE_FALSE + $stats.byType.FILL_BLANK + $stats.byType.SHORT_ANSWER + $stats.byType.PRACTICAL
Add-Result '统计总数 = 各题型之和' ($typeSum -eq $stats.total) "total=$($stats.total) sum=$typeSum"
Add-Result '实操题数与筛选列表一致' ($stats.practical -eq $practicalList.total) "stats=$($stats.practical) list=$($practicalList.total)"
Add-Result '评分表体检为 0（演示数据合规）' ($stats.rubricMismatch -eq 0) "mismatch=$($stats.rubricMismatch)"
Add-Result '平均分值 > 0' ($stats.avgScore -gt 0) "avgScore=$($stats.avgScore)"

$statsPractical = (Api 'GET' '/exam-questions/stats?type=PRACTICAL' $admin $null).data
Add-Result '统计跟随题型筛选' ($statsPractical.total -eq $practicalList.total -and $statsPractical.practical -eq $statsPractical.total) "total=$($statsPractical.total)"

$statsEmpty = (Api 'GET' '/exam-questions/stats?keyword=zzzz-no-hit' $admin $null).data
Add-Result '无命中时统计归零' ($statsEmpty.total -eq 0 -and $statsEmpty.avgScore -eq 0) "total=$($statsEmpty.total)"

# ---------- 3. 六题型详情结构 ----------
$single = (Api 'GET' "/exam-questions/$(@($kwList.items)[0].id)" $admin $null).data
$singleCorrect = @($single.options | Where-Object { $_.isCorrect }).Count
Add-Result '单选题：4 选项、恰好 1 个正确、无填空答案' ($single.options.Count -eq 4 -and $singleCorrect -eq 1 -and @($single.fillAnswers).Count -eq 0) "options=$($single.options.Count) correct=$singleCorrect"

$tf = (Api 'GET' '/exam-questions?type=TRUE_FALSE&pageSize=5' $admin $null).data
$tfDetail = (Api 'GET' "/exam-questions/$(@($tf.items)[0].id)" $admin $null).data
$tfCorrect = @($tfDetail.options | Where-Object { $_.isCorrect }).Count
Add-Result '判断题：固定 2 项、恰好 1 个正确' ($tfDetail.options.Count -eq 2 -and $tfCorrect -eq 1) "options=$($tfDetail.options.Count) correct=$tfCorrect"

$fill = (Api 'GET' '/exam-questions?type=FILL_BLANK&pageSize=5' $admin $null).data
$fillDetail = (Api 'GET' "/exam-questions/$(@($fill.items)[0].id)" $admin $null).data
Add-Result '填空题：答案按空顺序返回数组' (@($fillDetail.fillAnswers).Count -eq 2) "answers=$(@($fillDetail.fillAnswers) -join '/')"

$short = (Api 'GET' '/exam-questions?type=SHORT_ANSWER&pageSize=5' $admin $null).data
$shortDetail = (Api 'GET' "/exam-questions/$(@($short.items)[0].id)" $admin $null).data
Add-Result '简答题：中越参考答案齐全' ($shortDetail.answerZh.Length -gt 0 -and $shortDetail.answerVi.Length -gt 0) ''

$pracDetail = (Api 'GET' "/exam-questions/$(@($practicalList.items)[0].id)" $admin $null).data
$rubricSum = 0
foreach ($r in $pracDetail.rubrics) { $rubricSum += [double]$r.maxScore }
Add-Result '实操题：评分项合计 = 题目分值' ([math]::Abs($rubricSum - [double]$pracDetail.score) -le 0.011) "rubrics=$($pracDetail.rubrics.Count) sum=$rubricSum score=$($pracDetail.score)"
Add-Result '详情带 version 供乐观锁' ($pracDetail.version -ge 1) "version=$($pracDetail.version)"

# ---------- 4. 结构校验与错误码 ----------
$newCode = 'Q-SMOKE-' + (Get-Date -Format 'HHmmss')
$singleBody = @{
  code = $newCode
  type = 'SINGLE_CHOICE'
  contentZh = '冒烟：飞织机台开机前先做什么？'
  contentVi = 'Smoke: Truoc khi khoi dong may can lam gi?'
  score = 5
  options = @(
    @{ key = 'A'; textZh = '确认安全门'; textVi = 'Kiem tra cua an toan'; isCorrect = $true },
    @{ key = 'B'; textZh = '直接提速'; textVi = 'Tang toc do'; isCorrect = $false }
  )
}
$created = Api 'POST' '/exam-questions' $admin $singleBody
Add-Result '新建单选题成功' ($created.ok -and $created.data.code -eq $newCode) "id=$($created.data.id)"
$newId = $created.data.id
$newVersion = $created.data.version

$dup = Api 'POST' '/exam-questions' $admin $singleBody
Add-Result '编号重复被拒（409 / 4008）' ($dup.status -eq 409 -and $dup.code -eq 4008) "status=$($dup.status) code=$($dup.code)"

$twoCorrect = $singleBody.Clone()
$twoCorrect.code = $newCode + '-X'
$twoCorrect.options = @(
  @{ key = 'A'; textZh = '选项一'; textVi = 'Phuong an 1'; isCorrect = $true },
  @{ key = 'B'; textZh = '选项二'; textVi = 'Phuong an 2'; isCorrect = $true }
)
$badSingle = Api 'POST' '/exam-questions' $admin $twoCorrect
Add-Result '单选 2 个正确答案被拒（400 / 4009）' ($badSingle.status -eq 400 -and $badSingle.code -eq 4009) "status=$($badSingle.status) code=$($badSingle.code)"

$practicalBody = @{
  code = $newCode + '-P'
  type = 'PRACTICAL'
  contentZh = '冒烟：实操题评分表合计校验'
  contentVi = 'Smoke: kiem tra tong diem tieu chi thuc hanh'
  score = 10
  rubrics = @(
    @{ itemZh = '准备工作'; itemVi = 'Chuan bi'; maxScore = 3 },
    @{ itemZh = '操作规范'; itemVi = 'Thao tac'; maxScore = 5 }
  )
}
$badRubric = Api 'POST' '/exam-questions' $admin $practicalBody
Add-Result '评分表合计不符被拒（400 / 4010）' ($badRubric.status -eq 400 -and $badRubric.code -eq 4010) "status=$($badRubric.status) code=$($badRubric.code)"

$badBlank = @{
  code = $newCode + '-F'
  type = 'FILL_BLANK'
  contentZh = '冒烟：填空没有答案'
  contentVi = 'Smoke: dien khuyet khong co dap an'
  fillAnswers = @('   ')
}
$badFill = Api 'POST' '/exam-questions' $admin $badBlank
Add-Result '填空无有效答案被拒（400 / 4009）' ($badFill.status -eq 400 -and $badFill.code -eq 4009) "status=$($badFill.status) code=$($badFill.code)"

$noBilingual = $singleBody.Clone()
$noBilingual.code = $newCode + '-B'
$noBilingual.contentVi = '   '
$badContent = Api 'POST' '/exam-questions' $admin $noBilingual
Add-Result '缺越南语题干被拒（400）' ($badContent.status -eq 400) "status=$($badContent.status)"

# ---------- 5. 编辑 / 删除 / 乐观锁 ----------
$editBody = $singleBody.Clone()
$editBody.version = 99
$editBody.contentZh = '冒烟：内容已修改'
$conflict = Api 'PATCH' "/exam-questions/$newId" $admin $editBody
Add-Result '版本号不符被拒（409）' ($conflict.status -eq 409) "status=$($conflict.status)"

$editBody.version = $newVersion
$updated = Api 'PATCH' "/exam-questions/$newId" $admin $editBody
Add-Result '编辑成功且版本号 +1' ($updated.ok -and $updated.data.version -eq ($newVersion + 1) -and $updated.data.contentZh -eq '冒烟：内容已修改') "version=$($updated.data.version)"

$stale = Api 'DELETE' "/exam-questions/$newId`?version=$newVersion" $admin $null
Add-Result '删除时版本过期被拒（409）' ($stale.status -eq 409) "status=$($stale.status)"

$deleted = Api 'DELETE' "/exam-questions/$newId`?version=$($updated.data.version)" $admin $null
Add-Result '删除成功（软删）' ($deleted.ok -and $deleted.data.ok) ''

$afterDelete = Api 'GET' "/exam-questions/$newId" $admin $null
Add-Result '软删后详情 404（4001）' ($afterDelete.status -eq 404 -and $afterDelete.code -eq 4001) "status=$($afterDelete.status) code=$($afterDelete.code)"

$listAfter = (Api 'GET' "/exam-questions?keyword=$newCode" $admin $null).data
Add-Result '软删后不再出现在列表' ($listAfter.total -eq 0) "total=$($listAfter.total)"

# ---------- 6. 权限 ----------
$mgrList = Api 'GET' '/exam-questions' $mgr $null
Add-Result '车间经理无题库权限（403）' ($mgrList.status -eq 403) "status=$($mgrList.status)"
$mgrList2 = Api 'GET' '/exam-questions' $mgr $null
Add-Result '重复越权请求仍 403（不缓存放行）' ($mgrList2.status -eq 403) "status=$($mgrList2.status)"
$mgrCreate = Api 'POST' '/exam-questions' $mgr $singleBody
Add-Result '车间经理不能新增题目（403）' ($mgrCreate.status -eq 403) "status=$($mgrCreate.status)"

# ---------- 7. 权限外的读取路径：hr01 可读 ----------
$hrList = Api 'GET' '/exam-questions?pageSize=5' $hr $null
Add-Result 'hr01（exam:*）可读题库' ($hrList.ok -and $hrList.data.total -ge 9) "total=$($hrList.data.total)"

$unauth = Api 'GET' '/exam-questions' '' $null
Add-Result '未登录被拒（401）' ($unauth.status -eq 401) "status=$($unauth.status)"

Write-Host ''
Write-Host ("=== 结果：PASS {0} / FAIL {1} ===" -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }