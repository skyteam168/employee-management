import { Module } from '@nestjs/common';
import { AppraisalModule } from '../../modules/appraisal/appraisal.module';
import { AuthModule } from '../../modules/auth/auth.module';
import { DeptModule } from '../../modules/dept/dept.module';
import { DictModule } from '../../modules/dict/dict.module';
import { EmployeeModule } from '../../modules/employee/employee.module';
import { EmployeeSkillModule } from '../../modules/employee-skill/employee-skill.module';
import { Employee360Module } from '../../modules/employee-360/employee-360.module';
import { EmployeeAnalyticsModule } from '../../modules/employee-analytics/employee-analytics.module';
import { ElectionModule } from '../../modules/election/election.module';
import { ExamModule } from '../../modules/exam/exam.module';
import { ExamResultModule } from '../../modules/exam-result/exam-result.module';
import { ExamAnalyticsModule } from '../../modules/exam-analytics/exam-analytics.module';
import { AgentClientModule } from '../../modules/agent-client/agent-client.module';
import { WebhookModule } from '../../modules/webhook/webhook.module';
import { RoleModule } from '../../modules/role/role.module';
import { SkillBoardModule } from '../../modules/skill-board/skill-board.module';
import { SkillModule } from '../../modules/skill/skill.module';
import { TalkModule } from '../../modules/talk/talk.module';
import { UserModule } from '../../modules/user/user.module';
import { AppraisalRecordController } from './appraisal-record.controller';
import { AppraisalTemplateController } from './appraisal-template.controller';
import { AuditLogController } from './audit-log.controller';
import { AgentClientController } from './agent-client.controller';
import { WebhookController } from './webhook.controller';
import { AuthController } from './auth.controller';
import { DeptController } from './dept.controller';
import { DictController, DictItemController } from './dict.controller';
import { EmployeeController } from './employee.controller';
import { Employee360Controller } from './employee-360.controller';
import { ExamQuestionController } from './exam-question.controller';
import { ExamPaperController } from './exam-paper.controller';
import { ExamTaskController } from './exam-task.controller';
import { ExamAttemptController } from './exam-attempt.controller';
import { ExamGradingController } from './exam-grading.controller';
import { ExamKnowledgePointController } from './exam-knowledge-point.controller';
import { ExamResultController } from './exam-result.controller';
import { ExamAnalyticsController } from './exam-analytics.controller';
import { EmployeeAnalyticsController } from './employee-analytics.controller';
import { ElectionController } from './election.controller';
import { ElectionVoteController } from './election-vote.controller';
import {
  EmployeeProfileController,
  EmployeeProfileOptionsController,
} from './employee-profile.controller';
import {
  CertificateAlertController,
  EmployeeCertificateController,
  EmployeeSkillController,
} from './employee-skill.controller';
import { MetaController } from './meta.controller';
import { RoleController } from './role.controller';
import { SkillBoardController } from './skill-board.controller';
import { SkillController, SkillMatrixController } from './skill.controller';
import { TalkController } from './talk.controller';
import { UserController } from './user.controller';

/**
 * HTTP 适配层（rule.md §3.1）：只做参数解析与调用用例，不含业务逻辑。
 * 未来 MCP 适配层复用同一批 Service，新增入口不改业务代码。
 */
@Module({
  imports: [
    AuthModule,
    UserModule,
    RoleModule,
    DeptModule,
    EmployeeModule,
    DictModule,
    SkillModule,
    SkillBoardModule,
    EmployeeSkillModule,
    Employee360Module,
    TalkModule,
    AppraisalModule,
    ExamModule,
    ExamResultModule,
    ExamAnalyticsModule,
    EmployeeAnalyticsModule,
    ElectionModule,
    AgentClientModule,
    WebhookModule,
  ],
  controllers: [
    AuthController,
    UserController,
    RoleController,
    DeptController,
    EmployeeController,
    Employee360Controller,
    EmployeeProfileController,
    EmployeeProfileOptionsController,
    DictController,
    DictItemController,
    SkillController,
    SkillMatrixController,
    SkillBoardController,
    EmployeeSkillController,
    EmployeeCertificateController,
    CertificateAlertController,
    TalkController,
    AppraisalTemplateController,
    AppraisalRecordController,
    ExamQuestionController,
    ExamPaperController,
    ExamTaskController,
    ExamAttemptController,
    ExamGradingController,
    ExamKnowledgePointController,
    ExamResultController,
    ExamAnalyticsController,
    EmployeeAnalyticsController,
    ElectionVoteController,
    ElectionController,
    AuditLogController,
    AgentClientController,
    WebhookController,
    MetaController,
  ],
})
export class HttpModule {}