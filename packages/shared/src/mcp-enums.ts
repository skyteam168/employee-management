/**
 * M6-22（⑫ 枚举清单）：MCP 工具可查询的枚举全集。
 *
 * 真值原则：
 * - 只放「Agent 需要传参或需要判读」的枚举，不放纯内部枚举；
 * - `code` 必须与 Prisma enum / types.ts 的字符串字面量逐字一致（发布后不得改名）；
 * - 三语标签与 web 端所见文案一致，避免 Agent 与界面各说一套；
 * - `gradeLevel` 不入本表：它是考核模板自定义档位（存 `appraisal_template_grade`），
 *   由 `meta.enum` 运行时读库返回，不在代码里写死。
 */
import type { ElectionFailReason } from './types';

/** 单个枚举项（与 DictEnumItem 同结构，便于复用前端字典渲染） */
export interface McpEnumItem {
  /** 落库 / 传参用的代码 */
  code: string;
  zh: string;
  vi: string;
  en: string;
}

/** 一个枚举域 */
export interface McpEnumDomain {
  /** 域名，`meta.enum` 的 `type` 入参取值 */
  code: McpEnumDomainCode;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  /** 该枚举来自哪里（Agent 据此判断是否为封闭集合） */
  source: string;
  items: McpEnumItem[];
}

/** `meta.enum` 支持的枚举域（`all` 表示一次返回全部） */
export const MCP_ENUM_DOMAIN_CODES = [
  'employmentStatus',
  'employeeType',
  'appraisalStatus',
  'electionStatus',
  'examTaskStatus',
  'failReason',
  'gradeLevel',
] as const;

export type McpEnumDomainCode = (typeof MCP_ENUM_DOMAIN_CODES)[number];

/** 员工在职状态（Prisma EmploymentStatus） */
export const MCP_ENUM_EMPLOYMENT_STATUS: McpEnumItem[] = [
  { code: 'PROBATION', zh: '试用', vi: 'Thử việc', en: 'Probation' },
  { code: 'ACTIVE', zh: '在职', vi: 'Đang làm việc', en: 'Active' },
  { code: 'SUSPENDED', zh: '停职/长假', vi: 'Tạm nghỉ', en: 'Suspended' },
  { code: 'RESIGNED', zh: '离职', vi: 'Đã nghỉ việc', en: 'Resigned' },
];

/** 员工类型（Prisma EmployeeType） */
export const MCP_ENUM_EMPLOYEE_TYPE: McpEnumItem[] = [
  { code: 'STAFF', zh: '员工', vi: 'Nhân viên', en: 'Staff' },
  { code: 'CADRE', zh: '干部', vi: 'Cán bộ', en: 'Cadre' },
];

/** 考核记录状态（Prisma AppraisalRecordStatus） */
export const MCP_ENUM_APPRAISAL_STATUS: McpEnumItem[] = [
  { code: 'DRAFT', zh: '草稿', vi: 'Bản nháp', en: 'Draft' },
  { code: 'SUBMITTED', zh: '已提交', vi: 'Đã gửi duyệt', en: 'Submitted' },
  { code: 'APPROVED', zh: '已审批', vi: 'Đã duyệt', en: 'Approved' },
  { code: 'REJECTED', zh: '已驳回', vi: 'Bị từ chối', en: 'Rejected' },
  { code: 'APPEALING', zh: '申诉中', vi: 'Đang khiếu nại', en: 'Appealing' },
];

/** 选举届状态（Prisma ElectionStatus） */
export const MCP_ENUM_ELECTION_STATUS: McpEnumItem[] = [
  { code: 'DRAFT', zh: '草稿', vi: 'Bản nháp', en: 'Draft' },
  { code: 'SCREENING', zh: '资格筛选中', vi: 'Đang xét điều kiện', en: 'Screening' },
  { code: 'OPEN', zh: '投票中', vi: 'Đang bỏ phiếu', en: 'Open for voting' },
  { code: 'CLOSED', zh: '已截止', vi: 'Đã đóng', en: 'Closed' },
  { code: 'PUBLISHED', zh: '已公布', vi: 'Đã công bố', en: 'Published' },
];

/** 考试任务状态（Prisma ExamTaskStatus） */
export const MCP_ENUM_EXAM_TASK_STATUS: McpEnumItem[] = [
  { code: 'DRAFT', zh: '草稿', vi: 'Bản nháp', en: 'Draft' },
  { code: 'PUBLISHED', zh: '已下发', vi: 'Đã phát hành', en: 'Published' },
  { code: 'CLOSED', zh: '已截止', vi: 'Đã đóng', en: 'Closed' },
];

/**
 * 班组长评选淘汰原因（types.ts `ElectionFailReason`，共 11 种）。
 * 顺序与类型声明一致；新增值必须同时改 types.ts，否则此处会编译报错。
 */
export const MCP_ENUM_FAIL_REASON: Array<McpEnumItem & { code: ElectionFailReason }> = [
  { code: 'NOT_ACTIVE', zh: '非在职状态', vi: 'Không ở trạng thái đang làm việc', en: 'Not in active status' },
  { code: 'POSITION_OUT_OF_SCOPE', zh: '岗位不在评选范围', vi: 'Chức danh ngoài phạm vi bình chọn', en: 'Position out of scope' },
  { code: 'SENIORITY_MISSING', zh: '入职日期缺失', vi: 'Thiếu ngày vào làm', en: 'Hire date missing' },
  { code: 'SENIORITY_NOT_ENOUGH', zh: '工龄不足', vi: 'Chưa đủ thâm niên', en: 'Seniority not enough' },
  { code: 'APPRAISAL_INSUFFICIENT', zh: '考核记录不足', vi: 'Không đủ bản ghi đánh giá', en: 'Insufficient appraisal records' },
  { code: 'APPRAISAL_GRADE_LOW', zh: '考核等级偏低', vi: 'Mức đánh giá quá thấp', en: 'Appraisal grade too low' },
  { code: 'EXAM_SAMPLE_INSUFFICIENT', zh: '考试样本不足', vi: 'Không đủ mẫu bài thi', en: 'Insufficient exam samples' },
  { code: 'EXAM_SCORE_LOW', zh: '考试分数偏低', vi: 'Điểm thi quá thấp', en: 'Exam score too low' },
  { code: 'EXAM_PASS_RATE_LOW', zh: '考试通过率偏低', vi: 'Tỷ lệ đạt quá thấp', en: 'Exam pass rate too low' },
  { code: 'SKILL_MISSING', zh: '缺少要求的技能', vi: 'Thiếu kỹ năng yêu cầu', en: 'Required skill missing' },
  { code: 'SKILL_NOT_ENOUGH', zh: '技能等级不足', vi: 'Trình độ kỹ năng chưa đủ', en: 'Skill level not enough' },
];

/** 除 gradeLevel（运行时读库）之外的静态枚举域 */
export const MCP_ENUM_DOMAINS: McpEnumDomain[] = [
  {
    code: 'employmentStatus',
    nameZh: '员工在职状态',
    nameVi: 'Trạng thái làm việc',
    nameEn: 'Employment status',
    source: 'Prisma EmploymentStatus',
    items: MCP_ENUM_EMPLOYMENT_STATUS,
  },
  {
    code: 'employeeType',
    nameZh: '员工类型',
    nameVi: 'Loại nhân viên',
    nameEn: 'Employee type',
    source: 'Prisma EmployeeType',
    items: MCP_ENUM_EMPLOYEE_TYPE,
  },
  {
    code: 'appraisalStatus',
    nameZh: '考核记录状态',
    nameVi: 'Trạng thái bản đánh giá',
    nameEn: 'Appraisal record status',
    source: 'Prisma AppraisalRecordStatus',
    items: MCP_ENUM_APPRAISAL_STATUS,
  },
  {
    code: 'electionStatus',
    nameZh: '评选届状态',
    nameVi: 'Trạng thái kỳ bình chọn',
    nameEn: 'Election status',
    source: 'Prisma ElectionStatus',
    items: MCP_ENUM_ELECTION_STATUS,
  },
  {
    code: 'examTaskStatus',
    nameZh: '考试任务状态',
    nameVi: 'Trạng thái nhiệm vụ thi',
    nameEn: 'Exam task status',
    source: 'Prisma ExamTaskStatus',
    items: MCP_ENUM_EXAM_TASK_STATUS,
  },
  {
    code: 'failReason',
    nameZh: '评选淘汰原因',
    nameVi: 'Lý do loại',
    nameEn: 'Election fail reason',
    source: 'types.ts ElectionFailReason（封闭集合，11 种）',
    items: MCP_ENUM_FAIL_REASON,
  },
];

/** 取某个静态枚举域；`gradeLevel` 与未知值返回 undefined（由调用方读库或报 9001） */
export function findMcpEnumDomain(code: string): McpEnumDomain | undefined {
  return MCP_ENUM_DOMAINS.find((domain) => domain.code === code);
}