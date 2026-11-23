import { Module } from '@nestjs/common';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { EmployeeSkillRepository } from './employee-skill.repository';
import { EmployeeSkillService } from './employee-skill.service';

@Module({
  providers: [EmployeeSkillRepository, EmployeeSkillService, DataScopeService],
  exports: [EmployeeSkillService],
})
export class EmployeeSkillModule {}