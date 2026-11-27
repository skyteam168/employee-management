/**
 * M5-06 四个业务写入点探针（一次性联调用，跑完全部临时数据自动清理）。
 *
 * 用法（在 apps/api 下）：
 *   node --env-file=.env scripts/webhook-events-m5-06.mjs
 *
 * 覆盖：
 *   W1 交卷        exam-attempt.repository.markSubmitted        → exam.attempt.submitted
 *   W2 复核生效    appraisal-record.repository.transition(APPROVE) → appraisal.effective
 *   W3 员工编辑    employee.repository.updateWithVersion（离职跃迁）→ employee.resigned
 *   W4 评选发布    election-vote.repository.publishWithTerms      → election.result.published
 * 每项都验：事件落库、载荷键集合 ⊆ 方案第四节字段表、无敏感键、业务状态已变更；
 * 另起临时订阅 + 本机接收端，验证四类事件真实投递且签名可验（API 3200 的轮询器负责发送）。
 * 负例：重复交卷 / 非 APPROVE 流转 / 已在职状态重复保存 均不得重复发事件。
 */
import http from 'node:http';
import { createHmac } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import {
  OutboxEnqueuer,
  assertPayloadHasNoSensitiveKey,
} from '../dist/core/outbox/outbox-enqueuer.service.js';
import { OutboxSecretService } from '../dist/core/outbox/outbox-secret.service.js';
import { ExamAttemptRepository } from '../dist/modules/exam/exam-attempt.repository.js';
import { AppraisalRecordRepository } from '../dist/modules/appraisal/appraisal-record.repository.js';
import { EmployeeRepository } from '../dist/modules/employee/employee.repository.js';
import { ElectionVoteRepository } from '../dist/modules/election/election-vote.repository.js';

const TAG = `M506EVT-${Date.now()}`;
const NOW = new Date();
const SIGN_KEY = new OutboxSecretService().generate();
const EVENT_TYPES = [
  'exam.attempt.submitted',
  'appraisal.effective',
  'employee.resigned',
  'election.result.published',
];

/** 方案第四节字段表（严格白名单） */
const ALLOWED_KEYS = {
  'exam.attempt.submitted': [
    'attemptId', 'taskId', 'taskCode', 'taskName', 'employeeId', 'employeeNo', 'employeeName',
    'deptId', 'deptName', 'paperId', 'submittedAt', 'questionCount', 'answeredCount',
  ],
  'appraisal.effective': [
    'recordId', 'code', 'employeeId', 'employeeNo', 'employeeName', 'deptId', 'deptName',
    'templateId', 'templateName', 'periodStart', 'periodEnd', 'totalScore', 'gradeName', 'approvedAt',
  ],
  'employee.resigned': [
    'employeeId', 'employeeNo', 'employeeName', 'deptId', 'deptName', 'positionName',
    'employmentStatus', 'leaveDate',
  ],
  'election.result.published': [
    'electionId', 'code', 'name', 'publishedAt', 'termCount', 'electedTotal', 'elected',
  ],
};

const ELECTED_KEYS = ['employeeId', 'employeeNo', 'employeeName', 'deptId', 'teamId', 'termNo'];

const prisma = new PrismaClient();
const vault = new OutboxSecretService();
// 探针只需要 enqueue 的落库与扇出，kick() 交给 3200 的轮询器，故 stub 掉
const outbox = new OutboxEnqueuer({ kick() {} });
const examRepo = new ExamAttemptRepository(prisma, outbox);
const appraisalRepo = new AppraisalRecordRepository(prisma, outbox);
const employeeRepo = new EmployeeRepository(prisma, outbox);
const electionRepo = new ElectionVoteRepository(prisma, outbox);

let pass = 0;
let fail = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS  ${name}`);
  } else {
    fail += 1;
    failures.push(`${name}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const created = { eventIds: [], attemptId: null, recordIds: [], electionId: null, employeeId: null, subId: null };

async function main() {
  // ---------------------------------------------------------------- 接收端
  const received = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      const ts = String(req.headers['x-flyknit-timestamp'] ?? '');
      const sig = String(req.headers['x-flyknit-signature'] ?? '');
      const expected = createHmac('sha256', SIGN_KEY).update(`${ts}.${raw}`, 'utf8').digest('hex');
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        body = {};
      }
      received.push({
        event: String(req.headers['x-flyknit-event'] ?? ''),
        eventId: String(req.headers['x-flyknit-event-id'] ?? ''),
        signatureOk: sig === `sha256=${expected}`,
        body,
      });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  console.log(`接收端 http://127.0.0.1:${port}/hook`);

  // ---------------------------------------------------------------- 订阅 + 基础数据
  const sub = await prisma.webhookSubscription.create({
    data: {
      name: `探针订阅 ${TAG}`,
      url: `http://127.0.0.1:${port}/hook`,
      secretCipher: vault.encrypt(SIGN_KEY),
      secretLast4: SIGN_KEY.slice(-4),
      eventTypes: EVENT_TYPES,
      status: 1,
      description: 'M5-06 四类业务事件探针（自动创建/清理）',
    },
  });
  created.subId = sub.id;

  const dept =
    (await prisma.dept.findFirst({ where: { deletedAt: null, type: 'TEAM' }, select: { id: true, nameZh: true } })) ??
    (await prisma.dept.findFirst({ where: { deletedAt: null }, select: { id: true, nameZh: true } }));
  if (!dept) throw new Error('库里没有部门，无法建临时员工');

  const employee = await prisma.employee.create({
    data: {
      employeeNo: `${TAG}-E1`,
      nameVi: 'Nguyen Van Probe',
      displayName: `探针员工 ${TAG}`,
      deptId: dept.id,
      positionName: '探针岗位',
      hireDate: new Date('2020-01-01'),
    },
    select: { id: true, employeeNo: true },
  });
  created.employeeId = employee.id;

  // ---------------------------------------------------------------- W1 交卷
  const anyAttempt = await prisma.examAttempt.findFirst({ select: { taskId: true, paperId: true } });
  const task = anyAttempt
    ? { id: anyAttempt.taskId }
    : await prisma.examTask.findFirst({ select: { id: true } });
  const paper =
    anyAttempt
      ? { id: anyAttempt.paperId }
      : (await prisma.examPaper.findFirst({
          where: { questions: { some: {} } },
          select: { id: true },
        })) ?? (await prisma.examPaper.findFirst({ select: { id: true } }));

  if (task && paper) {
    const attempt = await prisma.examAttempt.create({
      data: {
        taskId: task.id,
        paperId: paper.id,
        employeeId: employee.id,
        attemptNo: 1,
        status: 'IN_PROGRESS',
        startedAt: NOW,
        deadlineAt: new Date(NOW.getTime() + 3_600_000),
        answeredCount: 2,
      },
      select: { id: true },
    });
    created.attemptId = attempt.id;

    const first = await examRepo.markSubmitted(attempt.id, NOW);
    const event1 = await findEvent('exam.attempt.submitted', attempt.id);
    if (event1) created.eventIds.push(event1.id);
    check('W1 交卷：状态置 SUBMITTED 且事件落库', first === true && !!event1);
    checkPayload('W1 交卷载荷合规', 'exam.attempt.submitted', event1);

    const again = await examRepo.markSubmitted(attempt.id, NOW);
    const dupCount = await prisma.outboxEvent.count({
      where: { eventType: 'exam.attempt.submitted', aggregateId: attempt.id },
    });
    check('W1 负例：重复交卷不重复发事件', again === false && dupCount === 1, `count=${dupCount}`);

    const row = await prisma.examAttempt.findUnique({
      where: { id: attempt.id },
      select: { status: true, submittedAt: true },
    });
    check('W1 业务状态已变更', row?.status === 'SUBMITTED' && !!row?.submittedAt, JSON.stringify(row));
  } else {
    check('W1 交卷（缺少 exam 基础数据，SKIP）', true, 'skipped');
  }

  // ---------------------------------------------------------------- W2 复核生效
  const template = await prisma.appraisalTemplate.findFirst({
    select: { id: true, code: true, nameZh: true, nameVi: true },
  });
  if (template) {
    const recordData = (code) => ({
      code,
      employeeId: employee.id,
      deptId: dept.id,
      templateId: template.id,
      templateCode: template.code,
      templateNameZh: template.nameZh,
      templateNameVi: template.nameVi,
      periodStart: new Date('2026-01-01'),
      periodEnd: new Date('2026-01-31'),
      totalScore: 88.5,
      maxScore: 100,
      gradeLevel: 'A',
      gradeNameZh: 'A',
      gradeNameVi: 'A',
      status: 'SUBMITTED',
      submittedAt: NOW,
    });
    const record = await prisma.appraisalRecord.create({
      data: recordData(`${TAG}-AR1`),
      select: { id: true, version: true },
    });
    created.recordIds.push(record.id);

    const approved = await appraisalRepo.transition(
      record.id,
      record.version,
      { status: 'APPROVED', reviewedAt: NOW, reviewerName: '探针复核人' },
      { type: 'APPROVE', fromStatus: 'SUBMITTED', toStatus: 'APPROVED', actorName: '探针复核人' },
    );
    const event2 = await findEvent('appraisal.effective', record.id);
    if (event2) created.eventIds.push(event2.id);
    check('W2 复核生效：APPROVE 落库并写事件', !!approved && !!event2);
    checkPayload('W2 复核载荷合规', 'appraisal.effective', event2);

    // 负例：非 APPROVE 流转不发事件
    const record2 = await prisma.appraisalRecord.create({
      data: recordData(`${TAG}-AR2`),
      select: { id: true, version: true },
    });
    created.recordIds.push(record2.id);
    await appraisalRepo.transition(
      record2.id,
      record2.version,
      { status: 'REJECTED', reviewedAt: NOW },
      { type: 'REJECT', fromStatus: 'SUBMITTED', toStatus: 'REJECTED' },
    );
    const rejectEvents = await prisma.outboxEvent.count({
      where: { eventType: 'appraisal.effective', aggregateId: record2.id },
    });
    check('W2 负例：REJECT 不发 appraisal.effective', rejectEvents === 0, `count=${rejectEvents}`);
  } else {
    check('W2 复核生效（缺少考核模板，SKIP）', true, 'skipped');
  }

  // ---------------------------------------------------------------- W3 员工编辑（离职跃迁）
  const before = await prisma.employee.findUnique({
    where: { id: employee.id },
    select: { version: true, employmentStatus: true },
  });
  const affected = await employeeRepo.updateWithVersion(employee.id, before.version, {
    employmentStatus: 'RESIGNED',
    leaveDate: new Date('2026-11-27'),
    resignReason: '探针测试',
  });
  const event3 = await findEvent('employee.resigned', employee.id);
  if (event3) created.eventIds.push(event3.id);
  check('W3 员工编辑：离职跃迁写事件', affected === 1 && !!event3, `affected=${affected}`);
  checkPayload('W3 离职载荷合规', 'employee.resigned', event3);

  const after = await prisma.employee.findUnique({
    where: { id: employee.id },
    select: { version: true },
  });
  await employeeRepo.updateWithVersion(employee.id, after.version, {
    note: '重复保存在职状态',
    employmentStatus: 'RESIGNED',
  });
  const resignCount = await prisma.outboxEvent.count({
    where: { eventType: 'employee.resigned', aggregateId: employee.id },
  });
  check('W3 负例：已是 RESIGNED 再保存不发事件', resignCount === 1, `count=${resignCount}`);

  // ---------------------------------------------------------------- W4 评选发布
  const election = await prisma.election.create({
    data: {
      code: `${TAG}-EL`,
      nameZh: `探针评选 ${TAG}`,
      nameVi: `Bau chon thu ${TAG}`,
      year: 2026,
      baseDate: new Date('2026-01-01'),
      status: 'CLOSED',
      scoredAt: NOW,
    },
    select: { id: true, code: true, nameZh: true },
  });
  created.electionId = election.id;

  await electionRepo.publishWithTerms(
    election.id,
    {
      status: 'PUBLISHED',
      publishStartAt: NOW,
      publishEndAt: new Date(NOW.getTime() + 7 * 86_400_000),
      publishedAt: NOW,
      publishedBy: null,
    },
    [],
    {
      electionId: election.id,
      code: election.code,
      name: election.nameZh,
      publishedAt: NOW.toISOString(),
      termCount: 0,
      electedTotal: 0,
      elected: [],
    },
    NOW,
  );
  const event4 = await findEvent('election.result.published', election.id);
  if (event4) created.eventIds.push(event4.id);
  const electionRow = await prisma.election.findUnique({
    where: { id: election.id },
    select: { status: true, publishedAt: true },
  });
  check(
    'W4 评选发布：同事务置 PUBLISHED 并写事件',
    !!event4 && electionRow?.status === 'PUBLISHED' && !!electionRow?.publishedAt,
  );
  checkPayload('W4 发布载荷合规', 'election.result.published', event4);

  // ---------------------------------------------------------------- 扇出与签名投递
  const deliveryCount = await prisma.outboxDelivery.count({
    where: { eventId: { in: created.eventIds } },
  });
  check('订阅扇出：4 条事件各 1 条投递', deliveryCount === 4, `deliveries=${deliveryCount}`);

  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline && received.length < 4) await sleep(500);
  const gotTypes = new Set(received.map((item) => item.event));
  check(
    'HTTP 投递：四类事件真实送达本机接收端',
    EVENT_TYPES.every((type) => gotTypes.has(type)),
    `received=${[...gotTypes].join(',') || 'none'}`,
  );
  check(
    '签名校验：全部 sha256=HMAC(timestamp.body) 通过',
    received.length > 0 && received.every((item) => item.signatureOk),
    `count=${received.length}`,
  );
  const successCount = await prisma.outboxDelivery.count({
    where: { eventId: { in: created.eventIds }, status: 'SUCCESS' },
  });
  check('投递状态 SUCCESS', successCount === 4, `success=${successCount}`);

  // ---------------------------------------------------------------- 清理
  await prisma.outboxDelivery.deleteMany({ where: { eventId: { in: created.eventIds } } });
  await prisma.outboxEvent.deleteMany({ where: { id: { in: created.eventIds } } });
  await prisma.webhookSubscription.delete({ where: { id: created.subId } });
  for (const recordId of created.recordIds) {
    await prisma.appraisalEvent.deleteMany({ where: { recordId } });
    await prisma.appraisalScore.deleteMany({ where: { recordId } });
    await prisma.appraisalRecord.deleteMany({ where: { id: recordId } });
  }
  if (created.attemptId) {
    await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: created.attemptId } });
    await prisma.examAttempt.deleteMany({ where: { id: created.attemptId } });
  }
  await prisma.electionTerm.deleteMany({ where: { electionId: created.electionId } });
  await prisma.election.deleteMany({ where: { id: created.electionId } });
  await prisma.employee.deleteMany({ where: { id: created.employeeId } });

  const leftovers = {
    events: await prisma.outboxEvent.count({ where: { id: { in: created.eventIds } } }),
    subs: await prisma.webhookSubscription.count({ where: { id: created.subId } }),
    employees: await prisma.employee.count({ where: { id: created.employeeId } }),
  };
  check(
    '清理：临时事件/订阅/员工已删除',
    Object.values(leftovers).every((n) => n === 0),
    JSON.stringify(leftovers),
  );

  server.close();
}

async function findEvent(eventType, aggregateId) {
  return prisma.outboxEvent.findFirst({
    where: { eventType, aggregateId },
    select: { id: true, eventType: true, aggregateType: true, payload: true, occurredAt: true },
  });
}

function checkPayload(name, eventType, event) {
  if (!event) {
    check(name, false, '事件缺失');
    return;
  }
  const payload = event.payload ?? {};
  const keys = Object.keys(payload);
  const allowed = ALLOWED_KEYS[eventType];
  const extra = keys.filter((key) => !allowed.includes(key));
  const missing = allowed.filter((key) => !(key in payload));
  check(`${name}（字段集合 = 方案第四节）`, extra.length === 0 && missing.length === 0,
    `extra=${extra.join(',') || '无'} missing=${missing.join(',') || '无'}`);

  let sensitiveOk = true;
  let reason = '';
  try {
    assertPayloadHasNoSensitiveKey(payload);
  } catch (error) {
    sensitiveOk = false;
    reason = error.message;
  }
  if (eventType === 'election.result.published' && Array.isArray(payload.elected)) {
    const badElected = payload.elected
      .flatMap((item) => Object.keys(item))
      .filter((key) => !ELECTED_KEYS.includes(key));
    if (badElected.length > 0) {
      sensitiveOk = false;
      reason = `elected[] 多出字段 ${badElected.join(',')}`;
    }
  }
  check(`${name}（无敏感键）`, sensitiveOk, reason);
}

main()
  .catch((error) => {
    fail += 1;
    failures.push(`异常：${error?.message ?? error}`);
    console.error(error);
  })
  .finally(async () => {
    await prisma.$disconnect();
    console.log(`\n===== M5-06 写入点探针：${pass} PASS / ${fail} FAIL =====`);
    if (failures.length > 0) console.log(failures.map((item) => `- ${item}`).join('\n'));
    process.exit(fail === 0 ? 0 : 1);
  });