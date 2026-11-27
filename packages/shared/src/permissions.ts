/**
 * 权限码唯一来源（rule.md §4.2）。
 * 前端 v-permission、后端 @RequirePermissions、MCP tool 授权都从这里取，禁止在业务代码里写字符串。
 *
 * 约定：code = `模块:对象:动作`，module = code 的第一段。
 * type: MENU -> 菜单/路由；BUTTON -> 页面按钮；API -> 后端接口（按钮通常同时映射一个 API 码）。
 */

export type PermissionType = 'MENU' | 'BUTTON' | 'API';

export interface PermissionDef {
  code: string;
  nameZh: string;
  nameVi: string;
  nameEn: string;
  module: string;
  type: PermissionType;
  parentCode?: string;
  routePath?: string;
  icon?: string;
  sortOrder: number;
}

/** [code, 中文, Tiếng Việt, English, type, sort, parentCode?, routePath?, icon?] */
type Row = [
  string,
  string,
  string,
  string,
  PermissionType,
  number,
  string?,
  string?,
  string?,
];

const ROWS: Row[] = [
  // ===== 员工档案 =====
  ['employee:profile:read', '员工档案查看', 'Xem hồ sơ nhân viên', 'View employee profile', 'MENU', 100, undefined, '/employees', 'user'],
  ['employee:profile:create', '新增员工', 'Thêm nhân viên', 'Create employee', 'BUTTON', 101, 'employee:profile:read'],
  ['employee:profile:update', '编辑员工', 'Sửa nhân viên', 'Update employee', 'BUTTON', 102, 'employee:profile:read'],
  ['employee:profile:delete', '删除员工', 'Xóa nhân viên', 'Delete employee', 'BUTTON', 103, 'employee:profile:read'],
  ['employee:profile:import', '导入员工', 'Nhập nhân viên', 'Import employees', 'BUTTON', 104, 'employee:profile:read'],
  ['employee:profile:export', '导出员工', 'Xuất nhân viên', 'Export employees', 'BUTTON', 105, 'employee:profile:read'],
  ['employee:sensitive:read', '查看敏感字段', 'Xem trường nhạy cảm', 'View sensitive fields', 'API', 106, 'employee:profile:read'],

  // ===== 技能 =====
  ['employee:skill:read', '技能矩阵查看', 'Xem ma trận kỹ năng', 'View skill matrix', 'MENU', 120, undefined, '/skills', 'chart'],
  ['employee:skill:update', '技能维护', 'Cập nhật kỹ năng', 'Update skills', 'BUTTON', 121, 'employee:skill:read'],
  ['employee:certificate:read', '证书到期提醒', 'Cảnh báo chứng chỉ hết hạn', 'Certificate expiry alerts', 'MENU', 122, undefined, '/certificates', 'calendar'],
  ['employee:certificate:update', '证书维护', 'Cập nhật chứng chỉ', 'Update certificates', 'BUTTON', 123, 'employee:certificate:read'],

  // ===== 谈话记录 =====
  ['talk:record:read', '谈话记录查看', 'Xem biên bản trao đổi', 'View talk records', 'MENU', 200, undefined, '/talks', 'file'],
  ['talk:record:create', '新增谈话记录', 'Tạo biên bản trao đổi', 'Create talk record', 'BUTTON', 201, 'talk:record:read'],
  ['talk:record:update', '编辑谈话记录', 'Sửa biên bản trao đổi', 'Update talk record', 'BUTTON', 202, 'talk:record:read'],
  ['talk:record:delete', '删除谈话记录', 'Xóa biên bản trao đổi', 'Delete talk record', 'BUTTON', 203, 'talk:record:read'],
  ['talk:followup:read', '跟进待办查看', 'Xem việc cần theo dõi', 'View talk follow-ups', 'MENU', 204, 'talk:record:read', '/talk-follow-ups', 'task'],
  ['talk:followup:update', '跟进事项维护', 'Cập nhật việc theo dõi', 'Update talk follow-ups', 'BUTTON', 205, 'talk:followup:read'],

  // ===== 车间考核 =====
  ['appraisal:template:read', '考核模板查看', 'Xem mẫu đánh giá', 'View appraisal templates', 'MENU', 300, undefined, '/appraisal/templates', 'task'],
  ['appraisal:template:manage', '考核模板维护', 'Quản lý mẫu đánh giá', 'Manage appraisal templates', 'BUTTON', 301, 'appraisal:template:read'],
  ['appraisal:record:read', '考核记录查看', 'Xem kết quả đánh giá', 'View appraisals', 'MENU', 302, undefined, '/appraisals', 'task'],
  ['appraisal:record:create', '录入考核', 'Nhập đánh giá', 'Create appraisal', 'BUTTON', 303, 'appraisal:record:read'],
  ['appraisal:record:review', '复核考核', 'Phê duyệt đánh giá', 'Review appraisal', 'BUTTON', 304, 'appraisal:record:read'],
  ['appraisal:record:update', '编辑考核记录', 'Sửa bản đánh giá', 'Update appraisal', 'BUTTON', 305, 'appraisal:record:read'],
  ['appraisal:record:appeal', '发起/撤回申诉', 'Khiếu nại / Rút khiếu nại', 'Appeal appraisal', 'BUTTON', 306, 'appraisal:record:read'],
  ['appraisal:record:delete', '删除考核草稿', 'Xóa bản nháp đánh giá', 'Delete appraisal draft', 'BUTTON', 307, 'appraisal:record:read'],

  // ===== 题库与试卷 =====
  ['exam:question:read', '题库查看', 'Xem ngân hàng câu hỏi', 'View question bank', 'MENU', 400, undefined, '/exam/questions', 'database'],
  ['exam:question:create', '新增题目', 'Thêm câu hỏi', 'Create question', 'BUTTON', 401, 'exam:question:read'],
  ['exam:question:update', '编辑题目', 'Sửa câu hỏi', 'Update question', 'BUTTON', 402, 'exam:question:read'],
  ['exam:question:delete', '删除题目', 'Xóa câu hỏi', 'Delete question', 'BUTTON', 403, 'exam:question:read'],
  ['exam:question:review', '审核发布题目', 'Duyệt câu hỏi', 'Review questions', 'BUTTON', 404, 'exam:question:read'],
  ['exam:knowledge-point:read', '知识点标签查看', 'Xem nhãn kiến thức', 'View knowledge points', 'BUTTON', 405, 'exam:question:read'],
  ['exam:knowledge-point:manage', '知识点标签维护', 'Quản lý nhãn kiến thức', 'Manage knowledge points', 'BUTTON', 406, 'exam:knowledge-point:read'],
  ['exam:paper:read', '试卷查看', 'Xem đề thi', 'View papers', 'MENU', 410, undefined, '/exam/papers', 'file'],
  ['exam:paper:manage', '组卷与维护', 'Tạo và quản lý đề', 'Manage papers', 'BUTTON', 411, 'exam:paper:read'],
  ['exam:paper:publish', '发布试卷', 'Phát hành đề', 'Publish paper', 'BUTTON', 412, 'exam:paper:read'],
  ['exam:task:read', '考试任务查看', 'Xem kỳ thi', 'View exam tasks', 'MENU', 420, undefined, '/exam/tasks', 'calendar'],
  ['exam:task:manage', '下发/取消考试', 'Giao/ Hủy kỳ thi', 'Manage exam tasks', 'BUTTON', 421, 'exam:task:read'],
  ['exam:attempt:read', '作答进度查看', 'Xem tiến độ làm bài', 'View attempt progress', 'BUTTON', 422, 'exam:task:read'],
  ['exam:attempt:grade', '阅卷评分', 'Chấm bài', 'Grade attempts', 'BUTTON', 430, 'exam:grading'],
  ['exam:grading', '阅卷与成绩', 'Chấm bài và điểm', 'Grading & results', 'MENU', 425, undefined, '/exam/grading', 'file'],
  ['exam:result:read', '考试成绩查看', 'Xem kết quả thi', 'View exam results', 'MENU', 440, undefined, '/exam/results', 'chart'],
  ['exam:result:export', '导出成绩', 'Xuất kết quả', 'Export results', 'BUTTON', 441, 'exam:result:read'],
  ['exam:result:publish', '成绩发布', 'Phát hành điểm', 'Publish results', 'BUTTON', 442, 'exam:grading'],

  // ===== 班组长评选 =====
  ['election:plan:read', '评选方案查看', 'Xem kế hoạch bầu chọn', 'View elections', 'MENU', 500, undefined, '/elections', 'users'],
  ['election:plan:manage', '评选方案维护', 'Quản lý kế hoạch bầu chọn', 'Manage elections', 'BUTTON', 501, 'election:plan:read'],
  ['election:candidate:manage', '候选人维护', 'Quản lý ứng viên', 'Manage candidates', 'BUTTON', 502, 'election:plan:read'],
  ['election:vote:cast', '参与投票', 'Bỏ phiếu', 'Cast vote', 'BUTTON', 503, 'election:plan:read'],
  ['election:result:publish', '公示结果', 'Công bố kết quả', 'Publish result', 'BUTTON', 504, 'election:plan:read'],
  ['election:candidate:export', '候选人导出', 'Xuất ứng viên', 'Export candidates', 'BUTTON', 505, 'election:plan:read'],
  ['election:vote:read', '评议投票', 'Bỏ phiếu đánh giá', 'Evaluation voting', 'MENU', 506, undefined, '/elections/vote', 'task'],
  ['election:result:read', '结果与任期', 'Kết quả và nhiệm kỳ', 'Results and terms', 'MENU', 507, undefined, '/elections/result', 'chart'],
  ['election:result:export', '导出结果', 'Xuất kết quả', 'Export result', 'BUTTON', 508, 'election:result:read'],
  ['election:objection:handle', '异议处理', 'Xử lý khiếu nại', 'Handle objections', 'BUTTON', 509, 'election:plan:read'],

  // ===== 统计分析 =====
  ['analytics:exam:read', '考试分析', 'Phân tích thi', 'Exam analytics', 'MENU', 600, undefined, '/analytics/exam', 'chart'],
  ['analytics:employee:read', '人员分析', 'Phân tích nhân sự', 'HR analytics', 'MENU', 601, undefined, '/analytics/employee', 'chart'],
  ['analytics:export', '导出报表', 'Xuất báo cáo', 'Export analytics', 'BUTTON', 602, 'analytics:exam:read'],

  // ===== 系统管理 =====
  ['system:user:read', '用户管理', 'Quản lý người dùng', 'Users', 'MENU', 900, undefined, '/system/users', 'user'],
  ['system:user:create', '新增用户', 'Thêm người dùng', 'Create user', 'BUTTON', 901, 'system:user:read'],
  ['system:user:update', '编辑用户', 'Sửa người dùng', 'Update user', 'BUTTON', 902, 'system:user:read'],
  ['system:user:reset-password', '重置密码', 'Đặt lại mật khẩu', 'Reset password', 'BUTTON', 903, 'system:user:read'],
  ['system:role:read', '角色管理', 'Quản lý vai trò', 'Roles', 'MENU', 910, undefined, '/system/roles', 'users'],
  ['system:role:manage', '角色与权限维护', 'Quản lý vai trò & quyền', 'Manage roles', 'BUTTON', 911, 'system:role:read'],
  ['system:dept:read', '组织架构', 'Cơ cấu tổ chức', 'Organization', 'MENU', 920, undefined, '/system/depts', 'factory'],
  ['system:dept:manage', '组织维护', 'Quản lý tổ chức', 'Manage organization', 'BUTTON', 921, 'system:dept:read'],
  ['system:dict:read', '数据字典', 'Từ điển dữ liệu', 'Dictionaries', 'MENU', 930, undefined, '/system/dicts', 'table'],
  ['system:dict:manage', '字典维护', 'Quản lý từ điển', 'Manage dictionaries', 'BUTTON', 931, 'system:dict:read'],
  ['system:audit:read', '审计日志', 'Nhật ký kiểm toán', 'Audit log', 'MENU', 940, undefined, '/system/audit', 'security'],
  ['system:agent:read', 'Agent 接入管理', 'Quản lý Agent', 'Agent clients', 'MENU', 950, undefined, '/system/agents', 'machine'],
  ['system:agent:manage', 'Agent 授权维护', 'Quản lý ủy quyền Agent', 'Manage agent grants', 'BUTTON', 951, 'system:agent:read'],
  ['system:webhook:read', 'Webhook 订阅', 'Đăng ký Webhook', 'Webhooks', 'MENU', 960, undefined, '/system/webhooks', 'workflow'],
  ['system:webhook:manage', 'Webhook 维护', 'Quản lý Webhook', 'Manage webhooks', 'BUTTON', 961, 'system:webhook:read'],
];

export const PERMISSIONS: PermissionDef[] = ROWS.map((r) => ({
  code: r[0],
  nameZh: r[1],
  nameVi: r[2],
  nameEn: r[3],
  type: r[4],
  sortOrder: r[5],
  parentCode: r[6],
  routePath: r[7],
  icon: r[8],
  module: r[0].split(':')[0],
}));

export const PERMISSION_CODES: string[] = PERMISSIONS.map((p) => p.code);

/** 单个权限码是否被授予（支持 * / module:* / module:object:* 通配） */
export function hasPermission(granted: string[], required: string): boolean {
  if (granted.includes('*')) return true;
  const parts = required.split(':');
  for (const g of granted) {
    if (g === required) return true;
    if (g.endsWith('*')) {
      const prefix = g.slice(0, -1); // 'employee:' or 'employee:profile:'
      if (required.startsWith(prefix)) return true;
    }
  }
  return false;
}