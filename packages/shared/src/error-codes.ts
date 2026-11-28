/**
 * 业务错误码唯一来源（rule.md §6）。
 * 域前缀：1xxx 认证、2xxx 员工/组织、3xxx 谈话/考核、4xxx 考试、5xxx 评选、9xxx 系统。
 */
export interface ErrorDef {
  code: number;
  httpStatus: number;
  messageZh: string;
  messageVi: string;
  messageEn: string;
}

export const ERRORS = {
  OK: { code: 0, httpStatus: 200, messageZh: '成功', messageVi: 'Thành công', messageEn: 'OK' },

  // 认证与授权
  AUTH_INVALID_CREDENTIALS: { code: 1001, httpStatus: 401, messageZh: '用户名或密码错误', messageVi: 'Sai tên đăng nhập hoặc mật khẩu', messageEn: 'Invalid username or password' },
  AUTH_TOKEN_INVALID: { code: 1002, httpStatus: 401, messageZh: '登录已失效，请重新登录', messageVi: 'Phiên đăng nhập hết hạn', messageEn: 'Invalid or expired token' },
  AUTH_ACCOUNT_DISABLED: { code: 1003, httpStatus: 403, messageZh: '账号已停用', messageVi: 'Tài khoản đã bị vô hiệu hóa', messageEn: 'Account disabled' },
  AUTH_ACCOUNT_LOCKED: { code: 1004, httpStatus: 423, messageZh: '账号已锁定，请稍后再试', messageVi: 'Tài khoản bị khóa, vui lòng thử lại sau', messageEn: 'Account locked' },
  AUTH_FORBIDDEN: { code: 1005, httpStatus: 403, messageZh: '没有权限执行该操作', messageVi: 'Không có quyền thực hiện', messageEn: 'Forbidden' },
  AUTH_NO_DATA_SCOPE: { code: 1006, httpStatus: 403, messageZh: '没有可访问的数据范围', messageVi: 'Không có phạm vi dữ liệu', messageEn: 'No data scope granted' },
  // M6-30-6：首次登录强制改密——未改密前除改密/登出/me 外一律拦下
  AUTH_PASSWORD_CHANGE_REQUIRED: { code: 1007, httpStatus: 403, messageZh: '请先修改初始密码', messageVi: 'Vui lòng đổi mật khẩu ban đầu trước', messageEn: 'Password change required' },
  AUTH_WEAK_PASSWORD: { code: 1008, httpStatus: 400, messageZh: '新密码过于简单或与账号信息重复，请换一个', messageVi: 'Mật khẩu mới quá đơn giản hoặc trùng thông tin tài khoản', messageEn: 'New password is too weak' },

  // 员工与组织
  EMP_NOT_FOUND: { code: 2001, httpStatus: 404, messageZh: '员工不存在', messageVi: 'Không tìm thấy nhân viên', messageEn: 'Employee not found' },
  EMP_NO_DUPLICATED: { code: 2002, httpStatus: 409, messageZh: '工号已存在', messageVi: 'Mã nhân viên đã tồn tại', messageEn: 'Employee number duplicated' },
  EMP_STATE_INVALID: { code: 2003, httpStatus: 400, messageZh: '当前状态不允许该操作', messageVi: 'Trạng thái không cho phép thao tác', messageEn: 'Invalid state' },
  ORG_NOT_FOUND: { code: 2101, httpStatus: 404, messageZh: '组织节点不存在', messageVi: 'Không tìm thấy đơn vị', messageEn: 'Department not found' },
  ORG_HAS_CHILDREN: { code: 2102, httpStatus: 409, messageZh: '存在下级组织，不能删除', messageVi: 'Còn đơn vị con, không thể xóa', messageEn: 'Department has children' },
  ORG_HAS_EMPLOYEES: { code: 2103, httpStatus: 409, messageZh: '该组织下还有员工，不能删除', messageVi: 'Còn nhân viên trong đơn vị', messageEn: 'Department has employees' },
  ORG_CYCLE: { code: 2104, httpStatus: 400, messageZh: '上级组织不能是自己或自己的下级', messageVi: 'Đơn vị cha không hợp lệ', messageEn: 'Invalid parent department' },

  // 谈话 / 考核
  TALK_NOT_FOUND: { code: 3001, httpStatus: 404, messageZh: '谈话记录不存在', messageVi: 'Không tìm thấy biên bản', messageEn: 'Talk record not found' },
  TALK_ATTACHMENT_NOT_FOUND: { code: 3002, httpStatus: 404, messageZh: '谈话附件不存在', messageVi: 'Không tìm thấy tệp đính kèm', messageEn: 'Talk attachment not found' },
  TALK_CONTENT_RESTRICTED: { code: 3003, httpStatus: 403, messageZh: '机密谈话内容无权查看', messageVi: 'Không có quyền xem nội dung mật', messageEn: 'Confidential content restricted' },
  TALK_FOLLOW_UP_NOT_FOUND: { code: 3004, httpStatus: 404, messageZh: '跟进事项不存在', messageVi: 'Không tìm thấy việc cần theo dõi', messageEn: 'Talk follow-up not found' },
  APPRAISAL_NOT_FOUND: { code: 3101, httpStatus: 404, messageZh: '考核记录不存在', messageVi: 'Không tìm thấy đánh giá', messageEn: 'Appraisal not found' },
  APPRAISAL_STATUS_INVALID: { code: 3102, httpStatus: 400, messageZh: '考核状态不允许该操作', messageVi: 'Trạng thái đánh giá không hợp lệ', messageEn: 'Invalid appraisal status' },
  APPRAISAL_TEMPLATE_NOT_FOUND: { code: 3103, httpStatus: 404, messageZh: '考核模板不存在', messageVi: 'Không tìm thấy mẫu đánh giá', messageEn: 'Appraisal template not found' },
  APPRAISAL_TEMPLATE_CODE_EXISTS: { code: 3104, httpStatus: 409, messageZh: '模板编号已存在', messageVi: 'Mã mẫu đã tồn tại', messageEn: 'Template code already exists' },
  APPRAISAL_TEMPLATE_WEIGHT_INVALID: { code: 3105, httpStatus: 400, messageZh: '指标权重合计必须为 100%', messageVi: 'Tổng trọng số chỉ tiêu phải bằng 100%', messageEn: 'Indicator weights must sum to 100%' },
  APPRAISAL_TEMPLATE_GRADE_INVALID: { code: 3106, httpStatus: 400, messageZh: '评分区间不合法', messageVi: 'Khoảng điểm không hợp lệ', messageEn: 'Invalid score ranges' },
  APPRAISAL_SCORE_INVALID: { code: 3107, httpStatus: 400, messageZh: '指标得分超出满分或与模板指标不一致', messageVi: 'Điểm chỉ tiêu vượt mức hoặc không khớp mẫu', messageEn: 'Invalid indicator score' },
  APPRAISAL_PERIOD_INVALID: { code: 3108, httpStatus: 400, messageZh: '考核期间不合法（开始日期不能晚于结束日期）', messageVi: 'Kỳ đánh giá không hợp lệ', messageEn: 'Invalid appraisal period' },
  APPRAISAL_TEMPLATE_INACTIVE: { code: 3109, httpStatus: 400, messageZh: '模板未启用，不能用于考核', messageVi: 'Mẫu chưa kích hoạt, không thể dùng để đánh giá', messageEn: 'Template is not active' },
  APPRAISAL_GRADE_NOT_MATCHED: { code: 3110, httpStatus: 400, messageZh: '总分未落入任何评分区间', messageVi: 'Tổng điểm không thuộc khoảng điểm nào', messageEn: 'Total score matches no grade range' },
  APPRAISAL_APPEAL_INVALID: { code: 3111, httpStatus: 400, messageZh: '当前状态不允许申诉或申诉处理', messageVi: 'Trạng thái hiện tại không cho phép khiếu nại', messageEn: 'Appeal not allowed in current status' },
  APPRAISAL_REVIEWER_INVALID: { code: 3112, httpStatus: 400, messageZh: '复核人不能与录入人相同', messageVi: 'Người phê duyệt không được trùng người nhập', messageEn: 'Reviewer must differ from appraiser' },

  // 考试
  EXAM_QUESTION_NOT_FOUND: { code: 4001, httpStatus: 404, messageZh: '题目不存在', messageVi: 'Không tìm thấy câu hỏi', messageEn: 'Question not found' },
  EXAM_QUESTION_NOT_BILINGUAL: { code: 4002, httpStatus: 400, messageZh: '题目缺少中文或越南语版本，不能发布', messageVi: 'Câu hỏi thiếu bản Trung hoặc Việt', messageEn: 'Question must be bilingual' },
  EXAM_PAPER_NOT_FOUND: { code: 4003, httpStatus: 404, messageZh: '试卷不存在', messageVi: 'Không tìm thấy đề thi', messageEn: 'Paper not found' },
  EXAM_PAPER_SCORE_MISMATCH: { code: 4004, httpStatus: 400, messageZh: '题目分值合计与试卷总分不一致', messageVi: 'Tổng điểm không khớp', messageEn: 'Score total mismatch' },
  EXAM_TASK_NOT_FOUND: { code: 4005, httpStatus: 404, messageZh: '考试任务不存在', messageVi: 'Không tìm thấy kỳ thi', messageEn: 'Exam task not found' },
  EXAM_TASK_CLOSED: { code: 4006, httpStatus: 409, messageZh: '考试已结束或未开始', messageVi: 'Kỳ thi đã đóng hoặc chưa bắt đầu', messageEn: 'Exam task closed' },
  EXAM_ATTEMPT_NOT_FOUND: { code: 4007, httpStatus: 404, messageZh: '作答记录不存在', messageVi: 'Không tìm thấy bài làm', messageEn: 'Attempt not found' },
  EXAM_QUESTION_CODE_EXISTS: { code: 4008, httpStatus: 409, messageZh: '题目编号已存在', messageVi: 'Mã câu hỏi đã tồn tại', messageEn: 'Question code already exists' },
  EXAM_QUESTION_OPTION_INVALID: { code: 4009, httpStatus: 400, messageZh: '选项或答案与题型不匹配（单选恰 1 个正确、多选至少 2 个、判断固定两项）', messageVi: 'Phương án hoặc đáp án không khớp loại câu hỏi', messageEn: 'Options or answer do not match the question type' },
  EXAM_QUESTION_RUBRIC_INVALID: { code: 4010, httpStatus: 400, messageZh: '实操评分项分值合计必须等于题目分值且至少 1 项', messageVi: 'Tổng điểm tiêu chí thực hành phải bằng điểm câu hỏi', messageEn: 'Practical rubric total must equal the question score' },
  EXAM_QUESTION_STATUS_INVALID: { code: 4012, httpStatus: 409, messageZh: '当前审核状态不允许该操作（仅草稿或已驳回可编辑，待审核或已发布需先撤回）', messageVi: 'Trạng thái duyệt hiện tại không cho phép thao tác này', messageEn: 'Operation not allowed in the current review status' },
  EXAM_KNOWLEDGE_POINT_NOT_FOUND: { code: 4013, httpStatus: 404, messageZh: '知识点不存在或已删除', messageVi: 'Không tìm thấy nhãn kiến thức', messageEn: 'Knowledge point not found' },
  EXAM_KNOWLEDGE_POINT_CODE_EXISTS: { code: 4014, httpStatus: 409, messageZh: '知识点编号已存在', messageVi: 'Mã nhãn kiến thức đã tồn tại', messageEn: 'Knowledge point code already exists' },
  EXAM_KNOWLEDGE_POINT_IN_USE: { code: 4015, httpStatus: 409, messageZh: '知识点已被题目引用，请先解除引用再停用或删除', messageVi: 'Nhãn kiến thức đang được câu hỏi sử dụng', messageEn: 'Knowledge point is referenced by questions' },
  EXAM_QUESTION_REVIEW_REMARK_REQUIRED: { code: 4016, httpStatus: 400, messageZh: '驳回题目必须填写审核意见（至少 2 个字）', messageVi: 'Khi từ chối phải nhập ý kiến duyệt (ít nhất 2 ký tự)', messageEn: 'A rejection remark is required' },
  EXAM_PAPER_CODE_EXISTS: { code: 4019, httpStatus: 409, messageZh: '试卷编号已存在', messageVi: 'Mã đề thi đã tồn tại', messageEn: 'Exam paper code already exists' },
  EXAM_PAPER_STATUS_INVALID: { code: 4020, httpStatus: 409, messageZh: '当前试卷状态不允许该操作（已发布需先撤回草稿才能改卷或删除）', messageVi: 'Trạng thái đề thi không cho phép thao tác này', messageEn: 'Operation not allowed in the current paper status' },
  EXAM_PAPER_QUESTION_INVALID: { code: 4021, httpStatus: 400, messageZh: '试卷题目不可用（不存在、已删除、未发布或重复入卷）', messageVi: 'Câu hỏi không dùng được cho đề thi (không tồn tại, đã xóa, chưa phát hành hoặc trùng)', messageEn: 'Question cannot be used in the paper' },
  EXAM_PAPER_RULE_INVALID: { code: 4022, httpStatus: 400, messageZh: '随机组卷规则不合法（至少 1 条，数量与分值须为正数）', messageVi: 'Quy tắc tạo đề ngẫu nhiên không hợp lệ', messageEn: 'Random paper rule is invalid' },
  EXAM_PAPER_RULE_INSUFFICIENT: { code: 4023, httpStatus: 409, messageZh: '题库可选题不足，无法按规则抽题', messageVi: 'Ngân hàng câu hỏi không đủ để bốc theo quy tắc', messageEn: 'Not enough published questions for the rule' },
  EXAM_PAPER_SCORE_INVALID: { code: 4024, httpStatus: 400, messageZh: '分值不合法（每题分值须大于 0，及格线须大于 0 且不超过总分）', messageVi: 'Điểm số không hợp lệ (điểm mỗi câu > 0, điểm đạt > 0 và không vượt tổng điểm)', messageEn: 'Score is invalid (per-question > 0, pass score must be within total)' },
  EXAM_KNOWLEDGE_POINT_DISABLED: { code: 4017, httpStatus: 409, messageZh: '知识点已停用，不能关联到题目', messageVi: 'Nhãn kiến thức đã ngừng dùng', messageEn: 'Knowledge point is disabled' },
  EXAM_TASK_CODE_EXISTS: { code: 4025, httpStatus: 409, messageZh: '考试任务编号已存在', messageVi: 'Mã kỳ thi đã tồn tại', messageEn: 'Exam task code already exists' },
  EXAM_TASK_PAPER_NOT_PUBLISHED: { code: 4026, httpStatus: 400, messageZh: '只有已发布的试卷才能下发考试', messageVi: 'Chỉ đề thi đã phát hành mới được giao', messageEn: 'Only a published paper can be assigned' },
  EXAM_TASK_TIME_INVALID: { code: 4027, httpStatus: 400, messageZh: '时间窗不合法（结束时间必须晚于开始时间，发布时结束时间须晚于当前时间）', messageVi: 'Khung thời gian không hợp lệ', messageEn: 'Exam time window is invalid' },
  EXAM_TASK_NO_PARTICIPANT: { code: 4028, httpStatus: 400, messageZh: '下发目标没有圈到任何在职人员', messageVi: 'Đối tượng giao không có nhân viên đang làm việc', messageEn: 'No active employee matched the targets' },
  EXAM_TASK_STATUS_INVALID: { code: 4029, httpStatus: 409, messageZh: '当前考试任务状态不允许该操作（已发布需先撤回，已结束不可再改）', messageVi: 'Trạng thái kỳ thi không cho phép thao tác này', messageEn: 'Operation not allowed in the current task status' },
  EXAM_TASK_TARGET_INVALID: { code: 4030, httpStatus: 400, messageZh: '下发目标不合法（目标类型与部门/岗位/人员不匹配、重复或已停用）', messageVi: 'Đối tượng giao không hợp lệ (loại đối tượng không khớp, trùng hoặc đã ngừng dùng)', messageEn: 'Assignment target is invalid (type mismatch, duplicate or disabled)' },
  EXAM_TASK_ATTEMPT_LIMIT: { code: 4031, httpStatus: 400, messageZh: '作答次数上限须为 1–10 的整数', messageVi: 'Số lần làm bài tối đa phải là số nguyên 1–10', messageEn: 'Attempt limit must be an integer between 1 and 10' },

  // 作答端（M3-05）：4032 空号，「作答记录不存在」沿用 4007 EXAM_ATTEMPT_NOT_FOUND
  EXAM_ATTEMPT_TASK_NOT_OPEN: { code: 4033, httpStatus: 409, messageZh: '考试未开始或已结束', messageVi: 'Kỳ thi chưa bắt đầu hoặc đã kết thúc', messageEn: 'Exam is not open' },
  EXAM_ATTEMPT_NOT_PARTICIPANT: { code: 4034, httpStatus: 403, messageZh: '你不在本场考试的参与人名单内', messageVi: 'Bạn không có trong danh sách tham gia kỳ thi này', messageEn: 'You are not a participant of this exam' },
  EXAM_ATTEMPT_STATUS_INVALID: { code: 4035, httpStatus: 409, messageZh: '当前作答状态不允许该操作（已交卷或已超时）', messageVi: 'Trạng thái bài làm không cho phép thao tác này (đã nộp hoặc đã quá hạn)', messageEn: 'Operation not allowed in the current attempt status' },
  EXAM_ATTEMPT_LIMIT_REACHED: { code: 4036, httpStatus: 409, messageZh: '作答次数已用尽', messageVi: 'Đã hết số lần làm bài', messageEn: 'Attempt limit reached' },
  EXAM_ATTEMPT_FORBIDDEN: { code: 4037, httpStatus: 403, messageZh: '不能操作他人的作答记录', messageVi: 'Không thể thao tác bài làm của người khác', messageEn: 'Cannot access another employee’s attempt' },
  EXAM_ATTEMPT_ANSWER_INVALID: { code: 4038, httpStatus: 400, messageZh: '答案不合法（格式错误、题目不属于本卷或已超时）', messageVi: 'Câu trả lời không hợp lệ (sai định dạng, không thuộc đề thi hoặc đã quá hạn)', messageEn: 'Answer is invalid (bad format, wrong paper or expired)' },
  EXAM_ATTEMPT_NO_EMPLOYEE: { code: 4039, httpStatus: 403, messageZh: '当前账号未绑定员工档案，无法参加考试', messageVi: 'Tài khoản chưa liên kết hồ sơ nhân viên, không thể tham gia thi', messageEn: 'Account is not linked to an employee profile' },
  EXAM_ACCOUNT_INIT_PASSWORD_INVALID: { code: 4040, httpStatus: 400, messageZh: '批量建号的初始密码规则不合法（须 6–32 位）', messageVi: 'Quy tắc mật khẩu ban đầu không hợp lệ (6–32 ký tự)', messageEn: 'Initial password rule is invalid (6–32 characters)' },
  EXAM_GRADING_ATTEMPT_INVALID: { code: 4041, httpStatus: 409, messageZh: '该作答尚未交卷或已超时，暂不能阅卷', messageVi: 'Bài làm chưa nộp hoặc đã quá hạn, chưa thể chấm', messageEn: 'Attempt is not submitted yet; grading is unavailable' },
  EXAM_GRADING_SCORE_INVALID: { code: 4042, httpStatus: 400, messageZh: '评分不合法（每题得分须在 0 与本题分值之间，评语不超过 500 字）', messageVi: 'Điểm không hợp lệ (trong khoảng 0 đến điểm của câu, nhận xét ≤ 500 ký tự)', messageEn: 'Score is invalid (0..question score, comment ≤ 500 chars)' },
  EXAM_GRADING_QUESTION_MISMATCH: { code: 4043, httpStatus: 400, messageZh: '题目不属于本次作答的试卷', messageVi: 'Câu hỏi không thuộc đề của bài làm này', messageEn: 'Question does not belong to this attempt' },
  EXAM_GRADING_INCOMPLETE: { code: 4044, httpStatus: 409, messageZh: '仍有主观题未评分，判分完成后才能发布成绩', messageVi: 'Còn câu tự luận chưa chấm, phải chấm xong mới phát hành điểm', messageEn: 'Manual grading is incomplete; publish is not allowed yet' },
  EXAM_GRADING_PUBLISHED: { code: 4045, httpStatus: 409, messageZh: '成绩已发布，不可再修改评分', messageVi: 'Điểm đã phát hành, không thể sửa điểm', messageEn: 'Result already published; grading is locked' },
  EXAM_ATTEMPT_EVENT_INVALID: { code: 4046, httpStatus: 400, messageZh: '切屏上报参数不合法（一次 1–20 条，类型须为页面隐藏或窗口失焦，时长 0–7200 秒）', messageVi: 'Tham số báo cáo chuyển màn hình không hợp lệ (1–20 bản ghi, loại phải là ẩn trang hoặc mất tiêu điểm, thời lượng 0–7200 giây)', messageEn: 'Invalid screen-switch report (1–20 items, kind must be visibility-hidden or window-blur, duration 0–7200s)' },

  // 成绩统计（M4-01）：4047–4049 空闲，按方案占用 4050 / 4051
  EXAM_RESULT_RANGE_INVALID: { code: 4050, httpStatus: 400, messageZh: '统计区间不合法（开始日期不能晚于结束日期，且不超过 366 天）', messageVi: 'Khoảng thống kê không hợp lệ (ngày bắt đầu không sau ngày kết thúc và không quá 366 ngày)', messageEn: 'Invalid range (start after end, or longer than 366 days)' },
  EXAM_RESULT_EXPORT_TOO_LARGE: { code: 4051, httpStatus: 400, messageZh: '导出数据量超过单次上限（20000 行），请缩小筛选范围', messageVi: 'Dữ liệu xuất vượt giới hạn một lần (20000 dòng), vui lòng thu hẹp bộ lọc', messageEn: 'Export exceeds the 20000-row limit; narrow the filters' },
  EXAM_ANALYTICS_DIMENSION_INVALID: { code: 4052, httpStatus: 400, messageZh: '对比维度不合法（可选：部门 / 考试任务 / 题型 / 难度）', messageVi: 'Chiều so sánh không hợp lệ (bộ phận / bài kiểm tra / loại câu / độ khó)', messageEn: 'Invalid dimension (dept / task / type / difficulty)' },

  // 人员分析（M4-03）：车间/班组排名与个人成长曲线
  EMPLOYEE_RANKING_DIMENSION_INVALID: { code: 4053, httpStatus: 400, messageZh: '排名维度不合法（可选：车间 / 班组）', messageVi: 'Chiều xếp hạng không hợp lệ (xưởng / tổ)', messageEn: 'Invalid ranking dimension (workshop / team)' },
  EMPLOYEE_ANALYTICS_EMPLOYEE_NOT_FOUND: { code: 4054, httpStatus: 404, messageZh: '员工不存在或不在可见数据范围内', messageVi: 'Không tìm thấy nhân viên hoặc ngoài phạm vi dữ liệu được xem', messageEn: 'Employee not found or outside the visible data scope' },
  EMPLOYEE_ANALYTICS_MIN_SAMPLE_INVALID: { code: 4055, httpStatus: 400, messageZh: '样本门槛不合法（须为 1–100 的整数）', messageVi: 'Ngưỡng mẫu không hợp lệ (số nguyên 1–100)', messageEn: 'Invalid minSample (integer 1–100)' },

  // 评选
  ELECT_NOT_FOUND: { code: 5001, httpStatus: 404, messageZh: '评选方案不存在', messageVi: 'Không tìm thấy kế hoạch bầu chọn', messageEn: 'Election not found' },
  ELECT_NOT_ELIGIBLE: { code: 5002, httpStatus: 400, messageZh: '不满足参选资格', messageVi: 'Không đủ điều kiện ứng cử', messageEn: 'Not eligible' },
  // 资格门槛（M4-04）
  ELECT_STATUS_INVALID: { code: 5003, httpStatus: 400, messageZh: '当前批次状态不允许该操作（仅草稿可改）', messageVi: 'Trạng thái đợt bầu chọn không cho phép thao tác này (chỉ bản nháp)', messageEn: 'Operation not allowed in the current election status (draft only)' },
  ELECT_BASE_DATE_INVALID: { code: 5004, httpStatus: 400, messageZh: '资格基准日不合法', messageVi: 'Ngày mốc tư cách không hợp lệ', messageEn: 'Invalid eligibility base date' },
  ELECT_RULE_INVALID: { code: 5005, httpStatus: 400, messageZh: '资格门槛配置不合法（阈值越界或参数缺失）', messageVi: 'Cấu hình ngưỡng tư cách không hợp lệ', messageEn: 'Invalid eligibility rule configuration' },
  ELECT_CANDIDATE_NOT_FOUND: { code: 5006, httpStatus: 404, messageZh: '评选批次或候选人不存在（含不在可见数据范围内）', messageVi: 'Không tìm thấy đợt bầu chọn hoặc ứng viên', messageEn: 'Election or candidate not found (or outside the visible data scope)' },
  ELECT_EXPORT_TOO_MANY_ROWS: { code: 5007, httpStatus: 400, messageZh: '导出行数超过上限（20000 行），请先缩小筛选条件', messageVi: 'Số dòng xuất vượt quá giới hạn (20000)', messageEn: 'Export exceeds 20000 rows, narrow the filter first' },
  ELECT_NOT_SCREENED: { code: 5008, httpStatus: 409, messageZh: '该批次尚未执行资格筛查', messageVi: 'Đợt bầu chọn chưa được sàng lọc tư cách', messageEn: 'Eligibility screening has not been run yet' },
  ELECT_SCORING_CONFIG_INVALID: { code: 5009, httpStatus: 400, messageZh: '评分与任期配置不合法（权重合计须为 100，或参数越界）', messageVi: 'Cấu hình tính điểm và nhiệm kỳ không hợp lệ (tổng trọng số phải bằng 100)', messageEn: 'Invalid scoring/term configuration (weights must total 100)' },
  ELECT_VOTE_WINDOW_CLOSED: { code: 5010, httpStatus: 409, messageZh: '当前不在投票窗口内，或批次状态不允许投票', messageVi: 'Ngoài thời gian bỏ phiếu hoặc trạng thái không cho phép', messageEn: 'Voting window closed or status not allowed' },
  ELECT_VOTE_SELF: { code: 5011, httpStatus: 400, messageZh: '不能给自己投票', messageVi: 'Không thể tự bỏ phiếu cho mình', messageEn: 'Cannot vote for yourself' },
  ELECT_VOTE_CANDIDATE_INVALID: { code: 5012, httpStatus: 404, messageZh: '候选人不在可投名单（未通过筛查或不在数据范围）', messageVi: 'Ứng viên không nằm trong danh sách được bỏ phiếu', messageEn: 'Candidate is not in the votable list' },
  ELECT_RESULT_NOT_CLOSED: { code: 5013, httpStatus: 409, messageZh: '批次尚未结算或仍存在未处理异议', messageVi: 'Đợt bầu chọn chưa chốt kết quả hoặc còn khiếu nại chưa xử lý', messageEn: 'Election not closed or pending objections remain' },
  ELECT_TERM_LIMIT: { code: 5014, httpStatus: 409, messageZh: '任期状态不允许该操作（已终止或连任已达上限）', messageVi: 'Trạng thái nhiệm kỳ không cho phép thao tác này', messageEn: 'Term status does not allow this operation' },
  ELECT_OBJECTION_INVALID: { code: 5015, httpStatus: 400, messageZh: '异议内容不合法或重复提交（理由 10–500 字）', messageVi: 'Nội dung khiếu nại không hợp lệ hoặc bị trùng', messageEn: 'Invalid or duplicate objection (reason 10-500 chars)' },

  // 系统
  SYS_VALIDATION_FAILED: { code: 9001, httpStatus: 400, messageZh: '参数校验失败', messageVi: 'Dữ liệu không hợp lệ', messageEn: 'Validation failed' },
  SYS_NOT_FOUND: { code: 9002, httpStatus: 404, messageZh: '资源不存在', messageVi: 'Không tìm thấy tài nguyên', messageEn: 'Not found' },
  SYS_CONFLICT: { code: 9003, httpStatus: 409, messageZh: '数据冲突', messageVi: 'Xung đột dữ liệu', messageEn: 'Conflict' },
  SYS_INTERNAL: { code: 9004, httpStatus: 500, messageZh: '服务器内部错误', messageVi: 'Lỗi máy chủ', messageEn: 'Internal error' },
  SYS_RATE_LIMITED: { code: 9005, httpStatus: 429, messageZh: '操作过于频繁，请稍后再试', messageVi: 'Thao tác quá nhanh', messageEn: 'Too many requests' },
  AGENT_UNAUTHORIZED: { code: 9101, httpStatus: 401, messageZh: 'Agent 未授权', messageVi: 'Agent chưa được cấp quyền', messageEn: 'Agent unauthorized' },
  AGENT_TOOL_FORBIDDEN: { code: 9102, httpStatus: 403, messageZh: 'Agent 未获授权调用该工具', messageVi: 'Agent không được phép dùng công cụ này', messageEn: 'Tool not granted' },
  AGENT_CONFIRM_REQUIRED: { code: 9103, httpStatus: 428, messageZh: '该操作需要人工确认', messageVi: 'Cần xác nhận thủ công', messageEn: 'Confirmation required' },
  AGENT_TOOL_NOT_IMPLEMENTED: { code: 9104, httpStatus: 501, messageZh: '该工具尚未实现', messageVi: 'Công cụ chưa được triển khai', messageEn: 'Tool not implemented' },
  AGENT_SCOPE_DENIED: { code: 9105, httpStatus: 403, messageZh: 'Agent 数据范围超出归属用户的可授权范围', messageVi: 'Phạm vi dữ liệu của Agent vượt quá phạm vi của người sở hữu', messageEn: 'Agent data scope exceeds owner scope' },
  AGENT_RATE_LIMITED: { code: 9106, httpStatus: 429, messageZh: 'Agent 调用过于频繁，请稍后再试', messageVi: 'Agent gọi quá nhanh, vui lòng thử lại sau', messageEn: 'Agent rate limit exceeded' },
  // M5-05：过期 / 重放 / 参数变更 / 跨客户端统一一个码，避免给 Agent 试探空间
  AGENT_CONFIRM_TOKEN_INVALID: { code: 9107, httpStatus: 400, messageZh: '确认令牌无效、已过期或已被使用', messageVi: 'Mã xác nhận không hợp lệ, đã hết hạn hoặc đã được dùng', messageEn: 'Confirmation token invalid, expired or already used' },
  // M5-06：Outbox 事件与 Webhook（9110–9119 归 Agent/集成域）
  WEBHOOK_NOT_FOUND: { code: 9110, httpStatus: 404, messageZh: 'Webhook 订阅或投递记录不存在', messageVi: 'Không tìm thấy đăng ký webhook hoặc bản ghi gửi', messageEn: 'Webhook subscription or delivery not found' },
  WEBHOOK_URL_INVALID: { code: 9111, httpStatus: 400, messageZh: '回调地址不合法（须为 https，或本地联调的 http://127.0.0.1 / localhost）', messageVi: 'URL callback không hợp lệ (phải là https, hoặc http://127.0.0.1 / localhost khi chạy nội bộ)', messageEn: 'Invalid callback URL (must be https, or http://127.0.0.1 / localhost for local testing)' },
  WEBHOOK_SECRET_MISSING: { code: 9112, httpStatus: 500, messageZh: 'Webhook 密钥不可用：主密钥未配置或密文损坏', messageVi: 'Không dùng được khoá webhook: thiếu khoá chính hoặc dữ liệu mã hoá hỏng', messageEn: 'Webhook secret unavailable: master key missing or cipher corrupted' },
  WEBHOOK_DELIVERY_NOT_RETRYABLE: { code: 9113, httpStatus: 400, messageZh: '该投递记录已成功或在投递中，不能重发', messageVi: 'Bản ghi gửi đã thành công hoặc đang gửi, không thể gửi lại', messageEn: 'Delivery already succeeded or is in flight; cannot retry' },
  OUTBOX_PAYLOAD_SENSITIVE: { code: 9114, httpStatus: 500, messageZh: '事件载荷含敏感字段，已阻止写入', messageVi: 'Dữ liệu sự kiện chứa trường nhạy cảm nên bị chặn', messageEn: 'Event payload contains sensitive fields and was blocked' },
} as const;

export type ErrorKey = keyof typeof ERRORS;

export function isErrorKey(v: string): v is ErrorKey {
  return Object.prototype.hasOwnProperty.call(ERRORS, v);
}