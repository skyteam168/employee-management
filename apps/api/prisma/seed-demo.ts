/**
 * 演示数据种子（M6-30-6 改名，原 prisma/seed.ts）
 *
 * ⚠ 本文件是**演示数据**播种器：14 名演示员工、8 个演示账号、Agent 演示客户端、
 *   演示考核模板与字典。**禁止在正式库执行**。生产首次部署请用：
 *     RUN_SEED=1 ./infra/deploy.sh   →  apps/api/scripts/init-admin.mjs（只建权限基线 + 管理员）
 *
 * 幂等：按唯一键 upsert，可重复执行。
 * 演示账号口令不入库：从环境变量 SEED_<KEY>_PASSWORD 或 prisma/seed-credentials.local.json 读取（见 seed-credentials.example.json）。
 */
import { PrismaClient, DeptType, EmployeeType, EmploymentStatus, Gender, ScopeType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'crypto';
import { DICT_ENUM_SEEDS, PERMISSIONS, hasPermission } from '@em/shared';
import { readFileSync } from 'fs';
import { join } from 'path';

// ===== 生产防线（M6-30-6）：演示数据一律不准进正式库 =====
// 不设 SEED_DEMO=1 直接拒绝执行。这样即便有人在生产机上误跑 `pnpm db:seed`
// 或 `prisma migrate reset`（迁移后会触发 seed），也不会把假员工、假账号灌进去。
if (process.env.SEED_DEMO !== '1') {
  console.error(
    [
      '',
      '✖ 拒绝执行：prisma/seed-demo.ts 是演示数据播种器，只允许在开发/演示环境使用。',
      '',
      '  · 本地演示环境确需播种：SEED_DEMO=1 pnpm --filter @em/api prisma:seed',
      '  · 生产首次部署建管理员：RUN_SEED=1 ./infra/deploy.sh（走 scripts/init-admin.mjs）',
      '  · 正式库去演示化：node scripts/prune-demo.mjs --dry-run（见 docs/部署与配置手册.md）',
      '',
    ].join('\n'),
  );
  process.exit(1);
}


/**
 * M6-30-6：生成 ≥12 位随机口令（去掉易混字符 0/O/1/l/I），
 * 保证同时含大写、小写和数字，作为未配置时的兜底初始口令。
 */
function randomPassword(length = 14): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = randomBytes(length);
  let tail = '';
  for (let i = 0; i < length; i += 1) tail += alphabet[bytes[i] % alphabet.length];
  // 首尾固定为大写字母 + 数字，保证一定能通过「字母+数字」校验
  return `K${tail}9`;
}

/**
 * 演示账号初始口令：口令本身不入库。
 * 优先级：环境变量 SEED_<KEY>_PASSWORD（如 SEED_ADMIN_PASSWORD）
 *   → prisma/seed-credentials.local.json（结构见 seed-credentials.example.json，该文件已被 .gitignore 忽略）。
 */
function seedPwd(key: string): string {
  const envKey = `SEED_${key.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}_PASSWORD`;
  const fromEnv = process.env[envKey];
  if (fromEnv) return fromEnv;
  try {
    const raw = readFileSync(join(__dirname, 'seed-credentials.local.json'), 'utf8');
    const obj = JSON.parse(raw) as Record<string, string>;
    if (obj[key]) return obj[key];
  } catch {
    // 文件不存在或解析失败，统一走下方报错
  }
  // M6-30-6：两者都没配置时，不再用任何固定弱口令，改为生成随机口令并打印一次。
  // 生产不会走到这里（seed-demo 已被 SEED_DEMO=1 硬闸拦住）。
  const generated = randomPassword(14);
  console.warn(
    `[seed] 未配置 ${envKey}，已为「${key}」生成随机初始口令（只打印这一次）：${generated}`,
  );
  return generated;
}

const prisma = new PrismaClient();

/** 去越南语声调（用于 nameViNormalized 检索列） */
function normalizeVi(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

type DeptSeed = {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string;
  type: DeptType;
  parentCode: string | null;
  sortOrder: number;
};

const DEPT_SEEDS: DeptSeed[] = [
  { id: randomUUID(), code: 'F01', nameZh: '福盈制衣厂', nameVi: 'Nhà máy May Phú Doanh', nameEn: 'Flyknit Garment Factory', type: DeptType.FACTORY, parentCode: null, sortOrder: 1 },
  { id: randomUUID(), code: 'WS01', nameZh: '一车间', nameVi: 'Xưởng 1', nameEn: 'Workshop 1', type: DeptType.WORKSHOP, parentCode: 'F01', sortOrder: 1 },
  { id: randomUUID(), code: 'WS02', nameZh: '二车间', nameVi: 'Xưởng 2', nameEn: 'Workshop 2', type: DeptType.WORKSHOP, parentCode: 'F01', sortOrder: 2 },
  { id: randomUUID(), code: 'DP0101', nameZh: '裁剪部', nameVi: 'Bộ phận Cắt', nameEn: 'Cutting Dept.', type: DeptType.DEPARTMENT, parentCode: 'WS01', sortOrder: 1 },
  { id: randomUUID(), code: 'DP0102', nameZh: '缝制部', nameVi: 'Bộ phận May', nameEn: 'Sewing Dept.', type: DeptType.DEPARTMENT, parentCode: 'WS01', sortOrder: 2 },
  { id: randomUUID(), code: 'DP0201', nameZh: '包装部', nameVi: 'Bộ phận Đóng gói', nameEn: 'Packing Dept.', type: DeptType.DEPARTMENT, parentCode: 'WS02', sortOrder: 1 },
  { id: randomUUID(), code: 'TM010101', nameZh: '裁剪A班', nameVi: 'Tổ Cắt A', nameEn: 'Cutting Team A', type: DeptType.TEAM, parentCode: 'DP0101', sortOrder: 1 },
  { id: randomUUID(), code: 'TM010102', nameZh: '裁剪B班', nameVi: 'Tổ Cắt B', nameEn: 'Cutting Team B', type: DeptType.TEAM, parentCode: 'DP0101', sortOrder: 2 },
  { id: randomUUID(), code: 'TM010201', nameZh: '缝制A班', nameVi: 'Tổ May A', nameEn: 'Sewing Team A', type: DeptType.TEAM, parentCode: 'DP0102', sortOrder: 1 },
  { id: randomUUID(), code: 'TM020101', nameZh: '包装A班', nameVi: 'Tổ Đóng gói A', nameEn: 'Packing Team A', type: DeptType.TEAM, parentCode: 'DP0201', sortOrder: 1 },
  { id: randomUUID(), code: 'ADM', nameZh: '行政部', nameVi: 'Bộ phận Hành chính', nameEn: 'Administration', type: DeptType.DEPARTMENT, parentCode: 'F01', sortOrder: 9 },
];

type RoleSeed = {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  description: string;
  patterns: string[];
  scopes: { type: ScopeType; code?: string }[];
};

const ROLE_SEEDS: RoleSeed[] = [
  {
    code: 'SUPER_ADMIN', nameZh: '超级管理员', nameVi: 'Quản trị hệ thống', nameEn: 'Super Admin',
    description: '拥有全部功能与全厂数据权限', patterns: ['*'], scopes: [{ type: ScopeType.ALL }],
  },
  {
    code: 'HR_ADMIN', nameZh: '人事管理员', nameVi: 'Quản trị nhân sự', nameEn: 'HR Admin',
    description: '员工档案、技能、谈话、考核、考试全量维护', patterns: ['employee:*', 'talk:*', 'appraisal:*', 'exam:*', 'analytics:*', 'election:*', 'system:dept:read', 'system:dict:read', 'system:dict:manage'],
    scopes: [{ type: ScopeType.ALL }],
  },
  {
    code: 'WORKSHOP_MANAGER', nameZh: '车间经理', nameVi: 'Quản đốc xưởng', nameEn: 'Workshop Manager',
    description: '本车间范围内的人事、考核、考试查看与部分维护', patterns: ['employee:profile:read', 'employee:profile:update', 'employee:skill:*', 'employee:certificate:*', 'talk:*', 'appraisal:*', 'exam:task:read', 'exam:attempt:read', 'exam:result:read', 'analytics:employee:read', 'analytics:exam:read', 'election:plan:read', 'election:vote:read', 'election:result:read', 'system:dept:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'WS01' }, { type: ScopeType.DEPT, code: 'WS02' }],
  },
  {
    code: 'DEPT_SUPERVISOR', nameZh: '部门主管', nameVi: 'Trưởng bộ phận', nameEn: 'Dept. Supervisor',
    description: '本部门员工查看、谈话与考核录入', patterns: ['employee:profile:read', 'employee:skill:read', 'employee:certificate:read', 'talk:*', 'appraisal:record:*', 'exam:task:read', 'exam:attempt:read', 'exam:result:read', 'analytics:exam:read', 'analytics:employee:read', 'election:plan:read', 'election:plan:manage', 'election:vote:read', 'election:result:read', 'system:dept:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'DP0101' }],
  },
  {
    code: 'TEAM_LEADER', nameZh: '班组长', nameVi: 'Tổ trưởng', nameEn: 'Team Leader',
    description: '本班组员工查看、谈话记录、考核查看', patterns: ['employee:profile:read', 'talk:record:*', 'talk:followup:*', 'appraisal:record:read', 'appraisal:record:create', 'appraisal:record:update', 'exam:task:read', 'exam:attempt:read', 'exam:result:read', 'analytics:exam:read', 'analytics:employee:read', 'election:plan:read', 'election:vote:cast', 'election:vote:read', 'election:result:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'TM010101' }],
  },
  {
    code: 'EXAMINER', nameZh: '考官', nameVi: 'Giám khảo', nameEn: 'Examiner',
    description: '题库、试卷、考试下发与阅卷', patterns: ['exam:question:*', 'exam:knowledge-point:*', 'exam:paper:*', 'exam:task:*', 'exam:attempt:read', 'exam:attempt:grade', 'exam:grading', 'exam:result:read', 'exam:result:publish', 'exam:result:export', 'employee:profile:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'F01' }],
  },
  {
    code: 'EMPLOYEE', nameZh: '员工本人', nameVi: 'Nhân viên', nameEn: 'Employee',
    description: '仅查看本人档案、本人考核结果、参加考试与投票', patterns: ['employee:profile:read', 'employee:skill:read', 'employee:certificate:read', 'appraisal:record:read', 'appraisal:record:appeal', 'exam:task:read', 'election:vote:cast', 'election:vote:read'], scopes: [{ type: ScopeType.SELF }],
  },
  {
    code: 'AUDITOR', nameZh: '审计只读', nameVi: 'Kiểm toán chỉ đọc', nameEn: 'Auditor',
    description: '全厂只读 + 审计日志', patterns: ['employee:profile:read', 'system:audit:read', 'appraisal:record:read', 'analytics:*', 'exam:result:read', 'election:result:read'], scopes: [{ type: ScopeType.ALL }],
  },
];

type EmployeeSeed = {
  employeeNo: string; nameZh: string; nameVi: string; gender: Gender; deptCode: string;
  employeeType: EmployeeType; positionName: string; /** 关联岗位编码，用于技能要求对比 */ positionCode?: string;
  hireDate: string; phone: string;
  idCardMask: string; currentTask: string;
};

const EMPLOYEE_SEEDS: EmployeeSeed[] = [
  { employeeNo: 'NV0001', nameZh: '阮文安', nameVi: 'Nguyễn Văn An', gender: Gender.MALE, deptCode: 'TM010101', employeeType: EmployeeType.STAFF, positionName: '裁剪工', positionCode: 'P003', hireDate: '2021-03-15', phone: '0901234001', idCardMask: '001****2345', currentTask: '面料裁剪' },
  { employeeNo: 'NV0002', nameZh: '陈氏平', nameVi: 'Trần Thị Bình', gender: Gender.FEMALE, deptCode: 'TM010101', employeeType: EmployeeType.STAFF, positionName: '裁剪工', positionCode: 'P003', hireDate: '2022-07-01', phone: '0901234002', idCardMask: '001****2346', currentTask: '裁片检验' },
  { employeeNo: 'NV0003', nameZh: '黎文强', nameVi: 'Lê Văn Cường', gender: Gender.MALE, deptCode: 'TM010102', employeeType: EmployeeType.STAFF, positionName: '裁剪工', positionCode: 'P003', hireDate: '2020-11-20', phone: '0901234003', idCardMask: '001****2347', currentTask: '自动裁床操作' },
  { employeeNo: 'NV0004', nameZh: '范氏容', nameVi: 'Phạm Thị Dung', gender: Gender.FEMALE, deptCode: 'TM010201', employeeType: EmployeeType.STAFF, positionName: '缝纫工', positionCode: 'P001', hireDate: '2023-01-09', phone: '0901234004', idCardMask: '001****2348', currentTask: '平车缝制' },
  { employeeNo: 'NV0005', nameZh: '黄文燕', nameVi: 'Hoàng Văn Em', gender: Gender.MALE, deptCode: 'TM020101', employeeType: EmployeeType.STAFF, positionName: '包装工', hireDate: '2023-05-06', phone: '0901234005', idCardMask: '001****2349', currentTask: '成衣折叠' },
  { employeeNo: 'NV0006', nameZh: '邓文雄', nameVi: 'Đặng Văn Hùng', gender: Gender.MALE, deptCode: 'TM010101', employeeType: EmployeeType.CADRE, positionName: '班组长', positionCode: 'P005', hireDate: '2018-02-12', phone: '0901234006', idCardMask: '001****2350', currentTask: '班组排产与质量' },
  { employeeNo: 'NV0007', nameZh: '裴氏兰', nameVi: 'Bùi Thị Lan', gender: Gender.FEMALE, deptCode: 'ADM', employeeType: EmployeeType.CADRE, positionName: '人事专员', hireDate: '2019-08-19', phone: '0901234007', idCardMask: '001****2351', currentTask: '人事与考勤' },
  { employeeNo: 'NV0008', nameZh: '武氏梅', nameVi: 'Vũ Thị Mai', gender: Gender.FEMALE, deptCode: 'TM010201', employeeType: EmployeeType.STAFF, positionName: '缝纫工', positionCode: 'P001', hireDate: '2024-04-02', phone: '0901234008', idCardMask: '001****2352', currentTask: '锁边' },
  // M4-03：4 个班组各补到 3 名一线员工（排名样本 ≥ minSample=3；NV0006 为班组长，不计入班组样本人数）
  { employeeNo: 'NV0009', nameZh: '武文德', nameVi: 'Vũ Văn Đức', gender: Gender.MALE, deptCode: 'TM010101', employeeType: EmployeeType.STAFF, positionName: '裁剪工', positionCode: 'P003', hireDate: '2023-08-14', phone: '0901234009', idCardMask: '001****2353', currentTask: '裁片分片' },
  { employeeNo: 'NV0010', nameZh: '黄氏秋', nameVi: 'Hoàng Thị Thu', gender: Gender.FEMALE, deptCode: 'TM010102', employeeType: EmployeeType.STAFF, positionName: '裁剪工', positionCode: 'P003', hireDate: '2023-03-20', phone: '0901234010', idCardMask: '001****2354', currentTask: '拉布' },
  { employeeNo: 'NV0011', nameZh: '阮文海', nameVi: 'Nguyễn Văn Hải', gender: Gender.MALE, deptCode: 'TM010102', employeeType: EmployeeType.STAFF, positionName: '裁剪工', positionCode: 'P003', hireDate: '2024-06-11', phone: '0901234011', idCardMask: '001****2355', currentTask: '自动裁床操作' },
  { employeeNo: 'NV0012', nameZh: '陈文俊', nameVi: 'Trần Văn Tuấn', gender: Gender.MALE, deptCode: 'TM010201', employeeType: EmployeeType.STAFF, positionName: '缝纫工', positionCode: 'P001', hireDate: '2023-09-04', phone: '0901234012', idCardMask: '001****2356', currentTask: '平车缝制' },
  { employeeNo: 'NV0013', nameZh: '黎氏香', nameVi: 'Lê Thị Hương', gender: Gender.FEMALE, deptCode: 'TM020101', employeeType: EmployeeType.STAFF, positionName: '包装工', hireDate: '2024-01-15', phone: '0901234013', idCardMask: '001****2357', currentTask: '成衣折叠' },
  { employeeNo: 'NV0014', nameZh: '范文俊', nameVi: 'Phạm Văn Tuấn', gender: Gender.MALE, deptCode: 'TM020101', employeeType: EmployeeType.STAFF, positionName: '包装工', hireDate: '2024-11-25', phone: '0901234014', idCardMask: '001****2358', currentTask: '装箱标签' },
];

const DICT_SEEDS: { code: string; nameZh: string; nameVi: string; nameEn?: string; items: [string, string, string, string?][] }[] = [
  {
    code: 'employee_type', nameZh: '员工类型', nameVi: 'Loại nhân viên',
    items: [['STAFF', '员工', 'Nhân viên'], ['CADRE', '干部', 'Cán bộ']],
  },
  {
    code: 'employment_status', nameZh: '任职状态', nameVi: 'Trạng thái làm việc',
    items: [['PROBATION', '试用', 'Thử việc'], ['ACTIVE', '在职', 'Đang làm việc'], ['SUSPENDED', '停职', 'Tạm nghỉ'], ['RESIGNED', '离职', 'Đã nghỉ việc']],
  },
  {
    code: 'gender', nameZh: '性别', nameVi: 'Giới tính',
    items: [['MALE', '男', 'Nam'], ['FEMALE', '女', 'Nữ'], ['UNKNOWN', '未知', 'Không rõ']],
  },
  {
    code: 'talk_type', nameZh: '谈话类型', nameVi: 'Loại trao đổi',
    items: [['ONBOARD', '入职谈话', 'Trao đổi nhận việc'], ['ROUTINE', '例行谈话', 'Trao đổi định kỳ'], ['DISCIPLINE', '纪律谈话', 'Trao đổi kỷ luật'], ['EXIT', '离职谈话', 'Trao đổi nghỉ việc'], ['CARE', '关怀谈话', 'Trao đổi động viên']],
  },
  {
    code: 'appraisal_level', nameZh: '考核等级', nameVi: 'Mức đánh giá',
    items: [['A', '优秀', 'Xuất sắc'], ['B', '良好', 'Tốt'], ['C', '合格', 'Đạt'], ['D', '待改进', 'Cần cải thiện']],
  },
  // M6-28：国籍 / 婚姻状况 / 班次，数据源统一取 @em/shared，避免脚本与种子各写一份
  ...DICT_ENUM_SEEDS.map((d) => ({
    code: d.code,
    nameZh: d.nameZh,
    nameVi: d.nameVi,
    nameEn: d.nameEn,
    items: d.items.map((i) => [i.code, i.zh, i.vi, i.en] as [string, string, string, string]),
  })),
];

async function main() {
  console.log('--- 1/7 permissions ---');
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: p.code },
      update: { nameZh: p.nameZh, nameVi: p.nameVi, nameEn: p.nameEn, module: p.module, type: p.type as any, parentCode: p.parentCode ?? null, routePath: p.routePath ?? null, icon: p.icon ?? null, sortOrder: p.sortOrder },
      create: { id: randomUUID(), code: p.code, nameZh: p.nameZh, nameVi: p.nameVi, nameEn: p.nameEn, module: p.module, type: p.type as any, parentCode: p.parentCode ?? null, routePath: p.routePath ?? null, icon: p.icon ?? null, sortOrder: p.sortOrder },
    });
  }
  const allPerms = await prisma.permission.findMany();
  console.log(`  permissions: ${allPerms.length}`);

  console.log('--- 2/7 depts ---');
  const deptIdByCode = new Map<string, string>();
  const deptPathByCode = new Map<string, string>();
  const deptLevelByCode = new Map<string, number>();
  for (const d of DEPT_SEEDS) {
    // 先 upsert 拿到库里的真实 id，再算 path / parentId —— 直接拿种子里的随机 id
    // 会导致二次执行时 parentId 指向不存在的行（M1-05 复跑 seed 时踩到 P2003）
    const parentId = d.parentCode ? deptIdByCode.get(d.parentCode) ?? null : null;
    const level = d.parentCode ? (deptLevelByCode.get(d.parentCode) ?? 1) + 1 : 1;
    const saved = await prisma.dept.upsert({
      where: { code: d.code },
      update: { nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn ?? null, type: d.type, parentId, level, sortOrder: d.sortOrder },
      create: { id: d.id, code: d.code, nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn ?? null, type: d.type, parentId, path: '/', level, sortOrder: d.sortOrder },
    });
    const parentPath = d.parentCode ? deptPathByCode.get(d.parentCode)! : '/';
    const path = `${parentPath}${saved.id}/`;
    if (saved.path !== path) await prisma.dept.update({ where: { id: saved.id }, data: { path } });
    deptIdByCode.set(d.code, saved.id);
    deptPathByCode.set(d.code, path);
    deptLevelByCode.set(d.code, level);
  }
  console.log(`  depts: ${DEPT_SEEDS.length}`);

  console.log('--- 3/7 roles & grants ---');
  for (const r of ROLE_SEEDS) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { nameZh: r.nameZh, nameVi: r.nameVi, nameEn: r.nameEn, description: r.description, isSystem: true },
      create: { id: randomUUID(), code: r.code, nameZh: r.nameZh, nameVi: r.nameVi, nameEn: r.nameEn, description: r.description, isSystem: true },
    });

    const granted = allPerms.filter((p) => r.patterns.some((pat) => hasPermission([pat], p.code)));
    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    if (granted.length > 0) {
      await prisma.rolePermission.createMany({
        data: granted.map((g) => ({ roleId: role.id, permissionId: g.id })),
        skipDuplicates: true,
      });
    }

    await prisma.roleDataScope.deleteMany({ where: { roleId: role.id } });
    const scopes = r.scopes.map((s) => ({
      id: randomUUID(),
      roleId: role.id,
      scopeType: s.type,
      scopeId: s.code ? deptIdByCode.get(s.code) ?? null : null,
    }));
    await prisma.roleDataScope.createMany({ data: scopes });
    console.log(`  ${r.code}: ${granted.length} perms, ${scopes.length} scopes`);
  }

  console.log('--- 4/7 users ---');
  type UserSeed = { username: string; password: string; displayName: string; roles: string[]; employeeNo?: string };
  const USER_SEEDS: UserSeed[] = [
    { username: 'admin', password: seedPwd('admin'), displayName: '系统管理员', roles: ['SUPER_ADMIN'] },
    { username: 'hr01', password: seedPwd('hr01'), displayName: '人事专员 裴氏兰', roles: ['HR_ADMIN'], employeeNo: 'NV0007' },
    { username: 'mgr01', password: seedPwd('mgr01'), displayName: '车间经理', roles: ['WORKSHOP_MANAGER'] },
    { username: 'leader01', password: seedPwd('leader01'), displayName: '班组长 邓文雄', roles: ['TEAM_LEADER'], employeeNo: 'NV0006' },
    { username: 'worker01', password: seedPwd('worker01'), displayName: '员工 阮文安', roles: ['EMPLOYEE'], employeeNo: 'NV0001' },
  ];

  // employees 先于 users 建立关联，这里先写员工
  /** 按部门编码沿 parentCode 链取祖先（车间 / 部门 / 班组），不依赖 DEPT_SEEDS 里的随机 id */
  const parentCodeOf = new Map(DEPT_SEEDS.map((d) => [d.code, d.parentCode] as const));
  const deptSeedByCode = new Map(DEPT_SEEDS.map((d) => [d.code, d] as const));
  const ancestorsOf = (code: string): DeptSeed[] => {
    const list: DeptSeed[] = [];
    const self = deptSeedByCode.get(code);
    if (self) list.push(self); // 自身也算（班组员工 deptId 即班组，teamId = 自身）
    let cur = parentCodeOf.get(code) ?? null;
    let guard = 0;
    while (cur && guard++ < 20) {
      const seed = deptSeedByCode.get(cur);
      if (seed) list.push(seed);
      cur = parentCodeOf.get(cur) ?? null;
    }
    return list;
  };
  console.log('--- 5/7 employees ---');
  for (const e of EMPLOYEE_SEEDS) {
    const deptId = deptIdByCode.get(e.deptCode)!;
    // 祖先按**部门编码**链推导（不能用 DEPT_SEEDS 里的随机 id：重跑 seed 时部门已存在 id 不同，会导致车间/部门/班组为 null）
    const ancestors = ancestorsOf(e.deptCode);
    const workshop = ancestors.find((a) => a.type === DeptType.WORKSHOP);
    const department = ancestors.find((a) => a.type === DeptType.DEPARTMENT);
    const team = ancestors.find((a) => a.type === DeptType.TEAM);
    const orgIds = {
      deptId,
      workshopId: workshop ? (deptIdByCode.get(workshop.code) ?? null) : null,
      departmentId: department ? (deptIdByCode.get(department.code) ?? null) : null,
      teamId: team ? (deptIdByCode.get(team.code) ?? null) : null,
    };
    const savedEmp = await prisma.employee.upsert({
      where: { employeeNo: e.employeeNo },
      update: {},
      select: { id: true, deptId: true, workshopId: true, departmentId: true, teamId: true },
      create: {
        id: randomUUID(),
        employeeNo: e.employeeNo,
        nameZh: e.nameZh,
        nameVi: e.nameVi,
        nameViNormalized: normalizeVi(e.nameVi),
        displayName: `${e.nameVi} (${e.nameZh})`,
        gender: e.gender,
        birthDate: new Date('1995-06-01'),
        nationality: 'Việt Nam',
        idCardNoMask: e.idCardMask,
        deptId,
        workshopId: orgIds.workshopId,
        departmentId: orgIds.departmentId,
        teamId: orgIds.teamId,
        positionName: e.positionName,
        employeeType: e.employeeType,
        employmentStatus: EmploymentStatus.ACTIVE,
        hireDate: new Date(e.hireDate),
        currentTask: e.currentTask,
        currentShift: '白班',
        phone: e.phone,
        mobile: e.phone,
        homeAddress: 'TP. Hồ Chí Minh',
        hobbies: 'Bóng đá',
        habits: 'Đi làm sớm',
      },
    });
    // 自愈：历史数据里车间/部门/班组为 null 的员工（旧版祖先判定抛错导致）按当前主档补齐
    if (
      savedEmp.deptId !== orgIds.deptId ||
      savedEmp.workshopId !== orgIds.workshopId ||
      savedEmp.departmentId !== orgIds.departmentId ||
      savedEmp.teamId !== orgIds.teamId
    ) {
      await prisma.employee.update({ where: { id: savedEmp.id }, data: orgIds });
    }
  }
  console.log(`  employees: ${EMPLOYEE_SEEDS.length}`);

  console.log('--- 6/7 users (linked) ---');
  for (const u of USER_SEEDS) {
    const employee = u.employeeNo ? await prisma.employee.findUnique({ where: { employeeNo: u.employeeNo } }) : null;
    const user = await prisma.user.upsert({
      where: { username: u.username },
      update: {
        displayName: u.displayName,
        employeeId: employee?.id ?? null,
        // 种子账号密码以本文件为准，重跑 seed 即同步（否则历史密码残留，冒烟/文档账号不一致）
        password: await bcrypt.hash(u.password, 10),
        mustChangePassword: true,
      },
      create: {
        id: randomUUID(),
        username: u.username,
        password: await bcrypt.hash(u.password, 10),
        mustChangePassword: true,
        displayName: u.displayName,
        employeeId: employee?.id ?? null,
      },
    });
    await prisma.userRole.deleteMany({ where: { userId: user.id } });
    for (const rc of u.roles) {
      const role = await prisma.role.findUnique({ where: { code: rc } });
      if (role) await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
    }
    console.log(`  ${u.username} -> ${u.roles.join(',')}`);
  }

  console.log('--- 6/7 workers (M3-05 参与人账号) ---');
  // 决策 1：为考试参与人中无账号的人建号；用户名 = 工号，角色 EMPLOYEE，首次登录强制改密。
  // 只对「不存在」的账号建号，已存在的一律不动（不重置密码、不改角色），保证 seed 可重复执行。
  const WORKER_INIT_PASSWORD = seedPwd('workerInit');
  const WORKER_ACCOUNT_SEEDS: { employeeNo: string; displayName: string }[] = [
    { employeeNo: 'NV0002', displayName: '员工 陈氏平' },
    { employeeNo: 'NV0003', displayName: '员工 黎文强' },
    { employeeNo: 'NV0004', displayName: '员工 范氏容' },
    { employeeNo: 'NV0008', displayName: '员工 武氏梅' },
  ];
  const employeeRole = await prisma.role.findUnique({ where: { code: 'EMPLOYEE' } });
  for (const w of WORKER_ACCOUNT_SEEDS) {
    const existed = await prisma.user.findUnique({ where: { username: w.employeeNo } });
    if (existed) {
      console.log(`  ${w.employeeNo}: 已存在，跳过`);
      continue;
    }
    const employee = await prisma.employee.findUnique({ where: { employeeNo: w.employeeNo } });
    if (!employee) {
      console.log(`  ${w.employeeNo}: 无员工档案，跳过`);
      continue;
    }
    const created = await prisma.user.create({
      data: {
        id: randomUUID(),
        username: w.employeeNo,
        password: await bcrypt.hash(WORKER_INIT_PASSWORD, 10),
        displayName: employee.nameZh ?? w.displayName,
        employeeId: employee.id,
        mustChangePassword: true,
      },
    });
    if (employeeRole) {
      await prisma.userRole.create({ data: { userId: created.id, roleId: employeeRole.id } });
    }
    console.log(`  ${w.employeeNo} -> EMPLOYEE (新建，首次登录强制改密)`);
  }

  console.log('--- 7/7 dicts & skills ---');
  for (const d of DICT_SEEDS) {
    const dict = await prisma.dict.upsert({
      where: { code: d.code },
      update: { nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn ?? null },
      create: { id: randomUUID(), code: d.code, nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn ?? null },
    });
    for (let i = 0; i < d.items.length; i++) {
      const [key, zh, vi, en] = d.items[i];
      await prisma.dictItem.upsert({
        where: { dictId_itemKey: { dictId: dict.id, itemKey: key } },
        update: { labelZh: zh, labelVi: vi, labelEn: en ?? null, sortOrder: i },
        create: { id: randomUUID(), dictId: dict.id, itemKey: key, labelZh: zh, labelVi: vi, labelEn: en ?? null, sortOrder: i },
      });
    }
  }

  const SKILL_SEEDS: [string, string, string, string][] = [
    ['SK001', '平车操作', 'Vận hành máy may bằng', '缝制'],
    ['SK002', '锁边操作', 'Vận hành máy vắt sổ', '缝制'],
    ['SK003', '自动裁床', 'Máy cắt tự động', '裁剪'],
    ['SK004', '面料识别', 'Nhận biết vải', '质量'],
    ['SK005', '成衣检验', 'Kiểm tra thành phẩm', '质量'],
  ];
  // 1–5 级评定标准（M1-05）：[中文标准, 越南语标准]
  const LEVEL_STANDARDS: Record<string, [string, string][]> = {
    SK001: [
      ['入门：能识读工艺卡，在指导下完成直线缝合', 'Cơ bản: đọc phiếu công nghệ, may đường thẳng có hướng dẫn'],
      ['初级：独立完成直线与简单弧线缝合，返修率 ≤5%', 'Sơ cấp: may độc lập đường thẳng và cong đơn giản, tỷ lệ làm lại ≤5%'],
      ['中级：独立完成多道工序，日产量达标准工时 100%', 'Trung cấp: làm độc lập nhiều công đoạn, sản lượng đạt 100% định mức'],
      ['高级：能调机，处理断线、跳针等常见异常', 'Cao cấp: biết chỉnh máy, xử lý đứt chỉ, nhảy mũi'],
      ['专家：能带徒、编写操作要点并参与工艺改进', 'Chuyên gia: kèm cặp, viết điểm kỹ thuật và cải tiến công nghệ'],
    ],
    SK002: [
      ['入门：了解锁边机结构与安全操作', 'Cơ bản: hiểu cấu tạo máy vắt sổ và an toàn vận hành'],
      ['初级：独立完成直线锁边，边缘整齐不脱线', 'Sơ cấp: vắt sổ đường thẳng độc lập, mép gọn không tuột chỉ'],
      ['中级：能按款式调整针距与差动，独立换线', 'Trung cấp: chỉnh bước kim, vi sai theo mã hàng, tự thay chỉ'],
      ['高级：处理跳针、断线、卷边等异常', 'Cao cấp: xử lý nhảy mũi, đứt chỉ, cuộn mép'],
      ['专家：带徒与工序改善，参与设备参数标准制定', 'Chuyên gia: kèm cặp, cải tiến công đoạn, xây dựng chuẩn tham số máy'],
    ],
    SK003: [
      ['入门：了解裁床安全规程与排料基本概念', 'Cơ bản: hiểu quy định an toàn máy cắt và khái niệm giác sơ đồ'],
      ['初级：能按样板铺布、上机执行裁片程序', 'Sơ cấp: trải vải theo rập, chạy chương trình cắt'],
      ['中级：独立完成排料优化，材料利用率达标', 'Trung cấp: giác sơ đồ độc lập, đạt định mức sử dụng vải'],
      ['高级：能修改裁片参数，处理断刀与偏移', 'Cao cấp: sửa tham số chi tiết, xử lý gãy dao và lệch'],
      ['专家：主导新款排料方案与裁床工艺标准', 'Chuyên gia: chủ trì phương án giác sơ đồ mã mới và chuẩn công nghệ cắt'],
    ],
    SK004: [
      ['入门：能区分常用针织与梭织面料', 'Cơ bản: phân biệt vải dệt kim và dệt thoi thông dụng'],
      ['初级：按手感与组织识别常见面料成分', 'Sơ cấp: nhận biết thành phần vải theo cảm giác và kiểu dệt'],
      ['中级：能判断面料疵点与色差等级', 'Trung cấp: đánh giá lỗi vải và cấp độ lệch màu'],
      ['高级：能出具面料检验判定与处理意见', 'Cao cấp: kết luận kiểm tra vải và đề xuất xử lý'],
      ['专家：建立面料判定标准并培训检验人员', 'Chuyên gia: xây dựng chuẩn đánh giá vải và đào tạo nhân viên'],
    ],
    SK005: [
      ['入门：了解 AQL 抽样与成衣检验流程', 'Cơ bản: hiểu lấy mẫu AQL và quy trình kiểm hàng'],
      ['初级：按检验清单完成外观检验', 'Sơ cấp: kiểm ngoại quan theo bảng kiểm'],
      ['中级：独立判定尺寸与外观缺陷等级', 'Trung cấp: tự đánh giá lỗi kích thước và ngoại quan'],
      ['高级：处理客诉件，追溯缺陷产生原因', 'Cao cấp: xử lý hàng khiếu nại, truy nguyên nhân lỗi'],
      ['专家：制定检验标准，主导质量改善项目', 'Chuyên gia: xây dựng tiêu chuẩn kiểm, chủ trì dự án cải tiến chất lượng'],
    ],
  };

  for (const [code, zh, vi, category] of SKILL_SEEDS) {
    const skill = await prisma.skill.upsert({
      where: { code },
      update: { nameZh: zh, nameVi: vi, category },
      create: { id: randomUUID(), code, nameZh: zh, nameVi: vi, category },
    });
    const standards = LEVEL_STANDARDS[code];
    for (let lv = 1; lv <= 5; lv++) {
      const [descZh, descVi] = standards?.[lv - 1] ?? [`${zh} ${lv} 级`, `${vi} cấp ${lv}`];
      await prisma.skillLevel.upsert({
        where: { skillId_level: { skillId: skill.id, level: lv } },
        update: { descZh, descVi },
        create: { id: randomUUID(), skillId: skill.id, level: lv, descZh, descVi },
      });
    }
  }
  console.log('  dicts & skills done');

  // 岗位与岗位技能要求（M1-05：技能矩阵需要岗位维度）
  const POSITION_SEEDS: [string, string, string, string, string][] = [
    ['P001', '平车工', 'Công nhân may bằng', 'Sewing Machine Operator', 'WS01'],
    ['P002', '锁边工', 'Công nhân vắt sổ', 'Overlock Operator', 'WS01'],
    ['P003', '裁剪工', 'Công nhân cắt', 'Cutting Operator', 'WS02'],
    ['P004', '质检员', 'Nhân viên QC', 'QC Inspector', 'WS02'],
    ['P005', '班组长', 'Tổ trưởng', 'Team Leader', 'WS01'],
  ];
  for (const [code, zh, vi, en, deptCode] of POSITION_SEEDS) {
    const dept = await prisma.dept.findUnique({ where: { code: deptCode } });
    await prisma.position.upsert({
      where: { code },
      update: { nameZh: zh, nameVi: vi, nameEn: en, deptId: dept?.id ?? null, status: 1 },
      create: {
        id: randomUUID(), code, nameZh: zh, nameVi: vi, nameEn: en,
        deptId: dept?.id ?? null, status: 1,
      },
    });
  }

  // 岗位技能要求示例矩阵（岗位 × 技能 → 应达等级）
  const MATRIX_SEEDS: [string, string, number][] = [
    ['P001', 'SK001', 3], ['P001', 'SK004', 2],
    ['P002', 'SK002', 3], ['P002', 'SK004', 2],
    ['P003', 'SK003', 3], ['P003', 'SK004', 2],
    ['P004', 'SK005', 4], ['P004', 'SK004', 4],
    ['P005', 'SK001', 4], ['P005', 'SK005', 3],
  ];
  for (const [posCode, skillCode, level] of MATRIX_SEEDS) {
    const position = await prisma.position.findUnique({ where: { code: posCode } });
    const skill = await prisma.skill.findUnique({ where: { code: skillCode } });
    if (!position || !skill) continue;
    await prisma.positionSkill.upsert({
      where: { positionId_skillId: { positionId: position.id, skillId: skill.id } },
      update: { requiredLevel: level },
      create: { id: randomUUID(), positionId: position.id, skillId: skill.id, requiredLevel: level },
    });
  }
  console.log('  positions & skill matrix done');

  // 员工主档挂岗位（技能页据此比对岗位应达等级）
  for (const e of EMPLOYEE_SEEDS) {
    if (!e.positionCode) continue;
    const position = await prisma.position.findUnique({ where: { code: e.positionCode } });
    if (!position) continue;
    await prisma.employee.updateMany({
      where: { employeeNo: e.employeeNo },
      data: { positionId: position.id },
    });
  }

  // ===== M1-06 员工技能评定与证书 =====
  const hrUser = await prisma.user.findUnique({ where: { username: 'hr01' } });
  const empIdByNo = new Map(
    (await prisma.employee.findMany({ select: { id: true, employeeNo: true } })).map((e) => [
      e.employeeNo,
      e.id,
    ]),
  );
  const skillIdByCode = new Map(
    (await prisma.skill.findMany({ select: { id: true, code: true } })).map((s) => [s.code, s.id]),
  );

  // [员工工号, 技能编码, 等级]（故意留一条低于岗位要求，便于验证缺口标记）
  const EMPLOYEE_SKILL_SEEDS: [string, string, number][] = [
    ['NV0001', 'SK001', 3],
    ['NV0001', 'SK004', 1],
    ['NV0003', 'SK003', 3],
    ['NV0003', 'SK004', 2],
    ['NV0004', 'SK001', 2],
    ['NV0006', 'SK001', 4],
    ['NV0006', 'SK005', 3],
    ['NV0008', 'SK002', 3],
  ];
  const ASSESSED_AT = new Date('2026-09-15T00:00:00.000Z');
  for (const [employeeNo, skillCode, level] of EMPLOYEE_SKILL_SEEDS) {
    const employeeId = empIdByNo.get(employeeNo);
    const skillId = skillIdByCode.get(skillCode);
    if (!employeeId || !skillId) continue;
    await prisma.employeeSkill.upsert({
      where: { employeeId_skillId: { employeeId, skillId } },
      update: { level, assessedAt: ASSESSED_AT, assessedBy: hrUser?.id ?? null },
      create: {
        id: randomUUID(),
        employeeId,
        skillId,
        level,
        assessedAt: ASSESSED_AT,
        assessedBy: hrUser?.id ?? null,
      },
    });
  }

  // 证书：[工号, 证书名, 证书编号, 发证机构, 到期日偏移天数(null=长期有效)]
  const dayShift = (offset: number): Date => {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + offset);
    return d;
  };
  const CERT_SEEDS: [string, string, string, string, number | null][] = [
    ['NV0001', '特种作业操作证（电工）', 'CERT-E-0001', '越南劳动荣军社会部', 20],
    ['NV0002', '叉车操作证', 'CERT-F-0002', '越南劳动荣军社会部', -8],
    ['NV0003', '特种设备作业证（裁剪设备）', 'CERT-M-0003', '设备厂商培训中心', 75],
    ['NV0004', '焊接与热切割作业证', 'CERT-W-0004', '越南劳动荣军社会部', 55],
    ['NV0006', '质量管理体系内审员', 'CERT-Q-0006', 'SGS Việt Nam', 200],
    ['NV0007', '人力资源管理师（三级）', 'CERT-H-0007', '越南劳动荣军社会部', null],
  ];
  for (const [employeeNo, certName, certNo, issuer, offset] of CERT_SEEDS) {
    const employeeId = empIdByNo.get(employeeNo);
    if (!employeeId) continue;
    const data = {
      certName,
      certNo,
      issuer,
      issueDate: dayShift(offset === null ? -365 : offset - 3 * 365),
      expireDate: offset === null ? null : dayShift(offset),
    };
    const existing = await prisma.employeeCertificate.findFirst({ where: { employeeId, certNo } });
    if (existing) {
      await prisma.employeeCertificate.update({ where: { id: existing.id }, data });
    } else {
      await prisma.employeeCertificate.create({ data: { id: randomUUID(), employeeId, ...data } });
    }
  }
  console.log('  employee skills & certificates done');

  // 考核模板（M2-03）：一条启用 + 一条草稿，覆盖权重与评分区间的正常口径
  const TEMPLATE_SEEDS = [
    {
      code: 'AP-2026-MONTHLY',
      nameZh: '月度综合考核',
      nameVi: 'Đánh giá tổng hợp hàng tháng',
      nameEn: 'Monthly comprehensive appraisal',
      descZh: '面向一线员工的月度综合考核，覆盖质量、效率、安全纪律与团队协作',
      descVi: 'Đánh giá tổng hợp hàng tháng cho công nhân trực tiếp',
      descEn: 'Monthly appraisal for front-line workers',
      status: 'ACTIVE' as const,
      maxScore: 100,
      remark: '每月 5 日前完成上月考核',
      indicators: [
        { nameZh: '工作质量', nameVi: 'Chất lượng công việc', nameEn: 'Work quality', weight: 40, maxScore: 40, sortOrder: 1 },
        { nameZh: '工作效率', nameVi: 'Hiệu suất công việc', nameEn: 'Work efficiency', weight: 30, maxScore: 30, sortOrder: 2 },
        { nameZh: '安全与纪律', nameVi: 'An toàn và kỷ luật', nameEn: 'Safety & discipline', weight: 20, maxScore: 20, sortOrder: 3 },
        { nameZh: '团队协作', nameVi: 'Hợp tác nhóm', nameEn: 'Teamwork', weight: 10, maxScore: 10, sortOrder: 4 },
      ],
      grades: [
        { level: 'A', nameZh: '优秀', nameVi: 'Xuất sắc', nameEn: 'Excellent', minScore: 90, maxScore: 100, sortOrder: 1 },
        { level: 'B', nameZh: '良好', nameVi: 'Tốt', nameEn: 'Good', minScore: 75, maxScore: 89.99, sortOrder: 2 },
        { level: 'C', nameZh: '合格', nameVi: 'Đạt', nameEn: 'Pass', minScore: 60, maxScore: 74.99, sortOrder: 3 },
        { level: 'D', nameZh: '待改进', nameVi: 'Cần cải thiện', nameEn: 'Needs improvement', minScore: 0, maxScore: 59.99, sortOrder: 4 },
      ],
    },
    {
      code: 'AP-2026-PROBATION',
      nameZh: '试用期考核',
      nameVi: 'Đánh giá thời gian thử việc',
      nameEn: 'Probation appraisal',
      descZh: '新员工试用期满转正前的技能与态度评估',
      descVi: 'Đánh giá kỹ năng và thái độ trước khi hết thử việc',
      descEn: 'Skill and attitude check before probation ends',
      status: 'DRAFT' as const,
      maxScore: 100,
      remark: '待 HR 评审后启用',
      indicators: [
        { nameZh: '技能掌握', nameVi: 'Nắm vững kỹ năng', nameEn: 'Skill mastery', weight: 50, maxScore: 50, sortOrder: 1 },
        { nameZh: '学习态度', nameVi: 'Thái độ học hỏi', nameEn: 'Learning attitude', weight: 30, maxScore: 30, sortOrder: 2 },
        { nameZh: '出勤', nameVi: 'Chuyên cần', nameEn: 'Attendance', weight: 20, maxScore: 20, sortOrder: 3 },
      ],
      grades: [
        { level: 'PASS', nameZh: '合格', nameVi: 'Đạt', nameEn: 'Pass', minScore: 60, maxScore: 100, sortOrder: 1 },
        { level: 'FAIL', nameZh: '不合格', nameVi: 'Không đạt', nameEn: 'Fail', minScore: 0, maxScore: 59.99, sortOrder: 2 },
      ],
    },
  ];
  for (const item of TEMPLATE_SEEDS) {
    const existing = await prisma.appraisalTemplate.findFirst({ where: { code: item.code } });
    if (existing) {
      // 已存在则跳过子表重建，避免把演示中改过的模板结构覆盖回去
      continue;
    }
    await prisma.appraisalTemplate.create({
      data: {
        id: randomUUID(),
        code: item.code,
        nameZh: item.nameZh,
        nameVi: item.nameVi,
        nameEn: item.nameEn,
        descZh: item.descZh,
        descVi: item.descVi,
        descEn: item.descEn,
        status: item.status,
        maxScore: item.maxScore,
        totalWeight: item.indicators.reduce((sum, ind) => sum + ind.weight, 0),
        remark: item.remark,
        createdBy: hrUser?.id ?? null,
        updatedBy: hrUser?.id ?? null,
        indicators: { create: item.indicators },
        grades: { create: item.grades },
      },
    });
  }
  console.log('  appraisal templates done');

  // ---- Agent 接入演示数据（M5-00）：仅开发环境，密钥随机生成并只打印一次 ----
  const AGENT_CLIENT_SEEDS = [
    {
      clientId: 'agt_demo_hr',
      name: 'HR 数据分析助手',
      description: '演示用：只读员工检索、技能矩阵与考核结果汇总',
      toolNames: ['employee.search', 'employee.skill_matrix', 'appraisal.list'],
    },
    {
      clientId: 'agt_demo_worker',
      name: '员工自助问答',
      description: '演示用：仅员工检索；写工具默认不授权',
      toolNames: ['employee.search', 'employee.get_profile'],
    },
  ];
  for (const item of AGENT_CLIENT_SEEDS) {
    if (!hrUser) {
      console.log('  跳过 Agent 演示数据：hr01 不存在');
      break;
    }
    const existed = await prisma.agentClient.findUnique({ where: { clientId: item.clientId } });
    if (existed) {
      console.log(`  ${item.clientId}: 已存在，跳过`);
      continue;
    }
    const plainSecret = `sk_demo_${randomUUID().replace(/-/g, '').slice(0, 24)}`;
    const client = await prisma.agentClient.create({
      data: {
        id: randomUUID(),
        clientId: item.clientId,
        clientSecretHash: await bcrypt.hash(plainSecret, 10),
        name: item.name,
        description: item.description,
        ownerUserId: hrUser.id,
      },
    });
    await prisma.agentToolGrant.createMany({
      data: item.toolNames.map((toolName) => ({
        id: randomUUID(),
        agentClientId: client.id,
        toolName,
        mode: toolName.includes('create') ? 'WRITE' : 'READ',
        allowSensitive: false,
        requiresConfirmation: toolName.includes('create'),
      })),
    });
    await prisma.mcpCallLog.createMany({
      data: [
        {
          id: randomUUID(),
          agentClientId: client.id,
          toolName: 'employee.search',
          requestSummary: { keyword: '缝制', pageSize: 20 },
          resultCount: 18,
          maskedFields: null,
          latencyMs: 42,
          success: true,
        },
        {
          id: randomUUID(),
          agentClientId: client.id,
          toolName: 'employee.get_profile',
          requestSummary: { employeeNo: 'E1001' },
          resultCount: 1,
          maskedFields: 'idCard,mobile',
          latencyMs: 35,
          success: true,
        },
        {
          id: randomUUID(),
          agentClientId: client.id,
          toolName: 'appraisal.create_draft',
          requestSummary: { period: '2026-Q4' },
          resultCount: 0,
          latencyMs: 8,
          success: false,
          errorCode: 9102,
        },
      ],
    });
    console.log(`  ${item.clientId} 已创建（演示密钥只打印一次：${plainSecret}）`);
  }

  console.log('SEED OK');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
