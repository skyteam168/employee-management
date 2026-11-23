import { Module } from '@nestjs/common';
import { DeptModule } from '../dept/dept.module';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { EmployeeRepository } from './employee.repository';
import { EmployeeService } from './employee.service';

@Module({
  imports: [DeptModule],
  providers: [EmployeeRepository, EmployeeService, DataScopeService],
  exports: [EmployeeService, DataScopeService],
})
export class EmployeeModule {}