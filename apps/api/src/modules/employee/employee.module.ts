import { Module } from '@nestjs/common';
import { DeptModule } from '../dept/dept.module';
import { LocalStorageService } from '../../common/storage/local-storage.service';
import { DataScopeService } from '../../core/data-scope/data-scope.service';
import { EmployeePhotoService } from './employee-photo.service';
import { EmployeeProfileRepository } from './employee-profile.repository';
import { EmployeeProfileService } from './employee-profile.service';
import { EmployeeRepository } from './employee.repository';
import { EmployeeService } from './employee.service';

@Module({
  imports: [DeptModule],
  providers: [
    EmployeeRepository,
    EmployeeService,
    EmployeePhotoService,
    LocalStorageService,
    EmployeeProfileRepository,
    EmployeeProfileService,
    DataScopeService,
  ],
  exports: [EmployeeService, EmployeeProfileService, EmployeePhotoService, DataScopeService],
})
export class EmployeeModule {}