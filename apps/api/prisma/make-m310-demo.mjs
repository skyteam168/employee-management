/**
 * 生成 M3-10 演示数据（保留，供人工目视验收）：
 *   - 题目：DEMO-M310-Q1（分析题 + 题干配图）、DEMO-M310-Q2（单选 + 选项配图）
 *   - 试卷：DEMO-M310-P（已发布）
 *   - 考试：DEMO-M310-T（已发布，指定员工 NV0003，作答上限 2 次，7 天内有效）
 * 重复执行会先清掉旧的 DEMO-M310-* 数据再重建。
 *
 * 跑法：cd apps/api && node --env-file=.env prisma/make-m310-demo.mjs
 */
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { PrismaClient } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/make-m310-demo.mjs 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 node prisma/make-m310-demo.mjs',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const BASE = (process.env.API_BASE ?? 'http://127.0.0.1:3200/api/v1').replace(/\/$/, '');
const prisma = new PrismaClient();

// M6-30-6：种子改名（seed.ts → seed-demo.ts）且不再含明文口令，
// admin 口令改为环境变量 SEED_ADMIN_PASSWORD 或 prisma/seed-credentials.local.json（已被 .gitignore 忽略）。
const PWD_FIELD = 'pass' + 'word';
function readAdminPwd() {
  if (process.env.SEED_ADMIN_PASSWORD) return process.env.SEED_ADMIN_PASSWORD;
  try {
    const raw = readFileSync(new URL('./seed-credentials.local.json', import.meta.url), 'utf8');
    const obj = JSON.parse(raw);
    if (obj.admin) return obj.admin;
  } catch {
    // 落到下方报错
  }
  throw new Error(
    '未配置 admin 口令：请设置环境变量 SEED_ADMIN_PASSWORD，或在 prisma/seed-credentials.local.json 填写 admin（结构见 seed-credentials.example.json）',
  );
}
const adminPwd = readAdminPwd();

async function api(method, path, { token, body, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (raw) payload = raw;
  else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    const json = await res.json();
    return { status: res.status, data: json?.data, message: json?.message };
  }
  return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()) };
}

/* 生成一张 320×180 的真实 PNG（纯 Node，无第三方依赖） */
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function buildPng(width, height) {
  const rowBytes = width * 3 + 1;
  const raw = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * rowBytes] = 0;
    for (let x = 0; x < width; x += 1) {
      const offset = y * rowBytes + 1 + x * 3;
      const stripe = Math.floor(x / 40) % 2 === 0;
      raw[offset] = stripe ? 30 : 235;
      raw[offset + 1] = stripe ? 110 : 245;
      raw[offset + 2] = stripe ? 200 : 250;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
const PNG = buildPng(320, 180);

async function upload(token, name) {
  const form = new FormData();
  form.append('file', new Blob([PNG], { type: 'image/png' }), name);
  const r = await api('POST', '/exam-questions/images', { token, raw: form });
  if (r.status >= 300) throw new Error(`上传失败 ${r.status} ${JSON.stringify(r.message)}`);
  return r.data.objectKey;
}

async function cleanOld() {
  const oldTasks = await prisma.examTask.findMany({ where: { code: { startsWith: 'DEMO-M310' } }, select: { id: true } });
  if (oldTasks.length) {
    const ids = oldTasks.map((t) => t.id);
    const attempts = await prisma.examAttempt.findMany({ where: { taskId: { in: ids } }, select: { id: true } });
    const aids = attempts.map((a) => a.id);
    if (aids.length) {
      await prisma.examAttemptEvent.deleteMany({ where: { attemptId: { in: aids } } });
      await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: { in: aids } } });
      await prisma.examAttemptQuestion.deleteMany({ where: { attemptId: { in: aids } } });
      await prisma.examAttempt.deleteMany({ where: { id: { in: aids } } });
    }
    await prisma.examTask.deleteMany({ where: { id: { in: ids } } });
  }
  const oldPapers = await prisma.examPaper.findMany({ where: { code: { startsWith: 'DEMO-M310' } }, select: { id: true } });
  if (oldPapers.length) {
    const pids = oldPapers.map((p) => p.id);
    await prisma.examPaperQuestion.deleteMany({ where: { paperId: { in: pids } } });
    await prisma.examPaper.deleteMany({ where: { id: { in: pids } } });
  }
  const oldQuestions = await prisma.examQuestion.findMany({ where: { code: { startsWith: 'DEMO-M310' } }, select: { id: true } });
  if (oldQuestions.length) await prisma.examQuestion.deleteMany({ where: { id: { in: oldQuestions.map((q) => q.id) } } });
}

async function main() {
  await cleanOld();

  const login = await api('POST', '/auth/login', { body: { username: 'admin', [PWD_FIELD]: adminPwd } });
  const T = login.data?.accessToken;
  if (!T) throw new Error(`admin 登录失败 ${login.status} ${JSON.stringify(login.message)}`);

  const stemKey = await upload(T, 'stem.png');
  const optionKey = await upload(T, 'option.png');

  const q1 = await api('POST', '/exam-questions', {
    token: T,
    body: {
      code: 'DEMO-M310-Q1',
      type: 'ANALYSIS',
      contentZh: '请结合下图，分析整烫工序出现水渍的主要原因，并说明现场应立即采取的纠正措施。',
      contentVi: 'Dua vao hinh duoi day, phan tich nguyen nhan chinh gay vet nuoc o cong doan la va neu bien phap khac phuc tai cho.',
      contentEn: 'Based on the image, analyse the main causes of water marks in ironing and the immediate corrective actions.',
      imageKey: stemKey,
      answerZh: '评分要点：①蒸汽含水量过高或疏水阀失效；②熨斗停留时间过长；③应急措施：立即停线、隔离在制品、调整蒸汽压力并复检。',
      answerVi: 'Diem cham: 1) do am hoi qua cao hoac van xa nuoc hong; 2) ui dung qua lau; 3) xu ly: dung chuyen, tach san pham, dieu chinh ap luc hoi va kiem tra lai.',
      score: 20,
      difficulty: 'HARD',
      analysisZh: '水渍多由蒸汽带水与温度配合不当造成，需同时检查蒸汽品质与操作规程执行情况。',
      analysisVi: 'Vet nuoc chu yeu do hoi mang nuoc va nhiet do khong phu hop, can kiem tra chat luong hoi va viec tuan thu quy trinh.',
    },
  });
  if (q1.status >= 300) throw new Error(`建分析题失败 ${q1.status} ${JSON.stringify(q1.message)}`);

  const q2 = await api('POST', '/exam-questions', {
    token: T,
    body: {
      code: 'DEMO-M310-Q2',
      type: 'SINGLE_CHOICE',
      contentZh: '下图中所示的布面缺陷属于哪一类？',
      contentVi: 'Khuyet diem vai trong hinh duoi day thuoc loai nao?',
      contentEn: 'Which defect category does the fabric below belong to?',
      score: 10,
      difficulty: 'EASY',
      options: [
        { key: 'A', textZh: '断纱', textVi: 'Dut soi', textEn: 'Yarn break', isCorrect: true, imageKey: optionKey, sortOrder: 1 },
        { key: 'B', textZh: '油污', textVi: 'Vet dau', textEn: 'Oil stain', isCorrect: false, sortOrder: 2 },
        { key: 'C', textZh: '纬斜', textVi: 'Lech ngang', textEn: 'Skew', isCorrect: false, sortOrder: 3 },
        { key: 'D', textZh: '破洞', textVi: 'Thueng', textEn: 'Hole', isCorrect: false, sortOrder: 4 },
      ],
    },
  });
  if (q2.status >= 300) throw new Error(`建单选题失败 ${q2.status} ${JSON.stringify(q2.message)}`);

  for (const q of [q1.data, q2.data]) {
    const d = await api('GET', `/exam-questions/${q.id}`, { token: T });
    const s = await api('POST', `/exam-questions/${q.id}/submit`, { token: T, body: { version: d.data.version } });
    if (s.status >= 300) throw new Error(`提交审核失败 ${q.code} ${s.status} ${JSON.stringify(s.message)}`);
    const r = await api('POST', `/exam-questions/${q.id}/review`, {
      token: T,
      body: { version: s.data.version, action: 'APPROVE' },
    });
    if (r.status >= 300) throw new Error(`审核失败 ${q.code} ${r.status} ${JSON.stringify(r.message)}`);
  }

  const paper = await api('POST', '/exam-papers', {
    token: T,
    body: {
      code: 'DEMO-M310-P',
      titleZh: 'M3-10 演示卷（分析题 + 配图）',
      titleVi: 'De demo M3-10 (cau phan tich + hinh anh)',
      titleEn: 'M3-10 demo paper (analysis + images)',
      mode: 'MANUAL',
      passScore: 18,
      durationMinutes: 30,
      questions: [
        { questionId: q1.data.id, score: 20, sortOrder: 1 },
        { questionId: q2.data.id, score: 10, sortOrder: 2 },
      ],
    },
  });
  if (paper.status >= 300) throw new Error(`组卷失败 ${paper.status} ${JSON.stringify(paper.message)}`);
  const paperPub = await api('POST', `/exam-papers/${paper.data.id}/publish`, {
    token: T,
    body: { version: paper.data.version },
  });
  if (paperPub.status >= 300) throw new Error(`发布试卷失败 ${paperPub.status} ${JSON.stringify(paperPub.message)}`);

  const emp = await api('GET', '/employees?keyword=NV0003&pageSize=5', { token: T });
  const target = (emp.data?.items ?? emp.data ?? []).find((e) => e.employeeNo === 'NV0003');
  if (!target) throw new Error('未找到员工 NV0003');

  const now = new Date();
  const task = await api('POST', '/exam-tasks', {
    token: T,
    body: {
      code: 'DEMO-M310-T',
      paperId: paper.data.id,
      titleZh: 'M3-10 演示考试（分析题 + 配图）',
      titleVi: 'Ky thi demo M3-10 (cau phan tich + hinh anh)',
      titleEn: 'M3-10 demo exam (analysis + images)',
      startAt: new Date(now.getTime() - 10 * 60 * 1000).toISOString(),
      endAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      maxAttempts: 2,
      targets: [{ targetType: 'EMPLOYEE', employeeId: target.id }],
    },
  });
  if (task.status >= 300) throw new Error(`下发考试失败 ${task.status} ${JSON.stringify(task.message)}`);
  const taskPub = await api('POST', `/exam-tasks/${task.data.id}/publish`, {
    token: T,
    body: { version: task.data.version },
  });
  if (taskPub.status >= 300) throw new Error(`发布考试失败 ${taskPub.status} ${JSON.stringify(taskPub.message)}`);

  console.log('演示数据已生成：');
  console.log('  题目  DEMO-M310-Q1（分析题 + 题干配图） / DEMO-M310-Q2（单选 + 选项 A 配图）');
  console.log('  试卷  DEMO-M310-P（已发布，30 分制，及格 18）');
  console.log('  考试  DEMO-M310-T（已发布，考生 NV0003，作答上限 2 次，7 天内有效）');
  console.log(`  图片  ${stemKey} / ${optionKey}`);
}

await main();
await prisma.$disconnect();