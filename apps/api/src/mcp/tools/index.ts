import type { EmployeeService } from '../../modules/employee/employee.service';
import type { EmployeeSkillService } from '../../modules/employee-skill/employee-skill.service';
import type { SkillBoardService } from '../../modules/skill-board/skill-board.service';
import type { TalkService } from '../../modules/talk/talk.service';
import type { AppraisalRecordService } from '../../modules/appraisal/appraisal-record.service';
import type { AppraisalTemplateService } from '../../modules/appraisal/appraisal-template.service';
import type { ExamResultService } from '../../modules/exam-result/exam-result.service';
import type { ExamAnalyticsService } from '../../modules/exam-analytics/exam-analytics.service';
import type { ElectionService } from '../../modules/election/election.service';
import type { ElectionVoteService } from '../../modules/election/election-vote.service';
import type { McpToolHandler } from '../mcp.types';
import type { McpRequestAuthService } from '../mcp-request-auth.service';
import type { McpScopeSummaryService } from '../mcp-scope-summary.service';
import type { PrismaService } from '../../common/prisma/prisma.service';
import { createEmployeeMcpTools } from './employee.mcp-tools';
import { createTalkMcpTools } from './talk.mcp-tools';
import { createAppraisalMcpTools } from './appraisal.mcp-tools';
import { createExamMcpTools } from './exam.mcp-tools';
import { createElectionMcpTools } from './election.mcp-tools';
import { createSystemMcpTools } from './system.mcp-tool';
import { createMetaMcpTools } from './meta.mcp-tool';

/**
 * MCP 工具装配（M5-02）。
 * 这里只是把各域的 handler 拼成一张表，网关按「已授权 ∩ 已实现」过滤，
 * 新增工具只需写一个 create<Domain>McpTools 并在此追加一行。
 */
export interface McpToolDeps {
  employees: EmployeeService;
  employeeSkills: EmployeeSkillService;
  skillBoard: SkillBoardService;
  talk: TalkService;
  records: AppraisalRecordService;
  templates: AppraisalTemplateService;
  results: ExamResultService;
  analytics: ExamAnalyticsService;
  elections: ElectionService;
  votes: ElectionVoteService;
  /** M6-22：0 命中时的数据范围摘要 */
  scopeSummary: McpScopeSummaryService;
  /** M6-22：meta.enum 读考核模板等级表 */
  prisma: PrismaService;
}

export function createMcpTools(deps: McpToolDeps, requestAuth: McpRequestAuthService): McpToolHandler[] {
  return [
    ...createSystemMcpTools(),
    ...createEmployeeMcpTools(
      { employees: deps.employees, skillBoard: deps.skillBoard, skills: deps.employeeSkills, scopeSummary: deps.scopeSummary },
      requestAuth,
    ),
    ...createTalkMcpTools({ talk: deps.talk, employees: deps.employees, scopeSummary: deps.scopeSummary }, requestAuth),
    ...createAppraisalMcpTools(
      { records: deps.records, employees: deps.employees, templates: deps.templates, scopeSummary: deps.scopeSummary },
      requestAuth,
    ),
    ...createExamMcpTools({ results: deps.results, analytics: deps.analytics, scopeSummary: deps.scopeSummary }, requestAuth),
    ...createElectionMcpTools(
      { elections: deps.elections, votes: deps.votes, employeeSkills: deps.employeeSkills, scopeSummary: deps.scopeSummary },
      requestAuth,
    ),
    ...createMetaMcpTools({ prisma: deps.prisma, scopeSummary: deps.scopeSummary }, requestAuth),
  ];
}