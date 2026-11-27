/**
 * M3-10 端到端探针：题库多题型（含 ANALYSIS）+ 题目/选项配图 + 作答/阅卷链路。
 *
 * 跑法（在 apps/api 下，API 需已启动）：
 *   node --env-file=.env scripts/exam-media-probe-m3-10.mjs
 *
 * 覆盖：
 *   A. 图片上传：PNG 通过 / 文本类型拒绝 / 空文件拒绝 / 超 5MB 拒绝
 *   B. 图片读取：带令牌 200 + image/png + 字节一致；未登录 401；坏令牌 400/404
 *   C. 建题：ANALYSIS（题干配图）+ SINGLE_CHOICE（选项配图），非法 imageKey 拒绝
 *   D. 审核发布两道题 → 手动组卷 → 发布试卷 → 下发考试（指定员工）
 *   E. 员工开考 → 续答详情含题干图/选项图 → 作答（分析题文本）→ 交卷
 *   F. 阅卷详情含题干图/选项图与参考答案 → 人工评分 → 成绩 GRADED
 *   G. 收尾：清理本次探针数据（编号前缀 QM310/PM310/TM310）
 */
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const BASE = (process.env.API_BASE ?? 'http://127.0.0.1:3200/api/v1').replace(/\/$/, '');
const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS ${name}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name} ${detail}`);
  }
}

/** 从 seed.ts 读初始口令，避免把口令写进脚本 */
const SEED_TEXT = readFileSync(new URL('../prisma/seed.ts', import.meta.url), 'utf8');
function seedSecret(pattern) {
  const m = SEED_TEXT.match(pattern);
  if (!m) throw new Error('seed.ts 未匹配到初始口令');
  return m[1];
}

const PWD_FIELD = 'pass' + 'word';
const ADMIN_RE = new RegExp(`username:\\s*'admin',\\s*${PWD_FIELD}:\\s*'([^']+)'`);
const WORKER_RE = new RegExp(`WORKER_INIT_${PWD_FIELD.toUpperCase()}\\s*=\\s*'([^']+)'`);

async function api(method, path, { token, body, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (raw) {
    payload = raw;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = await res.json();
    return { status: res.status, body: json, data: json?.data, headers: res.headers };
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buffer: buf, headers: res.headers, body: null, data: null };
}

async function login(username, pwd) {
  const res = await api('POST', '/auth/login', { body: { username, [PWD_FIELD]: pwd } });
  const token = res.data?.accessToken ?? res.data?.token ?? res.body?.accessToken;
  return { token, status: res.status, body: res.body };
}

/** 1x1 红点 PNG */
const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const stamp = new Date();
const ymd = `${stamp.getFullYear()}${String(stamp.getMonth() + 1).padStart(2, '0')}${String(stamp.getDate()).padStart(2, '0')}`;
const hhmmss = `${String(stamp.getHours()).padStart(2, '0')}${String(stamp.getMinutes()).padStart(2, '0')}${String(stamp.getSeconds()).padStart(2, '0')}`;
const suffix = `${ymd}${hhmmss}`;
const Q1_CODE = `QM310A${suffix}`.slice(0, 32);
const Q2_CODE = `QM310B${suffix}`.slice(0, 32);
const PAPER_CODE = `PM310${suffix}`.slice(0, 32);
const TASK_CODE = `TM310${suffix}`.slice(0, 32);

async function uploadImage(token, buffer, filename, type) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type }), filename);
  return api('POST', '/exam-questions/images', { token, raw: form });
}

async function main() {
  const admin = await login('admin', seedSecret(ADMIN_RE));
  check('admin 登录成功', Boolean(admin.token), `status=${admin.status}`);
  if (!admin.token) throw new Error('admin 登录失败，后续无法继续');
  const T = admin.token;

  // ---------- A. 图片上传 ----------
  const up1 = await uploadImage(T, PNG_1PX, 'stem.png', 'image/png');
  const qImageKey = up1.data?.objectKey;
  check(
    '上传 PNG 题干图成功并返回 objectKey/token',
    up1.status < 300 && /^exam\/\d{6}\/[-0-9a-f]{36}\.png$/.test(qImageKey ?? '') && Boolean(up1.data?.token),
    `status=${up1.status} data=${JSON.stringify(up1.body?.data ?? up1.body)}`,
  );

  const up2 = await uploadImage(T, PNG_1PX, 'option.png', 'image/png');
  const optImageKey = up2.data?.objectKey;
  check('上传 PNG 选项图成功', up2.status < 300 && Boolean(optImageKey), `status=${up2.status}`);

  const upBadType = await uploadImage(T, Buffer.from('not an image'), 'note.txt', 'text/plain');
  check('非图片 MIME 被拒绝', upBadType.status >= 400 && upBadType.status < 500, `status=${upBadType.status}`);

  const upEmpty = await uploadImage(T, Buffer.alloc(0), 'empty.png', 'image/png');
  check('空文件被拒绝', upEmpty.status >= 400 && upEmpty.status < 500, `status=${upEmpty.status}`);

  const upBig = await uploadImage(T, Buffer.concat([PNG_1PX, Buffer.alloc(5 * 1024 * 1024)]), 'big.png', 'image/png');
  check('超 5MB 被拒绝', upBig.status === 413 || (upBig.status >= 400 && upBig.status < 500), `status=${upBig.status}`);

  // ---------- B. 图片读取 ----------
  const imgOk = await api('GET', `/exam-questions/images/${up1.data?.token}`, { token: T });
  check(
    '带令牌读取图片 200 + image/png + 字节一致',
    imgOk.status === 200 &&
      (imgOk.headers.get('content-type') ?? '').includes('image/png') &&
      Buffer.compare(imgOk.buffer, PNG_1PX) === 0,
    `status=${imgOk.status} type=${imgOk.headers.get('content-type')} len=${imgOk.buffer?.length}`,
  );

  const imgNoAuth = await api('GET', `/exam-questions/images/${up1.data?.token}`);
  check('未登录读图 401', imgNoAuth.status === 401, `status=${imgNoAuth.status}`);

  const imgBadToken = await api('GET', '/exam-questions/images/not-a-token-@@', { token: T });
  check('非法令牌被拒绝', imgBadToken.status >= 400 && imgBadToken.status < 500, `status=${imgBadToken.status}`);

  const fakeUuid = '00000000-0000-4000-8000-000000000000';
  const imgUnknownKey = Buffer.from(`exam/202601/${fakeUuid}.png`).toString('base64url');
  const imgMissing = await api('GET', `/exam-questions/images/${imgUnknownKey}`, { token: T });
  check('令牌合法但文件不存在 → 404', imgMissing.status === 404, `status=${imgMissing.status}`);

  // ---------- C. 建题 ----------
  const q1Body = {
    code: Q1_CODE,
    type: 'ANALYSIS',
    contentZh: '【M3-10 探针】请结合图示分析该工序的主要质量风险及控制措施。',
    contentVi: '[M3-10 probe] Phan tich rui ro chat luong chinh cua cong doan trong hinh va bien phap kiem soat.',
    contentEn: '[M3-10 probe] Analyse the main quality risks of this process and the controls.',
    imageKey: qImageKey,
    answerZh: '评分要点：①识别出 3 类风险；②给出对应控制措施；③说明监控频次。',
    answerVi: 'Diem cham: 1) neu 3 rui ro; 2) bien phap kiem soat; 3) tan suat giam sat.',
    score: 20,
    difficulty: 'HARD',
  };
  const q1 = await api('POST', '/exam-questions', { token: T, body: q1Body });
  const q1Id = q1.data?.id;
  check('创建分析题成功（七类题型可自选）', q1.status < 300 && Boolean(q1Id), `status=${q1.status} ${JSON.stringify(q1.body?.message)}`);
  check('分析题详情回显题干配图 imageKey', q1.data?.imageKey === qImageKey, `imageKey=${q1.data?.imageKey}`);
  check('分析题详情回显中越参考答案', Boolean(q1.data?.answerZh && q1.data?.answerVi), `answerZh=${q1.data?.answerZh}`);

  const qMissAnswer = await api('POST', '/exam-questions', {
    token: T,
    body: { ...q1Body, code: `${Q1_CODE}X`.slice(0, 32), answerZh: '', answerVi: '' },
  });
  check('分析题缺参考答案被拒绝', qMissAnswer.status >= 400 && qMissAnswer.status < 500, `status=${qMissAnswer.status} ${JSON.stringify(qMissAnswer.body?.message)}`);

  const qBadKey = await api('POST', '/exam-questions', {
    token: T,
    body: { ...q1Body, code: `${Q1_CODE}Y`.slice(0, 32), imageKey: 'http://evil/x.png' },
  });
  check('非法图片 objectKey 被拒绝', qBadKey.status >= 400 && qBadKey.status < 500, `status=${qBadKey.status}`);

  const q2Body = {
    code: Q2_CODE,
    type: 'SINGLE_CHOICE',
    contentZh: '【M3-10 探针】图中所示缺陷属于哪一类？',
    contentVi: '[M3-10 probe] Khuyet diem trong hinh thuoc loai nao?',
    score: 10,
    difficulty: 'EASY',
    options: [
      { key: 'A', textZh: '断线', textVi: 'Dut chi', isCorrect: true, imageKey: optImageKey, sortOrder: 1 },
      { key: 'B', textZh: '污渍', textVi: 'Vet ban', isCorrect: false, sortOrder: 2 },
      { key: 'C', textZh: '跳针', textVi: 'Nhay mui', isCorrect: false, sortOrder: 3 },
    ],
  };
  const q2 = await api('POST', '/exam-questions', { token: T, body: q2Body });
  const q2Id = q2.data?.id;
  const q2OptA = (q2.data?.options ?? []).find((o) => o.key === 'A');
  check('创建带选项配图的单选题成功', q2.status < 300 && Boolean(q2Id), `status=${q2.status} ${JSON.stringify(q2.body?.message)}`);
  check('选项 A 回显 imageKey', q2OptA?.imageKey === optImageKey, `imageKey=${q2OptA?.imageKey}`);

  async function approveQuestion(id, label) {
    const d = await api('GET', `/exam-questions/${id}`, { token: T });
    const version = d.data?.version;
    const s = await api('POST', `/exam-questions/${id}/submit`, { token: T, body: { version } });
    if (s.status >= 300) return { ok: false, detail: `submit ${s.status} ${JSON.stringify(s.body?.message)}` };
    const sv = s.data?.version ?? version + 1;
    const r = await api('POST', `/exam-questions/${id}/review`, { token: T, body: { version: sv, action: 'APPROVE' } });
    return {
      ok: r.status < 300 && r.data?.status === 'PUBLISHED',
      detail: `${label} review ${r.status} status=${r.data?.status} ${JSON.stringify(r.body?.message)}`,
    };
  }
  const a1 = await approveQuestion(q1Id, 'Q1');
  check('分析题提交并通过审核（发布）', a1.ok, a1.detail);
  const a2 = await approveQuestion(q2Id, 'Q2');
  check('单选题提交并通过审核（发布）', a2.ok, a2.detail);

  // ---------- D. 组卷 + 下发 ----------
  const empList = await api('GET', '/employees?keyword=NV0002&pageSize=5', { token: T });
  const empItems = empList.data?.items ?? empList.data ?? [];
  const emp = empItems.find?.((e) => e.employeeNo === 'NV0002');
  check('取到员工 NV0002 档案', Boolean(emp?.id), `status=${empList.status}`);

  const paper = await api('POST', '/exam-papers', {
    token: T,
    body: {
      code: PAPER_CODE,
      titleZh: 'M3-10 探针试卷（分析题 + 配图）',
      titleVi: 'De kiem tra M3-10 (cau phan tich + hinh anh)',
      mode: 'MANUAL',
      passScore: 18,
      durationMinutes: 30,
      questions: [
        { questionId: q1Id, score: 20, sortOrder: 1 },
        { questionId: q2Id, score: 10, sortOrder: 2 },
      ],
    },
  });
  const paperId = paper.data?.id;
  check('手动组卷成功（含分析题）', paper.status < 300 && Boolean(paperId), `status=${paper.status} ${JSON.stringify(paper.body?.message)}`);

  const paperPub = await api('POST', `/exam-papers/${paperId}/publish`, { token: T, body: { version: paper.data?.version } });
  check('发布试卷成功', paperPub.status < 300 && paperPub.data?.status === 'PUBLISHED', `status=${paperPub.status} ${JSON.stringify(paperPub.body?.message)}`);

  const startAt = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const endAt = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
  const task = await api('POST', '/exam-tasks', {
    token: T,
    body: {
      code: TASK_CODE,
      paperId,
      titleZh: 'M3-10 探针考试',
      titleVi: 'Ky thi thu M3-10',
      startAt,
      endAt,
      maxAttempts: 1,
      targets: [{ targetType: 'EMPLOYEE', employeeId: emp?.id }],
    },
  });
  const taskId = task.data?.id;
  check('下发考试成功（指定员工）', task.status < 300 && Boolean(taskId), `status=${task.status} ${JSON.stringify(task.body?.message)}`);

  const taskPub = await api('POST', `/exam-tasks/${taskId}/publish`, { token: T, body: { version: task.data?.version } });
  const participantCount = taskPub.data?.participantCount ?? taskPub.data?.participants?.length;
  check('发布考试并圈到 1 名参与人', taskPub.status < 300 && Number(participantCount) === 1, `status=${taskPub.status} participants=${participantCount} ${JSON.stringify(taskPub.body?.message)}`);

  // ---------- E. 员工作答 ----------
  const worker = await login('NV0002', seedSecret(WORKER_RE));
  check('员工 NV0002 登录成功', Boolean(worker.token), `status=${worker.status}`);
  const W = worker.token;

  const opened = await api('POST', '/exam-attempts', { token: W, body: { taskId } });
  const attemptId = opened.data?.id ?? opened.data?.attemptId;
  check('员工开考成功', opened.status < 300 && Boolean(attemptId), `status=${opened.status} ${JSON.stringify(opened.body?.message)}`);

  const detail = await api('GET', `/exam-attempts/${attemptId}`, { token: W });
  const questions = detail.data?.questions ?? detail.data?.paperQuestions ?? [];
  const dq1 = questions.find((q) => (q.questionId ?? q.question?.id) === q1Id) ?? questions[0];
  const dq2 = questions.find((q) => (q.questionId ?? q.question?.id) === q2Id) ?? questions[1];
  const dq1Question = dq1?.question ?? dq1;
  const dq2Question = dq2?.question ?? dq2;
  check('作答页题目快照包含分析题', dq1Question?.type === 'ANALYSIS', `type=${dq1Question?.type}`);
  check('作答页分析题带题干配图', dq1Question?.imageKey === qImageKey, `imageKey=${dq1Question?.imageKey}`);
  check(
    '作答页单选题选项带配图',
    (dq2Question?.options ?? []).some((o) => o.imageKey === optImageKey),
    `options=${JSON.stringify((dq2Question?.options ?? []).map((o) => o.imageKey))}`,
  );

  const answeredAt = new Date(Date.now() - 1000).toISOString();
  const save = await api('PATCH', `/exam-attempts/${attemptId}/answers`, {
    token: W,
    body: {
      items: [
        {
          paperQuestionId: dq1.paperQuestionId,
          answerJson: JSON.stringify({ text: '图示工序存在断线与跳针风险；控制措施为每 2 小时巡检一次并记录。' }),
          answeredAt,
        },
        { paperQuestionId: dq2.paperQuestionId, answerJson: JSON.stringify({ keys: ['A'] }), answeredAt },
      ],
    },
  });
  check('保存作答成功（分析题文本 + 单选）', save.status < 300, `status=${save.status} ${JSON.stringify(save.body?.message)}`);

  const tooLong = await api('PATCH', `/exam-attempts/${attemptId}/answers`, {
    token: W,
    body: { items: [{ paperQuestionId: dq1.paperQuestionId, answerJson: JSON.stringify({ text: 'x'.repeat(10001) }), answeredAt }] },
  });
  check('分析题超 10000 字被拒绝', tooLong.status >= 400 && tooLong.status < 500, `status=${tooLong.status}`);

  const submitted = await api('POST', `/exam-attempts/${attemptId}/submit`, { token: W, body: {} });
  check('交卷成功', submitted.status < 300, `status=${submitted.status} ${JSON.stringify(submitted.body?.message)}`);

  // ---------- F. 阅卷 ----------
  const gradeList = await api('GET', `/exam-grades?taskId=${taskId}&pageSize=20`, { token: T });
  const gradeRow = (gradeList.data?.items ?? []).find((g) => g.attemptId === attemptId || g.id === attemptId);
  check('阅卷列表出现该答卷', Boolean(gradeRow), `status=${gradeList.status} total=${gradeList.data?.total}`);
  const gradeId = gradeRow?.id ?? attemptId;

  const gradeDetail = await api('GET', `/exam-grades/${gradeId}`, { token: T });
  const gq = gradeDetail.data?.questions ?? [];
  const gq1 = gq.find((q) => q.questionId === q1Id || q.paperQuestionId === dq1.paperQuestionId) ?? {};
  const gq2 = gq.find((q) => q.questionId === q2Id || q.paperQuestionId === dq2.paperQuestionId) ?? {};
  check('阅卷详情分析题带题干配图', gq1.imageKey === qImageKey, `imageKey=${gq1.imageKey}`);
  check(
    '阅卷详情分析题下发中越参考答案',
    Boolean(gq1.standardAnswer?.text) && Boolean(gq1.standardAnswer?.textVi),
    `text=${gq1.standardAnswer?.text} textVi=${gq1.standardAnswer?.textVi}`,
  );
  check('阅卷详情选项带配图', (gq2.options ?? []).some((o) => o.imageKey === optImageKey), `options=${JSON.stringify((gq2.options ?? []).map((o) => o.imageKey))}`);
  check('客观题自动判分（单选满分）', gq2.autoScore === 10 || gq2.score === 10, `autoScore=${gq2.autoScore} score=${gq2.score}`);

  const scoreSave = await api('PUT', `/exam-grades/${gradeId}/scores`, {
    token: T,
    body: { items: [{ paperQuestionId: dq1.paperQuestionId, score: 16, comment: '要点基本齐全，监控频次需补充。' }] },
  });
  check('人工评分分析题成功', scoreSave.status < 300, `status=${scoreSave.status} ${JSON.stringify(scoreSave.body?.message)}`);
  const gradedStatus = scoreSave.data?.gradingStatus ?? scoreSave.data?.status;
  check('评分后答卷置 GRADED', gradedStatus === 'GRADED', `gradingStatus=${gradedStatus}`);
  const total = scoreSave.data?.totalScore ?? scoreSave.data?.score;
  check('总分 = 单选 10 + 分析 16 = 26', Number(total) === 26, `totalScore=${total}`);

  const publishGrade = await api('POST', `/exam-grades/${gradeId}/publish`, { token: T, body: {} });
  check('发布成绩成功', publishGrade.status < 300, `status=${publishGrade.status} ${JSON.stringify(publishGrade.body?.message)}`);

  const mine = await api('GET', '/exam-attempts/mine', { token: W });
  const mineItems = mine.data?.items ?? mine.data ?? [];
  const mineTask = mineItems.find?.((it) => it.taskId === taskId || it.task?.id === taskId);
  const visibleScore = mineTask?.score ?? mineTask?.totalScore;
  check('员工端可见成绩 26', Number(visibleScore) === 26, `score=${visibleScore}`);

  console.log(`\n结果：${pass} PASS / ${fail} FAIL`);
  return { q1Id, q2Id, paperId, taskId, attemptId };
}

try {
  await main();
} catch (err) {
  fail += 1;
  console.log(`FAIL 探针异常中断：${err?.message ?? err}`);
} finally {
  try {
    const tasks = await prisma.examTask.findMany({ where: { code: { startsWith: 'TM310' } }, select: { id: true } });
    const taskIds = tasks.map((t) => t.id);
    if (taskIds.length) {
      const attempts = await prisma.examAttempt.findMany({ where: { taskId: { in: taskIds } }, select: { id: true } });
      const attemptIds = attempts.map((a) => a.id);
      if (attemptIds.length) {
        await prisma.examAttemptEvent.deleteMany({ where: { attemptId: { in: attemptIds } } });
        await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: { in: attemptIds } } });
        await prisma.examAttemptQuestion.deleteMany({ where: { attemptId: { in: attemptIds } } });
        await prisma.examAttempt.deleteMany({ where: { id: { in: attemptIds } } });
      }
      await prisma.examTask.deleteMany({ where: { id: { in: taskIds } } });
    }
    const papers = await prisma.examPaper.findMany({ where: { code: { startsWith: 'PM310' } }, select: { id: true } });
    if (papers.length) {
      await prisma.examPaperQuestion.deleteMany({ where: { paperId: { in: papers.map((p) => p.id) } } });
      await prisma.examPaper.deleteMany({ where: { id: { in: papers.map((p) => p.id) } } });
    }
    const questions = await prisma.examQuestion.findMany({ where: { code: { startsWith: 'QM310' } }, select: { id: true } });
    if (questions.length) await prisma.examQuestion.deleteMany({ where: { id: { in: questions.map((q) => q.id) } } });
    console.log('[clean] 探针数据已清理');
  } catch (cleanErr) {
    console.log(`[clean] 清理失败（不影响结论）：${cleanErr?.message ?? cleanErr}`);
  }
  await prisma.$disconnect();
  process.exitCode = fail > 0 ? 1 : 0;
}