import { Module } from '@nestjs/common';
import { DeptModule } from '../dept/dept.module';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { EmployeeProfileRepository } from './employee-profile.repository';
import { EmployeeProfileService } from './employee-profile.service';
import { EmployeeRepository } from './employee.repository';
import { EmployeeService } from './employee.service';

@Module({
  imports: [DeptModule],
  providers: [
    EmployeeRepository,
    EmployeeService,
    EmployeeProfileRepository,
    EmployeeProfileService,
    DataScopeService,
  ],
  exports: [EmployeeService, EmployeeProfileService, DataScopeService],
})
export class EmployeeModule {}