import { PERMISSION_CODES } from '@em/shared';

/**
 * 权限码常量（rule.md §4.2）。
 * 这里出现的每个码都在启动时与 @em/shared 对照，拼错会立刻启动失败，
 * 业务代码禁止再写裸字符串。
 */
function code(value: string): string {
  if (!PERMISSION_CODES.includes(value)) {
    // 启动期契约校验，非业务异常，直接中断进程以免带病运行
    throw new Error(`未在 @em/shared 定义的权限码: ${value}`);
  }
  return value;
}

export const PERM = {
  EMPLOYEE_READ: code('employee:profile:read'),
  EMPLOYEE_CREATE: code('employee:profile:create'),
  EMPLOYEE_UPDATE: code('employee:profile:update'),
  EMPLOYEE_DELETE: code('employee:profile:delete'),
  EMPLOYEE_IMPORT: code('employee:profile:import'),
  EMPLOYEE_EXPORT: code('employee:profile:export'),
  EMPLOYEE_SENSITIVE_READ: code('employee:sensitive:read'),

  SKILL_READ: code('employee:skill:read'),
  SKILL_UPDATE: code('employee:skill:update'),

  CERT_READ: code('employee:certificate:read'),
  CERT_UPDATE: code('employee:certificate:update'),

  TALK_READ: code('talk:record:read'),
  TALK_CREATE: code('talk:record:create'),
  TALK_UPDATE: code('talk:record:update'),
  TALK_DELETE: code('talk:record:delete'),
  TALK_FOLLOWUP_READ: code('talk:followup:read'),
  TALK_FOLLOWUP_UPDATE: code('talk:followup:update'),

  APPRAISAL_TEMPLATE_READ: code('appraisal:template:read'),
  APPRAISAL_TEMPLATE_MANAGE: code('appraisal:template:manage'),
  APPRAISAL_RECORD_READ: code('appraisal:record:read'),
  APPRAISAL_RECORD_CREATE: code('appraisal:record:create'),
  APPRAISAL_RECORD_UPDATE: code('appraisal:record:update'),
  APPRAISAL_RECORD_REVIEW: code('appraisal:record:review'),
  APPRAISAL_RECORD_APPEAL: code('appraisal:record:appeal'),
  APPRAISAL_RECORD_DELETE: code('appraisal:record:delete'),

  EXAM_QUESTION_READ: code('exam:question:read'),
  EXAM_QUESTION_CREATE: code('exam:question:create'),
  EXAM_QUESTION_UPDATE: code('exam:question:update'),
  EXAM_QUESTION_DELETE: code('exam:question:delete'),
  EXAM_QUESTION_REVIEW: code('exam:question:review'),
  EXAM_KNOWLEDGE_POINT_READ: code('exam:knowledge-point:read'),
  EXAM_KNOWLEDGE_POINT_MANAGE: code('exam:knowledge-point:manage'),
  EXAM_PAPER_READ: code('exam:paper:read'),
  EXAM_PAPER_MANAGE: code('exam:paper:manage'),
  EXAM_PAPER_PUBLISH: code('exam:paper:publish'),
  EXAM_TASK_READ: code('exam:task:read'),
  EXAM_TASK_MANAGE: code('exam:task:manage'),
  EXAM_ATTEMPT_READ: code('exam:attempt:read'),
  EXAM_ATTEMPT_GRADE: code('exam:attempt:grade'),
  EXAM_RESULT_PUBLISH: code('exam:result:publish'),
  EXAM_RESULT_READ: code('exam:result:read'),
  EXAM_RESULT_EXPORT: code('exam:result:export'),

  ANALYTICS_EXAM_READ: code('analytics:exam:read'),
  ANALYTICS_EMPLOYEE_READ: code('analytics:employee:read'),
  ANALYTICS_EXPORT: code('analytics:export'),

  ELECTION_PLAN_READ: code('election:plan:read'),
  ELECTION_PLAN_MANAGE: code('election:plan:manage'),
  ELECTION_CANDIDATE_MANAGE: code('election:candidate:manage'),
  ELECTION_CANDIDATE_EXPORT: code('election:candidate:export'),
  ELECTION_VOTE_READ: code('election:vote:read'),
  ELECTION_VOTE_CAST: code('election:vote:cast'),
  ELECTION_RESULT_READ: code('election:result:read'),
  ELECTION_RESULT_PUBLISH: code('election:result:publish'),
  ELECTION_RESULT_EXPORT: code('election:result:export'),
  ELECTION_OBJECTION_HANDLE: code('election:objection:handle'),

  USER_READ: code('system:user:read'),
  USER_CREATE: code('system:user:create'),
  USER_UPDATE: code('system:user:update'),
  USER_RESET_PASSWORD: code('system:user:reset-password'),

  ROLE_READ: code('system:role:read'),
  ROLE_MANAGE: code('system:role:manage'),

  DEPT_READ: code('system:dept:read'),
  DEPT_MANAGE: code('system:dept:manage'),

  DICT_READ: code('system:dict:read'),
  DICT_MANAGE: code('system:dict:manage'),

  AGENT_READ: code('system:agent:read'),
  AGENT_MANAGE: code('system:agent:manage'),

  WEBHOOK_READ: code('system:webhook:read'),
  WEBHOOK_MANAGE: code('system:webhook:manage'),

  AUDIT_READ: code('system:audit:read'),
} as const;