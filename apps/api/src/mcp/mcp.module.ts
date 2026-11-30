import { Module } from '@nestjs/common';
import { AccessModule } from '../core/access/access.module';
import { AgentClientModule } from '../modules/agent-client/agent-client.module';
import { EmployeeModule } from '../modules/employee/employee.module';
import { EmployeeSkillModule } from '../modules/employee-skill/employee-skill.module';
import { SkillBoardModule } from '../modules/skill-board/skill-board.module';
import { TalkModule } from '../modules/talk/talk.module';
import { AppraisalModule } from '../modules/appraisal/appraisal.module';
import { ExamResultModule } from '../modules/exam-result/exam-result.module';
import { ExamAnalyticsModule } from '../modules/exam-analytics/exam-analytics.module';
import { ElectionModule } from '../modules/election/election.module';
import { McpAuthService } from './mcp-auth.service';
import { McpCallLogService } from './mcp-call-log.service';
import { McpConfirmTokenService } from './mcp-confirm-token.service';
import { McpFieldPolicyService } from './mcp-field-policy.service';
import { McpGateway } from './mcp-gateway';
import { McpRateLimitService } from './mcp-rate-limit.service';
import { McpRequestAuthService } from './mcp-request-auth.service';
import { McpScopeNarrowService } from './mcp-scope-narrow.service';
import { McpScopeSummaryService } from './mcp-scope-summary.service';
import { McpTokenService } from './mcp-token.service';
import { McpToolRegistry } from './mcp-tool.registry';

/**
 * MCP 接入（M5-01 骨架 + M5-02 只读业务工具）：Agent 鉴权 + 工具列表 + 工具调用链路 + 调用日志。
 * 两种传输共用本模块的同一份实例：
 * ① Streamable HTTP —— main.ts 把 createMcpHttpHandler 挂到 express 的 /mcp；
 * ② stdio —— src/mcp/stdio.ts 用 createApplicationContext 取本模块的服务。
 *
 * M5-02 依赖的业务模块在这里显式导入：注册表要注入各域 Service，
 * 工具执行时用的是同一份 Service 实例（数据范围 / 脱敏 / 审计与员工侧一致）。
 */
@Module({
  imports: [
    AccessModule,
    AgentClientModule,
    EmployeeModule,
    EmployeeSkillModule,
    SkillBoardModule,
    TalkModule,
    AppraisalModule,
    ExamResultModule,
    ExamAnalyticsModule,
    ElectionModule,
  ],
  providers: [
    McpAuthService,
    McpTokenService,
    McpScopeNarrowService,
    McpRateLimitService,
    McpRequestAuthService,
    McpToolRegistry,
    McpCallLogService,
    McpFieldPolicyService,
    McpConfirmTokenService,
    McpScopeSummaryService,
    McpGateway,
  ],
  exports: [McpGateway, McpAuthService, McpTokenService, McpRateLimitService, McpToolRegistry],
})
export class McpModule {}
