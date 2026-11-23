/**
 * 种子数据（rule.md §4.5 / task.md M0-09）
 * 幂等：按唯一键 upsert，可重复执行。
 * 演示账号口令仅用于开发环境，上线前必须修改。
 */
import { PrismaClient, DeptType, EmployeeType, EmploymentStatus, Gender, ScopeType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { PERMISSIONS, hasPermission } from '@em/shared';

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
    description: '员工档案、技能、谈话、考核、考试全量维护', patterns: ['employee:*', 'talk:*', 'appraisal:*', 'exam:*', 'analytics:*', 'system:dept:read', 'system:dict:read', 'system:dict:manage'],
    scopes: [{ type: ScopeType.ALL }],
  },
  {
    code: 'WORKSHOP_MANAGER', nameZh: '车间经理', nameVi: 'Quản đốc xưởng', nameEn: 'Workshop Manager',
    description: '本车间范围内的人事、考核、考试查看与部分维护', patterns: ['employee:profile:read', 'employee:profile:update', 'employee:skill:*', 'talk:*', 'appraisal:*', 'exam:task:read', 'exam:result:read', 'analytics:employee:read', 'system:dept:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'WS01' }, { type: ScopeType.DEPT, code: 'WS02' }],
  },
  {
    code: 'DEPT_SUPERVISOR', nameZh: '部门主管', nameVi: 'Trưởng bộ phận', nameEn: 'Dept. Supervisor',
    description: '本部门员工查看、谈话与考核录入', patterns: ['employee:profile:read', 'employee:skill:read', 'talk:*', 'appraisal:record:*', 'exam:task:read', 'exam:result:read', 'system:dept:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'DP0101' }],
  },
  {
    code: 'TEAM_LEADER', nameZh: '班组长', nameVi: 'Tổ trưởng', nameEn: 'Team Leader',
    description: '本班组员工查看、谈话记录、考核查看', patterns: ['employee:profile:read', 'talk:record:*', 'appraisal:record:read', 'appraisal:record:create', 'exam:task:read', 'exam:result:read', 'election:vote:cast'],
    scopes: [{ type: ScopeType.DEPT, code: 'TM010101' }],
  },
  {
    code: 'EXAMINER', nameZh: '考官', nameVi: 'Giám khảo', nameEn: 'Examiner',
    description: '题库、试卷、考试下发与阅卷', patterns: ['exam:question:*', 'exam:paper:*', 'exam:task:*', 'exam:attempt:grade', 'exam:result:read', 'employee:profile:read'],
    scopes: [{ type: ScopeType.DEPT, code: 'F01' }],
  },
  {
    code: 'EMPLOYEE', nameZh: '员工本人', nameVi: 'Nhân viên', nameEn: 'Employee',
    description: '仅查看本人档案、参加考试与投票', patterns: ['employee:profile:read', 'employee:skill:read', 'exam:task:read', 'election:vote:cast'], scopes: [{ type: ScopeType.SELF }],
  },
  {
    code: 'AUDITOR', nameZh: '审计只读', nameVi: 'Kiểm toán chỉ đọc', nameEn: 'Auditor',
    description: '全厂只读 + 审计日志', patterns: ['employee:profile:read', 'system:audit:read', 'analytics:*', 'exam:result:read'], scopes: [{ type: ScopeType.ALL }],
  },
];

type EmployeeSeed = {
  employeeNo: string; nameZh: string; nameVi: string; gender: Gender; deptCode: string;
  employeeType: EmployeeType; positionName: string; hireDate: string; phone: string;
  idCardMask: string; currentTask: string;
};

const EMPLOYEE_SEEDS: EmployeeSeed[] = [
  { employeeNo: 'NV0001', nameZh: '阮文安', nameVi: 'Nguyễn Văn An', gender: Gender.MALE, deptCode: 'TM010101', employeeType: EmployeeType.STAFF, positionName: '裁剪工', hireDate: '2021-03-15', phone: '0901234001', idCardMask: '001****2345', currentTask: '面料裁剪' },
  { employeeNo: 'NV0002', nameZh: '陈氏平', nameVi: 'Trần Thị Bình', gender: Gender.FEMALE, deptCode: 'TM010101', employeeType: EmployeeType.STAFF, positionName: '裁剪工', hireDate: '2022-07-01', phone: '0901234002', idCardMask: '001****2346', currentTask: '裁片检验' },
  { employeeNo: 'NV0003', nameZh: '黎文强', nameVi: 'Lê Văn Cường', gender: Gender.MALE, deptCode: 'TM010102', employeeType: EmployeeType.STAFF, positionName: '裁剪工', hireDate: '2020-11-20', phone: '0901234003', idCardMask: '001****2347', currentTask: '自动裁床操作' },
  { employeeNo: 'NV0004', nameZh: '范氏容', nameVi: 'Phạm Thị Dung', gender: Gender.FEMALE, deptCode: 'TM010201', employeeType: EmployeeType.STAFF, positionName: '缝纫工', hireDate: '2023-01-09', phone: '0901234004', idCardMask: '001****2348', currentTask: '平车缝制' },
  { employeeNo: 'NV0005', nameZh: '黄文燕', nameVi: 'Hoàng Văn Em', gender: Gender.MALE, deptCode: 'TM020101', employeeType: EmployeeType.STAFF, positionName: '包装工', hireDate: '2023-05-06', phone: '0901234005', idCardMask: '001****2349', currentTask: '成衣折叠' },
  { employeeNo: 'NV0006', nameZh: '邓文雄', nameVi: 'Đặng Văn Hùng', gender: Gender.MALE, deptCode: 'TM010101', employeeType: EmployeeType.CADRE, positionName: '班组长', hireDate: '2018-02-12', phone: '0901234006', idCardMask: '001****2350', currentTask: '班组排产与质量' },
  { employeeNo: 'NV0007', nameZh: '裴氏兰', nameVi: 'Bùi Thị Lan', gender: Gender.FEMALE, deptCode: 'ADM', employeeType: EmployeeType.CADRE, positionName: '人事专员', hireDate: '2019-08-19', phone: '0901234007', idCardMask: '001****2351', currentTask: '人事与考勤' },
  { employeeNo: 'NV0008', nameZh: '武氏梅', nameVi: 'Vũ Thị Mai', gender: Gender.FEMALE, deptCode: 'TM010201', employeeType: EmployeeType.STAFF, positionName: '缝纫工', hireDate: '2024-04-02', phone: '0901234008', idCardMask: '001****2352', currentTask: '锁边' },
];

const DICT_SEEDS: { code: string; nameZh: string; nameVi: string; items: [string, string, string][] }[] = [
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
    const parentPath = d.parentCode ? deptPathByCode.get(d.parentCode)! : '/';
    const level = d.parentCode ? (deptLevelByCode.get(d.parentCode) ?? 1) + 1 : 1;
    const path = `${parentPath}${d.id}/`;
    deptIdByCode.set(d.code, d.id);
    deptPathByCode.set(d.code, path);
    deptLevelByCode.set(d.code, level);
    await prisma.dept.upsert({
      where: { code: d.code },
      update: { nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn ?? null, type: d.type, parentId: d.parentCode ? deptIdByCode.get(d.parentCode)! : null, path, level, sortOrder: d.sortOrder },
      create: { id: d.id, code: d.code, nameZh: d.nameZh, nameVi: d.nameVi, nameEn: d.nameEn ?? null, type: d.type, parentId: d.parentCode ? deptIdByCode.get(d.parentCode)! : null, path, level, sortOrder: d.sortOrder },
    });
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
    { username: 'admin', password: 'Admin@1234', displayName: '系统管理员', roles: ['SUPER_ADMIN'] },
    { username: 'hr01', password: 'Hr@123456', displayName: '人事专员 裴氏兰', roles: ['HR_ADMIN'], employeeNo: 'NV0007' },
    { username: 'mgr01', password: 'Mgr@123456', displayName: '车间经理', roles: ['WORKSHOP_MANAGER'] },
    { username: 'leader01', password: 'Lead@123456', displayName: '班组长 邓文雄', roles: ['TEAM_LEADER'], employeeNo: 'NV0006' },
    { username: 'worker01', password: 'Work@123456', displayName: '员工 阮文安', roles: ['EMPLOYEE'], employeeNo: 'NV0001' },
  ];

  // employees 先于 users 建立关联，这里先写员工
  console.log('--- 5/7 employees ---');
  for (const e of EMPLOYEE_SEEDS) {
    const deptId = deptIdByCode.get(e.deptCode)!;
    const ancestors = DEPT_SEEDS.filter((d) => deptPathByCode.get(e.deptCode)!.includes(`/${d.id}/`));
    const workshop = ancestors.find((a) => a.type === DeptType.WORKSHOP);
    const department = ancestors.find((a) => a.type === DeptType.DEPARTMENT);
    const team = ancestors.find((a) => a.type === DeptType.TEAM);
    await prisma.employee.upsert({
      where: { employeeNo: e.employeeNo },
      update: {},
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
        workshopId: workshop ? deptIdByCode.get(workshop.code) : null,
        departmentId: department ? deptIdByCode.get(department.code) : null,
        teamId: team ? deptIdByCode.get(team.code) : null,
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
  }
  console.log(`  employees: ${EMPLOYEE_SEEDS.length}`);

  console.log('--- 6/7 users (linked) ---');
  for (const u of USER_SEEDS) {
    const employee = u.employeeNo ? await prisma.employee.findUnique({ where: { employeeNo: u.employeeNo } }) : null;
    const user = await prisma.user.upsert({
      where: { username: u.username },
      update: { displayName: u.displayName, employeeId: employee?.id ?? null },
      create: {
        id: randomUUID(),
        username: u.username,
        password: await bcrypt.hash(u.password, 10),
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

  console.log('--- 7/7 dicts & skills ---');
  for (const d of DICT_SEEDS) {
    const dict = await prisma.dict.upsert({
      where: { code: d.code },
      update: { nameZh: d.nameZh, nameVi: d.nameVi },
      create: { id: randomUUID(), code: d.code, nameZh: d.nameZh, nameVi: d.nameVi },
    });
    for (let i = 0; i < d.items.length; i++) {
      const [key, zh, vi] = d.items[i];
      await prisma.dictItem.upsert({
        where: { dictId_itemKey: { dictId: dict.id, itemKey: key } },
        update: { labelZh: zh, labelVi: vi, sortOrder: i },
        create: { id: randomUUID(), dictId: dict.id, itemKey: key, labelZh: zh, labelVi: vi, sortOrder: i },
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
  for (const [code, zh, vi, category] of SKILL_SEEDS) {
    const skill = await prisma.skill.upsert({
      where: { code },
      update: { nameZh: zh, nameVi: vi, category },
      create: { id: randomUUID(), code, nameZh: zh, nameVi: vi, category },
    });
    for (let lv = 1; lv <= 5; lv++) {
      await prisma.skillLevel.upsert({
        where: { skillId_level: { skillId: skill.id, level: lv } },
        update: {},
        create: {
          id: randomUUID(), skillId: skill.id, level: lv,
          descZh: `${zh} ${lv} 级`, descVi: `${vi} cấp ${lv}`,
        },
      });
    }
  }
  console.log('  dicts & skills done');

  console.log('SEED OK');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());