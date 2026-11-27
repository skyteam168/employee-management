/**
 * Outbox 事件与 Webhook 订阅（M5-06）。
 * 口径：rule.md §10.4 —— 事件名与载荷「只含 ID 与摘要」，接收方需要明细时带自己的凭证回查 REST。
 * 事件名一旦发布不得改名，新增走追加；载荷字段口径见
 * docs/M5-06Outbox事件与Webhook设计方案.md 第四节。
 */

/** 业务事件类型（rule.md §10.4 定死的四类） */
export const WEBHOOK_EVENT_TYPES = [
  'exam.attempt.submitted',
  'appraisal.effective',
  'employee.resigned',
  'election.result.published',
] as const;

export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/** 测试发送用事件，不属于业务事件 */
export const WEBHOOK_TEST_EVENT = 'webhook.test';

/** 订阅方可勾选的事件类型（四类业务事件 + 测试事件） */
export type WebhookSubscribableEventType = WebhookEventType | typeof WEBHOOK_TEST_EVENT;

export const WEBHOOK_SUBSCRIBABLE_EVENT_TYPES: readonly WebhookSubscribableEventType[] = [
  ...WEBHOOK_EVENT_TYPES,
  WEBHOOK_TEST_EVENT,
];

/** 事件展示名（三语），供订阅页下拉与投递日志标签使用 */
export const WEBHOOK_EVENT_LABELS: Record<
  WebhookSubscribableEventType,
  { zh: string; vi: string; en: string }
> = {
  'exam.attempt.submitted': {
    zh: '考试交卷',
    vi: 'Nộp bài kiểm tra',
    en: 'Exam attempt submitted',
  },
  'appraisal.effective': {
    zh: '考核生效',
    vi: 'Đánh giá có hiệu lực',
    en: 'Appraisal effective',
  },
  'employee.resigned': {
    zh: '员工离职',
    vi: 'Nhân viên nghỉ việc',
    en: 'Employee resigned',
  },
  'election.result.published': {
    zh: '评选结果公示',
    vi: 'Công bố kết quả bầu chọn',
    en: 'Election result published',
  },
  'webhook.test': {
    zh: '测试发送',
    vi: 'Gửi thử',
    en: 'Test delivery',
  },
};

/** 业务事件与聚合类型的固定映射（aggregate.type） */
export const WEBHOOK_EVENT_AGGREGATE: Record<WebhookEventType, string> = {
  'exam.attempt.submitted': 'exam_attempt',
  'appraisal.effective': 'appraisal_record',
  'employee.resigned': 'employee',
  'election.result.published': 'election',
};

/** 投递状态：PENDING 待投 / SENDING 抢占中 / SUCCESS 成功 / FAILED 待重试 / DEAD 死信 */
export const WEBHOOK_DELIVERY_STATUSES = [
  'PENDING',
  'SENDING',
  'SUCCESS',
  'FAILED',
  'DEAD',
] as const;

export type WebhookDeliveryStatus = (typeof WEBHOOK_DELIVERY_STATUSES)[number];

/** 退避分钟表：第 1 次失败后 +1min，依次 5 / 15 / 60 / 360，满 5 次进死信 */
export const WEBHOOK_RETRY_BACKOFF_MINUTES = [1, 5, 15, 60, 360] as const;

/** 单条投递的最大尝试次数（= 退避表长度） */
export const WEBHOOK_MAX_ATTEMPTS = WEBHOOK_RETRY_BACKOFF_MINUTES.length;

/* ---------------------------- 事件载荷（data） ---------------------------- */

/** 考试交卷 */
export interface ExamAttemptSubmittedPayload {
  attemptId: string;
  taskId: string;
  taskCode: string | null;
  taskName: string;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptId: string | null;
  deptName: string | null;
  paperId: string;
  submittedAt: string;
  questionCount: number;
  answeredCount: number;
}

/** 考核生效（复核通过） */
export interface AppraisalEffectivePayload {
  recordId: string;
  code: string | null;
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptId: string | null;
  deptName: string | null;
  templateId: string;
  templateName: string;
  periodStart: string | null;
  periodEnd: string | null;
  totalScore: number | null;
  gradeName: string | null;
  approvedAt: string;
}

/** 员工离职（仅 RESIGNED 跃迁触发） */
export interface EmployeeResignedPayload {
  employeeId: string;
  employeeNo: string;
  employeeName: string;
  deptId: string | null;
  deptName: string | null;
  positionName: string | null;
  employmentStatus: string;
  leaveDate: string | null;
}

/** 评选结果公示：elected 上限 50 条，electedTotal 为总数 */
export interface ElectionResultPublishedPayload {
  electionId: string;
  code: string | null;
  name: string;
  publishedAt: string;
  termCount: number;
  electedTotal: number;
  elected: Array<{
    employeeId: string;
    employeeNo: string;
    employeeName: string;
    deptId: string | null;
    teamId: string | null;
    termNo: number | null;
  }>;
}

export interface WebhookTestPayload {
  message: string;
  sentAt: string;
}

/** 统一信封（所有事件一致） */
export interface WebhookEnvelope<T = Record<string, unknown>> {
  /** 事件 uuid = outbox_event.id，接收方按它做幂等 */
  id: string;
  type: WebhookSubscribableEventType;
  occurredAt: string;
  aggregate: { type: string; id: string };
  /** 第几次投递尝试（从 1 开始） */
  attempt: number;
  deliveryId: string;
  data: T;
}

/* ---------------------------- 管理端返回类型 ---------------------------- */

export interface WebhookSubscriptionView {
  id: string;
  name: string;
  url: string;
  /** 密钥尾 4 位，仅用于识别；明文只在创建/轮换时返回一次 */
  secretLast4: string;
  eventTypes: WebhookSubscribableEventType[];
  status: number;
  description: string | null;
  lastDeliveredAt: string | null;
  lastFailedAt: string | null;
  failureStreak: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** 详情接口附带的投递统计 */
  deliveryStats?: {
    pending: number;
    success: number;
    failed: number;
    dead: number;
  };
}

export interface WebhookDeliveryView {
  id: string;
  eventId: string;
  subscriptionId: string;
  eventType: string;
  status: WebhookDeliveryStatus;
  attemptCount: number;
  nextRetryAt: string | null;
  responseStatus: number | null;
  lastError: string | null;
  latencyMs: number | null;
  deliveredAt: string | null;
  createdAt: string;
  /** 事件聚合信息，便于在日志里定位业务单据 */
  aggregateType: string | null;
  aggregateId: string | null;
  eventOccurredAt: string | null;
}

export interface OutboxEventView {
  id: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  deliveryCount: number;
  occurredAt: string;
  createdAt: string;
}

/** 新建 / 轮换密钥后一次性返回的明文 */
export interface WebhookSecretIssued {
  id: string;
  secret: string;
  secretLast4: string;
}