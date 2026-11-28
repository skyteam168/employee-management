/**
 * 谈话记录演示数据（M2-01），幂等：按「员工 + 谈话日期 + 主题」判断是否已存在。
 * 用法：cd apps/api && npx tsx prisma/seed-talk.ts
 * 只用演示账号数据，不重置任何口令；生产环境不要执行。
 */
import { PrismaClient, TalkFollowUpStatus, TalkParticipantRole, TalkSecrecy } from '@prisma/client';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行，避免在生产机上误跑演示种子脚本。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-talk.ts 是演示数据播种脚本，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm tsx prisma/seed-talk.ts',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run',
      '',
    ].join('\n'),
  );
  process.exit(1);
}

const prisma = new PrismaClient();

type TalkSeed = {
  employeeNo: string;
  talkAt: string;
  type: string;
  secrecy: TalkSecrecy;
  topic: string;
  content: string;
  talkerUsername: string;
  participants: Array<{ role: TalkParticipantRole; name: string; employeeNo?: string }>;
};

const TALK_SEEDS: TalkSeed[] = [
  {
    employeeNo: 'NV0001',
    talkAt: '2026-11-05',
    type: 'ROUTINE',
    secrecy: TalkSecrecy.NORMAL,
    topic: '四季度例行沟通',
    content:
      '1. 确认本季度裁剪工位产出稳定，日均 420 片；\n2. 员工反馈自动裁床送料台高度偏低，已转设备科；\n3. 下季度安排裁片检验技能复训。',
    talkerUsername: 'leader01',
    participants: [
      { role: TalkParticipantRole.TALKER, name: '邓文雄', employeeNo: 'NV0006' },
      { role: TalkParticipantRole.PARTICIPANT, name: '阮文安', employeeNo: 'NV0001' },
      { role: TalkParticipantRole.RECORDER, name: '裴氏兰', employeeNo: 'NV0007' },
    ],
  },
  {
    employeeNo: 'NV0004',
    talkAt: '2026-11-10',
    type: 'CARE',
    secrecy: TalkSecrecy.INTERNAL,
    topic: '家庭情况关怀跟进',
    content:
      '员工反映家中长辈住院需短期调整班次，已与班组长协调本周转早班，后续两周跟踪出勤。',
    talkerUsername: 'hr01',
    participants: [
      { role: TalkParticipantRole.TALKER, name: '裴氏兰', employeeNo: 'NV0007' },
      { role: TalkParticipantRole.PARTICIPANT, name: '范氏容', employeeNo: 'NV0004' },
    ],
  },
  {
    employeeNo: 'NV0008',
    talkAt: '2026-11-14',
    type: 'DISCIPLINE',
    secrecy: TalkSecrecy.CONFIDENTIAL,
    topic: '连续迟到纪律谈话',
    content:
      '11 月 3 日至 13 日累计迟到 5 次，合计 87 分钟。已书面告知考勤规定，员工承诺按期到岗；如再发生将按员工手册 4.2 条处理。',
    talkerUsername: 'hr01',
    participants: [
      { role: TalkParticipantRole.TALKER, name: '裴氏兰', employeeNo: 'NV0007' },
      { role: TalkParticipantRole.PARTICIPANT, name: '武氏梅', employeeNo: 'NV0008' },
    ],
  },
  {
    employeeNo: 'NV0005',
    talkAt: '2026-11-18',
    type: 'EXIT',
    secrecy: TalkSecrecy.CONFIDENTIAL,
    topic: '离职意向沟通',
    content:
      '员工因返乡计划提出 12 月离职意向，已完成交接安排与社保停缴说明，待部门确认最后工作日。',
    talkerUsername: 'hr01',
    participants: [
      { role: TalkParticipantRole.TALKER, name: '裴氏兰', employeeNo: 'NV0007' },
      { role: TalkParticipantRole.PARTICIPANT, name: '黄文燕', employeeNo: 'NV0005' },
    ],
  },
];

const FOLLOW_UP_SEEDS: Array<{
  topic: string;
  title: string;
  ownerNo: string;
  dueOffset: number;
  status: TalkFollowUpStatus;
  remark: string;
}> = [
  {
    topic: '连续迟到纪律谈话',
    title: '提交 11 月考勤改进承诺书',
    ownerNo: 'NV0008',
    dueOffset: -3,
    status: 'PENDING',
    remark: '人事复核后归档',
  },
  {
    topic: '连续迟到纪律谈话',
    title: '每周一到岗情况回访',
    ownerNo: 'NV0006',
    dueOffset: 3,
    status: 'PENDING',
    remark: '班组长口头回访并记录',
  },
  {
    topic: '家庭情况关怀跟进',
    title: '确认早班排班执行情况',
    ownerNo: 'NV0007',
    dueOffset: -1,
    status: 'DONE',
    remark: '已按新班次执行，无异常',
  },
  {
    topic: '四季度例行沟通',
    title: '安排裁片检验技能复训',
    ownerNo: 'NV0001',
    dueOffset: 6,
    status: 'PENDING',
    remark: '与培训中心对接排期',
  },
];

async function main(): Promise<void> {
  let created = 0;
  let skipped = 0;

  for (const seed of TALK_SEEDS) {
    const employee = await prisma.employee.findFirst({
      where: { employeeNo: seed.employeeNo, deletedAt: null },
      select: { id: true, deptId: true },
    });
    if (!employee) {
      console.warn(`跳过：员工 ${seed.employeeNo} 不存在`);
      continue;
    }
    const talker = await prisma.user.findFirst({
      where: { username: seed.talkerUsername },
      select: { id: true, displayName: true },
    });
    const talkAt = new Date(`${seed.talkAt}T00:00:00.000Z`);

    const existing = await prisma.talkRecord.findFirst({
      where: { employeeId: employee.id, talkAt, topic: seed.topic },
      select: { id: true },
    });
    if (existing) {
      skipped += 1;
      continue;
    }

    const participantIds = new Map<string, string>();
    for (const p of seed.participants) {
      if (!p.employeeNo) continue;
      const row = await prisma.employee.findFirst({
        where: { employeeNo: p.employeeNo },
        select: { id: true },
      });
      if (row) participantIds.set(p.employeeNo, row.id);
    }

    await prisma.talkRecord.create({
      data: {
        employeeId: employee.id,
        talkAt,
        type: seed.type,
        secrecy: seed.secrecy,
        topic: seed.topic,
        content: seed.content,
        talkerId: talker?.id ?? null,
        talkerName: talker?.displayName ?? seed.participants[0]?.name ?? null,
        deptId: employee.deptId,
        createdBy: talker?.id ?? null,
        updatedBy: talker?.id ?? null,
        participants: {
          create: seed.participants.map((p, index) => ({
            role: p.role,
            name: p.name,
            employeeId: p.employeeNo ? (participantIds.get(p.employeeNo) ?? null) : null,
            userId: null,
            sortOrder: index,
          })),
        },
      },
    });
    created += 1;
  }

  console.log(`谈话记录演示数据：新建 ${created} 条，已存在跳过 ${skipped} 条`);

  // ---- 跟进事项演示数据（M2-02），按「谈话主题 + 事项」幂等，截止日期相对今天 ----
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  let fuCreated = 0;
  let fuSkipped = 0;
  for (const fu of FOLLOW_UP_SEEDS) {
    const talk = await prisma.talkRecord.findFirst({
      where: { topic: fu.topic, deletedAt: null },
      select: { id: true },
    });
    if (!talk) {
      console.warn(`跳过跟进事项：谈话主题「${fu.topic}」不存在`);
      continue;
    }
    const exists = await prisma.talkFollowUp.findFirst({
      where: { talkId: talk.id, title: fu.title },
      select: { id: true },
    });
    if (exists) {
      fuSkipped += 1;
      continue;
    }
    const owner = await prisma.employee.findFirst({
      where: { employeeNo: fu.ownerNo, deletedAt: null },
      select: { id: true, displayName: true },
    });
    const dueDate = new Date(today);
    dueDate.setUTCDate(dueDate.getUTCDate() + fu.dueOffset);
    await prisma.talkFollowUp.create({
      data: {
        talkId: talk.id,
        title: fu.title,
        ownerId: owner?.id ?? null,
        ownerName: owner?.displayName ?? null,
        dueDate,
        status: fu.status,
        doneAt: fu.status === 'DONE' ? new Date() : null,
        remark: fu.remark,
      },
    });
    fuCreated += 1;
  }
  console.log(`跟进事项演示数据：新建 ${fuCreated} 条，已存在跳过 ${fuSkipped} 条`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });