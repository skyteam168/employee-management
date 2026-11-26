import { Module } from '@nestjs/common';
import { DeptModule } from '../dept/dept.module';
import { ExamResultRepository } from './exam-result.repository';
import { ExamResultService } from './exam-result.service';

/**
 * 成绩统计读模型（M4-01）：只读 `exam_attempt` / `exam_task_participant` / `exam_paper` / `employee`，
 * 不新增表。任务可见范围在本模块内按 M3-04 口径拼装，部门筛选经 DeptModule 展开子树。
 */
@Module({
  imports: [DeptModule],
  providers: [ExamResultRepository, ExamResultService],
  exports: [ExamResultRepository, ExamResultService],
})
export class ExamResultModule {}