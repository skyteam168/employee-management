import { Injectable } from '@nestjs/common';
import { EmployeeService } from '../modules/employee/employee.service';
import { EmployeeSkillService } from '../modules/employee-skill/employee-skill.service';
import { SkillBoardService } from '../modules/skill-board/skill-board.service';
import { TalkService } from '../modules/talk/talk.service';
import { AppraisalRecordService } from '../modules/appraisal/appraisal-record.service';
import { AppraisalTemplateService } from '../modules/appraisal/appraisal-template.service';
import { ExamResultService } from '../modules/exam-result/exam-result.service';
import { ExamAnalyticsService } from '../modules/exam-analytics/exam-analytics.service';
import { ElectionService } from '../modules/election/election.service';
import { ElectionVoteService } from '../modules/election/election-vote.service';
import { McpRequestAuthService } from './mcp-request-auth.service';
import { McpScopeSummaryService } from './mcp-scope-summary.service';
import { PrismaService } from '../common/prisma/prisma.service';
import type { McpToolHandler } from './mcp.types';
import { createMcpTools } from './tools';

/**
 * 工具处理器注册表（M5-01 只有 system.ping，M5-02 起是 7 个只读业务工具 + ping）。
 * 只有「已实现且已授权」的工具才会出现在 tools/list（领导 2026-11-26 确认的方案 A）：
 * Agent 看到的就是能用的，未实现 / 未授权一律不暴露。
 *
 * M5-02 起注册表改为 Nest provider（构造函数注入各域 Service），
 * 新增工具在 `tools/` 下写 create<Domain>McpTools 并在 tools/index.ts 追加一行即可，网关不需要改。
 */
@Injectable()
export class McpToolRegistry {
  private readonly handlers: Map<string, McpToolHandler>;

  constructor(
    employees: EmployeeService,
    employeeSkills: EmployeeSkillService,
    skillBoard: SkillBoardService,
    talk: TalkService,
    records: AppraisalRecordService,
    templates: AppraisalTemplateService,
    results: ExamResultService,
    analytics: ExamAnalyticsService,
    elections: ElectionService,
    votes: ElectionVoteService,
    requestAuth: McpRequestAuthService,
    scopeSummary: McpScopeSummaryService,
    prisma: PrismaService,
  ) {
    const list = createMcpTools(
      {
        employees,
        employeeSkills,
        skillBoard,
        talk,
        records,
        templates,
        results,
        analytics,
        elections,
        votes,
        scopeSummary,
        prisma,
      },
      requestAuth,
    );
    this.handlers = new Map(list.map((handler) => [handler.name, handler]));
  }

  get(name: string): McpToolHandler | undefined {
    return this.handlers.get(name);
  }

  list(): McpToolHandler[] {
    return Array.from(this.handlers.values());
  }
}