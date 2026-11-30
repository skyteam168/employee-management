/**
 * MCP / Agent 接入工具清单（M5-00）。
 * 工具实现在 M5-01（Server 骨架）与 M5-02/05（只读/写工具）落地，本文件只提供：
 * ① 授权页的工具选择范围；② 后端校验授权项是否合法；③ 前端三语文案。
 * 工具名一旦发布不得改名（Agent 侧按名字调用），新增走追加。
 */
export type McpToolMode = 'READ' | 'WRITE';

export interface McpToolDef {
  /** 工具名，如 employee.search，全小写 + 点分层 */
  name: string;
  /** 归属分组，用于授权页归类 */
  group: string;
  /** READ 只读 / WRITE 写（写需要两步确认） */
  mode: McpToolMode;
  /** 是否会读到脱敏字段（身份证、手机、住址等） */
  sensitive: boolean;
  /**
   * M6-21：无敏感授权时是否降级返回，而不是整条 9102 拒绝。
   * 仅对「Agent 侧本来就强制掩码」的工具开启（如 employee.get_profile），
   * 降级后返回基础档案 + maskedFields + degraded 标记。
   */
  degradeOnSensitiveDenied?: boolean;
  /** 写操作默认要求 confirm_token 两步确认（M5-05） */
  requiresConfirmation: boolean;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  descZh: string;
  descVi: string;
  descEn: string;
}

export const MCP_TOOLS: McpToolDef[] = [
  {
    name: 'employee.search',
    group: 'employee',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '员工检索',
    nameVi: 'Tìm nhân viên',
    nameEn: 'Search employees',
    descZh: '按工号 / 姓名 / 部门 / 状态检索员工，返回基础档案字段；枚举取值见 `meta.enum`（employmentStatus / employeeType）',
    descVi: 'Tìm nhân viên theo mã, tên, bộ phận, trạng thái; trả về hồ sơ cơ bản; giá trị liệt kê xem `meta.enum`',
    descEn: 'Search employees by employee no, name, department or status; basic profile fields; enum values via `meta.enum`',
  },
  {
    name: 'employee.get_profile',
    group: 'employee',
    mode: 'READ',
    sensitive: true,
    degradeOnSensitiveDenied: true,
    requiresConfirmation: false,
    nameZh: '员工档案详情',
    nameVi: 'Chi tiết hồ sơ',
    nameEn: 'Get employee profile',
    descZh:
      '读取单个员工档案；无敏感授权时降级返回基础档案 + maskedFields（不整条拒绝），敏感字段一律掩码',
    descVi:
      'Đọc hồ sơ một nhân viên; nếu chưa được cấp quyền nhạy cảm thì trả hồ sơ cơ bản + maskedFields (không từ chối toàn bộ)',
    descEn:
      'Read one employee profile; without sensitive grant returns basic profile + maskedFields instead of rejecting',
  },
  {
    name: 'employee.skill_matrix',
    group: 'employee',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '技能矩阵',
    nameVi: 'Ma trận kỹ năng',
    nameEn: 'Skill matrix',
    descZh: '按车间 / 班组 / 技能汇总持证人数与等级分布（人数口径，不含个人明细）',
    descVi: 'Tổng hợp số người có kỹ năng và phân bố cấp độ theo xưởng, tổ',
    descEn: 'Aggregate skill holders and level distribution by workshop/team',
  },
  {
    name: 'employee.skill_detail',
    group: 'employee',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '员工技能明细',
    nameVi: 'Chi tiết kỹ năng nhân viên',
    nameEn: 'Employee skill detail',
    descZh:
      '读取单个员工逐项技能：等级 / 岗位应达等级 / 是否达标 / 缺口，多技能多等级，可据此复算技能维度得分',
    descVi:
      'Đọc từng kỹ năng của một nhân viên: cấp độ, cấp yêu cầu, đạt hay không, thiếu bao nhiêu',
    descEn:
      'Per-skill levels of one employee with required level and met flag; enough to recompute the skill score',
  },
  {
    name: 'talk.list',
    group: 'talk',
    mode: 'READ',
    sensitive: true,
    requiresConfirmation: false,
    nameZh: '谈话记录列表',
    nameVi: 'Danh sách ghi chú trò chuyện',
    nameEn: 'List talk records',
    descZh: '按员工 / 时间 / 类型查询谈话记录，内容可能涉及隐私',
    descVi: 'Tra cứu ghi chú trò chuyện theo nhân viên, thời gian, loại; nội dung có thể riêng tư',
    descEn: 'Query talk records by employee, date or type; content may be private',
  },
  {
    name: 'appraisal.list',
    group: 'appraisal',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '考核结果列表',
    nameVi: 'Danh sách kết quả đánh giá',
    nameEn: 'List appraisals',
    descZh: '按周期 / 车间查询考核结果与等级分布；status 与 gradeLevel 取值见 `meta.enum`',
    descVi: 'Tra cứu kết quả đánh giá theo kỳ, xưởng và phân bố mức; giá trị status/gradeLevel xem `meta.enum`',
    descEn: 'Query appraisal results and grade distribution by period/workshop; status & gradeLevel via `meta.enum`',
  },
  {
    name: 'appraisal.distribution',
    group: 'appraisal',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '考核分布统计',
    nameVi: 'Phân bố kết quả đánh giá',
    nameEn: 'Appraisal distribution',
    descZh:
      '按车间 / 班组 / 等级 / 月份聚合考核条数与 A~D 分布，同时给出重复记录（同人同期）与覆盖率（应为/已评/缺失）',
    descVi:
      'Tổng hợp số bản ghi và phân bố mức A~D theo xưỡng, tổ, mức, tháng; kèm bản ghi trùng và độ phủ',
    descEn:
      'Aggregate appraisal counts and A~D distribution by dept/team/grade/month, with duplicates and coverage',
  },
  {
    name: 'exam.result_summary',
    group: 'exam',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '考试成绩汇总',
    nameVi: 'Tổng hợp điểm thi',
    nameEn: 'Exam result summary',
    descZh:
      '按考试任务 / 车间 / 班组汇总平均分、最高最低学生分、及格率与覆盖率；带 fullScore 与 highestStudentScore 等无歧义字段名（本系统题目只挂知识点，无工序维度）',
    descVi:
      'Tổng hợp điểm trung bình, điểm cao/thấp nhất, tỷ lệ đạt và độ phủ theo bài thi/xưởng/tổ',
    descEn:
      'Aggregate average/highest/lowest student score, pass rate and coverage by exam task/workshop/team',
  },
  {
    name: 'exam.kp_summary',
    group: 'exam',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '知识点掌握汇总',
    nameVi: 'Tổng hợp điểm kiến thức',
    nameEn: 'Knowledge point summary',
    descZh:
      '按知识点汇总平均得分率、及格率与掌握率（题目只挂知识点，本系统无工序维度）',
    descVi: 'Tổng hợp tỷ lệ điểm, tỷ lệ đạt và mức nắm theo từng điểm kiến thức',
    descEn: 'Aggregate score rate, pass rate and mastery per knowledge point',
  },
  {
    name: 'election.candidates',
    group: 'election',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '候选人名单',
    nameVi: 'Danh sách ứng viên',
    nameEn: 'Election candidates',
    descZh: '按评选批次读取候选人与得分构成',
    descVi: 'Đọc ứng viên và cơ cấu điểm theo đợt bình chọn',
    descEn: 'Read candidates and score breakdown of an election round',
  },
  {
    name: 'election.list',
    group: 'election',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '评选批次列表',
    nameVi: 'Danh sách đợt bình chọn',
    nameEn: 'Election list',
    descZh: '按年度 / 状态 / 编号关键字列出评选批次（编号 EL-YYYY-NNNN、候选池与通过人数），用于发现 electionId',
    descVi: 'Liệt kê đợt bình chọn theo năm / trạng thái / mã (EL-YYYY-NNNN) kèm số ứng viên, dùng để lấy electionId',
    descEn: 'List election rounds by year/status/code (EL-YYYY-NNNN) with candidate counts, to discover electionId',
  },
  {
    name: 'election.result',
    group: 'election',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '评选结果与得分构成',
    nameVi: 'Kết quả và cơ cấu điểm bình chọn',
    nameEn: 'Election result & score breakdown',
    descZh: '读取已结算批次的最终分、排名、当选结果、五维得分（考核/考试/技能/工龄/评议）与评分口径（权重、满分月数、名额）',
    descVi: 'Đọc điểm cuối, thứ hạng, trúng cử, điểm 5 chiều (đánh giá/thi/kỹ năng/thâm niên/bình chọn) và cấu hình chấm điểm',
    descEn: 'Read final score, rank, elected flag, five dimension scores (appraisal/exam/skill/seniority/vote) and the scoring config',
  },
  {
    name: 'talk.create',
    group: 'talk',
    mode: 'WRITE',
    sensitive: false,
    requiresConfirmation: true,
    nameZh: '新增谈话记录',
    nameVi: 'Tạo ghi chú trò chuyện',
    nameEn: 'Create talk record',
    descZh: '写入一条谈话记录（草稿），需 confirm_token 二次确认后落库',
    descVi: 'Ghi một ghi chú trò chuyện (nháp), cần confirm_token để lưu',
    descEn: 'Create a talk record draft; persisted only after confirm_token confirmation',
  },
  {
    name: 'appraisal.create_draft',
    group: 'appraisal',
    mode: 'WRITE',
    sensitive: false,
    requiresConfirmation: true,
    nameZh: '新增考核草稿',
    nameVi: 'Tạo bản nháp đánh giá',
    nameEn: 'Create appraisal draft',
    descZh: '写入一条考核草稿，需 confirm_token 二次确认；提交审批仍由人工在系统内完成',
    descVi: 'Tạo bản nháp đánh giá, cần confirm_token; việc trình duyệt vẫn do người dùng làm trên hệ thống',
    descEn: 'Create an appraisal draft with confirm_token; submission for approval stays manual',
  },
  {
    name: 'meta.enum',
    group: 'meta',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '枚举清单',
    nameVi: 'Danh mục giá trị liệt kê',
    nameEn: 'Enum catalog',
    descZh:
      '查询各枚举的完整取值（employmentStatus / employeeType / appraisalStatus / electionStatus / examTaskStatus / failReason / gradeLevel），并返回当前数据范围（可见人数与车间），便于判断 0 命中是「无数据」还是「超出数据范围」',
    descVi:
      'Tra cứu đầy đủ giá trị các bảng liệt kê (employmentStatus / employeeType / appraisalStatus / electionStatus / examTaskStatus / failReason / gradeLevel) và phạm vi dữ liệu hiện tại (số nhân viên, xưởng được thấy)',
    descEn:
      'List all enum values (employmentStatus / employeeType / appraisalStatus / electionStatus / examTaskStatus / failReason / gradeLevel) plus the caller data scope (visible employees/workshops), so 0 hits can be told apart from out-of-scope',
  },
  {
    name: 'system.ping',
    group: 'system',
    mode: 'READ',
    sensitive: false,
    requiresConfirmation: false,
    nameZh: '连通性测试',
    nameVi: 'Kiểm tra kết nối',
    nameEn: 'Ping',
    descZh: '返回服务时间与当前客户端标识，用于验证 Agent 接入链路是否通畅',
    descVi: 'Trả về giờ máy chủ và mã ứng dụng hiện tại để kiểm tra kết nối Agent',
    descEn: 'Return server time and the calling client id; used to verify the agent link',
  },
];

export const MCP_TOOL_NAMES: string[] = MCP_TOOLS.map((tool) => tool.name);

export const MCP_TOOL_GROUPS: string[] = Array.from(new Set(MCP_TOOLS.map((tool) => tool.group)));

export function findMcpTool(name: string): McpToolDef | undefined {
  return MCP_TOOLS.find((tool) => tool.name === name);
}

/** 按当前语言取工具名称；缺该语言退回中文 */
export function mcpToolName(tool: McpToolDef, locale: string): string {
  const lang = (locale || '').toLowerCase();
  if (lang.startsWith('vi')) return tool.nameVi || tool.nameZh;
  if (lang.startsWith('en')) return tool.nameEn || tool.nameZh;
  return tool.nameZh;
}

/** 按当前语言取工具说明；缺该语言退回中文 */
export function mcpToolDesc(tool: McpToolDef, locale: string): string {
  const lang = (locale || '').toLowerCase();
  if (lang.startsWith('vi')) return tool.descVi || tool.descZh;
  if (lang.startsWith('en')) return tool.descEn || tool.descZh;
  return tool.descZh;
}