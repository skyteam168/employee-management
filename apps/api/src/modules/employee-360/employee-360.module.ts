import { Module } from '@nestjs/common';
import { AppraisalModule } from '../appraisal/appraisal.module';
import { EmployeeSkillModule } from '../employee-skill/employee-skill.module';
import { EmployeeModule } from '../employee/employee.module';
import { ExamModule } from '../exam/exam.module';
import { TalkModule } from '../talk/talk.module';
import { Employee360Service } from './employee-360.service';

/**
 * 员工 360 视图模块（M1-04 A 段 / M1-09 B 段）。
 * 纯编排层：不新增数据表、不新增路由，复用 EmployeeService（档案）、EmployeeSkillService（技能/证书）、
 * AppraisalRecordService（考核结果，M2-05）、TalkService（谈话，M1-09）与 ExamAttemptService（已发布成绩，M1-09）。
 */
@Module({
  imports: [EmployeeModule, EmployeeSkillModule, AppraisalModule, TalkModule, ExamModule],
  providers: [Employee360Service],
  exports: [Employee360Service],
})
export class Employee360Module {}