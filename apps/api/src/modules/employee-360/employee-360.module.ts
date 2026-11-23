import { Module } from '@nestjs/common';
import { EmployeeSkillModule } from '../employee-skill/employee-skill.module';
import { EmployeeModule } from '../employee/employee.module';
import { Employee360Service } from './employee-360.service';

/**
 * 员工 360 视图模块（M1-04）。
 * 纯编排层：不新增数据表，复用 EmployeeService（档案）与 EmployeeSkillService（技能/证书）。
 */
@Module({
  imports: [EmployeeModule, EmployeeSkillModule],
  providers: [Employee360Service],
  exports: [Employee360Service],
})
export class Employee360Module {}