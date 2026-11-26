import { Module } from '@nestjs/common';
import { DeptModule } from '../dept/dept.module';
import { EmployeeAnalyticsRepository } from './employee-analytics.repository';
import { EmployeeAnalyticsService } from './employee-analytics.service';

/**
 * 人员分析读模型（M4-03）：车间/班组排名、个人成长曲线、排名明细导出。
 * 只读 `exam_attempt` / `exam_task` / `exam_task_participant` / `appraisal_record` / `employee`，不新增表。
 */
@Module({
  imports: [DeptModule],
  providers: [EmployeeAnalyticsRepository, EmployeeAnalyticsService],
  exports: [EmployeeAnalyticsService],
})
export class EmployeeAnalyticsModule {}