/**
 * 角色预设（ROLE_PRESETS）—— 角色与授权的唯一来源。
 *
 * 背景（M6-31）：此前角色预设只写在 `apps/api/prisma/seed-demo.ts` 的 ROLE_SEEDS 里，
 * 而 seed-demo 在 M6-30-6 已被 `SEED_DEMO=1` 硬闸挡住；生产首次部署走
 * `apps/api/scripts/init-admin.mjs`，该脚本只建 SUPER_ADMIN —— 结果空库上线后除超管
 * 之外一个预设角色都没有，车间开账号时选不到角色。
 * 因此把预设上移到 shared：演示种子（seed-demo.ts）与生产初始化（init-admin.mjs）
 * 共用同一份定义，不会漂移。
 *
 * patterns 是权限码通配模式（`*` 结尾表示前缀通配，见 permissions.ts 的 hasPermission）。
 * scopes 里 DEPT 且**不写 deptCode** 表示「按账号所属员工部门动态解析」：
 * 一个角色即可服务全部车间，管理员开账号时只需把账号关联到该车间员工，
 * 新增车间也不用回来改角色（解析逻辑见 apps/api/src/core/access/access.service.ts）。
 */
import type { DataScopeType } from './types';

export interface RolePresetScope {
  type: DataScopeType;
  /** DEPT 范围绑定的部门 code（演示库用）；省略 = 按账号所属员工部门解析 */
  deptCode?: string;
}

export interface RolePreset {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  description: string;
  patterns: string[];
  scopes: RolePresetScope[];
}

export const ROLE_PRESETS: RolePreset[] = [
  {
    code: 'SUPER_ADMIN',
    nameZh: '超级管理员',
    nameVi: 'Quản trị hệ thống',
    nameEn: 'Super Admin',
    description: '拥有全部功能与全厂数据权限',
    patterns: ['*'],
    scopes: [{ type: 'ALL' }],
  },
  {
    code: 'HR_ADMIN',
    nameZh: '人事管理员',
    nameVi: 'Quản trị nhân sự',
    nameEn: 'HR Admin',
    description: '员工档案、技能、谈话、考核、考试全量维护',
    patterns: [
      'employee:*',
      'talk:*',
      'appraisal:*',
      'exam:*',
      'analytics:*',
      'election:*',
      'system:dept:read',
      'system:dict:read',
      'system:dict:manage',
    ],
    scopes: [{ type: 'ALL' }],
  },
  {
    code: 'WORKSHOP_MANAGER',
    nameZh: '车间经理',
    nameVi: 'Quản đốc xưởng',
    nameEn: 'Workshop Manager',
    description: '本车间范围内的人事、考核、考试查看与部分维护',
    patterns: [
      'employee:profile:read',
      'employee:profile:update',
      'employee:skill:*',
      'employee:certificate:*',
      'talk:*',
      'appraisal:*',
      'exam:task:read',
      'exam:attempt:read',
      'exam:result:read',
      'analytics:employee:read',
      'analytics:exam:read',
      'election:plan:read',
      'election:vote:read',
      'election:result:read',
      'system:dept:read',
    ],
    scopes: [
      { type: 'DEPT', deptCode: 'WS01' },
      { type: 'DEPT', deptCode: 'WS02' },
    ],
  },
  {
    // M6-31 新增：车间登记员。
    // 定位：车间文员/统计员，只负责把本车间员工基础信息录进系统（原 WORKSHOP_MANAGER 只有 update、
    // 没有 create/import，车间拿到账号也建不了新员工，这是车间登记场景的真实缺口）。
    // 边界：不给 employee:profile:delete（避免误删档案）、不给 employee:sensitive:read（身份证/银行卡
    // 等明文仍走 HR_ADMIN）、不给考试/评选/分析/系统管理的任何码；系统管理只给 system:dept:read，
    // 因为新增员工表单必须选部门（EmployeeFormDialog 调 deptApi.tree()），缺这个码部门下拉为空、建不了人。
    code: 'WORKSHOP_CLERK',
    nameZh: '车间登记员',
    nameVi: 'Nhân viên đăng ký xưởng',
    nameEn: 'Workshop Clerk',
    description: '本车间员工基础信息登记（新增/编辑/导入/导出）与证书维护，不含删除、敏感字段明文、考试评选分析与系统管理',
    patterns: [
      'employee:profile:read',
      'employee:profile:create',
      'employee:profile:update',
      'employee:profile:import',
      'employee:profile:export',
      'employee:certificate:*',
      'system:dept:read',
    ],
    scopes: [{ type: 'DEPT' }],
  },
  {
    code: 'DEPT_SUPERVISOR',
    nameZh: '部门主管',
    nameVi: 'Trưởng bộ phận',
    nameEn: 'Dept. Supervisor',
    description: '本部门员工查看、谈话与考核录入',
    patterns: [
      'employee:profile:read',
      'employee:skill:read',
      'employee:certificate:read',
      'talk:*',
      'appraisal:record:*',
      'exam:task:read',
      'exam:attempt:read',
      'exam:result:read',
      'analytics:exam:read',
      'analytics:employee:read',
      'election:plan:read',
      'election:plan:manage',
      'election:vote:read',
      'election:result:read',
      'system:dept:read',
    ],
    scopes: [{ type: 'DEPT', deptCode: 'DP0101' }],
  },
  {
    code: 'TEAM_LEADER',
    nameZh: '班组长',
    nameVi: 'Tổ trưởng',
    nameEn: 'Team Leader',
    description: '本班组员工查看、谈话记录、考核查看',
    patterns: [
      'employee:profile:read',
      'talk:record:*',
      'talk:followup:*',
      'appraisal:record:read',
      'appraisal:record:create',
      'appraisal:record:update',
      'exam:task:read',
      'exam:attempt:read',
      'exam:result:read',
      'analytics:exam:read',
      'analytics:employee:read',
      'election:plan:read',
      'election:vote:cast',
      'election:vote:read',
      'election:result:read',
    ],
    scopes: [{ type: 'DEPT', deptCode: 'TM010101' }],
  },
  {
    code: 'EXAMINER',
    nameZh: '考官',
    nameVi: 'Giám khảo',
    nameEn: 'Examiner',
    description: '题库、试卷、考试下发与阅卷',
    patterns: [
      'exam:question:*',
      'exam:knowledge-point:*',
      'exam:paper:*',
      'exam:task:*',
      'exam:attempt:read',
      'exam:attempt:grade',
      'exam:grading',
      'exam:result:read',
      'exam:result:publish',
      'exam:result:export',
      'employee:profile:read',
    ],
    scopes: [{ type: 'DEPT', deptCode: 'F01' }],
  },
  {
    code: 'EMPLOYEE',
    nameZh: '员工本人',
    nameVi: 'Nhân viên',
    nameEn: 'Employee',
    description: '仅查看本人档案、本人考核结果、参加考试与投票',
    patterns: [
      'employee:profile:read',
      'employee:skill:read',
      'employee:certificate:read',
      'appraisal:record:read',
      'appraisal:record:appeal',
      'exam:task:read',
      'election:vote:cast',
      'election:vote:read',
    ],
    scopes: [{ type: 'SELF' }],
  },
  {
    code: 'AUDITOR',
    nameZh: '审计只读',
    nameVi: 'Kiểm toán chỉ đọc',
    nameEn: 'Auditor',
    description: '全厂只读 + 审计日志',
    patterns: [
      'employee:profile:read',
      'system:audit:read',
      'appraisal:record:read',
      'analytics:*',
      'exam:result:read',
      'election:result:read',
    ],
    scopes: [{ type: 'ALL' }],
  },
];