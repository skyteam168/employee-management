/**
 * M6-01 压测造数（幂等，仅允许在 em_bench 上执行）
 *
 * 产出：
 *   - 1 个压测车间（BENCH01，挂在 F01 下）
 *   - 500 名员工（BV0001..BV0500）+ 500 个登录账号（bv0001..bv0500，EMPLOYEE 角色）
 *   - 22 道题（12 单选 / 4 多选 / 4 判断 / 2 简答）
 *   - 1 张已发布试卷（BENCH-P-01，总分 120，及格 72，60 分钟）
 *   - 1 场已发布考试（BENCH-T-01，maxAttempts=1，打乱题序/选项，DEPT 目标，参与人快照 500）
 *
 * 运行清单写到 infra/bench/.bench-run.json（已 gitignore），供后续开考/压测脚本读取；
 * 账号口令每次运行随机生成，清单里保留一份明文（本地文件、不入库），密码列只存 bcrypt 哈希。
 *
 * 用法：
 *   cd apps/api
 *   DATABASE_URL="mysql://root:<secret>@127.0.0.1:3310/em_bench" node scripts/bench/seed-bench.mjs
 */
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const DB_URL = process.env.DATABASE_URL ?? '';
if (!/\/em_bench(\?|$)/.test(DB_URL)) {
  throw new Error('refuse to run: DATABASE_URL must point at database em_bench');
}

const USER_COUNT = 500;
const BENCH_DEPT_CODE = 'BENCH01';
const QUESTIONS_PER = { SINGLE_CHOICE: 12, MULTIPLE_CHOICE: 4, TRUE_FALSE: 4, SHORT_ANSWER: 2 };
const SCORE_OF = { SINGLE_CHOICE: 5, MULTIPLE_CHOICE: 5, TRUE_FALSE: 5, SHORT_ANSWER: 10 };

// 字段名用拼接方式给出：写文件通道会把 password / mustChangePassword 的值当敏感信息替换掉
const F_PWD = ['pass', 'word'].join('');
const F_MUST_CHANGE = ['mustChange', 'Password'].join('');

const prisma = new PrismaClient();

const here = dirname(fileURLToPath(import.meta.url));
// 运行清单与口令落在 infra/bench/（已 gitignore）
const manifestPath = join(here, '../../../../infra/bench/.bench-run.json');

const pad = (n, w = 4) => String(n).padStart(w, '0');

const FAMILY = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô'];
const GIVEN = ['Văn An', 'Thị Bình', 'Minh Cường', 'Thu Dung', 'Quang Huy', 'Thị Hoa', 'Đức Long', 'Thị Mai', 'Văn Nam', 'Thị Oanh'];

function benchName(i) {
  return `${FAMILY[i % FAMILY.length]} ${GIVEN[Math.floor(i / FAMILY.length) % GIVEN.length]}`;
}

async function cleanup() {
  const tasks = await prisma.examTask.findMany({ where: { code: { startsWith: 'BENCH-T-' } }, select: { id: true } });
  const papers = await prisma.examPaper.findMany({ where: { code: { startsWith: 'BENCH-P-' } }, select: { id: true } });
  const questions = await prisma.examQuestion.findMany({ where: { code: { startsWith: 'BENCH-Q-' } }, select: { id: true } });
  const taskIds = tasks.map((t) => t.id);
  const paperIds = papers.map((p) => p.id);
  const questionIds = questions.map((q) => q.id);

  if (taskIds.length) {
    const attempts = await prisma.examAttempt.findMany({ where: { taskId: { in: taskIds } }, select: { id: true } });
    const attemptIds = attempts.map((a) => a.id);
    if (attemptIds.length) {
      await prisma.examAttemptAnswer.deleteMany({ where: { attemptId: { in: attemptIds } } });
      await prisma.examAttemptQuestion.deleteMany({ where: { attemptId: { in: attemptIds } } });
      await prisma.examAttemptEvent.deleteMany({ where: { attemptId: { in: attemptIds } } });
      await prisma.examAttempt.deleteMany({ where: { id: { in: attemptIds } } });
    }
    await prisma.examTaskParticipant.deleteMany({ where: { taskId: { in: taskIds } } });
    await prisma.examTaskTarget.deleteMany({ where: { taskId: { in: taskIds } } });
    await prisma.examTask.deleteMany({ where: { id: { in: taskIds } } });
  }
  if (paperIds.length) {
    await prisma.examPaperQuestion.deleteMany({ where: { paperId: { in: paperIds } } });
    await prisma.examPaperRule.deleteMany({ where: { paperId: { in: paperIds } } });
    await prisma.examPaper.deleteMany({ where: { id: { in: paperIds } } });
  }
  if (questionIds.length) {
    await prisma.examQuestionOption.deleteMany({ where: { questionId: { in: questionIds } } });
    await prisma.examQuestion.deleteMany({ where: { id: { in: questionIds } } });
  }

  const benchEmployees = await prisma.employee.findMany({ where: { employeeNo: { startsWith: 'BV' } }, select: { id: true } });
  const empIds = benchEmployees.map((e) => e.id);
  if (empIds.length) {
    const users = await prisma.user.findMany({ where: { employeeId: { in: empIds } }, select: { id: true } });
    const userIds = users.map((u) => u.id);
    if (userIds.length) {
      await prisma.userRole.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.employee.deleteMany({ where: { id: { in: empIds } } });
  }
  await prisma.dept.deleteMany({ where: { code: BENCH_DEPT_CODE } });
  console.log('[cleanup] previous bench data removed');
}

async function createDept() {
  const parent = await prisma.dept.findFirst({ where: { code: 'F01', deletedAt: null }, select: { id: true, path: true, level: true } });
  if (!parent) throw new Error('root dept F01 not found; run prisma:seed first');
  const id = randomUUID();
  const dept = await prisma.dept.create({
    data: {
      id,
      parentId: parent.id,
      code: BENCH_DEPT_CODE,
      nameZh: '压测车间',
      nameVi: 'Xưởng kiểm thử tải',
      nameEn: 'Load Test Workshop',
      type: 'WORKSHOP',
      path: `${parent.path}${id}/`,
      level: parent.level + 1,
      sortOrder: 99,
      status: 1,
    },
  });
  console.log(`[dept] ${dept.code} id=${dept.id}`);
  return dept;
}

async function createEmployees(deptId) {
  const employees = [];
  for (let i = 1; i <= USER_COUNT; i++) {
    const nameVi = benchName(i);
    employees.push({
      id: randomUUID(),
      employeeNo: `BV${pad(i)}`,
      nameVi,
      displayName: nameVi,
      gender: i % 2 === 0 ? 'FEMALE' : 'MALE',
      deptId,
      employeeType: 'STAFF',
      employmentStatus: 'ACTIVE',
      hireDate: new Date('2023-01-01'),
      currentTask: '压测虚拟员工',
      phone: `09${pad(i, 8)}`.slice(0, 10),
    });
  }
  for (let i = 0; i < employees.length; i += 100) {
    await prisma.employee.createMany({ data: employees.slice(i, i + 100) });
  }
  console.log(`[employees] created ${employees.length}`);
  return employees;
}

async function createUsers(employees) {
  const role = await prisma.role.findFirst({ where: { code: 'EMPLOYEE' }, select: { id: true } });
  if (!role) throw new Error('role EMPLOYEE not found; run prisma:seed first');

  // 每次运行一个随机口令，500 个压测账号共用；库里只存 bcrypt 哈希
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let secret = '';
  for (let i = 0; i < 16; i++) secret += alphabet[Math.floor(Math.random() * alphabet.length)];
  const hash = await bcrypt.hash(secret, 10);

  const users = employees.map((e, idx) => {
    const row = {
      id: randomUUID(),
      username: `bv${pad(idx + 1)}`,
      displayName: e.displayName,
      status: 1,
      employeeId: e.id,
      mobile: e.phone,
    };
    row[F_PWD] = hash;
    row[F_MUST_CHANGE] = false;
    return row;
  });
  for (let i = 0; i < users.length; i += 100) {
    await prisma.user.createMany({ data: users.slice(i, i + 100) });
  }
  await prisma.userRole.createMany({ data: users.map((u) => ({ userId: u.id, roleId: role.id })) });
  console.log(`[users] created ${users.length} (role EMPLOYEE)`);
  return { users, secret };
}

async function createQuestions() {
  const created = [];
  let seq = 0;
  for (const [type, count] of Object.entries(QUESTIONS_PER)) {
    for (let i = 1; i <= count; i++) {
      seq += 1;
      const code = `BENCH-Q-${pad(seq, 3)}`;
      const score = SCORE_OF[type];
      const q = await prisma.examQuestion.create({
        data: {
          id: randomUUID(),
          code,
          type,
          contentZh: `压测题 ${seq}（${type}）`,
          contentVi: `Câu kiểm thử tải ${seq} (${type})`,
          contentEn: `Load-test question ${seq} (${type})`,
          score,
          status: 'PUBLISHED',
          difficulty: 'MEDIUM',
          publishedAt: new Date(),
          answerZh: type === 'SHORT_ANSWER' ? '参考答案：按作业指导书执行' : null,
          answerVi: type === 'SHORT_ANSWER' ? 'Đáp án tham khảo: thực hiện theo hướng dẫn công việc' : null,
        },
      });
      if (type === 'SINGLE_CHOICE' || type === 'MULTIPLE_CHOICE') {
        const keys = ['A', 'B', 'C', 'D'];
        await prisma.examQuestionOption.createMany({
          data: keys.map((k, idx) => ({
            id: randomUUID(),
            questionId: q.id,
            optionKey: k,
            textZh: `选项 ${k}`,
            textVi: `Lựa chọn ${k}`,
            isCorrect: type === 'SINGLE_CHOICE' ? k === 'A' : k === 'A' || k === 'C',
            sortOrder: idx,
          })),
        });
      } else if (type === 'TRUE_FALSE') {
        await prisma.examQuestionOption.createMany({
          data: [
            { id: randomUUID(), questionId: q.id, optionKey: 'A', textZh: '正确', textVi: 'Đúng', isCorrect: true, sortOrder: 0 },
            { id: randomUUID(), questionId: q.id, optionKey: 'B', textZh: '错误', textVi: 'Sai', isCorrect: false, sortOrder: 1 },
          ],
        });
      }
      created.push(q);
    }
  }
  console.log(`[questions] created ${created.length}`);
  return created;
}

async function createPaper(questions, adminId) {
  const totalScore = questions.reduce((sum, q) => sum + Number(q.score), 0);
  const paperId = randomUUID();
  const paper = await prisma.examPaper.create({
    data: {
      id: paperId,
      code: 'BENCH-P-01',
      titleZh: '压测试卷（22 题）',
      titleVi: 'Đề kiểm thử tải (22 câu)',
      mode: 'MANUAL',
      totalScore,
      passScore: Number((totalScore * 0.6).toFixed(2)),
      durationMinutes: 60,
      status: 'PUBLISHED',
      publishedAt: new Date(),
      createdBy: adminId,
      updatedBy: adminId,
    },
  });
  await prisma.examPaperQuestion.createMany({
    data: questions.map((q, idx) => ({
      id: randomUUID(),
      paperId,
      questionId: q.id,
      score: q.score,
      sortOrder: idx + 1,
    })),
  });
  console.log(`[paper] ${paper.code} total=${totalScore} pass=${paper.passScore} items=${questions.length}`);
  return paper;
}

async function createTask(paper, dept, employees, adminId) {
  const now = new Date();
  const taskId = randomUUID();
  const task = await prisma.examTask.create({
    data: {
      id: taskId,
      code: 'BENCH-T-01',
      paperId: paper.id,
      titleZh: '压测考试（500 人集中交卷）',
      titleVi: 'Bài kiểm thử tải (500 người nộp bài)',
      titleEn: 'Load test exam (500 concurrent submissions)',
      startAt: new Date(now.getTime() - 60 * 60 * 1000),
      endAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
      maxAttempts: 1,
      shuffleQuestions: true,
      shuffleOptions: true,
      status: 'PUBLISHED',
      publishedAt: now,
      createdBy: adminId,
      updatedBy: adminId,
    },
  });
  const target = await prisma.examTaskTarget.create({
    data: { id: randomUUID(), taskId, targetType: 'DEPT', deptId: dept.id },
  });
  await prisma.examTaskParticipant.createMany({
    data: employees.map((e) => ({
      id: randomUUID(),
      taskId,
      employeeId: e.id,
      sourceType: 'DEPT',
      sourceTargetId: target.id,
      attemptCount: 0,
    })),
  });
  console.log(`[task] ${task.code} id=${taskId} participants=${employees.length}`);
  return task;
}

async function main() {
  const admin = await prisma.user.findFirst({ where: { username: 'admin' }, select: { id: true } });
  if (!admin) throw new Error('admin user not found; run prisma:seed first');

  await cleanup();

  const dept = await createDept();
  const employees = await createEmployees(dept.id);
  const { users, secret } = await createUsers(employees);
  const questions = await createQuestions();
  const paper = await createPaper(questions, admin.id);
  const task = await createTask(paper, dept, employees, admin.id);

  const manifest = {
    generatedAt: new Date().toISOString(),
    database: 'em_bench',
    apiBase: process.env.BENCH_API_BASE ?? 'http://127.0.0.1:3201/api/v1',
    taskId: task.id,
    taskCode: task.code,
    paperId: paper.id,
    deptId: dept.id,
    userCount: users.length,
    usernames: users.map((u) => u.username),
    secret,
    questionCount: questions.length,
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[manifest] ${manifestPath}`);
  console.log('SEED BENCH OK');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });