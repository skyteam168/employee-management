import { Module } from '@nestjs/common';
import { ExamKnowledgePointRepository } from './exam-knowledge-point.repository';
import { ExamKnowledgePointService } from './exam-knowledge-point.service';
import { ExamPaperRepository } from './exam-paper.repository';
import { ExamPaperService } from './exam-paper.service';
import { ExamQuestionRepository } from './exam-question.repository';
import { ExamQuestionService } from './exam-question.service';

/**
 * 考试域（M3-01 题库 / M3-02 知识点与审核发布 / M3-03 组卷）。
 * 题库与试卷均为全厂共享配置，不注入 DataScopeService：题目不按部门切分，下发时才按任务绑定范围（M3-04）。
 */
@Module({
  providers: [
    ExamQuestionRepository,
    ExamQuestionService,
    ExamKnowledgePointRepository,
    ExamKnowledgePointService,
    ExamPaperRepository,
    ExamPaperService,
  ],
  exports: [
    ExamQuestionService,
    ExamQuestionRepository,
    ExamKnowledgePointService,
    ExamPaperService,
    ExamPaperRepository,
  ],
})
export class ExamModule {}