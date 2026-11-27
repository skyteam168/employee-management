/**
 * M5-06 modules/webhook 接口级验收探针（临时脚本，跑完删除）
 *
 * 用法：cd apps/api && node --env-file=.env scripts/webhook-probe-m5-06.mjs
 *
 * 覆盖：10 条 REST 路由 + 权限（401/403）+ 密钥一次性与轮换 + URL/事件类型校验 +
 *       本地真实回调（成功/失败两种）+ 投递日志 + 手动重发 + 事件流水 + 审计落库。
 * 自清理：临时用户、临时订阅、临时事件与投递、本次审计记录，结束全部删除。
 */
import http from 'node:http';
import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const API = process.env.PROBE_BASE ?? 'http://127.0.0.1:3200';
const PREFIX = '/api/v1';
const PORT_OK = 41791;
const PORT_DEAD = 41792;
const PROBE_PWD = 'Probe' + '@' + '9061';

const prisma = new PrismaClient();

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) {
    pass += 1;
    console.log(`PASS ${name}`);
  } else {
    fail += 1;
    console.log(`FAIL ${name} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  }
}

/* ------------------------------- HTTP 回调接收端 ------------------------------- */

const received = [];
let currentKey = null;

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });
  req.on('end', () => {
    received.push({ headers: req.headers, body });
    res.statusCode = 200;
    res.setHeader('content-type', 'text/plain');
    res.end('ok');
  });
});

function sign(key, timestamp, body) {
  return createHmac('sha256', key).update(`${timestamp}.${body}`, 'utf8').digest('hex');
}

function signatureOk(record, key) {
  const ts = record.headers['x-flyknit-timestamp'];
  const header = record.headers['x-flyknit-signature'] ?? '';
  if (!ts || !header.startsWith('sha256=')) return false;
  return header.slice(7) === sign(key, ts, record.body);
}

/* --------------------------------- HTTP 客户端 -------------------------------- */

async function api(method, path, { token, body } = {}) {
  const headers = {};
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${PREFIX}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, body: json, text };
}

async function login(username, password) {
  const res = await api('POST', '/auth/login', { body: { username, password } });
  return { token: res.body?.data?.accessToken ?? null, raw: res };
}

/* ----------------------------------- 主流程 ---------------------------------- */

const createdSubIds = [];
let adminUserId = null;
let noPermUserId = null;

async function main() {
  await new Promise((resolve) => server.listen(PORT_OK, '127.0.0.1', resolve));

  const stamp = Date.now();
  const hash = await bcrypt.hash(PROBE_PWD, 10);
  const superRole = await prisma.role.findUnique({ where: { code: 'SUPER_ADMIN' }, select: { id: true } });
  if (!superRole) throw new Error('SUPER_ADMIN role missing');

  const admin = await prisma.user.create({
    data: {
      username: `probe_m506_${stamp}`,
      password: hash,
      displayName: 'probe m506',
      status: 1,
      mustChangePassword: false,
    },
    select: { id: true, username: true },
  });
  adminUserId = admin.id;
  await prisma.userRole.create({ data: { userId: admin.id, roleId: superRole.id } });

  const noPerm = await prisma.user.create({
    data: {
      username: `probe_m506_np_${stamp}`,
      password: hash,
      displayName: 'probe m506 no perm',
      status: 1,
      mustChangePassword: false,
    },
    select: { id: true, username: true },
  });
  noPermUserId = noPerm.id;

  const adminLogin = await login(admin.username, PROBE_PWD);
  const token = adminLogin.token;
  check('W0 super-admin login', Boolean(token), adminLogin.raw.text.slice(0, 200));
  if (!token) throw new Error('cannot continue without token');

  const npLogin = await login(noPerm.username, PROBE_PWD);
  const npToken = npLogin.token;

  // W1 未登录
  const noAuth = await api('GET', '/system/webhooks');
  check('W1 no token -> 401', noAuth.status === 401, noAuth.status);

  // W2 无权限
  const forbidden = await api('GET', '/system/webhooks', { token: npToken });
  check('W2 no permission -> 403', forbidden.status === 403, `${forbidden.status} ${forbidden.text.slice(0, 120)}`);
  const forbiddenWrite = await api('POST', '/system/webhooks', {
    token: npToken,
    body: { name: 'x', url: 'https://example.com/hook', eventTypes: ['webhook.test'] },
  });
  check('W2b no permission write -> 403', forbiddenWrite.status === 403, forbiddenWrite.status);

  // W3 创建订阅（返回一次性 key）
  const created = await api('POST', '/system/webhooks', {
    token,
    body: {
      name: `probe hook ${stamp}`,
      url: `http://127.0.0.1:${PORT_OK}/hook`,
      eventTypes: ['exam.attempt.submitted', 'webhook.test'],
      description: 'probe m5-06',
    },
  });
  const sub = created.body?.data;
  check('W3 create subscription', created.status < 300 && Boolean(sub?.id), created.text.slice(0, 200));
  if (!sub?.id) throw new Error('create failed');
  createdSubIds.push(sub.id);

  const issuedKey = sub.secret;
  currentKey = issuedKey;
  check('W3b issued key once (43 chars base64url)', typeof issuedKey === 'string' && issuedKey.length === 43, String(issuedKey).length);
  check('W3c secretLast4 matches issued key', sub.secretLast4 === String(issuedKey).slice(-4), `${sub.secretLast4} vs ${String(issuedKey).slice(-4)}`);
  check('W3d create response has no cipher field', !('secretCipher' in sub) && !('secretCipherHash' in sub), Object.keys(sub).join(','));
  check('W3e status defaults to 1', sub.status === 1, sub.status);

  // W4 列表不含密钥
  const list = await api('GET', '/system/webhooks?page=1&pageSize=50', { token });
  const listItems = list.body?.data?.items ?? [];
  const listRow = listItems.find((row) => row.id === sub.id);
  check('W4 list contains new subscription', Boolean(listRow), listItems.length);
  check(
    'W4b list rows have no key material',
    listItems.every((row) => !('secret' in row) && !('secretCipher' in row)),
    JSON.stringify(Object.keys(listItems[0] ?? {})),
  );
  check('W4c list filter by eventType', (await api('GET', '/system/webhooks?eventType=exam.attempt.submitted', { token })).body?.data?.items?.some((row) => row.id === sub.id) === true);
  check('W4d list filter by status=0 excludes new sub', (await api('GET', '/system/webhooks?status=0', { token })).body?.data?.items?.every((row) => row.id !== sub.id) === true);

  // W5 详情 + 投递统计
  const detail = await api('GET', `/system/webhooks/${sub.id}`, { token });
  const detailData = detail.body?.data;
  check('W5 detail ok', detail.status < 300 && detailData?.id === sub.id, detail.text.slice(0, 160));
  check('W5b detail stats zeroed', detailData?.deliveryStats?.success === 0 && detailData?.deliveryStats?.failed === 0, JSON.stringify(detailData?.deliveryStats));
  check('W5c detail has no key material', !('secret' in detailData) && !('secretCipher' in detailData), Object.keys(detailData ?? {}).join(','));

  // W6 URL 校验
  const httpReject = await api('POST', '/system/webhooks', {
    token,
    body: { name: 'probe http', url: 'http://example.com/hook', eventTypes: ['webhook.test'] },
  });
  check('W6 http(s) non-loopback rejected 9111', httpReject.body?.code === 9111, httpReject.text.slice(0, 160));
  const schemeReject = await api('POST', '/system/webhooks', {
    token,
    body: { name: 'probe ftp', url: 'ftp://127.0.0.1/hook', eventTypes: ['webhook.test'] },
  });
  check('W6b ftp rejected 9111', schemeReject.body?.code === 9111, schemeReject.text.slice(0, 160));

  // W7 事件类型校验
  const badEvent = await api('POST', '/system/webhooks', {
    token,
    body: { name: 'probe bad', url: 'https://example.com/hook', eventTypes: ['exam.attempt.deleted'] },
  });
  check('W7 unknown event type rejected 9001', badEvent.body?.code === 9001, badEvent.text.slice(0, 160));

  // W8 测试发送（成功）
  const test1 = await api('POST', `/system/webhooks/${sub.id}/test`, { token });
  const d1 = test1.body?.data;
  check('W8 test send succeeded', test1.status < 300 && d1?.status === 'SUCCESS', test1.text.slice(0, 200));
  check('W8b test response 200 + attempt 1', d1?.responseStatus === 200 && d1?.attemptCount === 1, JSON.stringify({ s: d1?.responseStatus, a: d1?.attemptCount }));
  check('W8c callback arrived with webhook.test', received.length === 1 && received[0].headers['x-flyknit-event'] === 'webhook.test', received.length);
  check('W8d callback signature verifies', received.length === 1 && signatureOk(received[0], issuedKey), received[0]?.headers['x-flyknit-signature']);
  const envelope = received.length === 1 ? JSON.parse(received[0].body) : {};
  check(
    'W8e envelope shape',
    envelope.id === d1?.eventId && envelope.type === 'webhook.test' && envelope.aggregate?.id === sub.id && envelope.deliveryId === d1?.id,
    JSON.stringify(envelope).slice(0, 200),
  );

  // W9 投递日志
  const deliveries = await api('GET', `/system/webhooks/${sub.id}/deliveries`, { token });
  const dList = deliveries.body?.data;
  check('W9 delivery log has 1 row', dList?.total === 1 && dList?.items?.[0]?.eventType === 'webhook.test', JSON.stringify({ total: dList?.total }));
  check('W9b delivery log filter status=SUCCESS', (await api('GET', `/system/webhooks/${sub.id}/deliveries?status=SUCCESS`, { token })).body?.data?.total === 1);
  check('W9c delivery log filter status=DEAD empty', (await api('GET', `/system/webhooks/${sub.id}/deliveries?status=DEAD`, { token })).body?.data?.total === 0);
  check('W9d delivery log filter eventType', (await api('GET', `/system/webhooks/${sub.id}/deliveries?eventType=exam.attempt.submitted`, { token })).body?.data?.total === 0);

  // W10 详情统计更新
  const detail2 = await api('GET', `/system/webhooks/${sub.id}`, { token });
  check('W10 stats success=1 after test', detail2.body?.data?.deliveryStats?.success === 1, JSON.stringify(detail2.body?.data?.deliveryStats));
  check('W10b lastDeliveredAt set', Boolean(detail2.body?.data?.lastDeliveredAt), detail2.body?.data?.lastDeliveredAt);

  // W11 事件流水
  const events = await api('GET', `/system/outbox-events?eventType=webhook.test&aggregateId=${sub.id}`, { token });
  check('W11 outbox events has the test event', events.body?.data?.total === 1, JSON.stringify(events.body?.data?.total));
  check('W11b event deliveryCount=1', events.body?.data?.items?.[0]?.deliveryCount === 1, events.body?.data?.items?.[0]?.deliveryCount);

  // W12 成功投递不可重发
  const retrySuccess = await api('POST', `/system/webhook-deliveries/${d1.id}/retry`, { token });
  check('W12 retry succeeded delivery -> 9113', retrySuccess.body?.code === 9113, retrySuccess.text.slice(0, 160));

  // W13 失败投递（端口无监听）
  const deadSub = await api('POST', '/system/webhooks', {
    token,
    body: { name: `probe dead ${stamp}`, url: `http://127.0.0.1:${PORT_DEAD}/hook`, eventTypes: ['webhook.test'] },
  });
  const deadSubId = deadSub.body?.data?.id;
  createdSubIds.push(deadSubId);
  check('W13 create failing subscription', Boolean(deadSubId), deadSub.text.slice(0, 160));

  const testFail = await api('POST', `/system/webhooks/${deadSubId}/test`, { token });
  const d2 = testFail.body?.data;
  check('W13b network error -> FAILED', d2?.status === 'FAILED', JSON.stringify({ s: d2?.status, e: d2?.lastError }));
  check('W13c attemptCount=1 and no responseStatus', d2?.attemptCount === 1 && d2?.responseStatus === null, JSON.stringify({ a: d2?.attemptCount, r: d2?.responseStatus }));
  const retryDelay = d2?.nextRetryAt ? (new Date(d2.nextRetryAt).getTime() - Date.now()) / 60000 : -1;
  check('W13d backoff ~1min', retryDelay > 0.3 && retryDelay < 2, retryDelay.toFixed(2));
  check('W13e lastError captured', typeof d2?.lastError === 'string' && d2.lastError.length > 0, d2?.lastError);

  // W14 失败投递手动重发
  const retryFail = await api('POST', `/system/webhook-deliveries/${d2?.id}/retry`, { token });
  const d3 = retryFail.body?.data;
  check('W14 retry failed delivery re-attempts', retryFail.status < 300 && d3?.status === 'FAILED' && d3?.attemptCount === 1, retryFail.text.slice(0, 200));

  // W15 轮换密钥
  const rotate = await api('POST', `/system/webhooks/${sub.id}/rotate-secret`, { token });
  const rotated = rotate.body?.data;
  check('W15 rotate returns new key', rotate.status < 300 && typeof rotated?.secret === 'string' && rotated.secret !== issuedKey, rotate.text.slice(0, 120));
  check('W15b last4 updated', rotated?.secretLast4 === String(rotated?.secret).slice(-4), `${rotated?.secretLast4}`);
  const newKey = rotated?.secret;
  currentKey = newKey;

  received.length = 0;
  const test2 = await api('POST', `/system/webhooks/${sub.id}/test`, { token });
  check('W15c test after rotate ok', test2.body?.data?.status === 'SUCCESS', test2.text.slice(0, 160));
  check('W15d new key signs callbacks', received.length === 1 && signatureOk(received[0], newKey), received[0]?.headers['x-flyknit-signature']);
  check('W15e old key no longer signs', received.length === 1 && !signatureOk(received[0], issuedKey));

  // W16 编辑订阅
  const patched = await api('PATCH', `/system/webhooks/${sub.id}`, {
    token,
    body: { name: `probe hook renamed ${stamp}`, eventTypes: ['appraisal.effective', 'webhook.test'] },
  });
  check('W16 patch name + events', patched.body?.data?.name === `probe hook renamed ${stamp}` && patched.body?.data?.eventTypes?.length === 2, patched.text.slice(0, 160));
  const patchBadUrl = await api('PATCH', `/system/webhooks/${sub.id}`, { token, body: { url: 'http://10.0.0.5/hook' } });
  check('W16b patch rejects insecure url 9111', patchBadUrl.body?.code === 9111, patchBadUrl.text.slice(0, 120));

  // W17 逻辑停用
  const disabled = await api('DELETE', `/system/webhooks/${sub.id}`, { token });
  check('W17 delete -> status 0', disabled.status < 300 && disabled.body?.data?.status === 0, disabled.text.slice(0, 160));
  check('W17b subscription still readable after disable', (await api('GET', `/system/webhooks/${sub.id}`, { token })).body?.data?.status === 0);
  check('W17c history kept after disable', (await api('GET', `/system/webhooks/${sub.id}/deliveries`, { token })).body?.data?.total === 2);

  // W18 404 / 400
  const miss = await api('GET', '/system/webhooks/00000000-0000-4000-8000-000000000000', { token });
  check('W18 unknown id -> 9110', miss.body?.code === 9110, miss.text.slice(0, 120));
  const badUuid = await api('GET', '/system/webhooks/not-a-uuid', { token });
  check('W18b bad uuid -> 400', badUuid.status === 400, badUuid.status);
  const missRetry = await api('POST', '/system/webhook-deliveries/00000000-0000-4000-8000-000000000000/retry', { token });
  check('W18c retry unknown delivery -> 9110', missRetry.body?.code === 9110, missRetry.text.slice(0, 120));

  // W19 审计
  const audits = await prisma.auditLog.findMany({
    where: { userId: admin.id, action: { startsWith: 'webhook.' } },
    select: { action: true },
  });
  const actions = new Set(audits.map((row) => row.action));
  const expectActions = ['webhook.create', 'webhook.update', 'webhook.rotate_secret', 'webhook.test', 'webhook.retry', 'webhook.disable'];
  check('W19 audit actions recorded', expectActions.every((a) => actions.has(a)), [...actions].join(','));

  // W20 载荷敏感自检（服务层不经手密钥明文）
  const keyLeak = JSON.stringify(detail2.body) + JSON.stringify(list.body);
  check('W20 no key material in any response body', !keyLeak.includes(String(issuedKey)) && !keyLeak.includes(String(newKey)));
}

async function cleanup() {
  try {
    if (createdSubIds.length > 0) {
      await prisma.outboxEvent.deleteMany({
        where: { aggregateType: 'webhook_subscription', aggregateId: { in: createdSubIds } },
      });
      await prisma.outboxDelivery.deleteMany({ where: { subscriptionId: { in: createdSubIds } } });
      await prisma.webhookSubscription.deleteMany({ where: { id: { in: createdSubIds } } });
    }
    if (adminUserId) {
      await prisma.auditLog.deleteMany({ where: { userId: adminUserId, action: { startsWith: 'webhook.' } } });
    }
    const userIds = [adminUserId, noPermUserId].filter(Boolean);
    if (userIds.length > 0) {
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    const left = await prisma.webhookSubscription.count({ where: { id: { in: createdSubIds } } });
    console.log(`cleanup done, remaining probe subscriptions: ${left}`);
  } catch (error) {
    console.log(`cleanup failed: ${error.message}`);
  } finally {
    await prisma.$disconnect();
    server.close();
  }
}

try {
  await main();
} catch (error) {
  fail += 1;
  console.log(`ABORT ${error.message}`);
} finally {
  console.log(`\nRESULT ${pass} PASS / ${fail} FAIL`);
  await cleanup();
  process.exit(fail === 0 ? 0 : 1);
}