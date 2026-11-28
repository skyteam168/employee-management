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
  /** M6-30-6：为 true 时前端必须强制进改密页（后端同样会拦接口） */
  mustChangePassword?: boolean;
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  user: CurrentUser;
  /** 是否必须修改初始密码（批量建号的员工账号首次登录为 true，前端强制跳改密页） */
  mustChangePassword?: boolean;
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
  /**
   * 仅考试块使用（M1-09）：该员工尚未发布成绩的作答条数（判分中 / 待发布）。
   * 只给数量不给分数，避免 360 成为绕过「成绩发布」控制点的旁路。
   */
  pendingCount?: number;
}

/**
 * 考核结果（员工档案 / 360 视图，M2-05 接真实数据）。
 * 只含「考核结果」两种状态：APPROVED 已通过 / APPEALING 申诉中；
 * 字称为模板快照，模板后续改动不会改变历史展示。
 */
export interface EmployeeAppraisalItem {
  id: string;
  /** 记录编号，形如 AR-2026-0001 */
  code?: string;
  /** 考核期间展示串：同月为 YYYY-MM，跨月为 START ~ END */
  period: string;
  /** 考核期间起止 YYYY-MM-DD */
  periodStart?: string | null;
  periodEnd?: string | null;
  /** 加权总分 / 模板满分 */
  score: number;
  maxScore?: number | null;
  /** 等级编码与三语名称（模板快照） */
  grade?: string | null;
  gradeNameZh?: string | null;
  gradeNameVi?: string | null;
  gradeNameEn?: string | null;
  status?: AppraisalRecordStatus;
  templateNameZh?: string | null;
  templateNameVi?: string | null;
  templateNameEn?: string | null;
  /** 复核时间（ISO） */
  assessedAt?: string | null;
  assessorName?: string | null;
  reviewerName?: string | null;
  remark?: string | null;
}

/**
 * 谈话记录（M1-09 B 段接 M2-01 真实数据）。
 * 字段与 /talks 列表行对齐，口径完全一致：正文与附件永不进 360；
 * 机密（CONFIDENTIAL）记录对无 employee:sensitive:read 的账号 contentRestricted=true。
 */
export interface EmployeeTalkItem {
  id: string;
  /** 谈话日期 YYYY-MM-DD */
  talkAt: string;
  /** 谈话类型编码：字典 talk_type 的 itemKey（ONBOARD/ROUTINE/DISCIPLINE/EXIT/CARE） */
  type?: string | null;
  /** 类型三语标签（缺英/越文时回落中文，再回落编码） */
  typeLabelZh?: string | null;
  typeLabelVi?: string | null;
  typeLabelEn?: string | null;
  topic: string;
  /** 机密记录且当前账号无权看正文（360 不返回正文，此标记即遮蔽口径） */
  contentRestricted?: boolean;
  secrecy?: TalkSecrecy;
  talkerName?: string | null;
  deptNameZh?: string | null;
  deptNameVi?: string | null;
  participantCount?: number;
  attachmentCount?: number;
  version?: number;
  createdAt?: string;
}

/**
 * 考试记录（M1-09 B 段接 M3-06/M3-07 已发布成绩）。
 * 只含 publishedAt 非空的作答（与员工端「我的考试」同口径）；
 * 未发布的条数由区块 pendingCount 单独给出，不给分数。
 */
export interface EmployeeExamItem {
  id: string;
  /** 考试任务 id（前端如需跳阅卷抽屉用） */
  taskId?: string | null;
  /** 任务编号与三语名称 */
  taskCode?: string | null;
  taskTitleZh?: string | null;
  taskTitleVi?: string | null;
  taskTitleEn?: string | null;
  /** 试卷编号与三语名称；paperName 为中文回退，兼容旧渲染 */
  paperCode?: string | null;
  paperName: string;
  paperNameZh?: string | null;
  paperNameVi?: string | null;
  paperNameEn?: string | null;
  /** 第几次作答（1..maxAttempts） */
  attemptNo?: number | null;
  /** 交卷时间 YYYY-MM-DD */
  examAt?: string | null;
  score?: number | null;
  /** 试卷满分 / 及格线 */
  maxScore?: number | null;
  passScore?: number | null;
  passed?: boolean | null;
  /** 判分状态：360 只返回 GRADED（已发布会一并带 publishedAt） */
  gradingStatus?: string | null;
  /** 成绩发布时间（ISO） */
  publishedAt?: string | null;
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

// ===== 技能矩阵看板（M1-07）=====

/** 看板单元格：1–5 级人数分布 + 持有人数 + 平均等级 */
export interface SkillBoardCell {
  /** 各级人数，长度固定 5：levelCounts[0] = 1 级人数 */
  levelCounts: number[];
  /** 持有人数（levelCounts 之和） */
  holders: number;
  /** 平均等级（保留两位小数）；无评定记录时为 null */
  avgLevel: number | null;
}

/** 看板技能列（列头 + 全车间合计，用于排序与列合计行） */
export interface SkillBoardSkillColumn {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  category?: string | null;
  /** 所有车间合计持有人数 */
  totalHolders: number;
  /** 所有车间合计各级人数（长度 5） */
  levelCounts: number[];
}

/** 看板车间行（行头 + 该车间单元格） */
export interface SkillBoardWorkshopRow {
  /** 车间 id；null 表示员工未挂车间的归集行 */
  workshopId: string | null;
  workshopCode?: string | null;
  workshopNameZh: string;
  workshopNameVi: string;
  /** 该车间在数据范围内的在职员工数（覆盖率分母） */
  employeeCount: number;
  /** 其中至少有一条技能评定的员工数 */
  assessedEmployeeCount: number;
  /** 已评定人数占比（0–100，保留一位小数） */
  coverageRate: number;
  /** 存在技能缺口（已评定等级低于岗位应达等级）的员工数 */
  gapEmployeeCount: number;
  /** 与 skills 同序 */
  cells: SkillBoardCell[];
}

/** 看板汇总 */
export interface SkillBoardSummary {
  /** 范围内在职员工数 */
  employeeCount: number;
  /** 有技能评定的员工数 */
  assessedEmployeeCount: number;
  /** 覆盖率 0–100（保留一位小数） */
  coverageRate: number;
  /** 技能列数 */
  skillCount: number;
  /** 评定记录条数 */
  assessmentCount: number;
  /** 存在技能缺口的员工数 */
  gapEmployeeCount: number;
  /** 车间行数（含「未归属车间」行） */
  workshopCount: number;
}

/** 单元格着色口径：持有人数 / 平均等级 */
export type SkillBoardMetric = 'HOLDERS' | 'AVG_LEVEL';

/**
 * 技能矩阵看板（GET /skill-board）。
 * 统计口径：当前账号数据范围内的在职员工（试用 + 在职），按员工主档的车间归属（workshopId）聚合。
 */
export interface SkillBoardView {
  summary: SkillBoardSummary;
  /** 技能列，按分类 + 编码排序 */
  skills: SkillBoardSkillColumn[];
  /** 车间行，按车间排序 +（若有）未归属车间行置底 */
  workshops: SkillBoardWorkshopRow[];
  /** 统计生成日期 YYYY-MM-DD（前端展示口径用） */
  generatedDate: string;
}// ===================== 谈话记录（M2-01） =====================

/**
 * 保密级别：
 * - NORMAL 普通：范围内可见全部内容
 * - INTERNAL 内部：范围内可见全部内容，界面加「内部」标识
 * - CONFIDENTIAL 机密：范围内仅可见摘要（日期/类型/主题/谈话人），
 *   正文与附件只对「具备 employee:sensitive:read」或「记录创建人 / 谈话人」开放，
 *   其余账号拿到 contentRestricted=true、content=null、attachments=[]
 */
export type TalkSecrecy = 'NORMAL' | 'INTERNAL' | 'CONFIDENTIAL';

/** 参与人角色：谈话人 / 参与人 / 记录人 */
export type TalkParticipantRole = 'TALKER' | 'PARTICIPANT' | 'RECORDER';

export interface TalkParticipantItem {
  id: string;
  role: TalkParticipantRole;
  name: string;
  /** 参与人为本厂员工时记录员工 id */
  employeeId?: string | null;
  /** 参与人为系统账号时记录用户 id */
  userId?: string | null;
  sortOrder: number;
}

export interface TalkAttachmentItem {
  id: string;
  fileName: string;
  mimeType?: string | null;
  /** 字节数 */
  size: number;
  uploadedAt: string;
}

/** 谈话类型字典标签（三语并出，前端按当前语言取，避免后端猜语言） */
export interface TalkTypeLabel {
  type: string;
  typeLabelZh: string;
  typeLabelVi: string;
  typeLabelEn?: string | null;
}

/** 列表行：不含正文，避免列表接口把全文带出来 */
export interface TalkListItem extends TalkTypeLabel {
  id: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptId?: string | null;
  /** 部门名（中文 / 越南语，前端按当前语言取） */
  deptNameZh?: string | null;
  deptNameVi?: string | null;
  /** 谈话日期 YYYY-MM-DD */
  talkAt: string;
  secrecy: TalkSecrecy;
  topic: string;
  talkerName?: string | null;
  participantCount: number;
  attachmentCount: number;
  /** 机密记录且当前账号无权看正文 */
  contentRestricted: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** 详情：在列表行基础上带正文、参与人、附件 */
export interface TalkDetail extends TalkListItem {
  content?: string | null;
  talkerId?: string | null;
  participants: TalkParticipantItem[];
  attachments: TalkAttachmentItem[];
}

export interface TalkSummary {
  /** 范围内谈话记录总数 */
  total: number;
  /** 本自然月记录数 */
  monthTotal: number;
  /** 机密级别记录数 */
  confidential: number;
  /** 涉及员工数（去重） */
  employeeCount: number;
  /** 按类型的分布，按数量倒序 */
  typeBreakdown: TalkTypeLabelCount[];
}

export interface TalkTypeLabelCount extends TalkTypeLabel {
  count: number;
}

// ===================== 谈话跟进事项（M2-02） =====================

/** 跟进事项状态：待办 / 已完成 */
export type TalkFollowUpStatus = 'PENDING' | 'DONE';

/**
 * 跟进事项（列表行与详情同结构）。
 * 数据范围继承所属谈话记录；逾期口径统一由后端按 dueDate 与服务器当天（UTC 日精度）比较得出，
 * 前端只做渲染，不再自行计算，避免前后端口径漂移。
 */
export interface TalkFollowUpItem {
  id: string;
  /** 所属谈话记录 */
  talkId: string;
  talkTopic: string;
  /** 谈话日期 YYYY-MM-DD */
  talkAt: string;
  /** 被谈话员工 */
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptId?: string | null;
  deptNameZh?: string | null;
  deptNameVi?: string | null;
  /** 事项描述 */
  title: string;
  /** 责任人（本厂员工，可空） */
  ownerId?: string | null;
  ownerNo?: string | null;
  ownerName?: string | null;
  /** 截止日期 YYYY-MM-DD */
  dueDate: string;
  status: TalkFollowUpStatus;
  /** 完成时间（ISO） */
  doneAt?: string | null;
  remark?: string | null;
  /** 逾期天数：待办且已过截止日为 >0，其余为 0 */
  overdueDays: number;
  /** 距截止日剩余天数：当天为 0，已过期为负 */
  daysLeft: number;
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** 跟进待办统计（与待办列表同口径，随筛选条件联动） */
export interface TalkFollowUpSummary {
  total: number;
  pending: number;
  /** 待办且已过截止日 */
  overdue: number;
  /** 待办且 7 天内到期（含当天） */
  dueSoon: number;
  done: number;
}
// ===================== 考核模板（M2-03） =====================

/**
 * 考核模板：全厂配置（不参与数据范围裁剪）。
 * 结构三件套——指标（含权重，合计必须 100%）、模板满分、评分区间（等级分值带，必须连续覆盖 0～满分）。
 */
export type AppraisalTemplateStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

export interface AppraisalTemplateIndicatorItem {
  id: string;
  /** 指标名称三语并出，前端按当前语言取 */
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  /** 权重百分比，0.01 精度 */
  weight: number;
  /** 指标满分 */
  maxScore: number;
  sortOrder: number;
  remark?: string | null;
}

export interface AppraisalTemplateGradeItem {
  id: string;
  /** 等级编码：A/B/C/D 或自定义，模板内唯一 */
  level: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  /** 评分区间 [minScore, maxScore]，含端点 */
  minScore: number;
  maxScore: number;
  sortOrder: number;
}

export interface AppraisalTemplateListItem {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  status: AppraisalTemplateStatus;
  maxScore: number;
  /** 指标权重合计（服务端汇总） */
  totalWeight: number;
  indicatorCount: number;
  gradeCount: number;
  version: number;
  /** ISO 时间串 */
  updatedAt: string;
}

export interface AppraisalTemplateDetail extends AppraisalTemplateListItem {
  descZh?: string | null;
  descVi?: string | null;
  descEn?: string | null;
  remark?: string | null;
  indicators: AppraisalTemplateIndicatorItem[];
  grades: AppraisalTemplateGradeItem[];
  /** 结构是否满足启用条件（权重合计 100 且评分区间连续覆盖 0～满分） */
  structureValid: boolean;
  /** 结构问题清单（服务端给出的可读原因，前端原样展示） */
  structureIssues: string[];
}

/** 模板统计（与列表同口径，随筛选条件联动） */
export interface AppraisalTemplateSummary {
  total: number;
  draft: number;
  active: number;
  archived: number;
  /** 已启用模板的指标条数合计 */
  activeIndicators: number;
}

// ===================== 考核记录（M2-04） =====================

/** 考核记录状态：草稿 → 待复核 → 已通过 / 已驳回；已通过可申诉 */
export type AppraisalRecordStatus = 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'APPEALING';

/** 流程轨迹类型 */
export type AppraisalEventType =
  | 'CREATE'
  | 'UPDATE'
  | 'SUBMIT'
  | 'APPROVE'
  | 'REJECT'
  | 'APPEAL'
  | 'APPEAL_WITHDRAW'
  | 'APPEAL_MAINTAIN'
  | 'APPEAL_ADJUST'
  | 'DELETE';

/** 申诉处理结论：维持原结果 / 改判 */
export type AppraisalAppealResult = 'MAINTAIN' | 'ADJUST';

/** 指标得分明细（指标名称/权重/满分为模板快照） */
export interface AppraisalScoreItem {
  id: string;
  indicatorId?: string | null;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  /** 权重百分比 */
  weight: number;
  /** 指标满分 */
  maxScore: number;
  score: number;
  sortOrder: number;
  remark?: string | null;
}

/** 流程轨迹（时间线） */
export interface AppraisalEventItem {
  id: string;
  type: AppraisalEventType;
  fromStatus?: AppraisalRecordStatus | null;
  toStatus?: AppraisalRecordStatus | null;
  actorId?: string | null;
  actorName?: string | null;
  comment?: string | null;
  /** 改判前后总分（仅 APPEAL_ADJUST） */
  scoreBefore?: number | null;
  scoreAfter?: number | null;
  createdAt: string;
}

export interface AppraisalRecordListItem {
  id: string;
  /** 记录编号，形如 AR-2026-0001 */
  code: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptId?: string | null;
  deptNameZh?: string | null;
  deptNameVi?: string | null;
  deptNameEn?: string | null;
  templateId: string;
  templateCode: string;
  templateNameZh: string;
  templateNameVi: string;
  templateNameEn?: string | null;
  /** 考核期间（YYYY-MM-DD） */
  periodStart: string;
  periodEnd: string;
  /** 加权总分 */
  totalScore: number;
  /** 模板满分 */
  maxScore: number;
  gradeLevel?: string | null;
  gradeNameZh?: string | null;
  gradeNameVi?: string | null;
  gradeNameEn?: string | null;
  status: AppraisalRecordStatus;
  appraiserName?: string | null;
  submittedAt?: string | null;
  reviewedAt?: string | null;
  reviewerName?: string | null;
  appealedAt?: string | null;
  updatedAt: string;
  version: number;
}

export interface AppraisalRecordDetail extends AppraisalRecordListItem {
  reviewComment?: string | null;
  appealReason?: string | null;
  appealResult?: AppraisalAppealResult | null;
  appealComment?: string | null;
  appealResolvedAt?: string | null;
  appealResolvedBy?: string | null;
  remark?: string | null;
  scores: AppraisalScoreItem[];
  events: AppraisalEventItem[];
}

/** 考核记录统计（与列表同口径，随筛选条件联动） */
export interface AppraisalRecordSummary {
  total: number;
  draft: number;
  submitted: number;
  approved: number;
  rejected: number;
  appealing: number;
  /** 已通过记录的平均总分，两位小数；无数据为 0 */
  avgScore: number;
}

/**
 * 员工维度「最近一次考核结果」（GET /appraisals/latest 批量取数，M2-05）。
 * 口径：APPROVED / APPEALING 中按 periodStart 倒序、同期间按 reviewedAt 倒序取首条；
 * 数据范围与权限同时在服务端裁剪，故返回数组可能少于请求的 employeeId 个数。
 */
export interface AppraisalLatestItem {
  employeeId: string;
  recordId: string;
  /** 记录编号，形如 AR-2026-0001 */
  code: string;
  /** 考核期间展示串：同月为 YYYY-MM，跨月为 START ~ END */
  period: string;
  periodStart: string;
  periodEnd: string;
  totalScore: number;
  maxScore: number;
  gradeLevel?: string | null;
  gradeNameZh?: string | null;
  gradeNameVi?: string | null;
  gradeNameEn?: string | null;
  status: AppraisalRecordStatus;
  templateNameZh: string;
  templateNameVi: string;
  templateNameEn?: string | null;
  reviewedAt?: string | null;
}

/** 前端录入时的指标得分（后端按模板指标校验） */
export interface AppraisalScoreInput {
  indicatorId: string;
  score: number;
  remark?: string;
}

// ===================== 题库（M3-01） =====================

/**
 * 题库：全厂共享配置（不参与数据范围裁剪）。
 * 七类题型，答案口径见后端 service 校验：选择题用选项 isCorrect，填空题按空顺序，简答/分析存参考答案，实操用评分表。
 */
export type ExamQuestionType =
  | 'SINGLE_CHOICE'
  | 'MULTIPLE_CHOICE'
  | 'TRUE_FALSE'
  | 'FILL_BLANK'
  | 'SHORT_ANSWER'
  | 'ANALYSIS'
  | 'PRACTICAL';

/** 题目难度（M3-02）：简单 / 中等 / 困难，默认中等；组卷可按难度配比抽题 */
export type ExamQuestionDifficulty = 'EASY' | 'MEDIUM' | 'HARD';

/**
 * 题目审核发布状态（M3-02）：DRAFT 草稿 → PENDING 待审核 → PUBLISHED 已发布 / REJECTED 已驳回；
 * PENDING / PUBLISHED 可撤回回 DRAFT；仅 DRAFT / REJECTED 可编辑与删除。
 */
export type ExamQuestionStatus = 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'REJECTED';

/** 题目上挂的知识点摘要（列表/详情共用） */
export interface ExamKnowledgePointBrief {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
}

/** 知识点标签（M3-02）：全厂共享配置，不按部门切分 */
export interface ExamKnowledgePointItem extends ExamKnowledgePointBrief {
  nameEn?: string | null;
  description?: string | null;
  enabled: boolean;
  sortOrder: number;
  /** 引用该知识点的有效题目数（软删题目不计） */
  questionCount: number;
  /** 乐观锁版本号 */
  version: number;
  updatedAt: string;
}

export interface ExamQuestionOptionItem {
  id?: string;
  /** 选项键 A/B/C…，同一题目内唯一 */
  key: string;
  textZh: string;
  textVi: string;
  textEn?: string | null;
  /** 选项配图 objectKey（M3-10） */
  imageKey?: string | null;
  isCorrect: boolean;
  sortOrder: number;
}

export interface ExamQuestionRubricItem {
  id?: string;
  itemZh: string;
  itemVi: string;
  itemEn?: string | null;
  /** 分项分值，同一题目合计必须等于题目分值 */
  maxScore: number;
  criteriaZh?: string | null;
  criteriaVi?: string | null;
  sortOrder: number;
}

export interface ExamQuestionListItem {
  id: string;
  code: string;
  /** 乐观锁版本号（状态流转与编辑都用它，M3-02） */
  version: number;
  type: ExamQuestionType;
  /** 题干原文（列表里由前端按当前语言截断展示） */
  contentZh: string;
  contentVi: string;
  contentEn?: string | null;
  /** 本题默认分值 */
  score: number;
  /** 难度（M3-02） */
  difficulty: ExamQuestionDifficulty;
  /** 审核发布状态（M3-02） */
  status: ExamQuestionStatus;
  /** 已打的知识点标签（M3-02） */
  knowledgePoints: ExamKnowledgePointBrief[];
  /** 选项数（非选择题为 0） */
  optionCount: number;
  /** 评分项数（非实操题为 0） */
  rubricCount: number;
  updatedAt: string;
}

/** 题目图片上传结果（M3-10）：objectKey 存入题目/选项，展示走 token（base64url）读取接口 */
export interface ExamMediaUploadResult {
  objectKey: string;
  /** base64url(objectKey)，前端拼图片地址用 */
  token: string;
  originalName: string;
  mimeType: string | null;
  size: number;
}

/**
 * 员工照片上传结果（M6-27，POST /employees/photo）：
 * fileId 回填到员工档案 photoFileId；展示走 GET /employees/:id/photo（需登录，前端取 blob）。
 */
export interface EmployeePhotoUploadResult {
  fileId: string;
  objectKey: string;
  originalName: string;
  mimeType: string | null;
  size: number;
}

export interface ExamQuestionDetail extends ExamQuestionListItem {
  /** 题干配图 objectKey（M3-10） */
  imageKey?: string | null;
  /** 填空题标准答案，按空顺序 */
  fillAnswers: string[];
  /** 简答题 / 分析题参考答案 */
  answerZh?: string | null;
  answerVi?: string | null;
  analysisZh?: string | null;
  analysisVi?: string | null;
  remark?: string | null;
  /** 乐观锁版本号 */
  version: number;
  options: ExamQuestionOptionItem[];
  rubrics: ExamQuestionRubricItem[];
  /** 审核轨迹（M3-02） */
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  reviewRemark?: string | null;
  publishedAt?: string | null;
}

export interface ExamQuestionSummary {
  /** 与列表同口径的总题数 */
  total: number;
  /** 各题型题数，七类齐全（无题为 0） */
  byType: Record<ExamQuestionType, number>;
  /** 实操题数 */
  practical: number;
  /** 评分项合计与题目分值不符的实操题数（数据体检，正常应为 0） */
  rubricMismatch: number;
  /** 平均默认分值，两位小数 */
  avgScore: number;
  /** 当前筛选范围内实操题的平均默认分值，两位小数；无实操题为 0 */
  avgPracticalScore: number;
  /** 待审核题数（M3-02） */
  pending: number;
  /** 已发布题数（M3-02） */
  published: number;
  /** 各难度题数，三档齐全（M3-02） */
  byDifficulty: Record<ExamQuestionDifficulty, number>;
}
// ===================== 组卷（M3-03） =====================

/**
 * 组卷方式：MANUAL 手动选题（逐题定分值与顺序）/ RANDOM 按规则随机抽题（抽中后固化为题目行）。
 * 试卷与题库一样是全厂共享配置，不参与数据范围裁剪。
 */
export type ExamPaperMode = 'MANUAL' | 'RANDOM';

/** 试卷状态：草稿可改卷/删；已发布冻结，需先撤回草稿 */
export type ExamPaperStatus = 'DRAFT' | 'PUBLISHED';

/** 试卷里的题目（入卷时固化本题分值） */
export interface ExamPaperQuestionItem {
  /** 试卷题目行 id */
  id: string;
  questionId: string;
  code: string;
  type: ExamQuestionType;
  difficulty: ExamQuestionDifficulty;
  contentZh: string;
  contentVi: string;
  contentEn?: string | null;
  /** 本卷分值 */
  score: number;
  /** 题库默认分值（提示是否按卷调整过） */
  defaultScore: number;
  sortOrder: number;
}

/** 随机组卷规则项；三项范围条件都可为空（空即不限） */
export interface ExamPaperRuleItem {
  id?: string;
  type?: ExamQuestionType | null;
  difficulty?: ExamQuestionDifficulty | null;
  knowledgePointId?: string | null;
  knowledgePointName?: string | null;
  /** 抽题数量 */
  count: number;
  /** 每题分值 */
  score: number;
  sortOrder: number;
}

export interface ExamPaperListItem {
  id: string;
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string | null;
  mode: ExamPaperMode;
  status: ExamPaperStatus;
  totalScore: number;
  passScore: number;
  durationMinutes: number;
  /** 卷内题数 */
  questionCount: number;
  version: number;
  publishedAt?: string | null;
  updatedAt: string;
}

export interface ExamPaperDetail extends ExamPaperListItem {
  remark?: string | null;
  createdAt: string;
  questions: ExamPaperQuestionItem[];
  rules: ExamPaperRuleItem[];
}

/** 试卷指标卡：与列表同一 where（关键字 + 方式 + 状态） */
export interface ExamPaperSummary {
  total: number;
  draft: number;
  published: number;
  manual: number;
  random: number;
  /** 平均总分，两位小数 */
  avgTotalScore: number;
  /** 平均及格线，两位小数 */
  avgPassScore: number;
  /** 平均及格线占总分比例（%），两位小数 */
  avgPassRate: number;
}

/** 随机规则试算的单条结果 */
export interface ExamPaperRulePreviewItem {
  ruleIndex: number;
  /** 该规则范围内已发布题数 */
  matched: number;
  /** 计划抽取数 */
  picked: number;
  /** 实际可满足的抽取数（不足时 < picked） */
  available: number;
  score: number;
}

/** 随机规则试算结果（不落库） */
export interface ExamPaperPreviewResult {
  ok: boolean;
  /** 不足时的提示（指出第几条规则差几道） */
  message?: string;
  rules: ExamPaperRulePreviewItem[];
  totalQuestions: number;
  totalScore: number;
  /** 抽样题目（最多前 20 道，供界面预览） */
  sample: Array<{
    id: string;
    code: string;
    type: ExamQuestionType;
    difficulty: ExamQuestionDifficulty;
    contentZh: string;
    contentVi: string;
    score: number;
  }>;
}
// ===================== 考试下发（M3-04） =====================

/** 考试任务状态：DRAFT 草稿可改可删；PUBLISHED 已下发冻结；CLOSED 已结束（终态） */
export type ExamTaskStatus = 'DRAFT' | 'PUBLISHED' | 'CLOSED';

/** 下发目标类型：DEPT 车间/部门（含下级部门）；POSITION 岗位；EMPLOYEE 指定人 */
export type ExamTaskTargetType = 'DEPT' | 'POSITION' | 'EMPLOYEE';

/** 按当前时间算出的时间窗状态 */
export type ExamTaskWindowState = 'NOT_STARTED' | 'ONGOING' | 'ENDED';

/** 一条下发目标（含展示名，前端直接渲染） */
export interface ExamTaskTargetItem {
  /** 目标行 id（新建时可空） */
  id?: string;
  targetType: ExamTaskTargetType;
  deptId?: string | null;
  deptName?: string | null;
  positionId?: string | null;
  positionName?: string | null;
  employeeId?: string | null;
  employeeName?: string | null;
  employeeNo?: string | null;
}

export interface ExamTaskListItem {
  id: string;
  code: string;
  paperId: string;
  paperCode: string;
  paperTitleZh: string;
  paperTitleVi: string;
  paperTotalScore: number;
  paperPassScore: number;
  paperDurationMinutes: number;
  titleZh: string;
  titleVi: string;
  titleEn?: string | null;
  /** ISO 时间串 */
  startAt: string;
  endAt: string;
  /** 作答次数上限（1–10） */
  maxAttempts: number;
  /** M3-07 防作弊：是否打乱题目顺序 */
  shuffleQuestions: boolean;
  /** M3-07 防作弊：是否打乱选项顺序（仅单选 / 多选） */
  shuffleOptions: boolean;
  /** 重考次数 = maxAttempts − 1（派生字段） */
  retakeCount: number;
  status: ExamTaskStatus;
  windowState: ExamTaskWindowState;
  /** 参与人数量（快照） */
  participantCount: number;
  /** 目标摘要，如「缝制车间 等 3 个部门 / 缝纫工 / 2 人」 */
  targetSummary: string;
  version: number;
  publishedAt?: string | null;
  closedAt?: string | null;
  updatedAt: string;
}

/** 参与人（快照） */
export interface ExamTaskParticipantItem {
  employeeId: string;
  employeeNo: string;
  displayName: string;
  deptName?: string | null;
  positionName?: string | null;
  sourceType: ExamTaskTargetType;
  /** 已作答次数 */
  attemptCount: number;
  /** 剩余作答次数 = maxAttempts − attemptCount */
  remainingAttempts: number;
}

export interface ExamTaskDetail extends ExamTaskListItem {
  remark?: string | null;
  /** 试卷卷内题数 */
  paperQuestionCount: number;
  createdAt: string;
  targets: ExamTaskTargetItem[];
}

/** 任务指标卡：与列表同一 where（关键字 + 状态 + 时间窗） */
export interface ExamTaskSummary {
  total: number;
  draft: number;
  published: number;
  closed: number;
  /** 已发布且当前处于作答时间窗内 */
  ongoing: number;
  /** 参与人去重合计 */
  totalParticipants: number;
  /** 平均作答次数上限，两位小数 */
  avgMaxAttempts: number;
  /** 待开始（已发布、startAt 在未来） */
  upcoming: number;
}

/** 下发目标试算结果（不落库） */
export interface ExamTaskTargetPreviewResult {
  ok: boolean;
  message?: string;
  /** 去重后的在职人数 */
  total: number;
  bySource: { dept: number; position: number; employee: number };
  /** 名单样例（最多 20 人） */
  samples: Array<{
    employeeId: string;
    employeeNo: string;
    displayName: string;
    deptName?: string | null;
    positionName?: string | null;
    sourceType: ExamTaskTargetType;
  }>;
}
// ===================== 作答端（M3-05） =====================

/** 作答状态：IN_PROGRESS 作答中；SUBMITTED 已交卷（待 M3-06 判分）；EXPIRED 超时未交卷（答案已封存） */
export type ExamAttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED';

/** 「我的考试」分组：待开始 / 进行中 / 已交卷 / 已超时 / 已结束 */
export type ExamMyExamState = 'NOT_STARTED' | 'ONGOING' | 'SUBMITTED' | 'EXPIRED' | 'ENDED';

/**
 * 答题端题目选项：**不下发 isCorrect**。
 * 答题端接口统一用 DTO 白名单出参，禁止直接返回题库实体。
 */
export interface ExamAnswerOptionItem {
  /** 选项键 A/B/C…，提交答案时用它 */
  key: string;
  textZh: string;
  textVi: string;
  textEn?: string | null;
  /** 选项配图 objectKey（M3-10），展示时走图片接口 */
  imageKey?: string | null;
  sortOrder: number;
}

/** 答题端题目快照：不含答案（fillAnswers）、不含解析、不含评分表标准 */
export interface ExamAnswerQuestionItem {
  /** 本卷题位 id，保存答案时作为主键 */
  paperQuestionId: string;
  questionId: string;
  type: ExamQuestionType;
  /** 本题在本卷的分值 */
  score: number;
  sortOrder: number;
  stemZh: string;
  stemVi: string;
  stemEn?: string | null;
  /** 题干配图 objectKey（M3-10） */
  imageKey?: string | null;
  /** 选择题/判断题的实际选项（判断题两项也在这里） */
  options: ExamAnswerOptionItem[];
  /** 填空题空数（服务端只给数量，不给参考答案）；非填空题为 null */
  fillCount: number | null;
  /** 实操题：答题端只显示提示「本题由考官现场评分」，不产生答案行 */
  practicalNotice: boolean;
}

/** 已保存的答案（续答回填用） */
export interface ExamAttemptAnswerItem {
  paperQuestionId: string;
  /** 按题型约定的 JSON 文本，前端 JSON.parse 后回填控件 */
  answerJson: string;
  answeredAt: string;
}

/** 「我的考试」列表行 */
export interface ExamMyExamItem {
  taskId: string;
  taskCode: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string | null;
  paperId: string;
  paperTitleZh: string;
  paperTitleVi: string;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  totalScore: number;
  passScore: number;
  maxAttempts: number;
  /** 已用次数（参与人快照 attemptCount） */
  attemptCount: number;
  state: ExamMyExamState;
  /** 进行中/最近一次的作答记录；未开考为 null */
  attemptId: string | null;
  attemptStatus: ExamAttemptStatus | null;
  /** 进行中时剩余秒数（服务端算），其他状态为 0 */
  remainingSeconds: number;
  deadlineAt: string | null;
  /** 判分状态（M3-06）；未开考为 null */
  gradingStatus?: ExamAttemptGradingStatus | null;
  /** 成绩：仅成绩发布后下发，否则 null（员工端不提前看到分数） */
  score?: number | null;
  passed?: boolean | null;
  /** 成绩是否可见（= 已发布） */
  gradeVisible?: boolean;
  publishedAt?: string | null;
}

/** 「我的考试」指标卡 */
export interface ExamMyExamSummary {
  total: number;
  /** 待开始（含次数未用尽的已结束任务？否：仅未开始的） */
  notStarted: number;
  ongoing: number;
  submitted: number;
  expired: number;
}

/** 开考 / 续答返回的作答现场（开考与续答共用同一结构，前端一套代码） */
export interface ExamAttemptSession {
  attemptId: string;
  taskId: string;
  taskCode: string;
  titleZh: string;
  titleVi: string;
  paperId: string;
  paperTitleZh: string;
  paperTitleVi: string;
  attemptNo: number;
  status: ExamAttemptStatus;
  startedAt: string;
  deadlineAt: string;
  /** 服务端当前时间，前端据此校准倒计时，不信任本地时钟 */
  serverNow: string;
  remainingSeconds: number;
  totalScore: number;
  passScore: number;
  questionCount: number;
  answeredCount: number;
  /** M3-07 防作弊：本份作答累计切屏 / 失焦次数（前端提示用） */
  switchCount: number;
  questions: ExamAnswerQuestionItem[];
  answers: ExamAttemptAnswerItem[];
}

/** 保存答案请求项（单题或批量，一次 ≤20 条） */
export interface ExamAnswerSaveItem {
  paperQuestionId: string;
  answerJson: string;
  /** 客户端作答时间（ISO），服务端只在比已存的更新时覆盖 */
  answeredAt: string;
}

/** 保存答案结果 */
export interface ExamAnswerSaveResult {
  serverNow: string;
  savedAt: string;
  /** 本次实际落库条数（被旧时间戳跳过的行不计） */
  savedCount: number;
  /** 跳过条数（answeredAt 不新于已存答案） */
  skippedCount: number;
  answeredCount: number;
  remainingSeconds: number;
}

/** 心跳返回：校准倒计时、刷新断线判定的 lastSavedAt */
export interface ExamAttemptHeartbeatResult {
  serverNow: string;
  remainingSeconds: number;
  status: ExamAttemptStatus;
  /** M3-07 防作弊：本份作答累计切屏次数（前端提示条与心跳同步） */
  switchCount: number;
  answeredCount: number;
  interruptedCount: number;
}

/** 交卷结果（M3-05 不返回分数，只回状态） */
export interface ExamAttemptSubmitResult {
  attemptId: string;
  status: ExamAttemptStatus;
  submittedAt: string;
  answeredCount: number;
  questionCount: number;
  /** 始终 false：M3-05 边界不展示成绩，等 M3-06 */
  scoreVisible: boolean;
  /**
   * M6-14：交卷后自动判分是否失败。true = 已交卷但客观分未生成，
   * 管理员端查看成绩时会自动补齐；前端可提示「成绩稍后生成」。
   */
  gradingFailed?: boolean;
}

/** 管理端作答进度：指标卡 */
export interface ExamAttemptProgressSummary {
  total: number;
  notStarted: number;
  inProgress: number;
  submitted: number;
  expired: number;
}

/** 管理端作答进度行（一参与人一行） */
export interface ExamAttemptProgressItem {
  employeeId: string;
  employeeNo: string;
  displayName: string;
  deptName?: string | null;
  positionName?: string | null;
  attemptId: string | null;
  attemptNo: number;
  /** 参与人视角状态：未开始 / 作答中 / 已交卷 / 超时 */
  status: 'NOT_STARTED' | ExamAttemptStatus;
  startedAt: string | null;
  submittedAt: string | null;
  answeredCount: number;
  /** M3-07 防作弊：本份作答累计切屏 / 失焦次数（0 为未切屏） */
  switchCount: number;
  /** M3-06 回填前为 null */
  score: number | null;
  passed: boolean | null;
  remainingSeconds: number;
  /** 该参与人还没有登录账号（提示管理员批量建号） */
  accountMissing: boolean;
}

/** 管理端作答进度分页结果 */
export interface ExamAttemptProgressResult {
  summary: ExamAttemptProgressSummary;
  items: ExamAttemptProgressItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** 批量建号结果（决策 1：为缺号参与人建账号） */
export interface ExamAccountCreateResultItem {
  employeeNo: string;
  displayName: string;
  /** 新建账号时为初始密码；已有账号为 null（不重置） */
  initPassword: string | null;
  created: boolean;
}

/** 批量建号汇总 */
export interface ExamAccountCreateResult {
  taskId: string;
  /** 本次参与人总数 */
  totalParticipants: number;
  createdCount: number;
  skippedCount: number;
  /** 无员工档案等异常，未能建号 */
  failedCount: number;
  items: ExamAccountCreateResultItem[];
}

// ===================== 判分与成绩发布（M3-06） =====================

/** 判分状态：PENDING 待判分（含主观题未评完）；GRADED 判分完成（是否已发布看 publishedAt） */
export type ExamAttemptGradingStatus = 'PENDING' | 'GRADED';

/** 阅卷列表筛选：PENDING 待判分 / GRADED 判分完成待发布 / PUBLISHED 已发布 */
export type ExamGradingStatusFilter = 'PENDING' | 'GRADED' | 'PUBLISHED';

/** 阅卷指标卡（与列表同一数据范围口径） */
export interface ExamGradingSummary {
  /** 应阅卷份数（已交卷 + 已超时） */
  submittedCount: number;
  /** 待判分（含主观题待评） */
  pendingCount: number;
  /** 判分完成待发布 */
  gradedCount: number;
  /** 已发布 */
  publishedCount: number;
  /** 平均分（已判分 + 已发布的作答） */
  avgScore: number;
  /** 及格率（%，已判分 + 已发布的作答） */
  passRate: number;
  /** 作答中（不参与阅卷，仅提示） */
  inProgressCount: number;
}

/** 阅卷列表行（按人取最新一次作答） */
export interface ExamGradingListItem {
  attemptId: string;
  taskId: string;
  taskCode: string;
  taskTitleZh: string;
  taskTitleVi: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptName?: string | null;
  positionName?: string | null;
  attemptNo: number;
  status: ExamAttemptStatus;
  submittedAt: string | null;
  answeredCount: number;
  questionCount: number;
  /** 客观题自动分小计 */
  objectiveScore: number | null;
  /** 待人工评分题数（主观题 / 实操题） */
  pendingManualCount: number;
  gradingStatus: ExamAttemptGradingStatus;
  score: number | null;
  passed: boolean | null;
  totalScore: number;
  passScore: number;
  gradedAt: string | null;
  publishedAt: string | null;
}

/** 阅卷详情题目项：含学员作答、标准答案与评分表（仅 `exam:attempt:grade` 可见） */
export interface ExamGradingQuestionItem {
  paperQuestionId: string;
  questionId: string;
  type: ExamQuestionType;
  sortOrder: number;
  /** 本题在本卷的分值 */
  score: number;
  contentZh: string;
  contentVi: string;
  contentEn?: string | null;
  /** 题干配图 objectKey（M3-10） */
  imageKey?: string | null;
  options: {
    key: string;
    textZh: string;
    textVi: string;
    textEn?: string | null;
    /** 选项配图 objectKey（M3-10） */
    imageKey?: string | null;
    correct: boolean;
  }[];
  /** 学员作答（解析后的结构）；未作答为 null */
  answer: { keys?: string[]; fills?: string[]; text?: string } | null;
  answeredAt: string | null;
  /** 标准答案：选项题 keys、填空题 fills（多解用 | 分隔原样给出）、简答/分析参考 text（中文）与 textVi（越南语，M3-10） */
  standardAnswer: { keys?: string[]; fills?: string[]; text?: string | null; textVi?: string | null };
  analysisZh?: string | null;
  analysisVi?: string | null;
  /** 实操评分表（分项与满分）；其他题型为空数组 */
  rubric: { nameZh: string; nameVi: string; maxScore: number; sortOrder: number }[];
  gotScore: number | null;
  autoGraded: boolean;
  comment: string | null;
  gradedByName: string | null;
  gradedAt: string | null;
}

/** 阅卷详情（单份作答） */
export interface ExamGradingDetail {
  attemptId: string;
  taskId: string;
  taskCode: string;
  taskTitleZh: string;
  taskTitleVi: string;
  employeeNo: string;
  employeeName: string;
  deptName?: string | null;
  positionName?: string | null;
  attemptNo: number;
  status: ExamAttemptStatus;
  startedAt: string;
  submittedAt: string | null;
  answeredCount: number;
  questionCount: number;
  objectiveScore: number | null;
  score: number | null;
  totalScore: number;
  passScore: number;
  passed: boolean | null;
  gradingStatus: ExamAttemptGradingStatus;
  gradedAt: string | null;
  gradedByName: string | null;
  publishedAt: string | null;
  /** 仍待人工评分的题数 */
  pendingManualCount: number;
  questions: ExamGradingQuestionItem[];
}

/** 人工评分项：按题位给分与评语 */
export interface ExamGradingScoreItem {
  paperQuestionId: string;
  /** 0 ≤ score ≤ 本题分值，两位小数 */
  score: number;
  comment?: string | null;
}

/** 人工评分保存结果 */
export interface ExamGradingSaveResult {
  attemptId: string;
  gradingStatus: ExamAttemptGradingStatus;
  score: number | null;
  passed: boolean | null;
  /** 保存后仍待评的题数 */
  pendingManualCount: number;
  /** 本次保存后是否已完成全部判分 */
  graded: boolean;
}

/** 成绩发布结果 */
export interface ExamGradingPublishResult {
  published: number;
  /** 未达判分完成而跳过的份数 */
  skipped: number;
}

/** 批量发布入参：taskId（按任务发布）与 attemptIds（勾选发布）二选一 */
export interface ExamGradingPublishPayload {
  taskId?: string;
  attemptIds?: string[];
}// ===================== 防作弊（M3-07） =====================

/** 防作弊事件类型：VISIBILITY_HIDDEN 页面隐藏（切标签 / 切后台）；WINDOW_BLUR 窗口失焦 */
export type ExamAttemptEventKind = 'VISIBILITY_HIDDEN' | 'WINDOW_BLUR';

/** 上报用事件：客户端只给类型与离开时长，落库时间由服务端决定 */
export interface ExamAttemptEventReportItem {
  kind: ExamAttemptEventKind;
  /** 本次离开页面时长（秒，0–7200） */
  durationSeconds?: number;
}

/** 切屏上报结果 */
export interface ExamAttemptEventReportResult {
  /** 本次实际落库条数 */
  acceptedCount: number;
  /** 本份作答累计切屏 / 失焦次数 */
  switchCount: number;
  serverNow: string;
}

/** 切屏事件明细（管理端查看，时间倒序） */
export interface ExamAttemptEventItem {
  id: string;
  kind: ExamAttemptEventKind;
  occurredAt: string;
  durationSeconds: number | null;
  userAgent: string | null;
}

/** 切屏记录汇总（阅卷抽屉用） */
export interface ExamAttemptEventsResult {
  attemptId: string;
  switchCount: number;
  lastSwitchAt: string | null;
  /** 明细条数（≤200） */
  totalCount: number;
  /** 单次最长离开时长（秒） */
  maxDurationSeconds: number;
  items: ExamAttemptEventItem[];
}

// ===================== 成绩统计（M4-01） =====================

/** 趋势粒度：区间 ≤ 60 天按日，> 60 天按 ISO 周（时区 Asia/Ho_Chi_Minh） */
export type ExamResultGranularity = 'day' | 'week';

/** 得分率分档键：<60 / 60–69.99 / 70–79.99 / 80–89.99 / ≥90 */
export type ExamResultScoreBucketKey = 'lt60' | 'b60' | 'b70' | 'b80' | 'b90';

/** 得分率分布档（按得分率百分比分档，跨试卷可比） */
export interface ExamResultScoreBucket {
  bucket: ExamResultScoreBucketKey;
  count: number;
}

/** 成绩统计 KPI（只算已发布成绩；参考率含未发布交卷） */
export interface ExamResultKpi {
  /** 应考人数：参与人快照去重 */
  participantCount: number;
  /** 实考人数：有交卷记录去重（含未发布） */
  attemptedCount: number;
  /** 作答人次（含重考） */
  attemptCount: number;
  /** 参考率 % = 实考人数 ÷ 应考人数 */
  attendanceRate: number;
  /** 纳入统计的已发布成绩条数（同人同任务取最新一次，即去重后人数） */
  publishedCount: number;
  /** 通过率 %（只算已发布成绩） */
  passRate: number;
  /** 平均分 */
  avgScore: number;
  /** 平均得分率 % */
  avgScoreRate: number;
  maxScore: number;
  minScore: number;
  /** 已交卷未发布（提示用，不计入通过率 / 平均分） */
  pendingPublishCount: number;
}

/** 趋势点 */
export interface ExamResultTrendPoint {
  /** 日：2026-11-05；周：2026-W45 */
  bucket: string;
  /** 区间起点（ISO 日期） */
  startDate: string;
  attemptCount: number;
  publishedCount: number;
  passRate: number;
  avgScoreRate: number;
}

/** 任务维度统计行 */
export interface ExamResultTaskRow {
  taskId: string;
  code: string;
  titleZh: string;
  titleVi: string;
  titleEn?: string | null;
  paperCode: string;
  totalScore: number;
  passScore: number;
  participantCount: number;
  attemptedCount: number;
  attemptCount: number;
  publishedCount: number;
  passRate: number;
  avgScore: number;
  avgScoreRate: number;
  /** 该任务最近一次成绩发布时间（无发布为 null） */
  lastPublishedAt: string | null;
}

/** 成绩统计汇总（`GET /exam-results/summary`） */
export interface ExamResultSummary {
  range: { from: string; to: string; granularity: ExamResultGranularity };
  kpi: ExamResultKpi;
  distribution: {
    scoreRate: ExamResultScoreBucket[];
    pass: { passed: number; failed: number };
  };
  trend: ExamResultTrendPoint[];
  /** 按最近发布时间倒序，最多 20 场 */
  byTask: ExamResultTaskRow[];
}

// ===================== 知识点掌握热力图（M4-02） =====================

/** 热力图对比维度：部门（默认）/ 考试任务 / 题型 / 难度 */
export type ExamAnalyticsDimension = 'dept' | 'task' | 'type' | 'difficulty';

/** 热力图 KPI：样本与 M4-01 完全同口径（已发布且已判分的成绩，同人同任务取最新一次） */
export interface ExamKnowledgeHeatmapKpi {
  /** 参与统计的知识点数（不含停用 / 删除） */
  knowledgePointCount: number;
  /** 题库可用题目数 */
  questionCount: number;
  /** 带知识点标签的题目数 */
  taggedQuestionCount: number;
  /** 纳入样本的作答明细条数（去重后成绩的逐题行） */
  answeredCount: number;
  /** 整体得分率 % */
  avgScoreRate: number;
  /** 整体全对率 % */
  avgCorrectRate: number;
  /** 得分率 < 60 的知识点数 */
  weakKnowledgePointCount: number;
  /** 未打标签题目的作答明细条数（不进矩阵） */
  untaggedAnsweredCount: number;
  /** 已作答题目中带标签的比例 % */
  tagCoverage: number;
}

/** 热力图行：一个知识点 */
export interface ExamKnowledgeHeatmapRow {
  knowledgePointId: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn?: string | null;
  /** 参与统计的题目数（带本标签且在本区间内有作答） */
  questionCount: number;
  answeredCount: number;
  /** 得分率 % */
  scoreRate: number;
  /** 全对率 % */
  correctRate: number;
  /** 样本是否充足（明细条数 ≥ minSample） */
  sampleEnough: boolean;
}

/** 热力图列：部门 id / 任务 id / 题型 / 难度 */
export interface ExamKnowledgeHeatmapColumn {
  key: string;
  labelZh: string;
  labelVi: string;
  labelEn?: string | null;
  answeredCount: number;
}

/** 热力图单元格 */
export interface ExamKnowledgeHeatmapCell {
  rowKey: string;
  colKey: string;
  answeredCount: number;
  scoreSum: number;
  fullScoreSum: number;
  /** 无样本时为 0 且 sampleEnough=false */
  scoreRate: number;
  correctRate: number;
  sampleEnough: boolean;
}

/** 知识点掌握热力图响应（`GET /analytics/exam/knowledge-heatmap`） */
export interface ExamKnowledgeHeatmapSummary {
  range: { from: string; to: string };
  dimension: ExamAnalyticsDimension;
  minSample: number;
  kpi: ExamKnowledgeHeatmapKpi;
  rows: ExamKnowledgeHeatmapRow[];
  columns: ExamKnowledgeHeatmapColumn[];
  cells: ExamKnowledgeHeatmapCell[];
  /** 薄弱知识点榜（得分率升序、样本充足优先），最多 10 条 */
  weakest: ExamKnowledgeHeatmapRow[];
}// ===================== 车间/班组排名与个人成长曲线（M4-03） =====================

/** 排名维度：车间 / 班组（个人榜随排名接口一起返回） */
export type EmployeeAnalyticsDimension = 'workshop' | 'team';

/** 组织主体层级（与 Dept.type 对应） */
export type EmployeeRankingLevel = 'WORKSHOP' | 'TEAM';

/** 组织排名样本门槛默认值（只作用于组织层级，个人榜不设门槛） */
export const EMPLOYEE_ANALYTICS_MIN_SAMPLE = 3;
/** 样本门槛允许区间 */
export const EMPLOYEE_ANALYTICS_MIN_SAMPLE_MIN = 1;
export const EMPLOYEE_ANALYTICS_MIN_SAMPLE_MAX = 100;
/** 默认统计区间：近 90 天（含当日） */
export const EMPLOYEE_ANALYTICS_DEFAULT_DAYS = 90;
/** 统计区间上限：366 天（与 M4-01 一致） */
export const EMPLOYEE_ANALYTICS_MAX_RANGE_DAYS = 366;
/** 排名导出单次行数上限（超过报 4051） */
export const EMPLOYEE_ANALYTICS_MAX_EXPORT_ROWS = 20_000;
/** 个人榜返回上限 */
export const EMPLOYEE_ANALYTICS_PERSONAL_TOP_N = 50;

/** 组织排名行：一个车间或一个班组 */
export interface EmployeeRankingRow {
  id: string;
  /** 组织编号（用于排序末位键，保证结果稳定） */
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string | null;
  level: EmployeeRankingLevel;
  /** 班组所属车间；车间行为 null */
  parentId: string | null;
  parentNameZh: string | null;
  /** null = 样本不足未排名 */
  rank: number | null;
  notEnoughSample: boolean;
  /** 有效成绩人次 */
  sampleCount: number;
  /** 去重人数 */
  employeeCount: number;
  /** 主排序键：Σ得分 ÷ Σ满分 × 100 */
  scoreRate: number;
  /** Σ得分 ÷ 有效成绩人次（仅展示） */
  avgScore: number;
  /** 通过人次 ÷ 有效成绩人次 × 100 */
  passRate: number;
  /** 有已发布成绩人数 ÷ 应考人数 × 100 */
  participationRate: number;
  /** 车间考核均分（辅助列，不参与排序；无考核记录为 null） */
  appraisalAvgScore: number | null;
}

/** 个人榜行（当前筛选范围内，最多 `EMPLOYEE_ANALYTICS_PERSONAL_TOP_N` 人） */
export interface EmployeeRankingPersonRow {
  employeeId: string;
  employeeNo: string;
  displayName: string;
  teamNameZh: string | null;
  workshopNameZh: string | null;
  rank: number;
  sampleCount: number;
  scoreRate: number;
  avgScore: number;
  passRate: number;
  latestPublishedAt: string | null;
}

/** 车间/班组排名响应（`GET /analytics/employee/ranking`） */
export interface EmployeeRankingSummary {
  range: { from: string; to: string };
  dimension: EmployeeAnalyticsDimension;
  minSample: number;
  kpi: {
    /** 参与统计的组织数（按 dimension） */
    orgCount: number;
    /** 达到样本门槛并排上名次的组织数 */
    rankedOrgCount: number;
    employeeCount: number;
    sampleCount: number;
    /** 整体得分率 % */
    avgScoreRate: number;
    /** 榜首组织 id（无排名时为 null） */
    topOrgId: string | null;
  };
  rows: EmployeeRankingRow[];
  employees: EmployeeRankingPersonRow[];
}

/** 成长曲线数据点：一场已发布考试（按任务结束时间升序） */
export interface EmployeeGrowthPoint {
  taskId: string;
  taskCode: string;
  titleZh: string;
  titleVi: string;
  titleEn: string | null;
  /** 任务结束时间（ISO 字符串），X 轴排序依据 */
  endedAt: string;
  publishedAt: string;
  scoreRate: number;
  score: number;
  maxScore: number;
  passed: boolean | null;
  /** 本人在本班组的场次名次（同任务同班组比较）；无班组或样本为 1 时为 null */
  rankInTeam: number | null;
  /** 同任务同班组的有效成绩人次 */
  teamSampleCount: number;
}

/** 个人成长曲线响应（`GET /analytics/employee/growth`） */
export interface EmployeeGrowthCurve {
  employee: {
    id: string;
    employeeNo: string;
    displayName: string;
    teamNameZh: string | null;
    teamNameVi: string | null;
    workshopNameZh: string | null;
    employmentStatus: string;
  };
  /** 班组基准线：同任务同班组的平均得分率 */
  teamBaseline: Array<{ taskId: string; scoreRate: number }>;
  /** 全厂基准线：同任务全厂平均得分率 */
  factoryBaseline: Array<{ taskId: string; scoreRate: number }>;
  range: { from: string; to: string };
  points: EmployeeGrowthPoint[];
  trend: {
    /** 末点 − 首点（百分点） */
    delta: number;
    max: number;
    min: number;
    upStreak: number;
    downStreak: number;
    /** 本人平均得分率 − 班组基准均值；无班组基准为 null */
    vsTeam: number | null;
  };
  /** 数据点不足 2 个时 true（前端标「数据不足」，不出趋势结论） */
  insufficient: boolean;
}// ===================== 班组长评选：资格门槛（M4-04） =====================

/** 评选批次状态（M4-04 只用到 DRAFT；OPEN / CLOSED / PUBLISHED 留给 M4-05 投票与公示） */
export type ElectionStatus = 'DRAFT' | 'SCREENING' | 'OPEN' | 'CLOSED' | 'PUBLISHED';

/** 四类资格门槛（工龄 / 考核等级 / 考试成绩 / 技能等级） */
export type ElectionRuleType = 'SENIORITY' | 'APPRAISAL' | 'EXAM' | 'SKILL';

/** 淘汰原因码（前端按 `elections.failReason.*` 取三语文案） */
export type ElectionFailReason =
  | 'NOT_ACTIVE'
  | 'POSITION_OUT_OF_SCOPE'
  | 'SENIORITY_MISSING'
  | 'SENIORITY_NOT_ENOUGH'
  | 'APPRAISAL_INSUFFICIENT'
  | 'APPRAISAL_GRADE_LOW'
  | 'EXAM_SAMPLE_INSUFFICIENT'
  | 'EXAM_SCORE_LOW'
  | 'EXAM_PASS_RATE_LOW'
  | 'SKILL_MISSING'
  | 'SKILL_NOT_ENOUGH';

/** 工龄门槛默认月数 */
export const ELECTION_SENIORITY_DEFAULT_MONTHS = 12;
export const ELECTION_SENIORITY_MIN_MONTHS = 0;
export const ELECTION_SENIORITY_MAX_MONTHS = 600;

/** 考核门槛默认取最近 2 次考核 */
export const ELECTION_APPRAISAL_DEFAULT_COUNT = 2;
export const ELECTION_APPRAISAL_MIN_COUNT = 1;
export const ELECTION_APPRAISAL_MAX_COUNT = 6;
/** 默认允许等级（A / B） */
export const ELECTION_APPRAISAL_DEFAULT_GRADES = ['A', 'B'];
export const ELECTION_APPRAISAL_MAX_GRADES = 8;

/** 考试门槛默认值 */
export const ELECTION_EXAM_DEFAULT_WINDOW_DAYS = 365;
export const ELECTION_EXAM_MIN_WINDOW_DAYS = 30;
export const ELECTION_EXAM_MAX_WINDOW_DAYS = 730;
export const ELECTION_EXAM_DEFAULT_MIN_SAMPLE = 2;
export const ELECTION_EXAM_MIN_MIN_SAMPLE = 1;
export const ELECTION_EXAM_MAX_MIN_SAMPLE = 50;
export const ELECTION_EXAM_DEFAULT_SCORE_RATE = 60;
export const ELECTION_EXAM_DEFAULT_PASS_RATE = 80;

/** 技能门槛最低等级区间（与 SkillLevel.sortOrder 对齐，1–10） */
export const ELECTION_SKILL_MIN_LEVEL = 1;
export const ELECTION_SKILL_MAX_LEVEL = 10;

/** 候选池导出单次行数上限（超过报 5007） */
export const ELECTION_MAX_EXPORT_ROWS = 20_000;
/** 批次岗位范围最多可选岗位数（用逗号串存 id，限 500 字符） */
export const ELECTION_MAX_POSITIONS = 13;
/** 候选池分页上限 */
export const ELECTION_CANDIDATE_MAX_PAGE_SIZE = 200;

export interface ElectionSeniorityParams {
  /** 工龄门槛（月，基准日 − 入职日，不足一月舍去） */
  minMonths: number;
}

export interface ElectionAppraisalParams {
  /** 取最近几次已生效考核 */
  periodCount: number;
  /** 每次考核等级都必须落在该集合内 */
  acceptedGrades: string[];
}

export interface ElectionExamParams {
  /** 回溯天数（基准日前 N 天内的已发布成绩） */
  windowDays: number;
  /** 最少考试场次（不足判「样本不足」） */
  minSample: number;
  /** 得分率均值门槛（%） */
  minScoreRate: number;
  /** 通过率门槛（%） */
  minPassRate: number;
}

export interface ElectionSkillParams {
  /** POSITION = 按岗位技能要求逐项比较；SKILL = 指定技能 + 最低等级 */
  mode: 'POSITION' | 'SKILL';
  skillId: string | null;
  minLevel: number | null;
}

/** 门槛规则（判别联合，按 type 收窄 params） */
export type ElectionRule =
  | { type: 'SENIORITY'; enabled: boolean; params: ElectionSeniorityParams }
  | { type: 'APPRAISAL'; enabled: boolean; params: ElectionAppraisalParams }
  | { type: 'EXAM'; enabled: boolean; params: ElectionExamParams }
  | { type: 'SKILL'; enabled: boolean; params: ElectionSkillParams };

/** 批次列表行 */
export interface ElectionListItem {
  id: string;
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string | null;
  year: number;
  /** 资格基准日 YYYY-MM-DD */
  baseDate: string;
  status: ElectionStatus;
  scopeDeptId: string | null;
  scopeDeptNameZh: string | null;
  positionIds: string[];
  positionNamesZh: string[];
  /** 候选池人数（未筛查为 0） */
  candidateCount: number;
  eligibleCount: number;
  screenedAt: string | null;
  updatedAt: string;
}

/** 批次详情（含 4 条门槛规则） */
export interface ElectionDetail extends ElectionListItem {
  remark: string | null;
  rules: ElectionRule[];
}

/** 候选池行：四类指标快照 + 淘汰原因 */
export interface ElectionCandidateRow {
  employeeId: string;
  employeeNo: string;
  nameZh: string | null;
  nameVi: string;
  nameEn: string | null;
  displayName: string;
  deptNameZh: string | null;
  deptNameVi: string | null;
  deptNameEn: string | null;
  teamNameZh: string | null;
  teamNameVi: string | null;
  teamNameEn: string | null;
  positionNameZh: string | null;
  positionNameVi: string | null;
  positionNameEn: string | null;
  eligible: boolean;
  failReasons: ElectionFailReason[];
  /** 工龄（月）；入职日缺失为 null */
  seniorityMonths: number | null;
  /** 最近 N 次考核等级（新 → 旧） */
  appraisalGrades: string[];
  /** 最近 N 次考核平均得分率 %；无考核为 null */
  appraisalScoreRate: number | null;
  examSampleCount: number;
  examScoreRate: number | null;
  examPassRate: number | null;
  /** 员工当前技能等级（岗位要求法取最低满足项 / 指定技能法取该技能等级） */
  skillLevel: number | null;
  requiredSkillLevel: number | null;
}

/** 候选池统计（`GET /elections/:id/summary`） */
export interface ElectionScreeningSummary {
  electionId: string;
  /** 应筛人数 */
  count: number;
  eligibleCount: number;
  ineligibleCount: number;
  /** 通过率 %（两位小数） */
  eligibleRate: number;
  screenedAt: string | null;
  reasons: Array<{ reason: ElectionFailReason; count: number }>;
}

/** 分页响应 */
export interface ElectionListPage {
  total: number;
  page: number;
  pageSize: number;
  rows: ElectionListItem[];
}

export interface ElectionCandidatePage {
  total: number;
  page: number;
  pageSize: number;
  rows: ElectionCandidateRow[];
}// ===================== 班组长评选：加权评分 / 投票 / 公示 / 任期（M4-05） =====================

/** 投票选项：赞成 / 反对 / 弃权 */
export type ElectionVoteChoice = 'APPROVE' | 'REJECT' | 'ABSTAIN';

/** 任期状态：生效 / 到期 / 终止 */
export type ElectionTermStatus = 'ACTIVE' | 'EXPIRED' | 'TERMINATED';

/** 公示异议处理状态 */
export type ElectionObjectionStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

/** 当选名额模式：按班组各取 N 名 / 全批次前 N 名 */
export type ElectionQuotaMode = 'PER_TEAM' | 'OVERALL';

export interface ElectionScoringWeights {
  appraisal: number;
  exam: number;
  skill: number;
  seniority: number;
  vote: number;
}

/** 批次评分与任期配置（存 `sel_election.scoringConfig`，逐批次可调） */
export interface ElectionScoringConfig {
  weights: ElectionScoringWeights;
  /** 工龄满分月数（默认 60） */
  targetSeniorityMonths: number;
  quotaMode: ElectionQuotaMode;
  quotaPerTeam: number;
  quotaOverall: number;
  /** 开放投票时的窗口天数（默认 7） */
  voteDays: number;
  /** 公示天数（默认 5） */
  publishDays: number;
  /** 任期月数（默认 12） */
  termMonths: number;
  /** 最多连任届数（默认 2） */
  maxTerms: number;
}

export const ELECTION_SCORING_DEFAULT_CONFIG: ElectionScoringConfig = {
  weights: { appraisal: 30, exam: 25, skill: 15, seniority: 10, vote: 20 },
  targetSeniorityMonths: 60,
  quotaMode: 'PER_TEAM',
  quotaPerTeam: 1,
  quotaOverall: 1,
  voteDays: 7,
  publishDays: 5,
  termMonths: 12,
  maxTerms: 2,
};

/** 配置域（前端表单与后端 DTO 共用） */
export const ELECTION_SCORING_LIMITS = {
  targetSeniorityMonths: { min: 1, max: 600 },
  quotaPerTeam: { min: 1, max: 20 },
  quotaOverall: { min: 1, max: 100 },
  voteDays: { min: 1, max: 60 },
  publishDays: { min: 1, max: 30 },
  termMonths: { min: 6, max: 36 },
  maxTerms: { min: 1, max: 10 },
} as const;

/** 评分概览（`GET /elections/:id/scoring`） */
export interface ElectionScoringOverview {
  electionId: string;
  status: ElectionStatus;
  config: ElectionScoringConfig;
  voteStartAt: string | null;
  voteEndAt: string | null;
  publishStartAt: string | null;
  publishEndAt: string | null;
  screenedAt: string | null;
  scoredAt: string | null;
  eligibleCount: number;
  /** 范围内有登录账号的在职员工数 */
  voterCount: number;
  /** 已投票员工数 */
  votedCount: number;
  /** 总票数 */
  voteCount: number;
  pendingObjections: number;
}

export interface ElectionVoteBoardCandidate {
  employeeId: string;
  employeeNo: string;
  name: string;
  /** 部门 / 班组名称（中文优先的单值，保留兼容；新代码请用 teamNameZh/Vi/En） */
  deptName: string;
  /** 班组名称（中文优先的单值，保留兼容；新代码请用 teamNameZh/Vi/En） */
  teamName: string;
  /** 班组名称三语（班组为空时后端已回退部门名），前端按当前语言取 */
  teamNameZh: string;
  teamNameVi: string;
  teamNameEn: string;
  positionName: string;
  seniorityMonths: number | null;
  appraisalScoreRate: number | null;
  examScoreRate: number | null;
  /** 技能达标项 / 要求项 */
  skillMet: number | null;
  skillRequired: number | null;
  /** 我的选择；未投为 null */
  myChoice: ElectionVoteChoice | null;
  /** 是否还能投（窗口内且未过期） */
  canVote: boolean;
}

export interface ElectionVoteBoard {
  electionId: string;
  code: string;
  name: string;
  status: ElectionStatus;
  voteStartAt: string | null;
  voteEndAt: string | null;
  /** 是否处于投票窗口 */
  votingOpen: boolean;
  candidates: ElectionVoteBoardCandidate[];
  /** 我已投的候选人数 */
  myVotedCount: number;
  candidateCount: number;
  /** 参与率 %（已投票员工 ÷ 范围内有账号员工） */
  participationRate: number;
}

/** 可投票批次摘要（`GET /elections/vote-boards`，投票页选择批次用） */
export interface ElectionVoteBoardSummary {
  electionId: string;
  code: string;
  name: string;
  status: ElectionStatus;
  voteStartAt: string | null;
  voteEndAt: string | null;
  votingOpen: boolean;
  myVotedCount: number;
  candidateCount: number;
}

export interface ElectionVoteInput {
  candidateEmployeeId: string;
  choice: ElectionVoteChoice;
  comment?: string;
}

export interface ElectionVoteSubmitResult {
  candidateEmployeeId: string;
  choice: ElectionVoteChoice;
  updatedAt: string;
  myVotedCount: number;
  candidateCount: number;
}

export interface ElectionDimensionScores {
  appraisal: number;
  exam: number;
  skill: number;
  seniority: number;
  vote: number;
}

export interface ElectionScoreRow {
  employeeId: string;
  employeeNo: string;
  name: string;
  deptName: string;
  teamName: string;
  positionName: string;
  seniorityMonths: number | null;
  dimensionScores: ElectionDimensionScores;
  objectiveScore: number;
  voteApprove: number;
  voteReject: number;
  voteAbstain: number;
  voteApproveRate: number | null;
  finalScore: number;
  rank: number;
  elected: boolean;
  termLimitSkipped: boolean;
}

export interface ElectionResult {
  electionId: string;
  code: string;
  name: string;
  status: ElectionStatus;
  config: ElectionScoringConfig;
  scoredAt: string | null;
  publishStartAt: string | null;
  publishEndAt: string | null;
  voterCount: number;
  votedCount: number;
  voteCount: number;
  rows: ElectionScoreRow[];
  terms: ElectionTermRow[];
  objections: ElectionObjectionRow[];
  /** 当前是否在公示期 */
  publishing: boolean;
}

export interface ElectionTermRow {
  id: string;
  electionId: string;
  electionCode: string;
  electionName: string;
  employeeId: string;
  employeeNo: string;
  name: string;
  deptName: string;
  teamName: string;
  termNo: number;
  startDate: string;
  endDate: string;
  status: ElectionTermStatus;
  terminateReason: string | null;
}

export interface ElectionTermPage {
  total: number;
  page: number;
  pageSize: number;
  rows: ElectionTermRow[];
}

export interface ElectionObjectionRow {
  id: string;
  electionId: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  candidateEmployeeId: string;
  candidateEmployeeNo: string;
  candidateName: string;
  reason: string;
  status: ElectionObjectionStatus;
  handledBy: string | null;
  handledAt: string | null;
  handleNote: string | null;
  createdAt: string;
}

export interface ElectionObjectionPage {
  total: number;
  page: number;
  pageSize: number;
  rows: ElectionObjectionRow[];
}// ===================== Agent 接入（M5-03） =====================

/**
 * Agent 数据范围档位（只能收窄、不能放大 owner 的范围，rule.md §10.3）。
 * INHERIT 与 owner 完全一致；DEPT 取「指定部门子树 ∩ owner 范围」；SELF 仅 owner 本人档案。
 */
export type AgentScopeMode = 'INHERIT' | 'DEPT' | 'SELF';

/** 客户端数据范围视图（列表列与编辑回显） */
export interface AgentClientScopeView {
  scopeMode: AgentScopeMode;
  /** DEPT 模式选中的部门根节点 id（其余模式为空数组） */
  scopeDeptIds: string[];
  /** 部门根节点（列表列与编辑回显共用；前端按当前语言取 nameZh / nameVi） */
  scopeDeptLabels: Array<{ id: string; nameZh: string; nameVi: string }>;
}

/** client_credentials 令牌响应（POST /mcp/oauth/token） */
export interface AgentTokenResponse {
  access_token: string;
  token_type: 'Bearer';
  /** 有效期（秒），默认 900 */
  expires_in: number;
  /** 令牌作用域，固定 mcp:tools */
  scope: string;
  client_id: string;
}