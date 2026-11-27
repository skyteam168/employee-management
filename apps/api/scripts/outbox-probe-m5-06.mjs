// M5-06 core/outbox 临时探针：本地起 HTTP 接收端，实测入队 → 抢占 → 签名 → 成功/退避/死信，并验证载荷自检。
// 跑法：node --env-file=.env scripts/outbox-probe-m5-06.mjs   （用完删除）
import http from 'node:http';
import 'reflect-metadata';
import { PrismaClient } from '@prisma/client';
import { OutboxSecretService } from '../dist/core/outbox/outbox-secret.service.js';
import { OutboxDispatcher } from '../dist/core/outbox/outbox-dispatcher.service.js';
import {
  OutboxEnqueuer,
  assertPayloadHasNoSensitiveKey,
} from '../dist/core/outbox/outbox-enqueuer.service.js';
import { verifyWebhookSignature } from '../dist/core/outbox/outbox-signature.util.js';

const PORT = 41789;
const prisma = new PrismaClient();
const vault = new OutboxSecretService();
const dispatcher = new OutboxDispatcher(prisma, vault);
const enqueuer = new OutboxEnqueuer(dispatcher);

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

/** 接收端行为：ok=200 / err=500 / bad=400 */
let mode = 'ok';
let received = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => {
    body += c;
  });
  req.on('end', () => {
    received.push({ headers: req.headers, body });
    if (mode === 'ok') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"ok":true}');
    } else if (mode === 'err') {
      res.writeHead(500);
      res.end('boom');
    } else {
      res.writeHead(400);
      res.end('bad request');
    }
  });
});
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));

const created = [];

async function makeSubscription(label, eventTypes = ['exam.attempt.submitted']) {
  const plain = vault.generate();
  const row = await prisma.webhookSubscription.create({
    data: {
      name: `probe-${label}`,
      url: `http://127.0.0.1:${PORT}/hook`,
      secretCipher: vault.encrypt(plain),
      secretLast4: vault.last4(plain),
      eventTypes,
      status: 1,
    },
  });
  created.push(row.id);
  return { row, plain };
}

async function enqueueOne(aggregateId) {
  return prisma.$transaction((tx) =>
    enqueuer.enqueue(tx, {
      eventType: 'exam.attempt.submitted',
      aggregateId,
      payload: {
        attemptId: aggregateId,
        taskId: 'task-probe',
        taskName: '探针考试任务',
        employeeName: '探针员工',
        questionCount: 10,
        answeredCount: 10,
        submittedAt: new Date().toISOString(),
      },
    }),
  );
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  // ---------- 场景 1：2xx 成功 + 签名可验 ----------
  mode = 'ok';
  received = [];
  const s1 = await makeSubscription('ok');
  const e1 = await enqueueOne('11111111-1111-1111-1111-111111111111');
  check('W1 入队命中 1 个订阅', e1.deliveryCount === 1, `got ${e1.deliveryCount}`);
  check('W2 事件落库', !!(await prisma.outboxEvent.findUnique({ where: { id: e1.eventId } })));

  await sleep(300);
  await dispatcher.tick();
  await sleep(300);

  const d1 = await prisma.outboxDelivery.findFirst({
    where: { eventId: e1.eventId, subscriptionId: s1.row.id },
  });
  check('W3 投递成功状态', d1?.status === 'SUCCESS', `got ${d1?.status}`);
  check('W4 响应码 200', d1?.responseStatus === 200, `got ${d1?.responseStatus}`);
  check('W5 deliveredAt 已写', !!d1?.deliveredAt);
  check('W6 收到 1 次请求', received.length === 1, `got ${received.length}`);

  const hit = received[0];
  if (hit) {
    const sigOk = verifyWebhookSignature({
      secret: s1.plain,
      timestamp: hit.headers['x-flyknit-timestamp'],
      rawBody: hit.body,
      signature: hit.headers['x-flyknit-signature'] ?? '',
    });
    check('W7 HMAC-SHA256 验签通过', sigOk);
    check('W8 事件头正确', hit.headers['x-flyknit-event'] === 'exam.attempt.submitted');
    check('W9 event-id 与库一致', hit.headers['x-flyknit-event-id'] === e1.eventId);
    let envelope = {};
    try {
      envelope = JSON.parse(hit.body);
    } catch {
      /* 下面断言会失败 */
    }
    check(
      'W10 信封字段齐全',
      envelope.id === e1.eventId &&
        envelope.type === 'exam.attempt.submitted' &&
        envelope.attempt === 1 &&
        !!envelope.deliveryId,
    );
    check(
      'W11 载荷只含摘要字段',
      !!envelope.data?.attemptId && !('phone' in envelope.data) && !('idCard' in envelope.data),
    );
  }
  const subAfter = await prisma.webhookSubscription.findUnique({ where: { id: s1.row.id } });
  check(
    'W12 订阅 lastDeliveredAt/failureStreak 复位',
    !!subAfter?.lastDeliveredAt && subAfter?.failureStreak === 0,
  );

  // ---------- 场景 2：5xx → FAILED 退避 1min，再失败 → 5min ----------
  mode = 'err';
  received = [];
  const s2 = await makeSubscription('retry');
  const e2 = await enqueueOne('22222222-2222-2222-2222-222222222222');
  await sleep(300);
  await dispatcher.tick();
  await sleep(300);

  const d2a = await prisma.outboxDelivery.findFirst({
    where: { eventId: e2.eventId, subscriptionId: s2.row.id },
  });
  const delay1 = d2a?.nextRetryAt
    ? Math.round((d2a.nextRetryAt.getTime() - Date.now()) / 1000)
    : null;
  check('W13 5xx 落 FAILED', d2a?.status === 'FAILED', `got ${d2a?.status}`);
  check('W14 第一次退避约 60s', delay1 !== null && delay1 >= 30 && delay1 <= 90, `got ${delay1}s`);

  await prisma.outboxDelivery.update({
    where: { id: d2a.id },
    data: { nextRetryAt: new Date(Date.now() - 1000) },
  });
  await dispatcher.tick();
  await sleep(200);
  const d2b = await prisma.outboxDelivery.findUnique({ where: { id: d2a.id } });
  const delay2 = d2b?.nextRetryAt
    ? Math.round((d2b.nextRetryAt.getTime() - Date.now()) / 1000)
    : null;
  check('W15 第二次尝试计数 2', d2b?.attemptCount === 2, `got ${d2b?.attemptCount}`);
  check('W16 第二次退避约 300s', delay2 !== null && delay2 >= 240 && delay2 <= 330, `got ${delay2}s`);

  // ---------- 场景 3：4xx → DEAD ----------
  mode = 'bad';
  received = [];
  const s3 = await makeSubscription('dead');
  const e3 = await enqueueOne('33333333-3333-3333-3333-333333333333');
  await sleep(300);
  await dispatcher.tick();
  await sleep(300);
  const d3 = await prisma.outboxDelivery.findFirst({
    where: { eventId: e3.eventId, subscriptionId: s3.row.id },
  });
  check('W17 4xx 直接死信', d3?.status === 'DEAD', `got ${d3?.status}`);
  check('W18 死信无下次重试', d3?.nextRetryAt === null);
  check('W19 死信记录错误', (d3?.lastError ?? '').includes('HTTP 400'), `got ${d3?.lastError}`);

  // ---------- 场景 4：无人订阅仍写事件 ----------
  const e4 = await prisma.$transaction((tx) =>
    enqueuer.enqueue(tx, {
      eventType: 'appraisal.effective',
      aggregateId: '44444444-4444-4444-4444-444444444444',
      payload: { recordId: '44444444-4444-4444-4444-444444444444', employeeName: '探针员工', totalScore: 88 },
    }),
  );
  check('W20 无订阅时 deliveryCount=0', e4.deliveryCount === 0, `got ${e4.deliveryCount}`);
  check('W21 无订阅时事件仍落库', !!(await prisma.outboxEvent.findUnique({ where: { id: e4.eventId } })));

  // ---------- 场景 5：载荷敏感键自检 ----------
  let code = null;
  try {
    assertPayloadHasNoSensitiveKey({ employeeName: '张三', phone: '13800000000' });
  } catch (error) {
    code = error?.def?.code ?? error?.message;
  }
  check('W22 顶层敏感键被拦截(9114)', code === 9114, `got ${code}`);

  code = null;
  try {
    assertPayloadHasNoSensitiveKey({ list: [{ nested: { idCardNo: 'x' } }] });
  } catch (error) {
    code = error?.def?.code ?? error?.message;
  }
  check('W23 嵌套敏感键被拦截(9114)', code === 9114, `got ${code}`);

  code = null;
  try {
    assertPayloadHasNoSensitiveKey({ employeeNo: 'E0001', taskName: 'ok', attemptId: 'a1' });
  } catch (error) {
    code = error?.def?.code ?? error?.message;
  }
  check('W24 正常摘要字段不误伤', code === null, `got ${code}`);
} catch (error) {
  fail += 1;
  console.log('FATAL', error);
} finally {
  // 清理探针数据（只删本次创建的订阅与事件，级联删投递）
  const events = await prisma.outboxEvent.findMany({
    where: {
      aggregateId: {
        in: [
          '11111111-1111-1111-1111-111111111111',
          '22222222-2222-2222-2222-222222222222',
          '33333333-3333-3333-3333-333333333333',
          '44444444-4444-4444-4444-444444444444',
        ],
      },
    },
    select: { id: true },
  });
  await prisma.outboxEvent.deleteMany({ where: { id: { in: events.map((e) => e.id) } } });
  await prisma.webhookSubscription.deleteMany({ where: { id: { in: created } } });
  const left = await prisma.outboxDelivery.count({ where: { subscriptionId: { in: created } } });
  console.log(`清理：订阅 ${created.length}、事件 ${events.length}、残留投递 ${left}`);
  console.log(`RESULT ${pass} PASS / ${fail} FAIL`);
  server.close();
  await prisma.$disconnect();
  process.exit(fail === 0 ? 0 : 1);
}