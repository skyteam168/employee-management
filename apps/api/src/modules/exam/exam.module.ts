import { Module } from '@nestjs/common';
import { ExamQuestionRepository } from './exam-question.repository';
import { ExamQuestionService } from './exam-question.service';

/**
 * 考试域（M3-01 题库）。
 * 题库为全厂共享配置，不注入 DataScopeService：题目不按部门切分，组卷/下发时才按任务绑定范围（M3-03/M3-04）。
 */
@Module({
  providers: [ExamQuestionRepository, ExamQuestionService],
  exports: [ExamQuestionService, ExamQuestionRepository],
})
export class ExamModule {}