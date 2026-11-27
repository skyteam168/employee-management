/**
 * 路由路径 -> 页面组件登记表（rule.md §7.4：路由由后端菜单驱动）。
 * 已建的页面在这里登记；未登记的菜单自动回落到 PendingView。
 */
import type { Component } from 'vue';

/** 未建页面的默认上线里程碑，仅用于 PendingView 文案 */
export const PENDING_MILESTONE = 'M1';

const VIEW_REGISTRY: Record<string, () => Promise<Component>> = {
  '/employees': () => import('@/views/employee/EmployeeList.vue'),
  '/system/depts': () => import('@/views/dept/DeptTree.vue'),
  '/system/users': () => import('@/views/system/UserList.vue'),
  '/system/roles': () => import('@/views/system/RoleList.vue'),
  '/system/audit': () => import('@/views/system/AuditLog.vue'),
  '/system/dicts': () => import('@/views/system/DictionaryList.vue'),
  '/system/agents': () => import('@/views/system/AgentClientList.vue'),
  '/system/webhooks': () => import('@/views/system/WebhookList.vue'),
  '/skills': () => import('@/views/skill/SkillList.vue'),
  '/certificates': () => import('@/views/certificate/CertificateExpiry.vue'),
  '/talks': () => import('@/views/talk/TalkList.vue'),
  '/talk-follow-ups': () => import('@/views/talk/TalkFollowUpList.vue'),
  '/appraisal/templates': () => import('@/views/appraisal/AppraisalTemplateList.vue'),
  '/appraisals': () => import('@/views/appraisal/AppraisalRecordList.vue'),
  '/exam/questions': () => import('@/views/exam/ExamQuestionList.vue'),
  '/exam/tasks': () => import('@/views/exam/ExamTaskList.vue'),
  '/exam/papers': () => import('@/views/exam/ExamPaperList.vue'),
  '/exam/grading': () => import('@/views/exam/ExamGrading.vue'),
  '/exam/results': () => import('@/views/exam/ExamResultStats.vue'),
  '/analytics/exam': () => import('@/views/analytics/ExamKnowledgeHeatmap.vue'),
  '/analytics/employee': () => import('@/views/analytics/EmployeeBenchmark.vue'),
  '/elections': () => import('@/views/election/ElectionCandidatePool.vue'),
  '/elections/vote': () => import('@/views/election/ElectionVote.vue'),
  '/elections/result': () => import('@/views/election/ElectionResult.vue'),
};

export function isViewBuilt(routePath: string): boolean {
  return !!VIEW_REGISTRY[routePath];
}

export function resolveView(routePath: string): () => Promise<Component> {
  return VIEW_REGISTRY[routePath] ?? (() => import('@/views/common/PendingView.vue'));
}