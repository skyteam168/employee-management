/**
 * 前后端 + MCP 共用的类型定义（rule.md §2：shared 不依赖任何运行时框架）。
 */

// ===== 通用响应 =====
export interface ApiResponse<T = unknown> {
  code: number;
  message: string;
  data: T;
  traceId: string;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
  keyword?: string;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ===== 组织 =====
export type DeptType = 'FACTORY' | 'WORKSHOP' | 'DEPARTMENT' | 'TEAM';

export interface DeptNode {
  id: string;
  parentId: string | null;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  type: DeptType;
  path: string;
  level: number;
  sortOrder: number;
  leaderEmployeeId?: string | null;
  status: number;
  employeeCount?: number;
  children?: DeptNode[];
}

// ===== 权限 / 身份 =====
export type DataScopeType = 'ALL' | 'DEPT' | 'SELF';

export interface RoleSummary {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
}

export interface DataScopeItem {
  scopeType: DataScopeType;
  scopeId: string | null;
}

export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  employeeId: string | null;
  roles: RoleSummary[];
  permissions: string[];
  dataScopes: DataScopeItem[];
  /** 数据范围展开后的组织 id（后端计算，前端只用于展示提示） */
  scopedDeptIds?: string[];
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: CurrentUser;
}

// ===== 员工 =====
export type Gender = 'MALE' | 'FEMALE' | 'UNKNOWN';
export type EmployeeType = 'STAFF' | 'CADRE';
export type EmploymentStatus = 'PROBATION' | 'ACTIVE' | 'SUSPENDED' | 'RESIGNED';

export interface EmployeeListItem {
  id: string;
  employeeNo: string;
  displayName: string;
  nameZh?: string | null;
  nameVi: string;
  gender: Gender;
  deptId: string;
  deptName?: string | null;
  workshopName?: string | null;
  positionName?: string | null;
  employeeType: EmployeeType;
  employmentStatus: EmploymentStatus;
  hireDate: string;
  phone?: string | null;
  mobile?: string | null;
  photoFileId?: string | null;
}

export interface EmployeeDetail extends EmployeeListItem {
  nameEn?: string | null;
  deptNameVi?: string | null;
  departmentName?: string | null;
  teamName?: string | null;
  version?: number;
  birthDate?: string | null;
  nationality?: string | null;
  idCardNo?: string | null;
  idCardNoMask?: string | null;
  idIssueDate?: string | null;
  idIssuePlace?: string | null;
  maritalStatus?: string | null;
  workshopId?: string | null;
  departmentId?: string | null;
  teamId?: string | null;
  positionId?: string | null;
  leaveDate?: string | null;
  resignReason?: string | null;
  currentTask?: string | null;
  currentStation?: string | null;
  currentShift?: string | null;
  email?: string | null;
  homeAddress?: string | null;
  permanentAddress?: string | null;
  hobbies?: string | null;
  habits?: string | null;
  note?: string | null;
  createdAt: string;
  updatedAt: string;
  /** 后端标记哪些字段被脱敏，前端据此显示"无权限查看"提示 */
  maskedFields?: string[];
}

/** Excel 导入的逐行错误（row 为 Excel 行号） */
export interface EmployeeImportRowError {
  row: number;
  employeeNo?: string;
  message: string;
}

export interface EmployeeImportResult {
  total: number;
  created: number;
  failed: number;
  errors: EmployeeImportRowError[];
}

// ===== 审计 =====
export interface AuditLogItem {
  id: string;
  createdAt: string;
  username?: string | null;
  module: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  method?: string | null;
  path?: string | null;
  ip?: string | null;
  success: boolean;
  durationMs?: number | null;
  traceId?: string | null;
}

// ===== 语言 =====
export type AppLocale = 'zh-CN' | 'vi-VN' | 'en-US';
export const APP_LOCALES: AppLocale[] = ['zh-CN', 'vi-VN', 'en-US'];

// ===== 员工子表（M1-01）=====
export type ContractStatus = 'ACTIVE' | 'EXPIRED' | 'TERMINATED';

export interface EmployeeEducationItem {
  id: string;
  employeeId: string;
  school: string;
  major?: string | null;
  degree?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  graduated: boolean;
  remark?: string | null;
  createdAt: string;
}

export interface EmployeeContractItem {
  id: string;
  employeeId: string;
  contractNo: string;
  contractType: string;
  startDate: string;
  endDate?: string | null;
  signDate?: string | null;
  status: ContractStatus;
  remark?: string | null;
  createdAt: string;
}

export interface EmployeeTransferItem {
  id: string;
  employeeId: string;
  fromDeptId?: string | null;
  fromDeptName?: string | null;
  toDeptId: string;
  toDeptName?: string | null;
  transferDate: string;
  reason?: string | null;
  remark?: string | null;
  createdAt: string;
}

export interface EmployeeEmergencyItem {
  id: string;
  employeeId: string;
  contactName: string;
  relation?: string | null;
  phone?: string | null;
  address?: string | null;
  createdAt: string;
}

/** 调动表单可选部门（按当前账号数据范围返回） */
export interface DeptOption {
  id: string;
  nameZh: string;
  nameVi: string;
  type: DeptType;
}// ===== 技能库与岗位要求矩阵（M1-05）=====

/** 技能库列表项（含引用计数，删除前据此提示） */
export interface SkillItem {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  /** 分类，如「裁剪」「质量」 */
  category?: string | null;
  status: number;
  /** 已定义的等级条数（正常为 5） */
  levelCount: number;
  /** 已评定该技能的员工数 */
  employeeCount: number;
  /** 引用该技能的岗位要求条数 */
  requirementCount: number;
  updatedAt: string;
}

/** 单条等级定义（1–5 级） */
export interface SkillLevelItem {
  level: number;
  descZh: string;
  descVi: string;
  descEn?: string | null;
}

export interface SkillDetail extends SkillItem {
  levels: SkillLevelItem[];
}

/** 岗位下拉项（矩阵左侧选择用） */
export interface PositionOption {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  deptId?: string | null;
  level: number;
  status: number;
}

/** 岗位技能要求行 */
export interface PositionSkillItem {
  skillId: string;
  skillCode: string;
  skillNameZh: string;
  skillNameVi: string;
  category?: string | null;
  requiredLevel: number;
}

export interface PositionSkillMatrix {
  position: PositionOption;
  items: PositionSkillItem[];
}// ===== 员工技能与证书（M1-06）=====

/** 证书状态：按到期日与今天的天数差判定；无到期日视为长期有效 */
export type CertificateStatus = 'PERMANENT' | 'VALID' | 'EXPIRING' | 'EXPIRED';

/** 员工技能评定行（含岗位应达等级对比） */
export interface EmployeeSkillItem {
  id: string;
  skillId: string;
  skillCode: string;
  skillNameZh: string;
  skillNameVi: string;
  category?: string | null;
  level: number;
  /** 当前等级对应的中/越文评定标准 */
  levelDescZh?: string | null;
  levelDescVi?: string | null;
  assessedAt?: string | null;
  /** 评定人显示名 */
  assessedByName?: string | null;
  remark?: string | null;
  /** 岗位应达等级；员工未挂岗位或该岗位无此技能要求时为 null */
  requiredLevel?: number | null;
  /** 已评定等级低于岗位要求，需要补技能 */
  gap: boolean;
}

/** 员工证书 */
export interface CertificateItem {
  id: string;
  certName: string;
  certNo?: string | null;
  issuer?: string | null;
  issueDate?: string | null;
  expireDate?: string | null;
  remark?: string | null;
  /** 距到期天数：负数=已过期，null=无到期日（长期有效） */
  daysLeft?: number | null;
  status: CertificateStatus;
}

/** 到期提醒列表行（带员工与部门信息） */
export interface ExpiringCertificateItem extends CertificateItem {
  employeeId: string;
  employeeNo: string;
  displayName: string;
  deptNameZh?: string | null;
  deptNameVi?: string | null;
}

/** 到期提醒汇总（窗口天数累计口径） */
export interface CertificateExpirySummary {
  /** 已过期 */
  expired: number;
  /** 30 天内到期（含今天） */
  within30: number;
  /** 60 天内到期（累计） */
  within60: number;
  /** 90 天内到期（累计） */
  within90: number;
}

export interface CertificateExpiryResult {
  /** 提醒窗口天数 */
  days: number;
  summary: CertificateExpirySummary;
  items: ExpiringCertificateItem[];
}

// ===== 员工 360 视图（M1-04）=====

/**
 * 区块状态：
 * - READY：数据可取，items 为真实数据；
 * - FORBIDDEN：当前账号无该区块权限（不报错，前端显示"无权限"占位）；
 * - MODULE_PENDING：数据源所属里程碑（M2 谈话/考核、M3 考试）尚未落地，契约先定死。
 */
export type Employee360SectionStatus = 'READY' | 'FORBIDDEN' | 'MODULE_PENDING';

export interface Employee360Section<T> {
  status: Employee360SectionStatus;
  total: number;
  items: T[];
}

/** 考核记录（M2 数据源，M1-04 仅定契约） */
export interface EmployeeAppraisalItem {
  id: string;
  /** 考核周期，如 2026-11 */
  period: string;
  score: number;
  grade?: string | null;
  assessedAt?: string | null;
  assessorName?: string | null;
  remark?: string | null;
}

/** 谈话记录（M2 数据源，M1-04 仅定契约） */
export interface EmployeeTalkItem {
  id: string;
  /** 谈话日期 YYYY-MM-DD */
  talkAt: string;
  /** 谈话类型：入职/转正/绩效/离职等，取值由 M2 字典决定 */
  type?: string | null;
  topic: string;
  content?: string | null;
  talkerName?: string | null;
}

/** 考试记录（M3 数据源，M1-04 仅定契约） */
export interface EmployeeExamItem {
  id: string;
  paperName: string;
  /** 交卷时间 YYYY-MM-DD */
  examAt?: string | null;
  score?: number | null;
  passed?: boolean | null;
}

/** 技能区块：附带缺口统计，前端不用再遍历 */
export interface Employee360SkillSection extends Employee360Section<EmployeeSkillItem> {
  /** 已评定等级低于岗位要求的条数 */
  gapCount: number;
  /** 岗位有要求且员工已有评定的条数 */
  requiredCount: number;
}

/** 证书区块：附带本人在用证书的到期汇总（与提醒页同一口径） */
export interface Employee360CertificateSection extends Employee360Section<CertificateItem> {
  summary: CertificateExpirySummary;
}

/** 员工 360 聚合视图（GET /employees/:id/360） */
export interface Employee360View {
  /** 档案概览：复用 EmployeeDetail，数据范围/脱敏/审计与档案页一致 */
  profile: EmployeeDetail;
  skills: Employee360SkillSection;
  certificates: Employee360CertificateSection;
  talks: Employee360Section<EmployeeTalkItem>;
  appraisals: Employee360Section<EmployeeAppraisalItem>;
  exams: Employee360Section<EmployeeExamItem>;
  /** 聚合生成时间（ISO） */
  generatedAt: string;
}