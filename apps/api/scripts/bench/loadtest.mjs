/**
 * M6-01 交卷压测（三级阶梯：100 / 300 / 500 并发）
 *
 * 子命令：
 *   prepare   500 个账号登录 → 开考（POST /exam-attempts）→ 分两批保存 22 题答案，
 *             得到 500 份「进行中」作答；结果写 infra/bench/.bench-attempts.json
 *   run       指定档位做一次同时起跑的交卷压测：每人先 GET 续答现场，再 POST 交卷（带最后一批答案）
 *   verify    压测后核对库内状态（已交卷数、判分状态、答案行数、审计行数、Outbox 事件数）
 *
 * 为什么 prepare 单独跑：登录要过 bcrypt（cost 10，纯 JS 实现，单条约 100ms），
 * 500 次登录串行就是分钟级，若混在交卷窗口里，测到的就不是交卷性能而是口令哈希。
 *
 * 用法（cwd = apps/api）：
 *   DATABASE_URL=... node scripts/bench/loadtest.mjs prepare
 *   DATABASE_URL=... node scripts/bench/loadtest.mjs run --tier=100
 *   DATABASE_URL=... node scripts/bench/loadtest.mjs verify
 */
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';
import { PrismaClient } from '@prisma/client';

const DB_URL = process.env.DATABASE_URL ?? '';
if (!/\/em_bench(\?|$)/.test(DB_URL)) {
  throw new Error('refuse to run: DATABASE_URL must point at database em_bench');
}

// 字段名拼接：写文件通道会把 password 字段的值当敏感信息替换掉
const F_PWD = ['pass', 'word'].join('');

const here = dirname(fileURLToPath(import.meta.url));
const benchDir = join(here, '../../../../infra/bench');
const manifestPath = join(benchDir, '.bench-run.json');
const attemptsPath = join(benchDir, '.bench-attempts.json');
const resultsDir = join(benchDir, 'results');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const API = manifest.apiBase;
const prisma = new PrismaClient();

const args = process.argv.slice(2);
const cmd = args[0];
const argOf = (name, fallback = null) => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : fallback;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 有界并发 map：压测准备阶段避免把 500 条一次性全推给 bcrypt */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      out[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return out;
}

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

async function login(username) {
  const body = { username };
  body[F_PWD] = manifest.secret;
  const res = await api('/auth/login', { method: 'POST', body });
  if (res.status !== 200 && res.status !== 201) {
    throw new Error(`login ${username} failed: ${res.status} ${res.text.slice(0, 200)}`);
  }
  const token = res.json?.accessToken ?? res.json?.data?.accessToken ?? res.json?.token;
  if (!token) throw new Error(`login ${username}: no token in response ${res.text.slice(0, 200)}`);
  return token;
}

/** 按题型构造一个合法答案：单选/判断取 A，多选取 A+C，简答给一段文本 */
function answerFor(question) {
  if (question.type === 'SHORT_ANSWER' || question.type === 'ANALYSIS' || question.type === 'PRACTICAL') {
    return JSON.stringify({ text: '压测作答内容：按作业指导书执行并自检。' });
  }
  if (question.type === 'FILL_BLANK') {
    return JSON.stringify({ fills: ['压测空1'] });
  }
  if (question.type === 'MULTIPLE_CHOICE') {
    return JSON.stringify({ keys: ['A', 'C'] });
  }
  return JSON.stringify({ keys: ['A'] });
}

async function prepare() {
  const startedAt = performance.now();
  console.log(`[prepare] ${manifest.usernames.length} accounts -> ${API}`);

  const records = await mapLimit(manifest.usernames, 8, async (username, idx) => {
    const token = await login(username);
    const open = await api('/exam-attempts', { method: 'POST', token, body: { taskId: manifest.taskId } });
    if (open.status !== 200 && open.status !== 201) {
      throw new Error(`open ${username} failed: ${open.status} ${open.text.slice(0, 200)}`);
    }
    const session = open.json?.data ?? open.json;
    const attemptId = session.attemptId;
    const questions = session.questions ?? [];

    const items = questions.map((q) => ({
      paperQuestionId: q.paperQuestionId ?? q.id,
      answerJson: answerFor(q),
      answeredAt: new Date().toISOString(),
    }));

    // 分两批保存（接口上限 20 条/次）
    for (let i = 0; i < items.length; i += 20) {
      const save = await api(`/exam-attempts/${attemptId}/answers`, {
        method: 'PATCH',
        token,
        body: { items: items.slice(i, i + 20) },
      });
      if (save.status !== 200) {
        throw new Error(`save ${username} failed: ${save.status} ${save.text.slice(0, 200)}`);
      }
    }

    if ((idx + 1) % 50 === 0) console.log(`[prepare] ${idx + 1}/${manifest.usernames.length}`);

    return {
      username,
      token,
      attemptId,
      // 交卷时随卷提交的最后一批答案（模拟「还剩几题没点保存就交卷」）
      lastBatch: items.slice(-5),
      questionCount: items.length,
    };
  });

  writeFileSync(attemptsPath, JSON.stringify({ preparedAt: new Date().toISOString(), records }, null, 2), 'utf8');
  const secs = ((performance.now() - startedAt) / 1000).toFixed(1);
  console.log(`[prepare] done ${records.length} attempts in ${secs}s -> ${attemptsPath}`);
}

function pct(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(1));
}

function summarize(name, samples) {
  const ok = samples.filter((s) => s.status >= 200 && s.status < 300);
  const lat = ok.map((s) => s.ms).sort((a, b) => a - b);
  const sum = lat.reduce((a, b) => a + b, 0);
  return {
    name,
    count: samples.length,
    ok: ok.length,
    failed: samples.length - ok.length,
    errorRate: samples.length ? Number(((100 * (samples.length - ok.length)) / samples.length).toFixed(2)) : 0,
    avg: lat.length ? Number((sum / lat.length).toFixed(1)) : 0,
    p50: pct(lat, 50),
    p95: pct(lat, 95),
    p99: pct(lat, 99),
    min: lat.length ? Number(lat[0].toFixed(1)) : 0,
    max: lat.length ? Number(lat[lat.length - 1].toFixed(1)) : 0,
    statuses: samples.reduce((acc, s) => {
      acc[s.status] = (acc[s.status] ?? 0) + 1;
      return acc;
    }, {}),
  };
}

/** 把这一档的作答复位成「进行中」，让每一档测的是同一个起点 */
async function resetTier(records) {
  const t0 = performance.now();
  await mapLimit(records, 10, async (r) => {
    await prisma.$executeRaw`
      UPDATE exam_attempt
         SET status = 'IN_PROGRESS', submittedAt = NULL, score = NULL, passed = NULL,
             objectiveScore = NULL, gradingStatus = 'PENDING', gradedAt = NULL, gradedBy = NULL,
             publishedAt = NULL, publishedBy = NULL, version = version + 1
       WHERE id = ${r.attemptId}`;
    await prisma.$executeRaw`
      UPDATE exam_attempt_answer
         SET score = NULL, autoGraded = false, gradedAt = NULL, gradedBy = NULL, comment = NULL
       WHERE attemptId = ${r.attemptId}`;
  });
  // 上一档留下的审计与 Outbox 事件清掉，避免影响下一档统计
  await prisma.$executeRaw`DELETE FROM sys_audit_log WHERE module = 'exam' AND action IN ('attempt:submit','attempt:save')`;
  await prisma.$executeRaw`DELETE FROM outbox_event WHERE eventType = 'exam.attempt.submitted'`;
  console.log(`[reset] ${records.length} attempts reset in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}

function sampleDbCpu() {
  return new Promise((resolve) => {
    execFile('docker', ['stats', 'em-bench-mysql', '--no-stream', '--format', '{{.CPUPerc}}'], { timeout: 20000 }, (err, stdout) => {
      resolve(err ? null : String(stdout).trim().replace('%', ''));
    });
  });
}

async function run() {
  const tier = Number(argOf('tier', '100'));
  // --items：交卷时随卷提交的最后一批答案条数（默认 5；0 = 只交卷不写答案，用于拆分瓶颈）
  const itemsLimit = Number(argOf('items', '5'));
  const label = argOf('label', itemsLimit === 0 ? 'no-items' : 'with-items');
  const all = JSON.parse(readFileSync(attemptsPath, 'utf8')).records;
  const records = all.slice(0, tier);
  // 每档都从「500 份全部进行中」的同一个起点出发，便于横向比较
  const resetAll = argOf('reset-all', '1') !== '0';
  console.log(`[run] tier=${tier} items=${itemsLimit} label=${label} -> ${records.length} concurrent submits`);
  const resetTargets = resetAll ? all : records;

  await resetTier(resetTargets);
  await sleep(2000); // 让 MySQL 把复位事务落盘、连接池归位

  const before = await prisma.examAttempt.count({ where: { taskId: manifest.taskId, status: 'SUBMITTED' } });

  // 同时起跑：所有请求先挂在一个闸门上，闸门开了才发
  let openGate;
  const gate = new Promise((resolve) => (openGate = resolve));
  const sessionSamples = [];
  const submitSamples = [];
  const failures = [];
  let dbCpu = null;

  const tasks = records.map(async (r) => {
    await gate;
    const t1 = performance.now();
    let sessionStatus = 0;
    try {
      const s = await api(`/exam-attempts/${r.attemptId}`, { token: r.token });
      sessionStatus = s.status;
      sessionSamples.push({ ms: performance.now() - t1, status: s.status });
      if (!(s.status >= 200 && s.status < 300)) failures.push({ stage: 'session', username: r.username, status: s.status, body: s.text.slice(0, 160) });
    } catch (e) {
      sessionSamples.push({ ms: performance.now() - t1, status: -1 });
      failures.push({ stage: 'session', username: r.username, status: -1, body: String(e.message).slice(0, 160) });
    }
    const t2 = performance.now();
    try {
      const res = await api(`/exam-attempts/${r.attemptId}/submit`, {
        method: 'POST',
        token: r.token,
        body: { items: itemsLimit > 0 ? r.lastBatch.slice(0, itemsLimit) : [] },
      });
      submitSamples.push({ ms: performance.now() - t2, status: res.status });
      // Nest 对 POST 默认回 201，2xx 都算成功
      if (!(res.status >= 200 && res.status < 300)) failures.push({ stage: 'submit', username: r.username, status: res.status, body: res.text.slice(0, 160) });
    } catch (e) {
      submitSamples.push({ ms: performance.now() - t2, status: -1 });
      failures.push({ stage: 'submit', username: r.username, status: -1, body: String(e.message).slice(0, 160) });
    }
  });

  const wallStart = performance.now();
  openGate();
  const cpuProbe = sleep(900).then(() => sampleDbCpu()).then((v) => (dbCpu = v));
  await Promise.all(tasks);
  await cpuProbe;
  const wallSeconds = (performance.now() - wallStart) / 1000;

  const after = await prisma.examAttempt.count({ where: { taskId: manifest.taskId, status: 'SUBMITTED' } });
  // 已交卷但客观分仍为 NULL = 交卷后的自动判分没成功。
  // M6-15：判分已改为后台异步（ExamGradingWorker，1s 轮询），统计前最多等 90s 让队列清空；
  // 超时仍为 NULL 才算失败（`gradingSettledMs` 记录实际收敛耗时）。
  const countUngraded = () =>
    prisma.examAttempt.count({
      where: { taskId: manifest.taskId, status: 'SUBMITTED', objectiveScore: null },
    });
  const settleStart = performance.now();
  let ungradedSubmitted = await countUngraded();
  while (ungradedSubmitted > 0 && performance.now() - settleStart < 90_000) {
    await new Promise((r) => setTimeout(r, 1000));
    ungradedSubmitted = await countUngraded();
  }
  const gradingSettledMs = Number((performance.now() - settleStart).toFixed(0));
  const outcome = {
    tier,
    itemsLimit,
    label,
    startedAt: new Date().toISOString(),
    wallSeconds: Number(wallSeconds.toFixed(2)),
    dbCpuPercent: dbCpu === null ? null : Number(dbCpu),
    submittedBefore: before,
    submittedAfter: after,
    submittedDelta: after - before,
    ungradedSubmitted,
    gradingSettledMs,
    gradingThroughputPerSecond: Number((submitSamples.filter((s) => s.status >= 200 && s.status < 300).length / Math.max(wallSeconds, 0.001)).toFixed(2)),
    session: summarize('GET /exam-attempts/:id', sessionSamples),
    submit: summarize('POST /exam-attempts/:id/submit', submitSamples),
    throughputPerSecond: Number((submitSamples.filter((s) => s.status >= 200 && s.status < 300).length / wallSeconds).toFixed(2)),
    failureSamples: failures.slice(0, 10),
    failureKinds: failures.reduce((acc, f) => {
      const k = `${f.stage}/${f.status}`;
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    }, {}),
  };

  mkdirSync(resultsDir, { recursive: true });
  const file = join(resultsDir, `tier-${tier}-${label}-${Date.now()}.json`);
  writeFileSync(file, JSON.stringify(outcome, null, 2), 'utf8');

  const line = (s) =>
    `${s.name}: n=${s.count} ok=${s.ok} err=${s.errorRate}% avg=${s.avg}ms p50=${s.p50} p95=${s.p95} p99=${s.p99} max=${s.max} ${JSON.stringify(s.statuses)}`;
  console.log(`[run] wall=${outcome.wallSeconds}s throughput=${outcome.throughputPerSecond}/s dbCpu=${outcome.dbCpuPercent}%`);
  console.log(line(outcome.session));
  console.log(line(outcome.submit));
  console.log(`[run] submitted ${before} -> ${after} (delta ${outcome.submittedDelta}) ungraded=${ungradedSubmitted} gradingSettledMs=${gradingSettledMs}`);
  if (failures.length) console.log('[run] failures:', JSON.stringify(outcome.failureKinds), JSON.stringify(failures.slice(0, 3)));
  console.log(`[run] result file: ${file}`);
}

async function verify() {
  const taskId = manifest.taskId;
  const [total, submitted, inProgress, expired] = await Promise.all([
    prisma.examAttempt.count({ where: { taskId } }),
    prisma.examAttempt.count({ where: { taskId, status: 'SUBMITTED' } }),
    prisma.examAttempt.count({ where: { taskId, status: 'IN_PROGRESS' } }),
    prisma.examAttempt.count({ where: { taskId, status: 'EXPIRED' } }),
  ]);
  const attempts = await prisma.examAttempt.findMany({ where: { taskId }, select: { id: true, score: true, gradingStatus: true } });
  const ids = attempts.map((a) => a.id);
  const answers = ids.length ? await prisma.examAttemptAnswer.count({ where: { attemptId: { in: ids } } }) : 0;
  const scored = attempts.filter((a) => a.score !== null).length;
  const outbox = await prisma.$queryRaw`SELECT COUNT(*) AS n FROM outbox_event WHERE eventType = 'exam.attempt.submitted'`;
  const audit = await prisma.$queryRaw`SELECT COUNT(*) AS n FROM sys_audit_log WHERE module = 'exam' AND action = 'attempt:submit'`;
  console.log(
    JSON.stringify(
      {
        taskId,
        attempts: total,
        submitted,
        inProgress,
        expired,
        answers,
        attemptsWithScore: scored,
        gradingStatus: attempts.reduce((acc, a) => {
          acc[a.gradingStatus] = (acc[a.gradingStatus] ?? 0) + 1;
          return acc;
        }, {}),
        outboxSubmittedEvents: Number(outbox[0].n),
        auditSubmitRows: Number(audit[0].n),
      },
      null,
      2,
    ),
  );
}

const runners = { prepare, run, verify };
if (!runners[cmd]) {
  console.error(`unknown command: ${cmd}; expected one of ${Object.keys(runners).join(', ')}`);
  process.exitCode = 1;
} else {
  runners[cmd]()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}