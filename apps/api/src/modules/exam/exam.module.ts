import { Module } from '@nestjs/common';
import { ExamKnowledgePointRepository } from './exam-knowledge-point.repository';
import { ExamKnowledgePointService } from './exam-knowledge-point.service';
import { ExamQuestionRepository } from './exam-question.repository';
import { ExamQuestionService } from './exam-question.service';

/**
 * 考试域（M3-01 题库 / M3-02 知识点与审核发布）。
 * 题库为全厂共享配置，不注入 DataScopeService：题目不按部门切分，组卷/下发时才按任务绑定范围（M3-03/M3-04）。
 */
@Module({
  providers: [
    ExamQuestionRepository,
    ExamQuestionService,
    ExamKnowledgePointRepository,
    ExamKnowledgePointService,
  ],
  exports: [ExamQuestionService, ExamQuestionRepository, ExamKnowledgePointService],
})
export class ExamModule {}