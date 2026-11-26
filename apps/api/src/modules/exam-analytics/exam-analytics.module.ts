import { Module } from '@nestjs/common';
import { DeptModule } from '../dept/dept.module';
import { ExamAnalyticsRepository } from './exam-analytics.repository';
import { ExamAnalyticsService } from './exam-analytics.service';

/**
 * 考试分析读模型（M4-02 知识点掌握热力图）：只读 `exam_attempt` / `exam_attempt_answer` /
 * `exam_paper_question` / `exam_question` / `exam_knowledge_point` / `employee`，不新增表。
 * 任务可见范围走 `exam-shared/exam-scope.util.ts`，与 M3-04 / M4-01 同口径。
 */
@Module({
  imports: [DeptModule],
  providers: [ExamAnalyticsRepository, ExamAnalyticsService],
  exports: [ExamAnalyticsService],
})
export class ExamAnalyticsModule {}