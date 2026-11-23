import { Module } from '@nestjs/common';
import { DeptRepository } from './dept.repository';
import { DeptService } from './dept.service';

@Module({
  providers: [DeptRepository, DeptService],
  exports: [DeptService],
})
export class DeptModule {}