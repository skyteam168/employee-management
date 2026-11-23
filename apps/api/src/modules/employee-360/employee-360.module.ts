import { Module } from '@nestjs/common';
import { AppraisalModule } from '../appraisal/appraisal.module';
import { EmployeeSkillModule } from '../employee-skill/employee-skill.module';
import { EmployeeModule } from '../employee/employee.module';
import { Employee360Service } from './employee-360.service';

/**
 * 员工 360 视图模块（M1-04）。
 * 纯编排层：不新增数据表，复用 EmployeeService（档案）、EmployeeSkillService（技能/证书）
 * 与 AppraisalRecordService（考核结果，M2-05）。
 */
@Module({
  imports: [EmployeeModule, EmployeeSkillModule, AppraisalModule],
  providers: [Employee360Service],
  exports: [Employee360Service],
})
export class Employee360Module {}